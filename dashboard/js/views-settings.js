// Settings page: GitHub connection, Gemini key, admin UID, test run.
import { $, esc, S, icon, toast, saveSettings, copyText } from './core.js';
import { githubReady, verifyRepo, dispatchRun } from './github.js';

export function renderSettings(view) {
  const g = S.settings || {};
  const uidText = S.user ? S.user.uid : '';
  view.innerHTML = `
    <div class="page-head"><div class="grow"><h2>সেটিংস</h2><p>এখানকার তথ্য শুধু আপনার Firebase-এ জমা থাকে, আর শুধু আপনার লগইনে পড়া যায়।</p></div></div>
    <div class="stack-lg" style="max-width:820px">
      <div class="card card-pad stack"><div class="row"><div class="avatar" style="background:#24292f">${icon('link', 22)}</div><div class="grow"><div class="section-title">GitHub সংযোগ</div><div class="small muted">ড্যাশবোর্ড থেকে ছবি/ভিডিও আপলোড ও "এখনই চালান" বোতামের জন্য।</div></div>
        <span class="badge ${githubReady() ? 'b-ok' : 'b-mute'}">${githubReady() ? 'বসানো আছে' : 'বসানো নেই'}</span></div>
        <div class="form-grid"><label class="field">GitHub ইউজারনেম (repo-র মালিক)<input type="text" id="gOwner" value="${esc(g.githubOwner || '')}" placeholder="yourname"></label>
          <label class="field">Repo-র নাম<input type="text" id="gRepo" value="${esc(g.githubRepo || '')}" placeholder="social-autoposter"></label>
          <label class="field">Branch<input type="text" id="gBranch" value="${esc(g.githubBranch || 'main')}"></label>
          <label class="field">Personal Access Token<span class="hint">${g.githubToken ? 'সংরক্ষিত আছে — বদলাতে চাইলে নতুনটা বসান' : 'Contents + Actions: Read and write অনুমতি (গাইডের ধাপ ২.৫)'}</span><input type="password" id="gToken" autocomplete="off" placeholder="${g.githubToken ? '••••••••• (সংরক্ষিত)' : 'github_pat_…'}"></label></div>
        <div class="row wrap gap-sm"><button class="btn primary" id="saveGh">${icon('check', 18)} সংরক্ষণ</button><button class="btn" id="verGh">${icon('shield', 18)} সংযোগ যাচাই</button><span class="small muted" id="ghMsg"></span></div></div>
      <div class="card card-pad stack"><div class="row"><div class="avatar" style="background:linear-gradient(135deg,#4285f4,#a142f4)">${icon('wand', 22)}</div><div class="grow"><div class="section-title">Gemini AI key (ঐচ্ছিক, ফ্রি)</div><div class="small muted">ট্রেন্ডিং পোস্ট ও ছবি দেখে বাংলা ক্যাপশন লেখার জন্য। <b>aistudio.google.com/apikey</b> থেকে বিনামূল্যে পাবেন।</div></div></div>
        <label class="field">Gemini API key<input type="password" id="gKey" autocomplete="off" placeholder="${g.geminiKey ? '••••••••• (সংরক্ষিত)' : 'AIza…'}"></label>
        <div class="row wrap gap-sm"><button class="btn primary" id="saveKey">${icon('check', 18)} সংরক্ষণ</button><button class="btn" id="testKey">${icon('shield', 18)} key পরীক্ষা করুন</button>${g.geminiKey ? '<button class="btn danger" id="delKey">key মুছুন</button>' : ''}<span class="small muted" id="keyMsg"></span></div></div>
      <div class="card card-pad stack"><div class="row"><div class="avatar" style="background:#1877f2">${icon('fb', 22)}</div><div class="grow"><div class="section-title">Facebook লগইন (Page যোগ সহজ করতে — ঐচ্ছিক)</div><div class="small muted">Meta App-এর App ID বসালে Page-এ "Facebook দিয়ে Page যোগ করুন" বোতাম কাজ করবে। App Secret এখানে নয় — Vercel-এ রাখতে হয় (গাইডের ১০ নম্বর পর্ব)।</div></div><span class="badge ${g.fbAppId ? 'b-ok' : 'b-mute'}">${g.fbAppId ? 'বসানো আছে' : 'বসানো নেই'}</span></div>
        <div class="form-grid"><label class="field">Facebook App ID<input type="text" id="fbAppId" value="${esc(g.fbAppId || '')}" placeholder="1234567890123456"></label>
          <label class="field">Configuration ID <span class="hint">শুধু Meta "Facebook Login for Business" দেখালে (না থাকলে ফাঁকা রাখুন)</span><input type="text" id="fbConfigId" value="${esc(g.fbConfigId || '')}"></label></div>
        <div><button class="btn primary" id="saveFb">${icon('check', 18)} সংরক্ষণ</button></div></div>
      <div class="card card-pad stack"><div class="row"><div class="avatar" style="background:linear-gradient(135deg,#111,#e60023)">${icon('link', 22)}</div><div class="grow"><div class="section-title">Threads ও Pinterest (Connect বাটনের জন্য)</div><div class="small muted">দুই সাইটের ডেভেলপার অ্যাপের App ID এখানে বসান। (App Secret এখানে নয় — সেটা শুধু Vercel-এ যায়। ধাপগুলো সেটআপ গাইডের ১১ ও ১২ নম্বর পর্বে।)</div></div></div>
        <div class="form-grid"><label class="field">Threads App ID<span class="hint">Meta অ্যাপের Threads use case-এর "Threads app ID" (মূল App ID নয়)</span><input type="text" id="thAppId" value="${esc(g.threadsAppId || '')}" placeholder="1234567890123456"></label>
          <label class="field">Pinterest App ID<input type="text" id="pinAppId" value="${esc(g.pinterestAppId || '')}" placeholder="1234567"></label></div>
        <label class="field">Redirect URI — দুই অ্যাপেই হুবহু এটা বসাতে হবে<div class="input-row"><input type="text" readonly value="${esc(location.origin + '/oauth-callback')}" class="mono"><button class="btn" type="button" id="cpRedir">${icon('copy', 16)} কপি</button></div></label>
        <div><button class="btn primary" id="saveSoc">${icon('check', 18)} সংরক্ষণ</button></div></div>
      <div class="card card-pad stack"><div class="row"><div class="avatar" style="background:var(--ok)">${icon('shield', 22)}</div><div class="grow"><div class="section-title">নিরাপত্তা — আপনার Admin UID</div><div class="small muted">এটা Firestore rules-এ বসাতে হয়, যাতে শুধু আপনিই ডেটা পড়তে পারেন (গাইডের ধাপ ১.৫)।</div></div></div>
        <div class="input-row"><input type="text" readonly value="${esc(uidText)}" class="mono"><button class="btn" id="cpUid">${icon('copy', 16)} কপি</button></div></div>
      <div class="card card-pad stack"><div class="section-title">পোস্টার টেস্ট</div><div class="small muted">সব Page-এর জন্য একটা "টেস্ট রান" চালু করে — কিছু পোস্ট করবে না। শুধু বানাবে ও "পোস্ট লগ"-এ দেখাবে। (যে স্লটের সময় এখন নয়, সেগুলো এতে আসবে না — নির্দিষ্ট পোস্ট টেস্ট করতে প্ল্যান পেজের ▶ বোতাম চাপুন।)</div>
        <div><button class="btn" id="testRun">${icon('play', 16)} টেস্ট রান চালু করুন</button></div></div>
    </div>`;
  const msg = $('#ghMsg', view);
  const readGh = () => ({ githubOwner: $('#gOwner', view).value.trim(), githubRepo: $('#gRepo', view).value.trim().replace(/\.git$/, ''), githubBranch: $('#gBranch', view).value.trim() || 'main', ...($('#gToken', view).value.trim() ? { githubToken: $('#gToken', view).value.trim() } : {}) });
  $('#saveGh', view).onclick = async () => { try { await saveSettings(readGh()); $('#gToken', view).value = ''; toast('GitHub সেটিং সংরক্ষিত ✓', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  $('#verGh', view).onclick = async () => {
    msg.textContent = 'যাচাই হচ্ছে…';
    try { await saveSettings(readGh()); const r = await verifyRepo(); msg.innerHTML = r.canPush ? `<span style="color:var(--ok)">✓ ${esc(r.name)} ${r.private ? '(private)' : '(public)'} — ঠিক আছে</span>` : '<span style="color:var(--bad)">repo পাওয়া গেছে কিন্তু Token-এ লেখার অনুমতি নেই</span>'; } catch (e) { msg.innerHTML = `<span style="color:var(--bad)">${esc(e.message)}</span>`; }
  };
  $('#testKey', view).onclick = async () => {
    const msg = $('#keyMsg', view); const key = $('#gKey', view).value.trim() || (S.settings && S.settings.geminiKey) || '';
    if (!key) { msg.textContent = 'আগে key বসিয়ে সংরক্ষণ করুন'; msg.style.color = 'var(--bad)'; return; }
    msg.textContent = 'পরীক্ষা চলছে…'; msg.style.color = '';
    try {
      const base = 'https://generativelanguage.googleapis.com/v1beta';
      const lr = await fetch(`${base}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
      if (lr.status === 400 || lr.status === 403) { msg.textContent = '✗ key ভুল বা অনুমোদিত নয় — aistudio.google.com/apikey থেকে নতুন key নিন'; msg.style.color = 'var(--bad)'; return; }
      if (!lr.ok) { msg.textContent = `✗ সমস্যা (HTTP ${lr.status})`; msg.style.color = 'var(--bad)'; return; }
      const list = ((await lr.json()).models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent')).map((m) => m.name.replace('models/', ''));
      const pref = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];
      const others = list.filter((n) => n.includes('flash') && !/preview|image|tts|live|audio|embedding|exp|thinking|gemma|robotics/.test(n));
      const tryList = [...pref.filter((n) => list.includes(n)), ...others.filter((n) => !pref.includes(n))].slice(0, 5);
      if (!tryList.length) { msg.textContent = '✗ এই key-তে কোনো টেক্সট মডেল পাওয়া গেল না'; msg.style.color = 'var(--bad)'; return; }
      let last = '';
      for (const m of tryList) {
        const r = await fetch(`${base}/models/${m}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Reply with the single word: ok' }] }] }) });
        if (r.ok) { msg.textContent = `✓ key ঠিক আছে, AI কাজ করছে (মডেল: ${m})`; msg.style.color = 'var(--ok)'; return; }
        last = r.status === 429 ? 'আজকের ফ্রি কোটা শেষ (কাল ঠিক হবে)' : `সমস্যা (HTTP ${r.status})`;
      }
      msg.textContent = `✗ ${last}`; msg.style.color = 'var(--bad)';
    } catch (e) { msg.textContent = '✗ ইন্টারনেট/ব্রাউজার সমস্যা: ' + e.message; msg.style.color = 'var(--bad)'; }
  };
  $('#saveKey', view).onclick = async () => { const v = $('#gKey', view).value.trim(); if (!v) { toast('key বসান', 'bad'); return; } try { await saveSettings({ geminiKey: v }); $('#gKey', view).value = ''; toast('Gemini key সংরক্ষিত ✓', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  const del = $('#delKey', view); if (del) del.onclick = async () => { try { await saveSettings({ geminiKey: '' }); toast('মুছে ফেলা হয়েছে', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  $('#cpUid', view).onclick = () => copyText(uidText);
  $('#cpRedir', view).onclick = () => copyText(location.origin + '/oauth-callback');
  $('#saveSoc', view).onclick = async () => { try { await saveSettings({ threadsAppId: $('#thAppId', view).value.trim(), pinterestAppId: $('#pinAppId', view).value.trim() }); toast('সংরক্ষিত ✓', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  $('#saveFb', view).onclick = async () => { try { await saveSettings({ fbAppId: $('#fbAppId', view).value.trim(), fbConfigId: $('#fbConfigId', view).value.trim() }); toast('Facebook সেটিং সংরক্ষিত ✓', 'ok'); } catch (e) { toast(e.message, 'bad'); } };
  $('#testRun', view).onclick = async () => {
    if (!githubReady()) { toast('আগে GitHub সংযোগ বসান', 'bad'); return; }
    try { await dispatchRun({ dry: true }); toast('টেস্ট রান চালু হয়েছে — ১-২ মিনিট পর "পোস্ট লগ" দেখুন', 'ok'); } catch (e) { toast(e.message, 'bad'); }
  };
}
