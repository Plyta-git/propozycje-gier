import { state, on, emit } from './store.js';
import { $, $$, esc, closeModal, isModalOpen } from './ui.js';
import { chat } from './chat.js';
import { refreshAll } from './games.js';
import * as pool from './views/pool.js';
import * as review from './views/review.js';
import * as results from './views/results.js';
import * as tournament from './views/tournament.js';
import * as koth from './views/koth.js';
import * as elim from './views/elim.js';
import * as wheel from './views/wheel.js';
import * as settings from './views/settings.js';

const ROUTES = {
  pula: { view: pool, label: 'Pula', icon: '🎮' },
  przeglad: { view: review, label: 'Przegląd', icon: '⭐' },
  wyniki: { view: results, label: 'Wyniki', icon: '📊' },
  turniej: { view: tournament, label: 'Turniej', icon: '🏆' },
  krol: { view: koth, label: 'Król wzgórza', icon: '👑' },
  eliminacje: { view: elim, label: 'Eliminacje', icon: '🔥' },
  kolo: { view: wheel, label: 'Koło', icon: '🎡' },
  ustawienia: { view: settings, label: 'Ustawienia', icon: '⚙️' },
};

let current = null;

function renderNav() {
  const nav = $('#nav');
  const route = location.hash.replace(/^#\/?/, '') || 'pula';
  nav.innerHTML = Object.entries(ROUTES).map(([k, r]) =>
    `<a href="#/${k}" class="${k === route ? 'active' : ''}"><span>${r.icon}</span>${esc(r.label)}</a>`).join('');
}

function route() {
  const key = location.hash.replace(/^#\/?/, '') || 'pula';
  const r = ROUTES[key] || ROUTES.pula;
  closeModal();
  current?.unmount?.();
  const main = $('#view');
  main.innerHTML = '';
  main.className = `view view-${key}`;
  current = r.view;
  current.mount(main);
  renderNav();
  window.scrollTo(0, 0);
}

function renderChatStatus({ status, info } = { status: chat.status }) {
  const box = $('#chat-status');
  const ch = state.settings.channel;
  const labels = {
    connected: `Połączono z <b>#${esc(ch)}</b>`,
    connecting: 'Łączenie…',
    reconnecting: `Ponowne łączenie ${esc(info || '')}`,
    disconnected: ch ? 'Rozłączono' : 'Nie połączono',
  };
  box.className = `chat-status ${status}`;
  box.innerHTML = `<i></i>${labels[status] || status}`;
}

function renderCounter() {
  const s = state.settings;
  $('#pool-counter').innerHTML = `<b>${state.games.length}</b>${s.maxGames ? `/${s.maxGames}` : ''} gier · ${s.submissionsOpen ? '<span class="ok-text">zgłoszenia otwarte</span>' : '<span class="off-text">zgłoszenia zamknięte</span>'}`;
}

// last chat messages ticker in header
function chatTicker(msg) {
  const box = $('#chat-ticker');
  const line = document.createElement('div');
  line.className = 'tick';
  const color = /^#[0-9a-f]{6}$/i.test(msg.color) ? msg.color : '#b9a3ff';
  line.innerHTML = `<b style="color:${color}">${esc(msg.name)}</b>: ${esc(msg.text.slice(0, 120))}`;
  box.prepend(line);
  while (box.children.length > 3) box.lastChild.remove();
}

window.addEventListener('hashchange', route);
window.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isModalOpen()) closeModal(); });
on('chat-status', renderChatStatus);
on('chat', chatTicker);
on('games', renderCounter);
on('settings', renderCounter);
on('all', () => { renderCounter(); route(); });

renderChatStatus();
renderCounter();
route();

if (state.settings.channel) chat.connect(state.settings.channel);
// games that were still loading when the page closed
refreshAll(true);
// Handy for testing without a live chat: gsSimulate('widz', '!gra https://store.steampowered.com/app/632470/')
window.gsSimulate = (name, text) => chat.onMessage({ userId: 'sim-' + name, login: name, name, color: '', text });
void emit; void $$;
