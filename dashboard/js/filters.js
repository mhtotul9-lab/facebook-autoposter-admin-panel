// One shared filter bar for the Facebook / Instagram / Threads / Pinterest lists:
// search + status + connection + plan + today's result, with counts, so a long list stays easy to scan.
import { S, esc } from './core.js';

const PLAT = {
  facebook: (a) => !!((a.facebook || {}).pageId && (a.facebook || {}).token),
  instagram: (a) => !!((a.instagram || {}).enabled && ((a.instagram || {}).userId || (a.instagram || {}).username)),
  threads: (a) => !!((a.threads || {}).enabled && (a.threads || {}).token),
  pinterest: (a) => !!((a.pinterest || {}).enabled && (a.pinterest || {}).token && (a.pinterest || {}).boardId),
};
const NAME = { facebook: 'Facebook', instagram: 'Instagram', threads: 'Threads', pinterest: 'Pinterest' };
const EMPTY = { q: '', status: '', conn: '', plan: '', today: '' };
const st = {}; // filter values per list, kept while the admin moves around the dashboard
const stay = {}; // cards just switched on/off stay visible until the filters change (so they never "jump away")

const dayKey = (d) => (d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : '');
const cur = (kind) => (st[kind] = st[kind] || { ...EMPTY });
export const keepVisible = (kind, id) => { (stay[kind] = stay[kind] || new Set()).add(id); };

// today's successes / failures for one account on one platform
function stats(kind, id) {
  const today = dayKey(new Date()); let ok = 0; let bad = 0;
  (S.logs || []).forEach((l) => {
    if (l.accountId !== id || dayKey(l.date) !== today || l.status === 'dry-run' || l.status === 'skipped') return;
    const hasKeys = (l.results && Object.keys(l.results).length) || (l.errors && Object.keys(l.errors).length);
    if (hasKeys) { if (l.results && l.results[kind]) ok += 1; if (l.errors && l.errors[kind]) bad += 1; }
    else if (kind === 'facebook') { if (l.status === 'ok' || l.status === 'partial') ok += 1; else if (l.status === 'failed') bad += 1; }
  });
  return { ok, bad };
}

function facts(kind, id, a) {
  const slots = (a.slots || []).filter((s) => s.enabled !== false && (s.platforms || ['facebook']).includes(kind));
  const today = dayKey(new Date());
  const sx = stats(kind, id); const posted = sx.ok > 0; const failed = sx.bad > 0;
  const fb = a.facebook || {}; const ig = a.instagram || {}; const th = a.threads || {}; const pi = a.pinterest || {};
  const hay = [a.name, a.brandName, fb.pageId, fb.pageName, ig.username, th.username, pi.username, pi.boardName, ...(a.categoryPaths || []), a.category].join(' ').toLowerCase();
  return { active: (kind === 'threads' || kind === 'pinterest') ? !!((a[kind] || {}).enabled) : a.enabled !== false, conn: PLAT[kind](a), plan: slots.length, posted, failed, hay };
}

function matches(f, v) {
  if (v.q && !f.hay.includes(v.q.toLowerCase())) return false;
  if (v.status === 'on' && !f.active) return false;
  if (v.status === 'off' && f.active) return false;
  if (v.conn === 'yes' && !f.conn) return false;
  if (v.conn === 'no' && f.conn) return false;
  if (v.plan === 'has' && !f.plan) return false;
  if (v.plan === 'none' && f.plan) return false;
  if (v.today === 'ok' && !f.posted) return false;
  if (v.today === 'failed' && !f.failed) return false;
  if (v.today === 'idle' && (f.posted || f.failed || !f.plan || !f.active)) return false;
  return true;
}

function counts(kind, ids) {
  const c = { all: ids.length, on: 0, off: 0, yes: 0, no: 0, has: 0, none: 0, ok: 0, failed: 0, idle: 0 };
  ids.forEach((id) => {
    const f = facts(kind, id, S.accounts[id]);
    c[f.active ? 'on' : 'off'] += 1; c[f.conn ? 'yes' : 'no'] += 1; c[f.plan ? 'has' : 'none'] += 1;
    if (f.posted) c.ok += 1; if (f.failed) c.failed += 1; if (!f.posted && !f.failed && f.plan && f.active) c.idle += 1;
  });
  return c;
}

const opt = (val, cur2, label, n) => `<option value="${val}" ${val === cur2 ? 'selected' : ''}>${label}${n === undefined ? '' : ` (${n})`}</option>`;

function withStrip(kind, id, html) {
  const x = stats(kind, id);
  const strip = `<div class="today-strip"><span class="badge ${x.ok ? 'b-ok' : 'b-mute'}">✅ সফল ${x.ok}</span><span class="badge ${x.bad ? 'b-bad' : 'b-mute'}">❌ ব্যর্থ ${x.bad}</span><span class="small muted">আজ</span></div>`;
  const i = html.lastIndexOf('</article>');
  return i < 0 ? html + strip : html.slice(0, i) + strip + html.slice(i);
}

// Draws the bar + the cards into `host`. cardFn(id, account) returns the card html.
export function mountList(host, kind, cardFn, emptyHtml, afterDraw) {
  const ids = Object.keys(S.accounts).sort();
  const v = cur(kind); const c = counts(kind, ids); const nm = NAME[kind];
  host.innerHTML = `
    <div class="flt card card-pad">
      <input type="search" data-flt="q" value="${esc(v.q)}" placeholder="🔍 খুঁজুন — Page-এর নাম, ID বা ইউজারনেম">
      <select data-flt="status">${opt('', v.status, 'সব Page')}${opt('on', v.status, 'চালু (পোস্ট হচ্ছে)', c.on)}${opt('off', v.status, 'বন্ধ (থামানো)', c.off)}</select>
      <select data-flt="conn">${opt('', v.conn, `${nm} সংযোগ: সব`)}${opt('yes', v.conn, 'সংযুক্ত আছে', c.yes)}${opt('no', v.conn, 'সংযুক্ত নয়', c.no)}</select>
      <select data-flt="plan">${opt('', v.plan, 'প্ল্যান: সব')}${opt('has', v.plan, `${nm}-এ প্ল্যান আছে`, c.has)}${opt('none', v.plan, `${nm}-এ প্ল্যান নেই`, c.none)}</select>
      <select data-flt="today">${opt('', v.today, 'আজকের ফল: সব')}${opt('ok', v.today, 'আজ পোস্ট হয়েছে', c.ok)}${opt('failed', v.today, 'আজ ব্যর্থ', c.failed)}${opt('idle', v.today, 'আজ এখনো কিছু হয়নি', c.idle)}</select>
      <button class="btn sm" data-flt-reset type="button">সব দেখান</button>
      <div class="flt-sum" data-flt-sum></div>
      <div class="small muted flt-count" data-flt-count></div>
    </div>
    <div data-grid></div>`;
  const grid = host.querySelector('[data-grid]'); const count = host.querySelector('[data-flt-count]'); const sum = host.querySelector('[data-flt-sum]');
  const draw = () => {
    const keep = stay[kind] || new Set();
    const shown = ids.filter((id) => keep.has(id) || matches(facts(kind, id, S.accounts[id]), v));
    count.textContent = ids.length ? `মোট ${ids.length}টার মধ্যে ${shown.length}টা দেখাচ্ছে` : '';
    let tok = 0; let tbad = 0; shown.forEach((id) => { const x = stats(kind, id); tok += x.ok; tbad += x.bad; });
    sum.innerHTML = ids.length ? `<span class="badge b-ok">✅ আজ সফল: ${tok}টা</span><span class="badge ${tbad ? 'b-bad' : 'b-mute'}">❌ আজ ব্যর্থ: ${tbad}টা</span>` : '';
    grid.innerHTML = !ids.length ? emptyHtml
      : (shown.length ? `<div class="grid g-auto g-acct">${shown.map((id) => withStrip(kind, id, cardFn(id, S.accounts[id]))).join('')}</div>`
        : `<div class="card empty"><h3>এই ফিল্টারে কোনো Page নেই</h3><p>ফিল্টার বদলান বা "সব দেখান" চাপুন।</p></div>`);
    if (afterDraw) afterDraw(grid);
  };
  const changed = () => { stay[kind] = new Set(); draw(); };
  host.querySelectorAll('[data-flt]').forEach((el) => {
    el.addEventListener(el.tagName === 'INPUT' ? 'input' : 'change', () => { v[el.dataset.flt] = el.value.trim(); changed(); });
  });
  host.querySelector('[data-flt-reset]').onclick = () => { Object.assign(v, EMPTY); host.querySelectorAll('[data-flt]').forEach((el) => { el.value = ''; }); changed(); };
  draw();
}
