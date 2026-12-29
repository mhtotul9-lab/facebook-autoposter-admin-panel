# -*- coding: utf-8 -*-
"""Where the poster reads its settings from and writes its results to.

  FirestoreStore  - the real thing. Reads what you set in the dashboard (Firebase Firestore, free Spark plan).
  LocalStore      - a plain JSON file, only for testing on your own computer (python runner.py --local test.json).

Data layout (the dashboard uses exactly the same one):
  settings/global      -> GitHub / AI settings of the whole tool
  accounts/{id}        -> one Facebook Page (+ optional linked Instagram) with its daily plan
  state/{id}           -> what was already posted today (so nothing is posted twice)
  state/_runner        -> "last time the poster ran" (shown on the dashboard)
  logs/{auto id}       -> one line per post attempt (newest shown in the dashboard)
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timezone
from pathlib import Path

LOG_KEEP = 300


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class LocalStore:
    def __init__(self, path: str):
        self.path = Path(path)
        self.data = json.loads(self.path.read_text(encoding="utf-8")) if self.path.is_file() else {}
        for key, empty in (("settings", {}), ("accounts", {}), ("state", {}), ("logs", [])):
            self.data.setdefault(key, empty)

    def _save(self) -> None:
        self.path.write_text(json.dumps(self.data, ensure_ascii=False, indent=1), encoding="utf-8")

    def get_settings(self) -> dict:
        return dict(self.data["settings"])

    def list_accounts(self) -> dict:
        return json.loads(json.dumps(self.data["accounts"]))

    def patch_account(self, account_id: str, fields: dict) -> None:
        """Merges `fields` (nested dicts) into the account, e.g. renewed tokens."""
        def merge(dst, src):
            for k, v in src.items():
                if isinstance(v, dict) and isinstance(dst.get(k), dict):
                    merge(dst[k], v)
                else:
                    dst[k] = v
        merge(self.data["accounts"].setdefault(account_id, {}), fields)
        self._save()

    def get_state(self, account_id: str) -> dict:
        return json.loads(json.dumps(self.data["state"].get(account_id, {})))

    def set_state(self, account_id: str, state: dict) -> None:
        self.data["state"][account_id] = state
        self._save()

    def add_log(self, entry: dict) -> None:
        self.data["logs"].append(entry)
        self.data["logs"] = self.data["logs"][-LOG_KEEP:]
        self._save()


class FirestoreStore:
    def __init__(self, service_account_json: str):
        import firebase_admin  # imported here so local tests do not need the package
        from firebase_admin import credentials, firestore

        info = json.loads(service_account_json)
        if not firebase_admin._apps:
            firebase_admin.initialize_app(credentials.Certificate(info))
        self.db = firestore.client()
        self._firestore = firestore

    def get_settings(self) -> dict:
        snap = self.db.collection("settings").document("global").get()
        return snap.to_dict() or {} if snap.exists else {}

    def list_accounts(self) -> dict:
        return {doc.id: (doc.to_dict() or {}) for doc in self.db.collection("accounts").stream()}

    def patch_account(self, account_id: str, fields: dict) -> None:
        self.db.collection("accounts").document(account_id).set(fields, merge=True)

    def get_state(self, account_id: str) -> dict:
        snap = self.db.collection("state").document(account_id).get()
        return (snap.to_dict() or {}) if snap.exists else {}

    def set_state(self, account_id: str, state: dict) -> None:
        self.db.collection("state").document(account_id).set(state)

    def add_log(self, entry: dict) -> None:
        entry = dict(entry)
        entry["ts"] = self._firestore.SERVER_TIMESTAMP
        self.db.collection("logs").add(entry)

    def prune_logs(self) -> None:
        """Keep only the newest LOG_KEEP log lines so the free database never fills up."""
        try:
            old = list(self.db.collection("logs").order_by("ts", direction=self._firestore.Query.DESCENDING)
                       .offset(LOG_KEEP).limit(200).stream())
            for doc in old:
                doc.reference.delete()
        except Exception as exc:  # cleaning is optional - never stop the run for it
            print(f"(could not clean old logs: {type(exc).__name__})")


def open_store(local_path: str | None):
    if local_path:
        return LocalStore(local_path)
    raw = os.getenv("FIREBASE_SERVICE_ACCOUNT", "").strip()
    if not raw:
        raise RuntimeError("FIREBASE_SERVICE_ACCOUNT secret is missing. Add it in GitHub: Settings > Secrets and "
                           "variables > Actions (the setup guide in the dashboard explains how).")
    return FirestoreStore(raw)
