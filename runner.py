# -*- coding: utf-8 -*-
"""Panel runner: posts what the admin panel has queued.

The panel (Vercel) decides WHEN something is due and writes a "run" document into Firestore (status "queued").
This script runs on GitHub Actions, takes every queued run, and for each one:
  1. loads the business (page id, platforms) and its encrypted tokens,
  2. downloads the next waiting picture/video (and its caption) into a temporary folder,
  3. runs the same app.py that already posts for Jolrasi (AUTOPOSTER_DIR points at that temporary folder),
  4. writes the result back (run status, media published, uploaded file deleted from storage).

It never posts anything by itself: no queued run = nothing happens.
"""

from __future__ import annotations

import base64
import json
import os
import subprocess
import sys
import tempfile
import traceback
from datetime import datetime, timezone
from pathlib import Path

import requests

HERE = Path(__file__).resolve().parent

# panel "type" -> the slot name app.py understands
SLOT_FOR_TYPE = {"image": "img1", "video": "video", "morning": "morning", "midday": "midday", "evening": "evening",
                 "campus": "campus", "fashion": "fashion", "life": "life"}
CLASSIC_ONLY = {"morning", "midday", "evening", "campus", "fashion", "life"}
MEDIA_TYPES = {"image": "images", "video": "videos"}


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


# --------------------------------------------------------------------------------------
# Encrypted tokens (AES-256-GCM, written by the panel: base64(iv12 + tag16 + ciphertext))
# --------------------------------------------------------------------------------------

def decrypt(value: str, key_hex: str) -> str:
    if not value:
        return ""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    raw = base64.b64decode(value)
    iv, tag, body = raw[:12], raw[12:28], raw[28:]
    return AESGCM(bytes.fromhex(key_hex)).decrypt(iv, body + tag, None).decode("utf-8")


# --------------------------------------------------------------------------------------
# Storage helpers
# --------------------------------------------------------------------------------------

def download(url: str, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with requests.get(url, stream=True, timeout=600) as response:
        response.raise_for_status()
        with target.open("wb") as handle:
            for chunk in response.iter_content(1024 * 256):
                handle.write(chunk)


def delete_blob(url: str) -> None:
    """Free the storage space once a file is published. Best effort: a failure only wastes a little space."""
    token = os.getenv("BLOB_READ_WRITE_TOKEN", "").strip()
    if not token or not url:
        return
    try:
        requests.post("https://blob.vercel-storage.com/delete", json={"urls": [url]},
                      headers={"Authorization": f"Bearer {token}"}, timeout=30)
    except Exception as exc:  # noqa: BLE001
        print(f"warning: could not delete {url}: {exc}")


# --------------------------------------------------------------------------------------
# One run
# --------------------------------------------------------------------------------------

def next_media(db, business_id: str, kind: str, need_caption: bool = False) -> dict | None:
    docs = [d for d in db.collection("media").where("businessId", "==", business_id).stream()]
    waiting = []
    for doc in docs:
        data = doc.to_dict() or {}
        if data.get("kind") == kind and data.get("status") == "queued" and (data.get("caption") or not need_caption):
            waiting.append((str(data.get("order", "")), doc.id, data))
    if not waiting:
        return None
    waiting.sort(key=lambda row: (row[0], row[1]))
    _, doc_id, data = waiting[0]
    data["id"] = doc_id
    data["_left"] = len(waiting) - 1
    return data


def build_settings(biz: dict) -> dict:
    classic = biz.get("kind") == "classic"
    platforms = biz.get("platforms") or {}
    return {
        "platforms": {"facebook": bool(platforms.get("facebook", True)), "instagram": bool(platforms.get("instagram")),
                      "pinterest": bool(platforms.get("pinterest"))},
        "pinterest": {"board_id": biz.get("pinterestBoardId", ""), "link": biz.get("pinterestLink", "")},
        "classic_use_photos": False,
        "order": "shuffle",
        "extra": {"enabled": True, "after_publish": "move", "when_empty": "card" if classic else "skip",
                  "ai_captions": bool(biz.get("aiCaptions")) and classic},
    }


def process_run(db, run_id: str, key_hex: str, python: str = sys.executable, extra_args: list[str] | None = None) -> str:
    """Handles one queued run. Returns the final status."""
    run_ref = db.collection("runs").document(run_id)
    run = (run_ref.get().to_dict() or {})
    if run.get("status") != "queued":
        return run.get("status", "?")
    run_ref.update({"status": "running", "startedAt": now()})

    def finish(status: str, message: str, **more) -> str:
        run_ref.update({"status": status, "message": message[-3000:], "finishedAt": now(), **more})
        print(f"[{run_id}] {status}: {message.splitlines()[0] if message else ''}")
        return status

    try:
        settings_doc = (db.collection("settings").document("global").get().to_dict() or {})
        if settings_doc.get("stop"):
            return finish("skipped", "জরুরি স্টপ চালু আছে, তাই পোস্ট হয়নি।")

        biz_id, ptype = run.get("businessId", ""), run.get("type", "")
        biz = (db.collection("businesses").document(biz_id).get().to_dict() or {})
        if not biz:
            return finish("failed", "ব্যবসাটা খুঁজে পাওয়া যায়নি (মুছে ফেলা হয়েছে?)।")
        if not biz.get("active", True):
            return finish("skipped", "ব্যবসাটা বন্ধ করা আছে।")
        if ptype not in SLOT_FOR_TYPE or (ptype in CLASSIC_ONLY and biz.get("kind") != "classic"):
            return finish("failed", f"'{ptype}' ধরনটা এই ব্যবসার জন্য চালু নেই।")

        secrets = (db.collection("secrets").document(biz_id).get().to_dict() or {})
        fb_token = decrypt(secrets.get("fbToken", ""), key_hex)
        if not biz.get("pageId") or not fb_token:
            return finish("failed", "Page ID বা Facebook টোকেন বসানো নেই।")
        pin_token = decrypt(secrets.get("pinterestToken", ""), key_hex)

        with tempfile.TemporaryDirectory(prefix="poster-") as tmp:
            work = Path(tmp)
            media = None
            if ptype in MEDIA_TYPES:
                media = next_media(db, biz_id, ptype, need_caption=biz.get("kind") != "classic")
                if media is None and biz.get("kind") != "classic":
                    return finish("skipped", "কিউতে ক্যাপশনসহ কোনো " + ("ছবি" if ptype == "image" else "ভিডিও") + " নেই।")
                if media is not None:
                    caption = (media.get("caption") or "").strip()
                    if not caption and biz.get("kind") != "classic":
                        media_ref = db.collection("media").document(media["id"])
                        media_ref.update({"error": "ক্যাপশন নেই"})
                        return finish("failed", "ছবি/ভিডিওর ক্যাপশন লেখা নেই। ক্যাপশন দিন।")
                    name = Path(media.get("name") or f"{media['id']}").name
                    stem, suffix = os.path.splitext(name)
                    safe = f"{media['order'][:19].replace(':', '').replace('-', '')}-{media['id'][:6]}{suffix.lower()}"
                    folder = work / MEDIA_TYPES[ptype]
                    download(media["url"], folder / safe)
                    if caption:
                        (folder / safe).with_suffix(".txt").write_text(caption, encoding="utf-8")

            (work / "settings.json").write_text(json.dumps(build_settings(biz), ensure_ascii=False), encoding="utf-8")
            env = dict(os.environ)
            env.update({"AUTOPOSTER_DIR": str(work), "FACEBOOK_PAGE_ID": str(biz["pageId"]),
                        "META_SYSTEM_USER_TOKEN": fb_token, "INSTAGRAM_USER_ID": str(biz.get("igId", "")),
                        "PINTEREST_ACCESS_TOKEN": pin_token, "PINTEREST_BOARD_ID": str(biz.get("pinterestBoardId", "")),
                        "BRAND_NAME_BN": biz.get("brandNameBn") or biz.get("name") or "",
                        "GITHUB_REPOSITORY": ""})
            if not (biz.get("kind") == "classic" and biz.get("aiCaptions")):
                env.pop("CAPTION_AI_KEY", None)

            cmd = [python, str(HERE / "app.py"), "--slot", SLOT_FOR_TYPE[ptype]] + (extra_args or [])
            result = subprocess.run(cmd, cwd=work, env=env, capture_output=True, text=True, timeout=25 * 60)
            output = (result.stdout or "") + (result.stderr or "")
            # tokens must never end up in the stored log
            for secret in (fb_token, pin_token):
                if secret:
                    output = output.replace(secret, "***")

            moved = work / "published" / MEDIA_TYPES.get(ptype, "images")
            consumed = media is not None and moved.is_dir() and any(moved.iterdir())

            if media is not None and consumed:
                db.collection("media").document(media["id"]).update(
                    {"status": "published", "publishedAt": now(), "runId": run_id, "error": ""})
                delete_blob(media.get("url", ""))
            elif media is not None:
                db.collection("media").document(media["id"]).update({"error": output[-300:]})

            if result.returncode == 0:
                return finish("done", output, businessId=biz_id)
            if consumed:
                return finish("partial", "কিছু সাইটে গেছে, কিছুতে যায়নি:\n" + output, businessId=biz_id)
            return finish("failed", output, businessId=biz_id)
    except Exception as exc:  # noqa: BLE001
        traceback.print_exc()
        return finish("failed", f"অপ্রত্যাশিত সমস্যা: {exc}")


def queued_run_ids(db) -> list[str]:
    rows = [(str((d.to_dict() or {}).get("createdAt", "")), d.id) for d in db.collection("runs").where("status", "==", "queued").stream()]
    return [doc_id for _, doc_id in sorted(rows)]


def main() -> int:
    key_hex = os.getenv("SECRET_KEY", "").strip()
    if len(key_hex) != 64:
        print("SECRET_KEY must be 64 hex characters (the same key as in the panel).", file=sys.stderr)
        return 1
    import firebase_admin
    from firebase_admin import credentials, firestore
    info = json.loads(os.environ["FIREBASE_SERVICE_ACCOUNT"])
    firebase_admin.initialize_app(credentials.Certificate(info))
    db = firestore.client()

    failed = 0
    for _ in range(3):  # new runs may be queued while we work
        ids = queued_run_ids(db)
        if not ids:
            break
        for run_id in ids:
            if process_run(db, run_id, key_hex) in ("failed",):
                failed += 1
    print(f"Done. {failed} run(s) failed.")
    return 0  # failures are visible in the panel; do not make the whole workflow red every time


if __name__ == "__main__":
    raise SystemExit(main())
