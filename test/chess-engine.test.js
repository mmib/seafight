import test from 'node:test';
import assert from 'node:assert/strict';
import { parseFen, legal, inCheck, play, toUci, find } from '../js/chess/rules.js';
import { pickMove, rank, evaluate, hint } from '../js/chess/engine.js';

const uci = (fen, level) => toUci(pickMove(parseFen(fen), level));

test('Лиса и Медведь ставят мат в один ход', () => {
  for (const l of [2, 3]) {
    assert.equal(uci('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', l), 'a1a8');
    assert.equal(uci('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1', l), 'h5f7');
  }
});

test('Медведь спасает фигуру и не делает пат', () => {
  const p = parseFen('4k3/8/8/3p4/4Q3/8/8/4K3 w - - 0 1');
  assert.ok(evaluate(play(p, pickMove(p, 3))) < -700, 'ферзь цел');
  const q = parseFen('7k/8/5K2/8/8/8/8/6Q1 w - - 0 1');
  const after = play(q, pickMove(q, 3));
  assert.ok(legal(after).length || inCheck(after));
});

test('перебор не портит позицию и укладывается во время', () => {
  const p = parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
  const was = JSON.stringify(p), t = Date.now();
  assert.equal(rank(p, { depth: 20, ms: 300 }).length, 48);
  assert.ok(Date.now() - t < 700);
  assert.equal(JSON.stringify(p), was);
  assert.ok(find(p, toUci(hint(p))) !== null);
});
