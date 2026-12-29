// "Facebook দিয়ে Page যোগ করুন": Facebook login popup -> pick Pages -> they are added with a never-expiring token.
import { mountPicker } from './cattree.js';
import { $, $$, esc, S, icon, openModal, closeModal, toast, saveAccount, slugify, auth, CATEGORY_GROUPS, LANGUAGES } from './core.js';

const SCOPE = 'pages_show_list,pages_manage_posts,pages_read_engagement,pages_manage_metadata,pages_manage_engagement,instagram_basic,instagram_content_publish,business_management';

function loadSdk(appId) {
  return new Promise((resolve, reject) => {
    const init = () => { window.FB.init({ appId, version: 'v21.0', cookie: false, xfbml: false }); resolve(window.FB); };
    if (window.FB) { init(); return; }
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js'; s.async = true;
    s.onload = init; s.onerror = () => reject(new Error('Facebook SDK লোড হয়নি (ইন্টারনেট বা অ্যাড-ব্লকার দেখুন)'));
    document.head.appendChild(s);
  });
}

function fbLogin(FB, configId) {
  return new Promise((resolve, reject) => {
    const cb = (r) => (r && r.authResponse && r.authResponse.accessToken ? resolve(r.authResponse.accessToken) : reject(new Error('Facebook লগইন বাতিল হয়েছে বা অনুমতি দেওয়া হয়নি')));
    if (configId) FB.login(cb, { config_id: configId, response_type: 'token', override_default_response_type: true });
    else FB.login(cb, { scope: SCOPE, auth_type: 'rerequest' });
  });
}

async function fetchPages(userToken) {
  const idToken = await auth.currentUser.getIdToken();
  const r = await fetch('/api/fb-pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userToken, idToken }) });
  let j = {};
  try { j = await r.json(); } catch (_) { /* html error page */ }
  if (!r.ok) throw new Error(j.error || (r.status === 404 ? '/api/fb-pages পাওয়া যায়নি — api ফোল্ডারটা GitHub-এ আপলোড হয়েছে কিনা দেখুন' : `সার্ভার সমস্যা (${r.status})`));
  return j.pages || [];
}

function uniqueId(name, pageId) {
  const base = slugify(name) || `page-${String(pageId).slice(-6)}`;
  let id = base; let n = 2;
  while (S.accounts[id]) { id = `${base}-${n}`; n += 1; }
  return id;
}

export async function openFbLogin() {
  const g = S.settings || {};
  if (!g.fbAppId) { toast('আগে সেটিংসে Facebook App ID বসান (গাইডের ১০ নম্বর পর্ব)', 'bad'); location.hash = '#/settings'; return; }
  let pages;
  try {
    toast('Facebook লগইন পপআপ খুলছে…', 'ok');
    const FB = await loadSdk(g.fbAppId);
    const token = await fbLogin(FB, g.fbConfigId || '');
    toast('Page-এর তালিকা আনা হচ্ছে…', 'ok');
    pages = await fetchPages(token);
  } catch (e) { toast(e.message, 'bad'); return; }
  if (!pages.length) { toast('কোনো Page পাওয়া যায়নি। লগইনের সময় Page বাছাই করেছেন? (গাইডের সমস্যা-সমাধান দেখুন)', 'bad'); return; }
  const existing = (pid) => Object.entries(S.accounts).find(([, a]) => String((a.facebook || {}).pageId) === String(pid));
  const chosenPaths = [];
  const catOpts = CATEGORY_GROUPS.map(([gr, items]) => `<optgroup label="${gr}">${items.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</optgroup>`).join('');
  const langOpts = LANGUAGES.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  openModal({
    title: 'Facebook থেকে Page বাছাই করুন',
    body: `<div class="stack"><div class="small muted">যে Page-গুলো যোগ করতে চান টিক দিন। আগে যোগ করা Page টিক দিলে শুধু তার Token নতুন হবে।</div>
      <div class="form-grid"><div class="field full"><b style="font-size:.9rem">বিষয় / ক্যাটেগরি (নির্বাচিত সব Page-এর জন্য, পরে আলাদা বদলানো যায়)</b><div id="flCatPick"></div></div>
      <label class="field">পোস্টের ভাষা<select id="flLang">${langOpts}</select></label>
      <label class="field full">টার্গেট দেশ (ঐচ্ছিক)<input type="text" id="flCountry" placeholder="Bangladesh"></label></div>
      <div class="stack" style="gap:8px">${pages.map((p, i) => { const ex = existing(p.id); return `<label class="row" style="align-items:flex-start;gap:10px;padding:10px;border:1px solid var(--line);border-radius:10px"><input type="checkbox" data-pg="${i}" ${ex ? '' : 'checked'}><span><b>${esc(p.name)}</b> <span class="small muted">· ID ${esc(p.id)}${p.category ? ` · ${esc(p.category)}` : ''}</span><br>${ex ? '<span class="badge b-info">আগে থেকে আছে — Token নবায়ন হবে</span> ' : '<span class="badge b-ok">নতুন</span> '}${p.igId ? `<span class="badge b-ig">Instagram @${esc(p.igUsername || p.igId)}</span>` : '<span class="badge b-mute">Instagram যুক্ত নেই</span>'}</span></label>`; }).join('')}</div></div>`,
    foot: `<button class="btn" data-close>বাতিল</button><button class="btn primary" id="flSave">${icon('check', 18)} নির্বাচিতগুলো যোগ করুন</button>`,
    onMount: (root) => {
      const cpHost = $('#flCatPick', root); if (cpHost) mountPicker(cpHost, chosenPaths, () => {});
      $('#flSave', root).onclick = async (e) => {
        const picked = $$('[data-pg]', root).filter((c) => c.checked).map((c) => pages[+c.dataset.pg]);
        if (!picked.length) { toast('অন্তত একটা Page টিক দিন', 'bad'); return; }
        e.target.disabled = true;
        const lang = $('#flLang', root).value; const country = $('#flCountry', root).value.trim();
        let added = 0; let renewed = 0;
        try {
          for (const p of picked) {
            const ex = existing(p.id);
            const fb = { enabled: true, pageId: p.id, pageName: p.name, token: p.token, verifiedAt: new Date().toISOString() };
            const ig = { enabled: !!p.igId, userId: p.igId || '', username: p.igUsername || '' };
            if (ex) {
              const [eid, ea] = ex;
              await saveAccount(eid, { facebook: { ...(ea.facebook || {}), ...fb }, instagram: { ...(ea.instagram || {}), ...(p.igId ? ig : {}) } }); renewed += 1;
            } else {
              await saveAccount(uniqueId(p.name, p.id), {
                name: p.name, brandName: p.name, niche: '', country, category: 'other', categoryPaths: [...chosenPaths], language: lang, timezone: 'Asia/Dhaka', enabled: true,
                facebook: fb, instagram: ig, slots: [], cardSource: 'ai', hashtagMode: 'auto', customCards: [], whenEmpty: 'card', afterPublish: 'move', aiCaptions: true, videoFormat: 'auto',
              }); added += 1;
            }
          }
          toast(`${added}টা Page যোগ হয়েছে${renewed ? `, ${renewed}টার Token নবায়ন হয়েছে` : ''} ✓ এবার প্রতিটার প্ল্যান বানান`, 'ok');
          closeModal(); location.hash = '#/pages';
        } catch (err) { toast(err.message, 'bad'); e.target.disabled = false; }
      };
    },
  });
}
