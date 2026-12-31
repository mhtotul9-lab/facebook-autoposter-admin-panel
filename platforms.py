# -*- coding: utf-8 -*-
"""Publishing code for Facebook (photo / video / Reel), Instagram (photo / Reel) and Pinterest (image / video pin).

Everything here only talks to the official APIs. Nothing is posted unless app.py calls these functions
(and app.py never calls them in --dry-run mode).
"""

from __future__ import annotations

import base64
import os
import time
from pathlib import Path

import requests

GRAPH_VERSION = "v26.0"
GRAPH = f"https://graph.facebook.com/{GRAPH_VERSION}"
PINTEREST_API = os.getenv("PINTEREST_API_BASE", "https://api.pinterest.com/v5").rstrip("/")


class PostError(RuntimeError):
    """A readable error for one platform."""


def _payload(response: requests.Response) -> dict:
    try:
        data = response.json()
    except ValueError:
        data = {"raw": response.text[:500]}
    return data if isinstance(data, dict) else {"raw": data}


def _check(response: requests.Response, what: str) -> dict:
    data = _payload(response)
    if not response.ok or "error" in data:
        raise PostError(f"{what} failed (HTTP {response.status_code}): {data}")
    return data


# ======================================================================================
# Facebook
# ======================================================================================

def get_page_access_token(page_id: str, system_token: str) -> str:
    if not page_id or not system_token:
        raise PostError("FACEBOOK_PAGE_ID and META_SYSTEM_USER_TOKEN must be set.")
    response = requests.get(f"{GRAPH}/{page_id}", params={"fields": "access_token", "access_token": system_token},
                            timeout=30)
    data = _payload(response)
    token = data.get("access_token")
    if not response.ok or "error" in data or not isinstance(token, str) or not token:
        raise PostError("Could not resolve a Page access token. Check that the System User still has Full access "
                        "to this Page and the required Page permissions.")
    return token


def fb_publish_photo(page_token: str, page_id: str, image: Path, caption: str, published: bool = True) -> str:
    mime = "image/png" if image.suffix.lower() == ".png" else "image/jpeg"
    with image.open("rb") as handle:
        response = requests.post(
            f"{GRAPH}/{page_id}/photos",
            data={"caption": caption, "published": "true" if published else "false",
                  "no_story": "false" if published else "true", "access_token": page_token},
            files={"source": (image.name, handle, mime)},
            timeout=120,
        )
    data = _check(response, "Facebook photo upload")
    if "id" not in data:
        raise PostError(f"Facebook did not return a photo id: {data}")
    return str(data["id"])


def fb_comment(page_token: str, object_id: str, message: str, tries: int = 3, wait: int = 20) -> str:
    """Comment on one of the Page's own posts (photo / video / Reel id). Needs the pages_manage_engagement permission.
    A fresh video or Reel may still be processing, so a failed try is repeated a couple of times."""
    last = ""
    for attempt in range(tries):
        response = requests.post(f"{GRAPH}/{object_id}/comments", data={"message": message, "access_token": page_token}, timeout=60)
        try:
            data = _check(response, "Facebook comment")
            if data.get("id"):
                return str(data["id"])
            last = f"no comment id: {data}"
        except PostError as exc:
            last = str(exc)
            if "(#200)" in last or "permission" in last.lower() or "OAuth" in last:
                break  # missing permission / bad token: retrying will not help
        if attempt < tries - 1:
            time.sleep(wait)
    raise PostError(last)


def fb_photo_url(page_token: str, photo_id: str) -> str:
    """Public URL of a photo that is already on Facebook (Instagram needs a public image URL)."""
    response = requests.get(f"{GRAPH}/{photo_id}", params={"fields": "images", "access_token": page_token}, timeout=30)
    data = _check(response, "Reading the Facebook photo URL")
    images = data.get("images") or []
    if not images or not images[0].get("source"):
        raise PostError(f"Facebook returned no image URL: {data}")
    return images[0]["source"]


GRAPH_VIDEO = GRAPH.replace("://graph.facebook.com", "://graph-video.facebook.com")
VIDEO_CHUNK = 8 * 1024 * 1024


def fb_publish_video(page_token: str, page_id: str, video: Path, caption: str) -> str:
    """Normal (non-Reel) Page video, uploaded in chunks (start -> transfer... -> finish) so big files never hit HTTP 413."""
    size = video.stat().st_size
    start = _check(requests.post(f"{GRAPH_VIDEO}/{page_id}/videos", timeout=120,
                                 data={"upload_phase": "start", "file_size": str(size), "access_token": page_token}),
                   "Facebook video upload (start)")
    session, video_id = str(start.get("upload_session_id", "")), str(start.get("video_id", ""))
    if not session or not video_id:
        raise PostError(f"Facebook video start returned no session: {start}")
    lo, hi = int(start.get("start_offset", 0)), int(start.get("end_offset", 0))
    with video.open("rb") as handle:
        while lo < size and hi > lo:
            handle.seek(lo)
            chunk = handle.read(min(hi - lo, VIDEO_CHUNK))
            last: PostError | None = None
            for attempt in range(3):
                try:
                    reply = _check(requests.post(
                        f"{GRAPH_VIDEO}/{page_id}/videos", timeout=900,
                        data={"upload_phase": "transfer", "start_offset": str(lo), "upload_session_id": session,
                              "access_token": page_token},
                        files={"video_file_chunk": (video.name, chunk, "application/octet-stream")}),
                        "Facebook video upload (chunk)")
                    break
                except PostError as exc:
                    last = exc
                    time.sleep(5 * (attempt + 1))
            else:
                assert last is not None
                raise last
            lo, hi = int(reply.get("start_offset", size)), int(reply.get("end_offset", size))
    finish = _check(requests.post(f"{GRAPH_VIDEO}/{page_id}/videos", timeout=300,
                                  data={"upload_phase": "finish", "upload_session_id": session, "description": caption,
                                        "published": "true", "access_token": page_token}),
                    "Facebook video upload (finish)")
    if finish.get("success") is False:
        raise PostError(f"Facebook did not accept the video: {finish}")
    return video_id


def fb_publish_reel(page_token: str, page_id: str, video: Path, caption: str) -> str:
    """Facebook Reel: start -> upload -> finish (3 phases, official Reels Publishing API)."""
    start = _check(requests.post(f"{GRAPH}/{page_id}/video_reels",
                                 data={"upload_phase": "start", "access_token": page_token}, timeout=60),
                   "Facebook Reel (start)")
    video_id = str(start.get("video_id", ""))
    if not video_id:
        raise PostError(f"Facebook Reel start returned no video_id: {start}")
    upload_url = start.get("upload_url") or f"https://rupload.facebook.com/video-upload/{GRAPH_VERSION}/{video_id}"

    size = video.stat().st_size
    with video.open("rb") as handle:
        response = requests.post(upload_url, headers={"Authorization": f"OAuth {page_token}", "offset": "0",
                                                      "file_size": str(size)}, data=handle, timeout=1800)
    _check(response, "Facebook Reel (upload)")

    _check(requests.post(f"{GRAPH}/{page_id}/video_reels",
                         data={"video_id": video_id, "upload_phase": "finish", "video_state": "PUBLISHED",
                               "description": caption, "access_token": page_token}, timeout=120),
           "Facebook Reel (finish)")

    # Processing can take a minute or two. We wait a little so a failure shows up in the log.
    for _ in range(18):
        time.sleep(10)
        info = _payload(requests.get(f"{GRAPH}/{video_id}", params={"fields": "status", "access_token": page_token},
                                     timeout=30))
        status = (info.get("status") or {}).get("video_status")
        if status == "ready":
            return video_id
        if status in {"upload_failed", "error", "expired"}:
            raise PostError(f"Facebook Reel processing failed: {info}")
    print("Facebook Reel was accepted and is still processing; it should appear on the Page shortly.")
    return video_id


# ======================================================================================
# Instagram (Instagram API with Facebook Login — the Instagram account must be linked to the Page)
# ======================================================================================

def ig_user_id(page_token: str, page_id: str) -> str:
    override = os.getenv("INSTAGRAM_USER_ID", "").strip()
    if override:
        return override
    response = requests.get(f"{GRAPH}/{page_id}",
                            params={"fields": "instagram_business_account", "access_token": page_token}, timeout=30)
    data = _check(response, "Finding the linked Instagram account")
    account = data.get("instagram_business_account") or {}
    if not account.get("id"):
        raise PostError("No Instagram professional account is linked to this Facebook Page. Link it first "
                        "(see the setup guide, Part 2, step 2) — or set INSTAGRAM_USER_ID.")
    return str(account["id"])


def _ig_wait(token: str, container_id: str, minutes: int = 8) -> None:
    for _ in range(minutes * 6):
        info = _payload(requests.get(f"{GRAPH}/{container_id}", params={"fields": "status_code,status",
                                                                        "access_token": token}, timeout=30))
        code = info.get("status_code")
        if code == "FINISHED":
            return
        if code in {"ERROR", "EXPIRED"}:
            raise PostError(f"Instagram could not process the media: {info}")
        time.sleep(10)
    raise PostError("Instagram is still processing the media after several minutes; giving up for this run.")


def _ig_publish(token: str, ig_id: str, container_id: str) -> str:
    data = _check(requests.post(f"{GRAPH}/{ig_id}/media_publish",
                                data={"creation_id": container_id, "access_token": token}, timeout=60),
                  "Instagram publish")
    return str(data.get("id", ""))


def ig_publish_image(token: str, ig_id: str, image_url: str, caption: str) -> str:
    data = _check(requests.post(f"{GRAPH}/{ig_id}/media",
                                data={"image_url": image_url, "caption": caption, "access_token": token},
                                timeout=60), "Instagram image container")
    container = str(data["id"])
    _ig_wait(token, container, minutes=3)
    return _ig_publish(token, ig_id, container)


def ig_publish_reel(token: str, ig_id: str, video: Path, caption: str, public_url: str | None = None) -> str:
    """Upload the file straight to Instagram (resumable upload). Falls back to a public URL if given."""
    try:
        data = _check(requests.post(f"{GRAPH}/{ig_id}/media",
                                    data={"media_type": "REELS", "upload_type": "resumable", "caption": caption,
                                          "access_token": token}, timeout=60), "Instagram Reel container")
        container = str(data["id"])
        upload_url = data.get("uri") or f"https://rupload.facebook.com/ig-api-upload/{GRAPH_VERSION}/{container}"
        with video.open("rb") as handle:
            response = requests.post(upload_url, headers={"Authorization": f"OAuth {token}", "offset": "0",
                                                          "file_size": str(video.stat().st_size)},
                                     data=handle, timeout=1800)
        _check(response, "Instagram Reel upload")
    except PostError as first_error:
        if not public_url:
            raise
        print(f"Instagram direct upload failed ({first_error}); trying the public URL instead.")
        data = _check(requests.post(f"{GRAPH}/{ig_id}/media",
                                    data={"media_type": "REELS", "video_url": public_url, "caption": caption,
                                          "access_token": token}, timeout=60), "Instagram Reel container (URL)")
        container = str(data["id"])
    _ig_wait(token, container)
    return _ig_publish(token, ig_id, container)


# ======================================================================================
# Pinterest (API v5)
# ======================================================================================

def _pin_headers(token: str) -> dict:
    return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}


def pinterest_boards(token: str) -> list[dict]:
    boards: list[dict] = []
    bookmark = None
    while True:
        params = {"page_size": 100}
        if bookmark:
            params["bookmark"] = bookmark
        data = _check(requests.get(f"{PINTEREST_API}/boards", headers=_pin_headers(token), params=params, timeout=30),
                      "Pinterest board list")
        boards += data.get("items", [])
        bookmark = data.get("bookmark")
        if not bookmark:
            return boards


def _create_pin(token: str, body: dict) -> str:
    last: PostError | None = None
    for attempt in range(3):  # Pinterest sometimes fails on the first try and works on the second
        response = requests.post(f"{PINTEREST_API}/pins", headers=_pin_headers(token), json=body, timeout=60)
        try:
            return str(_check(response, "Pinterest pin").get("id", ""))
        except PostError as exc:
            last = exc
            if response.status_code in (400, 401, 403, 404):
                break
            time.sleep(5 * (attempt + 1))
    assert last is not None
    raise last


def pinterest_image_pin(token: str, board_id: str, image: Path, title: str, description: str, link: str = "") -> str:
    body = {
        "board_id": board_id,
        "title": title[:100],
        "description": description[:800],
        "media_source": {"source_type": "image_base64", "content_type": "image/jpeg",
                         "data": base64.b64encode(image.read_bytes()).decode("ascii")},
    }
    if link:
        body["link"] = link
    return _create_pin(token, body)


def pinterest_video_pin(token: str, board_id: str, video: Path, cover_jpeg: Path | None, title: str,
                        description: str, link: str = "") -> str:
    reg = _check(requests.post(f"{PINTEREST_API}/media", headers=_pin_headers(token), json={"media_type": "video"},
                               timeout=30), "Pinterest media registration")
    media_id = str(reg["media_id"])
    with video.open("rb") as handle:
        up = requests.post(reg["upload_url"], data=reg["upload_parameters"],
                           files={"file": (video.name, handle, "video/mp4")}, timeout=1800)
    if not up.ok:
        raise PostError(f"Pinterest video upload failed (HTTP {up.status_code}): {up.text[:300]}")

    for _ in range(60):
        info = _check(requests.get(f"{PINTEREST_API}/media/{media_id}", headers=_pin_headers(token), timeout=30),
                      "Pinterest media status")
        status = info.get("status")
        if status == "succeeded":
            break
        if status == "failed":
            raise PostError(f"Pinterest could not process the video: {info}")
        time.sleep(10)
    else:
        raise PostError("Pinterest is still processing the video after 10 minutes; giving up for this run.")

    source = {"source_type": "video_id", "media_id": media_id}
    if cover_jpeg and cover_jpeg.exists():
        source["cover_image_content_type"] = "image/jpeg"
        source["cover_image_data"] = base64.b64encode(cover_jpeg.read_bytes()).decode("ascii")
    else:
        source["cover_image_key_frame_time"] = 1
    body = {"board_id": board_id, "title": title[:100], "description": description[:800], "media_source": source}
    if link:
        body["link"] = link
    return _create_pin(token, body)


# ======================================================================================
# Threads (official Threads API, graph.threads.net)
# ======================================================================================

THREADS_API = os.getenv("THREADS_API_BASE", "https://graph.threads.net/v1.0").rstrip("/")
THREADS_TEXT_LIMIT = 500


def threads_trim(text: str, limit: int = THREADS_TEXT_LIMIT) -> str:
    """Threads allows 500 characters. Cut at a word edge so a hashtag or link is never sliced in half."""
    text = (text or "").strip()
    if len(text) <= limit:
        return text
    cut = text[:limit]
    space = max(cut.rfind(" "), cut.rfind("\n"))
    return (cut[:space] if space > limit * 0.6 else cut).rstrip()


def upload_temp_file(path: Path, hours: int = 72) -> str:
    """Free temporary public link for a local file (Threads must download pictures/videos from a public URL)."""
    hours = 72 if hours not in (1, 12, 24, 72) else hours
    with path.open("rb") as handle:
        response = requests.post("https://litterbox.catbox.moe/resources/internals/api.php",
                                 data={"reqtype": "fileupload", "time": f"{hours}h"},
                                 files={"fileToUpload": (path.name, handle)}, timeout=900)
    url = response.text.strip()
    if not response.ok or not url.startswith("http"):
        raise PostError(f"Temporary file upload failed (HTTP {response.status_code}): {url[:200]}")
    return url


def _threads_wait(token: str, container_id: str, seconds: int) -> None:
    deadline = time.time() + seconds
    while time.time() < deadline:
        response = requests.get(f"{THREADS_API}/{container_id}", timeout=30,
                                params={"fields": "status,error_message", "access_token": token})
        data = _payload(response)
        status = data.get("status")
        if status in ("FINISHED", "PUBLISHED"):
            return
        if status in ("ERROR", "EXPIRED"):
            raise PostError(f"Threads could not process the media: {data.get('error_message') or status}")
        time.sleep(4)
    raise PostError("Threads is still processing the media; giving up for this run.")


def threads_publish(token: str, user_id: str, text: str, image_url: str = "", video_url: str = "") -> str:
    """Creates a Threads post (text, picture or video) and publishes it. Returns the post id."""
    if not token or not user_id:
        raise PostError("Threads token or user id is missing.")
    body = {"access_token": token, "text": threads_trim(text)}
    if video_url:
        body.update(media_type="VIDEO", video_url=video_url)
    elif image_url:
        body.update(media_type="IMAGE", image_url=image_url)
    else:
        body.update(media_type="TEXT")
    created = _check(requests.post(f"{THREADS_API}/{user_id}/threads", data=body, timeout=60), "Threads container")
    container = str(created.get("id", ""))
    if not container:
        raise PostError(f"Threads gave no container id: {created}")
    _threads_wait(token, container, 480 if video_url else 90)
    last: PostError | None = None
    for attempt in range(3):
        response = requests.post(f"{THREADS_API}/{user_id}/threads_publish", timeout=60,
                                 data={"creation_id": container, "access_token": token})
        try:
            return str(_check(response, "Threads publish").get("id", ""))
        except PostError as exc:
            last = exc
            if response.status_code in (400, 401, 403):
                break
            time.sleep(8 * (attempt + 1))
    assert last is not None
    raise last


def threads_refresh(token: str) -> dict:
    """Renews a long-lived Threads token (valid 60 days). Needs no app secret."""
    data = _check(requests.get("https://graph.threads.net/refresh_access_token", timeout=30,
                               params={"grant_type": "th_refresh_token", "access_token": token}), "Threads token refresh")
    return {"token": data["access_token"], "expiresIn": int(data.get("expires_in") or 5184000)}


def pinterest_refresh(app_id: str, app_secret: str, refresh_token: str) -> dict:
    raw = base64.b64encode(f"{app_id}:{app_secret}".encode()).decode()
    data = _check(requests.post(f"{PINTEREST_API}/oauth/token", timeout=30,
                                headers={"Authorization": f"Basic {raw}", "Content-Type": "application/x-www-form-urlencoded"},
                                data={"grant_type": "refresh_token", "refresh_token": refresh_token}),
                  "Pinterest token refresh")
    return {"token": data["access_token"], "refreshToken": data.get("refresh_token") or refresh_token,
            "expiresIn": int(data.get("expires_in") or 2592000)}
