// Shared "which games take part" form for the competition modes.
import { state } from './store.js';
import { sortedGames } from './views/results.js';
import { esc } from './ui.js';

export function selectionHtml({ extra = '' } = {}) {
  const n = state.games.length;
  return `
    <div class="select-form">
      <label><span class="lbl">Które gry?</span>
        <select name="source">
          <option value="all">Cała pula (${n})</option>
          <option value="combined">Top N wg wyniku łącznego</option>
          <option value="streamer">Top N wg oceny streamera</option>
          <option value="viewers">Top N wg oceny widzów</option>
        </select></label>
      <label><span class="lbl">N</span><input type="number" name="topn" min="2" max="${Math.max(2, n)}" value="${Math.min(8, Math.max(2, n))}"></label>
      ${extra}
    </div>`;
}

export function readSelection(form) {
  const src = form.source.value;
  if (src === 'all') return state.games.map((g) => g.appid);
  const n = Math.max(2, Number(form.topn.value) || 2);
  return sortedGames(src, -1).slice(0, n).map((g) => g.appid);
}

export function orderGames(appids, mode) {
  if (mode === 'random') {
    const a = [...appids];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  if (mode === 'score') {
    const rank = sortedGames('combined', -1).map((g) => g.appid);
    return [...appids].sort((a, b) => rank.indexOf(a) - rank.indexOf(b));
  }
  return appids;
}

export const seedingSelect = (name = 'seeding', label = 'Rozstawienie') => `
  <label><span class="lbl">${esc(label)}</span>
    <select name="${name}">
      <option value="random">Losowe</option>
      <option value="score">Wg wyniku łącznego</option>
      <option value="order">Kolejność dodania</option>
    </select></label>`;
