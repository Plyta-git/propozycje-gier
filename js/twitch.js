// Anonymous, read-only Twitch chat client over IRC WebSocket.
export class TwitchChat {
  constructor({ onMessage, onStatus }) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.ws = null;
    this.channel = '';
    this.manualClose = false;
    this.retry = 0;
    this.status = 'disconnected';
  }

  setStatus(s, info = '') {
    this.status = s;
    this.onStatus?.(s, info);
  }

  connect(channel) {
    this.disconnect();
    this.channel = String(channel || '').trim().toLowerCase().replace(/^#/, '').replace(/^https?:\/\/(www\.)?twitch\.tv\//, '').split(/[/?#]/)[0];
    if (!this.channel) return;
    this.manualClose = false;
    this.open();
  }

  open() {
    this.setStatus('connecting');
    const ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
    this.ws = ws;
    const timeout=setTimeout(()=>{
      if (this.ws===ws && this.status!=='connected') ws.close();
    },15000);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      ws.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
      ws.send('PASS SCHMOOPIIE');
      ws.send(`NICK justinfan${Math.floor(10000 + Math.random() * 80000)}`);
      ws.send(`JOIN #${this.channel}`);
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      for (const line of String(ev.data).split('\r\n')) if (line) this.handle(line);
    };
    ws.onclose = () => {
      clearTimeout(timeout);
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.manualClose) { this.setStatus('disconnected'); return; }
      const delay = Math.min(30000, 1000 * 2 ** this.retry++);
      this.setStatus('reconnecting', `za ${Math.round(delay / 1000)} s`);
      this.reconnectTimer = setTimeout(() => this.open(), delay);
    };
    ws.onerror = () => {};
  }

  disconnect() {
    this.manualClose = true;
    clearTimeout(this.reconnectTimer);
    if (this.ws) { try { this.ws.close(); } catch {} }
    this.ws = null;
    this.setStatus('disconnected');
  }

  handle(line) {
    if (line.startsWith('PING')) { this.ws?.send(line.replace('PING', 'PONG')); return; }
    let rest = line;
    let tags = {};
    if (rest.startsWith('@')) {
      const sp = rest.indexOf(' ');
      for (const kv of rest.slice(1, sp).split(';')) {
        const i = kv.indexOf('=');
        tags[kv.slice(0, i)] = unescapeTag(kv.slice(i + 1));
      }
      rest = rest.slice(sp + 1);
    }
    let prefix = '';
    if (rest.startsWith(':')) {
      const sp = rest.indexOf(' ');
      prefix = rest.slice(1, sp);
      rest = rest.slice(sp + 1);
    }
    const trail = rest.indexOf(' :');
    const params = trail >= 0 ? rest.slice(0, trail) : rest;
    const text = trail >= 0 ? rest.slice(trail + 2) : '';
    const [cmd] = params.split(' ');

    if (cmd === '366' || cmd === 'ROOMSTATE') {
      this.retry = 0;
      if (this.status !== 'connected') this.setStatus('connected', this.channel);
    } else if (cmd === 'PRIVMSG') {
      if (params.split(' ')[1]?.toLowerCase() !== '#'+this.channel) return;
      const login = prefix.split('!')[0];
      const msg = text.replace(/^\u0001ACTION (.*)\u0001$/, '$1');
      this.onMessage?.({
        sentAt: Number(tags['tmi-sent-ts']) || 0,
        userId: tags['user-id'] || login,
        login,
        name: tags['display-name'] || login,
        color: tags.color || '',
        badges: tags.badges || '',
        text: msg,
      });
    } else if (cmd === 'RECONNECT') {
      this.ws?.close();
    } else if (cmd === 'NOTICE') {
      console.info('Twitch NOTICE', text);
    }
  }
}

function unescapeTag(v) {
  return v.replace(/\\s/g, ' ').replace(/\\:/g, ';').replace(/\\r/g, '\r').replace(/\\n/g, '\n').replace(/\\\\/g, '\\');
}
