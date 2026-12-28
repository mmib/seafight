// Матчи соседних уровней; каждый в своём файле, чтобы они шли параллельно.
import test from 'node:test';
import assert from 'node:assert/strict';
import { START, parseFen, legal, inCheck, bare, play, key } from '../js/chess/rules.js';
import { LEVELS, pickMove, evaluate } from '../js/chess/engine.js';

/** Победа b = 1, ничья = 0.5; длинные партии решает перевес. */
function game(white, black) {
  let p = parseFen(START);
  const seen = {};
  for (let i = 0; i < 120; i++) {
    if (!legal(p).length) return inCheck(p) ? 1 - p.turn : 0.5;
    if (p.half > 99 || bare(p)) return 0.5;
    const k = key(p);
    seen[k] = (seen[k] || 0) + 1;
    if (seen[k] > 2) return 0.5;
    p = play(p, pickMove(p, p.turn ? black : white, { repeats: (q) => !!seen[key(q)] }));
  }
  const v = evaluate(p) * (p.turn ? -1 : 1);
  return v > 300 ? 0 : v < -300 ? 1 : 0.5;
}

export function stronger(weak, n) {
  test(`${LEVELS[weak + 1].name} сильнее, чем ${LEVELS[weak].name}`, () => {
    LEVELS[2].ms = 40; LEVELS[3].ms = 100; // короче, чем в игре
    let s = 0;
    for (let i = 0; i < n; i++) s += i % 2 ? game(weak, weak + 1) : 1 - game(weak + 1, weak);
    assert.ok(s / n > 0.6, `${s} из ${n}`);
  });
}
