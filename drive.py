# -*- coding: utf-8 -*-
"""Google Drive as a media source (read only).

The admin puts pictures / videos in a Drive folder and shares that folder (Viewer) with the e-mail address of the
Firebase service account (the same key the poster already uses - no extra secret). Every file is posted once;
used file ids are remembered in Firestore, so nothing is posted twice and nothing in Drive is ever changed.

A text file with the same name as the picture/video (lipstick.jpg + lipstick.txt) is that post's own caption.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

SCOPE = "https://www.googleapis.com/auth/drive.readonly"
API = "https://www.googleapis.com/drive/v3/files"
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}
VIDEO_EXT = {".mp4", ".mov", ".m4v"}


class DriveError(RuntimeError):
    pass


def folder_id(value: str) -> str:
    """Accepts a full folder link or just the id."""
    value = str(value or "").strip()
    match = re.search(r"/folders/([A-Za-z0-9_-]{10,})", value) or re.search(r"[?&]id=([A-Za-z0-9_-]{10,})", value)
    if match:
        return match.group(1)
    return value if re.fullmatch(r"[A-Za-z0-9_-]{10,}", value) else ""


def service_email(raw_json: str) -> str:
    try:
        return str(json.loads(raw_json).get("client_email") or "")
    except Exception:
        return ""


class Drive:
    def __init__(self, raw_service_account_json: str):
        from google.auth.transport.requests import AuthorizedSession
        from google.oauth2 import service_account

        creds = service_account.Credentials.from_service_account_info(json.loads(raw_service_account_json), scopes=[SCOPE])
        self.http = AuthorizedSession(creds)

    def _get(self, url: str, **kwargs):
        response = self.http.get(url, timeout=120, **kwargs)
        if response.status_code >= 400:
            raise DriveError(explain(response))
        return response

    def list_folder(self, folder: str, depth: int = 3) -> list[dict]:
        """Files in the folder AND in its sub-folders (e.g. main folder with "image" and "Video" inside)."""
        out: list[dict] = []
        for item in self._list_one(folder):
            if item.get("mimeType") == "application/vnd.google-apps.folder":
                if depth > 0:
                    out += self.list_folder(item["id"], depth - 1)
            else:
                out.append(item)
        return out

    def _list_one(self, folder: str) -> list[dict]:
        found: list[dict] = []
        token = None
        while True:
            params = {"q": f"'{folder}' in parents and trashed=false", "pageSize": 1000, "orderBy": "name",
                      "fields": "nextPageToken,files(id,name,mimeType,size)", "supportsAllDrives": "true",
                      "includeItemsFromAllDrives": "true"}
            if token:
                params["pageToken"] = token
            data = self._get(API, params=params).json()
            found += data.get("files", [])
            token = data.get("nextPageToken")
            if not token:
                return found

    def download(self, file_id: str, dest: Path) -> Path:
        dest.parent.mkdir(parents=True, exist_ok=True)
        with self.http.get(f"{API}/{file_id}", params={"alt": "media", "supportsAllDrives": "true"}, stream=True,
                           timeout=600) as response:
            if response.status_code >= 400:
                raise DriveError(explain(response))
            with dest.open("wb") as handle:
                for chunk in response.iter_content(1 << 20):
                    handle.write(chunk)
        return dest

    def read_text(self, file_id: str) -> str:
        response = self._get(f"{API}/{file_id}", params={"alt": "media", "supportsAllDrives": "true"})
        return response.content.decode("utf-8-sig", errors="replace").strip()


def explain(response) -> str:
    try:
        err = response.json().get("error", {})
        reason = (err.get("errors") or [{}])[0].get("reason", "")
        message = err.get("message", "")
    except Exception:
        reason, message = "", response.text[:200]
    if response.status_code == 403 and reason in ("accessNotConfigured", "SERVICE_DISABLED") or "has not been used" in message:
        return "Google Drive API চালু করা হয়নি (Google Cloud Console → APIs & Services → Google Drive API → Enable)।"
    if response.status_code in (403, 404):
        return "Drive ফোল্ডারটা পাওয়া যায়নি বা সার্ভিস অ্যাকাউন্টের ইমেইলের সাথে শেয়ার করা হয়নি (Viewer হিসেবে শেয়ার করুন)।"
    return f"Drive সমস্যা ({response.status_code}): {message[:160]}"


def pick_next(files: list[dict], used: set[str], want_video: bool) -> tuple[dict | None, dict | None, int]:
    """Returns (media file, caption .txt file or None, how many unused files remain after this one)."""
    exts = VIDEO_EXT if want_video else IMAGE_EXT
    prefix = "video/" if want_video else "image/"
    texts = {Path(f["name"]).stem.lower(): f for f in files
             if f["name"].lower().endswith(".txt") or f.get("mimeType") == "text/plain"}
    media = [f for f in files if f["id"] not in used and (Path(f["name"]).suffix.lower() in exts
                                                           or str(f.get("mimeType", "")).startswith(prefix))
             and not f["name"].lower().endswith(".txt")]
    media.sort(key=lambda f: f["name"].lower())
    if not media:
        return None, None, 0
    first = media[0]
    return first, texts.get(Path(first["name"]).stem.lower()), len(media) - 1
