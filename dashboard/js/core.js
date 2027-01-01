// Core: Firebase connection, live data, small helpers used by every page.
import { firebaseConfig } from './firebase-config.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const bn = (n) => String(n).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);

export const KINDS = {
  image: { label: 'ছবি', icon: 'image' },
  video: { label: 'ভিডিও', icon: 'video' },
  card: { label: 'লেখার কার্ড', icon: 'card' },
  trend: { label: 'ট্রেন্ডিং পোস্ট', icon: 'trend' },
  ai_image: { label: 'AI ডিজাইন ছবি', icon: 'wand' },
};
// Page categories (the poster writes posts for the chosen category) — ids must match ai_content.py
export const CATEGORY_GROUPS = [["ব্লগ, লাইফস্টাইল ও মজা", [["blog", "ডেইলি ব্লগ / লাইফস্টাইল"], ["memes_fun", "মিম / হাসির পোস্ট"], ["facts", "মজার তথ্য / জানা-অজানা"], ["quiz_trivia", "কুইজ / ধাঁধা"], ["motivation", "মোটিভেশন / উক্তি"], ["quotes_love", "ভালোবাসা / সম্পর্কের উক্তি"], ["poetry", "কবিতা / শায়েরি (মৌলিক)"], ["devotional", "ভক্তি / আধ্যাত্মিক (সাধারণ)"], ["islamic", "ইসলামিক"], ["kids_stories", "শিশুদের গল্প / ছড়া"]]], ["পশুপাখি ও প্রকৃতি", [["pets_dogs", "কুকুর"], ["pets_cats", "বিড়াল"], ["pets_birds", "পাখি (পোষা/বন্য)"], ["pets_general", "পোষা প্রাণী (সব)"], ["wildlife", "বন্যপ্রাণী"], ["aquarium", "মাছ / অ্যাকুরিয়াম"], ["farm_animals", "গবাদিপশু / হাঁস-মুরগি"], ["nature", "প্রকৃতি"], ["gardening", "বাগান / গাছ"], ["agriculture", "কৃষি"]]], ["মুভি, গান ও খেলা", [["movies", "মুভি রিভিউ / আলোচনা"], ["series", "ওয়েব সিরিজ / ড্রামা"], ["anime_cartoon", "অ্যানিমে / কার্টুন"], ["music", "গান / মিউজিক"], ["gaming", "গেমিং"], ["cricket", "ক্রিকেট"], ["football", "ফুটবল"], ["sports", "খেলাধুলা (সাধারণ)"], ["gym_yoga", "জিম / যোগব্যায়াম"]]], ["খাবার", [["organic_food", "অর্গানিক ফুড"], ["recipes", "রান্না / রেসিপি"], ["restaurant", "রেস্টুরেন্ট / ক্যাফে"], ["street_food", "স্ট্রিট ফুড"], ["bakery_cake", "কেক / বেকারি"], ["tea_coffee", "চা / কফি"]]], ["ফ্যাশন, সৌন্দর্য ও পণ্য", [["cosmetics", "মেয়েদের কসমেটিক্স"], ["salon_hair", "সেলুন / হেয়ার কেয়ার"], ["women_fashion", "মেয়েদের ফ্যাশন"], ["men_fashion", "ছেলেদের ফ্যাশন"], ["shoes", "জুতা / ফুটওয়্যার"], ["jewelry", "গহনা / জুয়েলারি"], ["bags_watch", "ব্যাগ / ঘড়ি / অ্যাক্সেসরিজ"], ["baby_products", "বেবি প্রোডাক্ট / মা ও শিশু"], ["furniture", "ফার্নিচার"], ["electronics", "ইলেকট্রনিক্স / মোবাইল"], ["mehendi_bridal", "মেহেদি / বিয়ে / ইভেন্ট"]]], ["টেক, ব্যবসা ও শিক্ষা", [["tech", "টেক / গ্যাজেট"], ["apps_tips", "মোবাইল অ্যাপ / টিপস"], ["business", "বিজনেস / মার্কেটিং"], ["online_income", "ফ্রিল্যান্সিং / অনলাইন কাজ"], ["finance_tips", "সঞ্চয় / ব্যক্তিগত অর্থ টিপস"], ["jobs", "চাকরি / ক্যারিয়ার টিপস"], ["education", "শিক্ষা / ক্যারিয়ার"], ["language_learning", "ভাষা শেখা (ইংরেজি ইত্যাদি)"], ["books", "বই / সাহিত্য"], ["science", "বিজ্ঞান"], ["history", "ইতিহাস"]]], ["ভ্রমণ, ঘর ও অন্যান্য", [["travel", "ভ্রমণ"], ["travel_country", "দেশ ও সংস্কৃতি পরিচিতি"], ["photography", "ফটোগ্রাফি"], ["art_craft", "আর্ট / DIY / ক্রাফট"], ["home", "হোম ডেকোর / ঘর"], ["real_estate", "রিয়েল এস্টেট / প্লট-ফ্ল্যাট"], ["cars_bikes", "গাড়ি / বাইক"], ["health", "স্বাস্থ্য ও ফিটনেস"], ["kids", "শিশু / প্যারেন্টিং"], ["entertainment", "মজা / বিনোদন"]]], ["অন্য", [["other", "অন্য (নিজে লিখব)"]]]];
export const CATEGORIES = CATEGORY_GROUPS.flatMap((g) => g[1]);
// Post languages. cardOk = a text-on-picture card can be drawn in it (others get an AI picture without text)
export const LANGUAGES = [["bn", "বাংলা", true], ["en", "English (ইংরেজি)", true], ["hi", "हिन्दी (হিন্দি)", false], ["ur", "اردو (উর্দু)", false], ["ar", "العربية (আরবি)", false], ["es", "Español (স্প্যানিশ)", true], ["fr", "Français (ফরাসি)", true], ["pt", "Português (পর্তুগিজ)", true], ["id", "Indonesia (ইন্দোনেশিয়ান)", true], ["ms", "Melayu (মালয়)", true], ["tr", "Türkçe (তুর্কি)", true], ["de", "Deutsch (জার্মান)", true], ["ta", "தமிழ் (তামিল)", false], ["ne", "नेपाली (নেপালি)", false], ["it", "Italiano (ইতালিয়ান)", true], ["nl", "Nederlands (ডাচ)", true], ["pl", "Polski (পোলিশ)", true], ["vi", "Tiếng Việt (ভিয়েতনামি)", true], ["fil", "Filipino (ফিলিপিনো)", true], ["sw", "Kiswahili (সোয়াহিলি)", true], ["ru", "Русский (রুশ)", false], ["fa", "فارسی (ফার্সি)", false], ["th", "ไทย (থাই)", false], ["ja", "日本語 (জাপানি)", false], ["ko", "한국어 (কোরিয়ান)", false], ["zh", "中文 (চীনা)", false], ["te", "తెలుగు (তেলুগু)", false], ["mr", "मराठी (মারাঠি)", false], ["pa", "ਪੰਜਾਬੀ (পাঞ্জাবি)", false], ["si", "සිංහල (সিংহলি)", false], ["my", "မြန်မာ (বার্মিজ)", false]];
export const catLabel = (id) => (CATEGORIES.find((c) => c[0] === id) || [0, ''])[1];
export const langLabel = (id) => (LANGUAGES.find((l) => l[0] === id) || [0, id || 'English (ইংরেজি)'])[1];
export const DAYS = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহ', 'শুক্র', 'শনি'];
export const TIMEZONES = [['Asia/Dhaka', 'বাংলাদেশ (Asia/Dhaka)'], ['Asia/Kolkata', 'ভারত (Asia/Kolkata)'], ['Asia/Dubai', 'দুবাই'], ['Asia/Riyadh', 'সৌদি আরব'], ['Asia/Kuala_Lumpur', 'মালয়েশিয়া'], ['Europe/London', 'লন্ডন'], ['America/New_York', 'নিউ ইয়র্ক']];

// ---- live data -------------------------------------------------------------------------
export const S = { user: null, accounts: {}, settings: {}, states: {}, logs: [], loaded: {}, error: null };
let changeHandler = () => {};
export const onData = (fn) => { changeHandler = fn; };
let unsubs = [];
export let auth = null;
export let db = null;

export function configMissing() {
  return !firebaseConfig.apiKey || firebaseConfig.apiKey.startsWith('PUT_') || String(firebaseConfig.projectId).startsWith('PUT_');
}

export function initFirebase() {
  if (!window.firebase) throw new Error('Firebase লাইব্রেরি লোড হয়নি। ইন্টারনেট সংযোগ দেখুন।');
  firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  db = firebase.firestore();
}

function listen(name, query, apply) {
  const off = query.onSnapshot(
    (snap) => { apply(snap); S.loaded[name] = true; S.error = null; changeHandler(name); },
    (err) => { S.error = { name, code: err.code, message: err.message }; changeHandler('error'); },
  );
  unsubs.push(off);
}

export function startListeners() {
  stopListeners();
  listen('accounts', db.collection('accounts'), (snap) => { S.accounts = {}; snap.forEach((d) => { S.accounts[d.id] = d.data(); }); });
  listen('settings', db.collection('settings').doc('global'), (snap) => { S.settings = snap.exists ? snap.data() : {}; });
  listen('state', db.collection('state'), (snap) => { S.states = {}; snap.forEach((d) => { S.states[d.id] = d.data(); }); });
  listen('logs', db.collection('logs').orderBy('ts', 'desc').limit(300), (snap) => {
    S.logs = []; snap.forEach((d) => { const v = d.data(); S.logs.push({ id: d.id, ...v, date: v.ts && v.ts.toDate ? v.ts.toDate() : null }); });
  });
}
export function stopListeners() { unsubs.forEach((f) => { try { f(); } catch (_) { /* ignore */ } }); unsubs = []; S.accounts = {}; S.states = {}; S.logs = []; S.settings = {}; S.loaded = {}; }

// ---- saving ----------------------------------------------------------------------------
export const saveAccount = (id, data) => db.collection('accounts').doc(id).set(data, { merge: true });
export const saveSettings = (data) => db.collection('settings').doc('global').set(data, { merge: true });
export async function removeAccount(id) {
  await db.collection('accounts').doc(id).delete();
  await db.collection('state').doc(id).delete();
  try { await db.collection('state').doc(`${id}__media`).delete(); } catch (_) { /* optional */ }
}

// ---- helpers ---------------------------------------------------------------------------
export function slugify(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
}
export function uid4() { return 's' + Date.now().toString(36).slice(-5) + Math.random().toString(36).slice(2, 5); }

export function nowIn(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, weekday: 'short' }).formatToParts(new Date());
    const g = (t) => parts.find((p) => p.type === t).value;
    const hh = g('hour') === '24' ? '00' : g('hour');
    const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday'));
    return { date: `${g('year')}-${g('month')}-${g('day')}`, time: `${hh}:${g('minute')}`, weekday: wd };
  } catch (_) {
    const d = new Date();
    return { date: d.toISOString().slice(0, 10), time: d.toTimeString().slice(0, 5), weekday: d.getDay() };
  }
}

export function ago(date) {
  if (!date) return '—';
  const s = Math.max(0, (Date.now() - date.getTime()) / 1000);
  if (s < 60) return 'এইমাত্র';
  if (s < 3600) return `${bn(Math.floor(s / 60))} মিনিট আগে`;
  if (s < 86400) return `${bn(Math.floor(s / 3600))} ঘণ্টা আগে`;
  return `${bn(Math.floor(s / 86400))} দিন আগে`;
}
export function fmtDateTime(date) {
  if (!date) return '—';
  return new Intl.DateTimeFormat('bn-BD', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}
export function fmtTime12(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || '');
  if (!m) return hhmm || '—';
  let h = +m[1];
  const label = h < 5 ? 'রাত' : h < 12 ? 'সকাল' : h < 16 ? 'দুপুর' : h < 18 ? 'বিকাল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
  h = h % 12 || 12;
  return `${label} ${bn(h)}:${bn(m[2])}`;
}

export function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = `toast ${type}`; el.textContent = msg;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), type === 'bad' ? 7000 : 3200);
}
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('কপি হয়েছে ✓', 'ok'); } catch (_) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('কপি হয়েছে ✓', 'ok'); } catch (__) { toast('কপি করা গেল না — হাতে কপি করুন', 'bad'); }
    ta.remove();
  }
}

export function openModal({ title, body, foot = '', narrow = false, onMount, onClose }) {
  closeModal();
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back" data-modal-back><div class="modal ${narrow ? 'narrow' : ''}" role="dialog" aria-modal="true">
    <div class="modal-head"><h3 class="grow">${esc(title)}</h3><button class="icon-btn" data-close aria-label="বন্ধ">${icon('x')}</button></div>
    <div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div></div>`;
  const back = $('[data-modal-back]', root);
  const close = () => { closeModal(); if (onClose) onClose(); };
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  $$('[data-close]', root).forEach((b) => b.addEventListener('click', close));
  if (onMount) onMount(root, close);
  return close;
}
export function closeModal() { $('#modalRoot').innerHTML = ''; }
export function confirmBox(message, okLabel = 'হ্যাঁ, নিশ্চিত') {
  return new Promise((resolve) => {
    openModal({
      title: 'নিশ্চিত করুন', narrow: true, body: `<p>${message}</p>`,
      foot: `<button class="btn" data-no>বাতিল</button><button class="btn danger" data-yes>${esc(okLabel)}</button>`,
      onMount: (root) => { $('[data-yes]', root).onclick = () => { closeModal(); resolve(true); }; $('[data-no]', root).onclick = () => { closeModal(); resolve(false); }; },
      onClose: () => resolve(false),
    });
  });
}

export function statusBadge(status) {
  const map = { ok: ['b-ok', 'সফল'], partial: ['b-warn', 'আংশিক'], failed: ['b-bad', 'ব্যর্থ'], skipped: ['b-mute', 'বাদ'], 'dry-run': ['b-info', 'টেস্ট'] };
  const [cls, label] = map[status] || ['b-mute', status || '—'];
  return `<span class="badge ${cls}">${label}</span>`;
}

const ICONS = {
  home: '<path d="M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10"/>', fb: '<path d="M14 8h3V4h-3a4 4 0 0 0-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8z"/>',
  ig: '<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor"/>',
  threads: '<path d="M17.5 9.5C16.8 6.5 14.7 5 12 5c-3.3 0-5.5 2.6-5.5 7s2.2 7 5.5 7c2.8 0 4.6-1.5 4.6-3.6 0-2.3-2-3.4-4.3-3.4-1.6 0-2.7.8-2.7 1.9 0 1 .9 1.7 2.1 1.7 1.8 0 2.8-1.3 2.8-3.7 0-1.2-.2-1.9-.4-2.4"/>',
  pin: '<circle cx="12" cy="12" r="9"/><path d="M10.3 20l1.6-6.4M9.5 12.5c0-2 1.4-3.5 3.2-3.5 1.7 0 2.8 1.1 2.8 2.6 0 2-1.3 3.4-2.8 3.4-.8 0-1.4-.4-1.6-1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4M16 3v4M3 10h18"/>', image: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>',
  video: '<rect x="3" y="5" width="14" height="14" rx="3"/><path d="M17 10l4-2v8l-4-2"/>', card: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M7 9h10M7 13h6"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5zM4 21V5M8 7h7"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>', play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  check: '<path d="M4 12l5 5L20 6"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>', copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  alert: '<path d="M12 3l10 18H2L12 3zM12 10v5M12 18h.01"/>', refresh: '<path d="M20 11a8 8 0 0 0-14-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4l2-2M20 20v-5h-5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>', chev: '<path d="M6 9l6 6 6-6"/>', upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>', edit: '<path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/>',
  link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1"/>', wand: '<path d="M4 20L16 8M14 4l1.5 2.5L18 8l-2.5 1.5L14 12l-1.5-2.5L10 8l2.5-1.5L14 4zM19 14l.8 1.2L21 16l-1.2.8L19 18l-.8-1.2L17 16l1.2-.8L19 14z"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z"/><path d="M9 12l2 2 4-4"/>', info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};
export function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
}

// ---- account helpers -------------------------------------------------------------------
export function slotCounts(slots) {
  const c = { image: 0, video: 0, card: 0, trend: 0, ai_image: 0, total: 0 };
  (slots || []).filter((s) => s.enabled !== false).forEach((s) => { if (c[s.kind] !== undefined) c[s.kind] += 1; c.total += 1; });
  return c;
}
export function accountIssues(a) {
  const issues = [];
  const fb = a.facebook || {}; const ig = a.instagram || {}; const th = a.threads || {}; const pi = a.pinterest || {};
  const thOk = !!(th.enabled && th.token && th.userId); const piOk = !!(pi.enabled && pi.token && pi.boardId);
  const fbOk = !!(fb.pageId && fb.token);
  if (!fbOk && !thOk && !piOk) { if (!fb.pageId) issues.push('Page ID বসানো নেই'); if (!fb.token) issues.push('Token বসানো নেই'); }
  if (pi.enabled && pi.token && !pi.boardId) issues.push('Pinterest-এ Board বাছাই করা হয়নি');
  if (!(a.slots || []).length) issues.push('কোনো পোস্টের প্ল্যান নেই');
  if (ig.enabled && !ig.userId && !fb.verifiedAt) issues.push('Instagram এখনো যাচাই হয়নি');
  const has = (p) => (a.slots || []).some((s) => (s.platforms || []).includes(p));
  if (has('instagram') && !ig.enabled) issues.push('প্ল্যানে Instagram আছে কিন্তু Instagram সংযুক্ত নয়');
  if (has('threads') && !thOk) issues.push('প্ল্যানে Threads আছে কিন্তু Threads সংযুক্ত নয়');
  if (has('pinterest') && !piOk) issues.push('প্ল্যানে Pinterest আছে কিন্তু Pinterest সংযুক্ত নয় (বা Board নেই)');
  return issues;
}
export function runnerInfo() {
  const r = S.states._runner;
  const last = r && r.lastRun ? new Date(r.lastRun) : null;
  if (!last) return { cls: 'b-mute', text: 'পোস্টার এখনো চলেনি', last: null, stale: true };
  const mins = (Date.now() - last.getTime()) / 60000;
  if (mins <= 70) return { cls: 'b-ok', text: `পোস্টার সক্রিয় · ${ago(last)}`, last, stale: false };
  const hourBD = +nowIn('Asia/Dhaka').time.slice(0, 2);
  if (hourBD >= 1 && hourBD < 7 && mins < 600) return { cls: 'b-mute', text: `রাতের বিরতি · শেষ রান ${ago(last)}`, last, stale: false };
  return { cls: 'b-warn', text: `পোস্টার শেষ চলেছে ${ago(last)}`, last, stale: true };
}
