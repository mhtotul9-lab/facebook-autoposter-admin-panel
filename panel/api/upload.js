"use strict";
// Gives the browser a short-lived permission to upload ONE file straight to Vercel Blob (so big videos work).
const L = require("../lib/logic");
const S = require("../lib/server");

module.exports = async (req, res) => {
  try {
    const { handleUpload } = await import("@vercel/blob/client");
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body;
    const json = await handleUpload({
      body, request: req,
      onBeforeGenerateToken: async (pathname, clientPayload) => {
        const { token, businessId } = JSON.parse(clientPayload || "{}");
        const claims = await S.verify(token);
        const snap = await S.db().collection("users").doc(claims.uid).get();
        const user = snap.exists ? { uid: claims.uid, ...snap.data() } : null;
        if (!L.can(user, businessId, "upload")) throw new Error("আপলোডের অনুমতি নেই");
        return {
          allowedContentTypes: ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime"],
          maximumSizeInBytes: 150 * 1024 * 1024, addRandomSuffix: true,
        };
      },
      onUploadCompleted: async () => {},
    });
    res.status(200).json(json);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};
