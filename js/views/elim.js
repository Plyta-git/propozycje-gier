// "Eliminacje": all games at once, viewers vote for favourites, weakest drop out each round.
import { state, save, on, getGame } from '../store.js';
import { $, esc, gameCardHtml, confirmDialog, toast, openModal, isNsfw } from '../ui.js';
import { selectionHtml, readSelection } from '../select.js';
import { startVote, endVote, currentVote, tally } from '../votes.js';
import { renderPresenter } from '../presenter.js';
import { championHtml } from './tournament.js';

let root, offs = [];

export function mount(r) {
  root = r;
  render();
  root.addEventListener('click', onClick);
  offs.push(on('vote', renderGrid), on('games', () => (state.elim ? renderGrid() : render())));
}

export function unmount() {
  offs.forEach((f) => f());
  offs = [];
  root.removeEventListener('click', onClick);
  endVote();
}

function render() {
  const s = state.elim;
  if (!s) return renderSetup();
  if (s.alive.length <= 1) {
    endVote();
    root.innerHTML = `<section class="elim">
      <div class="toolbar"><h2 class="grow">🔥 Eliminacje</h2><button class="btn ghost" data-act="undo">↶ Cofnij rundę</button><button class="btn ghost danger-text" data-act="reset">Nowe eliminacje</button></div>
      ${championHtml(getGame(s.alive[0]), 'Ostatnia gra na placu boju')}
      ${outHtml(s)}
    </section>`;
    return;
  }
  startVote({
    id: `elim:${s.round}:${s.alive.join(',')}`,
    count: s.alive.length,
    initial: s.votes,
    onVote: () => { s.votes = { ...currentVote().votes }; save(); },
  });
  root.innerHTML = `
    <section class="elim">
      <div class="toolbar">
        <h2 class="grow">🔥 Eliminacje — runda ${s.round}</h2>
        <span class="muted">Zostało: <b>${s.alive.length}</b></span>
        <button class="btn ghost" data-act="undo" ${s.past.length ? '' : 'disabled'}>↶ Cofnij rundę</button>
        <button class="btn ghost danger-text" data-act="reset">Nowe eliminacje</button>
      </div>
      <div class="card elim-bar">
        <div class="elim-info" id="e-info"></div>
        <div class="row">
          <label class="inline">Zaznacz najsłabsze: <input type="number" id="e-k" min="1" max="${s.alive.length - 1}" value="${Math.min(s.alive.length - 1, Math.max(1, Math.floor(s.alive.length / 4)))}"></label>
          <button class="btn ghost" data-act="auto">Zaznacz</button>
          <button class="btn danger" data-act="next">Eliminuj zaznaczone ✕</button>
        </div>
      </div>
      <p class="muted small">Klikaj karty, aby zaznaczyć gry do odpadnięcia (decyzja należy do Ciebie). Podwójne kliknięcie — szczegóły gry.</p>
      <div class="grid elim-grid" id="e-grid"></div>
      ${outHtml(s)}
    </section>`;
  renderGrid();
}

function outHtml(s) {
  if (!s.out.length) return '';
  return `<div class="card out-list"><h3>Odpadły</h3><div class="tags">${s.out.slice().reverse().map((o) => {
    const g = getGame(o.appid);
    return `<span class="tag out">R${o.round}: ${g ? (isNsfw(g) ? '🔞 NSFW' : esc(g.data?.name)) : '?'}</span>`;
  }).join('')}</div></div>`;
}

function renderGrid() {
  const s = state.elim;
  const grid = $('#e-grid', root);
  if (!s || !grid) return;
  const v = currentVote();
  const { counts, total } = v ? tally(v) : { counts: [], total: 0 };
  const max = Math.max(1, ...counts);
  grid.innerHTML = s.alive.map((id, i) => {
    const g = getGame(id);
    if (!g) return '';
    const c = counts[i] || 0;
    return gameCardHtml(g, {
      badge: `<span class="badge-tok">${v ? v.tokens[i] : i + 1}</span>${s.marked.includes(id) ? '<span class="x-mark">✕</span>' : ''}`,
      extra: `<div class="vote-meter"><div style="width:${(c / max) * 100}%"></div><span>${c} gł. ${total ? `(${Math.round((c / total) * 100)}%)` : ''}</span></div>`,
    }).replace('class="gcard', `class="gcard selectable ${s.marked.includes(id) ? 'marked' : ''}`);
  }).join('');
  const info = $('#e-info', root);
  if (info && v) {
    info.innerHTML = `Widzowie: pisz numer gry, którą chcecie <b>zachować</b> (<b class="tok">${v.tokens[0]}</b>–<b class="tok">${v.tokens[v.count - 1]}</b>) · ${total} głosów · <span class="pill ${v.open ? 'live' : 'off'}">${v.open ? '● trwa' : 'wstrzymane'}</span> <button class="btn small ghost" data-act="toggle">${v.open ? 'Wstrzymaj' : 'Wznów'}</button>`;
  }
}

function renderSetup() {
  root.innerHTML = `
    <section class="setup card">
      <h2>🔥 Eliminacje (battle royale)</h2>
      <p class="muted">Wszystkie gry na jednym ekranie z numerami. Widzowie głosują na ulubione, a Ty w każdej rundzie wyrzucasz najsłabsze, aż zostanie jedna. Numery zmieniają się co rundę, żeby stare głosy się nie liczyły.</p>
      ${state.games.length < 2 ? '<p class="warn">Potrzebujesz co najmniej 2 gier w puli.</p>' : `
      <form id="e-form">${selectionHtml()}<button class="btn primary big">Start</button></form>`}
    </section>`;
  const f = $('#e-form', root);
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const ids = readSelection(f);
    if (ids.length < 2) return toast('Za mało gier', 'error');
    state.elim = { alive: ids, out: [], round: 1, marked: [], votes: {}, past: [] };
    save();
    render();
  };
}

let clickTimer = null;
async function onClick(e) {
  const s = state.elim;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'champ-details') return openModal(renderPresenter(getGame(e.target.closest('[data-appid]').dataset.appid)), { wide: true });
  if (!s) return;
  if (act === 'toggle') { const v = currentVote(); if (v) { v.open = !v.open; renderGrid(); } return; }
  if (act === 'reset') {
    if (await confirmDialog('Zakończyć eliminacje?', 'Zakończ')) { state.elim = null; save(); endVote(); render(); }
    return;
  }
  if (act === 'undo') {
    const p = s.past.pop();
    if (p) { Object.assign(s, p, { past: s.past }); save(); endVote(); render(); }
    return;
  }
  if (act === 'auto') {
    const k = Math.max(1, Math.min(s.alive.length - 1, Number($('#e-k', root).value) || 1));
    const v = currentVote();
    const { counts } = v ? tally(v) : { counts: s.alive.map(() => 0) };
    s.marked = s.alive.map((id, i) => ({ id, c: counts[i] || 0, r: Math.random() }))
      .sort((a, b) => a.c - b.c || a.r - b.r).slice(0, k).map((x) => x.id);
    save();
    renderGrid();
    return;
  }
  if (act === 'next') {
    if (!s.marked.length) return toast('Zaznacz gry do eliminacji', 'error');
    if (s.marked.length >= s.alive.length) return toast('Musi zostać przynajmniej jedna gra', 'error');
    s.past.push(JSON.parse(JSON.stringify({ alive: s.alive, out: s.out, round: s.round, marked: [], votes: s.votes })));
    for (const id of s.marked) s.out.push({ appid: id, round: s.round });
    s.alive = s.alive.filter((id) => !s.marked.includes(id));
    s.marked = [];
    s.votes = {};
    s.round++;
    save();
    endVote();
    render();
    return;
  }
  const card = e.target.closest('.gcard.selectable');
  if (card) {
    if (e.detail === 2) {
      clearTimeout(clickTimer);
      openModal(renderPresenter(getGame(card.dataset.appid)), { wide: true });
      return;
    }
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      const id = card.dataset.appid;
      s.marked = s.marked.includes(id) ? s.marked.filter((x) => x !== id) : [...s.marked, id];
      if (s.marked.length >= s.alive.length) s.marked.pop();
      save();
      renderGrid();
    }, 220);
  }
}
