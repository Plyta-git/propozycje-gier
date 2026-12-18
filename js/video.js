export function attachVideo(video, { hls, micro }, { autoplay, muted, loop = false } = {}) {

  video.muted = !!muted;
  video.volume = 0.4;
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
}
