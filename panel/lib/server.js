"use strict";
// Real wiring: Firebase Admin, GitHub dispatch, Vercel Blob. Used by the three files in /api.
const admin = require("firebase-admin");

function app() {
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT বসানো নেই");
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
  }
  return admin;
}
const db = () => app().firestore();
const verify = async (token) => { const d = await app().auth().verifyIdToken(token); return { uid: d.uid, email: d.email, email_verified: d.email_verified, name: d.name }; };

async function dispatch() {
  const repo = process.env.GH_REPO, token = process.env.GH_TOKEN;
  if (!repo || !token) throw new Error("GH_REPO / GH_TOKEN বসানো নেই");
  const res = await fetch(`https://api.github.com/repos/${repo}/actions/workflows/panel-runner.yml/dispatches`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "jolrasi-panel" },
    body: JSON.stringify({ ref: process.env.GH_BRANCH || "main" }),
  });
  if (res.status !== 204) throw new Error(`GitHub workflow চালু করা গেল না (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}`);
}
async function deleteBlob(url) { const { del } = await import("@vercel/blob"); await del(url); }

module.exports = { db, verify, dispatch, deleteBlob };
