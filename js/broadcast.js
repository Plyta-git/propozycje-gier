// Broadcast interface. The classic interface keeps its own storage key.
import { fetchGame, isNsfwData, parseSteamLink, testProxy } from './steam.js';
import { DEFAULT_PROXY } from './config.js';
import { TwitchChat } from './twitch.js';
import { probabilities } from './wheel-chances.js';
import { readPool } from './pool-transfer.js';
import { attachVideo } from './video.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CDN = 'https://cdn.akamai.steamstatic.com/steam/apps/';
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const codeOf = (i) => (i < 24 ? LETTERS[i] : LETTERS[Math.floor(i / 24) - 1] + LETTERS[i % 24]);
const app = $('#app');

// the layout is designed for 1920x1080; on other screens it is scaled proportionally and always fills the whole window
function fit() {
  const z = Math.min(innerWidth / 1920, innerHeight / 1080);
  app.style.zoom = z;
  app.style.width = `${innerWidth / z}px`;
  app.style.height = `${innerHeight / z}px`;
}
addEventListener('resize', fit);
fit();

// Filters apply to new submissions only.
const FILTERS = [
  ['tag', 'Wymagany tag', [['', 'Dowolny'], ['Horror', 'Horror'], ['Kooperacja', 'Co-op'], ['Wieloosobowe', 'Multiplayer'], ['RPG', 'RPG'], ['Roguelike', 'Roguelike'], ['Strategiczne', 'Strategia'], ['Przygodowe', 'Przygodowe'], ['Niezależne', 'Indie']]],
  ['price', 'Cena', [['', 'Dowolna'], ['0', 'Tylko darmowe'], ['30', 'do 30 zł'], ['60', 'do 60 zł'], ['120', 'do 120 zł']]],
  ['reviews', 'Recenzje Steam', [['', 'Dowolne'], ['70', 'min. 70%'], ['80', 'min. 80%'], ['90', 'min. 90%']]],
  ['platform','Platforma',[['','Dowolna'],['win','Windows'],['mac','macOS'],['linux','Linux'],['deck','Steam Deck ✓']]],
];
const optLabel = (k, v) => FILTERS.find((f) => f[0] === k)[2].find((o) => o[0] === v)?.[1] || v;
const priceNum = (s) => (!s ? null : /darmow|free/i.test(s) ? 0 : !/\d/.test(s) ? null : Number(String(s).replace(/[^\d,.]/g, '').replace(/\s/g, '').replace(',', '.')));
function filterFail(d) {
  const f = S.filters;
  const tags = d.tags || [];
  const en = {Kooperacja:'Co-op',Wieloosobowe:'Multiplayer',Strategiczne:'Strategy',Przygodowe:'Adventure',Niezależne:'Indie'};

  const matches = tags.includes(en[f.tag]) || tags.includes(f.tag) || (f.tag==='Kooperacja' && tags.some(t=>/kooperac|co-op/i.test(t)));
  if (f.tag && !matches) return `brak tagu ${optLabel('tag', f.tag)}`;
  if (f.price !== '') { const p = priceNum(d.price); if (!/zł|pln|free|darmow/i.test(d.price) || !Number.isFinite(p) || p > Number(f.price)) return `cena ${d.price || 'nieznana'} (limit: ${optLabel('price', f.price)})`; }
  if (f.reviews && (d.reviews?.percent ?? 0) < Number(f.reviews)) return `recenzje ${d.reviews?.percent ?? '?'}% (min. ${f.reviews}%)`;
  if (f.platform && (f.platform==='deck' ? d.platforms?.deck!==3 : !d.platforms?.[f.platform]))
    return 'brak potwierdzenia obsługi platformy '+optLabel('platform',f.platform);
  return null;
}
const DATA = {}; // appid -> steam data (not part of undo history)
// Limit parallel requests, including during a batch import.
const loading = new Map(), waiting = [];
let running = 0;
async function loadData(appid, force=false) {
  if (!force && DATA[appid] && !DATA[appid].limited) return DATA[appid];
  const {proxy,language} = S.settings;
  const key = JSON.stringify([proxy,language,appid]);
  if (loading.has(key)) return loading.get(key);
  const request = async () => {
    if (running>=3) await new Promise(resolve=>waiting.push(resolve));
    else running++;
    const abort = new AbortController();
    const timer = setTimeout(()=>abort.abort(),10000);
    try {
      const d = await fetchGame(appid,{proxy,language,signal:abort.signal});
      if (d.type != null && d.type !== 0) return null;
      return d;
    } catch { return null; }
    finally {
      clearTimeout(timer);
      if (waiting.length) waiting.shift()(); else running--;
    }
  };
  loading.set(key,request());
  try { return await loading.get(key); } finally { loading.delete(key); }
}

// ---------- state + undo ----------
const fresh = () => ({
  act: 1, subsOpen: true, filters: { tag: '', price: '', reviews: '', platform: '' }, last: {},
  games: [], recent: [], format: null,
  rv: { idx: 0, done: false, sort: 'combined' },
  br: null, koth: null, el: null, wh: { weight:'equal', mode:'win', dropped:[], spin:0, result:null },
  dvotes: {}, final: null,
  played: [], blacklist: [], paused:false,
  settings: { limit:24, perUser:1, cooldown:60, reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,
    strict:false, autoVote:true, allowVoteChange:true, autoplay:true, muted:true, command:'!gra', commandVersion:2,
    proxy:DEFAULT_PROXY, language:'polish' },
});
const storageKey = 'gs-broadcast-v1';
let channel = '', S = fresh(), epoch = 0, saveTimer, failedSave = false;
function persist() {
  clearTimeout(saveTimer);
  try {
    const snapshot = Object.fromEntries(S.games.map(g => [g.appid, DATA[g.appid]]));
    localStorage.setItem(storageKey, JSON.stringify({state:S, snapshot, channel}));
  } catch {
    if (!failedSave) say('Przeglądarka nie zapisała sesji. Sprawdź dostępne miejsce.', true);
    failedSave = true;
  }
}
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 180);
}
addEventListener('pagehide', persist);
function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && saved.state.games.every(g=>validId(g.appid) && saved.snapshot[g.appid]?.name)) {
      S=saved.state;
      channel=channelName(saved.channel || '');
      // Only migrate the old default once; hosts can still opt back into !gs.
      if (!S.settings.commandVersion) {
        if (S.settings.command?.toLowerCase()==='!gs') S.settings.command='!gra';
        S.settings.commandVersion=2;
      }
      Object.assign(DATA,saved.snapshot);
      rid=S.recent[0]?.id || 0;
      return;
    }
    const old = JSON.parse(localStorage.getItem('gs-state-v1'));
    if (!old) return;
    const prev=old.settings || {};
    const opt=S.settings;
    for (const k of ['autoVote','allowVoteChange','autoplay','muted']) if (typeof prev[k]==='boolean') opt[k]=prev[k];
    opt.strict=!!prev.nsfwStrict;
    opt.limit=Math.min(24,Math.max(2,prev.maxGames || 24));
    opt.perUser=Math.min(24,prev.maxPerUser || 24);
    if (prev.language==='english') opt.language='english';
    if (validProxy(prev.proxyUrl)) opt.proxy=prev.proxyUrl;
    if (commandOK(prev.command) && prev.command.toLowerCase()!=='!gs') opt.command=prev.command;
    channel=channelName(prev.channel || '');
    S.subsOpen=prev.submissionsOpen!==false;
    if (old.games.length>24) {
      S.subsOpen=false;
      return say('Poprzednia pula przekracza 24 gry. Otwórz wersję klasyczną w ustawieniach.',true);
    }
    S.games=readPool(old,codeOf);
    S.recent=recentGames(S.games);
    opt.limit=Math.max(S.games.length,opt.limit);
    for (const g of S.games) {
      const original=old.games.find(x=>String(x.appid)===g.appid);
      DATA[g.appid]=original.data?.name ? original.data : {name:'Steam #'+g.appid,limited:true};
    }
    if (S.games.length) say('Przeniesiono gry i oceny. Poprzednie rozgrywki są w wersji klasycznej.');
  } catch { say('Nie udało się odczytać zapisu. Poprzednia wersja jest w ustawieniach.',true); }
}
const history = [];
function commit(fn) {
  history.push(JSON.stringify(S));
  if (history.length > 20) history.shift();
  const wasOpen = S.subsOpen;
  fn();
  if (wasOpen && !S.subsOpen) invalidateSubmissions();
  refresh();
}
function undo() {
  if (busy || spinning) return;
  const prev = history.pop();
  if (!prev) return say('Nie ma czego cofnąć', true);
  invalidateSubmissions();
  const current = S;
  S = JSON.parse(prev);
  if (S.format === 'review' && current.format === 'review')
    for (const g of S.games) g.votes = current.games.find(x => x.appid === g.appid)?.votes ?? g.votes;
  $('#banner').replaceChildren();
  say('Cofnięto ostatnią decyzję');
  refresh(true);
}

const G = (appid) => S.games.find((g) => g.appid === appid);
const byCode = (c) => S.games.find((g) => g.code === c.toUpperCase());
const D = (g) => DATA[g.appid];
const nsfw = (g) => g.hidden || !D(g) || D(g).limited || isNsfwData(D(g), S.settings.strict);
const name = (g) => nsfw(g) ? "Gra 18+" : D(g)?.name || g.name || g.appid;
const avg = (g) => { const v = Object.values(g.votes); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
const combined = (g) => { const a = avg(g), s = g.streamer; return a == null && s == null ? null : a == null ? s : s == null ? a : (a + s) / 2; };
const f1 = (v) => (v == null ? '—' : v.toFixed(1));
const isOut = (g) => g.out;

function art(g, kind = 'header') {
  if (nsfw(g)) return `<div class="cens">18+<small>UKRYTE</small></div>`;
  const d = D(g);
  const src = (kind === 'hero' && d.hero) || d.header || CDN + g.appid + '/header.jpg';
  return `<img src="${esc(src)}" alt="${esc(name(g))}" loading="lazy">`;
}
document.addEventListener('error', e => {
  const img = e.target;
  if (img.tagName !== 'IMG') return;
  const alt = document.createElement('span');
  alt.className = 'missing';
  alt.textContent = img.alt || 'Brak podglądu';
  img.replaceWith(alt);
},true);
const title = (g) => esc(name(g));
const IC = {
  dev: '<path d="M3 5h18v11H3zM8 20h8M12 16v4"/>',
  date: '<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',
  price: '<path d="M3 12l9-9h8v8l-9 9zM15.5 8.5h.01"/>',
  steam: '<path d="M7 10v11H3V10zM7 10l4-8a3 3 0 0 1 3 3v4h6.5l-2 12H7"/>',
  time: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
};
const TIPS = { dev: 'Twórca', date: 'Rok premiery', price: 'Cena', steam: 'Recenzje Steam', user: 'Zgłosił' };
const ico = (k) => `<svg class="ic" viewBox="0 0 24 24">${IC[k]}</svg>`;
function metaHtml(g, keys = ['dev', 'date', 'price', 'steam', 'user']) {
  const d = D(g) || {}, hide = nsfw(g), out = [];
  for (const k of keys) {
    if (k === 'dev' && !hide && d.developers?.length) out.push([k, esc(d.developers.join(', '))]);
    if (k === 'date' && !hide && d.release) out.push([k, new Date(d.release * 1000).getFullYear()]);
    if (k === 'price' && d.price) out.push([k, `<b>${esc(d.price)}</b>`]);
    if (k === 'steam' && !hide && d.reviews) out.push([k, `<b>${d.reviews.percent}%</b>`]);
    if (k === 'user') out.push([k, `<b>${esc(g.by)}</b>${g.support.length ? ` <span class="supc">+${g.support.length}</span>` : ''}`]);
  }
  return out.map(([k, v]) => `<span title="${TIPS[k]}">${ico(k)}${v}</span>`).join('');
}
const tagsHtml = (g, n) => (nsfw(g) ? '' : (D(g)?.tags || []).slice(0, n).map((t) => `<span class="tag">${esc(t)}</span>`).join(''));

// ---------- message line ----------
let msgTimer;
function say(text, err = false) {
  const m = $('#toast');
  m.textContent = text;
  m.className = 'msg' + (err ? ' err' : '');
  m.style.opacity = 1;
  clearTimeout(msgTimer);
  msgTimer = setTimeout(() => (m.style.opacity = 0), 4000);
}
let bannerTimer;
function banner(text) {
  clearTimeout(bannerTimer);
  const b = $('#banner');
  b.innerHTML = `<div>${esc(text)}</div>`;
  bannerTimer = setTimeout(() => { if (b.firstChild) b.innerHTML = ''; }, 1450);
}

// ---------- submissions ----------
const validId = id => typeof id === 'string' && /^[1-9]\d{0,9}$/.test(id) && Number(id) <= 4294967295;
function steamId(raw) {
  const t = raw.trim();
  if (validId(t)) return t;
  if (!/^(?:(?:https?:\/\/)?(?:(?:store\.steampowered\.com|steamcommunity\.com)\/(?:agecheck\/)?app|s\.team\/a)|steam:\/\/(?:store|run))\/\d+(?:[/?#]|$)/i.test(t)) return null;
  try {
    const id = parseSteamLink(t)?.appid;
    return validId(id) ? id : null;
  } catch { return null; }
}
function recentGames(games) {
  return games.slice(-10).map(g=>({id:++rid,type:'add',user:g.by,appid:g.appid})).reverse();
}
function record(item) {
  S.recent.unshift({id:++rid,...item});
  S.recent.length = Math.min(S.recent.length,12);
  refresh();
}
let queue = Promise.resolve(), voteSince = 0, pending = 0;
const pendingUsers = new Set();
function invalidateSubmissions() {
  epoch++;
  queue = Promise.resolve();
  pending = 0;
  pendingUsers.clear();
}
function submit(user, id, uid) {
  if (!S.subsOpen || S.act!==1) return;
  const appid = String(id), stamp = epoch;
  const reject = why => record({type:'rej',user,text:user+' · '+why});
  if (!validId(appid)) return reject('podaj poprawny link do gry na Steam');
  if (pending>=48 || pendingUsers.has(uid)) return reject('poczekaj na zakończenie sprawdzania');
  const blocked = () => {
    if (S.blacklist.some(b=>b.appid===appid)) return 'gra na czarnej liście';
    if (S.played.some(b=>b.appid===appid)) return 'gra była już grana';
    if (G(appid)) return '';
    if (S.games.length>=S.settings.limit) return 'pula pełna';
    if (uid==='host') return '';
    if (S.games.filter(g=>g.owner===uid).length>=S.settings.perUser) return 'wykorzystany limit gier na widza';
    const left = Math.ceil(((S.last[uid] || 0)-Date.now())/1000)+S.settings.cooldown;
    return left>0 ? 'kolejne zgłoszenie za '+left+' s' : '';
  };
  const error=blocked();
  if (error) return reject(error);
  const request = loadData(appid);
  pending++;
  pendingUsers.add(uid);
  renderTop();
  const apply = async () => {
    const d = await request;
    if (stamp!==epoch || S.act!==1 || !S.subsOpen) return;
    const why=blocked();
    if (why) return reject(why);
    const ex=G(appid);
    if (ex) {
      if (ex.owner===uid || ex.supportIds.includes(uid)) return reject('ta gra ma już Twoje poparcie');
      ex.support.push(user);
      ex.supportIds.push(uid);
      history.length=0;
      record({type:'sup',user,appid});
      return 'Dodano poparcie +1';
    }
    if (!d) return reject('nie udało się potwierdzić gry w Steam');
    const fail=filterFail(d);
    if (fail) return reject(fail);
    let i=0;
    while (byCode(codeOf(i))) i++;
    DATA[appid]=d;
    S.games.push({appid, code:codeOf(i), by:user, owner:uid, support:[], supportIds:[], streamer:null, votes:{}, out:false});
    S.last[uid]=Date.now();
    history.length=0;
    record({type:'add',user,appid});
    return 'Dodano do puli';
  };
  queue=queue.then(apply,apply).finally(()=>{
    if (stamp===epoch) { pending--; pendingUsers.delete(uid); renderTop(); }
  });
  return queue;
}
function withdraw(user,uid) {
  if (!S.subsOpen || S.act!==1) return;
  const stamp=epoch;
  queue=queue.then(()=>{
    if (stamp!==epoch || !S.subsOpen || S.act!==1) return;
    const g=[...S.games].reverse().find(x=>x.owner===uid);
    if (!g) return;
    if (g.support.length) {g.by=g.support.shift();g.owner=g.supportIds.shift();}
    else removeGame(g.appid);
    if (gpApp===g.appid && $('#modal .gp, #modal .gp-nsfw')) closeModal();
    history.length=0;
    S.recent=S.recent.filter(x=>x.appid!==g.appid || x.user!==user);
    say(user+' wycofuje zgłoszenie · '+name(g));
    refresh();
  });
}

function receive({name:user,userId,text,sentAt}) {
  const uid=String(userId);
  const t=text.trim();
  const cmd=S.settings.command.toLowerCase();
  if (t.toLowerCase().startsWith(cmd+' ')) {
    const arg=t.slice(cmd.length).trim();
    if (arg.toLowerCase()==='cofnij') return withdraw(user,uid);
    return submit(user,steamId(arg),uid);
  }
  if (S.act!==3 || S.paused || busy || spinning || !S.format || (S.format==='review' && S.rv.done)) return;
  if (sentAt && Math.abs(Date.now()-sentAt)<60000 && sentAt<voteSince) return;
  const m=t.match(/^!([a-z])([1-5])?$/i);
  if (!m) return;
  const g=byCode(m[1]);
  if (!g) return;
  const n=Number(m[2] || 0);
  let votes;
  if (S.format==='review') {
    if (g!==S.games[S.rv.idx] || !n) return;
    votes=g.votes;
  } else if (S.format==='bracket' || S.format==='koth') {
    if (n || !duelPair()?.includes(g.appid)) return;
    votes=S.dvotes;
  } else if (S.format==='elim') {
    if (n || !S.el.alive.includes(g.appid)) return;
    votes=S.el.votes;
  } else return;
  if (!S.settings.allowVoteChange && Object.hasOwn(votes,uid)) return;
  const value=n||g.code;
  if (votes[uid]===value) return;
  votes[uid]=value;
  scheduleSave();
  pulse(g.code);
  update();
}

function pulse(code) {
  for (const el of $$(`[data-code="${code}"] .L, .L[data-code="${code}"]`)) {
    el.classList.remove('pulse'); void el.offsetWidth; el.classList.add('pulse');
  }
}

// ---------- render orchestration ----------
let curKey = '';
let busy = false;
function screenKey() {
  if (S.act === 1) return 'collect';
  if (S.act === 2) return 'pool:' + S.games.map((g) => g.appid + (D(g) ? 1 : 0)).join();
  if (S.act === 4) return 'final:' + S.final?.winner + ':' + S.played.some(p=>p.appid===S.final.winner);
  if (!S.format) return 'formats';
  if (S.format === 'review') { const g = S.games[S.rv.idx]; return S.rv.done ? 'rank' : `rv:${g?.appid}:${D(g || {}) ? 1 : 0}`; }
  if (S.format === 'bracket') { const m = curMatch(); return `br:${S.br.hist.length}:${m ? m.a + m.b : 'end'}`; }
  if (S.format === 'koth') return `koth:${S.koth.history.length}`;
  if (S.format === 'elim') return `el:${S.el.round}`;
  if (S.format === 'wheel') return 'wheel:'+S.wh.spin+':'+S.wh.mode+':'+S.wh.weight;
  return 'x';
}
function refresh(force) {
  scheduleSave();
  app.classList.toggle('reduced',S.settings.reduced);
  const key = screenKey();
  renderTop();
  renderStrip();
  if (key !== curKey) voteSince=Date.now();
  if (force || key !== curKey) { curKey = key; build(); } else update();
}
function build() {
  const stage = $('#stage');
  killMedia(stage);
  const scr = document.createElement('div');
  scr.className = 'screen enter';
  stage.replaceChildren(scr);
  if (S.act === 1) buildCollect(scr);
  else if (S.act === 2) buildPool(scr);
  else if (S.act === 4) buildFinal(scr);
  else if (!S.format) buildFormats(scr);
  else ({ review: S.rv.done ? buildRank : buildReview, bracket: buildDuel, koth: buildDuel, elim: buildElim, wheel: buildWheel })[S.format](scr);
  for (const el of $$('div[data-open],tr[data-pick-final],.dcard,.et',scr)) {
    el.tabIndex=0;
    el.setAttribute('role','button');
  }
  update();
  requestAnimationFrame(() => fitTags(stage));
  setTimeout(() => fitTags(stage), 600);
}
function update() {
  if (S.act === 1) return updateCollect();
  if (S.act !== 3 || !S.format) return;
  if (S.format === 'review' && !S.rv.done) updateReview();
  if (S.format === 'bracket' || S.format === 'koth') updateDuel();
  if (S.format === 'elim') updateElim();
}
// hide tags that do not fit completely on one line instead of cutting them in half
function fitTags(root = document) {
  for (const box of root.querySelectorAll('.tags:not(.all)')) {
    const kids = [...box.children];
    kids.forEach((k) => (k.style.display = ''));
    kids.forEach((k) => { if (k.offsetTop > 2) k.style.display = 'none'; });
  }
}
document.fonts?.ready.then(() => fitTags());
addEventListener('resize', () => fitTags());
function killMedia(root) {
  for (const v of root.querySelectorAll('video')) { try { v.pause(); } catch {} if (v._hls) v._hls.destroy(); v.removeAttribute('src'); }
}

function renderTop() {
  app.classList.toggle('no-strip', S.act === 2);
  $$('#steps li').forEach((li) => {
    const a = Number(li.dataset.act);
    li.classList.toggle('on', a === S.act);
    li.classList.toggle('done', a < S.act);
  });
  $('#undo').disabled = !history.length;
  const current = $('#steps .on');
  $$('#steps li').forEach(li=>li.setAttribute('aria-current',li===current?'step':'false'));

  $('#msg').textContent = S.act===3 && S.format && S.format!=='wheel' && !(S.format==='review' && S.rv.done)
    ? (S.paused?'Głosowanie wstrzymane':'Głosowanie otwarte') : '';
  updateChannel();
}

// ---------- strip ----------
function renderStrip() {
  const row = $('#strip');
  $('#strip-title').textContent = S.act === 1 ? `Pula · ${S.games.length}/${S.settings.limit}` : 'Gry';
  if (!S.games.length) { row.classList.remove('dense'); row.innerHTML = `<div class="strip-empty">Tu pojawią się zgłoszone gry z literami do głosowania</div>`; return; }
  $('.strip-empty', row)?.remove();
  row.classList.toggle('dense',S.games.length>10);
  row.style.setProperty('--cols',Math.min(12,Math.ceil(S.games.length/2)));
  const active = activeCodes();
  const seen = new Set();
  for (const g of S.games) {
    seen.add(g.appid);
    let t = row.querySelector(`[data-appid="${g.appid}"]`);
    if (!t) {
      t = document.createElement('button');
      t.className = 'tile new';
      t.dataset.appid = g.appid;
      t.dataset.code = g.code;
      row.appendChild(t);
      setTimeout(() => t.classList.remove('new'), 700);
    }
    const html = `${art(g)}<span class="L">${g.code}</span>${g.support.length ? `<span class="sup">+${g.support.length}</span>` : ''}${g.streamer ? `<span class="sc">★${g.streamer}</span>` : ''}`;
    if (t._h !== html) { t.innerHTML = html; t._h = html; }
    t.classList.toggle('on', active.includes(g.code));
    t.classList.toggle('out', S.act !== 1 && S.final?.winner!==g.appid && !!g.out);
    t.title = name(g);
    t.setAttribute('aria-label',g.code+' · '+name(g));
    if (row.children[S.games.indexOf(g)] !== t) row.insertBefore(t,row.children[S.games.indexOf(g)] || null);
  }
  for (const t of $$('.tile', row)) if (!seen.has(t.dataset.appid)) t.remove();
}
function activeCodes() {
  if (S.act !== 3) return S.act === 4 && S.final ? [G(S.final.winner)?.code] : [];
  if (S.format==='wheel' && S.wh.result) return [G(S.wh.result)?.code];
  if (S.format === 'review' && !S.rv.done) return [S.games[S.rv.idx]?.code];
  if (S.format === 'bracket' || S.format === 'koth') return (duelPair() || []).map((a) => G(a)?.code);
  return [];
}

// ================= ACT 1: COLLECT =================
function buildCollect(scr) {
  scr.classList.add('collect');
  scr.innerHTML = `
    <div class="how">
      <div class="how-cmd"><span>${esc(S.settings.command)}</span> link do gry na Steam<small><b class="code">${esc(S.settings.command)} cofnij</b> wycofuje zgłoszenie · ta sama gra od kilku osób = <b class="code">+1</b></small></div>
      <div class="filters"><div class="flabel">Filtry nowych zgłoszeń</div><div class="dds" id="dds"></div></div>
      <div class="counter"><div class="num" id="cnt"></div><div class="bar"><i id="cnt-bar"></i></div>
        <div class="limit"><label class="flabel" for="pool-limit">Limit puli</label><div>
          <button type="button" class="btn" data-delta="-1" aria-label="Zmniejsz limit puli">−</button>
          <input id="pool-limit" type="number" inputmode="numeric" min="2" max="24" data-set="limit">
          <button type="button" class="btn" data-delta="1" aria-label="Zwiększ limit puli">+</button>
        </div></div></div>
      <form id="manual"><input autocomplete="off" aria-label="Link do gry na Steam lub ID" id="link" placeholder="Wklej link do Steam lub wpisz ID gry" required maxlength="500"><button class="btn">+ Dodaj grę</button></form>
      <div class="collect-foot">
        <div class="subs-state" id="subs-state"></div>
        <button class="btn" id="toggle-subs"></button>
        <button class="btn primary big" id="go-choose" style="margin-left:auto">Przejrzyj pulę →</button>
      </div>
    </div>
    <div class="recent"><h3>Ostatnie zgłoszenia</h3><div class="recent-list" id="recent"></div></div>`;
}
let ddShown = '';
function renderDDs() {
  const html = FILTERS.map(([k, l, opts]) => {
    const v = S.filters[k], cur = opts.find((o) => o[0] === v) || opts[0];
    return `<div class="dd ${v !== '' ? 'set' : ''}"><button class="dd-btn" ><span class="dd-l">${l}</span><span class="dd-v">${cur[1]}</span></button><div class="dd-menu">${opts.map(([ov, ol]) => `<button data-ddopt="${k}|${ov}" class="${ov === v ? 'on' : ''}">${ol}</button>`).join('')}</div></div>`;
  }).join('');
  const box = $('#dds');
  if (html !== ddShown || !box.children.length) { box.innerHTML = html; ddShown = html; }
}
let recentMax = 0, rid = 0;
function updateCollect() {
  const n = S.games.length, lim = S.settings.limit;
  const field=$('#pool-limit');
  field.min=Math.max(2,n);
  if (document.activeElement!==field) field.value=lim;
  $('[data-delta="-1"]').disabled=lim<=Number(field.min);
  $('[data-delta="1"]').disabled=lim>=24;
  $('#cnt').innerHTML = `${n}<small> / ${lim}</small>`;
  $('#cnt-bar').style.width = `${Math.min(100, (n / lim) * 100)}%`;
  renderDDs();
  const ss = $('#subs-state');
  ss.className = 'subs-state' + (S.subsOpen ? '' : ' closed');
  ss.innerHTML = `<i></i>${S.subsOpen ? (n>=lim?'PULA PEŁNA':'ZGŁOSZENIA OTWARTE') : 'ZGŁOSZENIA ZAMKNIĘTE'}`;
  $('#toggle-subs').textContent = S.subsOpen ? 'Wstrzymaj' : 'Otwórz ponownie';
  $('#go-choose').disabled = !n;
  $$('#manual input,#manual button').forEach(el=>el.disabled=!S.subsOpen);
  const html = S.recent.slice(0, 10).map((r) => {
    const nw = r.id > recentMax ? ' fresh' : '';
    if (r.type === 'rej') return `<div class="rrow rej${nw}"><span class="x">✕</span><span>${esc(r.text)}</span></div>`;
    const g = G(r.appid);
    if (!g) return '';
    return `<div class="rrow${nw} ${r.type === 'sup' ? 'sup' : ''}" data-open="${g.appid}" data-sup="${r.type === 'sup' ? '+1 poparcie' : ''}"><span class="L">${g.code}</span>${art(g)}<span class="t">${title(g)}</span><span class="who">${esc(r.user)}</span></div>`;
  }).join('') || '<div class="rrow rej"><span></span><span id="chat-hint">Połącz Twitch u góry lub dodaj grę ręcznie.</span></div>';
  if ($('#recent')._html!==html) {
    $('#recent').innerHTML=html; $('#recent')._html=html;
    for (const row of $$('#recent [data-open]')) {
      row.tabIndex=0;
      row.setAttribute('role','button');
    }
  }
  updateChannel();
  recentMax = Math.max(recentMax, S.recent[0]?.id || 0);
}

// ================= ACT 2: POOL REVIEW =================
function addPlayed(appid, nm) { if (!S.played.some((p) => p.appid === appid)) S.played.push({ appid, name: nm }); }
function resetFormat() {
  S.paused = !S.settings.autoVote;
  S.format = null; S.final = null; S.br = S.koth = S.el = null;
  S.dvotes = {}; S.wh.result = null; S.wh.dropped=[]; S.wh.spin=0;
  S.games.forEach(g=>g.out=false);
}
function removeGame(id) {
  S.games = S.games.filter(g=>g.appid!==id);
  S.recent = S.recent.filter(r=>r.appid!==id);
  if (S.act>=3) {
    resetFormat();
    S.act = S.games.length<2 ? 2 : 3;
  }
}
function markPlayed(appid) {
  const g = G(appid); if (!g) return;
  const nm = name(g);
  commit(() => { addPlayed(appid, nm); removeGame(appid); });
  say(`${nm} oznaczona jako grana wcześniej — nie da się jej ponownie zgłosić`);
}
function buildPool(scr) {
  scr.classList.add('fmt');
  const n = S.games.length;
  scr.classList.toggle('compact',n>10);
  scr.innerHTML = `<div class="fmt-head"><div><div class="kicker">Przegląd puli</div><h1>${n} ${n === 1 ? 'gra' : [2,3,4,22,23,24].includes(n) ? 'gry' : 'gier'} w puli</h1></div>
      <span class="sub">Kliknij okładkę, żeby zobaczyć szczegóły</span>
      <div class="sp"><button class="btn" data-act="reopen">← Wznów zgłoszenia</button>
      ${n === 1 ? `<button class="btn primary" data-pick-final="${S.games[0].appid}">Wybierz grę →</button>` : `<button class="btn primary" id="go-formats" ${!n?'disabled':''}>Dalej do wyboru →</button>`}</div></div>
    <div class="pg">${S.games.map((g) => `
      <div class="pgc" data-open="${g.appid}">
        <div class="em">${art(g)}<span class="L">${g.code}</span>
          <div class="pga">${!nsfw(g)?`<button class="pbtn" data-hide="${g.appid}" title="Ukryj materiały tej gry">18+</button>`:''}<button class="pbtn" data-played="${g.appid}" title="Oznacz jako graną wcześniej — zniknie z puli i nie da się jej ponownie zgłosić">✓ Grana</button><button class="pbtn x" data-remove="${g.appid}" title="Usuń z puli">✕</button></div></div>
        <div class="ei"><div class="t">${title(g)}</div>
          <div class="meta">${metaHtml(g, ['steam', 'price'])}</div>
          <div class="by">${ico('user')}${esc(g.by)}${g.support.length ? ` <span class="supc">+${g.support.length}</span>` : ''}</div></div>
      </div>`).join('')}</div>`;
}

// ================= ACT 3: FORMAT PICKER =================
const FORMATS = [
  ['review', '⭐', 'Ocena', 'Przechodzisz po kolei przez wszystkie gry. Ty dajesz gwiazdki, czat ocenia osobno. Na końcu ranking.', '!A1 … !A5', (n) => n <= 10],
  ['bracket', '🏆', 'Drabinka', 'Gry walczą parami. Zwycięzca idzie dalej, aż zostanie jedna.', '!A lub !B', (n) => n >= 4 && n <= 16],
  ['koth', '👑', 'Król wzgórza', 'Zwycięzca zostaje na tronie i broni się przed kolejnymi grami.', '!A lub !B', (n) => n >= 3 && n <= 8],
  ['elim', '🔥', 'Eliminacja', 'Wszystkie gry naraz. Czat głosuje na ulubione, najsłabsze odpadają co rundę.', '!A (ulubiona)', (n) => n > 8],
  ['wheel', '🎡', 'Koło', 'Wylosuj zwycięzcę lub eliminuj po jednej grze, aż zostanie ostatnia.', 'brak głosowania', () => false],
];
function buildFormats(scr) {
  scr.classList.add('formats');
  const n = S.games.filter((g) => !g.out).length;
  scr.innerHTML = `
    <div class="formats-head"><div><h1>Jak wybieramy? <small>${n} w puli</small></h1></div></div>
    <div class="fcards">${FORMATS.map(([k, ico, t, d, v, rec]) => `
      <button class="fcard" data-format="${k}">
        ${rec(n) ? '<span class="rec">POLECANE</span>' : '<span class="rec" style="visibility:hidden">.</span>'}
        <span class="ico">${ico}</span><h2>${t}</h2><p>${d}</p>
        <span class="vote">Czat: <b>${v.replace(/!([AB])/g,(_,letter)=>'!'+S.games[letter==='A'?0:1].code)}</b></span>
      </button>`).join('')}</div>`;
}
function startFormat(k) {
  commit(() => {
    resetFormat();
    S.format = k;
    S.dvotes = {};
    const ids = S.games.filter((g) => !g.out).map((g) => g.appid);
    if (k === 'review') S.rv = { idx: 0, done: false, sort: 'combined' };
    if (k === 'bracket') S.br = createBracket(shuffle(ids));
    if (k === 'koth') { const q = shuffle(ids); S.koth = { champ: q[0], queue: q.slice(1), wins: 0, history: [] }; }
    if (k === 'elim') S.el = { alive: ids, votes: {}, marked: [], round: 1, outOrder: [] };
  });
}
function fmtHead(titleTxt, sub) {
  const vote = S.format!=='wheel' && !(S.format==='review' && S.rv.done);
  return `<div class="fmt-head"><div><div class="kicker">${esc(FORMATS.find((f) => f[0] === S.format)[2])}</div><h1>${titleTxt}</h1></div><span class="sub">${sub}</span>
    <div class="sp">${vote?`<button class="btn" data-act="pause" aria-pressed="${!!S.paused}">${S.paused?'Wznów głosy':'Wstrzymaj głosy'}</button>`:''}<button class="btn" data-act="change-format">Zmień format</button><button class="btn" data-act="to-final">Wybierz zwycięzcę →</button></div></div>`;
}

// ---------- review ----------
function buildReview(scr) {
  scr.classList.add('fmt');
  const g = S.games[S.rv.idx];
  const d = D(g);
  scr.innerHTML = `${fmtHead(`Gra ${S.rv.idx + 1} z ${S.games.length}`, '')}
    <div class="fmt-body">
      <div class="rv">
        <div class="rv-media" id="rv-media" data-code="${g.code}">${art(g,'hero')}<span class="L xxl">${g.code}</span></div>
        <div class="rv-info">
          <div style="min-width:0"><h2>${title(g)}</h2>
            <div class="meta">${metaHtml(g)}</div>
            <div class="tags">${tagsHtml(g, 8)}</div></div>
          <button class="btn" data-open="${g.appid}">Szczegóły</button>
        </div>
      </div>
      <div class="col">
        <h3>Twoja ocena</h3>
        <div class="stars" id="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-rate="${n}" aria-label="Ocena ${n} z 5">★</button>`).join('')}</div>
        <h3 style="margin-top:8px">Ocena czatu</h3>
        <div class="howvote">Pisz <b>!${g.code}1</b> … <b>!${g.code}5</b></div>
        <div class="avgbig"><b id="avg">—</b><span class="muted" id="avgn"></span></div>
        <div class="hist" id="hist">${[1, 2, 3, 4, 5].map((n) => `<div class="hcol"><div class="hbar"><i></i></div><span>0</span><em>${n}★</em></div>`).join('')}</div>
        <div class="grow"></div>
        <div style="display:grid;grid-template-columns:1fr 1.6fr;gap:10px">
          <button class="btn" data-act="rv-prev" ${S.rv.idx === 0 ? 'disabled' : ''}>←</button>
          <button class="btn primary" data-act="rv-next">${S.rv.idx >= S.games.length - 1 ? 'Ranking →' : 'Dalej →'}</button>
        </div>
      </div>
    </div>`;
  const t = d?.trailers?.[0];
  if (t && !nsfw(g)) {
    const media = $('#rv-media');
    const v = document.createElement('video');
    v.playsInline = true; v.controls = true; v.muted = true; v.poster = t.poster;
    media.prepend(v);
    media.querySelector('img')?.remove();
    attachVideo(v, t, { autoplay: S.settings.autoplay, muted: S.settings.muted });
  }
}
function voteCount(n) {
  const form = new Intl.PluralRules('pl').select(n);
  return n+' '+(form==='one'?'głos':form==='few'?'głosy':'głosów');
}
function updateReview() {
  const g = S.games[S.rv.idx];
  $$('#stars button').forEach((b) => b.classList.toggle('on', g.streamer >= Number(b.dataset.rate)));
  const vals = Object.values(g.votes);
  const hist = [1, 2, 3, 4, 5].map((n) => vals.filter((v) => v === n).length);
  const max = Math.max(1, ...hist);
  $('#avg').textContent = f1(avg(g));
  $('#avgn').textContent = voteCount(vals.length);
  $$('#hist .hcol').forEach((c, i) => { $('i', c).style.height = `${(hist[i] / max) * 100}%`; $('span', c).textContent = hist[i]; });
}
function rate(n) {
  const g = S.games[S.rv.idx];
  commit(() => { g.streamer = g.streamer === n ? null : n; });
  const b = $(`#stars [data-rate="${n}"]`);
  b?.classList.add('pop');
  setTimeout(() => b?.classList.remove('pop'), 300);
}

// ---------- ranking ----------
const SORTS = [['combined', 'Razem'], ['streamer', 'Ty'], ['chat', 'Czat'], ['steam', 'Steam']];
const sortVal = (g, k) => (k === 'combined' ? combined(g) : k === 'streamer' ? g.streamer : k === 'chat' ? avg(g) : D(g)?.reviews?.percent ?? null);
const ranked = (k = S.rv.sort) => [...S.games].filter((g) => !g.out).sort((a, b) => (sortVal(b, k) ?? -1) - (sortVal(a, k) ?? -1));
function buildRank(scr) {
  scr.classList.add('fmt');
  const rows = ranked();
  scr.innerHTML = `${fmtHead('Ranking', 'Kliknij grę, aby wybrać zwycięzcę')}
    <div class="rank-wrap">
      <div class="sortbar"><span class="muted" style="font:600 18px var(--mono)">SORTUJ:</span>${SORTS.map(([k, l]) => `<button class="chipbtn ${S.rv.sort === k ? 'on' : ''}" data-sort="${k}">${l}</button>`).join('')}<button class="btn" data-act="rv-back" style="margin-left:auto">← Wróć do oceniania</button></div>
      <div class="rank-scroll"><table class="rank"><thead><tr><th>#</th><th></th><th>Gra</th><th>Ty</th><th>Czat</th><th>Steam</th><th>Głosy</th><th title="Średnia Twojej oceny i średniej czatu. Przy jednej ocenie liczy się tylko ona.">Razem ⓘ</th></tr></thead><tbody>
      ${rows.map((g, i) => `<tr class="${i === 0 ? 'first' : ''}" data-pick-final="${g.appid}"><td class="n">${i + 1}</td><td><span class="L s">${g.code}</span></td><td class="title">${title(g)}</td><td class="num">${g.streamer ? '★' + g.streamer : '—'}</td><td class="num">${f1(avg(g))}</td><td class="num">${D(g)?.reviews && !nsfw(g) ? D(g).reviews.percent + '%' : '—'}</td><td class="num">${Object.keys(g.votes).length}</td><td class="num" style="color:var(--accent)">${f1(combined(g))}</td></tr>`).join('')}
      </tbody></table></div>
    </div>`;
}

// ---------- duel (bracket + koth) ----------
function shuffle(a) { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function createBracket(ids) {
  let size = 1; while (size < ids.length) size *= 2;
  let seeds = [1]; while (seeds.length < size) { const n = seeds.length * 2 + 1; seeds = seeds.flatMap((x) => [x, n - x]); }
  const slots = seeds.map((s) => ids[s - 1] || null);
  const rounds = [[]];
  for (let i = 0; i < size; i += 2) rounds[0].push({ a: slots[i], b: slots[i + 1], w: null });
  for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, w: null })));
  for (const m of rounds[0]) if (!m.a || !m.b) { m.w = m.a || m.b; m.bye = true; }
  const br = { rounds, hist: [] };
  propagate(br);
  return br;
}
function propagate(br) {
  for (let r = 0; r < br.rounds.length - 1; r++) br.rounds[r].forEach((m, i) => { br.rounds[r + 1][i >> 1][i % 2 ? 'b' : 'a'] = m.w; });
}
function curMatch() {
  if (!S.br) return null;
  for (let r = 0; r < S.br.rounds.length; r++) for (let i = 0; i < S.br.rounds[r].length; i++) {
    const m = S.br.rounds[r][i]; if (m.a && m.b && !m.w) return { r, i, ...m };
  }
  return null;
}
function roundName(r) { const left = S.br.rounds.length - r; return left === 1 ? 'Finał' : left === 2 ? 'Półfinał' : left === 3 ? 'Ćwierćfinał' : `1/${2 ** (left - 1)} finału`; }
function duelPair() {
  if (S.format === 'bracket') { const m = curMatch(); return m ? [m.a, m.b] : null; }
  if (S.format === 'koth') return S.koth.queue.length ? [S.koth.champ, S.koth.queue[0]] : null;
  return null;
}
function buildDuel(scr) {
  scr.classList.add('fmt');
  const pair = duelPair();
  if (!pair) { scr.innerHTML = `${fmtHead('Rozstrzygnięte', '')}<div style="display:grid;place-items:center"><button class="btn primary big" data-act="to-final">Pokaż finał →</button></div>`; return; }
  const [A, B] = pair.map(G);
  let head, sub, side;
  if (S.format === 'bracket') {
    const m = curMatch();
    const inRound = S.br.rounds[m.r].filter((x) => !x.bye);
    head = `${roundName(m.r)}`;
    sub = `Mecz ${inRound.indexOf(S.br.rounds[m.r][m.i]) + 1} z ${inRound.length} · kliknij zwycięzcę`;
    side = `<h3>Drabinka</h3>${m.r===0 && S.br.rounds[0].some(x=>x.bye) ? `<small>Wolny los · ${S.br.rounds[0].filter(x=>x.bye).map(x=>G(x.w).code).join(', ')}</small>` : ''}<div class="mb">${S.br.rounds.map((rd, r) => (r < m.r ? '' : `<div class="mb-round">${roundName(r)}</div><div class="${r > m.r ? 'mb-grid' : 'mb-list'}">${rd.filter((x) => !x.bye || r > 0).map((x) => mbRow(x, r === m.r && rd.indexOf(x) === m.i)).join('')}</div>`)).join('')}</div>`;
  } else {
    head = 'Obrońca kontra pretendent';
    sub = `pozostało pretendentów: ${S.koth.queue.length}`;
    side = `<h3>Tron</h3><div class="crown">👑 <span class="L s">${A.code}</span><span class="streak">seria ${S.koth.wins}</span></div>
      <h3 style="margin-top:10px">Kolejka</h3><div class="queue">${S.koth.queue.slice(0, 9).map((id, k) => `<div class="qrow ${k === 0 ? 'first' : ''}"><span class="L s">${G(id).code}</span>${k === 0 ? 'walczy teraz' : esc(nsfw(G(id)) ? 'Gra 18+' : name(G(id)))}</div>`).join('')}${S.koth.queue.length > 9 ? `<div class="muted">+${S.koth.queue.length - 9} więcej</div>` : ''}</div>
      <div class="muted" style="font-size:19px">Przegrany odpada z gry.</div>`;
  }
  scr.innerHTML = `${fmtHead(head, sub)}
    <div class="fmt-body">
      <div class="duel">${dcard(A, 'l', '1')}<div class="vs">VS</div>${dcard(B, 'r', '2')}</div>
      <div class="col">${side}</div>
    </div>`;
  $$('.dcard video', scr).forEach((v) => attachVideo(v, { micro: v.dataset.micro }, { autoplay: true, muted: true, loop: true }));
}
function mbRow(m, cur) {
  const c = (id) => (id ? G(id)?.code : '?');
  const cls = (id) => (!id ? 'q' : m.w ? (m.w === id ? 'w' : 'l') : '');
  return `<div class="mb-match ${cur ? 'cur' : ''}"><span class="${cls(m.a)}">${c(m.a)}</span><span class="x">vs</span><span class="${cls(m.b)}">${m.bye ? '—' : c(m.b)}</span></div>`;
}
function dcard(g, side, key) {
  const t = D(g)?.trailers?.[0];
  const media = nsfw(g) || !S.settings.autoplay || !t?.micro ? art(g, 'hero') : `<video muted loop playsinline data-micro="${esc(t.micro)}" poster="${esc(D(g).hero || D(g).header)}"></video>`;
  return `<div class="dcard slidein-${side}" data-duel="${g.appid}" data-code="${g.code}">
    <div class="dm" >${media}<span class="L xl">${g.code}</span></div>
    <div class="di">
      <h2>${title(g)}</h2>
      <div class="meta">${metaHtml(g, ['steam', 'price', 'user'])}</div>
      <div class="tags">${tagsHtml(g, 4)}</div>
      <div class="dvote"><span class="cmd">!${g.code}</span><div class="trk"><i></i></div><span class="pct">—</span></div>
      <div style="display:flex;justify-content:space-between;align-items:center"><span class="leadtag">▲ PROWADZI</span><span class="pickhint"><kbd>${key}</kbd></span></div>
    </div>
    <div class="stamp">ODPADA</div>
  </div>`;
}
function updateDuel() {
  const pair = duelPair();
  if (!pair) return;
  const codes = pair.map((a) => G(a).code);
  const v = Object.values(S.dvotes);
  const c = codes.map((k) => v.filter((x) => x === k).length);
  const t = c[0] + c[1];
  $$('.dcard').forEach((el, i) => {
    const p = t ? Math.round((c[i] / t) * 100) : 0;
    $('.trk i', el).style.width = `${p}%`;
    $('.pct', el).textContent = t ? `${p}% · ${c[i]}` : '0';
    el.classList.toggle('lead', t > 0 && c[i] > c[1 - i]);
  });
}
async function pickDuel(appid) {
  if (busy) return;
  const pair = duelPair();
  if (!pair || !pair.includes(appid)) return;
  busy = true;
  const loser = pair.find((a) => a !== appid);
  $(`.dcard[data-duel="${appid}"]`)?.classList.add('win');
  $(`.dcard[data-duel="${loser}"]`)?.classList.add('lose');
  banner(`Wybrano: ${G(appid).code}`);
  await sleep(S.settings.reduced ? 0 : 1000);
  busy = false;
  commit(() => {
    S.paused = !S.settings.autoVote;
    S.dvotes = {};
    if (S.format === 'bracket') {
      const m = curMatch();
      S.br.rounds[m.r][m.i].w = appid;
      S.br.hist.push(1);
      propagate(S.br);
      G(loser).out = true;
    } else {
      const k = S.koth;
      k.history.push({ a: k.champ, b: k.queue[0], w: appid });
      k.queue.shift();
      if (appid !== k.champ) { k.champ = appid; k.wins = 1; } else k.wins++;
      G(loser).out = true;
    }
    if (!duelPair()) setFinal(appid);
  });
}

// ---------- elimination ----------
function buildElim(scr) {
  scr.classList.add('fmt');
  const e = S.el;
  const n = e.alive.length;
  const cols = n > 12 ? 6 : n > 8 ? 5 : n > 4 ? 4 : n;
  const rows = Math.ceil(n / cols);
  scr.innerHTML = `${fmtHead(`Runda ${e.round}`, `W grze: ${n}`)}
    <div class="fmt-body">
      <div class="eg" style="grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr))">${e.alive.map((id) => { const g = G(id); return `
        <div class="et" data-el="${id}" data-code="${g.code}"><div class="em">${art(g)}<span class="L">${g.code}</span></div>
          <div class="ei"><div class="t">${title(g)}</div><div class="vm"><div class="trk"><i></i></div><b>0</b></div></div></div>`; }).join('')}</div>
      <div class="col">
        <div class="howvote">Czat głosuje na ulubioną grę, np. <b>!${G(e.alive[0]).code}</b></div><div class="muted">Kliknij gry do odrzucenia. Ponowne kliknięcie cofa zaznaczenie.</div>
        <div class="grow"></div>
        <div class="muted" id="el-info" style="font:600 20px var(--mono)"></div>
        <button class="btn" data-act="el-auto" id="el-auto"></button>
        <button class="btn primary" data-act="el-go" id="el-go"></button>
      </div>
    </div>`;
}
const elK = () => Math.max(1, Math.floor(S.el.alive.length / 2));
function elCounts() { const v = Object.values(S.el.votes); return Object.fromEntries(S.el.alive.map((id) => [id, v.filter((x) => x === G(id).code).length])); }
function updateElim() {
  const c = elCounts(), tot = Object.values(c).reduce((a, b) => a + b, 0);
  $$('.et').forEach((t) => {
    const id = t.dataset.el;
    $('.trk i', t).style.width = `${(c[id] / (tot || 1)) * 100}%`;
    $('.vm b', t).textContent = tot ? `${c[id]} · ${Math.round((c[id] / tot) * 100)}%` : '0';
    t.classList.toggle('marked', S.el.marked.includes(id));
  });
  $('#el-info').textContent = `${voteCount(tot)} · oznaczone: ${S.el.marked.length}`;
  $('#el-auto').textContent = `Zaznacz najsłabsze (${elK()})`;
  $('#el-auto').disabled = !tot;
  $('#el-go').textContent = `Odrzuć oznaczone (${S.el.marked.length}) ►`;
  $('#el-go').disabled = !S.el.marked.length;
}
function elToggle(id) {
  const e = S.el;
  if (e.marked.includes(id)) e.marked = e.marked.filter((x) => x !== id);
  else if (e.marked.length < e.alive.length - 1) e.marked.push(id);
  else return say('Musi zostać przynajmniej jedna gra', true);
  updateElim();
}
function elAuto() {
  const c = elCounts();
  const sorted = [...S.el.alive].sort((a,b)=>c[a]-c[b]);
  const cutoff = c[sorted[elK()]];
  if (!S.paused) $('[data-act=pause]').click();
  S.el.marked = sorted.filter(id=>c[id]<cutoff);
  if (S.el.marked.length < elK()) say('Remis. Głosy wstrzymane. Wskaż ręcznie, kto odpada.');
  else say('Głosy wstrzymane. Sprawdź zaznaczenie i zatwierdź.');
  updateElim();
}
async function elGo() {
  const e = S.el;
  if (busy || !e.marked.length) return;
  busy = true;
  e.marked.forEach((id) => $(`.et[data-el="${id}"]`)?.classList.add('gone'));
  await sleep(S.settings.reduced ? 0 : 400);
  busy = false;
  const marked = [...e.marked];
  commit(() => {
    for (const id of marked) G(id).out = true;
    e.alive = e.alive.filter((id) => !marked.includes(id));
    S.paused = !S.settings.autoVote;
    e.outOrder.push(marked); e.marked = []; e.votes = {}; e.round++;
    if (e.alive.length === 1) setFinal(e.alive[0]);
  });
  say(`Odpadło: ${marked.map((id) => G(id).code).join(', ')}`);

}

// Wheel probabilities and displayed sector sizes use the same normalized weights.
const TAU=Math.PI*2;
const palette=['#ff4428','#f2ede4','#36363c','#b2aa9d'];
let spinning=false;
function wheelEntries() {
  const {weight,mode}=S.wh;
  const list=S.games.filter(g=>!g.out);
  const values=list.map(g=>weight==='combined'?combined(g):weight==='steam'?D(g)?.reviews?.percent:
    weight==='support'?1+g.support.length:1);
  const chances=probabilities(values,mode==='last');
  let start=0;
  return list.map((g,i)=>{
    const chance=chances[i];
    const sw=chance*TAU;
    const color=i===list.length-1 && i%4===0 ? 2 : i%4;
    const entry={g,chance,start,sw,mid:start+sw/2,color};
    start+=sw;
    return entry;
  });
}

function buildWheel(scr) {
  scr.classList.add('fmt','lottery');
  const wh=S.wh, last=wh.mode==='last', entries=wheelEntries();
  const result=G(wh.result);
  const dropped=wh.dropped.map(G).reverse();
  const modeButton=(key,label)=>`<button data-mode="${key}" aria-pressed="${key===wh.mode}">${label}</button>`;
  const reasons={equal:'Każda gra ma równą szansę.',combined:'Waga zależy od oceny łącznej.',steam:'Waga zależy od odsetka pozytywnych recenzji.',support:'Waga to zgłoszenie i każde poparcie.'};
  scr.innerHTML=`<div class="fmt-head"><div><div class="kicker">Koło fortuny</div><h1>${last?'Kto zostanie do końca?':'Co dziś gramy?'}</h1></div>
    <div class="wheel-modes">${modeButton('win','Losuj zwycięzcę')}${modeButton('last','Ostatnia zostaje')}</div>
    <div class="sp"><button class="btn" data-act="change-format">Zmień format</button></div></div>
    <div class="wheel-layout">
      <section class="col wheel-left"><div class="kicker">${last?'Losowanie '+(dropped.length+1):'Jedno losowanie'}</div>
        <h2>${last?'Wylosowana odpada':'Wylosowana wygrywa'}</h2>
        <div class="counter-line">W grze <b>${entries.length}</b>${last?' / '+S.games.length:''}</div>
        <div id="wres" aria-live="polite">
          ${result ? `<div class="kicker">Zwycięzca</div><div class="wheel-art">${art(result)}</div><h2 class="result-name">${title(result)}</h2>
            <div class="tools"><button class="btn" id="spin-again">Ponów</button><button class="btn primary" data-pick-final="${result.appid}">Do finału →</button></div>` :
            dropped.length ? `<div class="kicker">Ostatnio odpadła</div><div class="wheel-art">${art(dropped[0])}</div><h2 class="result-name">${title(dropped[0])}</h2>` :
            `<p>${last?'Po każdym obrocie z koła znika jedna gra. Ostatnia przechodzi do finału.':'Zakręć kołem. Możesz przyjąć wynik albo wylosować grę ponownie.'}</p>`}
        </div>
        ${dropped.length ? `<div class="drop-list">${dropped.slice(1).map((g,i)=>`<div>${dropped.length-1-i}. ${title(g)}</div>`).join('')}</div>
          <button class="btn" data-act="reset-wheel">Przywróć wszystkie gry</button>`:''}
      </section>
      <div class="wheel"><div class="ptr" id="ptr"></div><canvas id="wc" width="1400" height="1400" aria-label="Koło z tytułami gier"></canvas><button class="spin" id="spin">Kręć</button></div>
      <section class="col probabilities">
        <h3>${last?'Ryzyko odpadnięcia':'Szansa wygranej'}</h3>
        <div class="seg">${[['equal','Równe'],['combined','Oceny'],['steam','Recenzje Steam'],['support','Poparcie +1']].map(([k,l])=>`<button data-weight="${k}" aria-pressed="${wh.weight===k}" class="${wh.weight===k?'on':''}">${l}</button>`).join('')}</div>
        <small class="muted">${reasons[wh.weight]} ${wh.weight==='equal'?'':(last?'Wyższa waga chroni grę. ':'Wyższa waga zwiększa szansę. ')+'Połowa szans jest równa. Braki zastępuje średnia.'}</small>
        <div class="wtable">${entries.map(e=>`<div class="wrow ${wh.result===e.g.appid?'hit':''}"><i style="background:${palette[e.color]}"></i><span title="${title(e.g)}">${title(e.g)}</span><b>${(e.chance*100).toLocaleString('pl-PL',{maximumFractionDigits:1})}%</b></div>`).join('')}</div>
      </section>
    </div>`;
  const target=entries.find(e=>e.g.appid===wh.result);
  drawWheel(entries,-Math.PI/2-(target || entries[0]).mid,wh.result);
  $('.wrow.hit',scr)?.scrollIntoView({block:'nearest'});
  document.fonts.ready.then(()=>{
    if (scr.isConnected && !spinning) drawWheel(entries,-Math.PI/2-(target || entries[0]).mid,wh.result);
  });
}

// Lay titles along each radius. Prefer a balanced two-line split over shrinking
// text to fit. The full title remains available in the probability list.
function wheelLabel(ctx,e,r) {
  const text=name(e.g).replace(/\s+/g,' ').trim();
  const words=text.split(' '), length=r*.61;
  let lines=[text];
  ctx.font='700 48px "IBM Plex Sans", sans-serif';
  const measure=t=>ctx.measureText(t).width;
  if (measure(text)>length && words.length>1) {
    let best=Infinity;
    for (let i=1;i<words.length;i++) {
      const pair=[words.slice(0,i).join(' '),words.slice(i).join(' ')];
      const width=Math.max(...pair.map(measure));
      if (width<best) { lines=pair; best=width; }
    }
  }
  const maxW=Math.max(1,...lines.map(measure));
  const available=r*.53*Math.min(e.sw,1);
  const size=Math.max(18,Math.min(54,48*length/maxW,available/(1.2*lines.length)));
  ctx.font=`700 ${size}px "IBM Plex Sans", sans-serif`;
  ctx.textAlign='center';ctx.textBaseline='middle';
  lines.forEach((line,i)=>{
    if (measure(line)>length) {
      while (line.length>1 && measure(line+'…')>length) line=line.slice(0,-1);
      line+='…';
    }
    ctx.fillText(line,0,(i-(lines.length-1)/2)*size*1.08);
  });
}
function drawWheel(entries,angle,hit=null) {
  const c=$('#wc');
  if (!c) return;
  const ctx=c.getContext('2d'), r=c.width/2;
  ctx.clearRect(0,0,c.width,c.height);
  ctx.save();ctx.translate(r,r);
  for (const e of entries) {
    const a=angle+e.start;
    ctx.save(); ctx.globalAlpha=hit && e.g.appid!==hit ? .32 : 1;
    ctx.beginPath();ctx.moveTo(0,0);ctx.arc(0,0,r-4,a,a+e.sw);ctx.closePath();
    ctx.fillStyle=palette[e.color];ctx.fill();
    ctx.strokeStyle='#0b0b0c';ctx.lineWidth=5;ctx.stroke();ctx.clip();
    ctx.rotate(angle+e.mid);
    ctx.translate(r*.595,0);
    if (Math.cos(angle+e.mid)<0) ctx.rotate(Math.PI);
    ctx.fillStyle=e.color===2?'#f2ede4':'#0b0b0c';
    wheelLabel(ctx,e,r);
    ctx.restore();
  }
  ctx.restore();
}
async function spin() {
  if (spinning || !$('#wc') || S.act!==3 || S.format!=='wheel') return;
  const entries=wheelEntries();
  if (entries.length<2) return;
  spinning=true;
  $$('.lottery button,#undo').forEach(b=>b.disabled=true);
  const last=S.wh.mode==='last';
  const random=crypto.getRandomValues(new Uint32Array(1))[0]/4294967296;
  const selected=entries.find(e=>random*TAU<e.start+e.sw) || entries.at(-1);
  const previous=entries.find(e=>e.g.appid===S.wh.result) || entries[0];
  const from=-Math.PI/2-previous.mid;
  const delta=5*TAU+(previous.mid-selected.mid+TAU)%TAU;
  const start=performance.now(),duration=S.settings.reduced?1:3600;
  $('#wres').innerHTML='<div class="kicker">Trwa losowanie…</div>';
  await new Promise(resolve=>{
    let prev=-1;
    const tick=now=>{
      const t=Math.max(0,Math.min(1,(now-start)/duration));
      const angle=from+delta*(1-(1-t)**4);
      const pointer=((-Math.PI/2-angle)%TAU+TAU)%TAU;
      const i=entries.findIndex(e=>pointer<e.start+e.sw);
      if (prev!==i) {
        prev=i;
        const p=$('#ptr');p.classList.remove('tick');void p.offsetWidth;p.classList.add('tick');
      }
      drawWheel(entries,angle,t===1?selected.g.appid:null);
      if (t===1) resolve(); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const g=selected.g;
  if (last && !S.settings.reduced) {
    $('#wres').innerHTML=`<div class="kicker">Odpada</div><h2 class="result-name">${title(g)}</h2>`;
    await sleep(900);
  }
  spinning=false;
  commit(()=>{
    if (last) {
      g.out=true;
      S.wh.dropped.push(g.appid);
      if (entries.length===2) {
        const winner=S.games.find(game=>!game.out);
        S.wh.result=winner.appid;
        setFinal(winner.appid);
      }
    } else S.wh.result=g.appid;
    S.wh.spin++;
  });
  if (last && S.act===4) say('Ostatnia odpada · '+name(g));
}


// ================= ACT 4: FINAL =================
// order of games from best to worst according to the current format
function placements() {
  if (S.format === 'review') return ranked().filter(g=>sortVal(g,S.rv.sort)!=null).map((g) => g.appid);
  if (S.format === 'bracket') {
    const sc = {};
    S.br.rounds.forEach((rd, r) => rd.forEach((m) => {
      for (const id of [m.a, m.b]) if (id) sc[id] = Math.max(sc[id] ?? 0, r);
      if (m.w) sc[m.w] = Math.max(sc[m.w] ?? 0, r + 1);
    }));
    return Object.keys(sc).sort((a, b) => sc[b] - sc[a]);
  }
  if (S.format === 'koth') {
    const k = S.koth, wins = {};
    k.history.forEach((h) => (wins[h.w] = (wins[h.w] || 0) + 1));
    const lost = [...new Set(k.history.map((h) => (h.w === h.a ? h.b : h.a)).reverse())].filter((id) => id !== k.champ);
    return [k.champ, ...lost.sort((a, b) => (wins[b] || 0) - (wins[a] || 0))];
  }
  if (S.format === 'elim') {
    const c = elCounts();
    return [...[...S.el.alive].sort((a, b) => c[b] - c[a]), ...[...S.el.outOrder].reverse().flat()];
  }
  return S.format==='wheel' && S.wh.result ? [S.wh.result,...S.wh.dropped.slice().reverse()] : [];
}
function setFinal(winner) {
  const others = placements().filter(id=>id!==winner);
  const runners = [...new Set([...(S.final ? [S.final.winner, ...S.final.runners] : []),...others])]
    .filter(id=>id!==winner && G(id)).slice(0,4);
  S.final = {winner,runners};
  S.act = 4;
}
function toFinal(winner) {
  if (!G(winner)) return;
  closeModal();
  commit(()=>setFinal(winner));
}
function chooseWinner() {
  openModal(`<h1>Wybierz zwycięzcę</h1><p class="muted">Kliknij grę, aby zakończyć ten format i przejść do finału.</p>
    <div class="pick-list">${S.games.filter(g=>!g.out).map(g=>`<button class="btn" data-pick-final="${g.appid}"><span class="L">${g.code}</span> ${title(g)}</button>`).join('')}</div>`,'picker');
}
function formatEnded() {
  if (S.format === 'bracket') return !curMatch();
  if (S.format === 'koth') return !S.koth.queue.length;
  if (S.format === 'elim') return S.el.alive.length <= 1;
  if (S.format === 'wheel') return S.wh.mode==='last' && S.games.filter(g=>!g.out).length===1;
  return false;
}
function backToChoose() {
  if (S.act <= 2) resetFormat();
  if (S.games.length===1) { S.act=2; S.final=null; return; }
  S.act = 3; S.final = null; S.subsOpen = false;
  if (S.format && formatEnded()) resetFormat();
}
function buildFinal(scr) {
  scr.classList.add('final');
  const g = G(S.final.winner);
  const run = S.final.runners.map(G).filter(Boolean);
  scr.innerHTML = `<div class="blackout"></div>
    <div class="final-top">
      <div class="final-art">${art(g,'hero')}<span class="L xl" style="position:absolute;left:0;bottom:0">${g.code}</span></div>
      <div class="final-txt">
        <div class="kicker">Zwycięzca</div>
        <h1>${title(g)}</h1>
        <div class="meta">${metaHtml(g)}</div>
        <div class="tags">${tagsHtml(g, 6)}</div>
        <div class="row">
          <button title="Dodaj zwycięzcę do listy ogranych" class="btn primary big" data-act="play" ${S.played.some(p=>p.appid===g.appid)?'disabled':''}>${S.played.some(p=>p.appid===g.appid)?'✓ Dodano do ogranych':'Gramy! ✓'}</button>
          <button class="btn" data-act="back-choose">Wróć do wyboru</button>
          <button class="btn" data-open="${g.appid}">Szczegóły</button>
        </div>
        <div class="row"><button class="btn sm" data-act="summary">Kopiuj wynik</button>
        ${nsfw(g)?'':`<a class="btn sm" href="https://store.steampowered.com/app/${g.appid}/" target="_blank" rel="noopener">Steam ↗</a>`}
        <button class="btn sm" data-act="clear-pool">Nowa pula</button></div>
      </div>
    </div>
    ${run.length ? `<div class="podium"><div class="kicker">Pozostałe propozycje</div><div class="pod-row">${run.map((r, i) => `
      <div class="pcard" data-open="${r.appid}" style="animation-delay:${0.3 + i * 0.08}s">
        <span class="place"></span>
        <div class="pimg">${art(r)}<span class="L s">${r.code}</span></div>
        <div class="pinfo"><div class="t">${title(r)}</div><div class="meta">${metaHtml(r, ['steam'])}</div>
          <button class="btn sm" data-pick-final="${r.appid}">Wybierz zamiast</button></div>
      </div>`).join('')}</div></div>` : ''}`;
}

// ================= POPUP & SETTINGS =================
let returnTo;
function openModal(html, cls) {
  if (!$('#modal.open')) {
    returnTo = document.activeElement;
    $$('#app > header,#stage,.strip').forEach(el=>el.inert=true);
    $$('#stage video').forEach(el=>{el.wasPlaying=!el.paused; el.pause();});
  }
  const m = $('#modal');
  m.innerHTML = `<div class="mbox ${cls}" role="dialog" aria-modal="true" aria-label="${cls==='mst'?'Ustawienia':cls==='picker'?'Wybór gry':cls.includes('connection')?'Połącz Twitch':'Szczegóły gry'}"><button aria-label="Zamknij" class="btn ghost icon mclose" data-act="close">✕</button>${html}</div>`;
  m.classList.add('open');
  $('.mclose',m).focus();
  if (S.act>=3 && cls.startsWith('gp')) {
    $$('.gp-actions [data-played], .gp-actions .danger',m).forEach(b=>b.remove());
    $('.gp-actions',m).insertAdjacentHTML('beforeend','<small class="muted">Edycja puli w etapie Przegląd.</small>');
  }
}
function closeModal() {
  const m = $('#modal.open'); if (!m) return;
  killMedia(m); m.classList.remove('open'); m.innerHTML='';
  $$('#app > header,#stage,.strip').forEach(el=>el.inert=false);
  $$('#stage video').forEach(el=>{if(el.wasPlaying) el.play().catch(()=>{});});
  returnTo?.focus({preventScroll:true});
}
let gpItems = [], gpIdx = 0, gpApp = null;
function openGame(appid) {
  const g = G(appid); if (!g) return;
  const d = D(g);
  gpApp = appid;
  if (nsfw(g)) {
    openModal(`<div style="display:grid;gap:20px;justify-items:center"><div class="cens" style="width:700px;height:330px;font-size:90px">18+<small>TREŚĆ UKRYTA</small></div><h2 style="font-size:56px">${title(g)}</h2><div class="muted">zgłosił ${esc(g.by)}</div>
      <div class="gp-actions">${g.hidden?'<button class="btn" data-act="hide-game">Cofnij ręczne ukrycie</button>':''}<button class="btn" data-act="gp-copy">Skopiuj link do Steam</button><button class="btn danger" data-act="gp-remove">Usuń z puli</button><button class="btn danger" data-act="gp-black">Czarna lista</button></div></div>`, 'gp-nsfw');
    return;
  }
  gpItems = [...(d?.trailers || []).slice(0, 2).map((t) => ({ v: t, thumb: t.thumb })), ...(d?.screenshots || []).slice(0, 10).map((s) => ({ img: s.full, thumb: s.thumb }))];
  gpIdx = 0;
  openModal(`
    <div class="gp-media"><div class="gp-stage" id="gp-stage"></div>
      <div class="gp-car"><button class="arr" data-act="gp-prev">‹</button><div class="gp-thumbs" id="gp-thumbs">${gpItems.map((m, k) => `<button aria-label="Materiał ${k+1}" data-gp="${k}"><img src="${esc(m.thumb)}" alt="">${m.v ? '<span>▶</span>' : ''}</button>`).join('')}</div><button class="arr" data-act="gp-next">›</button></div></div>
    <div class="gp-info">
      <div class="gp-title"><span class="L xl">${g.code}</span><h2>${title(g)}</h2></div>
      <div class="tags all">${tagsHtml(g, 9)}</div>
      <p class="gp-desc">${esc(d?.shortDesc || '')}</p>
      <div class="facts">
        ${d?.reviews ? `<span>Steam</span><div>${esc(d.reviews.label)} · ${d.reviews.percent}%</div>` : ''}
        ${d?.platforms ? `<span>Platformy</span><div>${[d.platforms.win&&'Windows',d.platforms.mac&&'macOS',d.platforms.linux&&'Linux',d.platforms.deck===3&&'Steam Deck ✓'].filter(Boolean).join(' · ') || 'Brak danych'}</div>` : ''}
        ${d?.price ? `<span>Cena</span><div>${esc(d.price)}</div>` : ''}
        ${d?.release ? `<span>Premiera</span><div>${new Date(d.release * 1000).toLocaleDateString('pl-PL')}</div>` : ''}
        <span>Zgłosił</span><div>${esc(g.by)}${g.support.length ? ` · poparli: ${esc(g.support.join(', '))}` : ''}</div>
      </div>
      <div class="gp-actions"><button class="btn" data-act="hide-game">Ukryj jako 18+</button><button class="btn" data-played="${g.appid}">✓ Grana wcześniej</button><button class="btn danger" data-act="gp-remove">Usuń</button><button class="btn danger" data-act="gp-black">Czarna lista</button><a class="btn" href="https://store.steampowered.com/app/${g.appid}/" target="_blank" rel="noopener">Strona Steam ↗</a></div>
    </div>`, 'gp');
  if (gpItems.length<2) $('.gp-car').hidden=true;
  gpShow(0);
}
function gpShow(k) {
  if (!gpItems.length) { $('#gp-stage').innerHTML = art(G(gpApp),'hero'); return; }
  gpIdx = (k + gpItems.length) % gpItems.length;
  const st = $('#gp-stage'); killMedia(st);
  const m = gpItems[gpIdx];
  if (m.v) { st.innerHTML = `<video controls playsinline poster="${esc(m.v.poster || m.thumb)}"></video>`; attachVideo($('video', st), m.v, { autoplay: S.settings.autoplay, muted: S.settings.muted }); }
  else st.innerHTML = `<img src="${esc(m.img)}" alt="">`;
  $$('#gp-thumbs button').forEach((b, i) => b.classList.toggle('on', i === gpIdx));
  const tb = $('#gp-thumbs'), cur = $(`#gp-thumbs [data-gp="${gpIdx}"]`);
  if (tb && cur) tb.scrollLeft = cur.offsetLeft - tb.clientWidth / 2 + cur.offsetWidth / 2;
}
function openSettings() {
  const s = S.settings;
  openModal(`<div class="st"><h1 style="font-size:56px">Ustawienia</h1>
    <div class="st-cols">
      <div class="st-col"><h3>Zgłoszenia</h3>
        <label class="fld">Komenda czatu<input data-set="command" maxlength="11" value="${esc(s.command)}"></label>
        <label class="fld">Limit puli (2–24)<input type="number" min="${Math.max(S.games.length,2)}" max="24" data-set="limit" value="${s.limit}"></label>
        <label class="fld">Gier na widza<input type="number" min="1" max="24" data-set="perUser" value="${s.perUser}"></label>
        <label class="fld">Przerwa między zgłoszeniami (s)<input type="number" min="0" max="3600" data-set="cooldown" value="${s.cooldown}"></label>
        <label class="chk"><input type="checkbox" data-set="strict" ${s.strict?'checked':''}> Ukrywaj też gry z nagością</label>
        <label class="chk"><input type="checkbox" data-set="reduced" ${s.reduced?'checked':''}> Mniej animacji</label>
        <label class="chk"><input type="checkbox" data-set="autoVote" ${s.autoVote?'checked':''}> Otwieraj głosy na początku rundy</label>
        <label class="chk"><input type="checkbox" data-set="allowVoteChange" ${s.allowVoteChange?'checked':''}> Pozwalaj zmieniać głos</label></div>
      <div class="st-col"><h3>Listy</h3>
        <div class="fld">Czarna lista</div><div class="lst">${S.blacklist.map((b, i) => `<div>${esc(b.name)}<button data-unblack="${i}">usuń z listy</button></div>`).join('') || '<div class="muted">pusto</div>'}</div>
        <div class="fld" style="margin-top:10px">Już grane (${S.played.length})</div><div class="lst">${[...S.played].reverse().map((b) => `<div>${esc(b.name)}<button data-unplay="${b.appid}">usuń z listy</button></div>`).join('') || '<div class="muted">pusto</div>'}</div>
        <button class="btn" data-act="import-played">Importuj listę ogranych…</button>
        <button class="btn" data-act="export">Eksportuj listy</button><button class="btn" data-act="import">Importuj listy</button>
        <p class="muted">Listy przyjmują JSON. Ograne można dodać z pliku TXT z ID lub linkami Steam, po jednym w wierszu.</p></div>
      <div class="st-col"><h3>Dane</h3>
        <label class="fld">Proxy Steam<input data-set="proxy" type="url" value="${esc(s.proxy)}"></label>
        <div class="tools"><button class="btn sm" data-act="check-proxy">Testuj proxy</button><button class="btn sm" data-act="refresh-data">Odśwież gry</button></div>
        <label class="fld">Język Steam<select data-set="language"><option value="polish">Polski</option><option value="english" ${s.language==='english'?'selected':''}>Angielski</option></select></label>
        <label class="chk"><input type="checkbox" data-set="autoplay" ${s.autoplay?'checked':''}> Odtwarzaj automatycznie</label>
        <label class="chk"><input type="checkbox" data-set="muted" ${s.muted?'checked':''}> Wycisz zwiastuny</label>
        <p class="muted">Sesja zapisuje się lokalnie. Plik puli przenosi gry, poparcie i oceny.</p>
        <div class="tools"><button class="btn sm" data-act="backup">Eksportuj pulę</button><button class="btn sm" data-act="restore">Importuj pulę</button></div>
        <input hidden type="file" id="file" accept=".json,.txt,.csv">
        <a class="btn sm" href="legacy.html">Wersja klasyczna ↗</a>
        <div class="grow"></div><button class="btn danger" data-act="clear-pool">Wyczyść pulę (${S.games.length})</button></div>
    </div></div>`, 'mst');
}

function exportLists() {
  const blob = new Blob([JSON.stringify({played:S.played, blacklist:S.blacklist},null,2)],{type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = 'listy-gier.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
async function importLists(file, onlyPlayed) {
  if (!file) return;
  try {
    if (file.size>1000000) throw Error();
    const text = (await file.text()).trim();
    const data = /^[\[{]/.test(text) ? JSON.parse(text) : text.split(/[\n,;]+/).filter(t=>t.trim());
    const rows = Array.isArray(data) ? {played:data} : data;
    const additions = {};
    let count = 0;
    for (const key of onlyPlayed ? ['played'] : ['played','blacklist']) {
      if (!Array.isArray(rows[key]) || rows[key].length>5000) throw Error();
      const seen = new Set(S[key].map(b=>b.appid));
      additions[key]=[];
      for (const item of rows[key]) {
        const appid = steamId(String(item?.appid ?? item));
        if (!appid) throw Error();
        if (seen.has(appid)) continue;
        seen.add(appid);
        additions[key].push({appid,name:String(item.name || 'Steam #'+appid).slice(0,140)});
        count++;
      }
    }
    if (count) commit(()=>{ for (const key in additions) S[key].push(...additions[key]); });
    if ($('#modal .mst')) openSettings();
    say('Dodane pozycje: '+count+'. Listy obowiązują dla nowych zgłoszeń.');
  } catch { say('Niepoprawny plik. Sprawdź format i numery ID Steam.',true); }
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); say('Skopiowano do schowka'); }
  catch { window.prompt('Skopiuj tekst',text); }
}
function newPool() {
  invalidateSubmissions();
  closeModal();
  commit(()=>{ S={...fresh(),settings:S.settings,blacklist:S.blacklist,played:S.played}; });

}
document.addEventListener('submit',async e=>{
  if (e.target.id==='connect') {
    e.preventDefault();
    const next=channelName($('#channel-name').value);
    if (!next) return say('Podaj nazwę kanału Twitch.',true);
    return connectWithDialog(next);
  }
  if (e.target.id!=='manual') return;
  e.preventDefault();
  const field = $('#link'), value = field.value;
  const id = steamId(value);
  if (!id) return say('Podaj prawidłowy link Steam lub ID gry.',true);
  say('Sprawdzam grę…');
  const ok = await submit('Prowadzący',id,'host');
  if (field.isConnected && field.value===value) {
    if (ok) field.value='';
    say(ok || 'Sprawdź ostatnie zgłoszenia');
  }
});
// ================= EVENTS =================
document.addEventListener('click', (e) => {
  const t = e.target;
  const q = (s) => t.closest(s);
  if (busy || spinning) return;
  if (q('#channel')) return openChannel();
  const ddb = q('.dd-btn');
  if (ddb) { const dd = ddb.parentElement, was = dd.classList.contains('open'); $$('.dd.open').forEach((x) => x.classList.remove('open')); dd.classList.toggle('open', !was); return; }
  $$('.dd.open').forEach((x) => x.classList.remove('open'));
  const ddo = q('[data-ddopt]'); if (ddo) { const [k, v] = ddo.dataset.ddopt.split('|'); return commit(() => { S.filters[k] = v; }); }
  const delta=q('[data-delta]');
  if (delta) return setLimit(S.settings.limit+Number(delta.dataset.delta));
  if (q('#undo')) return undo();
  if (q('#open-settings')) return openSettings();
  const step = q('#steps li');
  if (step) {
    const a = Number(step.dataset.act);
    if (a === 4 && !S.final) return say('Finał pojawi się, gdy wybierzesz grę', true);
    if (a === 3 && S.games.length < 2) return say('Potrzeba co najmniej 2 gier', true);
    if (a<3 && S.act>=3 && S.format && !confirm('Wrócić do edycji puli? Bieżące rozgrywki zostaną zakończone. Oceny zostaną zachowane.')) return;
    if (a !== S.act) commit(() => { if (a === 3) return backToChoose(); resetFormat(); S.act = a; S.subsOpen = false; });
    return;
  }
  if (q('#modal') && (t.id === 'modal' || q('[data-act="close"]'))) return closeModal();
  const act = q('[data-act]')?.dataset.act;
  if (q('#toggle-subs')) return commit(() => { S.subsOpen = !S.subsOpen; });
  if (q('#go-choose')) return commit(() => { S.subsOpen = false; S.act = 2; });
  if (q('#go-formats')) return commit(backToChoose);
  const hide=q('[data-hide]');
  if (hide) { commit(()=>G(hide.dataset.hide).hidden=true); return refresh(true); }
  const pl = q('[data-played]'); if (pl) { closeModal(); return markPlayed(pl.dataset.played); }
  const rm = q('[data-remove]'); if (rm) { const nm = name(G(rm.dataset.remove)); commit(() => { removeGame(rm.dataset.remove); }); return say(`Usunięto ${nm}`); }
  const fm = q('[data-format]'); if (fm) return startFormat(fm.dataset.format);
  const pf = q('[data-pick-final]'); if (pf) return toFinal(pf.dataset.pickFinal);
  const op = q('[data-open]'); if (op) return openGame(op.dataset.open);
  const tile = q('.tile'); if (tile) return openGame(tile.dataset.appid);
  const so = q('[data-sort]'); if (so) { S.rv.sort = so.dataset.sort; return refresh(true); }
  const r = q('[data-rate]'); if (r) return rate(Number(r.dataset.rate));
  const dc = q('.dcard'); if (dc && !act) return pickDuel(dc.dataset.duel);
  const et = q('.et'); if (et) return elToggle(et.dataset.el);
  const mode=q('[data-mode]')?.dataset.mode;
  if ((mode && mode!==S.wh.mode) || act==='reset-wheel') {
    if (S.wh.dropped.length && !confirm('Przywrócić na koło wszystkie gry z tej puli?')) return;
    return commit(()=>{
      S.wh={mode:mode||S.wh.mode,weight:S.wh.weight,spin:S.wh.spin+1,dropped:[],result:null};
      S.games.forEach(g=>g.out=false);
    });
  }
  const w=q('[data-weight]');
  if (w && S.wh.weight!==w.dataset.weight) return commit(()=>{ S.wh.weight=w.dataset.weight; S.wh.result=null; });
  if (q('#spin')) return spin();
  if (q('#spin-again')) return spin();
  const gp = q('[data-gp]'); if (gp) return gpShow(Number(gp.dataset.gp));
  const up = q('[data-unplay]'); if (up) { commit(() => { S.played = S.played.filter((p) => p.appid !== up.dataset.unplay); }); return openSettings(); }
  const ub = q('[data-unblack]'); if (ub) { commit(() => S.blacklist.splice(Number(ub.dataset.unblack), 1)); return openSettings(); }
  switch (act) {
    case 'pause': {
      S.paused = !S.paused;
      voteSince=Date.now();
      renderTop();
      const btn = q('[data-act=pause]');
      btn.textContent = S.paused ? 'Wznów głosy' : 'Wstrzymaj głosy';
      btn.setAttribute('aria-pressed',String(S.paused));
      scheduleSave(); return;
    }
    case 'change-format': return commit(() => { S.format = null; S.games.forEach((g) => (g.out = false)); });
    case 'to-final': return chooseWinner();
    case 'reopen': return commit(()=>{S.act=1; S.subsOpen=true;});
    case 'rv-prev': return commit(() => { S.paused=!S.settings.autoVote; S.rv.idx = Math.max(0, S.rv.idx - 1); });
    case 'rv-next': return commit(() => { S.paused=!S.settings.autoVote; if (S.rv.idx >= S.games.length - 1) S.rv.done = true; else S.rv.idx++; });
    case 'rv-back': return commit(() => { S.paused=!S.settings.autoVote; S.rv.done = false; });
    case 'el-auto': return elAuto();
    case 'el-go': return elGo();
    case 'play': {
      const w = G(S.final.winner);
      commit(()=>addPlayed(w.appid,name(w))); return say('Zapisano na liście ogranych');
    }
    case 'summary': {
      const w = G(S.final.winner);
      return copyText('Gramy w '+ name(w) +' · zgłasza '+w.by+(nsfw(w)?'':' · https://store.steampowered.com/app/'+w.appid+'/'));
    }
    case 'back-choose': return commit(backToChoose);
    case 'gp-copy': return copyText('https://store.steampowered.com/app/'+gpApp+'/');
    case 'gp-prev': return gpShow(gpIdx - 1);
    case 'gp-next': return gpShow(gpIdx + 1);
    case 'gp-remove': closeModal(); return commit(() => { removeGame(gpApp); });
    case 'gp-black': { const nm = name(G(gpApp)); closeModal(); commit(() => { S.blacklist.push({ appid: gpApp, name: nm }); removeGame(gpApp); }); return say(`${nm} na czarnej liście — nie da się jej już zgłosić`); }
    case 'edit-channel': {
      const current=channel;
      switchChannel('');
      return openChannel(current);
    }
    case 'disconnect': closeModal(); return switchChannel('');
    case 'hide-game':
      closeModal();
      commit(()=>G(gpApp).hidden=!G(gpApp).hidden);
      return refresh(true);
    case 'refresh-data': return reloadData();
    case 'check-proxy': return testProxy(S.settings.proxy).then(()=>say('Proxy działa')).catch(()=>say('Nie udało się połączyć z proxy.',true));
    case 'backup': return exportPool();
    case 'restore': {
      const f=$('#file'); f.value='';
      f.onchange=()=>importPool(f.files[0]);
      return f.click();
    }
    case 'export': return exportLists();
    case 'import':
    case 'import-played': {
      const f = $('#file'); f.value='';
      f.onchange = ()=>importLists(f.files[0],act==='import-played');
      return f.click();
    }
    case 'clear-pool': if (confirm('Wyczyścić pulę oraz głosy? Listy i ustawienia zostaną.')) newPool(); return;
  }
});
document.addEventListener('change',e=>{
  const el=e.target,k=el.dataset.set;
  if (!k) return;
  if (k==='limit') return setLimit(el.value);
  if (k==='command') {
    const cmd=el.value.trim();
    if (!commandOK(cmd)) { el.value=S.settings.command; return say('Wpisz komendę z wykrzyknikiem, np. !gra.',true); }
    commit(()=>S.settings.command=cmd); return refresh(true);
  }
  if (k==='proxy' || k==='language') {
    if (k==='proxy' && !validProxy(el.value.trim())) {el.value=S.settings.proxy;return say('Wpisz poprawny adres HTTPS proxy.',true);}
    invalidateSubmissions();
    commit(()=>S.settings[k]=el.value.trim()); return;
  }
  const val=el.type==='checkbox'?el.checked:Math.max(+el.min,Math.min(+el.max,Math.round(Number(el.value)||0)));
  if (el.type!=='checkbox') el.value=val;
  commit(()=>S.settings[k]=val);
  if (['strict','muted','autoplay'].includes(k)) refresh(true);
});
document.addEventListener('keydown', (e) => {
  if (busy || spinning) { if (['Enter',' '].includes(e.key)) e.preventDefault(); return; }
  if (e.repeat && !e.target.closest?.('input,textarea')) return;
  if (e.key==='Escape') {
    $$('.dd.open').forEach(el=>el.classList.remove('open'));
    return closeModal();
  }
  if ($('#modal.open') && e.key==='Tab') {
    const focusable=$$('#modal button:not([disabled]),#modal a,#modal input:not([hidden]),#modal video').filter(el=>el.getClientRects().length);
    if (e.shiftKey && document.activeElement===focusable[0]) {e.preventDefault();focusable.at(-1)?.focus();}
    else if (!e.shiftKey && document.activeElement===focusable.at(-1)) {e.preventDefault();focusable[0]?.focus();}
  }
  if (e.target.closest?.('input,textarea,select,video') || $('#modal.open')) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (['Enter',' '].includes(e.key) && e.target.matches('[role=button]')) {
    e.preventDefault(); return e.target.click();
  }
  if (['Enter',' '].includes(e.key) && e.target.closest('button,a')) return;
  if (S.act !== 3) return;
  if (S.format === 'review' && !S.rv.done) {
    if (e.key === 'ArrowLeft' && S.rv.idx > 0) commit(() => {S.paused=!S.settings.autoVote; S.rv.idx--;});
    if (e.key === 'ArrowRight') commit(() => { S.paused=!S.settings.autoVote; if (S.rv.idx >= S.games.length - 1) S.rv.done = true; else S.rv.idx++; });
    if (/^[1-5]$/.test(e.key)) rate(Number(e.key));
  }
  if ((S.format === 'bracket' || S.format === 'koth') && (e.key === '1' || e.key === '2')) { const p = duelPair(); if (p) pickDuel(p[Number(e.key) - 1]); }
  if (S.format === 'elim' && e.key === 'Enter') { e.preventDefault(); elGo(); }
  if (S.format === 'wheel' && e.key === ' ') { e.preventDefault(); spin(); }
});

// Connection is independent from the host's undo stack.
const twitch = new TwitchChat({onMessage:receive,onStatus:connectionStatus});
function channelName(value) {
  const ch=String(value).trim().toLowerCase().replace(/^#|^https?:\/\/(?:www\.)?twitch\.tv\//,'').split(/[/?#]/)[0];
  return /^[a-z0-9_]{1,25}$/.test(ch)?ch:'';
}
function validProxy(value) {
  try {
    const url=new URL(value);
    return !url.username && !url.password && (url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)));
  } catch {return false;}
}
function commandOK(value) {return typeof value==='string' && /^![a-z][a-z0-9_]{1,9}$/i.test(value) && !/^![a-z][1-5]$/i.test(value);}
function updateChannel() {
  const status=twitch.status;
  const connected=status==='connected';
  const label={connected:'#'+channel,connecting:'Łączenie…',reconnecting:'Ponawianie…',disconnected:'Połącz Twitch'}[status];
  $('#channel span').textContent=label;
  $('#channel').dataset.status=status;
  $('#channel').title=connected?'Połączono z #'+channel:'Ustaw połączenie z czatem Twitch';
  if ($('#chat-hint')) $('#chat-hint').textContent=connected?'Czekam na pierwsze zgłoszenia z czatu…':'Połącz Twitch u góry lub dodaj grę ręcznie.';
  if ($('#modal [data-set=limit]')) {
    const input=$('#modal [data-set=limit]');
    input.min=Math.max(2,S.games.length);
  }
  if (pending) $('#msg').textContent='Sprawdzam w Steam · '+pending;
}
function switchChannel(next) {
  invalidateSubmissions();
  channel=next;
  if (next) twitch.connect(next); else twitch.disconnect();
  scheduleSave();
}
function openChannel(prefill=channel) {
  openModal(`<div class="kicker">Twitch</div>
    <h1>${channel?'Zmień kanał':'Połącz z czatem'}</h1>
    <p class="muted">Podaj swój nick na Twitchu. Aplikacja tylko odczytuje czat i nie wymaga logowania.</p>
    <form id="connect">
      <label class="fld">Nick na Twitchu<input id="channel-name" placeholder="Twój nick" value="${esc(prefill)}" required maxlength="100" autocomplete="off" autocapitalize="none" spellcheck="false"></label>
      <div class="tools"><button type="button" class="btn" data-act="${channel?'disconnect':'close'}">${channel?'Rozłącz':'Pomiń'}</button>
        <button class="btn primary">Połącz z czatem</button></div>
    </form>`,'picker connection');
  $('#channel-name').select();
}

function connectWithDialog(next) {
  openModal(`<div class="kicker">Twitch</div>
    <div id="connecting" role="status" aria-live="polite">
      <h1>Łączenie z czatem <b>#${esc(next)}</b></h1>
      <p class="muted"></p>
    </div>
    <div class="tools">
      <button class="btn" data-act="edit-channel">Zmień nick</button>
      <button class="btn" data-act="disconnect">Anuluj</button>
    </div>`,'picker connection');
  switchChannel(next);
}

function connectionStatus(status,info) {
  updateChannel();
  const box=$('#connecting');
  if (!box || status==='disconnected') return;
  box.dataset.status=status;
  const connected=status==='connected';
  $('h1',box).firstChild.textContent=connected?'Połączono z czatem ':'Łączenie z czatem ';
  $('p',box).textContent=connected?'Połączenie aktywne.':status==='reconnecting'
    ? 'Nie udało się połączyć. Kolejna próba '+info+'.'
    : 'Czekam na odpowiedź Twitcha…';
  if (connected) {
    // A previous connection must never dismiss another dialog.
    setTimeout(()=>{
      if (box.isConnected && twitch.status==='connected') closeModal();
    },650);
  }
}
function setLimit(raw) {
  const floor=Math.max(2,S.games.length);
  const number=raw==='' ? S.settings.limit : Math.round(Number(raw));
  const value=Math.max(floor,Math.min(24,number));
  if (number<floor) say('Minimalny limit to '+floor+'. Żadna gra nie została usunięta.');
  if (number>24) say('Maksymalna liczba gier to 24.');
  if (S.settings.limit!==value) commit(()=>S.settings.limit=value);
  $$('[data-set=limit]').forEach(input=>input.value=value);
}
$('#stage').addEventListener('keydown',e=>{
  if (e.target.id==='pool-limit' && e.key==='Enter') {e.preventDefault();e.target.blur();}
});
function exportPool() {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify({version:2,games:S.games},null,2)],{type:'application/json'}));
  a.download='pula-gier.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
async function importPool(file) {
  if (!file) return;
  const stamp=epoch;
  try {
    if (file.size>5000000) throw Error();
    const games=readPool(JSON.parse(await file.text()),codeOf);
    if (!games.length) throw Error();
    say('Sprawdzam gry w Steam…');
    const data=await Promise.all(games.map(g=>loadData(g.appid,true)));
    if (data.some(d=>!d)) return say('Nie udało się potwierdzić wszystkich gier. Pula pozostała bez zmian.',true);
    if (stamp!==epoch || !$('#modal .mst')) return;
    if (!confirm('Zastąpić bieżącą pulę i wyniki? Liczba importowanych gier: '+games.length)) return;
    invalidateSubmissions();
    closeModal();
    games.forEach((g,i)=>DATA[g.appid]=data[i]);
    commit(()=>{
      S={...fresh(),games,recent:recentGames(games),subsOpen:false,act:2,played:S.played,blacklist:S.blacklist,settings:{...S.settings,limit:Math.max(S.settings.limit,games.length)}};
    });
    refresh(true);
  } catch {say('Błędny plik puli. Wybierz JSON zawierający od 1 do 24 gier.',true);}
}
async function reloadData() {
  const stamp=epoch;
  const ids=S.games.map(g=>g.appid);
  if (!ids.length) return say('Pula jest pusta.');
  say('Odświeżam dane ze Steam…');
  const next=await Promise.all(ids.map(id=>loadData(id,true)));
  if (stamp!==epoch || !$('#modal .mst')) return;
  ids.forEach((id,i)=>{if (next[i]) DATA[id]=next[i];});
  refresh(true);
  say('Odświeżono '+next.filter(Boolean).length+' z '+ids.length+' gier.');
}

restore();
refresh(true);
if (channel) connectWithDialog(channel);
else openChannel();
