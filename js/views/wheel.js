// "Koło fortuny": weighted random pick.
import { state, save, on, getGame, combinedScore, viewerStats } from '../store.js';
import { $, esc, isNsfw, gameName, titleHtml, imageHtml, openModal, toast } from '../ui.js';
import { renderPresenter } from '../presenter.js';

let root, offs = [], angle = 0, spinning = false, raf = 0;
const COLORS = ['#9147ff', '#1fb2a6', '#f2545b', '#f5a524', '#3b82f6', '#ec4899', '#22c55e', '#a855f7', '#06b6d4', '#ef4444', '#eab308', '#6366f1'];

function entries() {
  const w = state.wheel;
  return state.games.filter((g) => !w.removed.includes(g.appid)).map((g) => {
    let weight = 1;
    if (w.weight === 'combined') weight = combinedScore(g.appid) ?? 0.5;
    if (w.weight === 'streamer') weight = state.ratings[g.appid]?.streamer ?? 0.5;
    if (w.weight === 'viewers') weight = viewerStats(g.appid).avg ?? 0.5;
    if (w.weight === 'votes') weight = Math.max(0.5, viewerStats(g.appid).count);
    return { g, weight: Math.max(0.2, weight) };
  });
}

export function mount(r) {
  root = r;
  render();
  root.addEventListener('click', onClick);
  root.addEventListener('change', onChange);
  offs.push(on('games', () => { if (!spinning) render(); }));
}

export function unmount() {
  cancelAnimationFrame(raf);
  spinning = false;
  offs.forEach((f) => f());
  offs = [];
  root.removeEventListener('click', onClick);
  root.removeEventListener('change', onChange);
}

function render() {
  const w = state.wheel;
  const list = entries();
  root.innerHTML = `
    <section class="wheel-view">
      <div class="wheel-left">
        <div class="wheel-box">
          <div class="wheel-pointer">▼</div>
          <canvas id="wheel" width="900" height="900"></canvas>
          <button class="wheel-spin" data-act="spin" ${list.length < 2 ? 'disabled' : ''}>KRĘĆ</button>
        </div>
      </div>
      <div class="wheel-right">
        <div class="card">
          <h2>🎡 Koło fortuny</h2>
          <label><span class="lbl">Szanse zależą od</span>
            <select id="w-weight">
              <option value="equal">Równe dla wszystkich</option>
              <option value="combined">Wyniku łącznego</option>
              <option value="streamer">Oceny streamera</option>
              <option value="viewers">Średniej widzów</option>
              <option value="votes">Liczby głosów widzów</option>
            </select></label>
          <label class="switch"><input type="checkbox" id="w-remove" ${w.autoRemove ? 'checked' : ''}><span></span> usuwaj wylosowaną grę z koła</label>
          <div class="row"><button class="btn ghost" data-act="restore" ${w.removed.length ? '' : 'disabled'}>Przywróć usunięte (${w.removed.length})</button></div>
        </div>
        <div class="card" id="w-result"></div>
        <div class="card"><h3>Na kole (${list.length})</h3>
          <ul class="wheel-list">${list.map((e, i) => `<li><i style="background:${COLORS[i % COLORS.length]}"></i>${titleHtml(e.g)} <small class="muted">${Math.round((e.weight / list.reduce((a, b) => a + b.weight, 0)) * 100)}%</small></li>`).join('')}</ul>
        </div>
        ${w.history.length ? `<div class="card"><h3>Historia losowań</h3><ol class="mini-list">${w.history.slice(-10).reverse().map((id) => { const g = getGame(id); return g ? `<li>${titleHtml(g)}</li>` : ''; }).join('')}</ol></div>` : ''}
      </div>
    </section>`;
  $('#w-weight', root).value = w.weight;
  draw();
  showResult(w.last);
}

function draw() {
  const c = $('#wheel', root);
  if (!c) return;
  const ctx = c.getContext('2d');
  const list = entries();
  const total = list.reduce((a, b) => a + b.weight, 0);
  const R = c.width / 2;
  ctx.clearRect(0, 0, c.width, c.height);
  if (!list.length) {
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.arc(R, R, R - 4, 0, Math.PI * 2); ctx.fill();
    return;
  }
  let a = angle;
  list.forEach((e, i) => {
    const sweep = (e.weight / total) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(R, R);
    ctx.arc(R, R, R - 4, a, a + sweep);
    ctx.closePath();
    ctx.fillStyle = COLORS[i % COLORS.length];
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.save();
    ctx.translate(R, R);
    ctx.rotate(a + sweep / 2);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#fff';
    const fs = Math.max(14, Math.min(34, sweep * R * 0.45));
    ctx.font = `700 ${fs}px Outfit, system-ui, sans-serif`;
    let label = isNsfw(e.g) ? '🔞 NSFW' : gameName(e.g);
    const maxW = R - 120;
    while (ctx.measureText(label).width > maxW && label.length > 4) label = label.slice(0, -2);
    if (label !== gameName(e.g) && !isNsfw(e.g)) label = label.trimEnd() + '…';
    ctx.shadowColor = 'rgba(0,0,0,.6)';
    ctx.shadowBlur = 6;
    ctx.fillText(label, R - 30, 0);
    ctx.restore();
    a += sweep;
  });
}

function spin() {
  const list = entries();
  if (spinning || list.length < 2) return;
  spinning = true;
  const total = list.reduce((a, b) => a + b.weight, 0);
  let r = Math.random() * total;
  let idx = 0;
  for (; idx < list.length; idx++) { r -= list[idx].weight; if (r <= 0) break; }
  idx = Math.min(idx, list.length - 1);
  // angle (from start) of chosen segment's random point
  let startA = 0;
  for (let i = 0; i < idx; i++) startA += (list[i].weight / total) * Math.PI * 2;
  const sweep = (list[idx].weight / total) * Math.PI * 2;
  const point = startA + sweep * (0.15 + Math.random() * 0.7);
  const pointer = -Math.PI / 2; // top
  const TAU = Math.PI * 2;
  const from = angle;
  const turns = 6 + Math.floor(Math.random() * 3);
  const d = (((pointer - point - from) % TAU) + TAU) % TAU;
  const target = from + d + turns * TAU;
  const dur = 5200 + Math.random() * 1200;
  const t0 = performance.now();
  $('[data-act="spin"]', root).disabled = true;
  const tick = (now) => {
    const t = Math.min(1, (now - t0) / dur);
    const ease = 1 - Math.pow(1 - t, 4);
    angle = from + (target - from) * ease;
    draw();
    if (t < 1) raf = requestAnimationFrame(tick);
    else finish(list[idx].g.appid);
  };
  raf = requestAnimationFrame(tick);
}

function finish(appid) {
  spinning = false;
  angle %= Math.PI * 2;
  const w = state.wheel;
  w.last = appid;
  w.history.push(appid);
  if (w.autoRemove) w.removed.push(appid);
  save();
  render();
  toast('🎡 Wylosowano!', 'ok');
}

function showResult(appid) {
  const box = $('#w-result', root);
  const g = appid && getGame(appid);
  if (!g) { box.innerHTML = '<p class="muted">Zakręć kołem, aby wylosować grę.</p>'; return; }
  box.innerHTML = `<div class="w-res">
    <div class="champ-label">🎉 Wylosowano</div>
    <div class="w-res-img">${imageHtml(g, 'header')}</div>
    <h3>${titleHtml(g)}</h3>
    <div class="row">
      <button class="btn" data-act="details" data-appid="${esc(g.appid)}">Szczegóły</button>
      ${state.wheel.removed.includes(g.appid) ? '' : `<button class="btn ghost" data-act="remove" data-appid="${esc(g.appid)}">Usuń z koła</button>`}
    </div></div>`;
}

function onClick(e) {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  const w = state.wheel;
  if (act === 'spin') spin();
  if (act === 'details') openModal(renderPresenter(getGame(btn.dataset.appid)), { wide: true });
  if (act === 'remove') { w.removed.push(btn.dataset.appid); save(); render(); }
  if (act === 'restore') { w.removed = []; save(); render(); }
}

function onChange(e) {
  const w = state.wheel;
  if (e.target.id === 'w-weight') { w.weight = e.target.value; save(); render(); }
  if (e.target.id === 'w-remove') { w.autoRemove = e.target.checked; save(); }
}
