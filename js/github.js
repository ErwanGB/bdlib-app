// Minimal GitHub REST client (contents + git trees/blobs). No dependencies.
const API = 'https://api.github.com';

export class GitHubError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function call(cfg, path, { method = 'GET', accept = 'application/vnd.github+json', body } = {}) {
  const res = await fetch(API + path, {
    method,
    cache: 'no-store',
    headers: {
      Accept: accept,
      Authorization: `Bearer ${cfg.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try { msg = (await res.json()).message || msg; } catch {}
    const hints = {
      401: 'Jeton invalide ou expiré',
      403: 'Accès refusé (droits du jeton ou limite d’API)',
      404: 'Dépôt ou fichier introuvable (vérifiez le nom et les droits du jeton)',
    };
    throw new GitHubError(res.status, hints[res.status] ? `${hints[res.status]} — ${msg}` : msg);
  }
  return res;
}

const repoPath = (cfg) => `/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
const filePath = (p) => p.split('/').map(encodeURIComponent).join('/');

function b64ToText(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
function textToB64(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Returns { sha, text } of a file on the configured branch. */
export async function getFile(cfg, path) {
  const url = `${repoPath(cfg)}/contents/${filePath(path)}?ref=${encodeURIComponent(cfg.branch || 'main')}`;
  const meta = await (await call(cfg, url)).json();
  if (meta.content && meta.encoding === 'base64') return { sha: meta.sha, text: b64ToText(meta.content) };
  // Files > 1 MB: content is omitted, ask for the raw media type instead.
  const rawText = await (await call(cfg, url, { accept: 'application/vnd.github.raw' })).text();
  return { sha: meta.sha, text: rawText };
}

/** Writes a file; throws GitHubError 409/422 if `sha` is not the current one. Returns the new blob sha. */
export async function putFile(cfg, path, text, sha, message) {
  const res = await call(cfg, `${repoPath(cfg)}/contents/${filePath(path)}`, {
    method: 'PUT',
    body: { message, content: textToB64(text), sha, branch: cfg.branch || 'main' },
  });
  return (await res.json()).content.sha;
}

/** Map of path -> blob sha for every file under `dir/` (one request for the whole repo). */
export async function listDir(cfg, dir) {
  const res = await call(cfg, `${repoPath(cfg)}/git/trees/${encodeURIComponent(cfg.branch || 'main')}?recursive=1`);
  const { tree } = await res.json();
  const out = {};
  for (const e of tree) if (e.type === 'blob' && e.path.startsWith(dir + '/')) out[e.path] = e.sha;
  return out;
}

export async function getBlob(cfg, sha, type = 'image/jpeg') {
  const res = await call(cfg, `${repoPath(cfg)}/git/blobs/${sha}`, { accept: 'application/vnd.github.raw' });
  return new Blob([await res.arrayBuffer()], { type });
}

export async function checkRepo(cfg) {
  const r = await (await call(cfg, repoPath(cfg))).json();
  return { private: r.private, defaultBranch: r.default_branch, canPush: !!r.permissions?.push };
}
