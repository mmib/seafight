import test from 'node:test';
import assert from 'node:assert/strict';
import { START, parseFen, legal, make, undo, find, toUci, bare } from '../js/chess/rules.js';
import { ChessMatch } from '../js/chess/match.js';

const copy = (x) => JSON.parse(JSON.stringify(x));
const perft = (p, d) => {
  const l = legal(p);
  if (d === 1) return l.length;
  return l.reduce((n, m) => { const u = make(p, m); n += perft(p, d - 1); undo(p, u); return n; }, 0);
};

// Известные числа позиций: ловят ошибки в рокировке, взятии на проходе и превращении.
for (const [fen, d, n] of [
  [START, 4, 197281],
  ['r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 3, 97862],
  ['8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 4, 43238],
  ['r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3, 9467],
  ['rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3, 62379],
]) {
  test(`perft ${fen}`, () => {
    const p = parseFen(fen), was = copy(p);
    assert.equal(perft(p, d), n);
    assert.deepEqual(copy(p), was, 'undo возвращает позицию');
  });
}

const run = (s, white = 0) => {
  const m = new ChessMatch(0, null, white);
  for (const u of s.split(' ')) assert.ok(m._append(u), u);
  return m;
};

test('мат, пат и ничьи', () => {
  assert.deepEqual(run('f2f3 e7e5 g2g4 d8h4').result, { kind: 'mate', winner: 1 });
  assert.equal(run('e2e3 a7a5 d1h5 a8a6 h5a5 h7h5 h2h4 a6h6 a5c7 f7f6 c7d7 e8f7 d7b7 d8d3 b7b8 d3h7 b8c8 f7g6 c8e6').result.kind, 'stalemate');
  const r = run('g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1 f6g8');
  assert.equal(r.result.kind, 'repeat');
  assert.deepEqual(r.s.score, [0, 0, 1]);
  assert.ok(bare(parseFen('8/8/4k3/8/8/3NK3/8/8 w - - 0 1')));
  assert.ok(!bare(parseFen('8/8/4k3/8/8/3PK3/8/8 w - - 0 1')));
});

test('недопустимые ходы не принимаются', () => {
  const p = parseFen('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
  assert.equal(find(p, 'e2c3'), null, 'связанный конь не ходит');
  assert.ok(find(p, 'e1f2') !== null);
  assert.equal(new ChessMatch(0, null, 1).move('e2e4'), false, 'ход чёрных за белых');
});

test('возврат хода, в том числе после мата', () => {
  const m = run('f2f3 e7e5 g2g4 d8h4');
  assert.ok(m.undo());
  assert.deepEqual(m.s.moves, ['f2f3', 'e7e5']);
  assert.deepEqual(m.s.score, [0, 0, 0]);
  assert.ok(m.myTurn && !m.over);
  const b = run('e2e4', 1); // играю чёрными: первый ход соперника не отменить
  assert.equal(b.undo(), false);
  b.move('e7e5');
  assert.ok(b.undo());
  assert.deepEqual(b.s.moves, ['e2e4']);
});

/** Обмен снимками с потерями и повторами. */
function noisy(m, lossy) {
  const old = [];
  for (let i = 0; i < 40; i++) {
    const a = i % 2;
    const snap = copy(m[a].snapshot());
    old.push([a, snap]);
    if (lossy && i < 20 && Math.random() < 0.4) continue;
    m[1 - a].receive(snap);
    if (Math.random() < 0.3) { const [x, s] = old[Math.floor(Math.random() * old.length)]; m[1 - x].receive(copy(s)); }
  }
}

test('партии по сети сходятся при потерях и повторах', () => {
  for (let k = 0; k < 6; k++) {
    const m = [new ChessMatch(0), new ChessMatch(1)];
    noisy(m);
    assert.equal(m[0].s.white, m[1].s.white);
    for (let i = 0; i < 30 && !m[0].over; i++) {
      const p = m.find((x) => x.myTurn);
      const l = legal(p.pos);
      assert.ok(p.move(i === 29 ? 'resign' : toUci(l[Math.floor(Math.random() * l.length)])));
      noisy(m, true);
      assert.deepEqual(m[0].s.moves, m[1].s.moves);
      m[k % 2] = new ChessMatch(k % 2, copy(m[k % 2].s)); // перезагрузка страницы
    }
    assert.ok(m[0].over && m[1].over);
    assert.deepEqual(m[0].result, m[1].result);
    const white = m[0].s.white;
    m[0].wantRematch(); noisy(m, true);
    assert.equal(m[0].s.g, 1);
    m[1].wantRematch(); noisy(m, true);
    assert.deepEqual([m[0].s.g, m[1].s.g], [2, 2]);
    assert.deepEqual([m[0].s.white, m[1].s.white], [1 - white, 1 - white]);
    assert.deepEqual(m[0].s.score, m[1].s.score);
    assert.equal(m[0].s.score.reduce((a, b) => a + b), 1);
  }
});

test('чужой недопустимый ход и мусор отбрасываются', () => {
  const g = new ChessMatch(1, null, 0);
  for (const bad of [null, {}, { g: 1, moves: ['e2e5'], white: 0 }, { g: 1, moves: [5], white: 0 }, { g: 1, moves: [null] }]) g.receive(bad);
  assert.deepEqual(g.s.moves, []);
});

test('вдвоём на одном экране', () => {
  let g = new ChessMatch(0, null, 0, true);
  const go = (line) => line.split(' ').forEach((u) => { assert.ok(g.myTurn); assert.ok(g.move(u), u); });
  go('f2f3 e7e5 g2g4');
  assert.equal(g.mine, 1);
  assert.ok(g.undo());
  assert.deepEqual(g.s.moves, ['f2f3', 'e7e5'], 'возвращается один ход');
  assert.equal(g.mine, 0);
  go('g2g4 d8h4');
  assert.deepEqual(g.result, { kind: 'mate', winner: 1 });
  assert.deepEqual(g.s.score, [0, 1, 0]);
  assert.ok(g.undo());
  assert.equal(g.over, false);
  assert.deepEqual(g.s.score, [0, 0, 0]);
  g = new ChessMatch(0, JSON.parse(JSON.stringify(g.s)), 0, true); // перезагрузка
  go('resign');
  assert.equal(g.result.winner, 0, 'чёрные сдались');
  g.next();
  assert.equal(g.s.white, 0, 'цвета не меняются');
  go('e2e4 e7e5 resign');
  assert.equal(g.result.winner, 1, 'белые сдались');
  assert.deepEqual(g.s.score, [1, 1, 0]);
  while (g.canUndo) g.undo();
  assert.equal(g.s.moves.length, 0);
});
