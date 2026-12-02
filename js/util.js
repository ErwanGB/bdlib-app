// Small helpers shared by all views.

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Tagged template: escapes interpolations unless wrapped with raw(). Arrays are joined. */
export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => {
    out += render(v) + strings[i + 1];
  });
  return new Raw(out);
}
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
function render(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(render).join('');
  return esc(v);
}

/** Lowercase, strip accents and punctuation — for search. */
export const norm = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Stable muted colour from a string (series id) for placeholder covers & spines. */
export function hue(str) {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const palette = [
    '#8a4b3c', '#3f5f7a', '#6b5a2e', '#2f6b5b', '#7a3e5c', '#4b4f8a', '#8a6a2f', '#5a6b2f',
    '#3c6f8a', '#8a3c3c', '#5c4b7a', '#2f5a3f', '#7a5a3c', '#3c5a6b', '#6b3c6b', '#4b6b6b',
  ];
  return palette[h % palette.length];
}

export const volLabel = (a) =>
  a.volume_label ? (/^\d/.test(a.volume_label) ? `T${a.volume_label}` : a.volume_label) : `T${fmtNum(a.volume_number)}`;

export const fmtNum = (n) => (n == null ? '?' : String(n).replace('.', ','));

const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
/** Partial dates: 1987 | 1987-10 | 1987-10-15 */
export function fmtDate(d) {
  if (!d) return '';
  const [y, m, day] = String(d).split('T')[0].split('-');
  if (!m) return y;
  if (!day) return `${MONTHS[+m - 1]} ${y}`;
  return `${+day} ${MONTHS[+m - 1]} ${y}`;
}

export const today = () => new Date().toISOString().slice(0, 10);

export const plural = (n, one, many = one + 's') => `${n} ${n > 1 ? many : one}`;

const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>';
export const starSvg = raw(STAR);

/** Read-only star display (★★★☆☆). */
export function stars(n) {
  if (!n) return '';
  const r = Math.round(n);
  return html`<span class="stars" title="${n}/5">${'★'.repeat(r)}<span class="off">${'★'.repeat(5 - r)}</span></span>`;
}

export const CHECK = raw('<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>');

export const STATUS = {
  en_cours: 'En cours', terminee: 'Terminée', one_shot: 'One-shot', suspendue: 'Suspendue',
  abandonnee: 'Abandonnée', inconnu: 'Statut inconnu',
};
export const ROLES = {
  scenario: 'Scénario', dessin: 'Dessin', couleurs: 'Couleurs', encrage: 'Encrage', couverture: 'Couverture',
  traduction: 'Traduction', lettrage: 'Lettrage', adaptation: 'Adaptation', autre: 'Autre',
};
export const CONDITION = { neuf: 'Neuf', tres_bon: 'Très bon', bon: 'Bon', moyen: 'Moyen', abime: 'Abîmé' };
export const EDITION = {
  originale: 'Originale', reedition: 'Réédition', integrale: 'Intégrale', luxe: 'Luxe',
  tirage_de_tete: 'Tirage de tête', 'fac-simile': 'Fac-similé', poche: 'Poche', inconnu: 'Inconnue',
};
export const FORMAT = { souple: 'Couverture souple', grand_format: 'Grand format', cartonne: 'Cartonné', coffret: 'Coffret' };
export const label = (map, v) => map[v] ?? (v ? String(v).replace(/_/g, ' ') : '');
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

let toastTimer;
export function toast(msg, ms = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
