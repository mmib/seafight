import test from 'node:test';
import assert from 'node:assert/strict';
import { START, parseFen, find, play, legal, toUci } from '../js/chess/rules.js';
import { comment, danger, hintText, warning } from '../js/chess/coach.js';
import { blunder } from '../js/chess/engine.js';
import { ChessMatch } from '../js/chess/match.js';
import { OPENINGS } from '../js/chess/openings.js';
import { FACTS, TOPICS } from '../js/chess/facts.js';
import { makeChoose } from '../js/chess/deck.js';

const say = (fen, uci, o = {}) => {
  const before = parseFen(fen), m = find(before, uci);
  assert.ok(m !== null, uci);
  return comment({ before, m, after: play(before, m), moves: Array(30).fill('a1a2').concat(uci), mine: true, ...o });
};
/** Выбор варианта номер k из любого списка. */
const nth = (k) => (_, list) => list[k % list.length];
/** Каждый вариант фразы подходит (или не подходит) под образец. */
const every = (re, fen, uci, o = {}, check = assert.match) => {
  for (let k = 0; k < 6; k++) check(say(fen, uci, { ...o, choose: nth(k) })?.text ?? '', re);
};

test('приёмы названы верно', () => {
  every(/^Вилка! Конь напал сразу на короля и ладью/, 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7');
  every(/Вилка/, 'r2qk3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', {}, assert.doesNotMatch); // коня можно съесть
  every(/^Связка! Конь/, '4k3/8/2n5/8/8/8/8/4KB2 w - - 0 1', 'f1b5');
  every(/^Рокировка/, '4k3/8/8/8/8/8/8/4K2R w K - 0 1', 'e1g1');
  every(/^Рокировка/, '4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', 'e1c1');
  every(/превратилась в ферзя/, '8/P6k/8/8/8/8/8/4K3 w - - 0 1', 'a7a8q');
  every(/на проходе/, '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', 'e5d6');
  every(/^Открытый шах! Слон отошёл, а шах дала ладья/, '4k3/8/8/8/4B3/8/8/4R1K1 w - - 0 1', 'e4b1');
  every(/Король съел ладью/, '4k3/8/8/8/8/8/3r4/4K3 w - - 0 1', 'e1d2');
});

test('именные маты', () => {
  const o = { result: { kind: 'mate', winner: 0 } };
  every(/[Сс]пёртый мат/, '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1', 'g5f7', o);
  every(/последней горизонтали|крайней линии/, '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', o);
  every(/последней горизонтали|крайней линии/, 'r5k1/8/8/8/8/8/5PPP/6K1 b - - 0 1', 'a8a1', o);
  // Две ладьи: королю мешают не свои пешки, а вторая ладья
  every(/горизонтали|крайней|[Сс]пёртый/, '6k1/1R6/8/8/8/8/8/R5K1 w - - 0 1', 'a1a8', o, assert.doesNotMatch);
  const moves = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  every(/дурацкий мат/, 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2', 'd8h4', { ...o, moves });
});

test('угрозы соперника', () => {
  every(/ферзя/, '4k3/8/8/3p4/8/2Q5/8/4K3 b - - 0 1', 'd5d4', { mine: false });
  every(/грозит.* мат/, 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 0 1', 'd1h5', { mine: false });
});

test('дебюты записаны допустимыми ходами', () => {
  for (const [line, texts] of Object.entries(OPENINGS)) {
    const moves = line.split(' ');
    assert.ok(moves.length <= 10, line);
    let p = parseFen(START);
    for (const u of moves) { const m = find(p, u); assert.ok(m !== null, `${line}: ${u}`); p = play(p, m); }
    assert.equal(new Set(texts).size, texts.length);
  }
});

test('факты: много, без повторов, короткие и без шахматной записи', () => {
  assert.ok(FACTS.length >= 300);
  for (const [k, list] of Object.entries(TOPICS)) assert.ok(list.length >= 50, k);
  assert.equal(new Set(FACTS).size, FACTS.length);
  for (const f of FACTS) {
    assert.ok(f.length <= 150, f);
    assert.doesNotMatch(f, /\b[a-h][1-8]\b|undefined/, f);
    assert.match(f, /[.!?»]$/, f);
  }
});

test('факт звучит, только если разрешён и о ходе сказать нечего', () => {
  const quiet = ['4k3/p7/8/8/8/8/P7/4K3 w - - 0 1', 'e1e2'];
  assert.equal(say(...quiet), null);
  const r = say(...quiet, { fact: true });
  assert.ok(r.fact && FACTS.includes(r.text));
  assert.ok(!say('r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1', 'd5c7', { fact: true }).fact);
  assert.ok(!say('4k3/8/8/3p4/8/2Q5/8/4K3 b - - 0 1', 'd5d4', { fact: true, mine: false }).fact);
});

test('колода не повторяется, пока не кончится, и переживает перезагрузку', () => {
  const data = {};
  const box = { get: (k) => (data[k] ? JSON.parse(data[k]) : null), set: (k, v) => { data[k] = JSON.stringify(v); } };
  const list = Array.from({ length: 20 }, (_, i) => `f${i}`);
  let last = null;
  for (let round = 0; round < 30; round++) {
    const got = list.map(() => makeChoose(box)('fact', list)); // каждый раз как после перезагрузки
    assert.equal(new Set(got).size, list.length);
    assert.notEqual(got[0], last);
    last = got.at(-1);
  }
  assert.ok(['a', 'b'].includes(makeChoose(box)('fact', ['a', 'b'])), 'список стал короче');
  assert.ok(list.includes(makeChoose({ get: () => 'мусор', set() {} })('fact', list)));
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
        const choose = nth(i + k);
        const r = comment({ before: p, m, after, moves, mine, hints: false, choose });
        assert.ok(!r?.hint);
        assert.doesNotMatch(r?.text ?? '', /можно съесть|можно забрать|выгодно|хочет съесть|нацелился|грозит|грозишь|могут съесть|undefined/);
        assert.doesNotMatch(comment({ before: p, m, after, moves, mine, choose })?.text ?? '', /undefined|NaN/);
        assert.doesNotMatch(hintText(p, m, 1 + i % 2, choose), /undefined/);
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
