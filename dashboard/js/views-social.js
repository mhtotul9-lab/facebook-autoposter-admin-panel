// Threads + Pinterest: "Connect" buttons (official login, no passwords stored), status, Pinterest board choice.
import { mountList, keepVisible } from './filters.js';
import { $, $$, esc, S, icon, toast, saveAccount, saveSettings, auth, confirmBox } from './core.js';
import { openAccountModal } from './views-accounts.js';

const KINDS = {
  threads: {
    title: 'Threads', iconName: 'threads', color: 'linear-gradient(135deg,#111,#444)', appIdKey: 'threadsAppId',
    authorize: (appId, redirect, state) => `https://threads.net/oauth/authorize?client_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirect)}&scope=${encodeURIComponent('threads_basic,threads_content_publish')}&response_type=code&state=${state}`,
  },
  pinterest: {
    title: 'Pinterest', iconName: 'pin', color: '#e60023', appIdKey: 'pinterestAppId',
    authorize: (appId, redirect, state) => `https://www.pinterest.com/oauth/?client_id=${encodeURIComponent(appId)}&redirect_uri=${encodeURIComponent(redirect)}&response_type=code&scope=${encodeURIComponent('boards:read,boards:write,pins:read,pins:write,user_accounts:read')}&state=${state}`,
  },
};
export const redirectUri = () => `${location.origin}/oauth-callback`;

async function api(action, payload) {
  const idToken = await auth.currentUser.getIdToken();
  const r = await fetch('/api/social-auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, idToken, ...payload }) });
  let j = {};
  try { j = await r.json(); } catch (_) { /* html error page */ }
  if (!r.ok) throw new Error(j.error || (r.status === 404 ? '/api/social-auth পাওয়া যায়নি — api ফোল্ডারটা GitHub-এ আপলোড হয়েছে কিনা দেখুন' : `সার্ভার সমস্যা (${r.status})`));
  return j;
}

// Opens the official login window and waits for the "code" that comes back to /oauth-callback.
function login(kind) {
  const k = KINDS[kind]; const appId = ((S.settings || {})[k.appIdKey] || '').trim();
  return new Promise((resolve, reject) => {
    if (!appId) { reject(new Error(`আগে সেটিংসে ${k.title} App ID বসান`)); return; }
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { localStorage.removeItem('oauthResult'); } catch (_) { /* ignore */ }
    const popup = window.open(k.authorize(appId, redirectUri(), state), 'oauthwin', 'width=620,height=780');
    if (!popup) { reject(new Error('পপআপ ব্লক হয়েছে — ব্রাউজারে এই সাইটের পপআপ অনুমতি দিন')); return; }
    const t0 = Date.now(); let seenClosed = 0;
    const timer = setInterval(() => {
      let res = null;
      try { res = JSON.parse(localStorage.getItem('oauthResult') || 'null'); } catch (_) { /* ignore */ }
      if (res && res.at > t0 - 1000) {
        clearInterval(timer);
        if (res.error || !res.code) reject(new Error(res.error || 'অনুমতি দেওয়া হয়নি'));
        else if (res.state !== state) reject(new Error('নিরাপত্তা মিলেনি (state) — আবার চেষ্টা করুন'));
        else resolve(res.code);
        return;
      }
      if (popup.closed) { seenClosed += 1; if (seenClosed > 3) { clearInterval(timer); reject(new Error('লগইন বাতিল হয়েছে')); } }
      if (Date.now() - t0 > 5 * 60 * 1000) { clearInterval(timer); reject(new Error('সময় শেষ — আবার চেষ্টা করুন')); }
    }, 500);
  });
}

const inSeconds = (s) => new Date(Date.now() + s * 1000).toISOString();

export async function connectThreads(id) {
  toast('Threads লগইন উইন্ডো খুলছে…', 'ok');
  const code = await login('threads');
  toast('সংযোগ সম্পূর্ণ হচ্ছে…', 'ok');
  const r = await api('threads-exchange', { code, redirectUri: redirectUri() });
  await saveAccount(id, { threads: { enabled: true, token: r.token, userId: r.userId, username: r.username || '', expiresAt: inSeconds(r.expiresIn), connectedAt: new Date().toISOString() } });
  toast(`Threads সংযুক্ত ✓ @${r.username || r.userId}`, 'ok');
}

export async function connectPinterest(id) {
  toast('Pinterest লগইন উইন্ডো খুলছে…', 'ok');
  const code = await login('pinterest');
  toast('সংযোগ সম্পূর্ণ হচ্ছে…', 'ok');
  const r = await api('pinterest-exchange', { code, redirectUri: redirectUri() });
  const old = (S.accounts[id] || {}).pinterest || {};
  const keep = r.boards.find((b) => b.id === old.boardId);
  const board = keep || (r.boards.length === 1 ? r.boards[0] : null);
  await saveAccount(id, { pinterest: { enabled: true, token: r.token, refreshToken: r.refreshToken, username: r.username || '', expiresAt: inSeconds(r.expiresIn), connectedAt: new Date().toISOString(), boards: r.boards, ...(board ? { boardId: board.id, boardName: board.name } : {}) } });
  toast(`Pinterest সংযুক্ত ✓ ${r.username ? '@' + r.username : ''} ${board ? '' : '— এবার একটা Board বাছুন'}`, 'ok');
}

// Pinterest tokens last 30 days: renew them in the background whenever the admin opens the dashboard.
let renewed = false;
export async function autoRenewTokens() {
  if (renewed || !auth.currentUser || !Object.keys(S.accounts || {}).length) return; renewed = true;
  for (const [id, a] of Object.entries(S.accounts || {})) {
    const p = a.pinterest || {};
    if (!(p.enabled && p.refreshToken && p.expiresAt)) continue;
    if ((new Date(p.expiresAt) - Date.now()) / 86400000 > 12) continue;
    try {
      const r = await api('pinterest-refresh', { refreshToken: p.refreshToken });
      await saveAccount(id, { pinterest: { token: r.token, refreshToken: r.refreshToken, expiresAt: inSeconds(r.expiresIn) } });
    } catch (_) { /* the status page shows the expiry; user can reconnect */ }
  }
}

const daysLeft = (iso) => (iso ? Math.floor((new Date(iso) - Date.now()) / 86400000) : null);

function expiryBadge(iso) {
  const d = daysLeft(iso); if (d === null) return '';
  if (d < 0) return '<span class="badge b-bad">Token-এর মেয়াদ শেষ — আবার Connect করুন</span>';
  if (d < 7) return `<span class="badge b-warn">Token আর ${d} দিন চলবে (পোস্টার নিজে নবায়ন করবে)</span>`;
  return `<span class="badge b-mute">Token ঠিক আছে · ${d} দিন বাকি</span>`;
}

function card(kind, id, a) {
  const k = KINDS[kind]; const x = a[kind] || {};
  const on = !!(x.enabled && x.token && (kind === 'threads' ? x.userId : true));
  const init = esc((a.name || '?').trim().charAt(0).toUpperCase());
  let body = '';
  if (kind === 'pinterest' && on) {
    const boards = Array.isArray(x.boards) ? x.boards : [];
    body = `<div class="form-grid" style="margin-top:12px">
      <label class="field">Board (পিন কোথায় যাবে) ${x.boardId ? '' : '<span class="hint" style="color:var(--bad)">একটা বাছুন — নইলে পোস্ট হবে না</span>'}
        <select data-board><option value="">— বাছুন —</option>${boards.map((b) => `<option value="${esc(b.id)}" ${b.id === x.boardId ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></label>
      <label class="field">পিনের লিংক (ঐচ্ছিক) <span class="hint">পিনে ক্লিক করলে এই লিংকে যাবে — যেমন আপনার ওয়েবসাইট</span><input type="text" data-link value="${esc(x.link || '')}" placeholder="https://example.com"></label></div>
      <div class="row wrap gap-sm" style="margin-top:10px"><button class="btn sm" data-act="save-pin">${icon('check', 16)} Board/লিংক সংরক্ষণ</button><button class="btn sm" data-act="reload-boards">Board তালিকা নতুন করুন</button><button class="btn sm" data-act="new-board">${icon('plus', 16)} নতুন Board বানান</button></div>`;
  }
  return `<article class="card acct" data-id="${esc(id)}">
    <div class="row"><div class="avatar" style="background:${k.color}">${init}</div>
      <div class="grow"><div style="font-weight:700">${esc(a.name || id)}</div><div class="small muted">${on ? esc(x.username ? '@' + x.username : k.title + ' সংযুক্ত') : `${k.title} সংযুক্ত নয়`}</div></div>
      <span class="badge ${on ? 'b-ok' : 'b-mute'}">${on ? 'সংযুক্ত' : 'বন্ধ'}</span></div>
    ${on ? `<div class="statusline" style="margin-top:10px">${expiryBadge(x.expiresAt)}${kind === 'pinterest' && x.boardId ? `<span class="badge b-info">Board: ${esc(x.boardName || x.boardId)}</span>` : ''}</div>` : ''}
    ${body}
    <div class="row wrap gap-sm" style="margin-top:12px">
      <button class="btn primary sm" data-act="connect">${icon('link', 16)} ${on ? 'আবার Connect (নবায়ন)' : `${k.title} Connect করুন`}</button>
      ${on ? `<label class="switch" title="এই অ্যাকাউন্টে ${k.title}-এ পোস্ট চালু/বন্ধ"><input type="checkbox" data-act="toggle" ${x.enabled ? 'checked' : ''}><i></i></label><button class="btn sm danger" data-act="disconnect">বিচ্ছিন্ন করুন</button>` : ''}
      <a class="btn sm" href="#/plan/${esc(id)}">${icon('calendar', 16)} প্ল্যান</a></div></article>`;
}

function renderSocial(view, kind) {
  const k = KINDS[kind]; const ids = Object.keys(S.accounts).sort();
  const hasId = !!((S.settings || {})[k.appIdKey] || '').trim();
  const pinNote = kind === 'pinterest' ? `<div class="notice warn" style="margin-bottom:14px">${icon('alert', 20)}<div class="small"><b>মনে রাখুন:</b> Pinterest শুরুতে অ্যাপকে "Trial" access দেয়। Trial-এ বানানো পিন <b>শুধু আপনি দেখতে পান</b>, অন্যরা না। সবাইকে দেখাতে Pinterest-এ "Standard access"-এর জন্য আবেদন করতে হয় (গাইডে ধাপগুলো আছে)।</div></div>` : '';
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>${k.title}</h2><p>${kind === 'threads' ? 'Threads-এ ছবি, ভিডিও ও লেখা অটো পোস্ট হবে। পাসওয়ার্ড লাগে না — শুধু "Connect" চেপে অনুমতি দিন।' : 'Pinterest-এ ছবি ও ভিডিও পিন অটো পোস্ট হবে। পাসওয়ার্ড লাগে না — শুধু "Connect" চেপে অনুমতি দিন।'}</p></div>
      <div class="row wrap gap-sm"><button class="btn" data-act="new-account">${icon('plus', 18)} নতুন অ্যাকাউন্ট (শুধু ${k.title})</button></div></div>
    ${hasId ? '' : `<div class="notice bad" style="margin-bottom:14px">${icon('alert', 20)}<div class="small"><b>আগে ${k.title} App ID বসাতে হবে।</b> <a href="#/settings">সেটিংসে যান</a> — ধাপগুলো <a href="#/guide">সেটআপ গাইডে</a> আছে।<br>Redirect URI হিসেবে ${k.title}-এর অ্যাপে এটা দিতে হবে: <span class="mono">${esc(redirectUri())}</span></div></div>`}
    ${pinNote}
    <div id="listHost"></div>`;
  mountList(view.querySelector('#listHost'), kind, (id, a) => card(kind, id, a), `<div class="card empty"><div class="big">${icon(k.iconName, 30)}</div><h3>আগে একটা অ্যাকাউন্ট দরকার</h3><p>"নতুন অ্যাকাউন্ট" চেপে নাম ও বিষয় দিন, তারপর ${k.title} Connect করুন।</p></div>`);

  view.onclick = async (e) => {
    const btn = e.target.closest('[data-act]'); if (!btn || btn.tagName === 'INPUT') return;
    const act = btn.dataset.act; const cardEl = btn.closest('[data-id]'); const id = cardEl ? cardEl.dataset.id : null;
    if (act === 'new-account') { openAccountModal(null); return; }
    const acc = id ? S.accounts[id] : null;
    try {
      if (act === 'connect') { btn.disabled = true; await (kind === 'threads' ? connectThreads(id) : connectPinterest(id)); }
      if (act === 'disconnect') {
        if (await confirmBox(`<b>${esc(acc.name || id)}</b> থেকে ${k.title} বিচ্ছিন্ন করবেন? (টোকেন মুছে যাবে, পোস্ট বন্ধ হবে)`, 'হ্যাঁ, বিচ্ছিন্ন করুন')) {
          await saveAccount(id, { [kind]: { enabled: false, token: '', refreshToken: '', userId: '', username: '', expiresAt: '' } }); toast('বিচ্ছিন্ন করা হয়েছে', 'ok');
        }
      }
      if (act === 'save-pin') {
        const sel = $('[data-board]', cardEl); const boardId = sel.value; const p = acc.pinterest || {};
        const b = (p.boards || []).find((x) => x.id === boardId);
        await saveAccount(id, { pinterest: { boardId, boardName: b ? b.name : '', link: $('[data-link]', cardEl).value.trim() } }); toast('সংরক্ষিত ✓', 'ok');
      }
      if (act === 'reload-boards') { const r = await api('pinterest-boards', { token: acc.pinterest.token }); await saveAccount(id, { pinterest: { boards: r.boards } }); toast(`${r.boards.length}টা Board পাওয়া গেছে`, 'ok'); }
      if (act === 'new-board') {
        const name = window.prompt('নতুন Board-এর নাম লিখুন:'); if (!name) return;
        const r = await api('pinterest-create-board', { token: acc.pinterest.token, name });
        const boards = [...(acc.pinterest.boards || []), { id: r.board.id, name: r.board.name }];
        await saveAccount(id, { pinterest: { boards, boardId: r.board.id, boardName: r.board.name } }); toast('Board বানানো হয়েছে ✓', 'ok');
      }
    } catch (err) { toast(err.message, 'bad'); btn.disabled = false; }
  };
  view.onchange = async (e) => {
    const t = e.target.closest('[data-act="toggle"]'); if (!t) return;
    const id = t.closest('[data-id]').dataset.id;
    try { keepVisible(kind, id); await saveAccount(id, { [kind]: { enabled: t.checked } }); toast(t.checked ? 'চালু' : 'বন্ধ', 'ok'); } catch (err) { toast(err.message, 'bad'); t.checked = !t.checked; }
  };
}

export const renderThreads = (view) => renderSocial(view, 'threads');
export const renderPinterest = (view) => renderSocial(view, 'pinterest');
