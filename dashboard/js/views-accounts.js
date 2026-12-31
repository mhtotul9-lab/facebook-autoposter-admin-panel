// Facebook Pages + Instagram pages, and the "add / edit account" window.
import { mountList, keepVisible } from './filters.js';
import { openFbLogin } from './fb-login.js';
import { mountPicker, pathsSummary } from './cattree.js';
import { $, $$, esc, bn, S, icon, openModal, closeModal, toast, saveAccount, removeAccount, slugify, TIMEZONES, CATEGORY_GROUPS, LANGUAGES, catLabel, langLabel, slotCounts, accountIssues, confirmBox, copyText } from './core.js';

const GRAPH = 'https://graph.facebook.com/v26.0';

function graphError(err) {
  const code = err.code; const msg = err.message || '';
  if (code === 190) return 'Token ভুল, মেয়াদোত্তীর্ণ বা বাতিল হয়ে গেছে। System User থেকে নতুন Token বানিয়ে বসান।';
  if (code === 100) return 'Page ID ভুল, অথবা এই Token-এর ওই Page-এ অনুমতি নেই। (Business Settings-এ System User-কে Page-টা "Full control" দিয়ে অ্যাসাইন করেছেন তো?)';
  if (code === 10 || code === 200 || code === 283) return 'Token-এ প্রয়োজনীয় অনুমতি (permission) নেই। Token বানানোর সময় pages_manage_posts, pages_read_engagement, pages_show_list চেক করুন।';
  return `Facebook বলছে: ${msg}`;
}

export async function verifyFacebook(pageId, token) {
  const tk = encodeURIComponent(token);
  const r1 = await fetch(`${GRAPH}/${encodeURIComponent(pageId)}?fields=name,access_token&access_token=${tk}`);
  const j1 = await r1.json();
  if (j1.error) throw new Error(graphError(j1.error));
  const pageToken = j1.access_token || token;
  let ig = null;
  try {
    const r2 = await fetch(`${GRAPH}/${encodeURIComponent(pageId)}?fields=instagram_business_account{id,username,name}&access_token=${encodeURIComponent(pageToken)}`);
    const j2 = await r2.json();
    if (!j2.error && j2.instagram_business_account) ig = j2.instagram_business_account;
  } catch (_) { /* Instagram check is optional */ }
  return { pageName: j1.name, ig };
}

const initial = (a) => esc((a.name || '?').trim().charAt(0).toUpperCase());

function accountCard(id, a) {
  const fb = a.facebook || {}; const ig = a.instagram || {};
  const c = slotCounts(a.slots); const issues = accountIssues(a);
  const igOk = ig.enabled && (ig.userId || ig.username);
  const th = a.threads || {}; const pi = a.pinterest || {};
  const thOk = !!(th.enabled && th.token); const piOk = !!(pi.enabled && pi.token && pi.boardId);
  return `<article class="card acct" data-id="${esc(id)}">
    <div class="row">
      <div class="avatar">${initial(a)}</div>
      <div class="grow"><div style="font-weight:700;font-size:1.06rem">${esc(a.name || id)}</div><div class="small muted">${esc(fb.pageName || a.brandName || '')}${fb.pageId ? ` · ID ${esc(fb.pageId)}` : ''}</div></div>
      <label class="switch" title="চালু/বন্ধ"><input type="checkbox" data-action="toggle" ${a.enabled !== false ? 'checked' : ''}><i></i></label>
    </div>
    <div class="statusline">
      <span class="badge ${fb.token && fb.pageId ? (fb.verifiedAt ? 'b-ok' : 'b-info') : (thOk || piOk ? 'b-mute' : 'b-bad')}">${icon('fb', 14)} Facebook ${fb.token && fb.pageId ? (fb.verifiedAt ? 'যাচাই হয়েছে' : 'বসানো আছে') : 'সংযুক্ত নয়'}</span>
      <span class="badge ${igOk ? 'b-ok' : 'b-mute'}">${icon('ig', 14)} Instagram ${igOk ? esc(ig.username ? '@' + ig.username : 'সংযুক্ত') : 'বন্ধ'}</span>
      <span class="badge ${thOk ? 'b-ok' : 'b-mute'}">${icon('threads', 14)} Threads ${thOk ? esc(th.username ? '@' + th.username : 'সংযুক্ত') : 'বন্ধ'}</span>
      <span class="badge ${piOk ? 'b-ok' : 'b-mute'}">${icon('pin', 14)} Pinterest ${piOk ? esc(pi.username ? '@' + pi.username : 'সংযুক্ত') : (pi.enabled && pi.token ? 'Board বাছুন' : 'বন্ধ')}</span>
    </div>
    <dl class="kv">
      <dt>দিনে পোস্ট</dt><dd><b>${bn(c.total)}টা</b> <span class="muted small">(ছবি ${bn(c.image)} · ভিডিও ${bn(c.video)} · কার্ড ${bn(c.card)} · AI ছবি ${bn(c.ai_image)} · ট্রেন্ড ${bn(c.trend)})</span></dd>
      <dt>ক্যাটেগরি · ভাষা</dt><dd><b>${esc((a.categoryPaths || []).length ? pathsSummary(a.categoryPaths) : (a.category ? catLabel(a.category) : 'বাছাই হয়নি'))}</b> · ${esc(langLabel(a.language || 'bn'))}</dd>
      <dt>মিডিয়ার উৎস</dt><dd>${a.driveFolderUrl ? '<span class="badge b-ok">Google Drive</span> ' : ''}<span class="muted small">GitHub ফোল্ডার${a.driveFolderUrl ? ' (বিকল্প)' : ''}</span></dd>
      <dt>সময় অঞ্চল</dt><dd>${esc(a.timezone || 'Asia/Dhaka')}</dd>
      <dt>মিডিয়া ফোল্ডার</dt><dd class="mono">accounts/${esc(id)}/</dd>
    </dl>
    ${issues.length ? `<div class="notice warn small">${icon('alert', 18)}<div>${issues.map(esc).join(' · ')}</div></div>` : ''}
    <div class="row wrap gap-sm">
      <a class="btn primary sm" href="#/plan/${esc(id)}">${icon('calendar', 16)} প্ল্যান</a>
      <a class="btn sm" href="#/media/${esc(id)}">${icon('image', 16)} মিডিয়া</a>
      <button class="btn sm" data-action="edit">${icon('edit', 16)} সম্পাদনা</button>
      <button class="btn sm danger right" data-action="delete" aria-label="মুছুন">${icon('trash', 16)}</button>
    </div>
  </article>`;
}

function emptyState(title, text, buttonHtml) {
  return `<div class="card empty"><div class="big">${icon('fb', 30)}</div><h3>${title}</h3><p>${text}</p>${buttonHtml}</div>`;
}

function wire(view) {
  view.onclick = async (e) => {
    const btn = e.target.closest('[data-action]'); if (!btn) return;
    const card = btn.closest('[data-id]'); const id = card ? card.dataset.id : null;
    const act = btn.dataset.action;
    if (act === 'add') openAccountModal(null);
    if (act === 'fblogin') openFbLogin();
    if (act === 'edit') openAccountModal(id);
    if (act === 'edit-ig') openAccountModal(id, 3);
    if (act === 'delete') {
      const a = S.accounts[id];
      if (await confirmBox(`<b>${esc(a.name || id)}</b> মুছে ফেলবেন? এর প্ল্যান ও সেটিং চলে যাবে। (GitHub-এ থাকা ছবি/ভিডিও মুছবে না।)`, 'হ্যাঁ, মুছুন')) {
        try { await removeAccount(id); toast('মুছে ফেলা হয়েছে', 'ok'); } catch (err) { toast(err.message, 'bad'); }
      }
    }
  };
  view.onchange = async (e) => {
    const t = e.target.closest('[data-action="toggle"]'); if (!t) return;
    const id = t.closest('[data-id]').dataset.id;
    try { keepVisible('facebook', id); keepVisible('instagram', id); await saveAccount(id, { enabled: t.checked }); toast(t.checked ? 'চালু করা হয়েছে' : 'বন্ধ করা হয়েছে (এই Page-এ আর পোস্ট যাবে না)', 'ok'); } catch (err) { toast(err.message, 'bad'); t.checked = !t.checked; }
  };
}

export function renderPages(view) {
  const ids = Object.keys(S.accounts).sort();
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>Facebook Page</h2><p>যতগুলো Page চান যোগ করুন। প্রতিটির আলাদা প্ল্যান, আলাদা ছবি/ভিডিও আর আলাদা Instagram থাকবে।</p></div>
      <div class="row wrap gap-sm"><button class="btn primary" data-action="fblogin">${icon('fb', 18)} Facebook দিয়ে Page যোগ করুন</button><button class="btn" data-action="add">${icon('plus', 18)} হাতে Token দিয়ে যোগ করুন</button></div></div>
    <div id="listHost"></div>`;
  mountList(view.querySelector('#listHost'), 'facebook', (id, a) => accountCard(id, a), emptyState('এখনো কোনো Page যোগ করা হয়নি', 'প্রথম Facebook Page যোগ করুন — ধাপে ধাপে দেখিয়ে দেওয়া হবে। Token কোথায় পাবেন তা "সেটআপ গাইড"-এ আছে।', `<button class="btn primary" data-action="fblogin">${icon('fb', 18)} Facebook দিয়ে যোগ করুন</button> <button class="btn" data-action="add">${icon('plus', 18)} হাতে Token দিয়ে</button> <a class="btn" href="#/guide">সেটআপ গাইড দেখুন</a>`));
  wire(view);
}

export function renderInstagram(view) {
  const ids = Object.keys(S.accounts).sort();
  const cardFn = (id, a) => {
    const ig = a.instagram || {}; const on = ig.enabled && (ig.userId || ig.username);
    const igSlots = (a.slots || []).filter((s) => (s.platforms || []).includes('instagram') && s.enabled !== false).length;
    return `<article class="card acct" data-id="${esc(id)}">
      <div class="row"><div class="avatar" style="background:linear-gradient(135deg,#f58529,#dd2a7b,#8134af)">${initial(a)}</div>
        <div class="grow"><div style="font-weight:700">${esc(a.name || id)}</div><div class="small muted">${on ? esc(ig.username ? '@' + ig.username : 'Instagram ID ' + ig.userId) : 'এই Page-এর সাথে Instagram সংযুক্ত নয়'}</div></div>
        <span class="badge ${on ? 'b-ok' : 'b-mute'}">${on ? 'সংযুক্ত' : 'বন্ধ'}</span></div>
      <dl class="kv"><dt>Instagram-এ দিনে পোস্ট</dt><dd><b>${bn(igSlots)}টা</b></dd><dt>Facebook Page</dt><dd>${esc((a.facebook || {}).pageName || (a.facebook || {}).pageId || '—')}</dd></dl>
      <div class="row wrap gap-sm"><button class="btn primary sm" data-action="edit-ig">${icon('link', 16)} ${on ? 'সেটিং / যাচাই' : 'সংযুক্ত করুন'}</button><a class="btn sm" href="#/plan/${esc(id)}">${icon('calendar', 16)} প্ল্যান</a></div></article>`;
  };
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>Instagram</h2><p>Instagram পোস্ট Facebook Page-এর মতোই চলে। আলাদা সেটিং দরকার নেই — শুধু অ্যাকাউন্টটা Page-এর সাথে সংযুক্ত থাকতে হবে।</p></div></div>
    <div class="notice info" style="margin-bottom:18px">${icon('info', 20)}<div><b>Instagram চালানোর ৩টা শর্ত:</b><ol class="small" style="margin:6px 0 0;padding-left:1.2em">
      <li>Instagram অ্যাকাউন্ট <b>Business বা Creator</b> (Professional) হতে হবে।</li>
      <li>সেটা আপনার <b>Facebook Page-এর সাথে লিংক</b> করা থাকতে হবে।</li>
      <li>Meta System User-কে Instagram অ্যাকাউন্টটাও অ্যাসাইন করা এবং Token-এ <span class="kbd">instagram_basic</span> + <span class="kbd">instagram_content_publish</span> থাকতে হবে।</li></ol>
      <a href="#/guide" class="small">পুরো ধাপগুলো গাইডে দেখুন →</a></div></div>
    <div id="listHost"></div>`;
  mountList(view.querySelector('#listHost'), 'instagram', cardFn, emptyState('আগে একটা Facebook Page যোগ করুন', 'Instagram-এর জন্য আগে Page দরকার, কারণ Instagram Page-এর মাধ্যমেই সংযুক্ত হয়।', `<a class="btn primary" href="#/pages">${icon('plus', 18)} Page যোগ করুন</a>`));
  wire(view);
}

// ---- add / edit window ---------------------------------------------------------------------
export function openAccountModal(id, startStep = 1) {
  const isNew = !id;
  const src = isNew ? {} : S.accounts[id];
  const draft = {
    id: id || '', name: src.name || '', brandName: src.brandName || '', niche: src.niche || '', category: src.category || '', categoryPaths: Array.isArray(src.categoryPaths) ? [...src.categoryPaths] : [], country: src.country || '',
    language: (LANGUAGES.some((l) => l[0] === (src.language || 'bn')) ? (src.language || 'bn') : '_other'), languageOther: LANGUAGES.some((l) => l[0] === (src.language || 'bn')) ? '' : (src.language || ''), timezone: src.timezone || 'Asia/Dhaka',
    pageId: (src.facebook || {}).pageId || '', token: '', hadToken: !!(src.facebook || {}).token,
    pageName: (src.facebook || {}).pageName || '', verifiedAt: (src.facebook || {}).verifiedAt || null,
    igEnabled: !!(src.instagram || {}).enabled, igUserId: (src.instagram || {}).userId || '', igUsername: (src.instagram || {}).username || '',
  };
  let step = startStep;
  let verified = null; // result of the last "check connection"

  const render = (root) => {
    const body = $('.modal-body', root);
    const steps = ['পরিচয়', 'Facebook', 'Instagram'];
    const stepper = `<div class="stepper">${steps.map((_, i) => `<div class="s ${i + 1 <= step ? 'on' : ''}"></div>`).join('')}</div>
      <div class="seg" style="margin-bottom:18px">${steps.map((s, i) => `<button type="button" data-step="${i + 1}" class="${step === i + 1 ? 'on' : ''}">${bn(i + 1)}. ${s}</button>`).join('')}</div>`;
    let content = '';
    if (step === 1) {
      content = `<div class="form-grid">
        <label class="field full">Page-এর নাম (শুধু আপনার চেনার জন্য)<input type="text" data-f="name" value="${esc(draft.name)}" placeholder="যেমন: Jolrasi Main Page"></label>
        <label class="field">ব্র্যান্ড নাম <span class="hint">ছবির কার্ডে ও AI লেখায় ব্যবহার হবে</span><input type="text" data-f="brandName" value="${esc(draft.brandName)}" placeholder="যেমন: Jolrasi"></label>
        <label class="field">আইডি (ইংরেজি, ছোট হাতের) <span class="hint">ফোল্ডারের নাম হবে — পরে বদলানো যাবে না</span><input type="text" data-f="id" value="${esc(draft.id)}" ${isNew ? '' : 'disabled'} placeholder="যেমন: jolrasi"></label>
        <div class="field full"><b style="font-size:.9rem">পেজের বিষয় / ক্যাটেগরি <span class="hint" style="font-weight:400">AI শুধু এই বিষয়গুলো নিয়েই পোস্ট, ছবি ও হ্যাশট্যাগ বানাবে (৩১টা মূল ক্যাটেগরি, ভেতরে হাজার হাজার উপ-বিষয়)</span></b>${draft.category && draft.category !== 'other' && !draft.categoryPaths.length ? `<div class="small muted">আগের ক্যাটেগরি: ${esc(catLabel(draft.category))} — নতুন বিষয় বাছলে সেটাই কাজ করবে।</div>` : ''}<div id="catPick"></div></div>
        <label class="field">পোস্টের ভাষা<select data-f="language">${LANGUAGES.map(([v, l]) => `<option value="${v}" ${draft.language === v ? 'selected' : ''}>${l}</option>`).join('')}<option value="_other" ${draft.language === '_other' ? 'selected' : ''}>অন্য ভাষা (নিচে লিখুন)</option></select></label>
        <label class="field">অন্য ভাষার নাম <span class="hint">শুধু "অন্য ভাষা" বাছলে — ইংরেজিতে, যেমন Thai</span><input type="text" data-f="languageOther" value="${esc(draft.languageOther)}" placeholder="Thai"></label>
        <label class="field full">টার্গেট দেশ / এলাকা <span class="hint">কোন দেশের পাঠকদের জন্য? AI সেই দেশের সংস্কৃতি, ঋতু ও ভাষার ধাঁচে লিখবে (ঐচ্ছিক) — যেমন: Bangladesh, USA, Saudi Arabia, India (Kolkata)</span><input type="text" data-f="country" value="${esc(draft.country)}" placeholder="Bangladesh"></label>
        <label class="field full">পেজটা কী নিয়ে? <span class="hint">আরও নির্দিষ্ট করে বলুন (ঐচ্ছিক) — AI এটা দেখে আরও মানানসই লেখে। ক্যাটেগরি "অন্য" হলে এটা অবশ্যই লিখুন।</span><input type="text" data-f="niche" value="${esc(draft.niche)}" placeholder="যেমন: মেয়েদের থ্রি-পিস ও ফ্যাশন, বাংলাদেশ"></label>
        <label class="field full">সময় অঞ্চল<select data-f="timezone">${TIMEZONES.map(([v, l]) => `<option value="${v}" ${draft.timezone === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
    } else if (step === 2) {
      const manual = `<div class="form-grid">
        <label class="field full">Facebook Page ID<span class="hint">Page → About → Page transparency-এ থাকে। (গাইডের ধাপ ৪.৭ দেখুন)</span><input type="text" data-f="pageId" value="${esc(draft.pageId)}" inputmode="numeric" placeholder="যেমন: 123456789012345"></label>
        <label class="field full">Page Access Token<span class="hint">${draft.hadToken ? 'আগের Token সংরক্ষিত আছে। বদলাতে চাইলে নতুনটা এখানে বসান, না চাইলে খালি রাখুন।' : 'Meta Business Settings থেকে বানানো "Never expire" Token (গাইডের ধাপ ৪.৫)।'}</span>
          <div class="input-row"><input type="password" data-f="token" value="${esc(draft.token)}" autocomplete="off" placeholder="${draft.hadToken ? '••••••••• (সংরক্ষিত)' : 'EAAG…'}"><button type="button" class="icon-btn" data-toggle-token aria-label="দেখুন">${icon('eye', 18)}</button></div></label></div>
        <div class="row gap-sm" style="margin-top:14px"><button type="button" class="btn" data-verify>${icon('shield', 18)} সংযোগ যাচাই করুন</button><span class="small muted">Page ও Token ঠিক আছে কিনা Facebook-কে জিজ্ঞেস করে দেখবে (কিছু পোস্ট হবে না)।</span></div>
        <div class="verify" id="verifyOut">${verifyHtml()}</div>`;
      const connected = draft.hadToken && draft.pageId;
      content = connected
        ? `<div class="notice ok">${icon('check', 20)}<div><b>Facebook Page সংযুক্ত আছে ✓</b><br>Page: <b>${esc(draft.pageName || draft.name)}</b> · ID ${esc(draft.pageId)}<br><span class="small muted">Token সংরক্ষিত আছে — এখানে কিছু দেওয়ার দরকার নেই। Token বদলাতে/নবায়ন করতে Facebook Page পেজে "Facebook দিয়ে Page যোগ করুন" চেপে আবার লগইন করুন।</span></div></div>
          <details style="margin-top:14px"><summary class="small muted" style="cursor:pointer">উন্নত: হাতে Page ID / Token বদলাতে চাইলে</summary><div style="margin-top:12px">${manual}</div></details>`
        : manual;
    } else {
      content = `<div class="row" style="margin-bottom:14px"><label class="switch"><input type="checkbox" data-f="igEnabled" ${draft.igEnabled ? 'checked' : ''}><i></i></label><div><b>এই Page-এর সাথে Instagram-এও পোস্ট করব</b><div class="small muted">Instagram অ্যাকাউন্ট Facebook Page-এর সাথে লিংক করা থাকতে হবে।</div></div></div>
        <div id="igFields" class="${draft.igEnabled ? '' : 'hidden'}"><div class="form-grid">
          <label class="field">Instagram ইউজারনেম <span class="hint">যাচাই করলে নিজে থেকে বসে যাবে</span><input type="text" data-f="igUsername" value="${esc(draft.igUsername)}" placeholder="@yourpage"></label>
          <label class="field">Instagram Business ID <span class="hint">ফাঁকা রাখলে পোস্টের সময় নিজে খুঁজে নেবে</span><input type="text" data-f="igUserId" value="${esc(draft.igUserId)}" inputmode="numeric"></label></div>
          <div class="row gap-sm" style="margin-top:14px"><button type="button" class="btn" data-verify>${icon('shield', 18)} Instagram খুঁজুন ও যাচাই করুন</button></div>
          <div class="verify" id="verifyOut">${verifyHtml()}</div></div>`;
    }
    body.innerHTML = stepper + content;
    bind(root);
    const foot = $('.modal-foot', root);
    foot.innerHTML = `${step > 1 ? '<button class="btn" data-back>← আগের ধাপ</button>' : ''}<span class="grow"></span>${step < 3 ? '<button class="btn" data-next>পরের ধাপ →</button>' : ''}<button class="btn primary" data-save>${icon('check', 18)} ${isNew ? 'Page যোগ করুন' : 'সংরক্ষণ করুন'}</button>`;
    bindFoot(root);
  };

  function verifyHtml() {
    if (!verified) return '';
    if (verified.error) return `<div class="notice bad">${icon('alert', 20)}<div>${esc(verified.error)}</div></div>`;
    const ig = verified.ig;
    return `<div class="notice ok">${icon('check', 20)}<div><b>সংযোগ ঠিক আছে ✓</b><br>Page: <b>${esc(verified.pageName)}</b><br>${ig ? `Instagram পাওয়া গেছে: <b>@${esc(ig.username || ig.name || ig.id)}</b> (ID ${esc(ig.id)})` : 'এই Page-এর সাথে কোনো Instagram Business অ্যাকাউন্ট লিংক পাওয়া যায়নি।'}</div></div>`;
  }

  function collect(root) {
    $$('[data-f]', root).forEach((el) => {
      const k = el.dataset.f; draft[k] = el.type === 'checkbox' ? el.checked : el.value.trim();
    });
  }
  function bind(root) {
    $$('[data-step]', root).forEach((b) => { b.onclick = () => { collect(root); step = +b.dataset.step; render(root); }; });
    const tgl = $('[data-toggle-token]', root); if (tgl) tgl.onclick = () => { const i = $('[data-f="token"]', root); i.type = i.type === 'password' ? 'text' : 'password'; };
    const ig = $('[data-f="igEnabled"]', root); if (ig) ig.onchange = () => { $('#igFields', root).classList.toggle('hidden', !ig.checked); };
    const cp = $('#catPick', root); if (cp) mountPicker(cp, draft.categoryPaths, () => {});
    const nameEl = $('[data-f="name"]', root);
    if (nameEl && isNew) nameEl.oninput = () => { const idEl = $('[data-f="id"]', root); if (!idEl.dataset.touched) idEl.value = slugify(nameEl.value); };
    const idEl = $('[data-f="id"]', root); if (idEl) idEl.oninput = () => { idEl.dataset.touched = '1'; };
    $$('[data-verify]', root).forEach((vb) => {
      vb.onclick = async () => {
        collect(root);
        const token = draft.token || (S.accounts[id] || {}).facebook?.token || '';
        if (!draft.pageId || !token) { verified = { error: 'আগে Facebook ধাপে Page ID আর Token বসান।' }; $('#verifyOut', root).innerHTML = verifyHtml(); return; }
        vb.disabled = true; vb.innerHTML = 'যাচাই হচ্ছে…';
        try {
          verified = await verifyFacebook(draft.pageId, token);
          draft.pageName = verified.pageName; draft.verifiedAt = new Date().toISOString();
          if (verified.ig) { draft.igUserId = verified.ig.id; draft.igUsername = verified.ig.username || ''; if (step === 3) { draft.igEnabled = true; } }
        } catch (err) { verified = { error: err.message === 'Failed to fetch' ? 'ইন্টারনেট সংযোগ বা Facebook-এ পৌঁছানো যায়নি।' : err.message }; }
        render(root);
      };
    });
  }
  function bindFoot(root) {
    const back = $('[data-back]', root); if (back) back.onclick = () => { collect(root); step -= 1; render(root); };
    const next = $('[data-next]', root); if (next) next.onclick = () => { collect(root); step += 1; render(root); };
    $('[data-save]', root).onclick = async (e) => {
      collect(root);
      const newId = isNew ? slugify(draft.id || draft.name) : id;
      if (!draft.name) { toast('Page-এর একটা নাম দিন', 'bad'); step = 1; render(root); return; }
      if (!newId) { toast('আইডি দিন (ইংরেজি অক্ষর/সংখ্যা)', 'bad'); step = 1; render(root); return; }
      if (isNew && S.accounts[newId]) { toast('এই আইডি আগে থেকেই আছে, অন্যটা দিন', 'bad'); step = 1; render(root); return; }
      const data = {
        name: draft.name, brandName: draft.brandName || draft.name, niche: draft.niche, country: draft.country || '', category: draft.category || 'other', categoryPaths: draft.categoryPaths,
        language: draft.language === '_other' ? (draft.languageOther || 'en') : (draft.language || 'bn'), timezone: draft.timezone, enabled: isNew ? true : S.accounts[id].enabled !== false,
        facebook: { enabled: true, pageId: draft.pageId, pageName: draft.pageName || '', ...(draft.verifiedAt ? { verifiedAt: draft.verifiedAt } : {}), ...(draft.token ? { token: draft.token } : {}) },
        instagram: { enabled: !!draft.igEnabled, userId: draft.igUserId || '', username: (draft.igUsername || '').replace(/^@/, '') },
      };
      if (isNew) {
        data.slots = []; data.cardSource = 'ai'; data.hashtagMode = 'auto'; data.customCards = []; data.whenEmpty = 'card'; data.afterPublish = 'move'; data.aiCaptions = true; data.videoFormat = 'auto';
      }
      e.target.disabled = true;
      try { await saveAccount(newId, data); toast(isNew ? 'Page যোগ হয়েছে ✓ এবার পোস্টের প্ল্যান বানান' : 'সংরক্ষিত হয়েছে ✓', 'ok'); closeModal(); if (isNew) location.hash = `#/plan/${newId}`; } catch (err) { toast(err.message, 'bad'); e.target.disabled = false; }
    };
  }

  openModal({
    title: isNew ? 'নতুন Page যোগ করুন' : `সম্পাদনা: ${src.name || id}`, body: '', foot: '<span></span>',
    onMount: (root) => render(root),
  });
}
