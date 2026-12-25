import test from 'node:test';
import assert from 'node:assert/strict';
import {
  randomFleet, validFleet, canPlace, nearest, resolveShot, turnOf, gridOf, remaining, FLEET, N,
} from '../js/game.js';
import { Match } from '../js/match.js';
import { pickShot } from '../js/ai.js';

const copy = (x) => JSON.parse(JSON.stringify(x));

/** Обмен снимками до успокоения, как это делает сеть. */
function sync(a, b) {
  let ra = true, rb = true;
  for (let i = 0; (ra || rb) && i < 20; i++) {
    const sa = ra && copy(a.snapshot()), sb = rb && copy(b.snapshot());
    ra = rb = false;
    if (sa) rb = b.receive(sa);
    if (sb) ra = a.receive(sb);
  }
  assert.ok(!ra && !rb, 'обмен зациклился');
}

function start() {
  const m = [new Match(0), new Match(1)];
  m.forEach((x) => x.setReady(randomFleet()));
  sync(...m);
  return m;
}

function shoot(m, exchange = () => sync(...m)) {
  const p = m[0].turn;
  const [x, y] = pickShot(gridOf(m[p].s.log, p), remaining(m[p].s.log, p));
  assert.ok(m[p].fire(x, y));
  exchange();
}

test('случайные расстановки корректны', () => {
  for (let i = 0; i < 3000; i++) assert.ok(validFleet(randomFleet()));
});

test('корабли не касаются даже углами и не выходят за поле', () => {
  const a = { x: 2, y: 2, len: 2, dir: 'h' };
  assert.equal(canPlace([a], { x: 4, y: 3, len: 1, dir: 'h' }), false);
  assert.equal(canPlace([a], { x: 4, y: 2, len: 1, dir: 'h' }), false);
  assert.equal(canPlace([a], { x: 5, y: 3, len: 1, dir: 'h' }), true);
  assert.equal(canPlace([], { x: 8, y: 0, len: 3, dir: 'h' }), false);
  assert.equal(canPlace([], { x: 0, y: 8, len: 3, dir: 'v' }), false);
});

test('nearest находит ближайшее место', () => {
  assert.deepEqual(nearest([], { x: 9, y: 0, len: 4, dir: 'h' }, 4), { x: 6, y: 0, len: 4, dir: 'h' });
  assert.equal(nearest([], { x: 9, y: 0, len: 4, dir: 'h' }, 1), null);
});

test('попадание, потопление, ореол и переход хода', () => {
  const ships = [{ x: 0, y: 0, len: 2, dir: 'h' }];
  const log = [];
  log.push(resolveShot(ships, log, 0, 0, 0));
  assert.equal(log[0].r, 'hit');
  assert.equal(turnOf(1, log), 0);
  log.push(resolveShot(ships, log, 0, 1, 0));
  assert.equal(log[1].r, 'sunk');
  const g = gridOf(log, 0);
  assert.equal(g[0], 'sunk');
  assert.equal(g[N + 2], 'halo');
  assert.equal(resolveShot(ships, log, 0, 2, 1), null, 'в ореол стрелять нельзя');
  log.push(resolveShot(ships, log, 0, 5, 5));
  assert.equal(turnOf(0, log), 1);
});

test('серия партий: журналы совпадают, счёт общий, начинает проигравший', () => {
  const m = start();
  for (let g = 1; g <= 50; g++) {
    let shots = 0;
    while (m[0].phase === 'play') { shoot(m); assert.ok(++shots <= 200); }
    assert.equal(m[1].phase, 'over');
    assert.deepEqual(m[0].s.log, m[1].s.log);
    assert.deepEqual(m[0].s.score, m[1].s.score);
    assert.equal(m[0].s.score[0] + m[0].s.score[1], g);
    assert.deepEqual(m[0].s.oppShips, m[1].s.ships);
    const loser = 1 - m[0].winner;
    m[g % 2].wantRematch(); sync(...m);
    assert.equal(m[0].s.g, g);
    m[1 - (g % 2)].wantRematch(); sync(...m);
    assert.equal(m[0].s.g, g + 1);
    assert.equal(m[1].s.g, g + 1);
    assert.equal(m[0].s.first, loser);
    assert.equal(m[1].s.first, loser);
    m.forEach((x) => x.setReady(randomFleet()));
    sync(...m);
  }
});

test('потери, повторы и перезагрузка в любой момент не ломают партию', () => {
  for (let i = 0; i < 100; i++) {
    let m = start();
    let guard = 0;
    while (m[0].winner === null || m[1].winner === null) {
      assert.ok(++guard < 5000);
      const p = m.findIndex((x) => x.myTurn);
      if (p >= 0) {
        const [x, y] = pickShot(gridOf(m[p].s.log, p), remaining(m[p].s.log, p));
        m[p].fire(x, y);
      }
      for (const k of [0, 1]) {
        const snap = copy(m[k].snapshot());
        if (Math.random() < 0.5) m[1 - k].receive(snap);
        if (Math.random() < 0.3) m[1 - k].receive(snap);
      }
      if (Math.random() < 0.2) m = m.map((x, r) => new Match(r, copy(x.s)));
    }
    sync(...m);
    assert.deepEqual(m[0].s.log, m[1].s.log);
    assert.equal(m[0].s.score[0] + m[0].s.score[1], 1);
    assert.deepEqual(m[0].s.score, m[1].s.score);
  }
});

test('расстановка не уходит сопернику до конца партии', () => {
  const m = start();
  assert.equal(m[0].snapshot().ships, null);
});

test('неверные данные соперника игнорируются', () => {
  const [a] = start();
  const before = copy(a.s);
  for (const bad of [null, 5, {}, { g: 1 }, { g: 1, log: [null, 1] }, { g: 99, log: [] },
    { g: 1, log: [], pending: { n: 0, x: 'a', y: {} } }, { g: 1, log: [], pending: { n: 0, x: 50, y: -1 } },
    { g: 1, log: [{ by: 0, x: 1, y: 1, r: 'sunk', ship: { x: 1 } }] }]) {
    a.receive(bad);
  }
  assert.deepEqual(a.s, before);
});

test('новое устройство гостя подхватывает текущую серию', () => {
  const m = start();
  while (m[0].phase === 'play') shoot(m);
  m.forEach((x) => x.wantRematch());
  sync(...m);
  const guest = new Match(1);
  m[0].forgetOpponent();
  sync(m[0], guest);
  assert.equal(guest.s.g, 2);
  assert.equal(guest.s.first, m[0].s.first);
  assert.deepEqual(guest.s.score, m[0].s.score);
});

test('состав флота', () => assert.equal(FLEET.reduce((a, b) => a + b), 20));
