// Collection, series, album and author screens.
import { html, norm, volLabel, fmtDate, fmtNum, plural, cap, label, toast, starSvg,
  STATUS, ROLES, CONDITION, EDITION, FORMAT } from './util.js';
import { store, seriesProgress, albumTitle, containsTarget, volumeTitle } from './store.js';
import { cover, albumRow, authorLinks, empty } from './components.js';
import { hydrate } from './covers.js';

// ======================= Library =======================
const lib = Object.assign(
  { q: '', filter: 'all', genre: '', sort: 'title' },
  JSON.parse(sessionStorage.getItem('bdlib.lib') || '{}'),
);
const saveLib = () => sessionStorage.setItem('bdlib.lib', JSON.stringify(lib));

const FILTERS = [
  ['all', 'Tout'], ['en_cours', 'En cours'], ['terminee', 'Terminées'], ['incomplete', 'Incomplètes'],
  ['follow', 'Suivies'], ['untracked', 'Non traquées'], ['one_shot', 'One-shots'], ['comics', 'Comics'],
];
const SORTS = [['title', 'Titre'], ['count', 'Nb d’albums'], ['rating', 'Note'], ['recent', 'Ajout récent']];

function seriesSearchText(db, s) {
  if (s._q) return s._q;
  const authors = new Set(s.main_author_ids || []);
  for (const a of db.bySeries.get(s.id) || []) for (const c of a.credits || []) authors.add(c.author_id);
  const names = [...authors].flatMap((id) => {
    const a = db.author.get(id);
    return a ? [a.name, a.real_name, ...(a.aliases || [])] : [];
  });
  return (s._q = norm([s.title, s.original_title, s.universe, ...names, ...(s.genres || [])].join(' ')));
}

export function libraryView(root) {
  const db = store.db;
  const genres = [...new Set(db.series.flatMap((s) => s.genres || []))].sort();
  root.innerHTML = html`
    <label class="search">
      <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
      <input type="search" id="q" placeholder="Série, album, auteur, ISBN…" value="${lib.q}" autocomplete="off">
    </label>
    <div class="chips" id="filters">
      ${FILTERS.map(([k, l]) => html`<button class="chip ${lib.filter === k ? 'on' : ''}" data-f="${k}">${l}</button>`)}
    </div>
    <div class="toolbar">
      <span class="muted small" id="count"></span>
      <span>
        <select id="genre" aria-label="Genre">
          <option value="">Tous genres</option>
          ${genres.map((g) => html`<option value="${g}" ${lib.genre === g ? 'selected' : ''}>${cap(g)}</option>`)}
        </select>
        <select id="sort" aria-label="Tri">
          ${SORTS.map(([k, l]) => html`<option value="${k}" ${lib.sort === k ? 'selected' : ''}>${l}</option>`)}
        </select>
      </span>
    </div>
    <div id="results"></div>`.toString();

  const results = root.querySelector('#results');
  const draw = () => {
    saveLib();
    drawResults(results, root.querySelector('#count'));
    hydrate(results);
  };
  let t;
  root.querySelector('#q').addEventListener('input', (e) => { lib.q = e.target.value; clearTimeout(t); t = setTimeout(draw, 120); });
  root.querySelector('#filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-f]');
    if (!b) return;
    lib.filter = b.dataset.f;
    root.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
    draw();
  });
  root.querySelector('#genre').addEventListener('change', (e) => { lib.genre = e.target.value; draw(); });
  root.querySelector('#sort').addEventListener('change', (e) => { lib.sort = e.target.value; draw(); });
  draw();
}

function drawResults(el, countEl) {
  const db = store.db;
  const q = norm(lib.q);
  const words = q ? q.split(' ') : [];
  const matches = (text) => words.every((w) => text.includes(w));

  let list = db.series.filter((s) => (db.bySeries.get(s.id) || []).length);
  const prog = new Map(list.map((s) => [s.id, seriesProgress(db, s)]));
  const f = lib.filter;
  list = list.filter((s) => {
    const p = prog.get(s.id);
    if (f === 'en_cours' || f === 'terminee' || f === 'one_shot') return s.status === f;
    if (f === 'incomplete') return p.missing.length > 0;
    if (f === 'untracked') return !p.tracked;
    if (f === 'follow') return p.follow;
    if (f === 'comics') return s.category === 'comics';
    return true;
  });
  if (lib.genre) list = list.filter((s) => (s.genres || []).includes(lib.genre));
  if (words.length) list = list.filter((s) => matches(seriesSearchText(db, s)));

  const latest = (s) => Math.max(...(db.bySeries.get(s.id) || []).map((a) => Date.parse(a.created_at) || 0));
  const avg = (s) => s.rating ?? mean((db.bySeries.get(s.id) || []).map((a) => a.rating).filter(Boolean)) ?? 0;
  const byTitle = (a, b) => a.title.localeCompare(b.title, 'fr', { sensitivity: 'base', ignorePunctuation: true });
  const sorters = {
    title: byTitle,
    count: (a, b) => prog.get(b.id).owned - prog.get(a.id).owned || byTitle(a, b),
    rating: (a, b) => avg(b) - avg(a) || byTitle(a, b),
    recent: (a, b) => latest(b) - latest(a) || byTitle(a, b),
  };
  list.sort(sorters[lib.sort] || byTitle);

  // Album-level matches (title, ISBN) that are not already covered by a series hit.
  let albums = [];
  if (words.length) {
    const shown = new Set(list.map((s) => s.id));
    albums = db.albums.filter((a) => !shown.has(a.series_id) && matches(norm(`${a.title ?? ''} ${a.isbn ?? ''}`))).slice(0, 40);
  }

  const nAlb = list.reduce((n, s) => n + prog.get(s.id).owned, 0);
  countEl.textContent = `${plural(list.length, 'série')} · ${plural(nAlb, 'album')}`;

  el.innerHTML = html`
    ${list.length ? html`<div class="grid">${list.map((s) => seriesTile(s, prog.get(s.id)))}</div>` : ''}
    ${albums.length ? html`<h2>Albums <span class="count">${albums.length}</span></h2><div class="list">${albums.map((a) => albumRow(a, { showSeries: true }))}</div>` : ''}
    ${!list.length && !albums.length ? empty('Aucun résultat') : ''}`.toString();
}

function seriesTile(s, p) {
  const first = (store.db.bySeries.get(s.id) || [])[0];
  const sub = s.status === 'one_shot' ? 'One-shot'
    : p.published ? `${p.owned} / ${p.published} albums` : plural(p.owned, 'album');
  return html`<a class="tile" href="#/serie/${s.id}">
    <div class="stack ${p.owned > 1 ? 'multi' : ''}">
      ${p.missing.length && !p.inferred ? html`<span class="ribbon">−${p.missing.length}</span>` : ''}
      ${cover(first)}
    </div>
    <h3>${s.title}</h3>
    <p>${sub}</p>
  </a>`;
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// ======================= Series =======================
export function seriesView(root, id) {
  const db = store.db;
  const s = db.serie.get(id);
  if (!s) { root.innerHTML = empty('Série introuvable').toString(); return; }
  const albums = db.bySeries.get(id) || [];
  const p = seriesProgress(db, s);
  const pub = db.publisher.get(s.publisher_id);
  const parent = s.parent_series_id && db.serie.get(s.parent_series_id);
  const children = db.children.get(id) || [];
  const pct = p.published ? Math.min(100, (p.have.size / p.published) * 100) : null;

  root.innerHTML = html`
    <section class="hero">
      ${cover(albums[0])}
      <div class="meta">
        <div class="kicker">${[cap(s.category), ...(s.genres || []).map(cap)].join(' · ')}</div>
        <h2>${s.title}</h2>
        ${s.original_title ? html`<p class="line"><i>${s.original_title}</i></p>` : ''}
        ${s.main_author_ids?.length ? html`<p class="line">${authorLinks(s.main_author_ids)}</p>` : ''}
        <p class="line">${pub?.name}</p>
        <div class="tags">
          <span class="tag ${s.status === 'en_cours' ? 'accent' : s.status === 'terminee' ? 'ok' : ''}">${STATUS[s.status] || s.status}</span>
          ${s.universe ? html`<span class="tag">${s.universe}</span>` : ''}
        </div>
        ${pct != null ? html`<div class="progress"><span style="width:${pct}%"></span></div>
          <div class="small muted">${p.have.size} / ${p.published} tomes possédés</div>`
          : html`<p class="small muted">${plural(p.owned, 'album')} possédé${p.owned > 1 ? 's' : ''}</p>`}
      </div>
    </section>

    <div class="card" style="margin-top:16px">
      <div class="switch-row"><span>Note de la série</span>${rateWidget(s.rating, 'series-rate')}</div>
      <div class="switch-row"><span>Traquée<br><span class="small muted">Signaler les tomes manquants</span></span>
        <label class="switch"><input type="checkbox" id="tracked" ${p.tracked ? 'checked' : ''} ${p.trackedLock ? 'disabled' : ''}><span></span></label></div>
      ${p.trackedLock ? html`<p class="small muted lock">${p.trackedLock}</p>` : ''}
      <div class="switch-row"><span>Suivre les nouveautés</span>
        <label class="switch"><input type="checkbox" id="follow" ${p.follow ? 'checked' : ''} ${p.followLock ? 'disabled' : ''}><span></span></label></div>
      ${p.followLock ? html`<p class="small muted lock">${p.followLock}</p>` : ''}
    </div>

    ${p.missing.length ? html`<h2>${p.inferred ? 'Trous dans la numérotation' : 'Tomes manquants'} <span class="count">${p.missing.length}</span></h2>
      <div class="tags">${p.missing.map((n) => { const t = volumeTitle(db, s.id, n); return html`<span class="tag accent">T${n}${t ? ` · ${t}` : ''}</span>`; })}</div>
      ${p.inferred ? html`<p class="small muted">Nombre de tomes parus inconnu : seuls les numéros absents avant le dernier possédé sont listés.</p>` : ''}` : ''}

    ${parent || children.length ? html`<h2>Univers</h2><div class="tags">
      ${parent ? html`<a class="tag" href="#/serie/${parent.id}">↖ ${parent.title}</a>` : ''}
      ${children.map((c) => html`<a class="tag" href="#/serie/${c.id}">${c.title}</a>`)}</div>` : ''}

    ${p.viaIntegrale.size ? html`<p class="small muted" style="margin-top:14px">📚 ${plural(p.viaIntegrale.size, 'tome')} possédé${p.viaIntegrale.size > 1 ? 's' : ''} via les intégrales :
      ${[...new Set(p.viaIntegrale.values())].map((a, i) => html`${i ? ' · ' : ''}<a href="#/album/${a.id}" style="text-decoration:underline">${db.serie.get(a.series_id)?.title} ${volLabel(a)}</a>`)}</p>` : ''}
    ${s.notes ? html`<p class="small muted" style="margin-top:14px">📝 ${s.notes}</p>` : ''}

    <h2>Albums <span class="count">${albums.length}</span></h2>
    <div class="list">${albums.map((a) => albumRow(a))}</div>`.toString();

  bindRate(root.querySelector('#series-rate'), (v) => store.edit(id, { rating: v }));
  root.querySelector('#follow').addEventListener('change', (e) => store.edit(id, { follow: e.target.checked }));
  root.querySelector('#tracked').addEventListener('change', (e) => {
    // Unticking "traquée" also switches off "suivre les nouveautés".
    store.edit(id, e.target.checked ? { tracked: true } : { tracked: false, follow: false });
    toast(e.target.checked ? 'Série traquée' : 'Série non traquée : plus de tomes manquants signalés');
    seriesView(root, id);
  });
  hydrate(root);
  return s.title;
}

// ======================= Album =======================
export function albumView(root, id) {
  const db = store.db;
  const a = db.album.get(id);
  if (!a) { root.innerHTML = empty('Album introuvable').toString(); return; }
  const s = db.serie.get(a.series_id);
  const siblings = db.bySeries.get(a.series_id) || [];
  const i = siblings.indexOf(a);
  const prev = siblings[i - 1], next = siblings[i + 1];
  const pub = db.publisher.get(a.publisher_id);
  const loc = a.location;

  const roles = new Map();
  for (const c of a.credits || []) {
    if (!roles.has(c.role)) roles.set(c.role, []);
    roles.get(c.role).push(c.author_id);
  }
  const facts = [
    ...[...roles].map(([r, ids]) => [ROLES[r] || cap(r), authorLinks(ids)]),
    ['Éditeur', [pub?.name, a.imprint].filter(Boolean).join(' · ')],
    ['Édition', label(EDITION, a.edition)],
    ['Format', label(FORMAT, a.format)],
    ['Parution', fmtDate(a.publication_date)],
    ['1re édition', fmtDate(a.first_publication_date)],
    ['ISBN', a.isbn],
    ['État', label(CONDITION, a.condition)],
    ['Dédicacé', a.signed ? 'Oui ✍️' : ''],
    ['Acquis', [fmtDate(a.acquisition_date), a.acquisition_price != null ? `${fmtNum(a.acquisition_price)} €` : '', a.acquisition_source].filter(Boolean).join(' · ')],
    ['Rangement', loc?.cell ? html`<a href="#/kallax/${loc.cell}?a=${a.id}">${loc.cell === '00' ? 'Dessus du Kallax' : `Case ${loc.cell}`}${loc.position ? `, rang ${loc.position}` : ''}</a>` : ''],
    ['Couverture', [a.cover_reissue ? 'de réédition' : '', { openlibrary: 'Open Library', editeur: 'site éditeur' }[a.cover_source] ?? a.cover_source].filter(Boolean).join(' · ')],
    ['Tags', (a.tags || []).join(', ')],
    ['Remarque', a.notes],
  ].filter(([, v]) => v && (!Array.isArray(v) || v.length));

  root.innerHTML = html`
    <section class="hero">
      ${cover(a)}
      <div class="meta">
        <a class="kicker" href="#/serie/${s?.id}">${s?.title} ›</a>
        <h2>${albumTitle(db, a)}</h2>
        <p class="line">${s?.status === 'one_shot' ? 'One-shot' : volLabel(a)}${a.owned === false ? ' · Liste d’envies' : ''}</p>
        ${a.loaned_to ? html`<div class="tags" style="margin-top:8px"><span class="tag accent">Prêté à ${a.loaned_to}</span></div>` : ''}
        ${containsList(db, a)}
      </div>
    </section>

    <h2>Mon avis</h2>
    <div class="card">
      <div class="field" style="margin-top:0"><label>Note</label>${rateWidget(a.rating, 'album-rate', true)}</div>
      <div class="field"><label for="loan">Prêté à</label>
        <input type="text" id="loan" placeholder="Personne" value="${a.loaned_to || ''}"></div>
    </div>

    <div class="card flag-card ${a.to_check ? 'on' : ''}" id="flag-card">
      <div class="switch-row"><span>Signaler un problème<br><span class="small muted" id="flag-state">${a.to_check ? 'Signalé : DataCurator le traitera' : 'Aucun problème (info manquante, mauvaise couverture…)'}</span></span>
        <label class="switch flag"><input type="checkbox" id="to-check" ${a.to_check ? 'checked' : ''}><span></span></label></div>
    </div>

    <h2>Fiche</h2>
    <div class="card"><dl class="facts">${facts.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl></div>

    <nav class="pager">
      ${prev ? html`<a href="#/album/${prev.id}"><span>‹ ${volLabel(prev)}</span><b>${albumTitle(db, prev)}</b></a>` : html`<span></span>`}
      ${next ? html`<a class="next" href="#/album/${next.id}"><span>${volLabel(next)} ›</span><b>${albumTitle(db, next)}</b></a>` : html`<span></span>`}
    </nav>`.toString();

  bindRate(root.querySelector('#album-rate'), (v) => store.edit(id, { rating: v }));
  root.querySelector('#loan').addEventListener('change', (e) => store.edit(id, { loaned_to: e.target.value.trim() || null }));
  root.querySelector('#to-check').addEventListener('change', (e) => {
    // Untick → null: cancels a pending flag without touching the file, or clears a synced one.
    store.edit(id, { to_check: e.target.checked || null });
    root.querySelector('#flag-card').classList.toggle('on', e.target.checked);
    root.querySelector('#flag-state').textContent = e.target.checked ? 'Signalé : DataCurator le traitera' : 'Aucun problème (info manquante, mauvaise couverture…)';
    toast(e.target.checked ? 'Album signalé à DataCurator' : 'Signalement retiré');
  });
  hydrate(root);
  return s?.title;
}

/** Volumes held in an integrale, with titles when known, shown next to the cover. */
function containsList(db, a) {
  if (a.edition !== 'integrale' || !a.contains?.length) return '';
  const sid = containsTarget(db, a) || a.series_id;
  const tgt = db.serie.get(sid);
  return html`<div class="contains">
    <div class="small muted">Contient${sid !== a.series_id ? html` · <a href="#/serie/${sid}">${tgt?.title} ›</a>` : ''}</div>
    <ol>${a.contains.map((n) => {
      const own = (db.bySeries.get(sid) || []).find((x) => x.volume_number === n && !x.volume_label);
      const t = volumeTitle(db, sid, n);
      const inner = html`<span class="vol">T${n}</span><span>${t || html`<span class="muted">Titre inconnu</span>`}</span>`;
      return html`<li>${own ? html`<a href="#/album/${own.id}">${inner}</a>` : inner}</li>`;
    })}</ol>
  </div>`;
}

function rateWidget(value, id, big = false) {
  return html`<div class="rate" id="${id}" ${big ? '' : 'style="transform:scale(.8);transform-origin:right"'} role="radiogroup" aria-label="Note">
    ${[1, 2, 3, 4, 5].map((n) => html`<button type="button" data-v="${n}" class="${value >= n ? 'on' : ''}" aria-label="${n} sur 5">${starSvg}</button>`)}
  </div>`;
}
function bindRate(el, onSet) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-v]');
    if (!b) return;
    const v = +b.dataset.v;
    const current = el.querySelectorAll('.on').length;
    const next = v === current ? null : v; // tap the same star again to clear
    el.querySelectorAll('button').forEach((x) => x.classList.toggle('on', next != null && +x.dataset.v <= next));
    onSet(next);
    toast(next ? `Noté ${next}/5` : 'Note effacée', 1400);
  });
}

// ======================= Author =======================
export function authorView(root, id) {
  const db = store.db;
  const au = db.author.get(id);
  if (!au) { root.innerHTML = empty('Auteur introuvable').toString(); return; }
  const entries = [...(db.byAuthor.get(id)?.values() || [])];
  const bySeries = new Map();
  for (const e of entries) {
    if (!bySeries.has(e.album.series_id)) bySeries.set(e.album.series_id, []);
    bySeries.get(e.album.series_id).push(e);
  }
  const groups = [...bySeries].map(([sid, es]) => ({ s: db.serie.get(sid), es }))
    .sort((x, y) => y.es.length - x.es.length || x.s.title.localeCompare(y.s.title, 'fr'));
  const rated = entries.map((e) => e.album.rating).filter(Boolean);
  const years = au.birth_year ? `${au.birth_year}–${au.death_year ?? ''}` : '';
  const flag = au.nationality ? String.fromCodePoint(...[...au.nationality.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0))) : '';

  root.innerHTML = html`
    <section>
      <div class="kicker" style="color:var(--accent);font-weight:700;font-size:12px;text-transform:uppercase;letter-spacing:.04em">Auteur</div>
      <h2 style="font-size:24px;margin:4px 0">${au.name} ${flag}</h2>
      ${au.real_name ? html`<p class="muted" style="margin:2px 0">Nom civil : ${au.real_name}</p>` : ''}
      ${au.aliases?.length ? html`<p class="muted small" style="margin:2px 0">Aussi : ${au.aliases.join(', ')}</p>` : ''}
      ${years ? html`<p class="muted small" style="margin:2px 0">${years}</p>` : ''}
      ${au.notes ? html`<p class="muted small">${au.notes}</p>` : ''}
    </section>
    <div class="kpis" style="margin-top:14px">
      <div class="kpi"><b>${entries.length}</b><span>albums</span></div>
      <div class="kpi"><b>${groups.length}</b><span>séries</span></div>
      <div class="kpi"><b>${rated.length ? (mean(rated)).toFixed(1).replace('.', ',') : '–'}</b><span>note moyenne</span></div>
    </div>
    ${groups.map(({ s, es }) => html`
      <h2><a href="#/serie/${s.id}">${s.title}</a> <span class="count">${[...new Set(es.flatMap((e) => e.roles))].map((r) => ROLES[r] || r).join(', ')}</span></h2>
      <div class="list">${es.map((e) => albumRow(e.album))}</div>`)}`.toString();
  hydrate(root);
  return au.name;
}
