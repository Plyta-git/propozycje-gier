// Adding / removing / fetching games in the pool.
import { state, save, emit, getGame, pushFeed } from './store.js';
import { parseSteamLink, fetchGame, limitedData } from './steam.js';

const queue = [];
let running = 0;

function pump() {
  while (running < 3 && queue.length) {
    const appid = queue.shift();
    running++;
    load(appid).finally(() => { running--; pump(); });
  }
}

async function load(appid) {
  const g = getGame(appid);
  if (!g) return;
  g.status = 'loading';
  emit('games');
  try {
    g.data = await fetchGame(appid, { proxy: state.settings.proxyUrl, language: state.settings.language });
    g.status = 'ok';
  } catch (e) {
    if (!g.data || !g.data.name || g.data.limited) g.data = limitedData(appid, g.slug);
    g.status = e.message === 'no-proxy' ? 'limited' : 'error';
    g.error = e.message;
  }
  save();
  emit('games');
  emit('game', appid);
}

export function refreshGame(appid) {
  if (!queue.includes(appid)) queue.push(appid);
  pump();
}

export function refreshAll(onlyMissing = false) {
  for (const g of state.games) if (!onlyMissing || g.status !== 'ok') refreshGame(g.appid);
}

/**
 * @returns {{ok:boolean, reason?:string, game?:object}}
 */
export function addGame(text, user, { manual = false } = {}) {
  const parsed = parseSteamLink(text);
  const s = state.settings;
  const reject = (reason) => {
    pushFeed({ type: 'reject', user, text: reason, link: text });
    return { ok: false, reason };
  };
  if (!parsed) return reject('nieprawidłowy link do Steam');
  const existing = getGame(parsed.appid);
  if (existing) return reject(`gra już jest w puli (dodał(a) ${existing.addedBy?.name || '?'})`);
  if (!manual) {
    if (!s.submissionsOpen) return reject('zgłoszenia są zamknięte');
    if (s.maxGames > 0 && state.games.length >= s.maxGames) return reject(`pula jest pełna (${s.maxGames})`);
    if (s.maxPerUser > 0) {
      const mine = state.games.filter((g) => g.addedBy?.id === user.id).length;
      if (mine >= s.maxPerUser) return reject(`limit ${s.maxPerUser} gier na osobę`);
    }
  }
  const game = {
    appid: parsed.appid,
    slug: parsed.slug,
    addedBy: user,
    addedAt: Date.now(),
    status: 'loading',
    nsfwOverride: null,
    data: limitedData(parsed.appid, parsed.slug),
  };
  state.games.push(game);
  save();
  emit('games');
  pushFeed({ type: 'add', user, appid: game.appid });
  refreshGame(game.appid);
  return { ok: true, game };
}

export function removeGame(appid) {
  const i = state.games.findIndex((g) => g.appid === appid);
  if (i < 0) return;
  state.games.splice(i, 1);
  delete state.ratings[appid];
  save();
  emit('games');
}

export function toggleNsfw(appid, isNow) {
  const g = getGame(appid);
  if (!g) return;
  g.nsfwOverride = !isNow;
  save();
  emit('games');
  emit('game', appid);
}
