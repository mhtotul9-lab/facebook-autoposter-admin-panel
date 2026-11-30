# -*- coding: utf-8 -*-
"""Optional: a Bengali caption written from the picture itself (needs a free Google AI Studio key).

Only used for the pictures/videos you put in images/ and videos/ when there is no caption written by you.
If anything goes wrong (no key, network, odd answer) it quietly returns None and the normal captions are used.
"""
from __future__ import annotations

import base64
import io
import os
from pathlib import Path

import requests
from PIL import Image, ImageOps

KEY = os.getenv("CAPTION_AI_KEY", "").strip()
MODEL = os.getenv("CAPTION_AI_MODEL", "").strip() or "gemini-2.5-flash"

PROMPT = (
    "You write Facebook captions in natural Bengali for 'জলরাশি', a Bangladeshi women's clothing brand. "
    "Look at the picture and write a short caption (2 to 3 short lines, at most 350 characters). "
    "Describe only what you can really see (colours, style, mood). Do NOT invent prices, offers, fabric names, "
    "sizes, discounts or claims. End with one simple question that invites a comment. Use 1 to 3 fitting emoji. "
    "Never ask people to inbox, message, call, order or visit anything. No hashtags. "
    "Output only the caption text, nothing else."
)
BANNED = ("ইনবক্স", "inbox", "মেসেজ", "message", "হোয়াটসঅ্যাপ", "whatsapp", "অর্ডার", "ডিসকাউন্ট", "টাকা")


def caption_from_image(path: Path) -> str | None:
    if not KEY or not path or not path.exists():
        return None
    try:
        with Image.open(path) as opened:
            img = ImageOps.exif_transpose(opened).convert("RGB")
        img.thumbnail((1024, 1024))
        buffer = io.BytesIO()
        img.save(buffer, "JPEG", quality=85)
        response = requests.post(
            f"https://generativelanguage.googleapis.com/v1beta/models/{MODEL}:generateContent",
            headers={"x-goog-api-key": KEY, "Content-Type": "application/json"},
            json={"contents": [{"parts": [
                {"text": PROMPT},
                {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(buffer.getvalue()).decode("ascii")}},
            ]}], "generationConfig": {"temperature": 0.8, "maxOutputTokens": 400}},
            timeout=60,
        )
        response.raise_for_status()
        parts = response.json()["candidates"][0]["content"]["parts"]
        text = "".join(p.get("text", "") for p in parts).strip().strip('"')
        if not (15 <= len(text) <= 600) or any(word in text.lower() for word in BANNED):
            print("AI caption was rejected (length or banned words) — using a standard caption.")
            return None
        return text
    except Exception as exc:  # never let the caption step stop a post
        print(f"AI caption failed ({type(exc).__name__}) — using a standard caption.")
        return None
