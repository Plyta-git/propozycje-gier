// Shared UI helpers.
import { state, getGame, ratingOf, viewerStats, combinedScore } from './store.js';
import { isNsfwData } from './steam.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function isNsfw(game) {
  if (!game) return false;
  if (game.nsfwOverride != null) return game.nsfwOverride;
  return isNsfwData(game.data, state.settings.nsfwStrict);
}

export function gameName(game) {
  return game?.data?.name || game?.appid || '?';
}

/** Title markup: hidden until hover for NSFW games. */
export function titleHtml(game, cls = '') {
  const name = esc(gameName(game));
  if (isNsfw(game)) {
    return `<span class="nsfw-title ${cls}" title="Najedź, aby zobaczyć tytuł"><span class="nsfw-mask">🔞 Gra NSFW — najedź, aby zobaczyć tytuł</span><span class="nsfw-real">${name}</span></span>`;
  }
  return `<span class="${cls}">${name}</span>`;
}

export function userHtml(u) {
  if (!u) return '';
  const color = u.color && /^#[0-9a-f]{6}$/i.test(u.color) ? u.color : '#b9a3ff';
  return `<b class="user" style="color:${color}">${esc(u.name)}</b>`;
}

export function imageHtml(game, kind = 'capsule') {
  if (isNsfw(game)) return `<div class="img-censored"><span>🔞</span><small>NSFW</small></div>`;
  const d = game.data || {};
  if (d.limited || game.status === 'loading' && !d.header) {
    return `<div class="img-placeholder"><span>${game.status === 'loading' ? '<i class="spinner"></i>' : '🎮'}</span></div>`;
  }
  const src = kind === 'header' ? d.header : d.capsule || d.header;
  return `<img src="${esc(src)}" alt="" loading="lazy" onerror="this.onerror=null;this.src='${esc(d.header || '')}'">`;
}

export function tagsHtml(game, max = 20) {
  if (isNsfw(game)) return '';
  const tags = (game.data?.tags || []).slice(0, max);
  return tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');
}

export function starsHtml(value, { size = '', interactive = false } = {}) {
  let out = `<span class="stars ${size} ${interactive ? 'interactive' : ''}">`;
  for (let i = 1; i <= 5; i++) {
    out += `<span class="star ${value != null && value >= i - 0.25 ? 'on' : value != null && value >= i - 0.75 ? 'half' : ''}" data-star="${i}">★</span>`;
  }
  return out + '</span>';
}

export function fmtScore(v) {
  return v == null ? '—' : (Math.round(v * 100) / 100).toFixed(2).replace(/\.?0+$/, '');
}

export function fmtDate(ts) {
  if (!ts) return '';
  return new Date(ts * 1000).toLocaleDateString('pl-PL', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function timeAgo(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return `${s}s temu`;
  if (s < 3600) return `${Math.round(s / 60)} min temu`;
  return `${Math.round(s / 3600)} h temu`;
}

export function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------- toast ----------
export function toast(msg, type = 'info') {
  const root = $('#toasts');
  const t = el(`<div class="toast ${type}">${msg}</div>`);
  root.appendChild(t);
  setTimeout(() => t.classList.add('out'), 3500);
  setTimeout(() => t.remove(), 4000);
}

// ---------- modal ----------
let modalCleanup = null;
export function openModal(content, { wide = false, onClose } = {}) {
  closeModal();
  const root = $('#modal-root');
  const wrap = el(`<div class="modal-backdrop"><div class="modal ${wide ? 'wide' : ''}"><button class="modal-close" title="Zamknij (Esc)">✕</button><div class="modal-body"></div></div></div>`);
  const body = $('.modal-body', wrap);
  if (typeof content === 'string') body.innerHTML = content; else body.appendChild(content);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) closeModal(); });
  $('.modal-close', wrap).onclick = closeModal;
  root.appendChild(wrap);
  modalCleanup = () => { destroyMedia(wrap); wrap.remove(); onClose?.(); };
  return body;
}
export function closeModal() {
  const c = modalCleanup;
  modalCleanup = null;
  c?.();
}
export function isModalOpen() { return !!modalCleanup; }

export function confirmDialog(text, okLabel = 'Tak') {
  return new Promise((resolve) => {
    const body = openModal(`<div class="confirm"><p>${text}</p><div class="row end"><button class="btn ghost" data-no>Anuluj</button><button class="btn danger" data-yes>${esc(okLabel)}</button></div></div>`, { onClose: () => resolve(false) });
    $('[data-no]', body).onclick = () => closeModal();
    $('[data-yes]', body).onclick = () => { resolve(true); closeModal(); };
  });
}

// ---------- media cleanup ----------
export function destroyMedia(root) {
  if (!root) return;
  for (const v of root.querySelectorAll('video')) {
    try { v.pause(); } catch {}
    if (v._hls) { try { v._hls.destroy(); } catch {} v._hls = null; }
    v.removeAttribute('src');
    try { v.load(); } catch {}
  }
}

// ---------- game card ----------
export function gameCardHtml(game, { actions = '', badge = '', extra = '' } = {}) {
  const nsfw = isNsfw(game);
  const d = game.data || {};
  return `<div class="gcard ${nsfw ? 'nsfw' : ''} ${game.status === 'error' ? 'err' : ''}" data-appid="${esc(game.appid)}">
    <div class="gcard-img">${imageHtml(game)}${badge}</div>
    <div class="gcard-body">
      <div class="gcard-title">${titleHtml(game)}</div>
      <div class="gcard-meta">dodał(a) ${userHtml(game.addedBy)}${d.limited && game.status !== 'loading' ? ' · <span class="muted" title="Brak danych ze Steam — skonfiguruj proxy w ustawieniach">ograniczone dane</span>' : ''}</div>
      <div class="tags small">${tagsHtml(game, 4)}</div>
      ${extra}
    </div>
    ${actions ? `<div class="gcard-actions">${actions}</div>` : ''}
  </div>`;
}

export function scoreSummaryHtml(appid) {
  const r = ratingOf(appid);
  const v = viewerStats(appid);
  const c = combinedScore(appid);
  return `<div class="score-mini">
    <span title="Ocena streamera">🎙️ ${fmtScore(r.streamer)}</span>
    <span title="Średnia widzów">👥 ${fmtScore(v.avg)} <small>(${v.count})</small></span>
    <span title="Wynik łączny">Σ ${fmtScore(c)}</span>
  </div>`;
}

export { getGame };
