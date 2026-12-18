// Global state, persistence and a tiny event bus.
import { DEFAULT_PROXY } from './config.js';

const KEY = 'gs-state-v1';

export const defaultSettings = () => ({
  channel: '',
  command: '!gra',
  maxGames: 30,
  maxPerUser: 1,
  submissionsOpen: true,
  proxyUrl: DEFAULT_PROXY,
  language: 'polish',
  nsfwStrict: false,
  autoplay: true,
  muted: false,
  volume: 0.4,
  autoVote: true,
  allowVoteChange: true,
});

const defaults = () => ({
  settings: defaultSettings(),
  games: [],
  ratings: {}, // appid -> { streamer: number|null, votes: { userId: 1..5 }, names: {userId: displayName} }
  review: { index: 0 },
  resultsSort: { key: 'combined', dir: -1 },
  voteFlip: 0,
  tournament: null,
  koth: null,
  elim: null,
  wheel: { pool: null, weight: 'equal', removed: [], history: [] },
  feed: [],
});

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaults();
    const s = JSON.parse(raw);
    const d = defaults();
    return { ...d, ...s, settings: { ...d.settings, ...s.settings }, wheel: { ...d.wheel, ...(s.wheel || {}) } };
  } catch (e) {
    console.warn('state load failed', e);
    return defaults();
  }
}

export const state = load();
if (!state.settings.proxyUrl && DEFAULT_PROXY) state.settings.proxyUrl = DEFAULT_PROXY;

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('save failed', e); }
  }, 150);
}

export function replaceState(next) {
  const d = defaults();
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, d, next, { settings: { ...d.settings, ...(next.settings || {}) } });
  save();
  emit('all');
}

export function resetAll(keepSettings = true) {
  const s = state.settings;
  const d = defaults();
  for (const k of Object.keys(state)) delete state[k];
  Object.assign(state, d);
  if (keepSettings) state.settings = s;
  save();
  emit('all');
}

// --- event bus ---
const listeners = new Map();
export function on(evt, fn) {
  if (!listeners.has(evt)) listeners.set(evt, new Set());
  listeners.get(evt).add(fn);
  return () => listeners.get(evt).delete(fn);
}
export function emit(evt, payload) {
  for (const fn of listeners.get(evt) || []) fn(payload);
  if (evt !== '*') for (const fn of listeners.get('*') || []) fn(evt, payload);
}

// --- helpers on state ---
export function getGame(appid) {
  return state.games.find((g) => g.appid === String(appid));
}

export function ratingOf(appid) {
  if (!state.ratings[appid]) state.ratings[appid] = { streamer: null, votes: {}, names: {} };
  return state.ratings[appid];
}

export function viewerStats(appid) {
  const r = state.ratings[appid];
  const vals = r ? Object.values(r.votes) : [];
  if (!vals.length) return { avg: null, count: 0, hist: [0, 0, 0, 0, 0] };
  const hist = [0, 0, 0, 0, 0];
  for (const v of vals) hist[v - 1]++;
  return { avg: vals.reduce((a, b) => a + b, 0) / vals.length, count: vals.length, hist };
}

export function combinedScore(appid) {
  const s = state.ratings[appid]?.streamer ?? null;
  const v = viewerStats(appid).avg;
  if (s == null && v == null) return null;
  if (s == null) return v;
  if (v == null) return s;
  return (s + v) / 2;
}

export function pushFeed(item) {
  state.feed.unshift({ t: Date.now(), ...item });
  state.feed.length = Math.min(state.feed.length, 60);
  save();
  emit('feed');
}
