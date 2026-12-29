// The big category tree (data/categories.json) + a picker: search box and step-by-step selects.
// A chosen topic is stored as an English path string, e.g. "Food & Cooking > Street Food > Fuchka".
import { esc } from './core.js';

let treePromise = null;
let flat = null; // [{path, bn, enPath, text}]

export function loadTree() {
  if (!treePromise) {
    treePromise = fetch('data/categories.json', { cache: 'force-cache' }).then((r) => { if (!r.ok) throw new Error('ক্যাটেগরির তালিকা লোড হয়নি'); return r.json(); }).then((d) => {
      flat = [];
      const walk = (enParts, bnParts, nodes) => nodes.forEach((n) => {
        const en = enParts.concat(n[0]); const bn = bnParts.concat(n[1]);
        flat.push({ en: en.join(' > '), bn: bn.join(' > '), text: `${n[0]} ${n[1]} ${en.join(' ')}`.toLowerCase() });
        if (n[2]) walk(en, bn, n[2]);
      });
      d.main.forEach((m) => { flat.push({ en: m.en, bn: m.bn, text: `${m.en} ${m.bn}`.toLowerCase() }); walk([m.en], [m.bn], m.c); });
      return d;
    });
    treePromise.catch(() => { treePromise = null; });
  }
  return treePromise;
}

// English path -> Bengali path (for showing chips); falls back to the English text
export function pathBn(enPath) {
  if (!flat) return enPath;
  const hit = flat.find((f) => f.en === enPath);
  return hit ? hit.bn : enPath;
}
export const leafOf = (enPath) => String(enPath).split(' > ').pop();

export function pathsSummary(paths, max = 3) {
  const list = (paths || []).map((p) => pathBn(p).split(' > ').pop());
  if (!list.length) return '';
  return list.slice(0, max).join(', ') + (list.length > max ? ` +${list.length - max}` : '');
}

// Renders the picker into `host`. `paths` is the array being edited (mutated in place); onChange() is called after each change.
export async function mountPicker(host, paths, onChange, { max = 8 } = {}) {
  host.innerHTML = '<div class="small muted">ক্যাটেগরির তালিকা লোড হচ্ছে…</div>';
  let tree;
  try { tree = await loadTree(); } catch (e) { host.innerHTML = `<div class="small" style="color:var(--bad)">${esc(e.message)}</div>`; return; }
  const sel = []; // indexes chosen in the step-by-step selects

  const nodesAt = () => {
    let nodes = tree.main.map((m) => [m.en, m.bn, m.c]);
    for (const i of sel) { nodes = (nodes[i] && nodes[i][2]) || []; }
    return nodes;
  };
  const currentPath = () => {
    const en = []; const bn = []; let nodes = tree.main.map((m) => [m.en, m.bn, m.c]);
    for (const i of sel) { const n = nodes[i]; if (!n) break; en.push(n[0]); bn.push(n[1]); nodes = n[2] || []; }
    return { en: en.join(' > '), bn: bn.join(' > ') };
  };
  const add = (en) => {
    if (!en) return;
    if (paths.includes(en)) return;
    if (paths.length >= max) { alert(`সর্বোচ্চ ${max}টা বিষয় বাছা যায়`); return; }
    paths.push(en); onChange(); draw();
  };

  function draw() {
    const levels = [];
    let nodes = tree.main.map((m) => [m.en, m.bn, m.c]);
    const labels = ['মূল ক্যাটেগরি', 'উপ-ক্যাটেগরি', 'আরও নির্দিষ্ট', 'আরও নির্দিষ্ট', 'আরও নির্দিষ্ট', 'আরও নির্দিষ্ট'];
    for (let d = 0; d <= sel.length && nodes && nodes.length; d += 1) {
      levels.push(`<label class="field">${labels[d] || 'আরও নির্দিষ্ট'}<select data-lv="${d}"><option value="">${d === 0 ? '— বাছাই করুন —' : '— (এই স্তরেই থামুন বা আরও নির্দিষ্ট করুন) —'}</option>${nodes.map((n, i) => `<option value="${i}" ${sel[d] === i ? 'selected' : ''}>${esc(n[1])} · ${esc(n[0])}</option>`).join('')}</select></label>`);
      if (sel[d] === undefined) break;
      nodes = (nodes[sel[d]] && nodes[sel[d]][2]) || [];
    }
    const cur = currentPath();
    host.innerHTML = `
      <div class="stack" style="gap:10px">
        <div class="chip-sum" id="cpChips">${paths.length ? paths.map((p, i) => `<span class="badge b-info" style="gap:6px;padding:6px 10px;white-space:normal;text-align:left">${esc(pathBn(p))} <b data-rm="${i}" style="cursor:pointer;padding-left:4px" title="বাদ দিন">✕</b></span>`).join('') : '<span class="small muted">এখনো কোনো বিষয় বাছা হয়নি। নিচে থেকে খুঁজে বা ধাপে ধাপে বাছুন।</span>'}</div>
        <label class="field">খুঁজুন (বাংলা বা ইংরেজি, যেমন: কুকুর, fuchka, cricket)<input type="text" id="cpSearch" placeholder="বিষয়ের নাম লিখুন…" autocomplete="off"></label>
        <div id="cpResults" class="stack" style="gap:4px"></div>
        <div class="small muted">অথবা ধাপে ধাপে বাছুন:</div>
        <div class="form-grid">${levels.join('')}</div>
        <div class="row" style="gap:10px;flex-wrap:wrap"><button type="button" class="btn sm primary" id="cpAdd" ${cur.en ? '' : 'disabled'}>＋ এই বিষয়টা যোগ করুন${cur.bn ? `: ${esc(cur.bn.split(' > ').pop())}` : ''}</button>
        <span class="small muted">একাধিক বিষয় যোগ করলে পোস্টগুলো পালা করে সেই বিষয়গুলোর ওপর হবে (সর্বোচ্চ ${max}টা)।</span></div>
      </div>`;
    host.querySelectorAll('[data-lv]').forEach((s) => {
      s.onchange = () => { const d = +s.dataset.lv; sel.length = d; if (s.value !== '') sel[d] = +s.value; draw(); };
    });
    host.querySelectorAll('[data-rm]').forEach((b) => { b.onclick = () => { paths.splice(+b.dataset.rm, 1); onChange(); draw(); }; });
    host.querySelector('#cpAdd').onclick = () => add(currentPath().en);
    const box = host.querySelector('#cpSearch'); const res = host.querySelector('#cpResults');
    box.oninput = () => {
      const q = box.value.trim().toLowerCase();
      if (q.length < 2) { res.innerHTML = ''; return; }
      const hits = flat.filter((f) => f.text.includes(q)).slice(0, 12);
      res.innerHTML = hits.length ? hits.map((h, i) => `<button type="button" class="btn sm" data-hit="${i}" style="justify-content:flex-start;text-align:left;white-space:normal">${esc(h.bn)}<span class="small muted" style="margin-left:6px">${esc(h.en)}</span></button>`).join('') : '<span class="small muted">কিছু পাওয়া যায়নি</span>';
      res.querySelectorAll('[data-hit]').forEach((b) => { b.onclick = () => add(hits[+b.dataset.hit].en); });
    };
  }
  draw();
}
