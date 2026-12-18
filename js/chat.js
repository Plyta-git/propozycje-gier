// Connects Twitch chat to the app: !gra submissions and number votes.
import { state, save, emit } from './store.js';
import { TwitchChat } from './twitch.js';
import { addGame } from './games.js';
import { handleChatVote } from './votes.js';

export const chat = new TwitchChat({
  onStatus: (status, info) => emit('chat-status', { status, info }),
  onMessage: (msg) => {
    emit('chat', msg);
    const cmd = (state.settings.command || '!gra').toLowerCase();
    const text = msg.text.trim();
    const lower = text.toLowerCase();
    if (lower === cmd || lower.startsWith(cmd + ' ')) {
      const arg = text.slice(cmd.length).trim();
      addGame(arg, { id: msg.userId, name: msg.name, color: msg.color });
      return;
    }
    handleChatVote(msg);
  },
});

export function connectChannel(name) {
  const ch = String(name || '').trim().replace(/^#/, '').replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '').split(/[/?#\s]/)[0].toLowerCase();
  state.settings.channel = ch;
  save();
  emit('settings');
  if (ch) chat.connect(ch); else chat.disconnect();
}
