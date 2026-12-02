// Cover images: covers/<album id>.jpg — served locally, or fetched from the private GitHub repo and cached.
import { store } from './store.js';
import * as gh from './github.js';

const CACHE = 'bdlib-covers-v1';
const LS_INDEX = 'bdlib.coverIndex';
const urls = new Map(); // album id -> object/remote URL, or null when absent
let index = null;       // GitHub mode: { 'covers/alb-x.jpg': sha }

try { index = JSON.parse(localStorage.getItem(LS_INDEX)); } catch {}

const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

function pathFor(album) {
  const p = album.cover || album.cover_image;
  if (p) return p.replace(/^\.?\//, '');
  return `covers/${album.id}.jpg`;
}

/** Refresh the list of available covers (GitHub mode). Called after each sync. */
export async function refreshIndex() {
  if (!store.ghReady) return;
  index = await gh.listDir(store.cfg.gh, 'covers');
  localStorage.setItem(LS_INDEX, JSON.stringify(index));
  for (const [id, u] of urls) if (u == null) urls.delete(id); // retry the ones that were missing
}

export function hasCover(album) {
  if (store.cfg.source !== 'github') return null; // unknown
  if (!index) return false;
  return lookup(album) != null;
}

function lookup(album) {
  const p = pathFor(album);
  if (index[p]) return { path: p, sha: index[p] };
  // Accept other extensions for covers/<id>.*
  for (const ext of Object.keys(MIME)) {
    const alt = `covers/${album.id}.${ext}`;
    if (index[alt]) return { path: alt, sha: index[alt] };
  }
  return null;
}

async function resolve(album) {
  if (urls.has(album.id)) return urls.get(album.id);
  let url = null;
  if (store.cfg.source === 'github') {
    const hit = index && lookup(album);
    if (hit) {
      const key = `/cover/${hit.sha}`;
      const cache = 'caches' in self ? await caches.open(CACHE) : null;
      let blob = cache && (await (await cache.match(key))?.blob());
      if (!blob) {
        const ext = hit.path.split('.').pop().toLowerCase();
        blob = await gh.getBlob(store.cfg.gh, hit.sha, MIME[ext] || 'image/jpeg');
        cache?.put(key, new Response(blob));
      }
      url = URL.createObjectURL(blob);
    }
  } else {
    url = new URL(pathFor(album), new URL(store.cfg.coversUrl, location.href)).href;
  }
  urls.set(album.id, url);
  return url;
}

const io = 'IntersectionObserver' in self
  ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { io.unobserve(e.target); load(e.target); }
  }, { rootMargin: '300px' })
  : null;

async function load(el) {
  const album = store.db?.album.get(el.dataset.cover);
  if (!album || el.classList.contains('has-img')) return;
  try {
    const url = await resolve(album);
    if (!url) return;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.onload = () => { el.classList.add('has-img'); fitSmall(el, img); };
    img.onerror = () => { img.remove(); if (store.cfg.source !== 'github') urls.set(album.id, null); };
    img.src = url;
    el.appendChild(img);
  } catch (e) {
    console.warn('cover', album.id, e);
  }
}

/**
 * Never upscale a low-resolution cover: if it has fewer pixels than the frame needs on this screen,
 * show it at its native size, centred on the default frame.
 */
function fitSmall(el, img) {
  const dpr = devicePixelRatio || 1;
  const native = img.naturalWidth / dpr; // CSS px at 1 image pixel per device pixel
  const small = native < el.clientWidth * 0.9 || img.naturalHeight / dpr < el.clientHeight * 0.9;
  el.classList.toggle('small', small);
  img.style.maxWidth = small ? `${native}px` : '';
  img.style.maxHeight = small ? `${img.naturalHeight / dpr}px` : '';
}
addEventListener('resize', () => {
  for (const el of document.querySelectorAll('.cover.has-img')) { const img = el.querySelector('img'); if (img) fitSmall(el, img); }
});

/**
 * Offline mode: download every cover not yet in the cache (GitHub mode).
 * onProgress({ done, total, failed }) is called as it goes. Only one run at a time.
 */
let prefetching = null;
export const prefetchState = { done: 0, total: 0, failed: 0, running: false };
const progressFns = new Set();
const onProgress = (st) => progressFns.forEach((fn) => { try { fn(st); } catch {} });
export function prefetchAll(fn) {
  if (fn) progressFns.add(fn);
  if (prefetching) return prefetching;
  if (store.cfg.source !== 'github' || !store.ghReady || !index || !('caches' in self)) return Promise.resolve(prefetchState);
  prefetching = (async () => {
    const cache = await caches.open(CACHE);
    const cached = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
    const todo = [];
    let have = 0;
    for (const a of store.db?.albums || []) {
      const hit = lookup(a);
      if (!hit) continue;
      if (cached.has(`/cover/${hit.sha}`)) have++; else todo.push(hit);
    }
    Object.assign(prefetchState, { done: have, total: have + todo.length, failed: 0, running: true });
    onProgress(prefetchState);
    const worker = async () => {
      for (let hit; (hit = todo.shift());) {
        try {
          const ext = hit.path.split('.').pop().toLowerCase();
          const blob = await gh.getBlob(store.cfg.gh, hit.sha, MIME[ext] || 'image/jpeg');
          await cache.put(`/cover/${hit.sha}`, new Response(blob));
          prefetchState.done++;
        } catch { prefetchState.failed++; }
        onProgress(prefetchState);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    prefetchState.running = false;
    onProgress(prefetchState);
    prefetching = null;
    return prefetchState;
  })();
  return prefetching;
}

/** Attach lazy cover loading to every [data-cover] element under root. */
export function hydrate(root) {
  for (const el of root.querySelectorAll('[data-cover]')) io ? io.observe(el) : load(el);
}
