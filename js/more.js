// Kallax, statistics and settings screens.
import { html, hue, volLabel, plural, cap, toast } from './util.js';
import { store, seriesProgress, albumTitle, defaultConfig } from './store.js';
import { albumRow, bars, empty } from './components.js';
import { hydrate, refreshIndex, prefetchAll, prefetchState } from './covers.js';
import * as gh from './github.js';

const ROWS = ['A', 'B', 'C', 'D'];
const COLS = [1, 2, 3, 4];
const TOP = '00';

// ======================= Kallax =======================
export function kallaxView(root) {
  const db = store.db;
  const cellHtml = (c) => {
    const list = db.byCell.get(c) || [];
    return html`<a class="cell" href="#/kallax/${c}" aria-label="Case ${c}, ${list.length} albums">
      <span class="lbl">${c}</span><span class="n">${list.length || ''}</span>
      ${list.map((a) => html`<span class="spine" style="--ph:${hue(a.series_id)};height:${a.format === 'grand_format' ? 74 : 62}%"></span>`)}
    </a>`;
  };
  const top = db.byCell.get(TOP) || [];
  const placed = db.albums.filter((a) => a.location?.cell).length;
  const unplaced = db.albums.filter((a) => a.owned !== false && !a.location?.cell);

  root.innerHTML = html`
    <div class="kallax-wrap">
      <a class="kallax-top" href="#/kallax/${TOP}" aria-label="Dessus du meuble">
        ${top.map((a) => html`<span class="spine" style="--ph:${hue(a.series_id)};height:${18 + (a.id.length % 3) * 5}px;max-width:none;width:44px;border-radius:2px"></span>`)}
        ${top.length ? html`<span class="small muted" style="margin-left:6px">Dessus · ${top.length}</span>` : ''}
      </a>
      <div class="kallax">${ROWS.flatMap((r) => COLS.map((c) => cellHtml(r + c)))}</div>
      <div class="legend"><span>${plural(placed, 'album')} rangé${placed > 1 ? 's' : ''}</span><span>Touchez une case</span></div>
    </div>
    ${unplaced.length ? html`<h2>Non rangés <span class="count">${unplaced.length}</span></h2>
      <div class="list">${unplaced.map((a) => albumRow(a, { showSeries: true }))}</div>` : ''}`.toString();
  hydrate(root);
}

export function cellView(root, cell, highlight) {
  const db = store.db;
  const list = db.byCell.get(cell) || [];
  const name = cell === TOP ? 'Dessus du Kallax' : `Case ${cell}`;
  // Group consecutive albums of the same series for a compact summary.
  const runs = [];
  for (const a of list) {
    const last = runs.at(-1);
    if (last && last.sid === a.series_id) last.items.push(a); else runs.push({ sid: a.series_id, items: [a] });
  }
  root.innerHTML = html`
    <div class="chips" style="margin-bottom:6px">
      ${[TOP, ...ROWS.flatMap((r) => COLS.map((c) => r + c))].map((c) =>
        html`<a class="chip ${c === cell ? 'on' : ''}" href="#/kallax/${c}" style="display:grid;place-items:center">${c === TOP ? 'Dessus' : c}</a>`)}
    </div>
    ${list.length ? html`
      <div class="shelf" id="shelf">${list.map((a) => html`<a href="#/album/${a.id}" class="${a.id === highlight ? 'hl' : ''} ${a.format === 'grand_format' ? 'tall' : ''}"
          style="--ph:${hue(a.series_id)}" title="${albumTitle(db, a)}">${shortSeries(db.serie.get(a.series_id)?.title)} ${db.serie.get(a.series_id)?.status === 'one_shot' ? '' : volLabel(a)}</a>`)}</div>
      <p class="small muted">${runs.map((r) => `${db.serie.get(r.sid)?.title} (${r.items.length})`).join(' · ')}</p>
      <h2>${name} <span class="count">${list.length}</span></h2>
      <div class="list">${list.map((a) => albumRow(a, { showSeries: true, extra: a.location?.position ? ` · rang ${a.location.position}` : '' }))}</div>`
      : empty('Case vide')}`.toString();
  root.querySelector('.chip.on')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  root.querySelector('.shelf .hl')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  hydrate(root);
  return name;
}
const shortSeries = (t = '') => (t.length > 22 ? t.slice(0, 21) + '…' : t);

// ======================= Stats =======================
export function statsView(root) {
  const db = store.db;
  const owned = db.albums.filter((a) => a.owned !== false);
  const rated = owned.filter((a) => a.rating);
  const loaned = owned.filter((a) => a.loaned_to);
  const activeSeries = db.series.filter((s) => (db.bySeries.get(s.id) || []).length);
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const fmtAvg = (x) => (x == null ? '' : `★ ${x.toFixed(1).replace('.', ',')}`);

  // Favourite authors: album count, weighted by rating when available (unrated counts as 3/5).
  const authors = [...db.byAuthor].map(([id, m]) => {
    const albums = [...m.values()].map((e) => e.album).filter((a) => a.owned !== false);
    const r = albums.map((a) => a.rating).filter(Boolean);
    return { id, n: albums.length, avg: avg(r), score: albums.reduce((s, a) => s + (a.rating ?? 3) / 3, 0) };
  }).filter((x) => x.n).sort((a, b) => b.score - a.score || b.n - a.n).slice(0, 12);

  const series = activeSeries.map((s) => {
    const albums = db.bySeries.get(s.id);
    const r = albums.map((a) => a.rating).filter(Boolean);
    const rating = s.rating ?? avg(r);
    return { s, n: albums.length, rating, score: albums.length * ((rating ?? 3) / 3) };
  }).sort((a, b) => b.score - a.score).slice(0, 12);

  const count = (keyFn) => {
    const m = new Map();
    for (const a of owned) for (const k of [].concat(keyFn(a) ?? [])) m.set(k, (m.get(k) || 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  };
  const genres = count((a) => db.serie.get(a.series_id)?.genres || []);
  const publishers = count((a) => a.publisher_id ?? db.serie.get(a.series_id)?.publisher_id ?? '—').slice(0, 10);

  const missing = activeSeries.map((s) => ({ s, p: seriesProgress(db, s) }))
    .filter((x) => x.p.missing.length).sort((a, b) => a.p.inferred - b.p.inferred || b.p.missing.length - a.p.missing.length);
  const watch = db.series.filter((s) => seriesProgress(db, s).follow);

  root.innerHTML = html`
    <div class="kpis">
      <div class="kpi"><b>${owned.length}</b><span>albums</span></div>
      <div class="kpi"><b>${activeSeries.length}</b><span>séries</span></div>
      <div class="kpi"><b>${db.byAuthor.size}</b><span>auteurs</span></div>
      <div class="kpi"><b>${rated.length ? fmtAvg(avg(rated.map((a) => a.rating))).slice(2) : '–'}</b><span>note moyenne · ${rated.length} notés</span></div>
    </div>
    ${!rated.length ? html`<p class="small muted" style="margin:10px 2px 0">Notez vos albums pour affiner les classements : sans note, chaque album compte pour 3/5.</p>` : ''}

    <div class="two-col">
      <section>
        <h2>Auteurs préférés</h2>
        ${bars(authors.map((x) => ({ label: db.author.get(x.id)?.name ?? x.id, value: x.n, display: `${x.n}${x.avg ? ' · ' + fmtAvg(x.avg) : ''}`, href: `#/auteur/${x.id}` })))}
      </section>
      <section>
        <h2>Séries préférées</h2>
        ${bars(series.map((x) => ({ label: x.s.title, value: x.n, display: `${x.n}${x.rating ? ' · ' + fmtAvg(x.rating) : ''}`, href: `#/serie/${x.s.id}` })))}
      </section>
      <section>
        <h2>Genres</h2>
        ${bars(genres.map(([g, n]) => ({ label: cap(g), value: n })))}
      </section>
      <section>
        <h2>Éditeurs</h2>
        ${bars(publishers.map(([id, n]) => ({ label: db.publisher.get(id)?.name ?? 'Inconnu', value: n })))}
      </section>
    </div>

    <h2>Tomes manquants <span class="count">${missing.reduce((n, x) => n + x.p.missing.length, 0)}</span></h2>
    ${missing.length ? html`<div class="list">${missing.map(({ s, p }) => html`
      <a class="row" href="#/serie/${s.id}"><div class="body">
        <div class="t">${s.title}</div>
        <div class="s">${p.missing.map((n) => `T${n}`).join(', ')}${p.inferred ? ' · trous de numérotation' : ` · sur ${p.published} parus`}</div>
      </div><span class="vol">${p.missing.length}</span></a>`)}</div>` : empty('Aucun tome manquant détecté')}

    <h2>Séries suivies <span class="count">${watch.length}</span></h2>
    ${watch.length ? html`<div class="tags">${watch.map((s) => html`<a class="tag accent" href="#/serie/${s.id}">${s.title}${s.next_release ? ` · ${s.next_release}` : ''}</a>`)}</div>`
      : html`<p class="small muted">Activez « Suivre les nouveautés » sur une série pour la voir ici.</p>`}

    ${loaned.length ? html`<h2>Prêts <span class="count">${loaned.length}</span></h2>
      <div class="list">${loaned.map((a) => albumRow(a, { showSeries: true, extra: ` · ${a.loaned_to}` }))}</div>` : ''}`.toString();
  hydrate(root);
}

// ======================= Settings =======================
export function settingsView(root) {
  const c = store.cfg;
  const g = c.gh;
  const n = store.pendingCount();
  const last = store.lastSync ? new Date(store.lastSync).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'jamais';
  const meta = store.base ? `${plural(store.base.albums.length, 'album')} · base du ${new Date(store.base.updated_at).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' })}` : 'aucune donnée';

  root.innerHTML = html`
    <h2>Données</h2>
    <div class="card">
      <p style="margin:0">${meta}</p>
      <p class="small muted" style="margin:4px 0 0">Dernière synchro : ${last}</p>
      <p class="small" style="margin:8px 0 0">${n ? html`<b>${plural(n, 'modification')} en attente</b> (notes, prêts, suivi)` : 'Aucune modification en attente.'}</p>
      <div class="btn-row">
        <button class="btn primary" id="sync-now">Synchroniser</button>
        <button class="btn" id="export">Exporter le JSON</button>
        ${n ? html`<button class="btn danger" id="discard">Annuler les modifs</button>` : ''}
      </div>
    </div>

    ${c.source === 'github' ? html`<h2>Hors ligne</h2>
    <div class="card">
      <p style="margin:0" id="offline-state">Couvertures sur l’appareil : …</p>
      <p class="small muted" style="margin:4px 0 0">Les données et toutes les couvertures sont gardées sur le téléphone : l’appli marche sans réseau. Les nouvelles couvertures se téléchargent à chaque synchro.</p>
      <div class="btn-row"><button class="btn" id="prefetch">Tout télécharger</button></div>
    </div>` : ''}

    <h2>Source</h2>
    <div class="card">
      <div class="chips" style="margin:0;padding:0">
        <button class="chip ${c.source === 'local' ? 'on' : ''}" data-src="local">Fichier local</button>
        <button class="chip ${c.source === 'github' ? 'on' : ''}" data-src="github">GitHub (privé)</button>
      </div>
      <form id="local-f" ${c.source === 'local' ? '' : 'hidden'}>
        <div class="field"><label for="lu">URL de collection.json</label><input id="lu" value="${c.localUrl}"></div>
        <div class="field"><label for="cu">Dossier racine des couvertures</label><input id="cu" value="${c.coversUrl}"></div>
        <p class="small muted">Mode développement : servez le dossier du projet (<span class="code">python3 -m http.server</span>) et ouvrez <span class="code">/app/</span>. Les modifications restent dans le navigateur ; exportez le JSON pour les récupérer.</p>
        <div class="btn-row"><button class="btn primary">Enregistrer</button></div>
      </form>
      <form id="gh-f" ${c.source === 'github' ? '' : 'hidden'} autocomplete="off">
        <div class="field"><label for="go">Propriétaire</label><input id="go" value="${g.owner}" placeholder="ex. ErwanGB" autocapitalize="off"></div>
        <div class="field"><label for="gr">Dépôt</label><input id="gr" value="${g.repo}" placeholder="ex. bdlib-data" autocapitalize="off"></div>
        <div class="field"><label for="gb">Branche</label><input id="gb" value="${g.branch}" autocapitalize="off"></div>
        <div class="field"><label for="gt">Jeton d’accès (fine-grained)</label><input id="gt" type="password" value="${g.token}" placeholder="github_pat_…"></div>
        <p class="small muted">Jeton limité à ce seul dépôt, permission <b>Contents : Read and write</b>. Il reste stocké uniquement sur cet appareil.</p>
        <p class="small" id="gh-status"></p>
        <div class="btn-row">
          <button class="btn primary">Enregistrer</button>
          <button class="btn" type="button" id="test">Tester la connexion</button>
        </div>
      </form>
    </div>

    <h2>Appareil</h2>
    <div class="card">
      <p class="small muted" style="margin:0">Vide le cache local (données et couvertures). Les modifications non synchronisées sont perdues.</p>
      <div class="btn-row"><button class="btn danger" id="reset">Réinitialiser le cache</button></div>
    </div>
    <p class="small muted" style="text-align:center;margin-top:24px">Bédéthèque · format ${store.base?.schema_version ?? '?'}</p>`.toString();

  const $ = (s) => root.querySelector(s);
  root.querySelectorAll('[data-src]').forEach((b) => b.addEventListener('click', () => {
    root.querySelectorAll('[data-src]').forEach((x) => x.classList.toggle('on', x === b));
    $('#local-f').hidden = b.dataset.src !== 'local';
    $('#gh-f').hidden = b.dataset.src !== 'github';
  }));
  const ghForm = () => ({ owner: $('#go').value.trim(), repo: $('#gr').value.trim(), branch: $('#gb').value.trim() || 'main', token: $('#gt').value.trim() });

  $('#local-f').addEventListener('submit', (e) => {
    e.preventDefault();
    store.setConfig({ source: 'local', localUrl: $('#lu').value.trim() || defaultConfig().localUrl, coversUrl: $('#cu').value.trim() || defaultConfig().coversUrl });
    resync('Source locale enregistrée');
  });
  $('#gh-f').addEventListener('submit', (e) => {
    e.preventDefault();
    store.setConfig({ source: 'github', gh: ghForm() });
    resync('GitHub enregistré');
  });
  $('#test').addEventListener('click', async () => {
    const st = $('#gh-status');
    st.textContent = 'Test en cours…';
    try {
      const r = await gh.checkRepo(ghForm());
      st.innerHTML = html`✅ Connexion OK — dépôt <b>${r.private ? 'privé 🔒' : 'PUBLIC ⚠️'}</b>, ${r.canPush ? 'écriture autorisée' : 'lecture seule ⚠️'}, branche par défaut <span class="code">${r.defaultBranch}</span>`.toString();
    } catch (err) {
      st.textContent = `❌ ${err.message}`;
    }
  });
  $('#sync-now').addEventListener('click', () => resync());
  const showOffline = (s) => {
    const el = $('#offline-state');
    if (!el) return;
    el.textContent = s.total
      ? `Couvertures sur l’appareil : ${s.done} / ${s.total}${s.running ? ' — téléchargement…' : s.done === s.total ? ' ✅' : ''}${s.failed ? ` (${s.failed} échecs)` : ''}`
      : 'Couvertures sur l’appareil : synchronisez d’abord.';
  };
  if ($('#prefetch')) {
    showOffline(prefetchState);
    prefetchAll(showOffline); // also reports progress of a run already started
    $('#prefetch').addEventListener('click', () => prefetchAll(showOffline));
  }
  $('#export').addEventListener('click', () => store.exportJson());
  $('#discard')?.addEventListener('click', () => {
    if (confirm(`Annuler ${plural(n, 'modification')} non synchronisée${n > 1 ? 's' : ''} ?`)) { store.discardEdits(); settingsView(root); }
  });
  $('#reset').addEventListener('click', async () => {
    if (!confirm('Vider le cache local ?')) return;
    store.resetAll();
    localStorage.removeItem('bdlib.coverIndex');
    if ('caches' in self) await caches.delete('bdlib-covers-v1');
    location.reload();
  });

  async function resync(msg) {
    try {
      await store.refresh();
      if (store.cfg.source === 'github') await refreshIndex();
      toast(msg ? `${msg} · synchronisé` : 'Synchronisé');
    } catch (err) {
      toast(`Erreur : ${err.message}`, 5000);
    }
    settingsView(root);
  }
}
