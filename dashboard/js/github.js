// Talks to GitHub straight from the dashboard: upload/list/delete pictures & videos, and start the poster by hand.
import { S } from './core.js';

export const WORKFLOW_FILE = 'autoposter.yml';

export function githubReady() {
  const g = S.settings || {};
  return !!(g.githubToken && g.githubOwner && g.githubRepo);
}
const cfg = () => {
  const g = S.settings || {};
  if (!githubReady()) throw new Error('GitHub সেটিং বসানো নেই। বাম মেনুর "সেটিংস" পেজে গিয়ে বসান।');
  return { owner: g.githubOwner.trim(), repo: g.githubRepo.trim(), branch: (g.githubBranch || 'main').trim(), token: g.githubToken.trim() };
};

async function api(path, { method = 'GET', body, allow404 = false } = {}) {
  const c = cfg();
  const res = await fetch(`https://api.github.com/repos/${c.owner}/${c.repo}${path}`, {
    method,
    headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 404 && allow404) return null;
  if (res.status === 204) return {};
  let data = {};
  try { data = await res.json(); } catch (_) { /* empty body */ }
  if (!res.ok) {
    const hint = res.status === 401 ? ' — GitHub Token ভুল বা মেয়াদ শেষ।'
      : res.status === 403 ? ' — Token-এর অনুমতি কম (Contents ও Actions: Read and write লাগবে) অথবা GitHub সীমা ছুঁয়েছে।'
        : res.status === 404 ? ' — Repo-র নাম/মালিক ভুল, অথবা Token এই repo-তে অনুমতি পায়নি।' : '';
    throw new Error(`GitHub ত্রুটি ${res.status}: ${data.message || ''}${hint}`);
  }
  return data;
}

export async function verifyRepo() {
  const c = cfg();
  const repo = await api('');
  return { name: repo.full_name, private: repo.private, branch: c.branch, canPush: !!(repo.permissions && repo.permissions.push) };
}

export async function listDir(path) {
  const c = cfg();
  const data = await api(`/contents/${encodeURI(path)}?ref=${encodeURIComponent(c.branch)}`, { allow404: true });
  if (!data || !Array.isArray(data)) return [];
  return data.filter((f) => f.type === 'file' && f.name !== '.gitkeep').sort((a, b) => a.name.localeCompare(b.name));
}

export async function putFile(path, base64, message) {
  const c = cfg();
  return api(`/contents/${encodeURI(path)}`, { method: 'PUT', body: { message, content: base64, branch: c.branch } });
}

export async function deleteFile(path, sha) {
  const c = cfg();
  return api(`/contents/${encodeURI(path)}`, { method: 'DELETE', body: { message: `Delete ${path}`, sha, branch: c.branch } });
}

export async function dispatchRun({ account = '', slot = '', dry = true }) {
  const c = cfg();
  await api(`/actions/workflows/${WORKFLOW_FILE}/dispatches`, { method: 'POST', body: { ref: c.branch, inputs: { account, slot, dry_run: dry ? 'true' : 'false' } } });
  return `https://github.com/${c.owner}/${c.repo}/actions/workflows/${WORKFLOW_FILE}`;
}

// ---- file reading helpers -----------------------------------------------------------------
export function fileToBase64(blobOrFile) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    r.readAsDataURL(blobOrFile);
  });
}
export function textToBase64(text) {
  const bytes = new TextEncoder().encode(text); let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
// Shrinks big phone photos (max 1600px, JPEG) so uploads are quick. Falls back to the original file.
export async function shrinkImage(file) {
  try {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale); canvas.height = Math.round(bmp.height * scale);
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.9));
    return blob && blob.size < file.size ? blob : file;
  } catch (_) { return file; }
}
