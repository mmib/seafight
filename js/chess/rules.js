// Правила шахмат. Клетки 0..63: 0 — a8, 7 — h8, 63 — h1.
// Фигуры — числа: 1..6 белые (пешка, конь, слон, ладья, ферзь, король), +8 чёрные.
// Ход внутри — число: откуда | куда << 6 | превращение << 12; снаружи — строка вида e2e4, e7e8q.

export const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6;
export const WHITE = 0, BLACK = 1;
export const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

const LET = '.pnbrqk';
export const type = (p) => p & 7;
export const color = (p) => p >> 3;
export const file = (s) => s & 7;
export const row = (s) => s >> 3; // 0 — восьмая горизонталь
export const name = (s) => 'abcdefgh'[file(s)] + (8 - row(s));
export const square = (n) => 'abcdefgh'.indexOf(n[0]) + (8 - n[1]) * 8;

export const from = (m) => m & 63;
export const to = (m) => (m >> 6) & 63;
export const promo = (m) => m >> 12;
const mk = (f, t, pr = 0) => f | (t << 6) | (pr << 12);
export const toUci = (m) => name(from(m)) + name(to(m)) + (promo(m) ? LET[promo(m)] : '');

const step = (list) => Array.from({ length: 64 }, (_, s) =>
  list.map(([dx, dy]) => [file(s) + dx, row(s) + dy])
    .filter(([x, y]) => x >= 0 && y >= 0 && x < 8 && y < 8).map(([x, y]) => y * 8 + x));
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]; // 4 прямых, 4 диагонали
const KNIGHT = step([[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]]);
const KING = step(DIRS);
const PAWN = [step([[-1, -1], [1, -1]]), step([[-1, 1], [1, 1]])]; // куда бьёт пешка
export const RAYS = Array.from({ length: 64 }, (_, s) => DIRS.map(([dx, dy]) => {
  const ray = [];
  for (let x = file(s) + dx, y = row(s) + dy; x >= 0 && y >= 0 && x < 8 && y < 8; x += dx, y += dy) ray.push(y * 8 + x);
  return ray;
}));
const span = (t) => (t === B ? [4, 8] : t === R ? [0, 4] : [0, 8]);

export function parseFen(fen) {
  const [board, turn, castle, ep, half] = fen.split(' ');
  const pos = { b: new Uint8Array(64), turn: turn === 'b' ? 1 : 0, castle: 0, ep: -1, half: +half || 0, k: [-1, -1] };
  let s = 0;
  for (const c of board) {
    if (c === '/') continue;
    if (c >= '1' && c <= '8') { s += +c; continue; }
    const t = LET.indexOf(c.toLowerCase());
    const cl = c === c.toLowerCase() ? 1 : 0;
    if (t === K) pos.k[cl] = s;
    pos.b[s++] = t | (cl << 3);
  }
  'KQkq'.split('').forEach((c, i) => { if (castle?.includes(c)) pos.castle |= 1 << i; });
  if (ep && ep !== '-') pos.ep = square(ep);
  return pos;
}

export const clone = (p) => ({ ...p, b: p.b.slice(), k: [...p.k] });

/** Клетки фигур цвета by, которые бьют клетку s. */
export function attackers(pos, s, by) {
  const { b } = pos;
  const c = by << 3;
  const out = [];
  for (const f of PAWN[1 - by][s]) if (b[f] === (P | c)) out.push(f);
  for (const f of KNIGHT[s]) if (b[f] === (N | c)) out.push(f);
  for (const f of KING[s]) if (b[f] === (K | c)) out.push(f);
  for (let d = 0; d < 8; d++) {
    for (const f of RAYS[s][d]) {
      const p = b[f];
      if (!p) continue;
      if (p === (Q | c) || p === ((d < 4 ? R : B) | c)) out.push(f);
      break;
    }
  }
  return out;
}

export function attacked(pos, s, by) {
  const { b } = pos;
  const c = by << 3;
  for (const f of PAWN[1 - by][s]) if (b[f] === (P | c)) return true;
  for (const f of KNIGHT[s]) if (b[f] === (N | c)) return true;
  for (const f of KING[s]) if (b[f] === (K | c)) return true;
  const q = Q | c, r = R | c, l = B | c;
  for (let d = 0; d < 8; d++) {
    const ray = RAYS[s][d];
    for (let i = 0; i < ray.length; i++) {
      const p = b[ray[i]];
      if (!p) continue;
      if (p === q || p === (d < 4 ? r : l)) return true;
      break;
    }
  }
  return false;
}

/** Клетки, которые бьёт фигура с клетки s. */
export function attacksFrom(pos, s) {
  const p = pos.b[s], t = type(p);
  if (t === P) return PAWN[color(p)][s];
  if (t === N) return KNIGHT[s];
  if (t === K) return KING[s];
  const out = [];
  const [a, z] = span(t);
  for (let d = a; d < z; d++) for (const f of RAYS[s][d]) { out.push(f); if (pos.b[f]) break; }
  return out;
}

export const inCheck = (pos, c = pos.turn) => attacked(pos, pos.k[c], 1 - c);

/** Ходы без проверки, остаётся ли король под шахом. caps — только взятия и превращения. */
export function pseudo(pos, caps = false) {
  const { b, turn } = pos;
  const out = [];
  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (!p || p >> 3 !== turn) continue;
    const t = p & 7;
    if (t === P) {
      const up = turn ? 8 : -8;
      const last = turn ? 7 : 0;
      const add = (d) => {
        if (d >> 3 === last) out.push(mk(s, d, Q), mk(s, d, N), mk(s, d, R), mk(s, d, B)); else out.push(mk(s, d));
      };
      const one = s + up;
      if (!b[one] && (!caps || one >> 3 === last)) {
        add(one);
        if (!caps && s >> 3 === (turn ? 1 : 6) && !b[one + up]) out.push(mk(s, one + up));
      }
      for (const d of PAWN[turn][s]) if ((b[d] && b[d] >> 3 !== turn) || d === pos.ep) add(d);
    } else if (t === N || t === K) {
      for (const d of (t === N ? KNIGHT : KING)[s]) if (b[d] ? b[d] >> 3 !== turn : !caps) out.push(mk(s, d));
      if (t === K && !caps) {
        const r = turn ? 4 : 60;
        const can = pos.castle >> (turn * 2);
        if (s === r && can & 3 && !attacked(pos, r, 1 - turn)) {
          if (can & 1 && !b[r + 1] && !b[r + 2] && !attacked(pos, r + 1, 1 - turn)) out.push(mk(r, r + 2));
          if (can & 2 && !b[r - 1] && !b[r - 2] && !b[r - 3] && !attacked(pos, r - 1, 1 - turn)) out.push(mk(r, r - 2));
        }
      }
    } else {
      for (let d = t === B ? 4 : 0, z = t === R ? 4 : 8; d < z; d++) {
        const ray = RAYS[s][d];
        for (let i = 0; i < ray.length; i++) {
          const q = b[ray[i]];
          if (!q) { if (!caps) out.push(mk(s, ray[i])); continue; }
          if (q >> 3 !== turn) out.push(mk(s, ray[i]));
          break;
        }
      }
    }
  }
  return out;
}

// Какие права на рокировку пропадают, если тронута клетка
const RIGHTS = new Uint8Array(64);
RIGHTS[60] = 3; RIGHTS[63] = 1; RIGHTS[56] = 2; RIGHTS[4] = 12; RIGHTS[7] = 4; RIGHTS[0] = 8;

/** Делает ход на месте. Возвращает запись для undo. */
export function make(pos, m) {
  const { b, turn } = pos;
  const f = from(m), t = to(m), p = b[f];
  const u = { m, cap: b[t], castle: pos.castle, ep: pos.ep, half: pos.half };
  pos.half = u.cap || type(p) === P ? 0 : pos.half + 1;
  b[t] = promo(m) ? promo(m) | (turn << 3) : p;
  b[f] = 0;
  pos.ep = -1;
  if (type(p) === P) {
    if (t === u.ep) b[t + (turn ? -8 : 8)] = 0;
    else if (Math.abs(t - f) === 16) pos.ep = (f + t) >> 1;
  } else if (type(p) === K) {
    pos.k[turn] = t;
    if (t - f === 2) { b[f + 1] = b[f + 3]; b[f + 3] = 0; }
    else if (f - t === 2) { b[f - 1] = b[f - 4]; b[f - 4] = 0; }
  }
  pos.castle &= ~(RIGHTS[f] | RIGHTS[t]);
  pos.turn = 1 - turn;
  return u;
}

export function undo(pos, u) {
  const { b } = pos;
  const f = from(u.m), t = to(u.m);
  const turn = pos.turn = 1 - pos.turn;
  b[f] = promo(u.m) ? P | (turn << 3) : b[t];
  b[t] = u.cap;
  pos.castle = u.castle; pos.ep = u.ep; pos.half = u.half;
  if (type(b[f]) === P) {
    if (t === u.ep) b[t + (turn ? -8 : 8)] = P | ((1 - turn) << 3);
  } else if (type(b[f]) === K) {
    pos.k[turn] = f;
    if (t - f === 2) { b[f + 3] = b[f + 1]; b[f + 1] = 0; }
    else if (f - t === 2) { b[f - 4] = b[f - 1]; b[f - 1] = 0; }
  }
}

export function legal(pos) {
  return pseudo(pos).filter((m) => {
    const u = make(pos, m);
    const ok = !attacked(pos, pos.k[1 - pos.turn], pos.turn);
    undo(pos, u);
    return ok;
  });
}

export function play(pos, m) { const q = clone(pos); make(q, m); return q; }

/** Допустимый ход по записи или null. */
export function find(pos, uci) {
  return legal(pos).find((m) => toUci(m) === uci) ?? null;
}

/** Что съедено этим ходом (0, если ничего). */
export function captured(pos, m) {
  if (type(pos.b[from(m)]) === P && to(m) === pos.ep) return P | ((1 - pos.turn) << 3);
  return pos.b[to(m)];
}

/** Ключ позиции для правила трёх повторений. */
export function key(pos) {
  // Взятие на проходе считается, только если оно действительно возможно.
  const ep = pos.ep >= 0 && legal(pos).some((m) => to(m) === pos.ep && type(pos.b[from(m)]) === P) ? pos.ep : -1;
  return `${pos.b.join()}|${pos.turn}|${pos.castle}|${ep}`;
}

/** Мат невозможен: остались короли и не больше одной лёгкой фигуры либо только одноцветные слоны. */
export function bare(pos) {
  let minors = 0, knights = 0;
  const shades = new Set();
  for (let s = 0; s < 64; s++) {
    const t = type(pos.b[s]);
    if (!t || t === K) continue;
    if (t !== N && t !== B) return false;
    minors++;
    if (t === N) knights++; else shades.add((file(s) + row(s)) & 1);
  }
  return minors <= 1 || (!knights && shades.size === 1);
}
