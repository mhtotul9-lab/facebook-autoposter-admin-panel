// Overview + post log pages.
import { $, esc, bn, S, icon, ago, fmtDateTime, fmtTime12, nowIn, KINDS, slotCounts, statusBadge, runnerInfo, accountIssues, saveAccount, toast } from './core.js';
import { githubReady } from './github.js';

const minutesOf = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };

function pageCounts(id, a) {
  const now = nowIn(a.timezone || 'Asia/Dhaka');
  const st = S.states[id] && S.states[id].date === now.date ? S.states[id] : { done: {} };
  const c = { plan: 0, ok: 0, fail: 0, missed: 0, wait: 0, later: 0 };
  (a.slots || []).filter((s) => s.enabled !== false && (!(s.days || []).length || s.days.includes(now.weekday))).forEach((s) => {
    c.plan += 1; const r = (st.done || {})[s.id];
    if (r === 'ok' || r === 'partial' || r === 'skipped') c.ok += 1; else if (r === 'failed') c.fail += 1;
    else if (minutesOf(now.time) - minutesOf(s.time) > 180) c.missed += 1; else if (s.time <= now.time) c.wait += 1; else c.later += 1;
  });
  return c;
}

function pageStatusTable(active) {
  if (!active.length) return '';
  const rows = active.map(([id, a]) => {
    const c = pageCounts(id, a); const last = S.logs.find((l) => l.accountId === id && (l.status === 'ok' || l.status === 'partial'));
    const state = c.plan === 0 ? '<span class="badge b-mute">আজ প্ল্যান নেই</span>' : (c.fail || c.missed) ? '<span class="badge b-bad">সমস্যা আছে</span>' : c.ok === c.plan ? '<span class="badge b-ok">সব হয়েছে</span>' : c.ok ? '<span class="badge b-info">চলছে</span>' : c.wait ? '<span class="badge b-warn">অপেক্ষায়</span>' : '<span class="badge b-mute">এখনো সময় হয়নি</span>';
    return `<tr><td><b>${esc(a.name || id)}</b></td><td>${state}</td><td>${bn(c.plan)}</td><td style="color:var(--ok)"><b>${bn(c.ok)}</b></td><td>${bn(c.wait + c.later)}</td><td style="color:var(--bad)">${bn(c.missed)}</td><td style="color:var(--bad)">${bn(c.fail)}</td><td class="small muted">${last ? esc(ago(last.date)) : '—'}</td></tr>`;
  }).join('');
  return `<div class="card" style="margin-bottom:18px"><div class="card-head"><h3 class="grow">কোন Page-এ আজ কী অবস্থা</h3></div><div class="table-wrap"><table class="t"><thead><tr><th>Page</th><th>অবস্থা</th><th>পরিকল্পিত</th><th>হয়েছে</th><th>বাকি</th><th>মিস</th><th>ব্যর্থ</th><th>সর্বশেষ পোস্ট</th></tr></thead><tbody>${rows}</tbody></table></div><div class="card-pad small muted" style="border-top:1px solid var(--line)">"মিস" = সময়ের ৩ ঘণ্টা পরও পোস্ট হয়নি (সাধারণত পোস্টার সময়মতো চলেনি — গাইডের cron-job.org ধাপটা করলে এটা আর হবে না)। কারণ "পোস্ট লগ"-এ।</div></div>`;
}

function todayRows(id, a) {
  const tz = a.timezone || 'Asia/Dhaka'; const now = nowIn(tz);
  const st = S.states[id] && S.states[id].date === now.date ? S.states[id] : { done: {}, attempts: {} };
  const slots = (a.slots || []).filter((s) => s.enabled !== false && (!(s.days || []).length || s.days.includes(now.weekday))).sort((x, y) => String(x.time).localeCompare(String(y.time)));
  return slots.map((s) => {
    const res = (st.done || {})[s.id];
    let cls = ''; let label = '';
    if (res === 'ok') { cls = 'done'; label = '<span class="badge b-ok">পোস্ট হয়েছে</span>'; } else if (res === 'partial') { cls = 'part'; label = '<span class="badge b-warn">আংশিক</span>'; } else if (res === 'failed') { cls = 'fail'; label = '<span class="badge b-bad">ব্যর্থ</span>'; } else if (res === 'skipped') { cls = 'done'; label = '<span class="badge b-mute">বাদ</span>'; } else if (minutesOf(now.time) - minutesOf(s.time) > 180) { cls = 'fail'; label = '<span class="badge b-bad">মিস হয়েছে</span>'; } else if (s.time <= now.time) { cls = 'wait'; label = '<span class="badge b-info">অপেক্ষায়</span>'; } else { label = '<span class="badge b-mute">আসছে</span>'; }
    const pf = (s.platforms || ['facebook']).map((p) => (p === 'facebook' ? `<span class="badge b-fb">FB</span>` : `<span class="badge b-ig">IG</span>`)).join(' ');
    return `<div class="tl ${cls}"><span class="time">${esc(fmtTime12(s.time))}</span><span class="node"></span><span>${icon(KINDS[s.kind] ? KINDS[s.kind].icon : 'card', 15)} ${esc((KINDS[s.kind] || {}).label || s.kind)} ${pf}</span>${label}</div>`;
  }).join('');
}

function checklist() {
  const accs = Object.values(S.accounts);
  const g = S.settings || {};
  const steps = [
    ['GitHub সংযোগ (ছবি আপলোড ও "এখনই চালান"-এর জন্য)', githubReady(), '#/settings'],
    ['প্রথম Facebook Page যোগ করা', accs.length > 0, '#/pages'],
    ['Page-এর Token যাচাই করা', accs.some((a) => (a.facebook || {}).verifiedAt), '#/pages'],
    ['পোস্টের প্ল্যান বানানো', accs.some((a) => (a.slots || []).length), '#/plan'],
    ['Gemini key বসানো (ট্রেন্ডিং ও AI ক্যাপশনের জন্য — ঐচ্ছিক)', !!g.geminiKey, '#/settings'],
    ['পোস্টার অন্তত একবার চলেছে', !!(S.states._runner && S.states._runner.lastRun), '#/guide'],
  ];
  const done = steps.filter((s) => s[1]).length;
  if (done === steps.length) return '';
  return `<div class="card card-pad" style="margin-bottom:18px"><div class="row between"><div class="section-title">শুরু করার ধাপ</div><span class="badge b-info">${bn(done)}/${bn(steps.length)} সম্পন্ন</span></div>
    <div class="progress" style="margin:10px 0 12px"><i style="width:${(done / steps.length) * 100}%"></i></div>
    <div class="stack" style="gap:8px">${steps.map(([t, ok, href]) => `<a href="${href}" class="row" style="text-decoration:none;color:var(--text)"><span class="badge ${ok ? 'b-ok' : 'b-mute'}" style="width:24px;height:24px;justify-content:center;padding:0">${ok ? icon('check', 14) : ''}</span><span class="${ok ? 'muted' : ''}" style="${ok ? 'text-decoration:line-through' : 'font-weight:600'}">${esc(t)}</span></a>`).join('')}</div>
    <div class="small muted" style="margin-top:10px">প্রতিটি কাজ কীভাবে করবেন — <a href="#/guide">সেটআপ গাইডে</a> ধাপে ধাপে লেখা আছে।</div></div>`;
}

function logRow(l) {
  return `<tr><td class="small" style="white-space:nowrap">${esc(fmtDateTime(l.date))}<div class="faint">${esc(ago(l.date))}</div></td><td><b>${esc(l.accountName || l.accountId || '—')}</b></td>
    <td class="small" style="white-space:nowrap">${esc(l.slotTime || '')} ${esc((KINDS[l.kind] || {}).label || l.kind || '')}</td><td>${statusBadge(l.status)}${l.dryRun && l.status !== 'dry-run' ? '' : ''}</td>
    <td class="small" style="min-width:260px">${l.caption ? `<div class="muted" style="margin-bottom:3px">“${esc(String(l.caption).split('\n')[0].slice(0, 90))}”</div>` : ''}${esc(l.message || '')}${l.results ? `<div class="faint">${Object.entries(l.results).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(' · ')}</div>` : ''}</td></tr>`;
}

export function renderOverview(view) {
  const accs = Object.entries(S.accounts);
  const active = accs.filter(([, a]) => a.enabled !== false);
  const igCount = accs.filter(([, a]) => (a.instagram || {}).enabled).length;
  let planned = 0; let posted = 0; let failed = 0;
  active.forEach(([id, a]) => {
    const now = nowIn(a.timezone || 'Asia/Dhaka');
    const st = S.states[id] && S.states[id].date === now.date ? S.states[id] : { done: {} };
    (a.slots || []).filter((s) => s.enabled !== false && (!(s.days || []).length || s.days.includes(now.weekday))).forEach((s) => {
      planned += 1; const r = (st.done || {})[s.id]; if (r === 'ok' || r === 'partial') posted += 1; if (r === 'failed') failed += 1;
    });
  });
  const run = runnerInfo();
  const stat = (label, num, sub, ic) => `<div class="card stat"><div class="ico">${icon(ic, 22)}</div><div class="label">${label}</div><div class="num">${bn(num)}</div><div class="sub">${sub}</div></div>`;
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>ওভারভিউ</h2><p>আপনার সব Page-এর আজকের অবস্থা এক নজরে।</p></div><a class="btn primary" href="#/pages">${icon('plus', 18)} Page যোগ করুন</a></div>
    ${checklist()}
    ${accs.length && !active.length ? `<div class="notice bad" style="margin-bottom:18px">${icon('alert', 20)}<div><b>আপনার সব Page বন্ধ (পজ) করা আছে — তাই কোনো পোস্ট হচ্ছে না।</b> <button class="btn sm primary" id="enableAll" style="margin-left:8px">সব Page চালু করুন</button></div></div>` : ''}
    ${!(S.settings && S.settings.geminiKey) ? `<div class="notice warn" style="margin-bottom:18px">${icon('alert', 20)}<div><b>Gemini key বসানো নেই।</b> তাই AI নিজে লিখতে/আঁকতে পারবে না — শুধু বিষয়ের নাম দিয়ে সাধারণ কার্ড হবে। <a href="#/settings">সেটিংসে</a> ফ্রি Gemini key বসান।</div></div>` : (S.states._runner && S.states._runner.aiError ? `<div class="notice warn" style="margin-bottom:18px">${icon('alert', 20)}<div><b>AI-এর শেষ সমস্যা:</b> ${esc(S.states._runner.aiError)} — ফ্রি কোটা শেষ হলে বা key ভুল হলে এটা আসে। <a href="#/settings">সেটিংসে "key পরীক্ষা করুন"</a> চেপে দেখুন; কোটা পরের দিন ফিরে আসে।</div></div>` : '')}
    ${run.stale && accs.length && S.states._runner ? `<div class="notice warn" style="margin-bottom:18px">${icon('alert', 20)}<div><b>পোস্টার অনেকক্ষণ চলেনি।</b> শেষ রান: ${esc(ago(run.last))}। GitHub-এর Actions ট্যাবে গিয়ে "Autoposter" workflow চালু আছে কিনা দেখুন, আর FIREBASE_SERVICE_ACCOUNT secret ঠিক আছে কিনা মিলিয়ে নিন। সবকিছু ঠিক থাকলেও GitHub-এর নিজের টাইমার প্রায়ই দেরি করে বা রান বাদ দেয় — এর স্থায়ী সমাধান: <a href="#/guide">গাইডের ৯ নম্বর পর্ব (cron-job.org)</a>।</div></div>` : ''}
    <div class="grid g-4" style="margin-bottom:18px">
      ${stat('সক্রিয় Page', active.length, `মোট ${bn(accs.length)}টা যোগ করা`, 'fb')}
      ${stat('Instagram সংযুক্ত', igCount, 'Page-এর সাথে লিংক করা', 'ig')}
      ${stat('আজকের পরিকল্পিত পোস্ট', planned, `এ পর্যন্ত হয়েছে ${bn(posted)}টা`, 'calendar')}
      ${stat('আজ ব্যর্থ', failed, failed ? 'লগে কারণ দেখুন' : 'সব ঠিক আছে', 'alert')}</div>
    ${pageStatusTable(active)}
    <div class="grid g-2" style="align-items:start">
      <div class="stack">${active.length ? active.map(([id, a]) => {
    const issues = accountIssues(a); const rows = todayRows(id, a); const c = slotCounts(a.slots);
    return `<div class="card"><div class="card-head"><div class="grow"><h3>${esc(a.name || id)}</h3><div class="small muted">আজকের সময়সূচি · দিনে ${bn(c.total)}টা</div></div><a class="btn sm" href="#/plan/${esc(id)}">প্ল্যান</a></div>
          <div class="card-pad">${issues.length ? `<div class="notice warn small" style="margin-bottom:10px">${icon('alert', 18)}<div>${issues.map(esc).join(' · ')}</div></div>` : ''}${rows ? `<div class="timeline">${rows}</div>` : '<div class="muted small">আজকের জন্য কোনো পোস্ট ঠিক করা নেই।</div>'}</div></div>`;
  }).join('') : `<div class="card empty"><div class="big">${icon('fb', 30)}</div><h3>এখনো কোনো সক্রিয় Page নেই</h3><p>উপরের "Page যোগ করুন" বোতাম চেপে শুরু করুন।</p></div>`}</div>
      <div class="card"><div class="card-head"><h3 class="grow">সাম্প্রতিক পোস্ট</h3><a class="btn sm ghost" href="#/logs">সব দেখুন →</a></div>
        ${S.logs.length ? `<div class="table-wrap"><table class="t"><tbody>${S.logs.slice(0, 7).map((l) => `<tr><td><b>${esc(l.accountName || '')}</b><div class="small faint">${esc(ago(l.date))}</div></td><td>${statusBadge(l.status)}</td><td class="small muted">${esc(String(l.message || '').slice(0, 70))}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty small">এখনো কোনো পোস্টের লগ নেই।</div>'}</div></div>`;
  const ea = $('#enableAll', view); if (ea) ea.onclick = async () => { ea.disabled = true; try { for (const [id] of accs) await saveAccount(id, { enabled: true }); toast('সব Page চালু হয়েছে ✓', 'ok'); } catch (e) { toast(e.message, 'bad'); ea.disabled = false; } };
}

let logFilter = { account: '', status: '', date: '', q: '' };
let logShown = 30;
const openLogs = new Set();

function dayKey(d) { return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : 'unknown'; }
function dayTitle(key) {
  if (key === 'unknown') return 'তারিখ অজানা';
  const today = dayKey(new Date()); const yest = dayKey(new Date(Date.now() - 86400000));
  const [y, m, d] = key.split('-').map(Number);
  const text = new Date(y, m - 1, d).toLocaleDateString('bn-BD', { day: 'numeric', month: 'long', year: 'numeric', weekday: 'long' });
  return key === today ? `আজ · ${text}` : key === yest ? `গতকাল · ${text}` : text;
}

function logItem(l) {
  const open = openLogs.has(l.id);
  const time = l.date ? l.date.toLocaleTimeString('bn-BD', { hour: 'numeric', minute: '2-digit', hour12: true }) : '';
  const first = String(l.caption || '').split('\n')[0];
  const kind = (KINDS[l.kind] || {}).label || l.kind || '';
  const summary = first ? `“${first.slice(0, 80)}”` : String(l.message || '').slice(0, 90);
  const errs = l.errors ? Object.entries(l.errors).map(([k, v]) => `<div style="color:var(--bad)"><b>${esc(k)}:</b> ${esc(v)}</div>`).join('') : '';
  return `<div class="log-item ${open ? 'open' : ''}" data-log="${esc(l.id)}" style="border-top:1px solid var(--line,rgba(127,127,127,.18));padding:10px 16px;cursor:pointer">
    <div class="row" style="gap:8px 12px;align-items:center;flex-wrap:wrap">
      <div class="small muted" style="min-width:78px">${esc(time)}</div>
      <div style="min-width:110px;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>${esc(l.accountName || l.accountId || '—')}</b></div>
      <div class="small muted" style="min-width:96px;white-space:nowrap">${esc(l.slotTime || '')} ${esc(kind)}</div>
      <div>${statusBadge(l.status)}</div>
      <div class="small muted grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:180px;flex:1 1 180px">${esc(summary)}</div>
      <div class="faint" style="font-size:.8rem">${open ? '▲' : '▼'}</div></div>
    ${open ? `<div class="small" style="margin:10px 0 2px 0;padding:10px 12px;border-radius:10px;background:rgba(127,127,127,.08);display:grid;gap:6px">
      <div class="faint">${esc(fmtDateTime(l.date))} · ${esc(ago(l.date))}</div>
      ${l.caption ? `<div style="white-space:pre-wrap">${esc(l.caption)}</div>` : ''}
      ${l.message ? `<div class="muted">${esc(l.message)}</div>` : ''}
      ${l.results ? `<div class="faint">${Object.entries(l.results).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join(' · ')}</div>` : ''}${errs}</div>` : ''}
  </div>`;
}

export function renderLogs(view) {
  const q = logFilter.q.trim().toLowerCase();
  const logs = S.logs.filter((l) => (!logFilter.account || l.accountId === logFilter.account) && (!logFilter.status || l.status === logFilter.status)
    && (!logFilter.date || dayKey(l.date) === logFilter.date)
    && (!q || `${l.accountName || ''} ${l.caption || ''} ${l.message || ''}`.toLowerCase().includes(q)));
  const todayKey = dayKey(new Date());
  const todayLogs = S.logs.filter((l) => dayKey(l.date) === todayKey);
  const cnt = (arr, st) => arr.filter((l) => l.status === st).length;
  const shown = logs.slice(0, logShown);
  const groups = [];
  shown.forEach((l) => { const k = dayKey(l.date); const g = groups[groups.length - 1]; if (g && g.key === k) g.items.push(l); else groups.push({ key: k, items: [l] }); });
  const chip = (label, n, color) => `<span class="badge" style="background:rgba(127,127,127,.12);color:${color || 'inherit'}">${label}: <b>${bn(n)}</b></span>`;
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>পোস্ট লগ</h2><p>প্রতিটি পোস্টের ফলাফল — তারিখ অনুযায়ী সাজানো। কোনো লাইনে ক্লিক করলে পুরো বিস্তারিত খুলবে।</p></div></div>
    <div class="card card-pad" style="margin-bottom:14px"><div class="row" style="gap:10px;flex-wrap:wrap;align-items:center"><b>আজ:</b>${chip('মোট', todayLogs.length)}${chip('সফল', cnt(todayLogs, 'ok'), 'var(--ok)')}${chip('আংশিক', cnt(todayLogs, 'partial'), 'var(--warn)')}${chip('ব্যর্থ', cnt(todayLogs, 'failed'), 'var(--bad)')}<span class="grow"></span><span class="small muted">মোট ${bn(S.logs.length)}টা লগ লোড আছে (সর্বশেষ ৩০০টা)</span></div></div>
    <div class="row" style="gap:10px;flex-wrap:wrap;margin-bottom:14px">
      <label class="field" style="min-width:200px;flex:1"><input type="text" id="fQ" value="${esc(logFilter.q)}" placeholder="🔍 খুঁজুন (Page, ক্যাপশন, কারণ…)"></label>
      <label class="field"><select id="fAcct"><option value="">সব Page</option>${Object.keys(S.accounts).sort().map((i) => `<option value="${esc(i)}" ${logFilter.account === i ? 'selected' : ''}>${esc(S.accounts[i].name || i)}</option>`).join('')}</select></label>
      <label class="field"><select id="fStat"><option value="">সব অবস্থা</option>${[['ok', 'সফল'], ['partial', 'আংশিক'], ['failed', 'ব্যর্থ'], ['skipped', 'বাদ'], ['dry-run', 'টেস্ট']].map(([v, l]) => `<option value="${v}" ${logFilter.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field"><input type="date" id="fDate" value="${esc(logFilter.date)}"></label>
      ${(logFilter.account || logFilter.status || logFilter.date || logFilter.q) ? '<button class="btn" id="fClear">✕ ফিল্টার মুছুন</button>' : ''}</div>
    <div class="card" style="padding:0;overflow:hidden">${groups.length ? groups.map((g) => {
    const all = logs.filter((l) => dayKey(l.date) === g.key);
    return `<div style="padding:10px 16px;background:rgba(127,127,127,.08);font-weight:700;display:flex;gap:12px;flex-wrap:wrap;align-items:center"><span>${esc(dayTitle(g.key))}</span><span class="small muted" style="font-weight:500">${bn(all.length)}টা পোস্ট · সফল ${bn(cnt(all, 'ok'))}${cnt(all, 'failed') ? ` · <span style="color:var(--bad)">ব্যর্থ ${bn(cnt(all, 'failed'))}</span>` : ''}</span></div>${g.items.map(logItem).join('')}`;
  }).join('') : `<div class="empty"><div class="big">${icon('list', 30)}</div><h3>${S.logs.length ? 'এই ফিল্টারে কিছু পাওয়া যায়নি' : 'কোনো লগ নেই'}</h3><p>${S.logs.length ? 'ফিল্টার বদলে বা মুছে দেখুন।' : 'পোস্টার চলার পর এখানে প্রতিটি পোস্টের ফলাফল আসবে।'}</p></div>`}</div>
    ${logs.length > logShown ? `<div style="text-align:center;margin:16px 0"><button class="btn" id="fMore">আরও দেখান (${bn(logs.length - logShown)}টা বাকি)</button></div>` : ''}`;
  const rerender = () => { logShown = 30; renderLogs(view); };
  $('#fAcct', view).onchange = (e) => { logFilter.account = e.target.value; rerender(); };
  $('#fStat', view).onchange = (e) => { logFilter.status = e.target.value; rerender(); };
  $('#fDate', view).onchange = (e) => { logFilter.date = e.target.value; rerender(); };
  const qEl = $('#fQ', view);
  qEl.oninput = () => { logFilter.q = qEl.value; clearTimeout(renderLogs.t); renderLogs.t = setTimeout(() => { logShown = 30; renderLogs(view); const el = $('#fQ', view); el.focus(); el.setSelectionRange(el.value.length, el.value.length); }, 350); };
  const clr = $('#fClear', view); if (clr) clr.onclick = () => { logFilter = { account: '', status: '', date: '', q: '' }; rerender(); };
  const more = $('#fMore', view); if (more) more.onclick = () => { logShown += 40; renderLogs(view); };
  view.querySelectorAll('[data-log]').forEach((el) => { el.onclick = () => { const id = el.dataset.log; if (openLogs.has(id)) openLogs.delete(id); else openLogs.add(id); renderLogs(view); }; });
}
