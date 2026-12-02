// Data layer: base collection (from source) + local edits overlay + indexes.
import * as gh from './github.js';

const LS = { cfg: 'bdlib.cfg', base: 'bdlib.base', sha: 'bdlib.sha', edits: 'bdlib.edits', synced: 'bdlib.synced' };

/** Only these fields are ever written by the app — everything else belongs to the data agent. */
export const EDITABLE = {
  album: ['rating', 'loaned_to', 'to_check'],
  series: ['rating', 'follow', 'tracked'],
};
const DATA_FILE = 'collection.json';

const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

export const defaultConfig = () => ({
  source: location.hostname.endsWith('github.io') ? 'github' : 'local',
  localUrl: '../collection.json',
  coversUrl: '../',
  gh: { owner: 'ErwanGB', repo: 'bdlib-data', branch: 'main', token: '' },
});

const listeners = new Set();
export const onChange = (fn) => listeners.add(fn);
const emit = (why) => listeners.forEach((fn) => fn(why));

export const store = {
  cfg: { ...defaultConfig(), ...load(LS.cfg, {}) },
  base: load(LS.base, null),
  baseSha: load(LS.sha, null),
  edits: load(LS.edits, {}),
  lastSync: load(LS.synced, null),
  busy: false,
  db: null, // merged + indexed view

  setConfig(patch) {
    this.cfg = { ...this.cfg, ...patch, gh: { ...this.cfg.gh, ...(patch.gh || {}) } };
    save(LS.cfg, this.cfg);
  },
  get ghReady() {
    const g = this.cfg.gh;
    return this.cfg.source === 'github' && g.owner && g.repo && g.token;
  },
  pendingCount() { return Object.keys(this.edits).length; },

  setBase(json, sha = null) {
    this.base = json;
    this.baseSha = sha;
    save(LS.base, json);
    save(LS.sha, sha);
    this.dropNoopEdits();
    this.rebuild();
  },

  /** Record an edit on an album or series. Keys equal to the base value are dropped. */
  edit(id, patch) {
    const e = { ...(this.edits[id] || {}), ...patch };
    this.edits[id] = e;
    this.dropNoopEdits();
    save(LS.edits, this.edits);
    this.rebuild();
    emit('edit');
  },

  dropNoopEdits() {
    if (!this.base) return;
    const byId = baseIndex(this.base);
    for (const [id, patch] of Object.entries(this.edits)) {
      const orig = byId.get(id);
      if (!orig) { delete this.edits[id]; continue; }
      const allowed = EDITABLE[id.startsWith('ser-') ? 'series' : 'album'];
      for (const k of Object.keys(patch)) if (!allowed.includes(k) || same(orig[k], patch[k])) delete patch[k];
      if (!Object.keys(patch).length) delete this.edits[id];
    }
  },

  rebuild() { this.db = this.base ? buildDb(this.base, this.edits) : null; },

  /** Full collection.json with edits applied — what gets exported / pushed. */
  mergedJson(base = this.base, edits = this.edits) {
    const out = structuredClone(base);
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const byId = baseIndex(out);
    let changed = false;
    for (const [id, patch] of Object.entries(edits)) {
      const target = byId.get(id);
      if (!target) continue;
      const kind = id.startsWith('ser-') ? 'series' : 'album';
      for (const k of EDITABLE[kind]) {
        if (!(k in patch)) continue;
        if (patch[k] == null) target[k] = null; else target[k] = patch[k];
        changed = true;
      }
      if (kind === 'album' && 'updated_at' in target) target.updated_at = now;
    }
    if (changed) out.updated_at = now;
    return out;
  },

  // ---------- sources ----------
  async refresh() {
    if (this.busy) return;
    this.busy = true; emit('busy');
    try {
      if (this.cfg.source === 'github') {
        if (!this.ghReady) throw new Error('Synchro GitHub non configurée (Réglages)');
        await this.pushEdits();
        const { sha, text } = await gh.getFile(this.cfg.gh, DATA_FILE);
        this.setBase(JSON.parse(text), sha);
      } else {
        const res = await fetch(this.cfg.localUrl, { cache: 'no-store' });
        if (!res.ok) throw new Error(`Impossible de lire ${this.cfg.localUrl} (${res.status})`);
        this.setBase(await res.json());
      }
      this.lastSync = new Date().toISOString();
      save(LS.synced, this.lastSync);
      emit('data');
    } finally {
      this.busy = false; emit('busy');
    }
  },

  /** Push local edits as one commit; on conflict, re-read latest and re-apply (edits only touch our fields). */
  async pushEdits() {
    if (!this.pendingCount()) return;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { sha, text } = await gh.getFile(this.cfg.gh, DATA_FILE);
      const latest = JSON.parse(text);
      const merged = this.mergedJson(latest, this.edits);
      const n = this.pendingCount();
      try {
        const newSha = await gh.putFile(this.cfg.gh, DATA_FILE, JSON.stringify(merged, null, 2), sha,
          `app: ${n} évaluation${n > 1 ? 's' : ''} depuis le téléphone`);
        this.edits = {};
        save(LS.edits, this.edits);
        this.setBase(merged, newSha);
        return;
      } catch (e) {
        if (!(e instanceof gh.GitHubError) || ![409, 422].includes(e.status)) throw e;
      }
    }
    throw new Error('Conflit persistant avec GitHub, réessayez');
  },

  exportJson() {
    const text = JSON.stringify(this.mergedJson(), null, 2);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = 'collection.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },

  discardEdits() { this.edits = {}; save(LS.edits, {}); this.rebuild(); emit('edit'); },
  resetAll() { Object.values(LS).forEach((k) => k !== LS.cfg && localStorage.removeItem(k)); },
};

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function baseIndex(json) {
  const m = new Map();
  for (const a of json.albums) m.set(a.id, a);
  for (const s of json.series) m.set(s.id, s);
  return m;
}

const volSort = (a, b) =>
  (a.volume_number ?? 9999) - (b.volume_number ?? 9999) || String(a.volume_label ?? '').localeCompare(String(b.volume_label ?? ''));

function buildDb(base, edits) {
  const apply = (o) => (edits[o.id] ? { ...o, ...edits[o.id] } : o);
  const db = {
    authors: base.authors,
    publishers: base.publishers,
    series: base.series.map(apply),
    albums: base.albums.map(apply),
    author: new Map(), publisher: new Map(), serie: new Map(), album: new Map(),
    bySeries: new Map(), byAuthor: new Map(), byCell: new Map(), children: new Map(),
  };
  for (const a of db.authors) db.author.set(a.id, a);
  for (const p of db.publishers) db.publisher.set(p.id, p);
  for (const s of db.series) { db.serie.set(s.id, s); db.bySeries.set(s.id, []); }
  for (const s of db.series) if (s.parent_series_id) {
    if (!db.children.has(s.parent_series_id)) db.children.set(s.parent_series_id, []);
    db.children.get(s.parent_series_id).push(s);
  }
  for (const a of db.albums) {
    db.album.set(a.id, a);
    (db.bySeries.get(a.series_id) ?? db.bySeries.set(a.series_id, []).get(a.series_id)).push(a);
    for (const c of a.credits || []) {
      if (!db.byAuthor.has(c.author_id)) db.byAuthor.set(c.author_id, new Map());
      const m = db.byAuthor.get(c.author_id);
      if (!m.has(a.id)) m.set(a.id, { album: a, roles: [] });
      m.get(a.id).roles.push(c.role);
    }
    const cell = a.location?.cell;
    if (cell) {
      if (!db.byCell.has(cell)) db.byCell.set(cell, []);
      db.byCell.get(cell).push(a);
    }
  }
  for (const list of db.bySeries.values()) list.sort(volSort);
  for (const list of db.byCell.values()) list.sort((x, y) => (x.location.position ?? 999) - (y.location.position ?? 999));
  return db;
}

/** Owned / missing volumes of a series. */
export function seriesProgress(db, s) {
  const albums = (db.bySeries.get(s.id) || []).filter((a) => a.owned !== false);
  const have = new Set();
  const viaIntegrale = new Map(); // volume -> album of a child integrale series that contains it
  let numbered = true;
  for (const a of albums) {
    // `contains` only means volumes on integrales (elsewhere, e.g. US issue ranges, it is ignored).
    if (a.edition === 'integrale' && !containsTarget(db, a)) for (const n of a.contains || []) if (Number.isInteger(n)) have.add(n);
    if (a.volume_label && !/^\d+$/.test(a.volume_label)) {
      // "HS" or a labelled integrale ("Intégrale 1" with contains) don't break the numbering; cycles ("1.1") do.
      if (a.volume_label !== 'HS' && !(a.edition === 'integrale' && a.contains?.length)) numbered = false;
      continue;
    }
    if (Number.isInteger(a.volume_number)) have.add(a.volume_number);
  }
  // Integrales published as a separate child series (Tout Buck Danny → Buck Danny) count for the parent.
  for (const c of db.children.get(s.id) || []) {
    for (const a of db.bySeries.get(c.id) || []) {
      if (a.owned === false || containsTarget(db, a) !== s.id) continue;
      for (const n of a.contains || []) if (Number.isInteger(n)) { have.add(n); viaIntegrale.set(n, a); }
    }
  }
  const published = s.volumes_published ?? null;
  let missing = [];
  let inferred = false;
  if (published) {
    for (let i = 1; i <= published; i++) if (!have.has(i)) missing.push(i);
  } else if (numbered && have.size) {
    const max = Math.max(...have);
    for (let i = 1; i < max; i++) if (!have.has(i)) missing.push(i);
    inferred = true;
  }
  // Rules: a finished series with every volume is no longer tracked; follow needs an unfinished, tracked series.
  const finished = s.status === 'terminee';
  const complete = finished && !!published && missing.length === 0;
  const tracked = s.tracked !== false && !complete; // absent = traquée
  const follow = !!s.follow && !finished && tracked;
  return {
    owned: albums.length, have, viaIntegrale, published, inferred, complete, tracked, follow,
    missing: tracked ? missing : [],
    trackedLock: complete ? 'Série terminée et complète' : null,
    followLock: finished ? 'Série terminée' : !tracked ? 'Série non traquée' : null,
  };
}

/** Title of volume n of a series: from an album of that series, else series.volume_titles. */
export function volumeTitle(db, seriesId, n) {
  const a = (db.bySeries.get(seriesId) || []).find((x) => x.volume_number === n && !x.volume_label && x.title);
  return a?.title ?? db.serie.get(seriesId)?.volume_titles?.[String(n)] ?? null;
}

/** Series whose volumes `album.contains` refers to, when it is not the album's own series. */
export function containsTarget(db, album) {
  if (!album.contains?.length || album.edition !== 'integrale') return null;
  return db.serie.get(album.series_id)?.parent_series_id || null;
}

export const albumTitle = (db, a) => a.title || db.serie.get(a.series_id)?.title || a.id;
