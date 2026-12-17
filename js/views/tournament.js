// "Turniej": single-elimination bracket, viewers vote, streamer decides.
import { state, save, on, getGame } from '../store.js';
import { $, esc, titleHtml, imageHtml, confirmDialog, toast, destroyMedia, openModal } from '../ui.js';
import { selectionHtml, readSelection, orderGames, seedingSelect } from '../select.js';
import { mountDuel, voteSummary } from '../duel.js';
import { renderPresenter } from '../presenter.js';

let root, cleanupDuel = null, offs = [];

function seedOrder(size) {
  let s = [1];
  while (s.length < size) { const n = s.length * 2 + 1; s = s.flatMap((x) => [x, n - x]); }
  return s;
}

export function createBracket(ids) {
  let size = 1;
  while (size < ids.length) size *= 2;
  const slots = seedOrder(size).map((seed) => ids[seed - 1] || null);
  const rounds = [];
  const first = [];
  for (let i = 0; i < size; i += 2) first.push({ a: slots[i], b: slots[i + 1], winner: null, votes: {}, bye: false });
  rounds.push(first);
  for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, winner: null, votes: {} })));
  for (const m of first) if (!m.a || !m.b) { m.winner = m.a || m.b; m.bye = true; }
  const t = { rounds, history: [], focus: null };
  propagate(t);
  return t;
}

function propagate(t) {
  for (let r = 0; r < t.rounds.length - 1; r++) {
    t.rounds[r].forEach((m, i) => {
      const next = t.rounds[r + 1][i >> 1];
      const slot = i % 2 ? 'b' : 'a';
      if (next[slot] !== m.winner) {
        next[slot] = m.winner || null;
        if (next.winner && next.winner !== next.a && next.winner !== next.b) next.winner = null;
      }
    });
  }
  const last = t.rounds[t.rounds.length - 1][0];
  t.champion = last.winner || null;
}

function roundName(r, total) {
  const left = total - r;
  if (left === 1) return 'Finał';
  if (left === 2) return 'Półfinały';
  if (left === 3) return 'Ćwierćfinały';
  return `1/${2 ** (left - 1)} finału`;
}

function currentMatch(t) {
  if (t.focus) {
    const m = t.rounds[t.focus.r]?.[t.focus.i];
    if (m && m.a && m.b && !m.winner) return { ...t.focus, m };
    t.focus = null;
  }
  for (let r = 0; r < t.rounds.length; r++) {
    for (let i = 0; i < t.rounds[r].length; i++) {
      const m = t.rounds[r][i];
      if (m.a && m.b && !m.winner) return { r, i, m };
    }
  }
  return null;
}

export function mount(r) {
  root = r;
  render();
  root.addEventListener('click', onClick);
  offs.push(on('games', () => { if (!state.tournament) render(); }));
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
  const t = state.tournament;
  if (!t) return renderSetup();
  const cur = currentMatch(t);
  root.innerHTML = `
    <section class="tournament">
      <div class="toolbar">
        <h2 class="grow">Turniej — drabinka</h2>
        <button class="btn ghost" data-act="undo" ${t.history.length ? '' : 'disabled'}>↶ Cofnij ostatni wybór</button>
        <button class="btn ghost danger-text" data-act="reset">Nowy turniej</button>
      </div>
      <div id="t-stage"></div>
      <div class="bracket-wrap"><div class="bracket">${bracketHtml(t, cur)}</div></div>
    </section>`;
  const stage = $('#t-stage', root);
  if (t.champion) {
    const g = getGame(t.champion);
    stage.innerHTML = championHtml(g, 'Zwycięzca turnieju');
  } else if (cur) {
    cleanupDuel = mountDuel(stage, {
      a: cur.m.a,
      b: cur.m.b,
      voteId: `t:${cur.r}:${cur.i}:${cur.m.a}:${cur.m.b}`,
      votes: cur.m.votes,
      header: `${roundName(cur.r, t.rounds.length)} · mecz ${cur.i + 1}`,
      onVotes: (v) => { cur.m.votes = v; save(); },
      onPick: (appid) => {
        cur.m.winner = appid;
        t.history.push({ r: cur.r, i: cur.i });
        t.focus = null;
        propagate(t);
        save();
        render();
        if (t.champion) toast('🏆 Mamy zwycięzcę!', 'ok');
      },
    });
  }
}

export function championHtml(g, label) {
  return `<div class="champion">
    <div class="confetti"></div>
    <div class="champ-label">🏆 ${esc(label)}</div>
    <div class="champ-img">${imageHtml(g, 'header')}</div>
    <h1>${titleHtml(g)}</h1>
    <button class="btn" data-act="champ-details" data-appid="${esc(g.appid)}">Pokaż szczegóły</button>
  </div>`;
}

function bracketHtml(t, cur) {
  return t.rounds.map((round, r) => `
    <div class="b-round">
      <div class="b-round-name">${roundName(r, t.rounds.length)}</div>
      <div class="b-matches">
        ${round.map((m, i) => {
          const c = voteSummary(m.votes);
          const playable = m.a && m.b && !m.winner;
          const isCur = cur && cur.r === r && cur.i === i;
          return `<div class="b-match ${playable ? 'playable' : ''} ${isCur ? 'cur' : ''} ${m.bye ? 'bye' : ''}" data-r="${r}" data-i="${i}">
            ${['a', 'b'].map((k, j) => {
              const id = m[k];
              const g = id ? getGame(id) : null;
              const cls = m.winner ? (m.winner === id ? 'won' : 'lost') : '';
              return `<div class="b-slot ${cls}">
                ${g ? `<span class="b-thumb">${imageHtml(g)}</span>${titleHtml(g, 'b-name')}` : `<span class="b-empty">${m.bye && r === 0 ? 'wolny los' : '—'}</span>`}
                ${c[0] + c[1] ? `<span class="b-votes">${c[j]}</span>` : ''}
              </div>`;
            }).join('')}
          </div>`;
        }).join('')}
      </div>
    </div>`).join('');
}

function renderSetup() {
  const n = state.games.length;
  root.innerHTML = `
    <section class="setup card">
      <h2>🏆 Turniej (drabinka)</h2>
      <p class="muted">Gry walczą parami. Widzowie głosują pisząc numer na czacie (np. <b>1</b> lub <b>2</b>; w kolejnym meczu <b>3</b> lub <b>4</b>, żeby stare głosy się nie liczyły). Ty klikasz zwycięzcę.</p>
      ${n < 2 ? '<p class="warn">Potrzebujesz co najmniej 2 gier w puli.</p>' : `
      <form id="t-form">
        ${selectionHtml({ extra: seedingSelect() })}
        <button class="btn primary big">Rozpocznij turniej</button>
      </form>`}
    </section>`;
  const f = $('#t-form', root);
  if (f) f.onsubmit = (e) => {
    e.preventDefault();
    const ids = orderGames(readSelection(f), f.seeding.value);
    if (ids.length < 2) return toast('Za mało gier', 'error');
    state.tournament = createBracket(ids);
    save();
    render();
  };
}

async function onClick(e) {
  const t = state.tournament;
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'champ-details') {
    openModal(renderPresenter(getGame(e.target.closest('[data-appid]').dataset.appid)), { wide: true });
    return;
  }
  if (!t) return;
  if (act === 'undo') {
    const h = t.history.pop();
    if (h) { t.rounds[h.r][h.i].winner = null; propagate(t); save(); render(); }
    return;
  }
  if (act === 'reset') {
    if (await confirmDialog('Zakończyć ten turniej i zacząć nowy?', 'Nowy turniej')) {
      state.tournament = null; save(); render();
    }
    return;
  }
  const bm = e.target.closest('.b-match.playable');
  if (bm) {
    t.focus = { r: Number(bm.dataset.r), i: Number(bm.dataset.i) };
    save();
    render();
    destroyMedia(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
