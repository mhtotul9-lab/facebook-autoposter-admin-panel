"use strict";
const { makeRpc } = require("../lib/rpc");
const S = require("../lib/server");

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST লাগবে" });
  const auth = String(req.headers.authorization || "");
  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
  try {
    const rpc = makeRpc({ db: S.db(), verify: S.verify, deps: { dispatch: S.dispatch, deleteBlob: S.deleteBlob } });
    const out = await rpc.handle({ ...body, token: auth.replace(/^Bearer\s+/i, "") });
    res.status(out.status).json(out.body);
  } catch (e) {
    res.status(500).json({ error: "সার্ভার সেটআপে সমস্যা: " + e.message });
  }
};
