// Состояние партии на одном устройстве и его сверка с соперником.
//
// Стороны обмениваются не отдельными событиями, а снимками состояния: принять
// один и тот же снимок дважды безопасно, поэтому после обрыва связи достаточно
// заново обменяться снимками. Запись в журнал добавляет только тот, по кому
// стреляли, так что журналы не могут разойтись.

import { validFleet, turnOf, winnerOf, resolveShot, plausible, gridOf, N } from './game.js';

const fresh = (g, first, score) => ({
  g, first, score,
  ships: null, ready: false, oppReady: false,
  log: [], pending: null, oppShips: null,
  rematch: false, oppRematch: false,
});

export class Match {
  /** role: 0 — создатель комнаты, 1 — гость (или компьютер). */
  constructor(role, saved, rng = Math.random) {
    this.role = role;
    this.s = saved || fresh(1, rng() < 0.5 ? 0 : 1, [0, 0]);
  }

  get winner() { return winnerOf(this.s.log); }
  get turn() { return this.phase === 'play' ? turnOf(this.s.first, this.s.log) : null; }
  get myTurn() { return this.turn === this.role && !this.s.pending; }
  get phase() {
    if (!this.s.ready) return 'setup';
    if (!this.s.oppReady) return 'wait';
    return this.winner === null ? 'play' : 'over';
  }

  setReady(ships) {
    if (this.s.ready || !validFleet(ships)) return false;
    this.s.ships = ships.map(({ x, y, len, dir }) => ({ x, y, len, dir }));
    this.s.ready = true;
    return true;
  }

  fire(x, y) {
    if (!this.myTurn || gridOf(this.s.log, this.role)[y * N + x] !== null) return false;
    this.s.pending = { n: this.s.log.length, x, y };
    return true;
  }

  wantRematch() {
    if (this.phase !== 'over') return false;
    this.s.rematch = true;
    if (this.s.oppRematch) this._next();
    return true;
  }

  /** К комнате подключилось другое устройство до первого выстрела. */
  forgetOpponent() {
    this.s.oppReady = false;
    this.s.oppRematch = false;
  }

  snapshot() {
    const { g, first, score, log, ready, pending, rematch, ships } = this.s;
    return { g, first, score, log, ready, pending, rematch, ships: this.phase === 'over' ? ships : null };
  }

  /** Принимает снимок соперника. Возвращает true, если надо отправить свой в ответ. */
  receive(r) {
    if (!r || !Number.isInteger(r.g) || !Array.isArray(r.log)) return false;
    let reply = false;

    if (r.g > this.s.g) {
      const pristine = this.role === 1 && !this.s.ready && !this.s.log.length && this.s.g === 1;
      if (r.g === this.s.g + 1 && this.phase === 'over' && this.s.rematch) {
        this._next();
        reply = true;
      } else if (pristine && Array.isArray(r.score) && r.score.length === 2 && r.score.every(Number.isInteger)) {
        this.s.g = r.g;
        this.s.score = [...r.score];
      }
    }
    if (r.g !== this.s.g) return reply;
    const s = this.s;

    if (this.role === 1 && !s.log.length && (r.first === 0 || r.first === 1)) s.first = r.first;
    if (r.ready === true) s.oppReady = true;

    // Ответ на мой выстрел
    const e = r.log[s.log.length];
    const p = s.pending;
    if (p && e && r.log.length === s.log.length + 1 &&
        e.by === this.role && e.x === p.x && e.y === p.y && plausible(s.log, e)) {
      s.pending = null;
      this._append(e);
      if (this.winner !== null) reply = true; // победитель показывает свои уцелевшие корабли
    }

    // Выстрел соперника
    const q = r.pending;
    if (q && q.n === s.log.length && r.log.length === s.log.length && this.turn === 1 - this.role) {
      const res = resolveShot(s.ships, s.log, 1 - this.role, q.x, q.y);
      if (res) { this._append(res); reply = true; }
    }

    if (this.phase === 'over') {
      if (!s.oppShips && validFleet(r.ships)) s.oppShips = r.ships;
      if (r.rematch === true) {
        s.oppRematch = true;
        if (s.rematch) { this._next(); reply = true; }
      }
    }
    return reply;
  }

  _append(e) {
    this.s.log.push(e.r === 'sunk'
      ? { by: e.by, x: e.x, y: e.y, r: e.r, ship: { x: e.ship.x, y: e.ship.y, len: e.ship.len, dir: e.ship.dir } }
      : { by: e.by, x: e.x, y: e.y, r: e.r });
    if (this.winner !== null) this.s.score[this.winner]++;
  }

  _next() {
    this.s = fresh(this.s.g + 1, 1 - this.winner, this.s.score); // начинает проигравший
  }
}
