// "Wyniki": sortable table of streamer and viewer scores.
import { state, save, on, emit, ratingOf, viewerStats, combinedScore, getGame } from '../store.js';
import { $, esc, imageHtml, titleHtml, userHtml, starsHtml, fmtScore, openModal, confirmDialog, toast, isNsfw } from '../ui.js';
import { renderPresenter } from '../presenter.js';

let offs = [];
let root;

const COLS = [
  { key: 'order', label: '#', get: (g, i) => i },
  { key: 'name', label: 'Gra', get: (g) => (g.data?.name || '').toLowerCase() },
  { key: 'by', label: 'Dodał(a)', get: (g) => (g.addedBy?.name || '').toLowerCase() },
  { key: 'streamer', label: 'Streamer', get: (g) => state.ratings[g.appid]?.streamer ?? null },
  { key: 'viewers', label: 'Widzowie', get: (g) => viewerStats(g.appid).avg },
  { key: 'count', label: 'Głosy', get: (g) => viewerStats(g.appid).count },
  { key: 'combined', label: 'Łącznie', get: (g) => combinedScore(g.appid) },
];

export function sortedGames(key = state.resultsSort.key, dir = state.resultsSort.dir) {
  const col = COLS.find((c) => c.key === key) || COLS[0];
  return state.games
    .map((g, i) => ({ g, i, v: col.get(g, i) }))
    .sort((a, b) => {
      if (a.v == null && b.v == null) return a.i - b.i;
      if (a.v == null) return 1;
      if (b.v == null) return -1;
      if (a.v < b.v) return -dir;
      if (a.v > b.v) return dir;
      return a.i - b.i;
    })
    .map((x) => x.g);
}

export function mount(r) {
  root = r;
  render();
  offs = [on('games', render), on('ratings', render)];
  root.addEventListener('click', onClick);
}

export function unmount() {
  offs.forEach((f) => f());
  offs = [];
  root.removeEventListener('click', onClick);
}

async function onClick(e) {
  const th = e.target.closest('th[data-key]');
  if (th) {
    const k = th.dataset.key;
    if (state.resultsSort.key === k) state.resultsSort.dir *= -1;
    else state.resultsSort = { key: k, dir: ['name', 'by', 'order'].includes(k) ? 1 : -1 };
    save();
    render();
    return;
  }
  const star = e.target.closest('[data-star]');
  const row = e.target.closest('tr[data-appid]');
  if (star && row) {
    const r = ratingOf(row.dataset.appid);
    const v = Number(star.dataset.star);
    r.streamer = r.streamer === v ? null : v;
    save();
    emit('ratings');
    return;
  }
  if (e.target.closest('[data-act="copy"]')) {
    const text = sortedGames().map((g, i) => `${i + 1}. ${isNsfw(g) ? '[NSFW] ' : ''}${g.data?.name} — streamer: ${fmtScore(state.ratings[g.appid]?.streamer)}, widzowie: ${fmtScore(viewerStats(g.appid).avg)} (${viewerStats(g.appid).count}), łącznie: ${fmtScore(combinedScore(g.appid))} — dodał(a) ${g.addedBy?.name}`).join('\n');
    navigator.clipboard.writeText(text).then(() => toast('Skopiowano ranking'), () => toast('Nie udało się skopiować', 'error'));
    return;
  }
  if (e.target.closest('[data-act="reset"]')) {
    if (await confirmDialog('Wyzerować wszystkie oceny streamera i widzów?', 'Wyzeruj')) {
      state.ratings = {};
      save();
      emit('ratings');
    }
    return;
  }
  if (row && e.target.closest('.res-game')) {
    openModal(renderPresenter(getGame(row.dataset.appid)), { wide: true });
  }
}

function render() {
  const { key, dir } = state.resultsSort;
  const games = sortedGames();
  if (!games.length) {
    root.innerHTML = `<div class="empty"><div class="big">🏆</div><p>Brak gier. Najpierw zbierz propozycje w zakładce <a href="#/pula">Pula</a>.</p></div>`;
    return;
  }
  const top = games[0];
  root.innerHTML = `
    <section class="results">
      <div class="toolbar">
        <h2 class="grow">Ranking gier</h2>
        <button class="btn ghost" data-act="copy">Kopiuj ranking</button>
        <button class="btn ghost danger-text" data-act="reset">Wyzeruj oceny</button>
      </div>
      <p class="muted">Kliknij nagłówek kolumny, aby sortować. Wynik łączny = średnia z oceny streamera i średniej widzów. Gwiazdki streamera możesz zmieniać tutaj.</p>
      <table class="res-table">
        <thead><tr>${COLS.map((c) => `<th data-key="${c.key}" class="${c.key === key ? 'sorted' : ''}">${c.label}${c.key === key ? (dir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead>
        <tbody>
          ${games.map((g, i) => {
            const v = viewerStats(g.appid);
            const s = state.ratings[g.appid]?.streamer ?? null;
            return `<tr data-appid="${esc(g.appid)}" class="${i === 0 && key !== 'order' && key !== 'name' && key !== 'by' ? 'first' : ''}">
              <td class="rank">${i + 1}</td>
              <td><div class="res-game"><div class="res-img">${imageHtml(g)}</div>${titleHtml(g)}</div></td>
              <td>${userHtml(g.addedBy)}</td>
              <td>${starsHtml(s, { interactive: true })}</td>
              <td><b>${fmtScore(v.avg)}</b> ${v.avg != null ? starsHtml(v.avg) : ''}</td>
              <td>${v.count}</td>
              <td class="combined">${fmtScore(combinedScore(g.appid))}</td>
            </tr>`;
          }).join('')}
        </tbody>
      </table>
    </section>`;
  void top;
}
