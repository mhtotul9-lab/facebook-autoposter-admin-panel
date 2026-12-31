// App shell: login, side menu, page routing.
import { $, $$, esc, S, icon, initFirebase, startListeners, stopListeners, onData, auth, configMissing, runnerInfo, confirmBox } from './core.js';
import { renderPages, renderInstagram } from './views-accounts.js';
import { renderPlan, planIsDirty, resetPlanContext } from './views-plan.js';
import { renderMedia } from './views-media.js';
import { renderOverview, renderLogs } from './views-overview.js';
import { renderThreads, renderPinterest, autoRenewTokens } from './views-social.js';
import { renderSettings } from './views-settings.js';
import { renderGuide } from './guide.js';

const ROUTES = {
  overview: { title: 'ওভারভিউ', icon: 'home', render: renderOverview, live: true },
  pages: { title: 'Facebook Page', icon: 'fb', render: renderPages, live: true },
  instagram: { title: 'Instagram', icon: 'ig', render: renderInstagram, live: true },
  threads: { title: 'Threads', icon: 'threads', render: renderThreads, live: true },
  pinterest: { title: 'Pinterest', icon: 'pin', render: renderPinterest, live: true },
  plan: { title: 'পোস্ট প্ল্যান', icon: 'calendar', render: renderPlan, live: false },
  media: { title: 'মিডিয়া লাইব্রেরি', icon: 'image', render: renderMedia, live: false },
  logs: { title: 'পোস্ট লগ', icon: 'list', render: renderLogs, live: true },
  guide: { title: 'সেটআপ গাইড', icon: 'book', render: renderGuide, live: false },
  settings: { title: 'সেটিংস', icon: 'gear', render: renderSettings, live: false },
};
const NAV = [['মূল', ['overview']], ['অ্যাকাউন্ট', ['pages', 'instagram', 'threads', 'pinterest']], ['কাজ', ['plan', 'media', 'logs']], ['সাহায্য ও সেটিং', ['guide', 'settings']]];

let current = { name: null, arg: null };
let lastHash = '#/overview';
let renderedWithData = false;

const loaded = () => ['accounts', 'settings', 'state', 'logs'].every((n) => S.loaded[n]);
const parse = () => { const [, name = 'overview', arg = ''] = (location.hash || '').split('/'); return { name: ROUTES[name] ? name : 'overview', arg: decodeURIComponent(arg) }; };

function buildShell() {
  $('#sidebar').innerHTML = `<div class="logo"><div class="logo-mark">${icon('bolt', 22)}</div><div><div class="logo-name">সোশ্যাল অটোপোস্টার</div><div class="logo-sub">অ্যাডমিন প্যানেল</div></div></div>
    <nav class="nav">${NAV.map(([label, keys]) => `<div class="nav-label">${label}</div>${keys.map((key) => `<a href="#/${key}" data-nav="${key}">${icon(ROUTES[key].icon, 20)}<span>${ROUTES[key].title}</span></a>`).join('')}`).join('')}</nav>
    <div class="side-foot">Facebook · Instagram · Threads · Pinterest<br>স্বয়ংক্রিয় পোস্ট · ১০০% ফ্রি স্ট্যাক</div>`;
  $('#menuBtn').innerHTML = icon('menu', 22);
  $('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
  $('#scrim').onclick = () => document.body.classList.remove('nav-open');
  $('#logoutBtn').onclick = () => auth.signOut();
}

function updateChrome() {
  $$('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === current.name));
  $('#pageTitle').textContent = ROUTES[current.name].title;
  const r = runnerInfo();
  const pill = $('#runnerPill');
  pill.className = `pill ${r.cls === 'b-ok' ? 'b-ok' : r.cls === 'b-warn' ? 'b-warn' : ''}`;
  pill.innerHTML = `<span class="dot"></span><span class="hide-sm">${esc(r.text)}</span>`;
  pill.style.cssText = r.cls === 'b-ok' ? 'background:var(--ok-soft);color:var(--ok);border-color:transparent' : r.cls === 'b-warn' ? 'background:var(--warn-soft);color:var(--warn);border-color:transparent' : '';
}

function permissionBanner() {
  const e = S.error; if (!e) return '';
  if (e.code === 'permission-denied') {
    return `<div class="notice bad" style="margin-bottom:18px">${icon('alert', 20)}<div><b>Firestore আপনাকে ডেটা পড়তে দিচ্ছে না।</b> Firestore rules-এ আপনার UID ঠিকভাবে বসানো হয়নি।<br>আপনার UID: <code>${esc(S.user ? S.user.uid : '')}</code><br><span class="small">Firebase Console → Firestore Database → Rules-এ গিয়ে <code>PUT_YOUR_ADMIN_UID_HERE</code> (বা পুরোনো UID) জায়গায় এই UID বসিয়ে Publish করুন। বিস্তারিত: <a href="#/guide">গাইড ধাপ ১.৫</a></span></div></div>`;
  }
  return `<div class="notice bad" style="margin-bottom:18px">${icon('alert', 20)}<div><b>ডেটা আনতে সমস্যা:</b> ${esc(e.message || e.code)}</div></div>`;
}

let lastRouteKey = '';
async function render() {
  const view = $('#view');
  const prevKey = lastRouteKey; const prevY = window.scrollY;
  const ae = document.activeElement; const focusKey = ae && ae.dataset && ae.dataset.flt ? ae.dataset.flt : null;
  const caret = focusKey && ae.selectionStart !== undefined ? ae.selectionStart : null;
  current = parse();
  lastRouteKey = current.name + '/' + (current.arg || '');
  updateChrome();
  const route = ROUTES[current.name];
  if (S.error && S.error.code === 'permission-denied') { view.onclick = null; view.innerHTML = permissionBanner(); return; }
  if (!loaded()) { view.onclick = null; view.innerHTML = '<div class="empty"><div class="spinner" style="margin:0 auto 12px"></div>ডেটা আনা হচ্ছে…</div>'; return; }
  autoRenewTokens();
  renderedWithData = true;
  view.onclick = null; view.onchange = null;
  try { await route.render(view, current.arg); } catch (err) { console.error(err); view.innerHTML = `<div class="notice bad">${icon('alert', 20)}<div>পেজটা দেখাতে সমস্যা হয়েছে: ${esc(err.message)}</div></div>`; }
  if (prevKey === lastRouteKey) {
    // live data refresh on the same page (e.g. after an on/off switch): stay exactly where the admin was
    window.scrollTo({ top: prevY });
    if (focusKey) { const el = view.querySelector(`[data-flt="${focusKey}"]`); if (el) { el.focus(); try { if (caret !== null) el.setSelectionRange(caret, caret); } catch (e) { /* select has no caret */ } } }
  } else window.scrollTo({ top: 0 });
}

async function onRouteChange() {
  const next = parse();
  if (planIsDirty() && !(current.name === 'plan' && next.name === 'plan' && current.arg === next.arg)) {
    if (!(await confirmBox('প্ল্যানে সংরক্ষণ না করা পরিবর্তন আছে। না সংরক্ষণ করে চলে গেলে সেগুলো হারিয়ে যাবে।', 'হ্যাঁ, চলে যাব'))) { location.hash = lastHash; return; }
    resetPlanContext();
  }
  lastHash = location.hash || '#/overview';
  document.body.classList.remove('nav-open');
  render();
}

function showLogin(message = '') {
  stopListeners();
  $('#app').classList.add('hidden'); $('#boot').classList.add('hidden');
  const el = $('#login'); el.classList.remove('hidden');
  el.innerHTML = `<form class="login-card stack" id="loginForm" autocomplete="on"><div class="logo"><div class="logo-mark">${icon('bolt', 22)}</div><div><div class="logo-name">সোশ্যাল অটোপোস্টার</div><div class="logo-sub">অ্যাডমিন লগইন</div></div></div>
    <p class="muted" style="margin:6px 0 0">আপনার Firebase-এ বানানো ইমেইল ও পাসওয়ার্ড দিয়ে ঢুকুন।</p>
    <label class="field">ইমেইল<input type="email" id="lEmail" required autocomplete="username" placeholder="you@example.com"></label>
    <label class="field">পাসওয়ার্ড<input type="password" id="lPass" required autocomplete="current-password"></label>
    <div id="lErr" class="notice bad small ${message ? '' : 'hidden'}">${icon('alert', 18)}<div>${esc(message)}</div></div>
    <button class="btn primary" id="lBtn" type="submit">লগইন</button></form>`;
  $('#loginForm').onsubmit = async (e) => {
    e.preventDefault(); const btn = $('#lBtn'); btn.disabled = true; btn.textContent = 'ঢুকছে…';
    try { await auth.signInWithEmailAndPassword($('#lEmail').value.trim(), $('#lPass').value); } catch (err) {
      const map = { 'auth/invalid-credential': 'ইমেইল বা পাসওয়ার্ড ভুল।', 'auth/wrong-password': 'পাসওয়ার্ড ভুল।', 'auth/user-not-found': 'এই ইমেইলে কোনো অ্যাকাউন্ট নেই।', 'auth/invalid-email': 'ইমেইলটা ঠিক নয়।', 'auth/too-many-requests': 'অনেকবার ভুল হয়েছে, একটু পরে আবার চেষ্টা করুন।', 'auth/network-request-failed': 'ইন্টারনেট সংযোগ নেই।', 'auth/operation-not-allowed': 'Firebase-এ Email/Password লগইন চালু করা হয়নি (গাইড ধাপ ১.৩)।' };
      $('#lErr').classList.remove('hidden'); $('#lErr').lastElementChild.textContent = map[err.code] || `লগইন হয়নি: ${err.message}`;
      btn.disabled = false; btn.textContent = 'লগইন';
    }
  };
}

function showConfigHelp() {
  $('#boot').classList.add('hidden'); const el = $('#login'); el.classList.remove('hidden');
  el.innerHTML = `<div class="login-card stack"><div class="logo"><div class="logo-mark">${icon('alert', 22)}</div><div><div class="logo-name">Firebase সেটিং বাকি</div><div class="logo-sub">একটা ফাইল ঠিক করলেই চালু</div></div></div>
    <p>ড্যাশবোর্ড চালু আছে, কিন্তু <b>dashboard/js/firebase-config.js</b> ফাইলে এখনো <code>PUT_…</code> লেখা। ওখানে আপনার Firebase Web app-এর config বসাতে হবে।</p>
    <ol class="small muted" style="margin:0;padding-left:1.2em"><li>Firebase Console → ⚙ Project settings → General → Your apps → Web (&lt;/&gt;)</li><li>দেখানো firebaseConfig কপি করুন</li><li>GitHub-এ ওই ফাইল Edit করে বসান → Commit</li><li>Vercel নিজে নতুন করে Deploy করবে, তারপর এই পেজ রিফ্রেশ করুন</li></ol></div>`;
}

function start() {
  if (configMissing()) { showConfigHelp(); return; }
  try { initFirebase(); } catch (err) { $('#boot').innerHTML = `<p style="color:var(--bad)">${esc(err.message)}</p>`; return; }
  buildShell();
  onData((kind) => {
    updateChrome();
    if (kind === 'error') { render(); return; }
    const route = ROUTES[current.name] || ROUTES.overview;
    const first = loaded() && !renderedWithData;
    if (first || (route.live && loaded())) render();
  });
  window.addEventListener('hashchange', onRouteChange);
  auth.onAuthStateChanged((user) => {
    S.user = user;
    if (!user) { showLogin(); return; }
    $('#login').classList.add('hidden'); $('#boot').classList.add('hidden'); $('#app').classList.remove('hidden');
    $('#userEmail').textContent = user.email || '';
    renderedWithData = false; startListeners(); lastHash = location.hash || '#/overview'; render();
  });
}
start();
