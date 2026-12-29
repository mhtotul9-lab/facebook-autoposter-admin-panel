#!/usr/bin/env python3
"""Jolrasi autoposter v4 (Facebook + optional Instagram, Pinterest, your own pictures and videos).

The v3 behaviour below is unchanged by default: with no settings.json and no videos, it posts exactly as before.

Jolrasi Facebook autoposter v3 — funny / question / meme / poll posts, never the same twice.

Every run makes ONE post:
  1. Picks a post type (funny, question, meme, choice, quote, tip, fill-in-the-blank) —
     each type appears once before any type repeats.
  2. Picks a text for that type — each text appears once before any repeats.
  3. Makes the picture:
       * your own pictures from images/ (some posts, if you uploaded any), or
       * an AI cartoon (only if GEMINI_API_KEY is set; funny + meme posts only), or
       * a bold Bengali text card (always works, costs nothing).
  4. Publishes it to the Page. No post ever asks people to inbox.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import random
import shutil
import subprocess
import sys
from datetime import date, datetime
from pathlib import Path
from urllib.parse import quote
from zoneinfo import ZoneInfo

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps, features

import ai_caption
import platforms as P
import trends
from content import BADGES, CARD_CTA, CONTENT, PHOTO_CAPTIONS, TAG_SETS, VIDEO_CAPTIONS
from content_extra import (EXTRA_BADGES, EXTRA_CONTENT, EXTRA_CTA, EXTRA_PHOTO_CAPTIONS, EXTRA_TAGS,
                           EXTRA_VIDEO_CAPTIONS)

GRAPH_VERSION = "v26.0"
W, H = 1080, 1350  # 4:5 portrait — takes more space in the Facebook feed
HERE = Path(__file__).resolve().parent
FONT_DIR = HERE / "fonts"
OUTPUT_DIR = Path("generated")
PHOTO_DIRS = [Path("images"), Path("product-images")]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
EPOCH = date(2026, 1, 1)
SLOTS = ("morning", "midday", "evening")  # the original 3 daily posts (numbering must never change)
# The extra posts. New names are added at the END so the numbering of the older ones never changes.
# Daily plan: 5 picture posts (img1-img5), 1 video, 2 trending posts (trend1, trend2) + 2 classic cards (morning, evening).
# campus / fashion / life are no longer scheduled, but can still be run by hand.
EXTRA_SLOTS = ("img1", "img2", "img3", "video", "campus", "fashion", "life", "img4", "img5", "trend1", "trend2")
ALL_SLOTS = SLOTS + EXTRA_SLOTS

BRAND_BN = os.getenv("BRAND_NAME_BN", "𝕵𝖔𝖑𝖗𝖆𝖘𝖎")
PAGE_ID = os.getenv("FACEBOOK_PAGE_ID", "").strip()
THREADS_ACCOUNT: dict = {}    # set per account by runner.apply_account(): {"token","userId"}
PINTEREST_ACCOUNT: dict = {}  # {"token","boardId","link"}
SYSTEM_USER_TOKEN = os.getenv("META_SYSTEM_USER_TOKEN", "").strip()
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "").strip()
GEMINI_IMAGE_MODEL = os.getenv("GEMINI_IMAGE_MODEL", "").strip() or "gemini-3.1-flash-lite-image"

TYPES = list(CONTENT.keys())  # the original post types — never changed
BADGES.update(EXTRA_BADGES)  # labels for the extra post types (the original ones stay as they were)
CARD_CTA.update(EXTRA_CTA)

# (top, bottom, panel, ink, accent, accent_ink)
PALETTES = [
    ((255, 214, 102), (255, 150, 79), (255, 252, 245), (60, 30, 20), (214, 40, 57), (255, 255, 255)),
    ((126, 87, 194), (72, 52, 160), (252, 248, 255), (45, 25, 80), (255, 193, 7), (45, 25, 80)),
    ((38, 166, 154), (0, 105, 120), (246, 255, 252), (10, 60, 64), (255, 112, 67), (255, 255, 255)),
    ((255, 138, 176), (233, 30, 99), (255, 246, 250), (90, 10, 40), (255, 235, 59), (90, 10, 40)),
    ((79, 172, 254), (0, 120, 215), (245, 250, 255), (10, 40, 90), (255, 160, 0), (10, 40, 90)),
    ((129, 199, 132), (46, 125, 50), (247, 255, 245), (20, 60, 25), (255, 87, 34), (255, 255, 255)),
    ((255, 112, 67), (191, 54, 12), (255, 248, 240), (80, 25, 10), (255, 213, 79), (80, 25, 10)),
    ((98, 70, 150), (30, 25, 70), (255, 245, 250), (50, 20, 70), (0, 229, 255), (20, 20, 60)),
    ((244, 143, 177), (171, 71, 188), (255, 247, 255), (74, 20, 100), (255, 238, 88), (74, 20, 100)),
    ((255, 202, 40), (245, 124, 0), (255, 253, 240), (70, 40, 0), (0, 150, 136), (255, 255, 255)),
    ((100, 181, 246), (171, 71, 188), (250, 248, 255), (40, 20, 80), (255, 167, 38), (40, 20, 80)),
    ((239, 83, 80), (136, 14, 79), (255, 245, 245), (80, 10, 30), (255, 241, 118), (80, 10, 30)),
]
PATTERNS = ("dots", "stripes", "circles", "plain")


# --------------------------------------------------------------------------------------
# "Never the same twice" picking (no database needed)
# --------------------------------------------------------------------------------------

def post_number(post_date: date, slot: str) -> int:
    return (post_date - EPOCH).days * len(SLOTS) + SLOTS.index(slot)


def _shuffled(length: int, salt: str, cycle: int) -> list[int]:
    order = list(range(length))
    random.Random(f"{salt}-{cycle}").shuffle(order)
    return order


def _order(length: int, salt: str, cycle: int) -> list[int]:
    if length == 2:
        return [0, 1]
    order = _shuffled(length, salt, cycle)
    if cycle > 0 and length > 2:
        previous_last = _shuffled(length, salt, cycle - 1)[-1]
        if order[0] == previous_last:
            order[0], order[1] = order[1], order[0]
    return order


def pick(items: list, number: int, salt: str):
    """Every item is used once before any item is used again; never twice in a row."""
    if not items:
        raise ValueError(f"Nothing to pick from for '{salt}'.")
    cycle, position = divmod(number, len(items))
    return items[_order(len(items), salt, cycle)[position]]


# --------------------------------------------------------------------------------------
# Fonts and text helpers
# --------------------------------------------------------------------------------------

def require_bengali_shaping() -> None:
    if not features.check("raqm"):
        raise RuntimeError(
            "Pillow has no complex-text support (libraqm/fribidi), so Bengali letters would be drawn "
            "wrongly. On Ubuntu run: sudo apt-get install -y libfribidi0   (the workflow already does this)."
        )


def headline_font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / "BalooDa2_800ExtraBold.ttf"), size)


def brand_font(size: int) -> ImageFont.FreeTypeFont:
    """Only this font can draw the fancy page name (Bengali fonts have no such letters)."""
    return ImageFont.truetype(str(FONT_DIR / "FreeSerif.ttf"), size)


def body_font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(FONT_DIR / "HindSiliguri_700Bold.ttf"), size)


def blend(a, b, t: float) -> tuple[int, int, int]:
    return tuple(round(a[i] * (1 - t) + b[i] * t) for i in range(3))


def luminance(c) -> float:
    return 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]


def wrap(draw: ImageDraw.ImageDraw, text: str, font, max_w: int) -> list[str]:
    lines: list[str] = []
    current = ""
    for word in text.split():
        trial = f"{current} {word}".strip()
        if draw.textlength(trial, font=font) <= max_w or not current:
            current = trial
        else:
            lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def fit_text(draw, text: str, max_w: int, max_h: int, max_size: int, min_size: int, maker=headline_font,
             spacing: float = 1.32):
    """Largest font size where the wrapped text fits inside the box."""
    flat = " ".join(text.split())
    for size in range(max_size, min_size - 1, -4):
        font = maker(size)
        lines = wrap(draw, flat, font, max_w)
        widest = max(draw.textlength(line, font=font) for line in lines)
        if widest <= max_w and len(lines) * size * spacing <= max_h:
            return font, lines, size
    font = maker(min_size)
    return font, wrap(draw, flat, font, max_w), min_size


def draw_centered_lines(draw, lines, font, size, box, fill, spacing: float = 1.32) -> None:
    x0, y0, x1, y1 = box
    total = len(lines) * size * spacing
    y = y0 + (y1 - y0 - total) / 2
    for line in lines:
        w = draw.textlength(line, font=font)
        draw.text((x0 + (x1 - x0 - w) / 2, y), line, font=font, fill=fill)
        y += size * spacing


# --------------------------------------------------------------------------------------
# Card drawing
# --------------------------------------------------------------------------------------

def draw_background(img: Image.Image, pal, pattern: str, rng: random.Random) -> None:
    top, bottom, panel, ink, accent, _ = pal
    draw = ImageDraw.Draw(img)
    for y in range(H):
        draw.line((0, y, W, y), fill=blend(top, bottom, y / (H - 1)))
    light = blend(top, (255, 255, 255), 0.28)
    if pattern == "dots":
        for gx in range(0, W + 60, 90):
            for gy in range(0, H + 60, 90):
                draw.ellipse((gx - 9, gy - 9, gx + 9, gy + 9), fill=light)
    elif pattern == "stripes":
        for offset in range(-H, W, 120):
            draw.line((offset, H, offset + H, 0), fill=light, width=34)
    elif pattern == "circles":
        for _ in range(12):
            r = rng.randint(60, 190)
            x, y = rng.randint(-r, W), rng.randint(-r, H)
            draw.ellipse((x, y, x + 2 * r, y + 2 * r), fill=blend(top, bottom, rng.uniform(0.3, 0.9)))


def draw_badge(draw, pal, text: str, y: int = 70) -> None:
    _, _, _, _, accent, accent_ink = pal
    font = body_font(44)
    w = draw.textlength(text, font=font)
    x0 = (W - w) / 2 - 44
    draw.rounded_rectangle((x0, y, x0 + w + 88, y + 84), radius=42, fill=accent)
    draw.text(((W - w) / 2, y + 8), text, font=font, fill=accent_ink)


def draw_footer(draw, pal, cta: str | None) -> None:
    top, bottom, panel, ink, accent, accent_ink = pal
    colour = ink if luminance(bottom) > 150 else (255, 255, 255)
    y = 1178
    if cta:
        font = body_font(42)
        w = draw.textlength(cta, font=font)
        draw.text(((W - w) / 2, y), cta, font=font, fill=colour)
        y += 74
    font = brand_font(50)
    w = draw.textlength(BRAND_BN, font=font)
    draw.text(((W - w) / 2, min(y, 1275)), BRAND_BN, font=font, fill=blend(colour, bottom, 0.08))


def draw_panel(draw, box, pal, shadow: int = 14) -> None:
    _, _, panel, ink, accent, _ = pal
    x0, y0, x1, y1 = box
    draw.rounded_rectangle((x0 + shadow, y0 + shadow, x1 + shadow, y1 + shadow), radius=56, fill=blend(ink, (0, 0, 0), 0.3))
    draw.rounded_rectangle(box, radius=56, fill=panel, outline=ink, width=6)


def draw_face(draw, cx: int, cy: int, r: int, skin, hair, rng: random.Random) -> None:
    draw.ellipse((cx - r, cy - r, cx + r, cy + r), fill=skin, outline=(40, 25, 20), width=4)
    draw.pieslice((cx - r - 3, cy - r - 8, cx + r + 3, cy + r - 4), 180, 360, fill=hair)
    eye = r // 6
    draw.ellipse((cx - r // 2 - eye, cy - eye, cx - r // 2 + eye, cy + eye), fill=(30, 20, 20))
    draw.ellipse((cx + r // 2 - eye, cy - eye, cx + r // 2 + eye, cy + eye), fill=(30, 20, 20))
    draw.arc((cx - r // 2, cy, cx + r // 2, cy + r // 1.3), 20, 160, fill=(120, 30, 40), width=5)


def layout_center(draw, item, ptype, pal, rng) -> None:
    _, _, panel, ink, accent, _ = pal
    box = (70, 200, 1010, 1130)
    draw_panel(draw, box, pal)
    # corner decorations
    draw.ellipse((box[0] - 40, box[1] - 40, box[0] + 70, box[1] + 70), fill=accent, outline=ink, width=5)
    draw.ellipse((box[2] - 70, box[3] - 70, box[2] + 40, box[3] + 40), fill=accent, outline=ink, width=5)
    font, lines, size = fit_text(draw, item["h"], 800, 640, 120, 56)
    draw_centered_lines(draw, lines, font, size, (140, 280, 940, 1000), ink)
    draw.rounded_rectangle((440, 1020, 640, 1036), radius=8, fill=accent)


def layout_quote(draw, item, ptype, pal, rng) -> None:
    _, _, panel, ink, accent, _ = pal
    box = (70, 190, 1010, 1140)
    draw_panel(draw, box, pal)
    draw.text((130, 200), "“", font=headline_font(300), fill=accent)
    font, lines, size = fit_text(draw, item["h"], 780, 560, 92, 50)
    draw_centered_lines(draw, lines, font, size, (150, 430, 930, 1010), ink)
    draw.rounded_rectangle((440, 1040, 640, 1054), radius=7, fill=accent)
    f = brand_font(46)
    t = f"— {BRAND_BN}"
    draw.text(((W - draw.textlength(t, font=f)) / 2, 1068), t, font=f, fill=ink)


def layout_trend(draw, item, ptype, pal, rng) -> None:
    """Trending post: the topic name sits in a coloured pill at the top, so people see at once what it is about."""
    _, _, panel, ink, accent, accent_ink = pal
    draw_panel(draw, (70, 200, 1010, 1130), pal)
    topic = " ".join(str(item.get("topic", "")).split())
    size = 58
    while size > 34 and draw.textlength(topic, font=body_font(size)) > 760:
        size -= 3
    font = body_font(size)
    while len(topic) > 8 and draw.textlength(topic, font=font) > 760:
        topic = topic[:-2].rstrip() + "…"
    w = draw.textlength(topic, font=font)
    pill_h = int(size * 1.9)
    x0, y0 = (W - w) / 2 - 46, 245
    draw.rounded_rectangle((x0, y0, x0 + w + 92, y0 + pill_h), radius=pill_h // 2, fill=accent)
    draw.text(((W - w) / 2, y0 + int(size * 0.18)), topic, font=font, fill=accent_ink)
    top = y0 + pill_h + 50
    font, lines, hsize = fit_text(draw, item["h"], 780, 1060 - top, 96, 48)
    draw_centered_lines(draw, lines, font, hsize, (150, top, 930, 1060), ink)
    draw.rounded_rectangle((440, 1088, 640, 1102), radius=7, fill=accent)


def layout_bubbles(draw, item, ptype, pal, rng) -> None:
    _, _, panel, ink, accent, accent_ink = pal
    lines = [ln.strip() for ln in item["h"].split("\n") if ln.strip()]
    max_w = 700
    size = 100
    while size > 44:
        font = headline_font(size)
        wrapped = [wrap(draw, ln, font, max_w) for ln in lines]
        total = sum(len(w) * size * 1.3 + 90 for w in wrapped) + 50 * (len(lines) - 1)
        if total <= 880:
            break
        size -= 4
    font = headline_font(size)
    wrapped = [wrap(draw, ln, font, max_w) for ln in lines]
    block_heights = [len(w) * size * 1.3 + 90 for w in wrapped]
    total = sum(block_heights) + 50 * (len(lines) - 1)
    y = 210 + (900 - total) / 2
    skins = [(255, 214, 170), (234, 178, 130), (200, 140, 100)]
    hairs = [(40, 30, 30), (60, 35, 25), (25, 20, 35)]
    for i, wl in enumerate(wrapped):
        bh = block_heights[i]
        bw = max(draw.textlength(t, font=font) for t in wl) + 100
        left = i % 2 == 0
        x0 = 210 if left else W - 210 - bw
        fill = panel if left else accent
        text_colour = ink if left else pal[5]
        draw.rounded_rectangle((x0 + 8, y + 8, x0 + bw + 8, y + bh + 8), radius=50, fill=blend(ink, (0, 0, 0), 0.3))
        draw.rounded_rectangle((x0, y, x0 + bw, y + bh), radius=50, fill=fill, outline=ink, width=5)
        ty = y + 45
        for t in wl:
            draw.text((x0 + 50, ty), t, font=font, fill=text_colour)
            ty += size * 1.3
        cx = 120 if left else W - 120
        draw_face(draw, cx, int(y + bh / 2), 62, skins[(i + rng.randint(0, 2)) % 3], hairs[(i + rng.randint(0, 2)) % 3], rng)
        tail_x = x0 if left else x0 + bw
        d = -1 if left else 1
        cy = y + bh / 2
        draw.polygon([(tail_x, cy - 18), (tail_x, cy + 18), (tail_x + d * 30, cy)], fill=fill, outline=ink)
        y += bh + 50


def layout_vs(draw, item, ptype, pal, rng) -> None:
    _, _, panel, ink, accent, accent_ink = pal
    head_box = (70, 150, 1010, 500)
    draw_panel(draw, head_box, pal, shadow=10)
    font, lines, size = fit_text(draw, item["h"], 820, 260, 96, 52)
    draw_centered_lines(draw, lines, font, size, (130, 170, 950, 480), ink)
    opts = item["opts"]
    boxes = [(70, 560, 525, 1150), (555, 560, 1010, 1150)]
    letters = ["ক", "খ"]
    fills = [panel, accent]
    inks = [ink, accent_ink]
    for box, opt, letter, fill, tcol in zip(boxes, opts, letters, fills, inks):
        x0, y0, x1, y1 = box
        draw.rounded_rectangle((x0 + 10, y0 + 10, x1 + 10, y1 + 10), radius=50, fill=blend(ink, (0, 0, 0), 0.3))
        draw.rounded_rectangle(box, radius=50, fill=fill, outline=ink, width=6)
        cx = (x0 + x1) // 2
        draw.ellipse((cx - 62, y0 + 36, cx + 62, y0 + 160), fill=ink)
        lf = headline_font(84)
        lw = draw.textlength(letter, font=lf)
        draw.text((cx - lw / 2, y0 + 30), letter, font=lf, fill=(255, 255, 255))
        f, ls, sz = fit_text(draw, opt, 360, 330, 74, 40)
        draw_centered_lines(draw, ls, f, sz, (x0 + 30, y0 + 190, x1 - 30, y1 - 30), tcol)
    cx, cy = 540, 560 + 98
    draw.ellipse((cx - 72, cy - 72, cx + 72, cy + 72), fill=ink, outline=(255, 255, 255), width=6)
    f = headline_font(48)
    t = "বনাম"
    draw.text((cx - draw.textlength(t, font=f) / 2, cy - 44), t, font=f, fill=(255, 255, 255))


def make_text_card(ptype: str, item: dict, number: int, out: Path) -> Path:
    rng = random.Random(f"card-{number}")
    pal = pick(PALETTES, number, "palette")
    pattern = pick(list(PATTERNS), number, "pattern")
    img = Image.new("RGB", (W, H), pal[0])
    draw_background(img, pal, pattern, rng)
    draw = ImageDraw.Draw(img)

    if ptype == "trend":
        layout = layout_trend
    elif ptype == "choice" or item.get("opts"):
        layout = layout_vs
    elif ptype == "quote":
        layout = layout_quote
    elif ptype in ("funny", "meme") and "\n" in item["h"] and number % 2 == 0:
        layout = layout_bubbles
    else:
        layout = layout_center

    if layout is not layout_vs:
        draw_badge(draw, pal, BADGES[ptype])
    else:
        draw_badge(draw, pal, BADGES[ptype], y=40)
    layout(draw, item, ptype, pal, rng)
    draw_footer(draw, pal, CARD_CTA.get(ptype))
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    img.save(out, "PNG", optimize=True)
    return out


# --------------------------------------------------------------------------------------
# Optional: AI cartoon (only when GEMINI_API_KEY is set; funny + meme posts only)
# --------------------------------------------------------------------------------------

def make_ai_image(item: dict, out: Path) -> Path | None:
    if not GEMINI_API_KEY or not item.get("scene"):
        return None
    headline = " ".join(item["h"].split())
    prompt = (
        "Create a vibrant, funny 3D-cartoon style illustration (Pixar-like, expressive faces) in a Bangladeshi "
        f"setting. Scene: {item['scene']}. Portrait 4:5. Write exactly this Bengali text in large bold, "
        f"easy-to-read letters at the top, spelled exactly, with a clean contrasting background: \"{headline}\". "
        "No other text, no logos, no watermarks."
    )
    try:
        response = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{GEMINI_IMAGE_MODEL}:generateContent",
            headers={"x-goog-api-key": GEMINI_API_KEY, "Content-Type": "application/json"},
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseModalities": ["TEXT", "IMAGE"], "imageConfig": {"aspectRatio": "4:5"}},
            },
            timeout=120,
        )
        response.raise_for_status()
        for part in response.json()["candidates"][0]["content"]["parts"]:
            data = part.get("inlineData") or part.get("inline_data")
            if data and data.get("data"):
                image = Image.open(io.BytesIO(base64.b64decode(data["data"]))).convert("RGB")
                OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
                image.save(out, "JPEG", quality=92, optimize=True)
                return out
        print("AI image: the response had no picture — using the text card instead.")
    except Exception as exc:  # never let the AI step stop the daily post
        print(f"AI image failed ({type(exc).__name__}) — using the text card instead.")
    return None




# --------------------------------------------------------------------------------------
# Settings (settings.json) — which kind of post goes in which time slot, which sites to post to
# --------------------------------------------------------------------------------------

KINDS = ("auto", "card", "image", "video")
FRESH_KINDS = ("campus", "fashion", "life")
EXTRA_ONLY_KINDS = FRESH_KINDS + ("trend",)  # kinds that only work in the extra slots
SITES = ("facebook", "instagram", "pinterest")
VIDEO_EXTENSIONS = {".mp4", ".mov", ".m4v"}
VIDEO_DIRS = [HERE / "videos"]
DEFAULT_SETTINGS = {
    "slots": {"morning": "auto", "midday": "auto", "evening": "auto"},
    "platforms": {"facebook": True, "instagram": False, "pinterest": False},
    "order": "shuffle",
    "video": {"facebook_format": "auto"},
    "pinterest": {"board_id": "", "link": ""},
    # The images/ folder now feeds the extra picture posts, so the 3 classic posts keep making cards only.
    # (Set to true to bring back the old "1 in 3 classic posts may use a picture" behaviour.)
    "classic_use_photos": False,
    "extra": {"enabled": True, "after_publish": "move", "when_empty": "card", "ai_captions": True},
    "extra_slots": {"img1": "image", "img2": "image", "img3": "image", "img4": "image", "img5": "image",
                    "video": "video", "trend1": "trend", "trend2": "trend",
                    "campus": "campus", "fashion": "fashion", "life": "life"},
}


def load_settings() -> dict:
    settings = json.loads(json.dumps(DEFAULT_SETTINGS))
    path = HERE / "settings.json"
    if path.is_file():
        try:
            user = json.loads(path.read_text(encoding="utf-8"))
        except ValueError as exc:
            raise RuntimeError(f"settings.json has a typo (a missing comma or quote?): {exc}") from exc
        for key, value in user.items():
            if isinstance(value, dict) and isinstance(settings.get(key), dict):
                settings[key].update(value)
            else:
                settings[key] = value
    return settings


def load_captions() -> dict:
    path = HERE / "captions.json"
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:
        raise RuntimeError(f"captions.json has a typo (a missing comma or quote?): {exc}") from exc
    return data if isinstance(data, dict) else {}


def configured_kind(settings: dict, slot: str, day_index: int) -> str:
    value = settings["slots"].get(slot, "card")
    options = [o for o in (value if isinstance(value, list) else [value]) if o in KINDS] or ["card"]
    return options[day_index % len(options)]  # a list such as ["image", "video"] alternates day by day


def count_before(settings: dict, post_date: date, slot: str, kind: str) -> int:
    """How many posts of this kind came before this one — used so every picture/video is used once before repeating."""
    days = (post_date - EPOCH).days
    total = 0
    for d in range(days + 1):
        for s in SLOTS:
            if d == days and SLOTS.index(s) >= SLOTS.index(slot):
                break
            if configured_kind(settings, s, d) == kind:
                total += 1
    return total


def pick_media(items: list[Path], index: int, order: str, salt: str) -> Path:
    if order == "name":  # 01-first.jpg, 02-second.jpg ... posted in file-name order
        ordered = sorted(items, key=lambda p: p.name.lower())
        return ordered[index % len(ordered)]
    return pick(items, index, salt)


def caption_for(file: Path, index: int, default: str, captions: dict) -> str:
    value = captions.get(file.name)
    if isinstance(value, list) and value:
        value = value[index % len(value)]
    if isinstance(value, str) and value.strip():
        return value.strip()  # your own caption is used exactly as written
    return default


# --------------------------------------------------------------------------------------
# Your own pictures and videos
# --------------------------------------------------------------------------------------

def list_photos() -> list[Path]:
    found: list[Path] = []
    for folder in PHOTO_DIRS:
        if folder.is_dir():
            found += [p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in IMAGE_EXTENSIONS]
    return sorted(found)  # same order as the original version


def list_videos() -> list[Path]:
    found: list[Path] = []
    for folder in VIDEO_DIRS:
        if folder.is_dir():
            found += [p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in VIDEO_EXTENSIONS]
    return sorted(found, key=lambda p: p.name.lower())


def prepare_photo(source: Path, out: Path) -> Path:
    with Image.open(source) as opened:
        img = ImageOps.exif_transpose(opened).convert("RGB")
    img.thumbnail((1600, 1600))
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    img.save(out, "JPEG", quality=92, optimize=True)
    return out


def is_photo_post(number: int, photos: list[Path]) -> bool:
    # "auto" mode: about one post in three uses one of your own pictures, rotating through the day's slots.
    return bool(photos) and (number + number // len(SLOTS)) % 3 == 0


def ensure_jpeg(path: Path) -> Path:
    """Instagram only accepts JPEG, and Pinterest is happiest with it too."""
    if path.suffix.lower() in (".jpg", ".jpeg"):
        return path
    out = OUTPUT_DIR / f"{path.stem}-converted.jpg"
    with Image.open(path) as opened:
        opened.convert("RGB").save(out, "JPEG", quality=95, optimize=True)
    return out


def instagram_image(path: Path) -> Path:
    """JPEG whose shape Instagram accepts (between 4:5 and 1.91:1). Too tall/wide pictures get a blurred border."""
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUTPUT_DIR / f"{path.stem}-instagram.jpg"
    with Image.open(path) as opened:
        img = ImageOps.exif_transpose(opened).convert("RGB")
    img.thumbnail((1440, 1440))
    w, h = img.size
    ratio = w / h
    if ratio < 0.8:
        cw, ch = round(h * 0.8), h
    elif ratio > 1.91:
        cw, ch = w, round(w / 1.91)
    else:
        cw, ch = w, h
    if (cw, ch) != (w, h):
        canvas = ImageOps.fit(img, (cw, ch)).filter(ImageFilter.GaussianBlur(28))
        canvas.paste(img, ((cw - w) // 2, (ch - h) // 2))
        img = canvas
    img.save(out, "JPEG", quality=95, optimize=True)
    return out


def probe_video(path: Path) -> dict:
    """Width / height / length of a video (needs ffprobe; the GitHub runner has it). Unknown values are None."""
    info = {"width": None, "height": None, "duration": None}
    if not shutil.which("ffprobe"):
        return info
    try:
        out = subprocess.run(
            ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height:stream_tags=rotate:stream_side_data=rotation:format=duration", "-of", "json",
             str(path)], capture_output=True, text=True, timeout=60, check=True).stdout
        data = json.loads(out)
        stream = (data.get("streams") or [{}])[0]
        w, h = stream.get("width"), stream.get("height")
        rotation = (stream.get("tags") or {}).get("rotate")
        for side in stream.get("side_data_list") or []:
            rotation = side.get("rotation", rotation)
        if rotation is not None and abs(int(float(rotation))) % 180 == 90:
            w, h = h, w
        info.update(width=w, height=h)
        duration = (data.get("format") or {}).get("duration")
        info["duration"] = float(duration) if duration else None
    except Exception as exc:  # a probe problem must never stop a post
        print(f"(could not read video details: {type(exc).__name__})")
    return info


def video_cover(video: Path, info: dict) -> Path | None:
    """One frame from the video, used as the Pinterest cover."""
    if not shutil.which("ffmpeg"):
        return None
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUTPUT_DIR / f"{video.stem}-cover.jpg"
    at = "1" if (info.get("duration") or 0) > 2 else "0"
    try:
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", at, "-i", str(video), "-frames:v", "1", "-q:v", "2",
                        str(out)], check=True, timeout=120)
        return out if out.exists() else None
    except Exception:
        return None


def facebook_video_format(settings: dict, info: dict) -> str:
    """'reel' (vertical, 3-90 seconds) or 'video' (anything else). Set video.facebook_format to force one."""
    wanted = str(settings["video"].get("facebook_format", "auto")).lower()
    if wanted in ("reel", "video"):
        return wanted
    w, h, d = info.get("width"), info.get("height"), info.get("duration")
    if w and h and d and h > w and 3 <= d <= 90:
        return "reel"
    return "video"


def public_raw_url(path: Path) -> str | None:
    """Public GitHub URL of a file in a public repository (a backup way to give Instagram a video)."""
    repo, branch = os.getenv("GITHUB_REPOSITORY"), os.getenv("GITHUB_REF_NAME")
    if not repo or not branch:
        return None
    try:
        url = f"https://raw.githubusercontent.com/{repo}/{branch}/{quote(path.relative_to(HERE).as_posix())}"
        return url if requests.head(url, timeout=15, allow_redirects=True).ok else None
    except Exception:
        return None


# --------------------------------------------------------------------------------------
# Build one post
# --------------------------------------------------------------------------------------

def build_post(slot: str, post_date: date, settings: dict, forced_kind: str | None = None) -> dict:
    number = post_number(post_date, slot)
    day_index = (post_date - EPOCH).days
    tags = pick(TAG_SETS, number, "tags")
    photos, videos = list_photos(), list_videos()
    captions = load_captions()
    order = str(settings.get("order", "shuffle")).lower()

    asked = forced_kind or configured_kind(settings, slot, day_index)
    kind, index, notice = asked, None, ""
    if kind == "auto":
        auto_photos = photos if settings.get("classic_use_photos", False) else []
        kind = "image" if is_photo_post(number, auto_photos) else "card"
        index = number  # keeps the old "auto" behaviour exactly as before
    if kind == "image" and not photos:
        kind, notice = "card", "No pictures found in images/ — made a normal card instead."
    if kind == "video" and not videos:
        kind, notice = "card", "No videos found in videos/ — made a normal card instead."

    base = OUTPUT_DIR / f"jolrasi-{post_date.isoformat()}-{slot}"

    if kind == "video":
        index = count_before(settings, post_date, slot, "video")
        source = pick_media(videos, index, order, "video")
        info = probe_video(source)
        default = f"{pick(VIDEO_CAPTIONS, number, 'video-caption')}\n\n{tags}"
        return {"number": number, "kind": "video", "type": "video", "image": None, "video": source, "info": info,
                "how": f"your video ({source.name})", "caption": caption_for(source, index, default, captions),
                "notice": notice}

    if kind == "image":
        if index is None:
            index = count_before(settings, post_date, slot, "image")
        source = pick_media(photos, index, order, "photo")
        out = prepare_photo(source, base.with_suffix(".jpg"))
        default = f"{pick(PHOTO_CAPTIONS, number, 'photo-caption')}\n\n{tags}"
        return {"number": number, "kind": "image", "type": "photo", "image": out, "video": None, "info": {},
                "how": f"your picture ({source.name})", "caption": caption_for(source, index, default, captions),
                "notice": notice}

    ptype = pick(TYPES, number, "type")
    cycle = number // len(TYPES)  # every type appears exactly once per round of len(TYPES) posts
    item = pick(CONTENT[ptype], cycle, f"item-{ptype}")
    image = make_ai_image(item, base.with_suffix(".jpg"))
    how = "AI cartoon"
    if image is None:
        require_bengali_shaping()
        image = make_text_card(ptype, item, number, base.with_suffix(".png"))
        how = "text card"
    return {"number": number, "kind": "card", "type": ptype, "image": image, "video": None, "info": {}, "how": how,
            "caption": f"{item['c']}\n\n{tags}", "headline": " ".join(item["h"].split()), "notice": notice}


# --------------------------------------------------------------------------------------
# The 7 extra daily posts: your pictures (3), your video (1) and 3 fresh engaging posts
# --------------------------------------------------------------------------------------

PUBLISHED_DIR = HERE / "published"
FALLBACK_FRESH = {"img1": "campus", "img2": "fashion", "img3": "life", "img4": "campus", "img5": "fashion",
                  "video": "life", "trend1": "life", "trend2": "fashion"}


def queue_files(folder: Path, extensions: set[str]) -> list[Path]:
    """Files waiting in a folder, oldest name first. Files you add are posted in this order, once each."""
    if not folder.is_dir():
        return []
    return sorted((p for p in folder.iterdir() if p.is_file() and p.suffix.lower() in extensions),
                  key=lambda p: p.name.lower())


def queue_caption(source: Path, preview: Path | None, default: str, tags: str, settings: dict, captions: dict):
    """Caption order: your captions.json -> a .txt file with the same name -> AI caption from the picture -> standard."""
    custom = captions.get(source.name)
    if isinstance(custom, list) and custom:
        custom = custom[0]
    if isinstance(custom, str) and custom.strip():
        return custom.strip(), "your caption (captions.json)"
    sidecar = source.with_suffix(".txt")
    if sidecar.is_file():
        text = sidecar.read_text(encoding="utf-8").strip()
        if text:
            return text, "your caption (.txt file)"
    if settings["extra"].get("ai_captions", True) and preview is not None:
        written = ai_caption.caption_from_image(preview)
        if written:
            return f"{written}\n\n{tags}", "AI caption written from the picture"
    return default, "standard caption"


def fresh_card_post(kind: str, slot: str, post_date: date, settings: dict, number: int, notice: str = "") -> dict:
    day_index = (post_date - EPOCH).days
    same = [s for s in EXTRA_SLOTS if settings["extra_slots"].get(s) == kind]
    if slot in same:
        counter = day_index * len(same) + same.index(slot)  # one new item per use; no repeat until the list is used up
    else:  # fallback when a picture/video queue is empty: a different item than the regular slot of the same kind
        counter = day_index + 7 * (EXTRA_SLOTS.index(slot) + 1)
    item = pick(EXTRA_CONTENT[kind], counter, f"fresh-{kind}")
    tags = pick(EXTRA_TAGS[kind], day_index, f"extra-tags-{kind}")
    require_bengali_shaping()
    ptype = "choice" if item.get("opts") else kind
    base = OUTPUT_DIR / f"jolrasi-{post_date.isoformat()}-{slot}"
    image = make_text_card(ptype, item, number, base.with_suffix(".png"))
    return {"number": number, "kind": "card", "type": kind, "image": image, "video": None, "info": {},
            "how": f"new {kind} card", "caption": f"{item['c']}\n\n{tags}", "headline": " ".join(item["h"].split()),
            "notice": notice}


def trend_post(slot: str, post_date: date, settings: dict, number: int) -> dict:
    """A post about something trending in Bangladesh today, with a light page-related twist (see trends.py)."""
    fallback = FALLBACK_FRESH.get(slot, "life")
    found = trends.build_trend(BRAND_BN)
    if not found:
        return fresh_card_post(fallback, slot, post_date, settings, number,
                               notice="No safe trending topic could be used right now — made a normal card instead.")
    require_bengali_shaping()
    base = OUTPUT_DIR / f"jolrasi-{post_date.isoformat()}-{slot}"
    image = make_text_card("trend", {"h": found["h"], "topic": found["topic"]}, number, base.with_suffix(".png"))
    return {"number": number, "kind": "card", "type": "trend", "image": image, "video": None, "info": {},
            "how": f"trending topic: {found['topic']}", "caption": f"{found['c']}\n\n{found['tags']}",
            "headline": " ".join(found["h"].split()), "notice": "", "trend_topic": found["topic"]}


def build_extra_post(slot: str, post_date: date, settings: dict, forced_kind: str | None = None) -> dict | None:
    day_index = (post_date - EPOCH).days
    number = 100000 + day_index * len(EXTRA_SLOTS) + EXTRA_SLOTS.index(slot)
    default_kind = settings["extra_slots"].get(slot) or FALLBACK_FRESH.get(slot, "life")
    kind = forced_kind or default_kind
    if kind in ("auto", "card"):
        kind = FALLBACK_FRESH.get(slot, slot if slot in FRESH_KINDS else "life")
    if kind == "trend":
        return trend_post(slot, post_date, settings, number)
    tags = pick(TAG_SETS, number, "tags")
    captions = load_captions()

    if kind in FRESH_KINDS:
        return fresh_card_post(kind, slot, post_date, settings, number)

    is_video = kind == "video"
    files = queue_files(VIDEO_DIRS[0] if is_video else HERE / "images", VIDEO_EXTENSIONS if is_video else IMAGE_EXTENSIONS)
    if not files:
        what = "videos/" if is_video else "images/"
        if str(settings["extra"].get("when_empty", "card")).lower() == "skip":
            print(f"Nothing waiting in {what} — skipping this post (when_empty = skip).")
            return None
        return fresh_card_post(FALLBACK_FRESH.get(slot, "life"), slot, post_date, settings, number,
                               notice=f"Nothing waiting in {what} — made a new card instead. Please add more files!")

    source = files[0]
    if is_video:
        info = probe_video(source)
        default = f"{pick(EXTRA_VIDEO_CAPTIONS, number, 'video-caption')}\n\n{tags}"
        caption, how = queue_caption(source, video_cover(source, info), default, tags, settings, captions)
        return {"number": number, "kind": "video", "type": "video", "image": None, "video": source, "info": info,
                "how": f"your video ({source.name}) — {how}", "caption": caption, "notice": "",
                "queue_source": source, "queue_left": len(files) - 1}
    out = prepare_photo(source, OUTPUT_DIR / f"jolrasi-{post_date.isoformat()}-{slot}.jpg")
    default = f"{pick(EXTRA_PHOTO_CAPTIONS, number, 'photo-caption')}\n\n{tags}"
    caption, how = queue_caption(source, out, default, tags, settings, captions)
    return {"number": number, "kind": "image", "type": "photo", "image": out, "video": None, "info": {},
            "how": f"your picture ({source.name}) — {how}", "caption": caption, "notice": "",
            "queue_source": source, "queue_left": len(files) - 1}


def finish_queue(post: dict, settings: dict) -> None:
    """After a successful post: move the file to published/ (or delete it) so it is never posted twice."""
    source: Path | None = post.get("queue_source")
    if not source:
        return
    mode = str(settings["extra"].get("after_publish", "move")).lower()
    files = [source] + ([source.with_suffix(".txt")] if source.with_suffix(".txt").is_file() else [])
    if mode == "keep":
        print(f"after_publish = keep: {source.name} stays in {source.parent.name}/ (it would be posted again!).")
        return
    for file in files:
        if mode == "delete":
            file.unlink()
        else:
            target_dir = PUBLISHED_DIR / file.parent.name
            target_dir.mkdir(parents=True, exist_ok=True)
            target = target_dir / file.name
            if target.exists():
                target = target_dir / f"{file.stem}-{datetime.now().strftime('%H%M%S')}{file.suffix}"
            shutil.move(str(file), str(target))
    print(("Deleted " if mode == "delete" else f"Moved to published/{source.parent.name}/: ") + source.name)
    left = post.get("queue_left")
    if left is not None and left <= 3:
        print(f"::warning::Only {left} file(s) left in {source.parent.name}/ — please add more soon.")


# --------------------------------------------------------------------------------------
# Publishing to the sites
# --------------------------------------------------------------------------------------

def pin_title(post: dict) -> str:
    if post.get("headline"):
        return post["headline"]
    for line in post["caption"].splitlines():
        words = [w for w in line.split() if not w.startswith("#")]
        if words:
            return " ".join(words)
    return BRAND_BN


def sites_to_use(settings: dict, only: str | None) -> list[str]:
    if only and only != "all":
        return [only]  # asked for by name (manual test) — works even if switched off in settings.json
    return [s for s in SITES if settings["platforms"].get(s)]


def run_site(site: str, post: dict, settings: dict, state: dict) -> str:
    """Posts to one site. Returns a short success message; raises PostError/RuntimeError on failure."""
    def page_token() -> str:
        if "page_token" not in state:
            state["page_token"] = P.get_page_access_token(PAGE_ID, SYSTEM_USER_TOKEN)
        return state["page_token"]

    if site == "facebook":
        if post["video"]:
            if facebook_video_format(settings, post["info"]) == "reel":
                state["fb_object_id"] = P.fb_publish_reel(page_token(), PAGE_ID, post['video'], post['caption'])
                return f"Reel id {state['fb_object_id']}"
            state["fb_object_id"] = P.fb_publish_video(page_token(), PAGE_ID, post['video'], post['caption'])
            return f"video id {state['fb_object_id']}"
        state["fb_object_id"] = P.fb_publish_photo(page_token(), PAGE_ID, post['image'], post['caption'])
        return f"photo id {state['fb_object_id']}"

    if site == "instagram":
        token = page_token()
        ig_id = P.ig_user_id(token, PAGE_ID)
        if post["video"]:
            return f"Reel id {P.ig_publish_reel(token, ig_id, post['video'], post['caption'], public_raw_url(post['video']))}"
        # Instagram needs a public image link: park the picture on the Page as an unpublished (invisible) photo.
        parked = P.fb_publish_photo(token, PAGE_ID, instagram_image(post["image"]), "", published=False)
        return f"photo id {P.ig_publish_image(token, ig_id, P.fb_photo_url(token, parked), post['caption'])}"

    if site == "threads":
        token = str(THREADS_ACCOUNT.get("token") or "").strip()
        user_id = str(THREADS_ACCOUNT.get("userId") or "").strip()
        if not token or not user_id:
            raise RuntimeError("Threads সংযুক্ত নেই (Token বা User ID নেই)।")
        text = post["caption"]
        if post["video"]:
            url = public_raw_url(post["video"]) or P.upload_temp_file(post["video"])
            return f"video post {P.threads_publish(token, user_id, text, video_url=url)}"
        if post.get("image"):
            image = instagram_image(post["image"])
            url = ""
            if PAGE_ID and SYSTEM_USER_TOKEN:  # a Facebook Page is linked: park the picture there (same trick as Instagram)
                try:
                    if "page_token" not in state:
                        state["page_token"] = P.get_page_access_token(PAGE_ID, SYSTEM_USER_TOKEN)
                    parked = P.fb_publish_photo(state["page_token"], PAGE_ID, image, "", published=False)
                    url = P.fb_photo_url(state["page_token"], parked)
                except Exception as exc:
                    print(f"(Facebook parking failed, using a temporary link instead: {type(exc).__name__})")
            url = url or P.upload_temp_file(image)
            return f"picture post {P.threads_publish(token, user_id, text, image_url=url)}"
        return f"text post {P.threads_publish(token, user_id, text)}"

    if site == "pinterest":
        token = str(PINTEREST_ACCOUNT.get("token") or "").strip()
        board = str(PINTEREST_ACCOUNT.get("boardId") or "").strip()
        link = str(PINTEREST_ACCOUNT.get("link") or "").strip()
        if not token or not board:
            raise RuntimeError("Pinterest সংযুক্ত নেই বা Board বাছাই করা হয়নি।")
        if post["video"]:
            cover = video_cover(post["video"], post["info"])
            return f"video pin {P.pinterest_video_pin(token, board, post['video'], cover, pin_title(post), post['caption'], link)}"
        return f"pin {P.pinterest_image_pin(token, board, ensure_jpeg(post['image']), pin_title(post), post['caption'], link)}"

    raise RuntimeError(f"Unknown site: {site}")


def facebook_comment(post: dict, text: str, state: dict) -> str:
    """Writes `text` as a comment under the Facebook post that run_site() just published."""
    object_id = state.get("fb_object_id")
    if not object_id or not state.get("page_token"):
        raise RuntimeError("পোস্টের ID পাওয়া যায়নি")
    return f"comment id {P.fb_comment(state['page_token'], object_id, text)}"


def dry_run_site(site: str, post: dict, settings: dict) -> str:
    if site == "facebook":
        if post["video"]:
            return f"would post a Facebook {facebook_video_format(settings, post['info'])} ({post['video'].name})"
        return f"would post a Facebook photo ({post['image'].name})"
    if site == "instagram":
        if post["video"]:
            return f"would post an Instagram Reel ({post['video'].name})"
        return f"would post an Instagram photo ({instagram_image(post['image']).name})"
    if site == "threads":
        kind = "video" if post["video"] else ("picture" if post.get("image") else "text")
        return f"would post a Threads {kind} post ({min(len(post['caption']), 500)} characters)"
    if site == "pinterest":
        title = pin_title(post)
        if post["video"]:
            return f"would create a Pinterest video pin titled: {title[:100]}"
        ensure_jpeg(post["image"])
        return f"would create a Pinterest pin titled: {title[:100]}"
    return "unknown site"


def main() -> int:
    parser = argparse.ArgumentParser(description="Publish a Jolrasi post to Facebook / Instagram / Pinterest.")
    parser.add_argument("--slot", choices=ALL_SLOTS, required=True)
    parser.add_argument("--dry-run", action="store_true", help="Create the files and show what would happen, post nothing.")
    parser.add_argument("--date", help="Pretend today is YYYY-MM-DD (for testing).")
    parser.add_argument("--kind", choices=KINDS + EXTRA_ONLY_KINDS, help="Ignore settings.json and make this kind of post (for testing).")
    parser.add_argument("--only", choices=("all",) + SITES, help="Post to just one site (for testing).")
    args = parser.parse_args()

    settings = load_settings()
    today = date.fromisoformat(args.date) if args.date else datetime.now(ZoneInfo("Asia/Dhaka")).date()
    if args.slot in EXTRA_SLOTS:
        if not settings["extra"].get("enabled", True):
            print("The extra daily posts are switched off in settings.json (extra.enabled = false). Nothing to do.")
            return 0
        post = build_extra_post(args.slot, today, settings, args.kind)
        if post is None:
            return 0
    else:
        if args.kind in EXTRA_ONLY_KINDS:
            raise RuntimeError("campus / fashion / life / trend can only be used with the extra slots (img1 ... img5, video, trend1, trend2).")
        post = build_post(args.slot, today, settings, args.kind)
    sites = sites_to_use(settings, args.only)

    print(f"Post number: {post['number']}  ({today} / {args.slot})")
    if post.get("notice"):
        print(f"Note: {post['notice']}")
    print(f"Kind: {post['kind']}   Source: {post['how']}   File: {post['video'] or post['image']}")
    if post["video"]:
        i = post["info"]
        print(f"Video details: {i.get('width')}x{i.get('height')}, {i.get('duration')} seconds")
    if post.get("headline"):
        print(f"Text on picture: {post['headline']}")
    print("\nCaption:\n" + post["caption"])
    print("\nSites: " + (", ".join(sites) if sites else "none (all switched off in settings.json)"))

    failures: list[str] = []
    state: dict = {}
    for site in sites:
        try:
            if args.dry_run:
                print(f"[{site}] {dry_run_site(site, post, settings)}")
            else:
                print(f"[{site}] published: {run_site(site, post, settings, state)}")
        except Exception as exc:  # one site failing must not stop the others
            failures.append(site)
            print(f"[{site}] ERROR: {exc}", file=sys.stderr)

    if args.dry_run:
        print("\nDry run complete — nothing was published.")
    elif post.get("queue_source") and len(failures) < len(sites):
        finish_queue(post, settings)  # at least one site got it, so never post this file again
    if post.get("trend_topic") and not args.dry_run and len(failures) < len(sites):
        trends.remember(post["trend_topic"], today)  # so the same trend is never posted twice
    if failures:
        print(f"\nFailed: {', '.join(failures)}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        raise SystemExit(1)
