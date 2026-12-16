// Media library: upload pictures / videos for a Page into GitHub, see the waiting queue, delete files.
import { $, $$, esc, bn, S, icon, toast, slotCounts, confirmBox } from './core.js';
import { githubReady, listDir, putFile, deleteFile, fileToBase64, textToBase64, shrinkImage } from './github.js';

const IMG_EXT = ['jpg', 'jpeg', 'png', 'webp'];
const VID_EXT = ['mp4', 'mov', 'm4v'];
const MAX_VIDEO_MB = 50;
let currentId = null;
let staged = []; // [{file, kind, caption}]

const baseDir = (id) => (String((S.accounts[id] || {}).mediaDir || '').trim().replace(/^\/+|\/+$/g, '') || `accounts/${id}`);
const extOf = (n) => (n.split('.').pop() || '').toLowerCase();
const mb = (n) => (n / 1048576).toFixed(1);

function safeName(original, ext, n) {
  const d = new Date(); const p = (x) => String(x).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  const stem = original.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24) || 'file';
  return `${stamp}-${String(n).padStart(2, '0')}-${stem}.${ext}`;
}

async function loadLists(id) {
  const dir = baseDir(id);
  const [imgs, vids] = await Promise.all([listDir(`${dir}/images`), listDir(`${dir}/videos`)]);
  return {
    images: imgs.filter((f) => IMG_EXT.includes(extOf(f.name))), videos: vids.filter((f) => VID_EXT.includes(extOf(f.name))),
    sidecars: new Set([...imgs, ...vids].filter((f) => extOf(f.name) === 'txt').map((f) => f.name)),
  };
}

function grid(files, sidecars, kind) {
  if (!files.length) return `<div class="empty small">${kind === 'image' ? 'কোনো ছবি অপেক্ষায় নেই।' : 'কোনো ভিডিও অপেক্ষায় নেই।'}</div>`;
  return `<div class="media-grid">${files.slice(0, 120).map((f, i) => {
    const hasCap = sidecars.has(f.name.replace(/\.[^.]+$/, '.txt'));
    const thumb = kind === 'image' ? `<div class="thumb" style="background-image:url('${esc(f.download_url)}')"></div>` : `<div class="thumb">${icon('video', 38)}</div>`;
    return `<div class="mitem" data-name="${esc(f.name)}" data-sha="${esc(f.sha)}" data-kind="${kind}"><span class="order">${bn(i + 1)}</span>${thumb}
      <div class="meta"><span title="${esc(f.name)}">${esc(f.name.replace(/^\d{8}-\d{6}-\d+-/, ''))}</span>${hasCap ? '<span title="নিজের ক্যাপশন আছে" style="flex:none">✍️</span>' : ''}<button class="icon-btn" style="width:28px;height:28px" data-del aria-label="মুছুন">${icon('trash', 14)}</button></div></div>`;
  }).join('')}</div>${files.length > 120 ? `<div class="small muted" style="margin-top:8px">আরও ${bn(files.length - 120)}টা আছে (প্রথম ১২০টা দেখানো হলো)।</div>` : ''}`;
}

export async function renderMedia(view, routeId) {
  const ids = Object.keys(S.accounts).sort();
  if (!ids.length) {
    view.innerHTML = `<div class="page-head"><div class="grow"><h2>মিডিয়া লাইব্রেরি</h2></div></div><div class="card empty"><div class="big">${icon('image', 30)}</div><h3>আগে একটা Page যোগ করুন</h3><p>ছবি/ভিডিও প্রতিটি Page-এর জন্য আলাদা ফোল্ডারে জমা হয়।</p><a class="btn primary" href="#/pages">${icon('plus', 18)} Page যোগ করুন</a></div>`;
    return;
  }
  const id = routeId && S.accounts[routeId] ? routeId : (currentId && S.accounts[currentId] ? currentId : ids[0]);
  if (currentId !== id) { staged = []; currentId = id; }
  const a = S.accounts[id];
  const need = slotCounts(a.slots);

  const head = `<div class="page-head"><div class="grow"><h2>মিডিয়া লাইব্রেরি</h2><p>এখানে ছবি/ভিডিও দিন — পোস্টার সিরিয়ালে একটা একটা করে পোস্ট করবে, একবার করে।</p></div>
    <label class="field" style="min-width:230px"><select id="mAcct">${ids.map((i) => `<option value="${esc(i)}" ${i === id ? 'selected' : ''}>${esc(S.accounts[i].name || i)}</option>`).join('')}</select></label></div>`;
  if (!githubReady()) {
    view.innerHTML = `${head}<div class="notice warn">${icon('alert', 20)}<div><b>আগে GitHub সংযোগ দরকার।</b> ফাইলগুলো আপনার GitHub repo-তে জমা হয়। <a href="#/settings">সেটিংস পেজে</a> GitHub Token বসান (গাইডের ধাপ ২.৫ দেখুন)।</div></div>`;
    $('#mAcct', view).onchange = (e) => { location.hash = `#/media/${e.target.value}`; };
    return;
  }
  view.innerHTML = `${head}<div id="mBody"><div class="empty"><div class="spinner" style="margin:0 auto 10px"></div>ফাইলের তালিকা আনা হচ্ছে…</div></div>`;
  $('#mAcct', view).onchange = (e) => { location.hash = `#/media/${e.target.value}`; };

  let lists;
  try { lists = await loadLists(id); } catch (err) { $('#mBody', view).innerHTML = `<div class="notice bad">${icon('alert', 20)}<div>${esc(err.message)}</div></div>`; return; }
  if (currentId !== id) return; // user switched page while loading
  const days = (n, per) => (per ? `${bn(Math.floor(n / per))} দিন চলবে` : '—');

  $('#mBody', view).innerHTML = `
    <div class="grid g-3" style="margin-bottom:18px">
      <div class="card stat"><div class="label">অপেক্ষায় ছবি</div><div class="num">${bn(lists.images.length)}</div><div class="sub">দিনে ${bn(need.image)}টা লাগে · ${days(lists.images.length, need.image)}</div></div>
      <div class="card stat"><div class="label">অপেক্ষায় ভিডিও</div><div class="num">${bn(lists.videos.length)}</div><div class="sub">দিনে ${bn(need.video)}টা লাগে · ${days(lists.videos.length, need.video)}</div></div>
      <div class="card stat"><div class="label">ফোল্ডার</div><div class="num" style="font-size:1.05rem;padding-top:8px" class="mono">${esc(baseDir(id))}/</div><div class="sub">GitHub repo-র ভেতরে</div></div></div>
    <div class="card card-pad" style="margin-bottom:18px"><div class="section-title">নতুন ফাইল আপলোড</div>
      <div class="drop" id="drop">${icon('upload', 30)}<div style="font-weight:600;margin-top:6px">ছবি বা ভিডিও এখানে টেনে আনুন, অথবা ক্লিক করে বাছাই করুন</div><div class="small">ছবি: jpg/png/webp (অটো ছোট করা হবে) · ভিডিও: mp4/mov, সর্বোচ্চ ${MAX_VIDEO_MB}MB</div></div>
      <input type="file" id="fileIn" multiple accept="image/*,video/mp4,video/quicktime,video/x-m4v" class="hidden">
      <div id="stage"></div></div>
    <div class="stack-lg"><div class="card"><div class="card-head"><h3 class="grow">ছবি (${bn(lists.images.length)})</h3><span class="small muted">নাম অনুযায়ী ক্রমে পোস্ট হবে</span></div><div class="card-pad" id="gImg">${grid(lists.images, lists.sidecars, 'image')}</div></div>
      <div class="card"><div class="card-head"><h3 class="grow">ভিডিও (${bn(lists.videos.length)})</h3></div><div class="card-pad" id="gVid">${grid(lists.videos, lists.sidecars, 'video')}</div></div></div>`;
  wireMedia(view, id, lists);
  paintStage(view);
}

function paintStage(view) {
  const el = $('#stage', view); if (!el) return;
  if (!staged.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="upl">${staged.map((s, i) => `<div class="it" data-si="${i}"><div class="row"><span class="badge ${s.kind === 'image' ? 'b-info' : 'b-ok'}">${s.kind === 'image' ? 'ছবি' : 'ভিডিও'}</span><span class="grow" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.file.name)} <span class="faint">(${mb(s.file.size)} MB)</span></span><button class="icon-btn" data-unstage aria-label="বাদ">${icon('x', 16)}</button></div>
    <input type="text" data-cap placeholder="এই ফাইলের নিজের ক্যাপশন (ঐচ্ছিক — না দিলে AI/ডিফল্ট ক্যাপশন বসবে)" value="${esc(s.caption)}"><div class="progress hidden"><i></i></div></div>`).join('')}
    <div class="row"><button class="btn primary" id="goUp">${icon('upload', 18)} ${bn(staged.length)}টা ফাইল আপলোড করুন</button><span class="small muted" id="upMsg"></span></div></div>`;
  $$('[data-cap]', el).forEach((inp) => { inp.oninput = () => { staged[+inp.closest('[data-si]').dataset.si].caption = inp.value; }; });
  $$('[data-unstage]', el).forEach((b) => { b.onclick = () => { staged.splice(+b.closest('[data-si]').dataset.si, 1); paintStage(view); }; });
  $('#goUp', el).onclick = () => upload(view);
}

function stageFiles(view, fileList) {
  [...fileList].forEach((file) => {
    const ext = extOf(file.name);
    const kind = IMG_EXT.includes(ext) || /^image\//.test(file.type) ? 'image' : (VID_EXT.includes(ext) || /^video\//.test(file.type) ? 'video' : null);
    if (!kind) { toast(`${file.name}: এই ধরনের ফাইল চলবে না`, 'bad'); return; }
    if (kind === 'video' && file.size > MAX_VIDEO_MB * 1048576) { toast(`${file.name}: ${mb(file.size)}MB — ভিডিও সর্বোচ্চ ${MAX_VIDEO_MB}MB হতে পারবে। ছোট করে (কমপ্রেস করে) দিন।`, 'bad'); return; }
    staged.push({ file, kind, caption: '' });
  });
  paintStage(view);
}

async function upload(view) {
  const id = currentId; const dir = baseDir(id);
  const btn = $('#goUp', view); const msg = $('#upMsg', view); btn.disabled = true;
  let done = 0; let failed = 0;
  for (let i = 0; i < staged.length; i += 1) {
    const s = staged[i]; const row = $$('[data-si]', view)[i]; const bar = $('.progress', row); bar.classList.remove('hidden'); $('i', bar).style.width = '15%';
    try {
      let blob = s.file; let ext = extOf(s.file.name) || (s.kind === 'image' ? 'jpg' : 'mp4');
      if (s.kind === 'image') { blob = await shrinkImage(s.file); if (blob.type === 'image/jpeg') ext = 'jpg'; }
      const name = safeName(s.file.name, ext, i + 1); const folder = s.kind === 'image' ? 'images' : 'videos';
      const b64 = await fileToBase64(blob); $('i', bar).style.width = '45%';
      await putFile(`${dir}/${folder}/${name}`, b64, `Upload ${name}`); $('i', bar).style.width = '85%';
      if (s.caption.trim()) await putFile(`${dir}/${folder}/${name.replace(/\.[^.]+$/, '.txt')}`, textToBase64(s.caption.trim()), `Caption for ${name}`);
      $('i', bar).style.width = '100%'; done += 1; msg.textContent = `${bn(done)}/${bn(staged.length)} হয়েছে…`;
    } catch (err) { failed += 1; toast(`${s.file.name}: ${err.message}`, 'bad'); }
  }
  staged = [];
  toast(failed ? `${bn(done)}টা আপলোড হয়েছে, ${bn(failed)}টা ব্যর্থ` : `${bn(done)}টা ফাইল আপলোড হয়েছে ✓`, failed ? 'bad' : 'ok');
  renderMedia(view, id);
}

function wireMedia(view, id) {
  const drop = $('#drop', view); const input = $('#fileIn', view);
  drop.onclick = () => input.click();
  input.onchange = () => { stageFiles(view, input.files); input.value = ''; };
  ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => stageFiles(view, e.dataTransfer.files));
  $('#mBody', view).addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del]'); if (!del) return;
    const item = del.closest('.mitem'); const name = item.dataset.name; const folder = item.dataset.kind === 'image' ? 'images' : 'videos';
    if (!(await confirmBox(`<b>${esc(name)}</b> মুছে ফেলবেন?`, 'হ্যাঁ, মুছুন'))) return;
    try {
      await deleteFile(`${baseDir(id)}/${folder}/${name}`, item.dataset.sha);
      try { const sc = await listDir(`${baseDir(id)}/${folder}`); const side = sc.find((f) => f.name === name.replace(/\.[^.]+$/, '.txt')); if (side) await deleteFile(`${baseDir(id)}/${folder}/${side.name}`, side.sha); } catch (_) { /* sidecar is optional */ }
      toast('মুছে ফেলা হয়েছে', 'ok'); renderMedia(view, id);
    } catch (err) { toast(err.message, 'bad'); }
  });
}
