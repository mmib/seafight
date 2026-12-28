import test from 'node:test';
import assert from 'node:assert/strict';
import { START, parseFen, find, play, legal, toUci } from '../js/chess/rules.js';
import { comment, danger, hintText, warning } from '../js/chess/coach.js';
import { blunder } from '../js/chess/engine.js';
import { ChessMatch } from '../js/chess/match.js';

const say = (fen, uci, o = {}) => {
  const before = parseFen(fen), m = find(before, uci);
  assert.ok(m !== null, uci);
  return comment({ before, m, after: play(before, m), moves: Array(30).fill('a1a2').concat(uci), mine: true, ...o });
};
const text = (...a) => say(...a)?.text ?? '';

test('приёмы названы верно', () => {
  assert.match(text('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7'), /^Вилка! Конь напал сразу на короля и ладью/);
  assert.doesNotMatch(text('r2qk3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7'), /Вилка/, 'коня можно съесть');
  assert.match(text('4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5'), /^Связка! Конь/);
  assert.match(text('4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'e1g1'), /^Рокировка/);
  assert.match(text('8/P6k/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q'), /превратилась в ферзя/);
  assert.match(text('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6'), /на проходе/);
  assert.match(text('4k3/8/8/8/4B3/8/8/4R1K1 w - - 0 1', 'e4b1'), /^Открытый шах! Слон отошёл, а шах дала ладья/);
  assert.match(text('4k3/8/8/8/8/8/3r4/4K3 w - - 0 1', 'e1d2'), /Король съел ладью/);
});

test('угрозы соперника', () => {
  assert.match(text('4k3/8/8/3p4/8/2Q5/8/4K3 b - - 0 1', 'd5d4', { mine: false }), /ферзя/);
  assert.match(text('r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 1', 'd1h5', { mine: false }), /грозит поставить мат/);
});

test('в партии с человеком подсказок нет', () => {
  for (let k = 0; k < 6; k++) {
    let p = parseFen(START);
    const moves = [];
    for (let i = 0; i < 40; i++) {
      const l = legal(p);
      if (!l.length) break;
      const m = l[Math.floor(Math.random() * l.length)];
      const after = play(p, m);
      moves.push(toUci(m));
      for (const mine of [true, false]) {
        const r = comment({ before: p, m, after, moves, mine, hints: false });
        assert.ok(!r?.hint);
        assert.doesNotMatch(r?.text ?? '', /можно выгодно|хочет съесть|грозит|грозишь|могут съесть|undefined/);
        assert.doesNotMatch(comment({ before: p, m, after, moves, mine })?.text ?? '', /undefined|NaN/);
        assert.doesNotMatch(hintText(p, m, 2), /undefined/);
      }
      p = after;
    }
  }
});

test('подсветка опасности учитывает защиту', () => {
  assert.deepEqual(danger(parseFen('4k3/8/8/3p4/4N3/8/8/4K3 w - - 0 1'), 0).map((x) => x.t), [2]);
  assert.equal(danger(parseFen('4k3/3r4/8/8/3P4/2P5/8/4K3 w - - 0 1'), 0).length, 0, 'пешка защищена');
});

test('предупреждение о потере ферзя, мате и молчание при обычном ходе', () => {
  const warn = (fen, u) => { const p = parseFen(fen), m = find(p, u); return warning(p, m, blunder(p, m)); };
  assert.match(warn('rnbqkbnr/ppp1pppp/8/3p4/8/4P3/PPPP1PPP/RNBQKBNR w KQkq - 0 1', 'd1g4').text, /ферзя/);
  assert.match(warn('rnbqkbnr/pppp1ppp/8/4p3/8/5P2/PPPPP1PP/RNBQKBNR w KQkq - 0 1', 'g2g4').text, /мат/);
  assert.equal(warn(START, 'e2e4'), null);
  assert.equal(warn(START, 'g1f3'), null);
});

test('детский мат и дебют', () => {
  const g = new ChessMatch(0, null, 0);
  const said = [];
  for (const u of 'e2e4 e7e5 f1c4 b8c6 d1h5 g8f6 h5f7'.split(' ')) {
    const before = g.pos, m = find(before, u);
    g._append(u);
    said.push(comment({ before, m, after: g.pos, moves: g.s.moves, result: g.result, mine: true })?.text);
  }
  assert.match(said[0], /центр/);
  assert.match(said.at(-1), /^Детский мат/);
});
