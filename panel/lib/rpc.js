"use strict";
// All panel actions. The browser never touches the database directly: every action comes through here,
// is checked against the logged-in user's role and permissions, and only then reads or writes Firestore.
const L = require("./logic");

const iso = () => new Date().toISOString();
const rid = () => require("crypto").randomBytes(5).toString("hex");

function makeRpc({ db, verify, deps }) {
  const D = Object.assign({ deleteBlob: async () => {}, dispatch: async () => {}, now: () => new Date(), ownerEmail: () => process.env.OWNER_EMAIL || "" }, deps || {});
  const col = (n) => db.collection(n);
  const list = async (q) => (await q.get()).docs.map((d) => ({ id: d.id, ...d.data() }));
  const audit = (ctx, action, extra = {}) => col("audit").doc(`${Date.now()}_${rid()}`).set({ at: iso(), uid: ctx.uid, email: ctx.user.email, action, ...extra });
  const fail = (msg, code = 400) => { const e = new Error(msg); e.status = code; throw e; };
  const need = (ok, msg = "এই কাজের অনুমতি আপনার নেই", code = 403) => { if (!ok) fail(msg, code); };

  async function loadUser(claims) {
    const ref = col("users").doc(claims.uid);
    let snap = await ref.get();
    const email = String(claims.email || "").toLowerCase();
    const isOwnerEmail = !!email && email === String(D.ownerEmail()).toLowerCase() && claims.email_verified === true;
    if (!snap.exists) {
      await ref.set({ email, name: claims.name || email.split("@")[0], role: isOwnerEmail ? "owner" : "staff",
        status: isOwnerEmail ? "approved" : "pending", businessIds: [], perms: {}, instructions: "", createdAt: iso() });
      snap = await ref.get();
    } else if (isOwnerEmail && (snap.data().role !== "owner" || snap.data().status !== "approved")) {
      await ref.update({ role: "owner", status: "approved" });
      snap = await ref.get();
    }
    return { uid: claims.uid, ...snap.data() };
  }

  const publicBiz = (b, s) => ({ ...b, hasFbToken: !!(s && s.fbToken), hasPinterestToken: !!(s && s.pinterestToken) });

  const actions = {
    // ------------------------------------------------------------------ everything the screen needs
    async bootstrap(ctx) {
      const u = ctx.user;
      const base = { user: { uid: u.uid, email: u.email, name: u.name, role: u.role, status: u.status, instructions: u.instructions || "",
        businessIds: u.businessIds || [], perms: u.perms || {} } };
      if (u.status !== "approved") return base;
      const stop = ((await col("settings").doc("global").get()).data() || {}).stop === true;
      let businesses = await list(col("businesses"));
      if (!L.isOwner(u)) businesses = businesses.filter((b) => L.canSee(u, b.id));
      const secrets = {};
      for (const b of businesses) secrets[b.id] = (await col("secrets").doc(b.id).get()).data() || {};
      const media = [], runs = [];
      for (const b of businesses) {
        const m = await list(col("media").where("businessId", "==", b.id));
        m.sort((x, y) => String(x.order).localeCompare(String(y.order)));
        media.push(...m.filter((x) => x.status === "queued"), ...m.filter((x) => x.status !== "queued").slice(-15));
        if (L.can(u, b.id, "history")) {
          const r = await list(col("runs").where("businessId", "==", b.id));
          r.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt)));
          runs.push(...r.slice(0, 40));
        }
      }
      const out = { ...base, stop, businesses: businesses.map((b) => publicBiz(b, secrets[b.id])), media, runs };
      if (L.isOwner(u)) {
        out.users = (await list(col("users"))).map((x) => ({ uid: x.id, email: x.email, name: x.name, role: x.role, status: x.status,
          businessIds: x.businessIds || [], perms: x.perms || {}, instructions: x.instructions || "", createdAt: x.createdAt }));
        out.pageRequests = (await list(col("pageRequests"))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 50);
        out.audit = (await list(col("audit"))).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 60);
      } else {
        out.pageRequests = (await list(col("pageRequests").where("uid", "==", u.uid))).slice(-10);
      }
      return out;
    },

    // ------------------------------------------------------------------ owner: people
    async updateUser(ctx, b) {
      need(L.isOwner(ctx.user));
      const target = await col("users").doc(String(b.uid)).get();
      need(target.exists, "ইউজার পাওয়া যায়নি", 404);
      need(target.data().role !== "owner" || b.uid === ctx.uid, "মালিককে বদলানো যায় না");
      const patch = {};
      if (b.status) { need(["approved", "rejected", "pending", "disabled"].includes(b.status), "ভুল অবস্থা", 400); patch.status = b.status; }
      if (b.instructions !== undefined) patch.instructions = L.str(b.instructions, 4000);
      if (Array.isArray(b.businessIds)) {
        const all = new Set((await list(col("businesses"))).map((x) => x.id));
        patch.businessIds = b.businessIds.filter((x) => all.has(x));
      }
      if (b.perms && typeof b.perms === "object") {
        const perms = {};
        for (const [bid, p] of Object.entries(b.perms)) { perms[bid] = {}; for (const k of L.PERMS) perms[bid][k] = !!(p || {})[k]; }
        patch.perms = perms;
      }
      await col("users").doc(String(b.uid)).update(patch);
      await audit(ctx, "updateUser", { target: b.uid, status: patch.status || "" });
      return { ok: true };
    },

    // ------------------------------------------------------------------ owner: businesses
    async saveBusiness(ctx, b) {
      need(L.isOwner(ctx.user));
      const id = b.id ? String(b.id) : `b${Date.now().toString(36)}${rid().slice(0, 3)}`;
      const ref = col("businesses").doc(id);
      const old = (await ref.get()).data() || { createdAt: iso() };
      const data = L.cleanBusiness(b, old);
      if (data.schedule.length) data.schedule = L.cleanSchedule(data.schedule, data.kind);
      await ref.set(data);
      await audit(ctx, "saveBusiness", { businessId: id });
      return { id };
    },
    async setSecret(ctx, b) {
      need(L.isOwner(ctx.user));
      const ref = col("secrets").doc(String(b.id));
      need((await col("businesses").doc(String(b.id)).get()).exists, "ব্যবসা পাওয়া যায়নি", 404);
      const patch = {};
      if (L.str(b.fbToken, 2000)) patch.fbToken = L.encrypt(L.str(b.fbToken, 2000));
      if (L.str(b.pinterestToken, 2000)) patch.pinterestToken = L.encrypt(L.str(b.pinterestToken, 2000));
      if (b.clearPinterest) patch.pinterestToken = "";
      need(Object.keys(patch).length, "কোনো টোকেন দেওয়া হয়নি", 400);
      await ref.set({ ...((await ref.get()).data() || {}), ...patch });
      await audit(ctx, "setSecret", { businessId: b.id });
      return { ok: true };
    },
    async deleteBusiness(ctx, b) {
      need(L.isOwner(ctx.user));
      await col("businesses").doc(String(b.id)).delete();
      await col("secrets").doc(String(b.id)).delete();
      await audit(ctx, "deleteBusiness", { businessId: b.id });
      return { ok: true };
    },
    async setStop(ctx, b) {
      need(L.isOwner(ctx.user));
      await col("settings").doc("global").set({ stop: !!b.stop });
      await audit(ctx, b.stop ? "emergencyStopOn" : "emergencyStopOff");
      return { ok: true };
    },
    async resolvePageRequest(ctx, b) {
      need(L.isOwner(ctx.user));
      const ref = col("pageRequests").doc(String(b.id));
      const snap = await ref.get();
      need(snap.exists, "অনুরোধ পাওয়া যায়নি", 404);
      const r = snap.data();
      await ref.update({ status: b.approve ? "approved" : "rejected", note: L.str(b.note, 500), resolvedAt: iso() });
      if (b.approve && b.businessId) {
        const uref = col("users").doc(r.uid);
        const u = (await uref.get()).data() || {};
        const ids = [...new Set([...(u.businessIds || []), String(b.businessId)])];
        const perms = { ...(u.perms || {}) };
        perms[b.businessId] = perms[b.businessId] || { upload: true, schedule: true, postnow: false, history: true };
        await uref.update({ businessIds: ids, perms });
      }
      await audit(ctx, "resolvePageRequest", { target: r.uid, approve: !!b.approve });
      return { ok: true };
    },

    // ------------------------------------------------------------------ staff (and owner): content
    async saveSchedule(ctx, b) {
      need(L.can(ctx.user, b.businessId, "schedule"));
      const ref = col("businesses").doc(String(b.businessId));
      const biz = (await ref.get()).data();
      need(biz, "ব্যবসা পাওয়া যায়নি", 404);
      const schedule = L.cleanSchedule(b.schedule, biz.kind);
      await ref.update({ schedule });
      await audit(ctx, "saveSchedule", { businessId: b.businessId, count: schedule.length });
      return { ok: true, schedule };
    },
    async addMedia(ctx, b) {
      need(L.can(ctx.user, b.businessId, "upload"));
      const biz = (await col("businesses").doc(String(b.businessId)).get()).data();
      need(biz, "ব্যবসা পাওয়া যায়নি", 404);
      need(b.kind === "image" || b.kind === "video", "ছবি বা ভিডিও হতে হবে", 400);
      const caption = L.str(b.caption, 2000);
      if (biz.kind !== "classic") need(caption, "ক্যাপশন লিখুন (ক্যাপশন ছাড়া পোস্ট হয় না)", 400);
      const url = L.checkBlobUrl(b.url);
      const id = `m${Date.now().toString(36)}${rid()}`;
      await col("media").doc(id).set({ businessId: b.businessId, kind: b.kind, url, name: L.str(b.name, 120), caption,
        status: "queued", order: iso(), uploadedBy: ctx.user.email, error: "" });
      await audit(ctx, "addMedia", { businessId: b.businessId, name: L.str(b.name, 120) });
      return { id };
    },
    async updateMedia(ctx, b) {
      const ref = col("media").doc(String(b.id)); const m = (await ref.get()).data();
      need(m, "ফাইল পাওয়া যায়নি", 404); need(L.can(ctx.user, m.businessId, "upload"));
      need(m.status === "queued", "পোস্ট হয়ে গেছে, বদলানো যাবে না", 400);
      const caption = L.str(b.caption, 2000);
      const biz = (await col("businesses").doc(m.businessId).get()).data() || {};
      if (biz.kind !== "classic") need(caption, "ক্যাপশন খালি রাখা যাবে না", 400);
      await ref.update({ caption, error: "" });
      return { ok: true };
    },
    async deleteMedia(ctx, b) {
      const ref = col("media").doc(String(b.id)); const m = (await ref.get()).data();
      need(m, "ফাইল পাওয়া যায়নি", 404); need(L.can(ctx.user, m.businessId, "upload"));
      need(m.status === "queued", "পোস্ট হয়ে গেছে, মোছা যাবে না", 400);
      await ref.delete();
      try { await D.deleteBlob(m.url); } catch (e) { /* best effort */ }
      await audit(ctx, "deleteMedia", { businessId: m.businessId, name: m.name });
      return { ok: true };
    },
    async postNow(ctx, b) {
      need(L.can(ctx.user, b.businessId, "postnow"));
      const biz = (await col("businesses").doc(String(b.businessId)).get()).data();
      need(biz, "ব্যবসা পাওয়া যায়নি", 404);
      need(L.typesFor(biz.kind).includes(b.type), "এই ধরন চালু নেই", 400);
      const stop = ((await col("settings").doc("global").get()).data() || {}).stop;
      need(!stop, "জরুরি স্টপ চালু আছে", 400);
      const id = `now_${b.businessId}_${Date.now().toString(36)}`;
      await col("runs").doc(id).set({ businessId: b.businessId, type: b.type, status: "queued", manual: true, by: ctx.user.email, date: L.dhaka(D.now()).date, createdAt: iso() });
      await D.dispatch();
      await audit(ctx, "postNow", { businessId: b.businessId, type: b.type });
      return { id };
    },
    async requestPage(ctx, b) {
      need(ctx.user.status === "approved");
      const name = L.str(b.name, 80); need(name, "পেজের নাম লিখুন", 400);
      const id = `r${Date.now().toString(36)}${rid().slice(0, 3)}`;
      await col("pageRequests").doc(id).set({ uid: ctx.uid, email: ctx.user.email, name, note: L.str(b.note, 1000), status: "pending", at: iso() });
      return { id };
    },
  };

  /** req = { token, action, ...body }. Returns { status, body }. */
  async function handle(req) {
    try {
      if (!req || !req.token) return { status: 401, body: { error: "লগইন করা নেই" } };
      let claims;
      try { claims = await verify(req.token); } catch { return { status: 401, body: { error: "লগইনের মেয়াদ শেষ, আবার লগইন করুন" } }; }
      const user = await loadUser(claims);
      const ctx = { uid: claims.uid, user, claims };
      if (req.action === "bootstrap") return { status: 200, body: await actions.bootstrap(ctx) };
      if (user.status !== "approved") return { status: 403, body: { error: "আপনার অ্যাকাউন্ট এখনো অনুমোদিত নয়" } };
      const fn = actions[req.action];
      if (!fn) return { status: 404, body: { error: "অজানা কাজ" } };
      return { status: 200, body: await fn(ctx, req) };
    } catch (e) {
      return { status: e.status || 500, body: { error: e.status ? e.message : "সার্ভারে সমস্যা: " + e.message } };
    }
  }
  return { handle, actions, loadUser };
}

module.exports = { makeRpc };
