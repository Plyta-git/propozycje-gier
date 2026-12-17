// "Przegląd": go through every game, streamer rates 1-5, viewers vote separately.
import { state, save, emit, on, ratingOf, viewerStats } from '../store.js';
import { $, $$, esc, starsHtml, destroyMedia, isNsfw, fmtScore } from '../ui.js';
import { renderPresenter } from '../presenter.js';
import { startVote, endVote } from '../votes.js';
import { mountStarVote } from '../votepanel.js';

let offs = [];
let root;
let shownAppid = null;

export function mount(r) {
  root = r;
  shownAppid = null;
  root.innerHTML = `
    <section class="review">
      <div class="review-nav">
        <button class="btn" id="rv-prev" title="Poprzednia (←)">← Poprzednia</button>
        <div class="rv-dots" id="rv-dots"></div>
        <button class="btn primary" id="rv-next" title="Następna (→)">Następna →</button>
      </div>
      <div id="rv-stage"></div>
      <div class="rating-row">
        <div class="card streamer-rate" id="rv-streamer"></div>
        <div class="card" id="rv-votes"></div>
      </div>
    </section>`;
  $('#rv-prev', root).onclick = () => go(-1);
  $('#rv-next', root).onclick = () => go(1);
  $('#rv-dots', root).onclick = (e) => {
    const d = e.target.closest('[data-i]');
    if (d) { state.review.index = Number(d.dataset.i); save(); render(); }
  };
  $('#rv-streamer', root).onclick = (e) => {
    const st = e.target.closest('[data-star]');
    const g = current();
    if (!g) return;
    if (st) {
      const r = ratingOf(g.appid);
      const v = Number(st.dataset.star);
      r.streamer = r.streamer === v ? null : v;
      save();
      renderStreamer();
      renderDots();
      emit('ratings');
    }
  };
  offs.push(mountStarVote($('#rv-votes', root)));
  offs.push(on('games', () => render()));
  const key = (e) => {
    if (e.target.closest('input,textarea,select')) return;
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  };
  window.addEventListener('keydown', key);
  offs.push(() => window.removeEventListener('keydown', key));
  render();
}

export function unmount() {
  offs.forEach((f) => f());
  offs = [];
  destroyMedia(root);
  endVote();
}

function current() {
  const n = state.games.length;
  if (!n) return null;
  state.review.index = Math.max(0, Math.min(n - 1, state.review.index || 0));
  return state.games[state.review.index];
}

function go(d) {
  const n = state.games.length;
  if (!n) return;
  state.review.index = Math.max(0, Math.min(n - 1, state.review.index + d));
  save();
  render();
}

function render() {
  const g = current();
  const stage = $('#rv-stage', root);
  if (!g) {
    destroyMedia(stage);
    shownAppid = null;
    stage.innerHTML = `<div class="empty"><div class="big">📋</div><p>Brak gier w puli. Dodaj gry w zakładce <a href="#/pula">Pula</a>.</p></div>`;
    $('.rating-row', root).style.display = 'none';
    $('.review-nav', root).style.display = 'none';
    endVote();
    return;
  }
  $('.rating-row', root).style.display = '';
  $('.review-nav', root).style.display = '';
  const key = g.appid + ':' + g.status + ':' + isNsfw(g);
  if (shownAppid !== key) {
    destroyMedia(stage);
    stage.innerHTML = '';
    stage.appendChild(renderPresenter(g));
    shownAppid = key;
  }
  const r = ratingOf(g.appid);
  const initial = {};
  for (const [u, v] of Object.entries(r.votes)) initial[u] = v - 1;
  startVote({
    id: 'review:' + g.appid,
    count: 5,
    initial,
    onVote: (userId, idx) => {
      ratingOf(g.appid).votes[userId] = idx + 1;
      save();
      renderDots();
      emit('ratings');
    },
  });
  $('#rv-prev', root).disabled = state.review.index === 0;
  $('#rv-next', root).disabled = state.review.index >= state.games.length - 1;
  renderStreamer();
  renderDots();
}

function renderStreamer() {
  const g = current();
  if (!g) return;
  const r = ratingOf(g.appid);
  $('#rv-streamer', root).innerHTML = `
    <div class="sr-head">Twoja ocena <small>(kliknij gwiazdkę)</small></div>
    ${starsHtml(r.streamer, { size: 'xl', interactive: true })}
    <div class="sr-val">${r.streamer ? `${r.streamer} / 5` : 'brak oceny'}</div>`;
}

function renderDots() {
  const box = $('#rv-dots', root);
  box.innerHTML = `<span class="rv-pos">${state.review.index + 1} / ${state.games.length}</span>` + state.games.map((g, i) => {
    const r = state.ratings[g.appid];
    const v = viewerStats(g.appid);
    const cls = [i === state.review.index ? 'cur' : '', r?.streamer ? 'rated' : '', v.count ? 'voted' : ''].join(' ');
    return `<button class="dot ${cls}" data-i="${i}" title="${esc(isNsfw(g) ? 'NSFW' : g.data?.name)} · 🎙️ ${fmtScore(r?.streamer)} · 👥 ${fmtScore(v.avg)}">${i + 1}</button>`;
  }).join('');
}
