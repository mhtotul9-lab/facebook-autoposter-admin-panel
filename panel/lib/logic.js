"use strict";
// Pure logic of the panel: time, permissions, validation, encryption. No network, easy to test.
const crypto = require("crypto");

const CUSTOM_TYPES = ["image", "video"];
const CLASSIC_TYPES = ["image", "video", "morning", "midday", "evening", "campus", "fashion", "life"];
const PERMS = ["upload", "schedule", "postnow", "history"];
const DUE_WINDOW_MIN = 50; // a post still goes out if the timer was late by up to this many minutes

const bad = (msg) => { const e = new Error(msg); e.status = 400; return e; };
function typesFor(kind) { return kind === "classic" ? CLASSIC_TYPES : CUSTOM_TYPES; }

// ---------- Dhaka time (UTC+6, no daylight saving) ----------
function dhaka(date = new Date()) {
  const d = new Date(date.getTime() + 6 * 3600 * 1000);
  const iso = d.toISOString();
  return { date: iso.slice(0, 10), minutes: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay(), iso };
}
function toMinutes(hhmm) { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || "")); return m ? +m[1] * 60 + +m[2] : null; }

/** Entries of one business that should be started now. Returns [{runId, entry}] (dedupe is done by the run id). */
function dueEntries(biz, now = new Date()) {
  const t = dhaka(now);
  const out = [];
  if (!biz || biz.active === false) return out;
  for (const entry of biz.schedule || []) {
    if (!entry || entry.enabled === false) continue;
    const at = toMinutes(entry.time);
    if (at === null) continue;
    const days = Array.isArray(entry.days) && entry.days.length ? entry.days : [0, 1, 2, 3, 4, 5, 6];
    if (!days.includes(t.dow)) continue;
    if (t.minutes >= at && t.minutes < at + DUE_WINDOW_MIN) {
      out.push({ runId: `${biz.id}_${entry.id}_${t.date}`, entry });
    }
  }
  return out;
}

// ---------- permissions ----------
function isOwner(user) { return !!user && user.role === "owner" && user.status === "approved"; }
function can(user, businessId, perm) {
  if (!user || user.status !== "approved") return false;
  if (user.role === "owner") return true;
  if (!(user.businessIds || []).includes(businessId)) return false;
  const p = (user.perms || {})[businessId] || {};
  return p[perm] === true;
}
function canSee(user, businessId) {
  return isOwner(user) || (!!user && user.status === "approved" && (user.businessIds || []).includes(businessId));
}

// ---------- validation ----------
function cleanSchedule(list, kind) {
  if (!Array.isArray(list)) throw bad("সময়সূচি তালিকা হতে হবে");
  if (list.length > 30) throw bad("একটা ব্যবসায় সর্বোচ্চ ৩০টা সময় দেওয়া যাবে");
  const allowed = typesFor(kind);
  const seen = new Set();
  return list.map((e, i) => {
    const time = String(e.time || "");
    if (toMinutes(time) === null) throw bad(`সারি ${i + 1}: সময় ঠিক নেই (যেমন 19:30 লিখুন)`);
    if (!allowed.includes(e.type)) throw bad(`সারি ${i + 1}: '${e.type}' ধরনটা এই ব্যবসায় চালু নেই`);
    let id = String(e.id || "").replace(/[^a-zA-Z0-9]/g, "").slice(0, 16) || crypto.randomBytes(4).toString("hex");
    while (seen.has(id)) id = crypto.randomBytes(4).toString("hex");
    seen.add(id);
    const days = Array.isArray(e.days) ? [...new Set(e.days.map(Number).filter((n) => n >= 0 && n <= 6))].sort() : [0, 1, 2, 3, 4, 5, 6];
    return { id, time, type: e.type, days: days.length ? days : [0, 1, 2, 3, 4, 5, 6], enabled: e.enabled !== false };
  });
}
const BLOB_HOST = /^[a-z0-9-]+\.public\.blob\.vercel-storage\.com$/;
function checkBlobUrl(url) {
  let u;
  try { u = new URL(url); } catch { throw bad("ফাইলের লিংক ঠিক নেই"); }
  if (u.protocol !== "https:" || !BLOB_HOST.test(u.hostname)) throw bad("শুধু এই প্যানেলে আপলোড করা ফাইল চলবে");
  return u.toString();
}
const str = (v, max = 200) => String(v == null ? "" : v).trim().slice(0, max);
function cleanBusiness(input, old = {}) {
  const kind = input.kind === "classic" ? "classic" : "custom";
  const p = input.platforms || {};
  const out = {
    name: str(input.name, 80), category: str(input.category, 40), brandNameBn: str(input.brandNameBn, 40),
    kind, pageId: str(input.pageId, 40).replace(/\D/g, ""), igId: str(input.igId, 40).replace(/\D/g, ""),
    pinterestBoardId: str(input.pinterestBoardId, 60), pinterestLink: str(input.pinterestLink, 300),
    platforms: { facebook: p.facebook !== false, instagram: !!p.instagram, pinterest: !!p.pinterest },
    aiCaptions: !!input.aiCaptions, active: input.active !== false,
  };
  if (!out.name) throw bad("ব্যবসার নাম দিন");
  return { ...old, ...out, schedule: old.schedule || [] };
}

// ---------- encryption (AES-256-GCM; same format as runner.py) ----------
function key() {
  const hex = process.env.SECRET_KEY || "";
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("SECRET_KEY ঠিকমতো বসানো নেই (৬৪টা হেক্স অক্ষর)");
  return Buffer.from(hex, "hex");
}
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64");
}
function decrypt(b64) {
  const raw = Buffer.from(b64, "base64");
  const d = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
}

module.exports = { CUSTOM_TYPES, CLASSIC_TYPES, PERMS, DUE_WINDOW_MIN, typesFor, dhaka, toMinutes, dueEntries, isOwner, can, canSee,
  cleanSchedule, checkBlobUrl, cleanBusiness, str, encrypt, decrypt };
