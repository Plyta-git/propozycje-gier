// Live chat-vote widgets.
import { on } from './store.js';
import { currentVote, tally, setVoteOpen, clearVotes } from './votes.js';
import { $, esc } from './ui.js';

function controlsHtml(s) {
  return `<div class="vote-ctl">
    <span class="pill ${s.open ? 'live' : 'off'}">${s.open ? '● Głosowanie trwa' : 'Głosowanie wstrzymane'}</span>
    <button class="btn small ghost" data-vote="toggle">${s.open ? 'Wstrzymaj' : 'Wznów'}</button>
    <button class="btn small ghost" data-vote="clear" title="Wyzeruj głosy w tym głosowaniu">Wyzeruj</button>
  </div>`;
}

function bindControls(box) {
  box.addEventListener('click', (e) => {
    const a = e.target.closest('[data-vote]')?.dataset.vote;
    const s = currentVote();
    if (!a || !s) return;
    if (a === 'toggle') setVoteOpen(!s.open);
    if (a === 'clear') clearVotes();
  });
}

/** Duel vote bar: two options side by side. */
export function mountDuelVote(box, labels = ['A', 'B']) {
  bindControls(box);
  const render = () => {
    const s = currentVote();
    if (!s || s.count !== 2) { box.innerHTML = ''; return; }
    const { counts, total } = tally(s);
    const pa = total ? Math.round((counts[0] / total) * 100) : 50;
    const pb = total ? 100 - pa : 50;
    box.innerHTML = `
      <div class="duel-vote">
        <div class="dv-head">
          <div class="dv-token left">Pisz <b>${s.tokens[0]}</b></div>
          <div class="dv-total">${total} ${total === 1 ? 'głos' : total % 10 >= 2 && total % 10 <= 4 && (total % 100 < 10 || total % 100 >= 20) ? 'głosy' : 'głosów'} widzów</div>
          <div class="dv-token right">Pisz <b>${s.tokens[1]}</b></div>
        </div>
        <div class="dv-bar">
          <div class="dv-a" style="width:${pa}%"><span>${total ? pa + '%' : ''} ${total ? `(${counts[0]})` : ''}</span></div>
          <div class="dv-b" style="width:${pb}%"><span>${total ? `(${counts[1]})` : ''} ${total ? pb + '%' : ''}</span></div>
        </div>
        <div class="dv-labels"><span>${esc(labels[0])}</span><span>${esc(labels[1])}</span></div>
        ${controlsHtml(s)}
      </div>`;
  };
  render();
  return on('vote', render);
}

/** Star rating vote: 5 options mapped to ★1..★5. */
export function mountStarVote(box) {
  bindControls(box);
  const render = () => {
    const s = currentVote();
    if (!s || s.count !== 5) { box.innerHTML = ''; return; }
    const { counts, total } = tally(s);
    const avg = total ? counts.reduce((a, c, i) => a + c * (i + 1), 0) / total : null;
    const max = Math.max(1, ...counts);
    box.innerHTML = `
      <div class="star-vote">
        <div class="sv-head">
          <div>Widzowie: pisz <b class="tok">${s.tokens[0]}</b>–<b class="tok">${s.tokens[4]}</b></div>
          <div class="sv-avg">${avg == null ? '—' : avg.toFixed(2)} <small>śr. · ${total} gł.</small></div>
        </div>
        <div class="sv-bars">
          ${counts.map((c, i) => `
            <div class="sv-col">
              <div class="sv-bar-wrap"><div class="sv-bar" style="height:${(c / max) * 100}%"></div></div>
              <div class="sv-n">${c}</div>
              <div class="sv-tok">${s.tokens[i]}</div>
              <div class="sv-star">${'★'.repeat(i + 1)}</div>
            </div>`).join('')}
        </div>
        ${controlsHtml(s)}
      </div>`;
  };
  render();
  return on('vote', render);
}

export { $ };
