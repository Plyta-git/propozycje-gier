// "Ustawienia".
import { state, save, emit, replaceState, resetAll } from '../store.js';
import { $, esc, toast, confirmDialog } from '../ui.js';
import { connectChannel, chat } from '../chat.js';
import { testProxy } from '../steam.js';
import { refreshAll } from '../games.js';

let root;

export function mount(r) {
  root = r;
  const s = state.settings;
  root.innerHTML = `
    <section class="settings">
      <form id="set-form" class="card">
        <h2>Ustawienia</h2>
        <h3>Twitch</h3>
        <div class="form-grid">
          <label><span class="lbl">Kanał Twitch (Twój nick)</span><input name="channel" value="${esc(s.channel)}" placeholder="nazwa_kanału"></label>
          <label><span class="lbl">Komenda zgłaszania</span><input name="command" value="${esc(s.command)}"></label>
          <label><span class="lbl">Maksymalna liczba gier w puli (0 = bez limitu)</span><input type="number" min="0" name="maxGames" value="${s.maxGames}"></label>
          <label><span class="lbl">Maks. gier na jednego widza (0 = bez limitu)</span><input type="number" min="0" name="maxPerUser" value="${s.maxPerUser}"></label>
        </div>
        <label class="switch"><input type="checkbox" name="submissionsOpen" ${s.submissionsOpen ? 'checked' : ''}><span></span> Przyjmuj zgłoszenia z czatu</label>
        <label class="switch"><input type="checkbox" name="autoVote" ${s.autoVote ? 'checked' : ''}><span></span> Automatycznie otwieraj głosowanie widzów</label>
        <label class="switch"><input type="checkbox" name="allowVoteChange" ${s.allowVoteChange ? 'checked' : ''}><span></span> Widz może zmienić swój głos (liczy się ostatni)</label>

        <h3>Steam</h3>
        <div class="form-grid">
          <label class="span2"><span class="lbl">Adres proxy Steam (Cloudflare Worker z folderu <code>worker/</code>)</span>
            <div class="row"><input name="proxyUrl" class="grow" value="${esc(s.proxyUrl)}" placeholder="https://steam-proxy-gry.twoje-konto.workers.dev"><button type="button" class="btn ghost" id="test-proxy">Testuj</button></div></label>
          <label><span class="lbl">Język danych ze Steam</span>
            <select name="language"><option value="polish">polski</option><option value="english">angielski</option></select></label>
        </div>
        <p class="muted small">Steam nie pozwala stronom czytać swoich danych bezpośrednio z przeglądarki, dlatego potrzebny jest mały darmowy pośrednik (proxy). Bez niego gry dodają się z samym tytułem.</p>

        <h3>Treści i wideo</h3>
        <label class="switch"><input type="checkbox" name="nsfwStrict" ${s.nsfwStrict ? 'checked' : ''}><span></span> Ostrzejszy filtr NSFW (cenzuruje też gry z „trochę nagości”)</label>
        <label class="switch"><input type="checkbox" name="autoplay" ${s.autoplay ? 'checked' : ''}><span></span> Automatycznie odtwarzaj trailery</label>
        <label class="switch"><input type="checkbox" name="muted" ${s.muted ? 'checked' : ''}><span></span> Trailery bez dźwięku</label>

        <div class="row end"><button class="btn primary">Zapisz</button></div>
      </form>

      <div class="card">
        <h3>Kopia zapasowa</h3>
        <p class="muted small">Wszystko jest zapisywane w tej przeglądarce. Możesz wyeksportować pulę i wyniki do pliku.</p>
        <div class="row">
          <button class="btn ghost" id="export">Eksportuj do pliku</button>
          <label class="btn ghost">Importuj z pliku<input type="file" id="import" accept=".json" hidden></label>
          <button class="btn ghost danger-text" id="reset">Wyczyść wszystko</button>
        </div>
      </div>
    </section>`;
  $('[name=language]', root).value = s.language;

  $('#set-form', root).onsubmit = (e) => {
    e.preventDefault();
    const f = e.target;
    const prevChannel = s.channel;
    const prevProxy = s.proxyUrl;
    const prevLang = s.language;
    s.command = f.command.value.trim() || '!gra';
    s.maxGames = Math.max(0, Number(f.maxGames.value) || 0);
    s.maxPerUser = Math.max(0, Number(f.maxPerUser.value) || 0);
    s.proxyUrl = f.proxyUrl.value.trim();
    s.language = f.language.value;
    for (const k of ['submissionsOpen', 'autoVote', 'allowVoteChange', 'nsfwStrict', 'autoplay', 'muted']) s[k] = f[k].checked;
    save();
    emit('settings');
    emit('games');
    const ch = f.channel.value.trim();
    if (ch.toLowerCase() !== prevChannel || chat.status === 'disconnected') connectChannel(ch);
    if (s.proxyUrl && (s.proxyUrl !== prevProxy || s.language !== prevLang)) refreshAll(s.language === prevLang);
    toast('Zapisano ustawienia', 'ok');
  };

  $('#test-proxy', root).onclick = async () => {
    const url = $('[name=proxyUrl]', root).value.trim();
    if (!url) return toast('Wpisz adres proxy', 'error');
    try { await testProxy(url); toast('Proxy działa ✓', 'ok'); } catch (err) { toast('Proxy nie odpowiada: ' + esc(err.message), 'error'); }
  };

  $('#export', root).onclick = () => {
    const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `propozycje-gier-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('#import', root).onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!Array.isArray(data.games)) throw new Error('zły format');
      replaceState(data);
      toast('Zaimportowano', 'ok');
      mount(root);
    } catch (err) { toast('Błąd importu: ' + esc(err.message), 'error'); }
  };
  $('#reset', root).onclick = async () => {
    if (await confirmDialog('Usunąć wszystkie gry, oceny i rozgrywki? Ustawienia zostaną.', 'Wyczyść')) { resetAll(true); toast('Wyczyszczono'); }
  };
}

export function unmount() {}
