#!/usr/bin/env python3
"""Multi-account runner: the part GitHub Actions starts every 15 minutes.

What it does each time:
  1. Reads your accounts and daily plans from Firestore (what you set in the dashboard).
  2. For every account, finds the plan slots whose time has come and that were not posted yet today.
  3. Builds the post (your picture / your video / a text card / a trending post) and publishes it
     to Facebook and/or Instagram with the existing, tested code in app.py + platforms.py.
  4. Writes a log line for the dashboard and remembers that the slot is done.

Test on your own computer, without Facebook or Firebase:
  python runner.py --local test.json --dry-run --now "2026-01-05 10:00"
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import traceback
import zlib
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import ai_caption
import ai_content
import app
import drive
import platforms as P
import trends
from content import CONTENT
from store import now_iso, open_store

HERE = Path(__file__).resolve().parent
GRACE_MINUTES = 180     # a slot is still posted up to 3 hours late (GitHub's own timer is often late or skips runs)
MAX_ATTEMPTS = 3        # a post that keeps failing is tried 3 times, then given up for the day
SITES = ("facebook", "instagram", "threads", "pinterest")
TH_REFRESH_DAYS = 20   # renew a Threads token when fewer days than this are left (it lasts 60 days)
PIN_REFRESH_DAYS = 10  # same for Pinterest (needs PINTEREST_APP_ID/PINTEREST_APP_SECRET GitHub secrets)
KINDS = ("image", "video", "card", "trend", "ai_image")
HISTORY_KEEP = 80       # remembered post ideas per page (so the AI never repeats itself)
DRIVE_USED_KEEP = 3000  # remembered Drive file ids per page

GENERIC_PHOTO = ["এই ছবিটা আপনার কেমন লাগল? 😍 কমেন্টে জানান!", "সবার আগে কী চোখে পড়ল? 👀 আপনার মতামত লিখুন!",
                 "আপনার পছন্দ হলে একটা প্রতিক্রিয়া দিন ❤️ আর কমেন্টে বলুন কেন ভালো লাগল!"]
GENERIC_VIDEO = ["ভিডিওটা শেষ পর্যন্ত দেখেছেন তো? 🎬 আপনার মতামত কমেন্টে লিখুন!",
                 "ভিডিওটা কেমন লাগল? 😊 কমেন্টে জানান!"]
GENERIC_PHOTO_EN = ["What do you think of this one? 😍 Tell us in the comments!", "What caught your eye first? 👀 Let us know below!"]
GENERIC_VIDEO_EN = ["Did you watch it till the end? 🎬 Tell us what you think!", "How did you like this video? 😊 Comment below!"]

_DRIVE = {"client": None, "tried": False}


def get_drive():
    """One Drive client per run (uses the same Firebase service-account key). None if it cannot be created."""
    if not _DRIVE["tried"]:
        _DRIVE["tried"] = True
        raw = os.getenv("FIREBASE_SERVICE_ACCOUNT", "").strip()
        if raw:
            try:
                _DRIVE["client"] = drive.Drive(raw)
            except Exception as exc:
                print(f"(Drive client could not start: {type(exc).__name__}: {exc})")
    return _DRIVE["client"]


# --------------------------------------------------------------------------------------
# small helpers
# --------------------------------------------------------------------------------------

def redact(text: str, secrets: list[str]) -> str:
    """Never let a token end up in a log line."""
    text = str(text)
    for secret in secrets:
        if secret and len(secret) > 8:
            text = text.replace(secret, "***")
    return re.sub(r"(access_token=)[^&\s'\"]+", r"\1***", text)


def slug(text: str) -> str:
    return re.sub(r"[^0-9A-Za-z_ঀ-৿]+", "", text or "") or "page"


def parse_time(value: str) -> tuple[int, int] | None:
    match = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", str(value or ""))
    if not match:
        return None
    h, m = int(match.group(1)), int(match.group(2))
    return (h, m) if 0 <= h < 24 and 0 <= m < 60 else None


def js_weekday(day: date) -> int:
    return (day.weekday() + 1) % 7  # the dashboard uses 0 = Sunday ... 6 = Saturday


def account_dir(account_id: str, account: dict) -> Path:
    custom = str(account.get("mediaDir") or "").strip().strip("/")
    return HERE / (custom or f"accounts/{account_id}")


def due_slots(account: dict, now: datetime, state: dict, force_slot: str | None) -> list[dict]:
    found = []
    for slot in account.get("slots") or []:
        sid = str(slot.get("id") or "")
        if not sid:
            continue
        if force_slot:
            if sid == force_slot:
                found.append(slot)
            continue
        if not slot.get("enabled", True):
            continue
        when = parse_time(slot.get("time"))
        if not when:
            continue
        days = slot.get("days")
        if isinstance(days, list) and days and js_weekday(now.date()) not in days:
            continue
        scheduled = now.replace(hour=when[0], minute=when[1], second=0, microsecond=0)
        late = (now - scheduled).total_seconds() / 60
        if not 0 <= late <= GRACE_MINUTES:
            continue
        if (state.get("done") or {}).get(sid):
            continue
        if int((state.get("attempts") or {}).get(sid, 0)) >= MAX_ATTEMPTS:
            continue
        found.append(slot)
    found.sort(key=lambda s: s.get("time") or "")
    return found


# --------------------------------------------------------------------------------------
# building one post
# --------------------------------------------------------------------------------------

def history(state: dict) -> list[str]:
    return [str(x) for x in (state.get("history") or [])]


def remember_idea(state: dict, topic: str) -> None:
    if topic:
        state["history"] = (history(state) + [topic])[-HISTORY_KEEP:]


def card_label(account: dict) -> str:
    """Small badge text on top of an AI card."""
    custom = str(account.get("cardBadge") or "").strip()
    if custom:
        return custom
    label = ai_content.topic_label(account)
    if label:
        return label[:28]
    key = str(account.get("category") or "")
    if ai_content.language_code(account) == "bn":
        return ai_content.CATEGORIES.get(key, {}).get("bn", "আজকের কথা").split(" / ")[0]
    return "Today's thought" if key in ("", "other") else key.replace("_", " ").title()


def draw_ai_card(account: dict, item: dict, number: int, out: Path) -> Path:
    if ai_content.language_code(account) == "bn":
        app.require_bengali_shaping()
    app.BADGES["custom"] = card_label(account)
    app.CARD_CTA["custom"] = ai_content.CTA["bn" if ai_content.language_code(account) == "bn" else "en"]
    return app.make_text_card("custom", {"h": item["h"], "c": item.get("c", ""), "opts": None}, number, out)


def card_post(account: dict, account_id: str, state: dict, out_base: Path, tags: str, notice: str = "") -> dict:
    """A text card: written by the AI for the page's category (default), or from your own texts, or the old built-in texts."""
    counters = state.setdefault("counters", {})
    number = int(counters.get("card", 0))
    counters["card"] = number + 1
    brand = str(account.get("brandName") or account.get("name") or account_id)
    source = str(account.get("cardSource") or "ai")
    lang = ai_content.language_code(account)
    custom = [c for c in (account.get("customCards") or []) if isinstance(c, dict) and str(c.get("h", "")).strip()]
    if source == "custom" and not custom:  # chose "my own texts" but wrote none yet -> let the AI write them
        source = "ai"

    if source == "ai":
        if not ai_content.can_draw_card(lang):  # e.g. Hindi/Arabic: our card fonts cannot draw it -> a picture without text
            post = ai_image_post(account, account_id, state, out_base, tags, notice)
            if post:
                return post
            raise RuntimeError("এই ভাষার জন্য কার্ড আঁকা যায় না এবং AI ছবিও এই মুহূর্তে বানানো যায়নি — পরে আবার চেষ্টা হবে।")
        data = ai_content.card_content(account, brand, history(state))
        if data:
            image = draw_ai_card(account, data, number, out_base.with_suffix(".png"))
            line = ai_content.tag_line(account, data["tags"], tags)
            return {"kind": "card", "image": image, "video": None, "info": {}, "caption": f"{data['c']}\n\n{line}".strip(),
                    "how": f"AI কার্ড ({ai_content.category_info(account)['bn']}): {data['topic']}", "headline": " ".join(data["h"].split()),
                    "notice": notice, "idea": data["topic"]}
        if ai_content.CURRENT_TOPIC and not custom:  # a picture about the topic is better than a text card with only its name
            post = ai_image_post(account, account_id, state, out_base, tags, notice, allow_template=True)
            if post:
                return post
        notice = notice or "AI লেখা পাওয়া যায়নি (Gemini key নেই বা ফ্রি কোটা শেষ) — বিকল্প লেখা ব্যবহার হয়েছে।"
        if not custom:
            item = ai_content.fallback_card(account, number)
            image = draw_ai_card(account, item, number, out_base.with_suffix(".png"))
            line = ai_content.tag_line(account, [], tags)
            return {"kind": "card", "image": image, "video": None, "info": {}, "caption": f"{item['c']}\n\n{line}".strip(),
                    "how": "সাধারণ কার্ড (AI পাওয়া যায়নি)", "headline": " ".join(item["h"].split()), "notice": notice,
                    "idea": item["topic"]}

    if source == "builtin" or not custom:
        app.require_bengali_shaping()
        ptype = app.pick(app.TYPES, number, "type")
        item = app.pick(CONTENT[ptype], number // len(app.TYPES), f"item-{ptype}")
    else:
        ptype = "custom"
        item = app.pick(custom, number, f"custom-{account_id}")
        opts = [str(o).strip() for o in (item.get("opts") or []) if str(o).strip()]
        item = {"h": str(item["h"]), "c": str(item.get("c") or "").strip(), "opts": opts[:2] if len(opts) >= 2 else None}
        app.require_bengali_shaping()
        app.BADGES["custom"] = card_label(account)
        app.CARD_CTA["custom"] = ai_content.CTA["bn" if lang == "bn" else "en"]
    image = app.make_text_card(ptype, item, number, out_base.with_suffix(".png"))
    caption = f"{item['c']}\n\n{tags}".strip() if item.get("c") else tags
    return {"kind": "card", "image": image, "video": None, "info": {}, "caption": caption, "how": "text card",
            "headline": " ".join(item["h"].split()), "notice": notice}


def ai_image_post(account: dict, account_id: str, state: dict, out_base: Path, tags: str, notice: str = "",
                  allow_template: bool = False) -> dict | None:
    """A unique AI-designed picture for the page's category (None when the AI services are unavailable)."""
    brand = str(account.get("brandName") or account.get("name") or account_id)
    counters = state.setdefault("counters", {})
    number = int(counters.get("aiimg", 0))
    counters["aiimg"] = number + 1
    idea = ai_content.image_idea(account, brand, history(state), number)
    if not idea and allow_template and ai_content.CURRENT_TOPIC:  # no AI text: still a picture about the chosen topic
        idea = ai_content.template_image_idea(account, number)
        notice = notice or "AI লেখা পাওয়া যায়নি — বিষয়ের ওপর ছবি বানিয়ে সাধারণ ক্যাপশন দেওয়া হয়েছে।"
    if not idea:
        return None
    seed = int.from_bytes(os.urandom(3), "big")
    image, service = ai_content.generate_image(idea["prompt"], out_base.with_suffix(".jpg"), seed)
    if not image:
        return None
    line = ai_content.tag_line(account, idea["tags"], tags)
    return {"kind": "image", "image": image, "video": None, "info": {}, "caption": f"{idea['c']}\n\n{line}".strip(),
            "how": f"AI ছবি ({service}): {idea['topic']}", "notice": notice, "idea": idea["topic"]}


def lookup_caption(account: dict, names: list[str]) -> str:
    """Caption the admin typed for this exact file name (dashboard -> Google Drive tab -> per-file captions)."""
    table = account.get("captionMap") or {}
    if not isinstance(table, dict):
        return ""
    for name in names:
        text = table.get(str(name).strip().lower())
        if text and str(text).strip():
            return str(text).strip()
    return ""


def with_fixed_tags(account: dict, text: str) -> str:
    """Your own caption is used as written; your fixed hashtags are added only when you chose "fixed" or "both"."""
    if str(account.get("hashtagMode") or "auto") in ("fixed", "both"):
        fixed = ai_content.clean_tags(str(account.get("hashtags") or ""), limit=8)
        missing = [t for t in fixed if t.lower() not in text.lower()]
        if missing:
            return f"{text}\n\n{' '.join(missing)}"
    return text


def media_caption(account: dict, brand: str, state: dict, source: Path, preview: Path | None, is_video: bool,
                  number: int, tags: str, sidecar_text: str = "", orig_name: str = "") -> tuple[str, str]:
    """Caption order: caption typed for this file in the dashboard -> its .txt file -> "same caption for all" ->
    captions.json -> AI caption + 3-4 hashtags -> standard caption + hashtags."""
    orig = Path(orig_name or source.name)
    typed = lookup_caption(account, [orig.name, orig.stem])
    if typed:
        return with_fixed_tags(account, typed), "ড্যাশবোর্ডে দেওয়া এই ফাইলের ক্যাপশন"
    if sidecar_text.strip():
        return sidecar_text.strip(), "আপনার দেওয়া ক্যাপশন (.txt)"
    same = str(account.get("sameCaption") or "").strip()
    if account.get("captionMode") == "same" and same:
        return with_fixed_tags(account, same), "সব ফাইলে একই ক্যাপশন"
    mine, how = app.queue_caption(source, None, "", tags, {"extra": {"ai_captions": False}}, {}) if source.exists() else ("", "")
    if how.startswith("your caption"):
        return mine, "আপনার দেওয়া ক্যাপশন"
    if account.get("aiCaptions", True) is not False:
        data = ai_content.media_caption(account, brand, preview, orig.stem.replace("_", " ").replace("-", " "), is_video,
                                        history(state))
        if data:
            return f"{data['caption']}\n\n{ai_content.tag_line(account, data['tags'], tags)}", "AI ক্যাপশন + হ্যাশট্যাগ"
    english = ai_content.language_code(account) != "bn"
    pool = account.get("defaultCaptions") or (
        (GENERIC_VIDEO_EN if is_video else GENERIC_PHOTO_EN) if english else (GENERIC_VIDEO if is_video else GENERIC_PHOTO))
    return f"{app.pick(pool, number, 'mcap')}\n\n{ai_content.tag_line(account, [], tags)}", "সাধারণ ক্যাপশন"


def next_drive_file(account: dict, media_state: dict, is_video: bool, out_base: Path):
    """(post pieces) for the next unused Drive file, or (None, message). Never raises."""
    folder = drive.folder_id(account.get("driveFolderId") or account.get("driveFolderUrl") or "")
    if not folder:
        return None, ""
    client = get_drive()
    if client is None:
        return None, "Drive ব্যবহার করা যায়নি (FIREBASE_SERVICE_ACCOUNT পাওয়া যায়নি)।"
    try:
        files = client.list_folder(folder)
        media, text_file, left = drive.pick_next(files, set(media_state.get("driveUsed") or []) | set(media_state.get("driveBad") or []), is_video)
        if not media:
            return None, "Drive ফোল্ডারে আর নতুন " + ("ভিডিও" if is_video else "ছবি") + " নেই।"
        suffix = Path(media["name"]).suffix.lower() or (".mp4" if is_video else ".jpg")
        local = client.download(media["id"], app.OUTPUT_DIR / f"drive-{media['id'][:10]}{suffix}")
        text = client.read_text(text_file["id"]) if text_file else ""
        return {"file": local, "id": media["id"], "name": media["name"], "left": left, "text": text}, ""
    except Exception as exc:
        return None, f"Drive: {exc}"


def pick_comment(account: dict, number: int) -> str:
    """The text to comment under the new post: one line of `commentLines` (rotating), {topic} = the post's topic. '' = no comment."""
    if not account.get("commentEnabled"):
        return ""
    # A blank line separates one comment from the next; lines written together (no blank line) are ONE comment.
    raw = str(account.get("commentLines") or "").replace("\r", "")
    lines = []
    for block in re.split(r"\n\s*\n", raw):
        parts = [ln.strip() for ln in block.split("\n") if ln.strip()]
        if parts:
            lines.append("\n".join(parts).replace("⏎", "\n"))
    if not lines:
        return ""
    text = lines[number % len(lines)]
    topic = ai_content.CURRENT_TOPIC.get("leaf_bn") if ai_content.language_code(account) == "bn" else ai_content.CURRENT_TOPIC.get("leaf_en")
    return text.replace("{topic}", topic or "")[:7900].strip()


def build_post(account_id: str, account: dict, slot: dict, now: datetime, state: dict, settings: dict,
               media_state: dict | None = None) -> dict | None:
    """Returns the post to publish, or None when the slot should be skipped."""
    media_state = media_state if media_state is not None else {}
    kind = slot.get("kind") if slot.get("kind") in KINDS else "card"
    adir = account_dir(account_id, account)
    brand = str(account.get("brandName") or account.get("name") or account_id)
    tags = str(account.get("hashtags") or "").strip() or f"#{slug(brand)}"
    out_base = app.OUTPUT_DIR / f"{slug(account_id)}-{now.date().isoformat()}-{slug(str(slot.get('id')))}"
    app.OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    counters = state.setdefault("counters", {})
    number = int(counters.get("post", 0))
    counters["post"] = number + 1
    when_empty = str(account.get("whenEmpty") or "card")
    lang = ai_content.language_code(account)
    topic = ai_content.select_topic(account, number)  # the exact category path of THIS post (rotates over the chosen ones)
    if topic:
        ai_caption.NICHE = f"a Facebook page about: {ai_content.niche_text(account)}"

    if kind == "trend" and lang != "bn":  # trending topics come from Bangladesh news in Bengali
        kind = "card"
        trend_note = "ট্রেন্ডিং পোস্ট শুধু বাংলা পেজের জন্য — এই পেজে AI কার্ড হয়েছে।"
    else:
        trend_note = ""

    if kind == "trend":
        found = trends.build_trend(brand)
        if found:
            app.require_bengali_shaping()
            image = app.make_text_card("trend", {"h": found["h"], "topic": found["topic"]}, number,
                                       out_base.with_suffix(".png"))
            return {"kind": "card", "image": image, "video": None, "info": {}, "how": f"ট্রেন্ডিং: {found['topic']}",
                    "caption": f"{found['c']}\n\n{found['tags']}", "headline": " ".join(found["h"].split()),
                    "notice": "", "trend_topic": found["topic"]}
        if when_empty == "skip":
            return None
        return card_post(account, account_id, state, out_base, tags,
                         "কোনো নিরাপদ ট্রেন্ডিং টপিক পাওয়া যায়নি (বা Gemini key নেই) — সাধারণ কার্ড হয়েছে।")

    if kind == "ai_image":
        post = ai_image_post(account, account_id, state, out_base, tags, allow_template=True)
        if post:
            return post
        if when_empty == "skip":
            return None
        return card_post(account, account_id, state, out_base, tags,
                         "AI ছবি বানানো যায়নি (Gemini key/কোটা বা ইন্টারনেট সমস্যা) — কার্ড পোস্ট হয়েছে।")

    if kind in ("image", "video"):
        is_video = kind == "video"
        note = ""
        # 1) Google Drive folder  2) the GitHub folder (accounts/<id>/images|videos)
        found, note = next_drive_file(account, media_state, is_video, out_base)
        if found:
            source, left = found["file"], found["left"]
            if is_video:
                info = app.probe_video(source)
                caption, how = media_caption(account, brand, state, source, app.video_cover(source, info), True, number, tags,
                                             found["text"], found["name"])
                return {"kind": "video", "image": None, "video": source, "info": info, "how": f"Drive ভিডিও ({found['name']}) — {how}",
                        "caption": caption, "notice": note, "queue_left": left, "drive_id": found["id"]}
            photo = app.prepare_photo(source, out_base.with_suffix(".jpg"))
            caption, how = media_caption(account, brand, state, source, photo, False, number, tags, found["text"], found["name"])
            return {"kind": "image", "image": photo, "video": None, "info": {}, "how": f"Drive ছবি ({found['name']}) — {how}",
                    "caption": caption, "notice": note, "queue_left": left, "drive_id": found["id"]}

        files = app.queue_files(adir / ("videos" if is_video else "images"),
                                app.VIDEO_EXTENSIONS if is_video else app.IMAGE_EXTENSIONS)
        if not files:
            if when_empty == "skip":
                return None
            what = "ভিডিও" if is_video else "ছবি"
            if ai_content.CURRENT_TOPIC:  # no files left: a fresh AI picture about the page's topic (not a text card)
                post = ai_image_post(account, account_id, state, out_base, tags,
                                     (note + " " if note else "") + f"কোনো {what} বাকি নেই — বিষয়ের ওপর AI ছবি পোস্ট হয়েছে। আরও ফাইল দিন!", allow_template=True)
                if post:
                    return post
            return card_post(account, account_id, state, out_base, tags,
                             (note + " " if note else "") + f"কোনো {what} বাকি নেই — কার্ড পোস্ট হয়েছে। আরও ফাইল দিন!")
        source = files[0]
        left = len(files) - 1
        if is_video:
            info = app.probe_video(source)
            caption, how = media_caption(account, brand, state, source, app.video_cover(source, info), True, number, tags)
            return {"kind": "video", "image": None, "video": source, "info": info,
                    "how": f"ভিডিও ({source.name}) — {how}", "caption": caption, "notice": note,
                    "queue_source": source, "queue_left": left}
        photo = app.prepare_photo(source, out_base.with_suffix(".jpg"))
        caption, how = media_caption(account, brand, state, source, photo, False, number, tags)
        return {"kind": "image", "image": photo, "video": None, "info": {},
                "how": f"ছবি ({source.name}) — {how}", "caption": caption, "notice": note,
                "queue_source": source, "queue_left": left}

    return card_post(account, account_id, state, out_base, tags, trend_note)


# --------------------------------------------------------------------------------------
# publishing
# --------------------------------------------------------------------------------------

def apply_account(account_id: str, account: dict, global_settings: dict) -> dict:
    """Points the shared app.py code at this account (its Page, token, brand, folders)."""
    fb = account.get("facebook") or {}
    ig = account.get("instagram") or {}
    brand = str(account.get("brandName") or account.get("name") or account_id)
    app.PAGE_ID = str(fb.get("pageId") or "").strip()
    app.SYSTEM_USER_TOKEN = str(fb.get("token") or "").strip()
    app.BRAND_BN = brand
    app.PUBLISHED_DIR = account_dir(account_id, account) / "published"
    os.environ["INSTAGRAM_USER_ID"] = str(ig.get("userId") or "").strip()
    th = account.get("threads") or {}
    pi = account.get("pinterest") or {}
    app.THREADS_ACCOUNT = {"token": str(th.get("token") or "").strip(), "userId": str(th.get("userId") or "").strip()}
    app.PINTEREST_ACCOUNT = {"token": str(pi.get("token") or "").strip(), "boardId": str(pi.get("boardId") or "").strip(),
                             "link": str(pi.get("link") or "").strip()}
    ai_caption.BRAND = brand
    ai_caption.NICHE = f"a Facebook page about: {ai_content.niche_text(account)}"
    ai_caption.KEY = str(global_settings.get("geminiKey") or os.getenv("CAPTION_AI_KEY", "")).strip()
    trends.BRAND_TAG = f"#{slug(brand)}"
    trends.HISTORY_FILE = account_dir(account_id, account) / "trend_history.json"
    return {"video": {"facebook_format": str(account.get("videoFormat") or "auto")},
            "extra": {"after_publish": account.get("afterPublish") or "move", "ai_captions": True},
            "pinterest": {}, "platforms": {}}


def fb_ready(account: dict) -> bool:
    fb = account.get("facebook") or {}
    return bool(str(fb.get("pageId") or "").strip() and str(fb.get("token") or "").strip())


def threads_ready(account: dict) -> bool:
    th = account.get("threads") or {}
    return bool(th.get("enabled") and str(th.get("token") or "").strip() and str(th.get("userId") or "").strip())


def pinterest_ready(account: dict) -> bool:
    pi = account.get("pinterest") or {}
    return bool(pi.get("enabled") and str(pi.get("token") or "").strip() and str(pi.get("boardId") or "").strip())


def sites_for(account: dict, slot: dict) -> list[str]:
    """Sites this slot will post to: asked for in the slot AND really connected on the account."""
    wanted = slot.get("platforms") or ["facebook"]
    chosen = []
    for site in SITES:
        if site not in wanted:
            continue
        if site == "facebook" and ((account.get("facebook") or {}).get("enabled", True) is False or not fb_ready(account)):
            continue
        if site == "instagram" and not ((account.get("instagram") or {}).get("enabled") and fb_ready(account)):
            continue
        if site == "threads" and not threads_ready(account):
            continue
        if site == "pinterest" and not pinterest_ready(account):
            continue
        chosen.append(site)
    return chosen


def _in_days(seconds: int) -> str:
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat(timespec="seconds")


def _days_left(iso: str) -> float | None:
    try:
        when = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
        if when.tzinfo is None:
            when = when.replace(tzinfo=timezone.utc)
        return (when - datetime.now(timezone.utc)).total_seconds() / 86400
    except Exception:
        return None


def refresh_social_tokens(store, account_id: str, account: dict, args) -> None:
    """Threads (60 days) and Pinterest (30 days) tokens expire; renew them before that so posting never stops."""
    if args.dry_run:
        return
    th = account.get("threads") or {}
    if th.get("enabled") and th.get("token"):
        left = _days_left(th.get("expiresAt")) if th.get("expiresAt") else None
        if left is not None and left < TH_REFRESH_DAYS:
            try:
                new = P.threads_refresh(str(th["token"]))
                fields = {"threads": {"token": new["token"], "expiresAt": _in_days(new["expiresIn"])}}
                store.patch_account(account_id, fields)
                account["threads"] = {**th, **fields["threads"]}
                print(f"[{account_id}] Threads token renewed")
            except Exception as exc:
                print(f"[{account_id}] Threads token renewal failed: {type(exc).__name__}: {str(exc)[:200]}", file=sys.stderr)
    pi = account.get("pinterest") or {}
    if pi.get("enabled") and pi.get("token"):
        left = _days_left(pi.get("expiresAt")) if pi.get("expiresAt") else None
        if left is not None and left < PIN_REFRESH_DAYS:
            app_id, app_secret = os.getenv("PINTEREST_APP_ID", "").strip(), os.getenv("PINTEREST_APP_SECRET", "").strip()
            if not (app_id and app_secret and pi.get("refreshToken")):
                print(f"[{account_id}] Pinterest token expires in {left:.0f} days — open the dashboard (it renews it) "
                      f"or add PINTEREST_APP_ID / PINTEREST_APP_SECRET GitHub secrets", file=sys.stderr)
                return
            try:
                new = P.pinterest_refresh(app_id, app_secret, str(pi["refreshToken"]))
                fields = {"pinterest": {"token": new["token"], "refreshToken": new["refreshToken"], "expiresAt": _in_days(new["expiresIn"])}}
                store.patch_account(account_id, fields)
                account["pinterest"] = {**pi, **fields["pinterest"]}
                print(f"[{account_id}] Pinterest token renewed")
            except Exception as exc:
                print(f"[{account_id}] Pinterest token renewal failed: {type(exc).__name__}: {str(exc)[:200]}", file=sys.stderr)


def process_slot(store, account_id: str, account: dict, slot: dict, now: datetime, state: dict, settings: dict,
                 args, secrets: list[str], media_state: dict | None = None) -> None:
    media_state = media_state if media_state is not None else {}
    sid = str(slot.get("id"))
    base_log = {"accountId": account_id, "accountName": account.get("name") or account_id, "slotId": sid,
                "slotTime": slot.get("time") or "", "kind": slot.get("kind") or "card", "dryRun": bool(args.dry_run)}
    state.setdefault("done", {})
    state.setdefault("attempts", {})
    print(f"\n=== {account.get('name') or account_id} / {sid} ({slot.get('time')}, {slot.get('kind')}) ===")

    sites = sites_for(account, slot)
    if not sites:
        wanted = slot.get("platforms") or ["facebook"]
        if "facebook" in wanted and len(wanted) == 1 and not fb_ready(account) and (account.get("facebook") or {}).get("enabled", True) is not False:
            store.add_log({**base_log, "status": "failed", "message": "Page ID বা Token বসানো নেই। অ্যাকাউন্ট সেটিংসে গিয়ে বসান।"})
            state["done"][sid] = "failed"
            return
        store.add_log({**base_log, "status": "skipped", "message": "এই পোস্টে কোনো সক্রিয় প্ল্যাটফর্ম নেই (বন্ধ বা সংযুক্ত নয়)।"})
        state["done"][sid] = "skipped"
        return

    try:
        settings_for_app = apply_account(account_id, account, settings)
        post = build_post(account_id, account, slot, now, state, settings, media_state)
    except Exception as exc:
        traceback.print_exc()
        state["attempts"][sid] = int(state["attempts"].get(sid, 0)) + 1
        store.add_log({**base_log, "status": "failed", "message": "পোস্ট বানাতে সমস্যা: " + redact(f"{type(exc).__name__}: {exc}", secrets)})
        return
    if post is None:
        store.add_log({**base_log, "status": "skipped", "message": "মিডিয়া/ট্রেন্ড নেই এবং 'খালি থাকলে' = বাদ দিন, তাই এই পোস্ট বাদ গেছে।"})
        state["done"][sid] = "skipped"
        return

    if ai_content.CURRENT_TOPIC:
        post["how"] = f"{post['how']} | বিষয়: {ai_content.CURRENT_TOPIC['en']}"
    fixed_line = str(account.get("fixedLine") or "").strip()
    if fixed_line and fixed_line not in post["caption"]:  # the same line/link under every post (the AI caption above it stays different)
        post["caption"] = f"{post['caption'].rstrip()}\n\n{fixed_line}"
    print(f"Kind: {post['kind']}  Source: {post['how']}")
    if post.get("notice"):
        print(f"Note: {post['notice']}")
    print("Caption:\n" + post["caption"])

    results, errors = {}, {}
    pub_state: dict = {}
    for site in sites:
        try:
            if args.dry_run:
                results[site] = app.dry_run_site(site, post, settings_for_app)
            else:
                results[site] = app.run_site(site, post, settings_for_app, pub_state)
            print(f"[{site}] {results[site]}")
        except Exception as exc:
            errors[site] = redact(f"{type(exc).__name__}: {exc}", secrets)[:400]
            print(f"[{site}] ERROR: {errors[site]}", file=sys.stderr)

    comment_note = ""
    comment = pick_comment(account, zlib.crc32(f"{sid}{now:%Y%m%d}".encode()))
    if comment and "facebook" in results:
        if args.dry_run:
            comment_note = f"কমেন্ট দেওয়া হতো: {comment[:80]}"
        elif pub_state.get("fb_object_id"):
            try:
                print(f"[comment] {app.facebook_comment(post, comment, pub_state)}")
                comment_note = "কমেন্ট দেওয়া হয়েছে ✓"
            except Exception as exc:  # a failed comment never fails the post itself
                reason = redact(f"{type(exc).__name__}: {exc}", secrets)[:300]
                hint = " — Token-এ pages_manage_engagement অনুমতি নেই; Meta Configuration-এ তা যোগ করে Facebook লগইন বোতামে আবার লগইন করুন" if ("(#200)" in reason or "permission" in reason.lower()) else ""
                comment_note = f"কমেন্ট ব্যর্থ: {reason}{hint}"
                print(f"[comment] {comment_note}", file=sys.stderr)

    ok = bool(results)
    status = "dry-run" if args.dry_run else ("failed" if not ok else ("partial" if errors else "ok"))
    notes = [post.get("notice") or "", f"উৎস: {post['how']}", comment_note]
    if post.get("queue_left") is not None and post["queue_left"] <= 3:
        notes.append(f"⚠ আর মাত্র {post['queue_left']}টা ফাইল বাকি — আরও আপলোড করুন।")
    for site, err in errors.items():
        notes.append(f"{site} ব্যর্থ: {err}")
    store.add_log({**base_log, "status": status, "caption": post["caption"][:160], "results": results,
                   "errors": errors, "message": " | ".join(n for n in notes if n)})

    if args.dry_run:
        return
    if ok:
        state["done"][sid] = "ok" if not errors else "partial"
        app.finish_queue(post, settings_for_app)
        remember_idea(state, post.get("idea") or "")
        if post.get("drive_id"):
            media_state["driveUsed"] = (list(media_state.get("driveUsed") or []) + [post["drive_id"]])[-DRIVE_USED_KEEP:]
            store.set_state(f"{account_id}__media", media_state)
        if post.get("trend_topic"):
            trends.remember(post["trend_topic"], now.date())
    else:
        attempts = int(state["attempts"].get(sid, 0)) + 1
        state["attempts"][sid] = attempts
        if attempts >= MAX_ATTEMPTS:
            state["done"][sid] = "failed"
            if post.get("drive_id"):  # this file keeps failing: skip it from now on so the next file gets its turn
                media_state["driveBad"] = (list(media_state.get("driveBad") or []) + [post["drive_id"]])[-200:]
                store.set_state(f"{account_id}__media", media_state)
                store.add_log({**base_log, "status": "skipped", "message": f"ফাইলটা ({post.get('how','')[:80]}) {MAX_ATTEMPTS} বার ব্যর্থ হওয়ায় বাদ দেওয়া হলো; পরের পোস্টে পরের ফাইল যাবে।"})


# --------------------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------------------

def main() -> int:
    parser = argparse.ArgumentParser(description="Publish the posts that are due, for every account in the dashboard.")
    parser.add_argument("--account", default="", help="Only this account id (default: all)")
    parser.add_argument("--slot", default="", help="Run exactly this plan slot now (needs --account)")
    parser.add_argument("--dry-run", action="store_true", help="Build everything, publish nothing")
    parser.add_argument("--local", help="Test mode: read/write this JSON file instead of Firestore")
    parser.add_argument("--now", help='Pretend it is this local time, e.g. "2026-01-05 10:00" (testing)')
    args = parser.parse_args()
    if args.slot and not args.account:
        raise RuntimeError("--slot needs --account")

    store = open_store(args.local)
    settings = store.get_settings()
    accounts = store.list_accounts()
    print(f"Accounts found: {len(accounts)}")
    ai_caption.KEY = str(settings.get("geminiKey") or os.getenv("CAPTION_AI_KEY", "")).strip()  # also correct for the heartbeat when no page is due
    failed = 0

    for account_id, account in sorted(accounts.items()):
        if args.account and account_id != args.account:
            continue
        if account.get("enabled", True) is False and not args.slot:
            continue
        try:
            tz = ZoneInfo(str(account.get("timezone") or "Asia/Dhaka"))
        except Exception:
            tz = ZoneInfo("Asia/Dhaka")
        if args.now:
            now = datetime.strptime(args.now, "%Y-%m-%d %H:%M").replace(tzinfo=tz)
        else:
            now = datetime.now(tz)
        state = store.get_state(account_id)
        if state.get("date") != now.date().isoformat():  # a new day: forget yesterday's "done" list, keep counters
            state = {"date": now.date().isoformat(), "done": {}, "attempts": {}, "counters": state.get("counters", {}),
                     "history": state.get("history", [])}
        media_state = store.get_state(f"{account_id}__media")
        slots = due_slots(account, now, state, args.slot or None)
        if not slots:
            print(f"[{account.get('name') or account_id}] nothing due at {now:%H:%M}")
            continue
        fb = account.get("facebook") or {}
        refresh_social_tokens(store, account_id, account, args)
        th, pi = account.get("threads") or {}, account.get("pinterest") or {}
        secrets = [str(fb.get("token") or ""), str(th.get("token") or ""), str(pi.get("token") or ""), str(pi.get("refreshToken") or ""),
                   str(settings.get("geminiKey") or ""), os.getenv("CAPTION_AI_KEY", ""), os.getenv("PINTEREST_APP_SECRET", "")]
        for slot in slots:
            try:
                process_slot(store, account_id, account, slot, now, state, settings, args, secrets, media_state)
            except Exception as exc:  # one bad slot must never stop the others
                failed += 1
                traceback.print_exc()
                store.add_log({"accountId": account_id, "accountName": account.get("name") or account_id,
                               "slotId": str(slot.get("id")), "status": "failed",
                               "message": redact(f"{type(exc).__name__}: {exc}", secrets)})
            if not args.dry_run or args.local:
                store.set_state(account_id, state)  # saved after EVERY slot: a crash can never cause a double post

    if not args.dry_run:
        store.set_state("_runner", {"lastRun": now_iso(), "dryRun": False,
                                    "geminiKeySet": bool(ai_caption.KEY), "aiError": ai_content.LAST_AI_ERROR.get("msg", "")[:200],
                                    "serviceEmail": drive.service_email(os.getenv("FIREBASE_SERVICE_ACCOUNT", ""))})
    if hasattr(store, "prune_logs"):
        store.prune_logs()
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
