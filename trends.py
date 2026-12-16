# -*- coding: utf-8 -*-
"""Bangladesh trending topics for the 2 daily "trend" posts.

  fetch_topics()  -> today's trending topics (Google Trends RSS for Bangladesh, Google News Bangla as a backup)
  is_blocked()    -> True for sensitive topics (death, crime, politics, religion, disaster ...) — never posted
  build_trend()   -> first safe, not-yet-used topic turned into {"topic", "h", "c"} by the AI
  remember()      -> writes the topic into trend_history.json so it is not posted again

Everything fails quietly (returns nothing) so the daily post can fall back to a normal card.
"""
from __future__ import annotations

import json
import re
import unicodedata
import xml.etree.ElementTree as ET
from datetime import date
from pathlib import Path

import requests

import ai_caption

HERE = Path(__file__).resolve().parent
HISTORY_FILE = HERE / "trend_history.json"
HISTORY_KEEP = 150
BRAND_TAG = "#Jolrasi"  # the runner changes this per account

TRENDS_URLS = (
    "https://trends.google.com/trending/rss?geo=BD",
    "https://trends.google.com/trends/trendingsearches/daily/rss?geo=BD",
)
NEWS_URL = "https://news.google.com/rss?hl=bn&gl=BD&ceid=BD:bn"
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; JolrasiBot/1.0)", "Accept-Language": "bn,en;q=0.8"}

# Topics containing any of these words are skipped (checked on the topic AND its headlines).
BLOCKED = (
    # Bengali
    "মৃত্যু", "মারা", "নিহত", "হত্যা", "খুন", "লাশ", "ধর্ষণ", "নির্যাতন", "দুর্ঘটনা", "আগুন", "অগ্নিকাণ্ড", "বিস্ফোরণ",
    "হামলা", "সংঘর্ষ", "সহিংস", "গুলি", "ভূমিকম্প", "বন্যা", "ঘূর্ণিঝড়", "দুর্যোগ", "ডুবি", "আত্মহত্যা", "আহত",
    "নির্বাচন", "ভোট", "রাজনীত", "সরকার", "মন্ত্রী", "প্রধানমন্ত্রী", "উপদেষ্টা", "সংসদ", "বিএনপি", "আওয়ামী", "জামায়াত",
    "হাসিনা", "খালেদা", "ইউনূস", "আন্দোলন", "বিক্ষোভ", "হরতাল", "অবরোধ", "গ্রেপ্তার", "গ্রেফতার", "মামলা", "রায়", "আদালত",
    "দুর্নীতি", "ঘুষ", "কেলেঙ্কারি", "যুদ্ধ", "ইসরায়েল", "ফিলিস্তিন", "গাজা", "ইউক্রেন", "রাশিয়া", "ভারত-পাকিস্তান",
    "ধর্ম", "ইসলাম", "মসজিদ", "মন্দির", "গির্জা", "হিন্দু", "মুসলিম", "খ্রিস্টান", "বৌদ্ধ", "নবী", "কোরআন", "ফতোয়া",
    "ভাইরাস", "মহামারি", "করোনা", "ডেঙ্গু", "ক্যানসার", "স্ক্যান্ডাল", "ফাঁস", "শোক", "দাফন", "জানাজা", "সন্ত্রাস", "জঙ্গি",
)
# English: whole words only (so "warm" or "firefox" are not caught by "war" / "fire"), plus a few word stems.
BLOCKED_EN_WORDS = (
    "death", "dead", "died", "dies", "die", "killed", "kill", "killing", "murder", "rape", "suicide", "accident", "crash",
    "fire", "blast", "explosion", "attack", "shooting", "shot", "earthquake", "flood", "cyclone", "disaster", "tragedy",
    "war", "israel", "palestine", "gaza", "ukraine", "russia", "election", "elections", "vote", "voting", "government",
    "minister", "parliament", "bnp", "awami", "jamaat", "hasina", "khaleda", "yunus", "protest", "arrest", "arrested",
    "court", "verdict", "scandal", "leak", "leaked", "terror", "islam", "islamic", "hindu", "muslim", "christian",
    "church", "mosque", "temple", "virus", "pandemic", "covid", "dengue", "cancer", "funeral", "obituary", "rip",
    "injured", "violence", "hostage", "bomb", "strike", "curfew",
)
BLOCKED_EN_STEMS = ("politic", "religio", "corrupt", "terroris", "massacre", "assassin")
_BLOCKED_RE = re.compile(
    "|".join(re.escape(w) for w in BLOCKED)
    + r"|\b(?:" + "|".join(BLOCKED_EN_WORDS) + r")\b"
    + r"|\b(?:" + "|".join(BLOCKED_EN_STEMS) + r")",
    re.IGNORECASE,
)


def is_blocked(*texts: str) -> bool:
    return any(_BLOCKED_RE.search(t or "") for t in texts)


def _norm(text: str) -> str:
    return " ".join(text.lower().split())


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_trends_rss(xml_text: str) -> list[dict]:
    """Google Trends RSS -> [{'topic', 'context': [headlines]}] (works with and without XML namespaces)."""
    root = ET.fromstring(xml_text)
    found: list[dict] = []
    for item in root.iter("item"):
        topic, context = "", []
        for child in item:
            name = _local(child.tag)
            if name == "title" and not topic:
                topic = (child.text or "").strip()
            elif name == "news_item":
                for sub in child:
                    if _local(sub.tag) == "news_item_title" and (sub.text or "").strip():
                        context.append(sub.text.strip())
        if topic:
            found.append({"topic": topic, "context": context, "source": "google-trends"})
    return found


def parse_news_rss(xml_text: str) -> list[dict]:
    """Google News RSS -> one entry per headline (the AI shortens it to a topic name)."""
    root = ET.fromstring(xml_text)
    found: list[dict] = []
    for item in root.iter("item"):
        title = ""
        for child in item:
            if _local(child.tag) == "title":
                title = (child.text or "").strip()
        title = re.sub(r"\s+-\s+[^-]{2,40}$", "", title)  # drop the " - Newspaper name" ending
        if title:
            found.append({"topic": title, "context": [title], "source": "google-news"})
    return found


def _get(url: str) -> str | None:
    try:
        response = requests.get(url, headers=HEADERS, timeout=30)
        response.raise_for_status()
        return response.text
    except Exception as exc:
        print(f"(trend source not available: {url.split('/')[2]} — {type(exc).__name__})")
        return None


def fetch_topics() -> list[dict]:
    for url in TRENDS_URLS:
        body = _get(url)
        if body:
            try:
                topics = parse_trends_rss(body)
                if topics:
                    return topics
            except ET.ParseError:
                continue
    body = _get(NEWS_URL)
    if body:
        try:
            return parse_news_rss(body)
        except ET.ParseError:
            pass
    return []


def load_history() -> list[dict]:
    try:
        data = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (OSError, ValueError):
        return []


def remember(topic: str, today: date) -> None:
    history = [h for h in load_history() if isinstance(h, dict)]
    history.append({"topic": topic, "date": today.isoformat()})
    HISTORY_FILE.write_text(json.dumps(history[-HISTORY_KEEP:], ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Trend remembered: {topic}")


def hashtag(topic: str) -> str:
    kept = "".join(ch for ch in topic if ch.isalnum() or ch == "_" or unicodedata.category(ch).startswith("M"))
    return f"#{kept}" if kept else ""


def build_trend(brand: str, max_tries: int = 5) -> dict | None:
    """First safe, unused trending topic as {"topic", "h", "c", "tags"} — or None if nothing worked."""
    if not ai_caption.KEY:
        print("Trend post needs GEMINI_API_KEY (secret) — using a normal card instead.")
        return None
    used = {_norm(h.get("topic", "")) for h in load_history() if isinstance(h, dict)}
    topics = fetch_topics()
    print(f"Trending topics found: {len(topics)}")
    tries = 0
    for entry in topics:
        if _norm(entry["topic"]) in used or is_blocked(entry["topic"], *entry["context"]):
            continue
        tries += 1
        if tries > max_tries:
            break
        text = ai_caption.trend_text(entry["topic"], entry["context"], brand)
        if not text or _norm(text["topic"]) in used or is_blocked(text["topic"], text["h"], text["c"]):
            continue
        tags = " ".join(t for t in (hashtag(text["topic"]), BRAND_TAG, "#ট্রেন্ডিং", "#বাংলাদেশ") if t)
        return {**text, "tags": tags}
    return None
