// Vercel serverless function (free): turns a Facebook login into a never-expiring Page token list.
// The Meta App Secret lives ONLY here (Vercel environment variable) - never in the browser or in GitHub.
// Only your own admin login may call it (checked against the Firebase ID token and ADMIN_UID).
const GRAPH = 'https://graph.facebook.com/v21.0';

async function getJson(url, options) {
  const r = await fetch(url, options);
  let j = {};
  try { j = await r.json(); } catch (_) { /* not json */ }
  return { ok: r.ok, json: j };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'শুধু POST চলে' }); return; }
  const { FB_APP_ID, FB_APP_SECRET, ADMIN_UID, FIREBASE_API_KEY } = process.env;
  const missing = ['FB_APP_ID', 'FB_APP_SECRET', 'ADMIN_UID', 'FIREBASE_API_KEY'].filter((k) => !process.env[k]);
  if (missing.length) { res.status(500).json({ error: `Vercel-এ এই Environment Variable বসানো হয়নি: ${missing.join(', ')}` }); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  const { userToken, idToken } = body || {};
  if (!userToken || !idToken) { res.status(400).json({ error: 'userToken ও idToken লাগবে' }); return; }

  try {
    // 1) only the admin may use this
    const who = await getJson(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
    });
    const uid = who.json && who.json.users && who.json.users[0] && who.json.users[0].localId;
    if (!uid || uid !== ADMIN_UID) { res.status(403).json({ error: 'শুধু অ্যাডমিন এটা চালাতে পারে (লগইন বা ADMIN_UID মেলেনি)' }); return; }

    // 2) short-lived user token -> long-lived user token (needs the App Secret)
    const ex = await getJson(`${GRAPH}/oauth/access_token?grant_type=fb_exchange_token&client_id=${encodeURIComponent(FB_APP_ID)}&client_secret=${encodeURIComponent(FB_APP_SECRET)}&fb_exchange_token=${encodeURIComponent(userToken)}`);
    if (!ex.ok || !ex.json.access_token) { res.status(400).json({ error: `Token বদলানো যায়নি: ${(ex.json.error && ex.json.error.message) || 'অজানা সমস্যা'}` }); return; }
    const longToken = ex.json.access_token;

    // 3) every Page the person manages (their Page tokens never expire when made from a long-lived user token)
    const pages = [];
    let url = `${GRAPH}/me/accounts?fields=id,name,category,access_token,instagram_business_account{id,username}&limit=100&access_token=${encodeURIComponent(longToken)}`;
    for (let i = 0; i < 10 && url; i += 1) {
      const r = await getJson(url);
      if (!r.ok) { res.status(400).json({ error: `Page তালিকা আনা যায়নি: ${(r.json.error && r.json.error.message) || 'অজানা সমস্যা'}` }); return; }
      (r.json.data || []).forEach((p) => pages.push({
        id: p.id, name: p.name, category: p.category || '', token: p.access_token,
        igId: (p.instagram_business_account || {}).id || '', igUsername: (p.instagram_business_account || {}).username || '',
      }));
      url = r.json.paging && r.json.paging.next ? r.json.paging.next : '';
    }
    res.status(200).json({ pages });
  } catch (e) {
    res.status(500).json({ error: `সার্ভার সমস্যা: ${e.message}` });
  }
};
