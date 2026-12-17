// Full game presentation: trailer, info, tags, description and screenshot strip.
import { state, save } from './store.js';
import { esc, el, $, $$, isNsfw, gameName, userHtml, tagsHtml, fmtDate, destroyMedia, titleHtml } from './ui.js';
import { storeUrl } from './steam.js';

export function attachVideo(video, { hls, micro }, { autoplay, muted, loop = false } = {}) {
  destroyMedia({ querySelectorAll: () => [video] });
  video.muted = !!muted;
  video.volume = state.settings.volume ?? 0.4;
  video.loop = loop;
  const play = () => { if (autoplay) video.play().catch(() => { video.muted = true; video.play().catch(() => {}); }); };
  if (hls && window.Hls && window.Hls.isSupported()) {
    const h = new window.Hls({ capLevelToPlayerSize: true, startLevel: -1 });
    video._hls = h;
    h.loadSource(hls);
    h.attachMedia(video);
    h.on(window.Hls.Events.MANIFEST_PARSED, play);
    h.on(window.Hls.Events.ERROR, (_, data) => {
      if (data.fatal && micro) { h.destroy(); video._hls = null; video.src = micro; play(); }
    });
  } else if (hls && video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = hls;
    play();
  } else if (micro) {
    video.src = micro;
    play();
  }
  video.addEventListener('volumechange', () => {
    if (!video.muted) { state.settings.volume = video.volume; save(); }
  });
}

export function renderPresenter(game, { compact = false } = {}) {
  const d = game.data || {};
  const nsfw = isNsfw(game);
  const root = el(`<div class="presenter ${compact ? 'compact' : ''}"></div>`);

  if (nsfw) {
    root.innerHTML = `<div class="pres-nsfw">
      <div class="big">🔞</div>
      <div class="pres-nsfw-title">${titleHtml(game)}</div>
      <p class="muted">Ta gra została oznaczona jako NSFW — grafiki, trailer, tagi i opis są ukryte.</p>
      <div class="muted">dodał(a) ${userHtml(game.addedBy)}</div>
    </div>`;
    return root;
  }

  const media = [
    ...(d.trailers || []).map((t, i) => ({ kind: 'video', i, thumb: t.thumb || t.poster, label: t.name })),
    ...(d.screenshots || []).map((s, i) => ({ kind: 'img', i, thumb: s.thumb, full: s.full })),
  ];

  const reviews = d.reviews
    ? `<div class="pres-reviews ${d.reviews.percent >= 70 ? 'good' : d.reviews.percent >= 40 ? 'mixed' : 'bad'}">
        <b>${esc(d.reviews.label)}</b> <span>${d.reviews.percent}% z ${d.reviews.count.toLocaleString('pl-PL')} recenzji</span></div>`
    : '';
  const release = d.customRelease || (d.release ? fmtDate(d.release) : '');
  const platforms = d.platforms
    ? [d.platforms.win && 'Windows', d.platforms.mac && 'macOS', d.platforms.linux && 'Linux', d.platforms.deck === 3 && 'Steam Deck ✓'].filter(Boolean).join(' · ')
    : '';

  root.innerHTML = `
    <div class="pres-main">
      <div class="pres-media">
        <div class="pres-stage"></div>
      </div>
      <aside class="pres-side">
        ${d.limited ? '' : `<img class="pres-header" src="${esc(d.header)}" alt="">`}
        <h2 class="pres-title">${esc(gameName(game))}</h2>
        <div class="pres-meta">
          ${d.developers?.length ? `<div><span>Producent</span>${esc(d.developers.join(', '))}</div>` : ''}
          ${d.publishers?.length && d.publishers.join() !== d.developers?.join() ? `<div><span>Wydawca</span>${esc(d.publishers.join(', '))}</div>` : ''}
          ${release ? `<div><span>Premiera</span>${esc(release)}${d.comingSoon ? ' <em class="soon">wkrótce</em>' : ''}</div>` : ''}
          ${d.price ? `<div><span>Cena</span>${esc(d.price)}${d.discount ? ` <em class="disc">-${d.discount}%</em>` : ''}</div>` : ''}
          ${platforms ? `<div><span>Platformy</span>${esc(platforms)}</div>` : ''}
        </div>
        ${reviews}
        <div class="tags">${tagsHtml(game, 20)}</div>
        ${d.shortDesc ? `<p class="pres-desc">${esc(d.shortDesc)}</p>` : ''}
        ${d.limited ? `<p class="muted">Brak szczegółów ze Steam. Ustaw proxy w <a href="#/ustawienia">Ustawieniach</a>, aby pobrać trailer, tagi i opis.</p>` : ''}
        <div class="pres-foot">
          <span>dodał(a) ${userHtml(game.addedBy)}</span>
          <a class="btn small ghost" href="${storeUrl(game.appid)}" target="_blank" rel="noopener">Steam ↗</a>
        </div>
      </aside>
    </div>
    ${media.length ? `<div class="pres-gallery">${media.map((m, k) => `
      <button class="thumb ${m.kind}" data-k="${k}" title="${esc(m.label || '')}">
        <img src="${esc(m.thumb)}" alt="" loading="lazy">${m.kind === 'video' ? '<span class="play">▶</span>' : ''}
      </button>`).join('')}</div>` : ''}
  `;

  const stage = $('.pres-stage', root);
  const show = (k) => {
    destroyMedia(stage);
    stage.innerHTML = '';
    $$('.thumb', root).forEach((t) => t.classList.toggle('active', Number(t.dataset.k) === k));
    const m = media[k];
    if (!m) {
      stage.innerHTML = d.limited ? `<div class="stage-empty">🎮<div>${esc(gameName(game))}</div></div>` : `<img src="${esc(d.hero || d.header)}" alt="">`;
      return;
    }
    if (m.kind === 'video') {
      const t = d.trailers[m.i];
      const v = el(`<video controls playsinline preload="auto" poster="${esc(t.poster)}"></video>`);
      stage.appendChild(v);
      attachVideo(v, t, { autoplay: state.settings.autoplay, muted: state.settings.muted });
      v.addEventListener('ended', () => { if (media[k + 1]) show(k + 1); });
    } else {
      stage.appendChild(el(`<img src="${esc(m.full)}" alt="">`));
    }
    const active = $(`.thumb[data-k="${k}"]`, root);
    active?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('.thumb');
    if (t) show(Number(t.dataset.k));
  });
  show(media.length ? 0 : -1);
  return root;
}
