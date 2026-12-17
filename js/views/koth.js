// "Król wzgórza": the current champion defends against each challenger in turn.
import { state, save, getGame, on } from '../store.js';
import { $, esc, titleHtml, imageHtml, confirmDialog, toast, openModal } from '../ui.js';
import { selectionHtml, readSelection, orderGames, seedingSelect } from '../select.js';
import { mountDuel } from '../duel.js';
import { renderPresenter } from '../presenter.js';
import { championHtml } from './tournament.js';

let root, cleanupDuel = null, offs = [];

export function mount(r) {
  root = r;
  render();
  root.addEventListener('click', onClick);
  offs.push(on('games', () => { if (!state.koth) render(); }));
}

export function unmount() {
  cleanupDuel?.();
  cleanupDuel = null;
  offs.forEach((f) => f());
  offs = [];
  root.removeEventListener('click', onClick);
}

function render() {
  cleanupDuel?.();
  cleanupDuel = null;
  const k = state.koth;
  if (!k) return renderSetup();
  const done = !k.queue.length;
  root.innerHTML = `
    <section class="koth">
      <div class="toolbar">
        <h2 class="grow">👑 Król wzgórza</h2>
        <span class="muted">Pozostało pretendentów: <b>${k.queue.length}</b></span>
        <button class="btn ghost" data-act="undo" ${k.history.length ? '' : 'disabled'}>↶ Cofnij</button>
        <button class="btn ghost danger-text" data-act="reset">Nowa rozgrywka</button>
      </div>
      <div id="k-stage"></div>
      <div class="koth-lists">
        <div class="card"><h3>Kolejka pretendentów</h3><ol class="mini-list">${k.queue.map((id) => `<li>${mini(id)}</li>`).join('') || '<li class="muted">pusto</li>'}</ol></div>
        <div class="card"><h3>Historia pojedynków</h3><ol class="mini-list">${k.history.slice().reverse().map((h) => `<li>${mini(h.winner)} <span class="muted">pokonuje</span> ${mini(h.winner === h.a ? h.b : h.a)}</li>`).join('') || '<li class="muted">brak</li>'}</ol></div>
      </div>
    </section>`;
  const stage = $('#k-stage', root);
  if (done) {
    stage.innerHTML = championHtml(getGame(k.champion), `Król wzgórza · ${k.wins[k.champion] || 0} wygranych z rzędu`);
    return;
  }
  const challenger = k.queue[0];
  cleanupDuel = mountDuel(stage, {
    a: k.champion,
    b: challenger,
    voteId: `koth:${k.history.length}:${k.champion}:${challenger}`,
    votes: k.votes,
    header: `👑 Obrońca tytułu (seria: ${k.wins[k.champion] || 0}) kontra pretendent`,
    onVotes: (v) => { k.votes = v; save(); },
    onPick: (winner) => {
      k.history.push({ a: k.champion, b: challenger, winner, prevChampion: k.champion, prevWins: { ...k.wins } });
      k.queue.shift();
      if (winner !== k.champion) k.wins[winner] = 0;
      k.wins[winner] = (k.wins[winner] || 0) + 1;
      k.champion = winner;
      k.votes = {};
      save();
      render();
      if (!k.queue.length) toast('👑 Mamy króla wzgórza!', 'ok');
    },
  });
}

function mini(id) {
  const g = getGame(id);
  return g ? `<span class="mini-game"><span class="b-thumb">${imageHtml(g)}</span>${titleHtml(g)}</span>` : '?';
}

function renderSetup() {
  root.innerHTML = `
    <section class="setup card">
      <h2>👑 Król wzgórza</h2>
      <p class="muted">Pierwsza gra zostaje królem. Każda kolejna rzuca mu wyzwanie — zwycięzca zostaje na tronie, przegrany odpada. Na końcu zostaje jeden król.</p>
      ${state.games.length < 2 ? '<p class="warn">Potrzebujesz co najmniej 2 gier w puli.</p>' : `
      <form id="k-form">
        ${selectionHtml({ extra: seedingSelect('order', 'Kolejność') })}
        <button class="btn primary big">Start</button>
      </form>`}
    </section>`;
  const f = $('#k-form', root);
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const ids = orderGames(readSelection(f), f.order.value);
    if (ids.length < 2) return toast('Za mało gier', 'error');
    state.koth = { champion: ids[0], queue: ids.slice(1), wins: { [ids[0]]: 0 }, history: [], votes: {} };
    save();
    render();
  };
}

async function onClick(e) {
  const act = e.target.closest('[data-act]')?.dataset.act;
  const k = state.koth;
  if (act === 'champ-details') return openModal(renderPresenter(getGame(e.target.closest('[data-appid]').dataset.appid)), { wide: true });
  if (!k) return;
  if (act === 'undo') {
    const h = k.history.pop();
    if (!h) return;
    k.queue.unshift(h.b);
    k.champion = h.prevChampion;
    k.wins = h.prevWins;
    k.votes = {};
    save();
    render();
  }
  if (act === 'reset' && await confirmDialog('Zakończyć tę rozgrywkę?', 'Zakończ')) {
    state.koth = null;
    save();
    render();
  }
}
void esc;
