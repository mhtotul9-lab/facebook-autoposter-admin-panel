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
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import ai_caption
import app
import platforms as P
import trends
from content import CONTENT
from store import now_iso, open_store

HERE = Path(__file__).resolve().parent
GRACE_MINUTES = 90      # a slot is still posted up to 90 minutes late (GitHub can start a run late)
MAX_ATTEMPTS = 3        # a post that keeps failing is tried 3 times, then given up for the day
SITES = ("facebook", "instagram")
KINDS = ("image", "video", "card", "trend")

GENERIC_PHOTO = ["এই ছবিটা আপনার কেমন লাগল? 😍 কমেন্টে জানান!", "সবার আগে কী চোখে পড়ল? 👀 আপনার মতামত লিখুন!",
                 "আপনার পছন্দ হলে একটা প্রতিক্রিয়া দিন ❤️ আর কমেন্টে বলুন কেন ভালো লাগল!"]
GENERIC_VIDEO = ["ভিডিওটা শেষ পর্যন্ত দেখেছেন তো? 🎬 আপনার মতামত কমেন্টে লিখুন!",
                 "ভিডিওটা কেমন লাগল? 😊 কমেন্টে জানান!"]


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

def card_post(account: dict, account_id: str, state: dict, out_base: Path, tags: str, notice: str = "") -> dict:
    """A text card. Uses the account's own texts, or the built-in Bengali texts when asked."""
    counters = state.setdefault("counters", {})
    number = int(counters.get("card", 0))
    counters["card"] = number + 1
    app.require_bengali_shaping()
    custom = [c for c in (account.get("customCards") or []) if isinstance(c, dict) and str(c.get("h", "")).strip()]
    if account.get("cardSource") == "builtin" or not custom:
        if account.get("cardSource") != "builtin" and not custom:
            notice = notice or "এই অ্যাকাউন্টে নিজের কার্ড-লেখা নেই, তাই ডিফল্ট লেখা ব্যবহার হয়েছে।"
        ptype = app.pick(app.TYPES, number, "type")
        item = app.pick(CONTENT[ptype], number // len(app.TYPES), f"item-{ptype}")
    else:
        ptype = "custom"
        item = app.pick(custom, number, f"custom-{account_id}")
        opts = [str(o).strip() for o in (item.get("opts") or []) if str(o).strip()]
        item = {"h": str(item["h"]), "c": str(item.get("c") or "").strip(), "opts": opts[:2] if len(opts) >= 2 else None}
        app.BADGES["custom"] = str(account.get("cardBadge") or "আজকের কথা")
        app.CARD_CTA["custom"] = "আপনার মতামত কমেন্টে লিখুন"
    image = app.make_text_card(ptype, item, number, out_base.with_suffix(".png"))
    caption = f"{item['c']}\n\n{tags}".strip() if item.get("c") else tags
    return {"kind": "card", "image": image, "video": None, "info": {}, "caption": caption, "how": "text card",
            "headline": " ".join(item["h"].split()), "notice": notice}


def build_post(account_id: str, account: dict, slot: dict, now: datetime, state: dict, settings: dict) -> dict | None:
    """Returns the post to publish, or None when the slot should be skipped."""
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
    ai_on = account.get("aiCaptions", True) is not False
    extra = {"extra": {"ai_captions": ai_on, "after_publish": account.get("afterPublish") or "move"}}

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

    if kind in ("image", "video"):
        is_video = kind == "video"
        files = app.queue_files(adir / ("videos" if is_video else "images"),
                                app.VIDEO_EXTENSIONS if is_video else app.IMAGE_EXTENSIONS)
        if not files:
            if when_empty == "skip":
                return None
            return card_post(account, account_id, state, out_base, tags,
                             f"{'videos' if is_video else 'images'} ফোল্ডার খালি — কার্ড পোস্ট হয়েছে। আরও ফাইল আপলোড করুন!")
        source = files[0]
        left = len(files) - 1
        if is_video:
            info = app.probe_video(source)
            default = f"{app.pick(account.get('defaultCaptions') or GENERIC_VIDEO, number, 'vcap')}\n\n{tags}"
            caption, how = app.queue_caption(source, app.video_cover(source, info), default, tags, {"extra": extra["extra"]}, {})
            return {"kind": "video", "image": None, "video": source, "info": info,
                    "how": f"ভিডিও ({source.name}) — {how}", "caption": caption, "notice": "",
                    "queue_source": source, "queue_left": left}
        photo = app.prepare_photo(source, out_base.with_suffix(".jpg"))
        default = f"{app.pick(account.get('defaultCaptions') or GENERIC_PHOTO, number, 'pcap')}\n\n{tags}"
        caption, how = app.queue_caption(source, photo, default, tags, {"extra": extra["extra"]}, {})
        return {"kind": "image", "image": photo, "video": None, "info": {},
                "how": f"ছবি ({source.name}) — {how}", "caption": caption, "notice": "",
                "queue_source": source, "queue_left": left}

    return card_post(account, account_id, state, out_base, tags)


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
    niche = str(account.get("niche") or "").strip()
    ai_caption.BRAND = brand
    if niche:
        ai_caption.NICHE = f"a Facebook page about: {niche}"
    ai_caption.KEY = str(global_settings.get("geminiKey") or os.getenv("CAPTION_AI_KEY", "")).strip()
    trends.BRAND_TAG = f"#{slug(brand)}"
    trends.HISTORY_FILE = account_dir(account_id, account) / "trend_history.json"
    return {"video": {"facebook_format": str(account.get("videoFormat") or "auto")},
            "extra": {"after_publish": account.get("afterPublish") or "move", "ai_captions": True},
            "pinterest": {}, "platforms": {}}


def sites_for(account: dict, slot: dict) -> list[str]:
    wanted = slot.get("platforms") or ["facebook"]
    chosen = []
    for site in SITES:
        if site not in wanted:
            continue
        if site == "facebook" and (account.get("facebook") or {}).get("enabled", True) is False:
            continue
        if site == "instagram" and not (account.get("instagram") or {}).get("enabled"):
            continue
        chosen.append(site)
    return chosen


def process_slot(store, account_id: str, account: dict, slot: dict, now: datetime, state: dict, settings: dict,
                 args, secrets: list[str]) -> None:
    sid = str(slot.get("id"))
    base_log = {"accountId": account_id, "accountName": account.get("name") or account_id, "slotId": sid,
                "slotTime": slot.get("time") or "", "kind": slot.get("kind") or "card", "dryRun": bool(args.dry_run)}
    state.setdefault("done", {})
    state.setdefault("attempts", {})
    print(f"\n=== {account.get('name') or account_id} / {sid} ({slot.get('time')}, {slot.get('kind')}) ===")

    sites = sites_for(account, slot)
    if not sites:
        store.add_log({**base_log, "status": "skipped", "message": "এই পোস্টে কোনো সক্রিয় প্ল্যাটফর্ম নেই (Facebook/Instagram বন্ধ বা সংযুক্ত নয়)।"})
        state["done"][sid] = "skipped"
        return
    fb = account.get("facebook") or {}
    if not str(fb.get("pageId") or "").strip() or not str(fb.get("token") or "").strip():
        store.add_log({**base_log, "status": "failed", "message": "Page ID বা Token বসানো নেই। অ্যাকাউন্ট সেটিংসে গিয়ে বসান।"})
        state["done"][sid] = "failed"
        return

    try:
        settings_for_app = apply_account(account_id, account, settings)
        post = build_post(account_id, account, slot, now, state, settings)
    except Exception as exc:
        traceback.print_exc()
        state["attempts"][sid] = int(state["attempts"].get(sid, 0)) + 1
        store.add_log({**base_log, "status": "failed", "message": "পোস্ট বানাতে সমস্যা: " + redact(f"{type(exc).__name__}: {exc}", secrets)})
        return
    if post is None:
        store.add_log({**base_log, "status": "skipped", "message": "মিডিয়া/ট্রেন্ড নেই এবং 'খালি থাকলে' = বাদ দিন, তাই এই পোস্ট বাদ গেছে।"})
        state["done"][sid] = "skipped"
        return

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

    ok = bool(results)
    status = "dry-run" if args.dry_run else ("failed" if not ok else ("partial" if errors else "ok"))
    notes = [post.get("notice") or "", f"উৎস: {post['how']}"]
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
        if post.get("trend_topic"):
            trends.remember(post["trend_topic"], now.date())
    else:
        attempts = int(state["attempts"].get(sid, 0)) + 1
        state["attempts"][sid] = attempts
        if attempts >= MAX_ATTEMPTS:
            state["done"][sid] = "failed"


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
            state = {"date": now.date().isoformat(), "done": {}, "attempts": {}, "counters": state.get("counters", {})}
        slots = due_slots(account, now, state, args.slot or None)
        if not slots:
            print(f"[{account.get('name') or account_id}] nothing due at {now:%H:%M}")
            continue
        fb = account.get("facebook") or {}
        secrets = [str(fb.get("token") or ""), str(settings.get("geminiKey") or ""), os.getenv("CAPTION_AI_KEY", "")]
        for slot in slots:
            try:
                process_slot(store, account_id, account, slot, now, state, settings, args, secrets)
            except Exception as exc:  # one bad slot must never stop the others
                failed += 1
                traceback.print_exc()
                store.add_log({"accountId": account_id, "accountName": account.get("name") or account_id,
                               "slotId": str(slot.get("id")), "status": "failed",
                               "message": redact(f"{type(exc).__name__}: {exc}", secrets)})
            if not args.dry_run or args.local:
                store.set_state(account_id, state)  # saved after EVERY slot: a crash can never cause a double post

    store.set_state("_runner", {"lastRun": now_iso(), "dryRun": bool(args.dry_run)}) if not args.dry_run else None
    if hasattr(store, "prune_logs"):
        store.prune_logs()
    return 1 if failed else 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
