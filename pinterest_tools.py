#!/usr/bin/env python3
"""Pinterest helper — three small jobs.

  python pinterest_tools.py login     one time, on your own computer: gets your access + refresh tokens
  python pinterest_tools.py boards    prints the ID of each of your boards
  python pinterest_tools.py refresh   used by the monthly GitHub workflow: renews the tokens and saves them in Secrets

Needs: pip install requests
"""
from __future__ import annotations

import base64
import getpass
import os
import secrets
import subprocess
import sys
from urllib.parse import parse_qs, quote, urlparse

import requests

TOKEN_URL = "https://api.pinterest.com/v5/oauth/token"
SCOPES = "boards:read,pins:read,pins:write,user_accounts:read"


def basic_header(app_id: str, app_secret: str) -> dict:
    raw = base64.b64encode(f"{app_id}:{app_secret}".encode()).decode()
    return {"Authorization": f"Basic {raw}", "Content-Type": "application/x-www-form-urlencoded"}


def login() -> int:
    app_id = input("Pinterest App ID: ").strip()
    app_secret = getpass.getpass("Pinterest App secret key (typing is hidden): ").strip()
    redirect = input("Redirect URI you added in the app [http://localhost:8085/]: ").strip() or "http://localhost:8085/"
    state = secrets.token_urlsafe(12)
    url = (f"https://www.pinterest.com/oauth/?client_id={app_id}&redirect_uri={quote(redirect, safe='')}"
           f"&response_type=code&scope={quote(SCOPES, safe='')}&state={state}")
    print("\n1) Open this link in your browser (logged in to the right Pinterest account) and click 'Give access':\n")
    print(url)
    print("\n2) The page that opens afterwards will probably say 'This site can't be reached' — that is NORMAL.")
    print("   Copy the FULL address from the browser's address bar and paste it here.\n")
    pasted = input("Pasted address: ").strip()
    query = parse_qs(urlparse(pasted).query)
    if query.get("state", [""])[0] != state:
        print("The address does not belong to this login attempt. Run the command again.", file=sys.stderr)
        return 1
    code = query.get("code", [""])[0]
    if not code:
        print("No 'code=' found in that address.", file=sys.stderr)
        return 1
    response = requests.post(TOKEN_URL, headers=basic_header(app_id, app_secret), timeout=30, data={
        "grant_type": "authorization_code", "code": code, "redirect_uri": redirect, "continuous_refresh": "true"})
    data = response.json() if response.content else {}
    if not response.ok or "access_token" not in data:
        print(f"Pinterest refused: {data}", file=sys.stderr)
        return 1
    print("\nSUCCESS. Save these as GitHub Secrets (do not share them with anyone):\n")
    print(f"PINTEREST_ACCESS_TOKEN  = {data['access_token']}")
    print(f"PINTEREST_REFRESH_TOKEN = {data.get('refresh_token', '(none returned)')}")
    return 0


def boards() -> int:
    token = os.getenv("PINTEREST_ACCESS_TOKEN") or getpass.getpass("PINTEREST_ACCESS_TOKEN (hidden): ").strip()
    import platforms as P
    items = P.pinterest_boards(token)
    if not items:
        print("No boards found. Create a board on Pinterest first.")
    for board in items:
        print(f"{board['id']}   {board.get('name')}")
    return 0


def refresh() -> int:
    app_id, app_secret = os.getenv("PINTEREST_APP_ID", ""), os.getenv("PINTEREST_APP_SECRET", "")
    old = os.getenv("PINTEREST_REFRESH_TOKEN", "")
    repo = os.getenv("GITHUB_REPOSITORY", "")
    if not (app_id and app_secret and old and repo and os.getenv("GH_TOKEN")):
        print("Missing PINTEREST_APP_ID / PINTEREST_APP_SECRET / PINTEREST_REFRESH_TOKEN / GH_PAT secrets.", file=sys.stderr)
        return 1
    response = requests.post(TOKEN_URL, headers=basic_header(app_id, app_secret), timeout=30,
                             data={"grant_type": "refresh_token", "refresh_token": old})
    data = response.json() if response.content else {}
    if not response.ok or "access_token" not in data:
        print(f"Pinterest refused to refresh (HTTP {response.status_code}). Run 'login' again and update the secrets.",
              file=sys.stderr)
        return 1
    new_values = {"PINTEREST_ACCESS_TOKEN": data["access_token"],
                  "PINTEREST_REFRESH_TOKEN": data.get("refresh_token") or old}  # Pinterest may rotate the refresh token
    for name, value in new_values.items():
        print(f"::add-mask::{value}")
        subprocess.run(["gh", "secret", "set", name, "--repo", repo], input=value, text=True, check=True)
        print(f"Updated secret {name}")
    return 0


if __name__ == "__main__":
    commands = {"login": login, "boards": boards, "refresh": refresh}
    if len(sys.argv) != 2 or sys.argv[1] not in commands:
        print(__doc__)
        raise SystemExit(2)
    raise SystemExit(commands[sys.argv[1]]())
