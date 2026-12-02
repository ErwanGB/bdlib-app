// Reusable view fragments.
import { html, hue, volLabel, stars, esc } from './util.js';
import { store, albumTitle } from './store.js';

/** Cover with generated placeholder; real image is lazy-loaded by covers.hydrate(). */
export function cover(album, { title = true } = {}) {
  if (!album) return html`<div class="cover"><div class="ph"></div></div>`;
  const db = store.db;
  const s = db.serie.get(album.series_id);
  const t = album.title || s?.title || '';
  const num = album.volume_label && !/^\d/.test(album.volume_label) ? album.volume_label : (album.volume_number ?? '');
  return html`<div class="cover" data-cover="${album.id}" style="--ph:${hue(album.series_id)}">
    <div class="ph">${title ? html`<b>${s?.title || t}</b>` : ''}<i>${s?.status === 'one_shot' ? '' : num}</i></div>
  </div>`;
}

export function albumRow(album, { showSeries = false, extra = '' } = {}) {
  const db = store.db;
  const s = db.serie.get(album.series_id);
  const t = albumTitle(db, album);
  const sub = [showSeries && album.title ? s?.title : null, volLabel(album), album.location?.cell && `📍 ${album.location.cell === '00' ? 'dessus' : album.location.cell}`]
    .filter(Boolean).join(' · ');
  return html`<a class="row" href="#/album/${album.id}">
    ${cover(album, { title: false })}
    <div class="body">
      <div class="t">${t}</div>
      <div class="s">${sub}${extra}</div>
    </div>
    <div class="end">
      ${stars(album.rating)}
      ${album.loaned_to ? html`<span class="tag accent">Prêté</span>` : ''}
    </div>
  </a>`;
}

export function authorLinks(ids) {
  const db = store.db;
  return ids
    .map((id) => db.author.get(id))
    .filter(Boolean)
    .map((a, i) => html`${i ? ', ' : ''}<a href="#/auteur/${a.id}">${a.name}</a>`);
}

export function bars(items, { max, href } = {}) {
  const m = max ?? Math.max(1, ...items.map((i) => i.value));
  return html`<div class="bars">${items.map((i) => {
    const inner = html`<span class="name">${i.label}</span><span class="track"><span style="width:${(i.value / m) * 100}%"></span></span><span class="val">${i.display ?? i.value}</span>`;
    return i.href ? html`<a class="bar" href="${i.href}">${inner}</a>` : html`<div class="bar">${inner}</div>`;
  })}</div>`;
}

export const empty = (msg) => html`<div class="empty">${msg}</div>`;
export { esc };
