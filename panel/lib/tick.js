"use strict";
const L = require("./logic");

/** Looks at every business, creates a "run" for each post that is due now, and asks GitHub to start the runner. */
async function tick({ db, dispatch, now = new Date() }) {
  const settings = (await db.collection("settings").doc("global").get()).data() || {};
  if (settings.stop) return { stopped: true, created: [] };
  const created = [];
  const businesses = (await db.collection("businesses").get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  for (const biz of businesses) {
    for (const { runId, entry } of L.dueEntries(biz, now)) {
      try {
        await db.collection("runs").doc(runId).create({ businessId: biz.id, type: entry.type, entryId: entry.id, status: "queued",
          date: L.dhaka(now).date, scheduledFor: entry.time, createdAt: now.toISOString() });
        created.push(runId);
      } catch (e) {
        if (!/ALREADY_EXISTS|already exists/i.test(String(e && (e.message || e.code)))) throw e; // already handled today
      }
    }
  }
  // queued runs that nobody started (e.g. the first dispatch failed) are retried after 20 minutes
  const queued = (await db.collection("runs").where("status", "==", "queued").get()).docs.map((d) => d.data());
  const stale = queued.some((r) => now.getTime() - Date.parse(r.createdAt) > 20 * 60 * 1000);
  let dispatched = false;
  if (created.length || stale) { await dispatch(); dispatched = true; }
  // housekeeping: forget runs older than 30 days (once is enough, it is cheap)
  const cutoff = new Date(now.getTime() - 30 * 86400000).toISOString();
  if (now.getUTCHours() === 21) { // = 03:00 in Dhaka
    const old = (await db.collection("runs").where("createdAt", "<", cutoff).get()).docs;
    for (const d of old) await d.ref.delete();
  }
  return { created, dispatched };
}
module.exports = { tick };
