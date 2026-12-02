// Entry point: hash router, top bar, sync button, startup.
import { store, onChange } from './store.js';
import { refreshIndex, prefetchAll } from './covers.js';
import { libraryView, seriesView, albumView, authorView } from './views.js';
import { kallaxView, cellView, statsView, settingsView } from './more.js';
import { html, toast, plural, volLabel } from './util.js';

const $view = document.getElementById('view');
const $title = document.getElementById('title');
const $back = document.getElementById('back');
const $sync = document.getElementById('sync');
const $pending = document.getElementById('pending');
const $crumbs = document.getElementById('crumbs');

const routes = [
  [/^#?\/?$/, 'lib', 'Bédéthèque', (r) => libraryView(r)],
  [/^#\/serie\/([^?]+)/, 'lib', '', (r, id) => seriesView(r, id)],
  [/^#\/album\/([^?]+)/, 'lib', '', (r, id) => albumView(r, id)],
  [/^#\/auteur\/([^?]+)/, 'lib', '', (r, id) => authorView(r, id)],
  [/^#\/kallax\/([^?]+)(?:\?a=(.+))?/, 'kallax', '', (r, c, a) => cellView(r, c, a)],
  [/^#\/kallax\/?$/, 'kallax', 'Kallax', (r) => kallaxView(r)],
  [/^#\/stats/, 'stats', 'Statistiques', (r) => statsView(r)],
  [/^#\/reglages/, 'settings', 'Réglages', (r) => settingsView(r)],
];

const scrollPos = {};
let rendering = false;
addEventListener('scroll', () => { if (!rendering) scrollPos[location.hash || '#/'] = scrollY; }, { passive: true });

function render() {
  const hash = location.hash || '#/';
  let match = routes.find(([re]) => re.test(hash));
  if (!match) { location.replace('#/'); return; }
  const [re, tab, title, fn] = match;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  const isRoot = ['#/', '#/kallax', '#/stats', '#/reglages', ''].includes(hash) || hash === '#';
  $back.hidden = isRoot;

  if (!store.db) {
    if (tab === 'settings') { $title.textContent = title; settingsView($view); return; }
    $view.innerHTML = store.busy
      ? html`<div class="empty">Chargement de la collection…</div>`.toString()
      : html`<div class="empty">Aucune donnée.<br><br><a class="btn primary" href="#/reglages">Configurer la source</a></div>`.toString();
    $title.textContent = 'Bédéthèque';
    return;
  }
  rendering = true;
  crumbs(hash);
  const dyn = fn($view, ...hash.match(re).slice(1).map((x) => x && decodeURIComponent(x)));
  $title.textContent = dyn || title || 'Bédéthèque';
  document.title = dyn ? `${dyn} · Bédéthèque` : 'Bédéthèque';
  requestAnimationFrame(() => { scrollTo(0, scrollPos[hash] || 0); rendering = false; });
}

// Back = browser history; falls back to home when the app was opened directly on a detail page.
let navigated = false;
$back.addEventListener('click', () => (navigated ? history.back() : (location.hash = '#/')));
addEventListener('hashchange', () => { navigated = true; render(); });

/** Breadcrumbs: Collection › Série › Album, Kallax › Case. */
function crumbs(hash) {
  const db = store.db;
  const id = (re) => decodeURIComponent(hash.match(re)?.[1] ?? '');
  const home = ['#/', 'Collection'];
  let trail = null;
  if (hash.startsWith('#/album/')) {
    const a = db.album.get(id(/^#\/album\/([^?]+)/));
    const s = a && db.serie.get(a.series_id);
    if (a) trail = [home, [`#/serie/${s?.id}`, s?.title], [null, s?.status === 'one_shot' ? 'One-shot' : volLabel(a)]];
  } else if (hash.startsWith('#/serie/')) {
    trail = [home, [null, db.serie.get(id(/^#\/serie\/([^?]+)/))?.title]];
  } else if (hash.startsWith('#/auteur/')) {
    trail = [home, [null, db.author.get(id(/^#\/auteur\/([^?]+)/))?.name]];
  } else if (hash.startsWith('#/kallax/')) {
    const c = id(/^#\/kallax\/([^?]+)/);
    trail = [['#/kallax', 'Kallax'], [null, c === '00' ? 'Dessus' : `Case ${c}`]];
  }
  $crumbs.hidden = !trail;
  $crumbs.innerHTML = trail ? trail.map(([href, label], i) => html`${i ? html`<span class="sep">›</span>` : ''}${href ? html`<a href="${href}">${label}</a>` : html`<span aria-current="page">${label}</span>`}`).join('') : '';
}

function updateBadge() {
  const n = store.pendingCount();
  $pending.hidden = !n;
  $pending.textContent = n;
  $sync.title = n ? `${plural(n, 'modification')} à synchroniser` : 'Synchroniser';
  $sync.classList.toggle('spinning', store.busy);
}

onChange((why) => {
  updateBadge();
  if (why === 'data' && !location.hash.startsWith('#/reglages')) {
    // Keep typing focus on the library search field.
    const focused = document.activeElement?.id === 'q';
    if (!focused) render();
  }
});

async function sync({ quiet = false } = {}) {
  try {
    const n = store.pendingCount();
    await store.refresh();
    if (store.cfg.source === 'github') { await refreshIndex(); prefetchAll(); } // offline copy of all covers
    if (!quiet) toast(n && store.cfg.source === 'github' ? `${plural(n, 'modification')} envoyée${n > 1 ? 's' : ''} · à jour` : 'Collection à jour');
  } catch (e) {
    console.error(e);
    if (!quiet || !store.db) toast(`Synchro impossible : ${e.message}`, 5000);
    if (!store.db) render();
  }
}
$sync.addEventListener('click', () => sync());

// ---------- start ----------
store.rebuild();
updateBadge();
render();
sync({ quiet: true }); // refresh in the background; cached data shows instantly
addEventListener('online', () => store.pendingCount() && sync({ quiet: true }));

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
