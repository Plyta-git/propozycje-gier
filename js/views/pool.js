import { state, save, emit, on, getGame } from '../store.js';
import { $, $$, esc, el, gameCardHtml, userHtml, toast, openModal, confirmDialog, isNsfw, timeAgo, titleHtml } from '../ui.js';
import { addGame, removeGame, toggleNsfw, refreshGame, refreshAll } from '../games.js';
import { renderPresenter } from '../presenter.js';
import { connectChannel } from '../chat.js';

let offs = [];

export function mount(root) {
  root.innerHTML = `
    <section class="pool">
      <div class="pool-top">
        <div class="howto card">
          <div class="howto-cmd">Zgłoś grę na czacie: <code>${esc(state.settings.command)} link_do_gry_na_steam</code></div>
          <div class="howto-sub" id="pool-status"></div>
        </div>
        <div class="card connect-card" id="connect-card"></div>
      </div>
      <div class="pool-layout">
        <div>
          <div class="toolbar">
            <form id="manual-add" class="row grow">
              <input name="link" placeholder="Dodaj ręcznie: wklej link do Steam…" autocomplete="off">
              <button class="btn">Dodaj</button>
            </form>
            <button class="btn ghost" id="btn-refresh" title="Pobierz ponownie dane gier bez pełnych informacji">⟳ Odśwież dane</button>
            <button class="btn ghost danger-text" id="btn-clear">Wyczyść pulę</button>
          </div>
          <div class="grid" id="pool-grid"></div>
        </div>
        <aside class="feed card">
          <h3>Aktywność z czatu</h3>
          <div id="feed"></div>
        </aside>
      </div>
    </section>`;

  renderConnect();
  renderStatus();
  renderGrid();
  renderFeed();

  $('#manual-add', root).onsubmit = (e) => {
    e.preventDefault();
    const inp = e.target.link;
    const res = addGame(inp.value, { id: '__streamer', name: state.settings.channel || 'Streamer', color: '#9147ff' }, { manual: true });
    if (res.ok) inp.value = ''; else toast(esc(res.reason), 'error');
  };
  $('#btn-refresh', root).onclick = () => { refreshAll(true); toast('Odświeżam dane gier…'); };
  $('#btn-clear', root).onclick = async () => {
    if (!state.games.length) return;
    if (await confirmDialog(`Usunąć wszystkie gry (${state.games.length}) z puli wraz z ocenami?`, 'Wyczyść')) {
      state.games = [];
      state.ratings = {};
      state.tournament = state.koth = state.elim = null;
      state.review.index = 0;
      save();
      emit('games');
    }
  };

  $('#pool-grid', root).addEventListener('click', async (e) => {
    const card = e.target.closest('.gcard');
    if (!card) return;
    const appid = card.dataset.appid;
    const g = getGame(appid);
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'remove') {
      if (await confirmDialog(`Usunąć „${esc(g.data?.name)}” z puli?`, 'Usuń')) removeGame(appid);
    } else if (act === 'nsfw') {
      toggleNsfw(appid, isNsfw(g));
    } else if (act === 'refresh') {
      refreshGame(appid);
    } else {
      openModal(renderPresenter(g), { wide: true });
    }
  });

  offs = [
    on('games', () => { renderGrid(); renderStatus(); }),
    on('feed', renderFeed),
    on('games', renderFeed),
    on('settings', () => { renderStatus(); renderConnect(); }),
    on('chat-status', renderConnect),
  ];
  const timer = setInterval(renderFeed, 30000);
  offs.push(() => clearInterval(timer));
}

export function unmount() {
  offs.forEach((f) => f());
  offs = [];
}

function renderConnect() {
  const box = $('#connect-card');
  if (!box) return;
  const ch = state.settings.channel;
  box.innerHTML = `
    <form class="row" id="connect-form">
      <label class="grow"><span class="lbl">Twój kanał Twitch</span>
        <input name="channel" placeholder="np. nazwa_kanału" value="${esc(ch)}" autocomplete="off"></label>
      <button class="btn primary">${ch ? 'Połącz ponownie' : 'Połącz z czatem'}</button>
    </form>`;
  $('#connect-form', box).onsubmit = (e) => {
    e.preventDefault();
    connectChannel(e.target.channel.value);
  };
}

function renderStatus() {
  const box = $('#pool-status');
  if (!box) return;
  const s = state.settings;
  const n = state.games.length;
  const full = s.maxGames > 0 && n >= s.maxGames;
  box.innerHTML = `
    <span class="pill ${s.submissionsOpen && !full ? 'ok' : 'off'}">${full ? 'Pula pełna' : s.submissionsOpen ? 'Zgłoszenia otwarte' : 'Zgłoszenia zamknięte'}</span>
    <span class="count"><b>${n}</b>${s.maxGames > 0 ? ` / ${s.maxGames}` : ''} gier</span>
    ${s.maxPerUser > 0 ? `<span class="muted">max ${s.maxPerUser} na osobę</span>` : ''}
    <label class="switch"><input type="checkbox" id="sub-toggle" ${s.submissionsOpen ? 'checked' : ''}><span></span> przyjmuj zgłoszenia</label>
    <label class="inline">limit puli <input type="number" id="max-games" min="0" max="500" value="${s.maxGames}"></label>`;
  $('#sub-toggle', box).onchange = (e) => { s.submissionsOpen = e.target.checked; save(); emit('settings'); };
  $('#max-games', box).onchange = (e) => { s.maxGames = Math.max(0, Number(e.target.value) || 0); save(); emit('settings'); };
}

function renderGrid() {
  const grid = $('#pool-grid');
  if (!grid) return;
  if (!state.games.length) {
    grid.innerHTML = `<div class="empty">
      <div class="big">🎮</div>
      <p>Pula jest pusta. Widzowie dodają gry pisząc na czacie <code>${esc(state.settings.command)} https://store.steampowered.com/app/…</code></p>
    </div>`;
    return;
  }
  grid.innerHTML = state.games.map((g, i) => gameCardHtml(g, {
    badge: `<span class="badge-num">${i + 1}</span>`,
    actions: `
      <button class="icon-btn" data-act="nsfw" title="${isNsfw(g) ? 'Odznacz NSFW' : 'Oznacz jako NSFW'}">🔞</button>
      ${g.status !== 'ok' ? '<button class="icon-btn" data-act="refresh" title="Pobierz dane ponownie">⟳</button>' : ''}
      <button class="icon-btn" data-act="remove" title="Usuń z puli">✕</button>`,
  })).join('');
}

function renderFeed() {
  const box = $('#feed');
  if (!box) return;
  if (!state.feed.length) {
    box.innerHTML = '<p class="muted">Tu pojawią się zgłoszenia z czatu.</p>';
    return;
  }
  box.innerHTML = state.feed.slice(0, 40).map((f) => {
    const g = f.appid ? getGame(f.appid) : null;
    if (f.type === 'add') {
      return `<div class="feed-item add"><span class="ico">＋</span><div>${userHtml(f.user)} dodał(a) ${g ? titleHtml(g) : '<s>usuniętą grę</s>'}<small>${timeAgo(f.t)}</small></div></div>`;
    }
    return `<div class="feed-item reject"><span class="ico">✕</span><div>${userHtml(f.user)}: ${esc(f.text)}<small>${timeAgo(f.t)}</small></div></div>`;
  }).join('');
}
