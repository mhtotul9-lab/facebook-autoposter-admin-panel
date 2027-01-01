// "Post plan" page: when to post, how many pictures / videos / cards, texts, captions and other settings per Page.
import { $, $$, esc, bn, S, icon, openModal, closeModal, toast, saveAccount, KINDS, DAYS, uid4, slotCounts, confirmBox, fmtTime12, copyText } from './core.js';
import { githubReady, dispatchRun } from './github.js';

const TEMPLATES = {
  aiTen: { label: 'AI অটো ১০টা (৪ AI ছবি · ৩ আপনার ছবি · ১ ভিডিও · ২ কার্ড)', slots: [['07:30', 'ai_image'], ['09:00', 'card'], ['10:30', 'image'], ['12:30', 'ai_image'], ['14:00', 'image'], ['16:00', 'ai_image'], ['18:00', 'image'], ['20:00', 'card'], ['21:15', 'video'], ['22:30', 'ai_image']] },
  old10: { label: 'Jolrasi-র আগের ১০টা পোস্ট (৫ ছবি · ১ ভিডিও · ২ কার্ড · ২ ট্রেন্ড)', slots: [['07:30', 'image'], ['09:00', 'card'], ['10:30', 'trend'], ['12:45', 'image'], ['14:00', 'image'], ['17:30', 'trend'], ['19:00', 'image'], ['20:00', 'card'], ['21:15', 'video'], ['22:30', 'image']] },
  start3: { label: 'শুরুর জন্য সহজ ৩টা (২ ছবি · ১ কার্ড)', slots: [['10:00', 'image'], ['15:00', 'card'], ['20:00', 'image']] },
  mid5: { label: 'দিনে ৫টা (৩ ছবি · ১ ভিডিও · ১ কার্ড)', slots: [['09:00', 'image'], ['12:30', 'card'], ['16:00', 'image'], ['19:30', 'video'], ['21:30', 'image']] },
};

let ctx = null; // { id, draft, tab, dirty }

const clone = (v) => JSON.parse(JSON.stringify(v));
function makeDraft(a) {
  return {
    slots: clone(a.slots || []), customCards: clone(a.customCards || []), cardSource: a.cardSource || 'ai', cardBadge: a.cardBadge || '', driveFolderUrl: a.driveFolderUrl || '', hashtagMode: a.hashtagMode || 'auto', captionMode: a.captionMode || 'ai', sameCaption: a.sameCaption || '', fixedLine: a.fixedLine || '', commentEnabled: !!a.commentEnabled, commentLines: a.commentLines || '',
    captionMapText: Object.entries(a.captionMap || {}).map(([k, v]) => `${k} | ${String(v).replace(/\n/g, ' ⏎ ')}`).join('\n'),
    hashtags: a.hashtags || '', defaultCaptions: (a.defaultCaptions || []).join('\n'), aiCaptions: a.aiCaptions !== false,
    whenEmpty: a.whenEmpty || 'card', afterPublish: a.afterPublish || 'move', videoFormat: a.videoFormat || 'auto',
  };
}
const igOn = (a) => !!(a.instagram || {}).enabled;
const sortSlots = (d) => d.slots.sort((x, y) => String(x.time).localeCompare(String(y.time)));

const thOn = (a) => !!((a.threads || {}).enabled && (a.threads || {}).token);
const piOn = (a) => !!((a.pinterest || {}).enabled && (a.pinterest || {}).token && (a.pinterest || {}).boardId);
const fbOn = (a) => !!((a.facebook || {}).pageId && (a.facebook || {}).token);
function platformsFor(a) {
  const out = [];
  if (fbOn(a) || (!thOn(a) && !piOn(a))) out.push('facebook');
  if (igOn(a)) out.push('instagram');
  if (thOn(a)) out.push('threads');
  if (piOn(a)) out.push('pinterest');
  return out;
}

function summaryHtml(d) {
  const c = slotCounts(d.slots);
  const chip = (k, n) => `<span class="badge b-mute">${icon(KINDS[k].icon, 14)} ${KINDS[k].label} ${bn(n)}টা</span>`;
  return `<span class="badge b-info" style="font-size:.9rem">দিনে মোট ${bn(c.total)}টা পোস্ট</span>${chip('image', c.image)}${chip('video', c.video)}${chip('card', c.card)}${chip('ai_image', c.ai_image)}${chip('trend', c.trend)}`;
}

function slotRow(s, i, a) {
  const days = Array.isArray(s.days) ? s.days : [];
  const pf = s.platforms || ['facebook'];
  const igDisabled = !igOn(a);
  return `<tr class="${s.enabled === false ? 'off' : ''}" data-i="${i}">
    <td><label class="switch"><input type="checkbox" data-k="enabled" ${s.enabled !== false ? 'checked' : ''}><i></i></label></td>
    <td><input type="time" data-k="time" value="${esc(s.time || '10:00')}" style="width:150px"><div class="small faint">${esc(fmtTime12(s.time))}</div></td>
    <td><select data-k="kind" style="min-width:150px">${Object.entries(KINDS).map(([k, v]) => `<option value="${k}" ${s.kind === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></td>
    <td><div class="row gap-sm">
      <label class="pf fb ${pf.includes('facebook') ? 'on' : ''}"><input type="checkbox" data-pf="facebook" ${pf.includes('facebook') ? 'checked' : ''}>${icon('fb', 14)} FB</label>
      <label class="pf ig ${pf.includes('instagram') && !igDisabled ? 'on' : ''} ${igDisabled ? 'off' : ''}" title="${igDisabled ? 'আগে Instagram সংযুক্ত করুন' : ''}"><input type="checkbox" data-pf="instagram" ${pf.includes('instagram') ? 'checked' : ''} ${igDisabled ? 'disabled' : ''}>${icon('ig', 14)} IG</label>
      <label class="pf th ${pf.includes('threads') && thOn(a) ? 'on' : ''} ${thOn(a) ? '' : 'off'}" title="${thOn(a) ? '' : 'আগে Threads Connect করুন'}"><input type="checkbox" data-pf="threads" ${pf.includes('threads') ? 'checked' : ''} ${thOn(a) ? '' : 'disabled'}>${icon('threads', 14)} TH</label>
      <label class="pf pin ${pf.includes('pinterest') && piOn(a) ? 'on' : ''} ${piOn(a) ? '' : 'off'}" title="${piOn(a) ? '' : 'আগে Pinterest Connect করুন ও Board বাছুন'}"><input type="checkbox" data-pf="pinterest" ${pf.includes('pinterest') ? 'checked' : ''} ${piOn(a) ? '' : 'disabled'}>${icon('pin', 14)} PIN</label></div></td>
    <td><div class="daychips" title="কোনোটা বাছাই না করলে প্রতিদিন">${DAYS.map((n, d) => `<button type="button" data-day="${d}" class="${days.includes(d) ? 'on' : ''}" title="${n}বার">${n.slice(0, 2)}</button>`).join('')}</div></td>
    <td><div class="row gap-sm"><button class="btn sm" data-run title="এখনই চালান">${icon('play', 14)}</button><button class="btn sm danger" data-del aria-label="মুছুন">${icon('trash', 14)}</button></div></td></tr>`;
}

function scheduleTab(a, d) {
  return `<div class="card">
    <div class="card-head"><div class="grow"><h3>দৈনিক সময়সূচি</h3><div class="small muted">প্রতিটি সারি = দিনে একটা পোস্ট। সময় ${esc(a.timezone || 'Asia/Dhaka')} অনুযায়ী।</div></div>
      <button class="btn sm" data-gen>${icon('wand', 16)} অটো প্ল্যান জেনারেটর</button><button class="btn sm" data-tpl>টেমপ্লেট</button><button class="btn primary sm" data-add>${icon('plus', 16)} পোস্ট যোগ</button></div>
    ${d.slots.length ? `<div class="table-wrap"><table class="t"><thead><tr><th>চালু</th><th>সময়</th><th>ধরন</th><th>কোথায়</th><th>দিন</th><th></th></tr></thead><tbody id="slotBody">${d.slots.map((s, i) => slotRow(s, i, a)).join('')}</tbody></table></div>`
    : `<div class="empty"><div class="big">${icon('calendar', 30)}</div><h3>এখনো কোনো পোস্টের সময় ঠিক করা হয়নি</h3><p>"অটো প্ল্যান জেনারেটর" দিয়ে এক ক্লিকে সাজান, অথবা হাতে একটা একটা যোগ করুন।</p><button class="btn primary" data-gen>${icon('wand', 16)} অটো প্ল্যান জেনারেটর</button> <button class="btn" data-tpl>টেমপ্লেট দেখুন</button></div>`}
    <div class="card-pad small muted" style="border-top:1px solid var(--line)">
      <b>ধরনগুলো:</b> <b>ছবি</b> = আপনার ছবি (Google Drive ফোল্ডার বা আপলোড থেকে, একটার পর একটা, একবার করে — ক্যাপশন+হ্যাশট্যাগ AI লেখে) · <b>ভিডিও</b> = আপনার ভিডিও/রিল · <b>লেখার কার্ড</b> = লেখার ছবি (AI পেজের ক্যাটেগরি ও ভাষা অনুযায়ী লেখে) · <b>AI ডিজাইন ছবি</b> = AI-র বানানো একদম নতুন ছবি + ক্যাপশন + হ্যাশট্যাগ ·  <b>ট্রেন্ডিং</b> = আজ বাংলাদেশে যা ট্রেন্ড করছে তা নিয়ে (Gemini key লাগে)।<br>
      ⏱ পোস্টার প্রতি ৩০ মিনিটে চলে, তাই পোস্ট ০–৩০ মিনিট দেরিতে যেতে পারে। রাত ১২:৩০ থেকে ভোর ৬টা পর্যন্ত পোস্টার বন্ধ থাকে।</div></div>`;
}

function cardRow(c, i) {
  return `<div class="card card-pad" data-ci="${i}"><div class="row between" style="margin-bottom:8px"><b>কার্ড ${bn(i + 1)}</b><button class="btn sm danger" data-cdel aria-label="মুছুন">${icon('trash', 14)}</button></div>
    <div class="form-grid"><label class="field">ছবির ওপর বড় লেখা<span class="hint">ছোট রাখুন, নতুন লাইনে Enter চাপুন। ইমোজি দেবেন না (ফন্টে নেই)।</span><textarea data-ck="h" rows="3">${esc(c.h || '')}</textarea></label>
      <label class="field">ক্যাপশন (ছবির নিচের লেখা)<span class="hint">শেষে একটা প্রশ্ন দিলে কমেন্ট বেশি আসে। ইমোজি চলবে।</span><textarea data-ck="c" rows="3">${esc(c.c || '')}</textarea></label>
      <label class="field full">দুই অপশনের পোল? (ঐচ্ছিক) <span class="hint">দুটো লিখলে "ক বনাম খ" কার্ড হবে</span><div class="row"><input type="text" data-ck="o0" value="${esc((c.opts || [])[0] || '')}" placeholder="অপশন ক"><input type="text" data-ck="o1" value="${esc((c.opts || [])[1] || '')}" placeholder="অপশন খ"></div></label></div></div>`;
}

function cardsTab(a, d) {
  return `<div class="stack"><div class="card card-pad"><div class="section-title">লেখার কার্ডে কোন লেখা বসবে?</div>
    <div class="stack" style="margin-top:12px"><label class="row" style="align-items:flex-start"><input type="radio" name="csrc" value="ai" ${d.cardSource === 'ai' ? 'checked' : ''}><span><b>AI লিখবে — পেজের ক্যাটেগরি ও ভাষা অনুযায়ী (প্রস্তাবিত)</b><br><span class="small muted">প্রতিবার নতুন আইডিয়া; আগের ৮০টা বিষয় মনে রেখে কখনো দোহরায় না। Gemini key লাগে; না থাকলে সাধারণ লেখা বসে।</span></span></label>
      <label class="row" style="align-items:flex-start"><input type="radio" name="csrc" value="custom" ${d.cardSource === 'custom' ? 'checked' : ''}><span><b>আমার নিজের লেখা</b><br><span class="small muted">নিচে যে কার্ডগুলো লিখবেন সেগুলো পালা করে, একটাও না দোহরিয়ে ব্যবহার হবে। অন্য ধরনের Page-এর জন্য এটাই ঠিক।</span></span></label>
      <label class="row" style="align-items:flex-start"><input type="radio" name="csrc" value="builtin" ${d.cardSource === 'builtin' ? 'checked' : ''}><span><b>তৈরি করা বাংলা লেখা (৬০টার বেশি)</b><br><span class="small muted">হাসি, প্রশ্ন, মিম, পোল, উক্তি, টিপ — ফ্যাশন/পোশাক পেজের ধাঁচে লেখা (Jolrasi-র আগের লেখাগুলো)।</span></span></label></div>
    <label class="field" style="margin-top:14px;max-width:360px">কার্ডের ওপরের ব্যাজ (ছোট লেবেল)<input type="text" data-df="cardBadge" value="${esc(d.cardBadge)}" placeholder="যেমন: আজকের কথা"></label></div>
    ${d.cardSource !== 'custom' ? '<div class="notice info">' + icon('info', 18) + '<div>এখন "আমার নিজের লেখা" বাছাই নেই, তাই নিচের নিজের কার্ড ব্যবহার হবে না।</div></div>' : ''}
    <div class="row wrap"><div class="grow"><div class="section-title">আপনার কার্ডের লেখা (${bn(d.customCards.length)}টা)</div><div class="small muted">যত বেশি লিখবেন, তত দেরিতে রিপিট হবে।</div></div>
      <button class="btn sm" data-bulk>${icon('copy', 14)} একসাথে পেস্ট করুন</button><button class="btn primary sm" data-cadd>${icon('plus', 14)} নতুন কার্ড</button></div>
    <div class="stack" id="cardList">${d.customCards.map(cardRow).join('') || '<div class="card empty small">এখনো কোনো কার্ড লেখা নেই।</div>'}</div></div>`;
}

function captionTab(a, d) {
  const hasKey = !!(S.settings && S.settings.geminiKey);
  const hm = d.hashtagMode;
  return `<div class="card card-pad stack">
    <label class="field" style="max-width:520px">হ্যাশট্যাগ কীভাবে বসবে?<span class="hint">AI প্রতি পোস্টের জন্য ৩–৪টা জনপ্রিয়, মানানসই ট্যাগ বেছে দেয় (লাইভ ট্রেন্ড মাপে না — জনপ্রিয় ও প্রাসঙ্গিক ট্যাগ অনুমান করে)।</span><select data-df="hashtagMode"><option value="auto" ${hm === 'auto' ? 'selected' : ''}>শুধু AI-র দেওয়া ৩–৪টা ট্যাগ (প্রস্তাবিত)</option><option value="both" ${hm === 'both' ? 'selected' : ''}>AI-র ট্যাগ + নিচের আমার ট্যাগ</option><option value="fixed" ${hm === 'fixed' ? 'selected' : ''}>শুধু নিচের আমার ট্যাগ</option></select></label>
    <div class="row" style="margin-top:6px"><label class="switch"><input type="checkbox" data-df="commentEnabled" ${d.commentEnabled ? 'checked' : ''}><i></i></label><div><b>পোস্ট হওয়ার পর সেই পোস্টের নিচে নিজে কমেন্ট করুক (Facebook)</b><div class="small muted">Token-এ <b>pages_manage_engagement</b> অনুমতি লাগবে (গাইডের ১০ নম্বর পর্ব)। কমেন্ট ব্যর্থ হলেও পোস্ট ঠিকই থাকে — কারণটা পোস্ট লগে দেখা যাবে।</div></div></div>
    <label class="field" ${d.commentEnabled ? '' : 'style="opacity:.55"'}>কমেন্টের লেখা / লিংক <span class="hint">একটা কমেন্টে যত লাইন লাগে লিখুন (লেখা + লিংক একসাথে বসবে)। আলাদা আলাদা কমেন্ট চাইলে মাঝে একটা ফাঁকা লাইন রাখুন — তখন পোস্টগুলোতে পালা করে বসবে (একই লেখা বারবার দিলে Facebook স্প্যাম ভাবতে পারে)। {topic} লিখলে সেখানে পোস্টের বিষয়ের নাম বসবে।</span><textarea data-df="commentLines" rows="3" placeholder="👉 আরও দেখুন: https://example.com/shop&#10;🛒 অর্ডার করতে: https://example.com/order">${esc(d.commentLines)}</textarea></label>
    <label class="field">প্রতিটি পোস্টের শেষে একই লাইন / লিংক <span class="hint">ক্যাপশন AI আলাদা আলাদা লিখবে, কিন্তু এই লাইনটা (যেমন আপনার ওয়েবসাইটের লিংক বা "অর্ডার করুন: …") সব পোস্টের নিচে হুবহু বসবে। ফাঁকা রাখলে কিছু বসবে না।</span><textarea data-df="fixedLine" rows="2" placeholder="যেমন: 🛒 অর্ডার করুন: https://example.com/shop">${esc(d.fixedLine)}</textarea></label>
    <label class="field">হ্যাশট্যাগ <span class="hint">প্রতিটি পোস্টের ক্যাপশনের শেষে বসবে। ফাঁকা রাখলে ব্র্যান্ড নামের একটা ট্যাগ বসবে।</span><input type="text" data-df="hashtags" value="${esc(d.hashtags)}" placeholder="#Jolrasi #ফ্যাশন #বাংলাদেশ"></label>
    <label class="field">ছবি/ভিডিওর ডিফল্ট ক্যাপশন <span class="hint">প্রতি লাইনে একটা। ছবির সাথে নিজের ক্যাপশন না দিলে ও AI বন্ধ থাকলে এগুলো পালা করে বসবে।</span><textarea data-df="defaultCaptions" rows="5" placeholder="এই ছবিটা আপনার কেমন লাগল? 😍 কমেন্টে জানান!">${esc(d.defaultCaptions)}</textarea></label>
    <div class="row"><label class="switch"><input type="checkbox" data-df="aiCaptions" ${d.aiCaptions ? 'checked' : ''}><i></i></label><div><b>আপনার ছবি/ভিডিও দেখে AI দিয়ে ক্যাপশন লেখান (পেজের ভাষায়)</b><div class="small muted">Gemini-র ফ্রি key লাগে। ${hasKey ? '<span style="color:var(--ok)">✓ key বসানো আছে।</span>' : 'এখনো key বসানো নেই — "সেটিংস" পেজে বসান (বা GitHub Secret-এ)।'} ছবি আপলোডের সময় নিজে ক্যাপশন লিখলে সেটাই সবার আগে ব্যবহার হয়।</div></div></div></div>`;
}

function parseCaptionMap(text) {
  const map = {};
  String(text || '').split('\n').forEach((line) => { const i = line.indexOf('|'); if (i < 1) return; const k = line.slice(0, i).trim().toLowerCase(); const v = line.slice(i + 1).replace(/\s*⏎\s*/g, '\n').trim(); if (k && v) map[k] = v; });
  return map;
}

function driveTab(a, d) {
  const email = (S.states._runner || {}).serviceEmail || '';
  return `<div class="stack"><div class="card card-pad stack">
    <div><div class="section-title">Google Drive ফোল্ডার (ছবি/ভিডিওর উৎস)</div><div class="small muted">এই Page-এর ছবি ও ভিডিও এখানে রাখুন। পোস্টার নাম অনুযায়ী একটার পর একটা নেবে, প্রতিটা একবারই পোস্ট হবে (Drive-এর কিছু বদলায় না)।</div></div>
    <label class="field">Drive ফোল্ডারের লিংক<input type="text" data-df="driveFolderUrl" value="${esc(d.driveFolderUrl)}" placeholder="https://drive.google.com/drive/folders/…"></label>
    <div class="notice ${email ? 'info' : 'warn'}">${icon('info', 18)}<div class="small"><b>ফোল্ডারটা এই ইমেইলের সাথে শেয়ার করুন (Viewer):</b><br>${email ? `<span class="mono" id="svcMail">${esc(email)}</span> <button class="btn sm" data-copymail>${icon('copy', 14)} কপি</button>` : 'পোস্টার একবার চলার পর এখানে ইমেইল দেখা যাবে (আপনার Firebase সার্ভিস অ্যাকাউন্ট JSON-এর <span class="mono">client_email</span>-ও একই)।'}<br>আর Google Cloud-এ <b>Google Drive API</b> চালু থাকতে হবে — গাইডের "নতুন সুবিধা" অংশ দেখুন।</div></div>
    <div class="section-title" style="margin-top:6px">কোন ফাইলে কোন ক্যাপশন?</div>
    <div class="stack"><label class="row" style="align-items:flex-start"><input type="radio" name="cmode" value="ai" ${d.captionMode === 'ai' ? 'checked' : ''}><span><b>AI লিখবে (প্রস্তাবিত)</b><br><span class="small muted">প্রতিটা ছবি/ভিডিও দেখে আলাদা ক্যাপশন + ৩–৪টা হ্যাশট্যাগ।</span></span></label>
      <label class="row" style="align-items:flex-start"><input type="radio" name="cmode" value="same" ${d.captionMode === 'same' ? 'checked' : ''}><span><b>সব ছবি/ভিডিওতে একই ক্যাপশন</b><br><span class="small muted">নিচের ঘরের লেখাটা সবগুলোতে বসবে (নিচের তালিকায় যেটার আলাদা ক্যাপশন দেবেন সেটা বাদে)।</span></span></label></div>
    <label class="field" ${d.captionMode === 'same' ? '' : 'style="opacity:.55"'}>সব ফাইলের একই ক্যাপশন<textarea data-df="sameCaption" rows="3" placeholder="আমাদের পেজ ফলো করুন ❤️ #আপনার_ট্যাগ">${esc(d.sameCaption)}</textarea></label>
    <label class="field">নির্দিষ্ট ফাইলের আলাদা ক্যাপশন <span class="hint">প্রতি লাইনে একটা: <b>ফাইলের নাম | ক্যাপশন</b>। যেমন: <span class="mono">lipstick.jpg | নতুন শেডের লিপস্টিক 💄 কেমন লাগল?</span> (ভিডিওর ক্ষেত্রেও একই, যেমন <span class="mono">review1.mp4 | …</span>)। এই তালিকার লেখা সবার আগে ব্যবহার হবে। ক্যাপশনের ভেতরে নতুন লাইন চাইলে ⏎ চিহ্ন বসান।</span><textarea data-df="captionMapText" rows="6" style="font-family:monospace" placeholder="lipstick.jpg | নতুন শেডের লিপস্টিক 💄\nreview1.mp4 | ভিডিওটা দেখে মতামত জানান!">${esc(d.captionMapText)}</textarea></label>
    <div class="small muted"><b>অথবা .txt ফাইলে:</b> ছবির সাথে একই নামের .txt ফাইল রাখুন (যেমন <span class="mono">lipstick.jpg</span> + <span class="mono">lipstick.txt</span>)। .txt-এর লেখাই হুবহু ক্যাপশন হবে। না দিলে AI ছবি/ভিডিও দেখে ক্যাপশন + ৩–৪টা হ্যাশট্যাগ লিখবে। ফাইলের নামও AI-কে ইঙ্গিত দেয়।<br><b>ধরন:</b> ছবি jpg/png/webp, ভিডিও mp4/mov। Drive ফোল্ডার ফাঁকা বা না থাকলে GitHub-এর মিডিয়া ফোল্ডার ব্যবহার হবে।</div></div></div>`;
}

function moreTab(a, d) {
  const opt = (v, cur, l) => `<option value="${v}" ${cur === v ? 'selected' : ''}>${l}</option>`;
  return `<div class="card card-pad"><div class="form-grid">
    <label class="field">ছবি/ভিডিও শেষ হয়ে গেলে কী হবে?<span class="hint">কোনো স্লটে পোস্ট করার মতো ফাইল না থাকলে</span><select data-df="whenEmpty">${opt('card', d.whenEmpty, 'একটা লেখার কার্ড পোস্ট করবে (প্রস্তাবিত)')}${opt('skip', d.whenEmpty, 'ওই পোস্টটা বাদ দেবে')}</select></label>
    <label class="field">পোস্ট হওয়ার পর ফাইলের কী হবে?<span class="hint">একই ছবি দুবার না যাওয়ার জন্য</span><select data-df="afterPublish">${opt('move', d.afterPublish, 'published ফোল্ডারে সরিয়ে রাখবে (প্রস্তাবিত)')}${opt('delete', d.afterPublish, 'মুছে ফেলবে')}${opt('keep', d.afterPublish, 'যেখানে আছে সেখানেই রাখবে (আবার পোস্ট হবে!)')}</select></label>
    <label class="field">Facebook-এ ভিডিও কীভাবে যাবে?<span class="hint">লম্বা (উল্লম্ব) ৩–৯০ সেকেন্ডের ভিডিও অটো রিল হয়</span><select data-df="videoFormat">${opt('auto', d.videoFormat, 'অটো (প্রস্তাবিত)')}${opt('reel', d.videoFormat, 'সবসময় রিল')}${opt('video', d.videoFormat, 'সবসময় সাধারণ ভিডিও')}</select></label></div></div>`;
}

export function renderPlan(view, routeId) {
  const ids = Object.keys(S.accounts).sort();
  if (!ids.length) {
    view.innerHTML = `<div class="page-head"><div class="grow"><h2>পোস্ট প্ল্যান</h2></div></div><div class="card empty"><div class="big">${icon('calendar', 30)}</div><h3>আগে একটা Page যোগ করুন</h3><p>প্ল্যান প্রতিটি Page-এর জন্য আলাদা। Page যোগ করার পর এখানে সময় ঠিক করতে পারবেন।</p><a class="btn primary" href="#/pages">${icon('plus', 18)} Page যোগ করুন</a></div>`;
    return;
  }
  const id = routeId && S.accounts[routeId] ? routeId : (ctx && S.accounts[ctx.id] ? ctx.id : ids[0]);
  if (!ctx || ctx.id !== id) ctx = { id, draft: makeDraft(S.accounts[id]), tab: 'schedule', dirty: false };
  paint(view);
}

function paint(view) {
  const a = S.accounts[ctx.id]; const d = ctx.draft;
  const tabs = [['schedule', 'সময়সূচি'], ['cards', 'কার্ডের লেখা'], ['captions', 'ক্যাপশন ও ট্যাগ'], ['drive', 'Google Drive'], ['more', 'আরও সেটিং']];
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>পোস্ট প্ল্যান</h2><p>কোন Page-এ কখন, কী ধরনের আর কয়টা পোস্ট যাবে — সব এখানে ঠিক করুন।</p></div>
      <label class="field" style="min-width:230px"><select id="acctSel">${Object.keys(S.accounts).sort().map((i) => `<option value="${esc(i)}" ${i === ctx.id ? 'selected' : ''}>${esc(S.accounts[i].name || i)}</option>`).join('')}</select></label></div>
    <div class="chip-sum" id="sum" style="margin-bottom:16px">${summaryHtml(d)}</div>
    <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${ctx.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="tabBody">${ctx.tab === 'schedule' ? scheduleTab(a, d) : ctx.tab === 'cards' ? cardsTab(a, d) : ctx.tab === 'captions' ? captionTab(a, d) : ctx.tab === 'drive' ? driveTab(a, d) : moreTab(a, d)}</div>
    <div class="sticky-save ${ctx.dirty ? '' : 'hidden'}" id="saveBar"><div class="inner">${icon('alert', 18)}<span class="grow"><b>অসংরক্ষিত পরিবর্তন আছে।</b> সংরক্ষণ না করলে পোস্টার এগুলো জানবে না।</span><button class="btn" data-discard>বাতিল</button><button class="btn primary" data-save>${icon('check', 18)} সংরক্ষণ করুন</button></div></div>`;
  wirePlan(view);
}

function markDirty(view) {
  ctx.dirty = true; $('#saveBar', view).classList.remove('hidden'); $('#sum', view).innerHTML = summaryHtml(ctx.draft);
}

function readCards(view) {
  ctx.draft.customCards = $$('[data-ci]', view).map((el) => {
    const g = (k) => ($(`[data-ck="${k}"]`, el).value || '').trim();
    const o = [g('o0'), g('o1')].filter(Boolean);
    return { h: $('[data-ck="h"]', el).value.replace(/\s+$/g, ''), c: g('c'), ...(o.length === 2 ? { opts: o } : {}) };
  });
}

function wirePlan(view) {
  const a = S.accounts[ctx.id]; const d = ctx.draft;
  $('#acctSel', view).onchange = async (e) => {
    if (ctx.dirty && !(await confirmBox('সংরক্ষণ না করা পরিবর্তন হারিয়ে যাবে। অন্য Page-এ যাবেন?', 'হ্যাঁ, যাব'))) { e.target.value = ctx.id; return; }
    location.hash = `#/plan/${e.target.value}`; ctx = null; renderPlan(view, e.target.value);
  };
  $$('[data-tab]', view).forEach((b) => { b.onclick = () => { if (ctx.tab === 'cards') readCards(view); ctx.tab = b.dataset.tab; paint(view); }; });

  // plain fields that live directly on the draft
  $$('[data-df]', view).forEach((el) => {
    const k = el.dataset.df;
    const ev = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => { d[k] = el.type === 'checkbox' ? el.checked : el.value; markDirty(view); });
  });
  $$('input[name="cmode"]', view).forEach((r) => { r.onchange = () => { d.captionMode = r.value; markDirty(view); paint(view); }; });
  $$('input[name="csrc"]', view).forEach((r) => { r.onchange = () => { readCards(view); d.cardSource = r.value; markDirty(view); paint(view); }; });

  // schedule table
  const body = $('#slotBody', view);
  if (body) {
    body.addEventListener('input', (e) => {
      const tr = e.target.closest('tr'); const s = d.slots[+tr.dataset.i]; const k = e.target.dataset.k; if (!k) return;
      if (k === 'enabled') { s.enabled = e.target.checked; tr.classList.toggle('off', !s.enabled); } else if (k === 'time') { s.time = e.target.value; } else if (k === 'kind') { s.kind = e.target.value; }
      markDirty(view);
    });
    body.addEventListener('change', (e) => {
      if (e.target.dataset.k === 'time') { sortSlots(d); paint(view); }
      const pf = e.target.dataset.pf; if (pf) {
        const tr = e.target.closest('tr'); const s = d.slots[+tr.dataset.i]; const set = new Set(s.platforms || ['facebook']);
        e.target.checked ? set.add(pf) : set.delete(pf); s.platforms = [...set];
        e.target.closest('.pf').classList.toggle('on', e.target.checked); markDirty(view);
      }
    });
    body.addEventListener('click', async (e) => {
      const tr = e.target.closest('tr'); if (!tr) return; const i = +tr.dataset.i; const s = d.slots[i];
      const day = e.target.closest('[data-day]');
      if (day) { const n = +day.dataset.day; const set = new Set(s.days || []); set.has(n) ? set.delete(n) : set.add(n); s.days = [...set].sort(); day.classList.toggle('on'); markDirty(view); return; }
      if (e.target.closest('[data-del]')) { d.slots.splice(i, 1); markDirty(view); paint(view); return; }
      if (e.target.closest('[data-run]')) runNow(s);
    });
  }
  $$('[data-add]', view).forEach((b) => { b.onclick = () => { d.slots.push({ id: uid4(), time: '12:00', kind: 'image', platforms: platformsFor(a), days: [], enabled: true }); sortSlots(d); markDirty(view); paint(view); }; });
  $$('[data-gen]', view).forEach((b) => { b.onclick = () => openGenerator(view); });
  $$('[data-tpl]', view).forEach((b) => { b.onclick = () => openTemplates(view); });

  // cards
  $$('[data-cadd]', view).forEach((b) => { b.onclick = () => { readCards(view); d.customCards.push({ h: '', c: '' }); markDirty(view); paint(view); }; });
  $$('[data-bulk]', view).forEach((b) => { b.onclick = () => { readCards(view); openBulk(view); }; });
  const list = $('#cardList', view);
  if (list) {
    list.addEventListener('input', () => { readCards(view); markDirty(view); });
    list.addEventListener('click', (e) => { const del = e.target.closest('[data-cdel]'); if (del) { readCards(view); d.customCards.splice(+del.closest('[data-ci]').dataset.ci, 1); markDirty(view); paint(view); } });
  }

  const cm = $('[data-copymail]', view); if (cm) cm.onclick = () => copyText($('#svcMail', view).textContent);
  $('[data-discard]', view).onclick = () => { ctx.draft = makeDraft(S.accounts[ctx.id]); ctx.dirty = false; paint(view); };
  $('[data-save]', view).onclick = async (e) => {
    if (ctx.tab === 'cards') readCards(view);
    const bad = d.slots.find((s) => !/^\d{1,2}:\d{2}$/.test(s.time || ''));
    if (bad) { toast('কোনো পোস্টের সময় ঠিকভাবে বসেনি', 'bad'); return; }
    sortSlots(d);
    const payload = {
      slots: d.slots.map((s) => ({ id: s.id, time: s.time, kind: s.kind, platforms: s.platforms && s.platforms.length ? s.platforms : ['facebook'], days: s.days || [], enabled: s.enabled !== false })),
      customCards: d.customCards.filter((c) => (c.h || '').trim()), cardSource: d.cardSource, cardBadge: d.cardBadge, hashtags: d.hashtags,
      driveFolderUrl: (d.driveFolderUrl || '').trim(), hashtagMode: d.hashtagMode, captionMode: d.captionMode, sameCaption: String(d.sameCaption || '').trim(), fixedLine: String(d.fixedLine || '').trim(), commentEnabled: !!d.commentEnabled, commentLines: String(d.commentLines || '').trim(),
      captionMap: parseCaptionMap(d.captionMapText),
      defaultCaptions: String(d.defaultCaptions || '').split('\n').map((x) => x.trim()).filter(Boolean), aiCaptions: d.aiCaptions,
      whenEmpty: d.whenEmpty, afterPublish: d.afterPublish, videoFormat: d.videoFormat,
    };
    e.target.disabled = true;
    try { await saveAccount(ctx.id, payload); ctx.dirty = false; ctx.draft = makeDraft({ ...S.accounts[ctx.id], ...payload }); toast('প্ল্যান সংরক্ষিত হয়েছে ✓', 'ok'); paint(view); } catch (err) { toast(err.message, 'bad'); e.target.disabled = false; }
  };
}

// ---- run a slot now -------------------------------------------------------------------------
function runNow(slot) {
  if (ctx.dirty) { toast('আগে "সংরক্ষণ করুন" চাপুন, তারপর চালান।', 'bad'); return; }
  if (!githubReady()) { toast('GitHub সেটিং বসানো নেই — "সেটিংস" পেজে বসান।', 'bad'); return; }
  openModal({
    title: 'এখনই চালান', narrow: true,
    body: `<p><b>${esc(KINDS[slot.kind]?.label || slot.kind)}</b> (${esc(fmtTime12(slot.time))}) পোস্টটা এখনই বানানো হবে। কোনটা চান?</p>
      <div class="stack"><button class="btn" data-m="dry">🧪 টেস্ট — পোস্ট বানাবে, কিন্তু Facebook/Instagram-এ <b>কিছু দেবে না</b></button>
      <button class="btn primary" data-m="live">🚀 সত্যিই এখনই পোস্ট করুন</button></div>
      <p class="small muted" style="margin-top:12px">GitHub Actions চালু হতে ১-২ মিনিট লাগে। ফলাফল "পোস্ট লগ" পেজে দেখা যাবে।</p>`,
    onMount: (root) => {
      $$('[data-m]', root).forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          try {
            const url = await dispatchRun({ account: ctx.id, slot: slot.id, dry: b.dataset.m === 'dry' });
            closeModal(); toast('চালু করা হয়েছে ✓ ১-২ মিনিট পর "পোস্ট লগ" দেখুন', 'ok');
            console.info('Actions page:', url);
          } catch (err) { b.disabled = false; toast(err.message, 'bad'); }
        };
      });
    },
  });
}

// ---- generator ---------------------------------------------------------------------------------
function buildSlots({ image, video, card, trend, ai_image, start, end, platforms }) {
  const total = image + video + card + trend + ai_image; if (!total) return [];
  const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  let from = toMin(start); let to = toMin(end); if (to < from) to = from;
  const need = { image, video, card, trend, ai_image }; const placed = { image: 0, video: 0, card: 0, trend: 0, ai_image: 0 };
  const out = [];
  for (let k = 0; k < total; k += 1) {
    let best = null; let bestScore = Infinity;
    Object.keys(need).forEach((kind) => { if (placed[kind] < need[kind]) { const score = (placed[kind] + 0.5) / need[kind]; if (score < bestScore) { bestScore = score; best = kind; } } });
    placed[best] += 1;
    const minute = total === 1 ? from : Math.round((from + ((to - from) * k) / (total - 1)) / 5) * 5;
    const hh = String(Math.floor(minute / 60) % 24).padStart(2, '0'); const mm = String(minute % 60).padStart(2, '0');
    out.push({ id: uid4(), time: `${hh}:${mm}`, kind: best, platforms: [...platforms], days: [], enabled: true });
  }
  return out;
}

function openGenerator(view) {
  const a = S.accounts[ctx.id];
  openModal({
    title: 'অটো প্ল্যান জেনারেটর',
    body: `<p class="muted">দিনে কোন ধরনের কয়টা পোস্ট চান আর কখন থেকে কখন পর্যন্ত — বললেই সমান দূরত্বে সময় সাজিয়ে দেবে।</p>
      <div class="form-grid"><label class="field">ছবির পোস্ট<input type="number" min="0" max="20" value="3" data-g="image"></label><label class="field">ভিডিও/রিল পোস্ট<input type="number" min="0" max="20" value="1" data-g="video"></label>
        <label class="field">লেখার কার্ড<input type="number" min="0" max="20" value="1" data-g="card"></label><label class="field">ট্রেন্ডিং পোস্ট<input type="number" min="0" max="20" value="0" data-g="trend"></label><label class="field">AI ডিজাইন ছবি<input type="number" min="0" max="20" value="0" data-g="ai_image"></label>
        <label class="field">প্রথম পোস্ট<input type="time" value="09:00" data-g="start"></label><label class="field">শেষ পোস্ট<input type="time" value="22:00" data-g="end"></label></div>
      <div class="row wrap" style="margin-top:14px"><b>কোথায়:</b><label class="row gap-sm"><input type="checkbox" data-g="fb" checked> Facebook</label><label class="row gap-sm"><input type="checkbox" data-g="ig" ${igOn(a) ? 'checked' : 'disabled'}> Instagram ${igOn(a) ? '' : '<span class="small faint">(সংযুক্ত নয়)</span>'}</label><label class="row gap-sm"><input type="checkbox" data-g="th" ${thOn(a) ? 'checked' : 'disabled'}> Threads ${thOn(a) ? '' : '<span class="small faint">(সংযুক্ত নয়)</span>'}</label><label class="row gap-sm"><input type="checkbox" data-g="pin" ${piOn(a) ? 'checked' : 'disabled'}> Pinterest ${piOn(a) ? '' : '<span class="small faint">(সংযুক্ত নয়)</span>'}</label></div>
      <div class="notice warn" style="margin-top:14px">${icon('alert', 18)}<div class="small">এতে বর্তমান সময়সূচি <b>মুছে নতুনটা বসবে</b> (সংরক্ষণ চাপার আগে বাতিল করা যাবে)।</div></div>
      <div class="small muted" style="margin-top:10px" id="genPreview"></div>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-apply>প্ল্যান বানান</button>',
    onMount: (root) => {
      const val = () => {
        const g = (k) => $(`[data-g="${k}"]`, root);
        const n = (k) => Math.max(0, Math.min(20, parseInt(g(k).value || '0', 10) || 0));
        const platforms = [...(g('fb').checked ? ['facebook'] : []), ...(g('ig').checked ? ['instagram'] : []), ...(g('th').checked ? ['threads'] : []), ...(g('pin').checked ? ['pinterest'] : [])];
        return { image: n('image'), video: n('video'), card: n('card'), trend: n('trend'), ai_image: n('ai_image'), start: g('start').value || '09:00', end: g('end').value || '22:00', platforms: platforms.length ? platforms : platformsFor(a) };
      };
      const prev = () => { const v = val(); const t = v.image + v.video + v.card + v.trend + v.ai_image; $('#genPreview', root).innerHTML = `মোট <b>${bn(t)}টা</b> পোস্ট · ছবি ${bn(v.image * 30)}টা আর ভিডিও ${bn(v.video * 30)}টা থাকলে ৩০ দিন চলবে।`; };
      $$('[data-g]', root).forEach((el) => el.addEventListener('input', prev)); prev();
      $$('[data-close]', root).forEach((b) => { b.onclick = closeModal; });
      $('[data-apply]', root).onclick = () => { const slots = buildSlots(val()); if (!slots.length) { toast('অন্তত একটা পোস্ট রাখুন', 'bad'); return; } ctx.draft.slots = slots; markDirty(view); closeModal(); paint(view); toast('প্ল্যান সাজানো হয়েছে — "সংরক্ষণ করুন" চাপতে ভুলবেন না', 'ok'); };
    },
  });
}

function openTemplates(view) {
  const a = S.accounts[ctx.id];
  openModal({
    title: 'তৈরি টেমপ্লেট', narrow: true,
    body: `<div class="stack">${Object.entries(TEMPLATES).map(([k, t]) => `<button class="btn" style="justify-content:flex-start;text-align:left;white-space:normal" data-t="${k}">${esc(t.label)}</button>`).join('')}</div><p class="small muted" style="margin-top:12px">বাছাই করলে বর্তমান সময়সূচি বদলে যাবে (সংরক্ষণ না করা পর্যন্ত ফিরিয়ে আনা যাবে)।</p>`,
    onMount: (root) => {
      $$('[data-t]', root).forEach((b) => { b.onclick = () => { const t = TEMPLATES[b.dataset.t]; ctx.draft.slots = t.slots.map(([time, kind]) => ({ id: uid4(), time, kind, platforms: platformsFor(a), days: [], enabled: true })); markDirty(view); closeModal(); paint(view); }; });
    },
  });
}

function openBulk(view) {
  openModal({
    title: 'একসাথে অনেক কার্ড পেস্ট করুন',
    body: `<p class="small muted">প্রতিটি কার্ডের মাঝে একটা <b>ফাঁকা লাইন</b> রাখুন। প্রতিটি কার্ডে: <b>প্রথম লাইন = ছবির ওপর বড় লেখা</b>, বাকি লাইনগুলো = ক্যাপশন।</p>
      <textarea id="bulkTxt" rows="12" placeholder="আজকের দিনটা কেমন গেল?\nআপনার দিনটা এক শব্দে কমেন্টে লিখুন 👇\n\nচা নাকি কফি?\nআপনার পছন্দ কোনটা? কমেন্টে বলুন ☕"></textarea>`,
    foot: '<button class="btn" data-close>বাতিল</button><button class="btn primary" data-apply>যোগ করুন</button>',
    onMount: (root) => {
      $$('[data-close]', root).forEach((b) => { b.onclick = closeModal; });
      $('[data-apply]', root).onclick = () => {
        const blocks = $('#bulkTxt', root).value.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
        blocks.forEach((b) => { const lines = b.split('\n'); ctx.draft.customCards.push({ h: lines[0].trim(), c: lines.slice(1).join('\n').trim() }); });
        markDirty(view); closeModal(); paint(view); toast(`${bn(blocks.length)}টা কার্ড যোগ হয়েছে`, 'ok');
      };
    },
  });
}

export const planIsDirty = () => !!(ctx && ctx.dirty);
export const resetPlanContext = () => { ctx = null; };
