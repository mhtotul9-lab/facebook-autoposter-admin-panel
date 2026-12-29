// Vercel serverless function (free): connects Threads and Pinterest with the official "Connect" (OAuth) flow.
// App secrets live ONLY here (Vercel environment variables) - never in the browser or in GitHub.
// Only your own admin login may call it (checked against the Firebase ID token and ADMIN_UID).
const THREADS = 'https://graph.threads.net';
const PIN = (process.env.PINTEREST_API_BASE || 'https://api.pinterest.com/v5').replace(/\/$/, '');

async function call(url, options) {
  const r = await fetch(url, options);
  let j = {};
  try { j = await r.json(); } catch (_) { /* not json */ }
  return { ok: r.ok, status: r.status, json: j };
}
const form = (o) => new URLSearchParams(o).toString();
const errText = (j) => (j && (j.error_message || (j.error && (j.error.message || j.error)) || j.message)) || 'অজানা সমস্যা';

async function pinBoards(token) {
  const out = [];
  let bookmark = '';
  for (let i = 0; i < 10; i += 1) {
    const r = await call(`${PIN}/boards?page_size=100${bookmark ? `&bookmark=${encodeURIComponent(bookmark)}` : ''}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`Board তালিকা আনা যায়নি: ${errText(r.json)}`);
    (r.json.items || []).forEach((b) => out.push({ id: b.id, name: b.name, privacy: b.privacy || '' }));
    bookmark = r.json.bookmark || '';
    if (!bookmark) break;
  }
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ error: 'শুধু POST চলে' }); return; }
  const env = process.env;
  if (!env.ADMIN_UID || !env.FIREBASE_API_KEY) { res.status(500).json({ error: 'Vercel-এ ADMIN_UID / FIREBASE_API_KEY বসানো হয়নি' }); return; }

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  const { action, idToken } = body || {};
  if (!action || !idToken) { res.status(400).json({ error: 'action ও idToken লাগবে' }); return; }

  try {
    const who = await call(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }),
    });
    const uid = who.json && who.json.users && who.json.users[0] && who.json.users[0].localId;
    if (!uid || uid !== env.ADMIN_UID) { res.status(403).json({ error: 'শুধু অ্যাডমিন এটা চালাতে পারে (লগইন বা ADMIN_UID মেলেনি)' }); return; }

    // ---------------------------------------------------------------- Threads
    if (action === 'threads-exchange') {
      const miss = ['THREADS_APP_ID', 'THREADS_APP_SECRET'].filter((k) => !env[k]);
      if (miss.length) { res.status(500).json({ error: `Vercel-এ এই Environment Variable বসানো হয়নি: ${miss.join(', ')}` }); return; }
      const code = String(body.code || '').replace(/#_$/, '');
      if (!code || !body.redirectUri) { res.status(400).json({ error: 'code ও redirectUri লাগবে' }); return; }
      const short = await call(`${THREADS}/oauth/access_token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form({ client_id: env.THREADS_APP_ID, client_secret: env.THREADS_APP_SECRET, grant_type: 'authorization_code', redirect_uri: body.redirectUri, code }),
      });
      if (!short.ok || !short.json.access_token) { res.status(400).json({ error: `Threads লগইন সম্পূর্ণ হয়নি: ${errText(short.json)}. (Redirect URI মিলেছে কিনা দেখুন)` }); return; }
      const long = await call(`${THREADS}/access_token?grant_type=th_exchange_token&client_secret=${encodeURIComponent(env.THREADS_APP_SECRET)}&access_token=${encodeURIComponent(short.json.access_token)}`);
      if (!long.ok || !long.json.access_token) { res.status(400).json({ error: `দীর্ঘমেয়াদি Token বানানো যায়নি: ${errText(long.json)}` }); return; }
      const me = await call(`${THREADS}/v1.0/me?fields=id,username&access_token=${encodeURIComponent(long.json.access_token)}`);
      if (!me.ok) { res.status(400).json({ error: `Threads প্রোফাইল পাওয়া যায়নি: ${errText(me.json)}` }); return; }
      res.status(200).json({ token: long.json.access_token, userId: String(me.json.id || short.json.user_id), username: me.json.username || '', expiresIn: long.json.expires_in || 5184000 });
      return;
    }

    // ---------------------------------------------------------------- Pinterest
    if (action.startsWith('pinterest')) {
      const miss = ['PINTEREST_APP_ID', 'PINTEREST_APP_SECRET'].filter((k) => !env[k]);
      if (miss.length) { res.status(500).json({ error: `Vercel-এ এই Environment Variable বসানো হয়নি: ${miss.join(', ')}` }); return; }
      const basic = Buffer.from(`${env.PINTEREST_APP_ID}:${env.PINTEREST_APP_SECRET}`).toString('base64');
      const tokenCall = (params) => call(`${PIN}/oauth/token`, {
        method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' }, body: form(params),
      });

      if (action === 'pinterest-exchange') {
        if (!body.code || !body.redirectUri) { res.status(400).json({ error: 'code ও redirectUri লাগবে' }); return; }
        const t = await tokenCall({ grant_type: 'authorization_code', code: body.code, redirect_uri: body.redirectUri, continuous_refresh: 'true' });
        if (!t.ok || !t.json.access_token) { res.status(400).json({ error: `Pinterest লগইন সম্পূর্ণ হয়নি: ${errText(t.json)}. (Redirect URI মিলেছে কিনা দেখুন)` }); return; }
        const u = await call(`${PIN}/user_account`, { headers: { Authorization: `Bearer ${t.json.access_token}` } });
        const boards = await pinBoards(t.json.access_token);
        res.status(200).json({
          token: t.json.access_token, refreshToken: t.json.refresh_token || '', expiresIn: t.json.expires_in || 2592000,
          username: (u.json && u.json.username) || '', boards,
        });
        return;
      }
      if (action === 'pinterest-refresh') {
        if (!body.refreshToken) { res.status(400).json({ error: 'refreshToken লাগবে' }); return; }
        const t = await tokenCall({ grant_type: 'refresh_token', refresh_token: body.refreshToken });
        if (!t.ok || !t.json.access_token) { res.status(400).json({ error: `Pinterest Token নবায়ন হয়নি: ${errText(t.json)} — আবার Connect করুন` }); return; }
        res.status(200).json({ token: t.json.access_token, refreshToken: t.json.refresh_token || body.refreshToken, expiresIn: t.json.expires_in || 2592000 });
        return;
      }
      if (action === 'pinterest-boards') {
        if (!body.token) { res.status(400).json({ error: 'token লাগবে' }); return; }
        res.status(200).json({ boards: await pinBoards(body.token) });
        return;
      }
      if (action === 'pinterest-create-board') {
        const name = String(body.name || '').trim().slice(0, 100);
        if (!body.token || !name) { res.status(400).json({ error: 'token ও Board-এর নাম লাগবে' }); return; }
        const b = await call(`${PIN}/boards`, { method: 'POST', headers: { Authorization: `Bearer ${body.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ name, privacy: 'PUBLIC' }) });
        if (!b.ok) { res.status(400).json({ error: `Board বানানো যায়নি: ${errText(b.json)}` }); return; }
        res.status(200).json({ board: { id: b.json.id, name: b.json.name || name } });
        return;
      }
    }
    res.status(400).json({ error: `অচেনা action: ${action}` });
  } catch (e) {
    res.status(500).json({ error: `সার্ভার সমস্যা: ${e.message}` });
  }
};
