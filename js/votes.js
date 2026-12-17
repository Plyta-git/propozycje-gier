// Chat voting sessions. Consecutive sessions alternate number ranges
// (e.g. 1/2 then 3/4) so late messages never count for the next vote.
import { state, save, emit } from './store.js';

let session = null;

/**
 * @param {object} o
 * @param {string} o.id unique context id; restarting the same id keeps the session
 * @param {number} o.count number of options
 * @param {object} [o.initial] userId -> option index
 * @param {(userId:string, idx:number, msg:object)=>void} [o.onVote]
 */
export function startVote({ id, count, initial = {}, onVote }) {
  if (session && session.id === id && session.count === count) {
    session.onVote = onVote;
    return session;
  }
  // Never reuse a number from the previous vote: 1/2 -> 3/4 -> 1/2, 1-6 -> 7-11 -> 1-4 ...
  const last = state.lastTokens || [];
  const lastMax = last.length ? Math.max(...last.map(Number)) : 0;
  const offset = last.includes('1') ? lastMax : 0;
  const tokens = Array.from({ length: count }, (_, i) => String(i + 1 + offset));
  state.lastTokens = tokens;
  state.voteFlip++;
  save();
  session = {
    id,
    count,
    tokens,
    votes: { ...initial },
    open: !!state.settings.autoVote,
    onVote,
  };
  emit('vote');
  return session;
}

export function currentVote() {
  return session;
}

export function setVoteOpen(open) {
  if (!session) return;
  session.open = open;
  emit('vote');
}

export function endVote(id) {
  if (!session || (id && session.id !== id)) return;
  session = null;
  emit('vote');
}

export function clearVotes() {
  if (!session) return;
  session.votes = {};
  emit('vote', { cleared: true });
}

export function tally(s = session) {
  const counts = new Array(s?.count || 0).fill(0);
  if (!s) return { counts, total: 0 };
  for (const idx of Object.values(s.votes)) if (counts[idx] != null) counts[idx]++;
  return { counts, total: counts.reduce((a, b) => a + b, 0) };
}

/** Returns true if the message was consumed as a vote. */
export function handleChatVote(msg) {
  if (!session || !session.open) return false;
  const m = msg.text.trim().match(/^(\d{1,2})(?:\s|$|[!.,?])/);
  if (!m) return false;
  const idx = session.tokens.indexOf(String(Number(m[1])));
  if (idx < 0) return false;
  if (!state.settings.allowVoteChange && session.votes[msg.userId] != null) return true;
  session.votes[msg.userId] = idx;
  session.onVote?.(msg.userId, idx, msg);
  emit('vote', { userId: msg.userId, idx, name: msg.name, color: msg.color });
  return true;
}
