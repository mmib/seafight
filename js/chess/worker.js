// Движок в отдельном потоке, чтобы доска не замирала, пока соперник думает.

import { ChessMatch } from './match.js';
import { find } from './rules.js';
import { pickMove, hint, blunder } from './engine.js';

/** Запрос: {kind: 'move'|'hint'|'check', moves, level, uci}. */
export function run({ kind, moves, level, uci }) {
  const g = new ChessMatch(0, { g: 1, white: 0, score: [0, 0, 0], moves });
  const repeats = (p) => g.repeats(p);
  if (kind === 'move') return pickMove(g.pos, level, { repeats });
  if (kind === 'hint') return hint(g.pos, repeats);
  const bad = blunder(g.pos, find(g.pos, uci));
  return bad && { reply: bad.reply, mate: bad.mate };
}

if (typeof document === 'undefined' && typeof postMessage === 'function') {
  onmessage = (e) => postMessage({ id: e.data.id, r: run(e.data) });
}
