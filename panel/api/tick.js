"use strict";
const crypto = require("crypto");
const { tick } = require("../lib/tick");
const S = require("../lib/server");

const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET || "";
  const given = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "") || String(req.query.key || "");
  if (!secret || !same(given, secret)) return res.status(401).json({ error: "unauthorized" });
  try {
    res.status(200).json(await tick({ db: S.db(), dispatch: S.dispatch }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
