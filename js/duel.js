// 1v1 duel screen used by the tournament and king-of-the-hill modes.
import { state, getGame } from './store.js';
import { $, esc, el, isNsfw, gameName, titleHtml, userHtml, tagsHtml, imageHtml, destroyMedia, openModal, scoreSummaryHtml } from './ui.js';
import { renderPresenter, attachVideo } from './presenter.js';
import { startVote, endVote, currentVote, tally } from './votes.js';
import { mountDuelVote } from './votepanel.js';

function sideHtml(g, side) {
  const d = g.data || {};
  const nsfw = isNsfw(g);
  const t = d.trailers?.[0];
  const media = nsfw || d.limited
    ? imageHtml(g, 'header')
    : t?.micro || t?.hls
      ? `<video muted loop playsinline poster="${esc(t.poster || d.header)}"></video>`
      : `<img src="${esc(d.header)}" alt="">`;
  return `<div class="duel-side ${side}" data-appid="${esc(g.appid)}">
    <div class="duel-media">${media}</div>
    <div class="duel-info">
      <h3>${titleHtml(g)}</h3>
      <div class="muted">dodał(a) ${userHtml(g.addedBy)}</div>
      ${nsfw ? '' : `${d.reviews ? `<div class="mini-rev">${esc(d.reviews.label)} · ${d.reviews.percent}%</div>` : ''}
      <div class="tags small">${tagsHtml(g, 8)}</div>
      ${d.shortDesc ? `<p class="duel-desc">${esc(d.shortDesc)}</p>` : ''}`}
      ${scoreSummaryHtml(g.appid)}
      <div class="duel-btns">
        <button class="btn ghost" data-act="details">Szczegóły i trailer</button>
        <button class="btn primary win-btn" data-act="pick">🏆 Wybieram tę</button>
      </div>
    </div>
  </div>`;
}

/**
 * @param {HTMLElement} box
 * @param {{a:string,b:string,voteId:string,votes:object,onVotes:(votes)=>void,onPick:(appid)=>void,header?:string}} o
 * @returns cleanup fn
 */
export function mountDuel(box, o) {
  const A = getGame(o.a), B = getGame(o.b);
  box.innerHTML = `
    <div class="duel">
      ${o.header ? `<div class="duel-header">${o.header}</div>` : ''}
      <div class="duel-sides">
        ${sideHtml(A, 'left')}
        <div class="vs">VS</div>
        ${sideHtml(B, 'right')}
      </div>
      <div class="duel-vote-box card"></div>
      <p class="muted center small">Głosy widzów to podgląd — ostateczną decyzję podejmujesz Ty.</p>
    </div>`;
  for (const side of box.querySelectorAll('.duel-side')) {
    const v = side.querySelector('video');
    const g = getGame(side.dataset.appid);
    if (v) {
      const t = g.data.trailers[0];
      attachVideo(v, t.micro ? { micro: t.micro } : t, { autoplay: true, muted: true, loop: true });
    }
  }
  startVote({
    id: o.voteId,
    count: 2,
    initial: o.votes || {},
    onVote: () => o.onVotes?.({ ...currentVote().votes }),
  });
  const offVote = mountDuelVote($('.duel-vote-box', box), [gameLabel(A), gameLabel(B)]);
  const click = (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const side = e.target.closest('.duel-side');
    if (!act || !side) return;
    if (act === 'details') openModal(renderPresenter(getGame(side.dataset.appid)), { wide: true });
    if (act === 'pick') {
      const s = currentVote();
      if (s) o.onVotes?.({ ...s.votes });
      o.onPick(side.dataset.appid);
    }
  };
  box.addEventListener('click', click);
  return () => {
    box.removeEventListener('click', click);
    offVote();
    destroyMedia(box);
    endVote(o.voteId);
  };
}

function gameLabel(g) {
  return isNsfw(g) ? '🔞 NSFW' : gameName(g);
}

export function voteSummary(votes) {
  const c = [0, 0];
  for (const v of Object.values(votes || {})) c[v]++;
  return c;
}

export { tally, el };
