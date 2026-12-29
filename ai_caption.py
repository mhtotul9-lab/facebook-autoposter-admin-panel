# -*- coding: utf-8 -*-
"""Optional: a Bengali caption written from the picture itself (needs a free Google AI Studio key).

Only used for the pictures/videos you put in images/ and videos/ when there is no caption written by you.
If anything goes wrong (no key, network, odd answer) it quietly returns None and the normal captions are used.
"""
from __future__ import annotations

import base64
import io
import json
import os
import re
from pathlib import Path

import requests
from PIL import Image, ImageOps

KEY = os.getenv("CAPTION_AI_KEY", "").strip()
MODEL = os.getenv("CAPTION_AI_MODEL", "").strip()  # optional override; empty = pick automatically
# Google retires models often and new keys only get the newest ones, so we try a list and also ask Google which ones this key may use.
PREFERRED_MODELS = ["gemini-3.5-flash-lite", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.1-flash-lite",
                    "gemini-2.5-flash-lite", "gemini-2.5-flash"]
_GOOD_MODEL: list[str] = []
_DISCOVERED: list[list[str]] = []
_API = "https://generativelanguage.googleapis.com/v1beta"


def discover_models(kind: str = "text") -> list[str]:
    """Models this key may call (ListModels). kind: 'text' or 'image'. Newest first, cheapest (lite) first."""
    try:
        names: list[tuple[str, list[str]]] = []
        token = ""
        for _ in range(4):
            url = f"{_API}/models?pageSize=200" + (f"&pageToken={token}" if token else "")
            response = requests.get(url, headers={"x-goog-api-key": KEY}, timeout=30)
            response.raise_for_status()
            data = response.json()
            for item in data.get("models", []):
                names.append((str(item.get("name", "")).replace("models/", ""), item.get("supportedGenerationMethods") or []))
            token = data.get("nextPageToken") or ""
            if not token:
                break
    except Exception as exc:
        print(f"Gemini model list failed ({type(exc).__name__})")
        return []
    bad = ("preview", "tts", "live", "audio", "embedding", "robotics", "computer", "thinking", "exp", "dialog", "aqa", "learnlm", "gemma", "veo", "imagen")
    out = []
    for name, methods in names:
        if "generateContent" not in methods or "flash" not in name:
            continue
        is_image = "image" in name
        if (kind == "image") != is_image:
            continue
        if kind == "text" and any(b in name for b in bad):
            continue
        out.append(name)

    def rank(name: str):
        nums = [int(x) for x in re.findall(r"\d+", name.split("flash")[0])[:2]] + [0, 0]
        return (-nums[0], -nums[1], 0 if "lite" in name else 1)
    return sorted(out, key=rank)


def generate(body: dict, timeout: int = 60) -> "requests.Response":
    """POST generateContent, trying the preferred models first, then whatever this key is allowed to use."""
    headers = {"x-goog-api-key": KEY, "Content-Type": "application/json"}
    order = list(dict.fromkeys(_GOOD_MODEL + ([MODEL] if MODEL else []) + PREFERRED_MODELS))
    tried: set[str] = set()
    last = None
    for round_no in range(2):
        for model in order:
            if model in tried:
                continue
            tried.add(model)
            attempt = body
            response = requests.post(f"{_API}/models/{model}:generateContent", headers=headers, json=attempt, timeout=timeout)
            if response.status_code == 400 and (attempt.get("generationConfig") or {}).get("thinkingConfig"):
                plain = dict(attempt); plain["generationConfig"] = {k: v for k, v in attempt["generationConfig"].items() if k != "thinkingConfig"}
                response = requests.post(f"{_API}/models/{model}:generateContent", headers=headers, json=plain, timeout=timeout)
            if response.status_code in (404, 429, 500, 503):  # model not available for this key / quota used up / busy -> next model
                last = (model, response.status_code)
                continue
            response.raise_for_status()
            if model not in _GOOD_MODEL:
                _GOOD_MODEL.insert(0, model)
            return response
        if round_no == 0:
            if not _DISCOVERED:
                _DISCOVERED.append(discover_models("text"))
            order = _DISCOVERED[0]
            if not order:
                break
    raise requests.HTTPError(f"Gemini: কোনো মডেল কাজ করেনি (শেষ: {last[0]} HTTP {last[1]})" if last else "Gemini: কোনো মডেল পাওয়া যায়নি")

# The runner sets these per account (brand name and a one-line description of the page).
BRAND = "𝕵𝖔𝖑𝖗𝖆𝖘𝖎"
NICHE = "a Bangladeshi women's clothing page (clothes, fashion, Eid, college/university, everyday life)"

PROMPT = (
    "You write Facebook captions in natural Bengali for '{brand}', {niche}. "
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
        response = generate({"contents": [{"parts": [
            {"text": PROMPT.format(brand=BRAND, niche=NICHE)},
            {"inline_data": {"mime_type": "image/jpeg", "data": base64.b64encode(buffer.getvalue()).decode("ascii")}},
        ]}], "generationConfig": {"temperature": 0.8, "maxOutputTokens": 400}}, timeout=60)
        parts = response.json()["candidates"][0]["content"]["parts"]
        text = "".join(p.get("text", "") for p in parts).strip().strip('"')
        if not (15 <= len(text) <= 600) or any(word in text.lower() for word in BANNED):
            print("AI caption was rejected (length or banned words) — using a standard caption.")
            return None
        return text
    except Exception as exc:  # never let the caption step stop a post
        print(f"AI caption failed ({type(exc).__name__}) — using a standard caption.")
        return None


# --------------------------------------------------------------------------------------
# Trending posts: the picture text + caption for a trending topic, with a light page-related twist
# --------------------------------------------------------------------------------------

TREND_PROMPT = """You write Facebook posts in natural Bengali for '{brand}', {niche}.
Today this topic is trending in Bangladesh: {topic}
Related headlines (may be empty): {context}

Write ONE post that is clearly about this trending topic, so people instantly recognise it, and add a light, natural
twist connected to the page's world.

Step 1 - safety. Set "safe" to false if the topic involves death, accident, crime, violence, disaster, politics,
politicians, elections, government, religion, war, a health crisis, a scandal, a private person, or anything where
joking or mentioning clothes would feel insensitive. Also set false if you cannot tell what the topic is.
Step 2 - if safe, write:
- "topic": the trend name as people know it, at most 5 words.
- "h": the big text for the picture card, Bengali, at most 70 characters, up to 3 lines separated by \\n, NO emoji.
  The topic must be recognisable in it.
- "c": the caption, Bengali, 2 to 4 short lines, 1 to 3 emoji. The FIRST line must mention the topic.
  End with one simple question that invites a comment. No hashtags.
Rules: never invent facts, scores, results, dates, quotes or details about the topic; treat it only as something
everyone is talking about. Never claim the page is connected to the topic. No prices, offers or discounts.
Never ask people to inbox, message, call, order or visit anything.
Return ONLY JSON: {{"safe": true, "topic": "", "h": "", "c": ""}}"""


def _gemini_json(prompt: str) -> dict | None:
    config = {"temperature": 0.9, "maxOutputTokens": 900, "responseMimeType": "application/json"}
    body = {"contents": [{"parts": [{"text": prompt}]}], "generationConfig": dict(config)}
    body["generationConfig"]["thinkingConfig"] = {"thinkingBudget": 0}
    response = generate(body, timeout=60)
    parts = response.json()["candidates"][0]["content"]["parts"]
    text = "".join(p.get("text", "") for p in parts).strip()
    text = re.sub(r"^```(?:json)?|```$", "", text).strip()
    data = json.loads(text)
    return data if isinstance(data, dict) else None


def _clean_card_text(text: str) -> str:
    """The card font has no emoji: drop every character it cannot draw (keeps Bengali, Latin, digits, punctuation)."""
    kept = "".join(ch for ch in text if ord(ch) <= 0x206F)
    return "\n".join(" ".join(line.split()) for line in kept.split("\n") if line.strip())


def trend_text(topic: str, context: list[str], brand: str) -> dict | None:
    """Returns {"topic", "h", "c"} for a safe trending topic, or None (no key, unsafe topic, odd answer, error)."""
    if not KEY:
        return None
    try:
        prompt = TREND_PROMPT.format(brand=brand, niche=NICHE, topic=topic, context=" | ".join(context[:4]) or "none")
        data = _gemini_json(prompt)
        if not data or data.get("safe") is not True:
            print(f"Trend skipped (not safe or not understood): {topic}")
            return None
        name = " ".join(str(data.get("topic") or topic).split())[:60]
        card = _clean_card_text(str(data.get("h", "")))
        caption = str(data.get("c", "")).strip()
        blob = f"{card} {caption}".lower()
        if not (3 <= len(card) <= 140 and 15 <= len(caption) <= 700) or any(w in blob for w in BANNED):
            print(f"Trend text rejected (length or banned words): {topic}")
            return None
        return {"topic": name, "h": card, "c": caption}
    except Exception as exc:  # never let the trend step stop the day's posts
        print(f"Trend text failed ({type(exc).__name__}) — a normal card will be used instead.")
        return None
