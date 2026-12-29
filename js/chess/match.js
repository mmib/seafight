// Состояние партии на одном устройстве и его сверка с соперником.
//
// Стороны обмениваются снимками с журналом ходов. Дописать журнал может только
// тот, чей сейчас ход, поэтому журналы расходятся не больше чем на один ход.
// Сдаться тоже можно только в свой ход: это запись «resign» в том же журнале.

import { START, parseFen, legal, find, play, key, inCheck, bare, toUci } from './rules.js';

const fresh = (g, white, score) => ({ g, white, score, moves: [], rematch: false, oppRematch: false });

export class ChessMatch {
  /**
   * role: 0 — создатель комнаты (или игрок против компьютера), 1 — гость. white — чья роль белые.
   * local — играют вдвоём на одном экране: «я» — тот, чей ход; роль 0 всегда белые.
   */
  constructor(role, saved, white = Math.random() < 0.5 ? 0 : 1, local = false) {
    this.role = role;
    this.local = local;
    this.s = saved || fresh(1, white, [0, 0, 0]);
    this._replay();
  }

  _replay() {
    this.hist = [parseFen(START)];
    this.keys = [key(this.hist[0])];
    this.resigned = false;
    this.s.moves.every((u, i) => {
      const ok = this._push(u);
      if (!ok) this.s.moves.length = i; // испорченное сохранение: играем с последнего верного места
      return ok;
    });
    this.result = this._result();
  }

  _push(u) {
    if (this.resigned) return false;
    if (u === 'resign') { this.resigned = true; return true; }
    const m = find(this.pos, u);
    if (m === null) return false;
    this.hist.push(play(this.pos, m));
    this.keys.push(key(this.pos));
    return true;
  }

  get pos() { return this.hist[this.hist.length - 1]; }
  /** Цвет игрока: 0 — белые, 1 — чёрные. */
  get mine() { return this.local ? this.pos.turn : this.role === this.s.white ? 0 : 1; }
  get over() { return !!this.result; }
  get myTurn() { return !this.over && this.pos.turn === this.mine; }
  repeats(pos) { return this.keys.includes(key(pos)); }

  /** Итог: {kind, winner}, winner — роль или null при ничьей. */
  _result() {
    const { pos } = this;
    const roleOf = (c) => (c === 0 ? this.s.white : 1 - this.s.white);
    if (this.resigned) return { kind: 'resign', winner: roleOf(1 - pos.turn) };
    if (!legal(pos).length) {
      return inCheck(pos) ? { kind: 'mate', winner: roleOf(1 - pos.turn) } : { kind: 'stalemate', winner: null };
    }
    if (bare(pos)) return { kind: 'bare', winner: null };
    if (pos.half >= 100) return { kind: 'fifty', winner: null };
    const k = this.keys[this.keys.length - 1];
    if (this.keys.filter((x) => x === k).length >= 3) return { kind: 'repeat', winner: null };
    return null;
  }

  _append(u) {
    if (this.over || !this._push(u)) return false;
    this.s.moves.push(u);
    this.result = this._result();
    if (this.result) this.s.score[this.result.winner ?? 2]++;
    return true;
  }

  /** Мой ход: строка вида e2e4 или resign. */
  move(u) { return this.myTurn && this._append(u); }
  /** Ход компьютера. */
  reply(m) { return !this.over && !this.myTurn && this._append(toUci(m)); }

  /** Вернуть свой последний ход вместе с ответом, а на общем экране — просто последний ход. */
  get canUndo() { return this.s.moves.length > (this.local ? 0 : this.mine); }
  undo() {
    if (!this.canUndo) return false;
    if (this.result) this.s.score[this.result.winner ?? 2]--;
    const { moves } = this.s;
    const { mine } = this;
    do moves.pop(); while (!this.local && moves.length % 2 !== mine);
    this._replay();
    return true;
  }

  wantRematch() {
    if (!this.over) return false;
    this.s.rematch = true;
    if (this.s.oppRematch) this.next();
    return true;
  }

  /** Новая партия, цвета меняются (на общем экране остаются). */
  next() {
    this.s = fresh(this.s.g + 1, this.local ? 0 : 1 - this.s.white, this.s.score);
    this._replay();
  }

  forgetOpponent() { this.s.oppRematch = false; }

  snapshot() {
    const { g, white, score, moves, rematch } = this.s;
    return { g, white, score: [...score], moves: [...moves], rematch };
  }

  /** Принимает снимок соперника. Возвращает true, если надо отправить свой в ответ. */
  receive(r) {
    if (!r || !Number.isInteger(r.g) || !Array.isArray(r.moves)) return false;
    let reply = false;
    if (r.g > this.s.g) {
      const pristine = this.role === 1 && this.s.g === 1 && !this.s.moves.length;
      if (r.g === this.s.g + 1 && this.over && this.s.rematch) {
        this.next();
        reply = true;
      } else if (pristine && Array.isArray(r.score) && r.score.length === 3 && r.score.every(Number.isInteger)) {
        this.s.g = r.g;
        this.s.score = [...r.score];
      }
    }
    if (r.g !== this.s.g) return reply || r.g < this.s.g; // отставшему пригодится мой снимок
    const { s } = this;
    if (this.role === 1 && !s.moves.length && (r.white === 0 || r.white === 1)) s.white = r.white;

    const n = s.moves.length;
    const same = (len) => s.moves.slice(0, len).every((u, i) => u === r.moves[i]);
    if (r.moves.length === n + 1 && !this.over && !this.myTurn && same(n)) this._append(r.moves[n]);
    else if (r.moves.length === n - 1 && same(n - 1)) reply = true; // мой ход не дошёл

    if (this.over && r.rematch === true && r.moves.length === s.moves.length) {
      s.oppRematch = true;
      if (s.rematch) { this.next(); reply = true; }
    }
    return reply;
  }
}
