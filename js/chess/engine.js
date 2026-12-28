// Компьютерный соперник: перебор альфа-бета с досчётом взятий.

import { P, N, B, R, Q, K, legal, pseudo, make, undo, attacked, inCheck, from, to, promo, type, clone, bare } from './rules.js';

export const VALUE = [0, 100, 320, 330, 500, 900, 0];
export const MATE = 30000;

// blunder — доля ходов наугад, noise — разброс оценки в сотых долях пешки
export const LEVELS = [
  { id: 'chick', icon: '🐣', name: 'Цыплёнок', about: 'Только учится', depth: 1, blunder: 0.45, noise: 160, ms: 300 },
  { id: 'kitten', icon: '🐱', name: 'Котёнок', about: 'Любит съедать фигуры', depth: 1, blunder: 0.12, noise: 70, ms: 300 },
  { id: 'fox', icon: '🦊', name: 'Лиса', about: 'Хитрая, думает наперёд', depth: 2, blunder: 0, noise: 30, ms: 600 },
  { id: 'bear', icon: '🐻', name: 'Медведь', about: 'Самый сильный', depth: 8, blunder: 0, noise: 6, ms: 1000 },
];

// Насколько хороша клетка для фигуры, со стороны белых (первая строка — восьмая горизонталь)
const T = {
  [P]: [0, 0, 0, 0, 0, 0, 0, 0, 50, 50, 50, 50, 50, 50, 50, 50, 10, 10, 20, 30, 30, 20, 10, 10, 5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0, 5, -5, -10, 0, 0, -10, -5, 5, 5, 10, 10, -20, -20, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  [N]: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 0, 0, 0, -20, -40, -30, 0, 10, 15, 15, 10, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 10, 15, 15, 10, 5, -30, -40, -20, 0, 5, 5, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  [B]: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 5, 0, 0, 0, 0, 5, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  [R]: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, 10, 10, 10, 10, 5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 0, 0, 0, 5, 5, 0, 0, 0],
  [Q]: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 0, 0, 0, 0, 0, -10, -10, 0, 5, 5, 5, 5, 0, -10, -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5, -10, 5, 5, 5, 5, 5, 0, -10, -10, 0, 5, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  [K]: [-30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20, -10, -20, -20, -20, -20, -20, -20, -10, 20, 20, 0, 0, 0, 0, 20, 20, 20, 30, 10, 0, 0, 10, 30, 20],
};
const centre = (s) => Math.max(Math.abs((s & 7) - 3.5), Math.abs((s >> 3) - 3.5)) - 0.5; // 0 в центре, 3 на краю

/** Оценка для стороны, чей ход. */
export function evaluate(pos) {
  const { b } = pos;
  let sum = 0, heavy = 0;
  const mat = [0, 0];
  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (!p) continue;
    const t = p & 7, c = p >> 3;
    mat[c] += VALUE[t];
    if (t !== P) heavy += VALUE[t];
    if (t !== K) sum += c ? -(VALUE[t] + T[t][s ^ 56]) : VALUE[t] + T[t][s];
  }
  const [w, k] = pos.k;
  if (heavy > 2600) {
    sum += T[K][w] - T[K][k ^ 56];
  } else {
    // Окончание: король идёт в центр, сильная сторона оттесняет чужого к краю.
    sum += (centre(k) - centre(w)) * 10;
    const d = mat[0] - mat[1];
    if (Math.abs(d) > 350) {
      const dist = Math.abs((w & 7) - (k & 7)) + Math.abs((w >> 3) - (k >> 3));
      sum += Math.sign(d) * (centre(d > 0 ? k : w) * 25 - dist * 5);
    }
  }
  return pos.turn ? -sum : sum;
}

class Timeout extends Error {}

class Search {
  constructor(pos, ms) { this.pos = pos; this.end = Date.now() + ms; this.nodes = 0; this.killers = []; this.best = 0; }

  order(moves, ply, first) {
    const { b } = this.pos;
    const k = this.killers[ply];
    const w = (m) => {
      if (m === first) return 1e6;
      const cap = b[to(m)];
      if (cap) return 1e4 + VALUE[type(cap)] * 10 - VALUE[type(b[from(m)])];
      if (promo(m)) return 9000 + promo(m);
      return m === k ? 5000 : 0;
    };
    return moves.map((m) => [w(m), m]).sort((a, z) => z[0] - a[0]).map((x) => x[1]);
  }

  tick() { if ((++this.nodes & 1023) === 0 && Date.now() > this.end) throw new Timeout(); }

  /** Ход и проверка, что свой король не под боем; иначе null. */
  go(m) {
    const { pos } = this;
    const u = make(pos, m);
    if (attacked(pos, pos.k[1 - pos.turn], pos.turn)) { undo(pos, u); return null; }
    return u;
  }

  quiet(alpha, beta, ply) {
    this.tick();
    const { pos } = this;
    const check = ply < 40 && inCheck(pos);
    if (!check) {
      const v = evaluate(pos);
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    let any = false;
    for (const m of this.order(pseudo(pos, !check), ply, 0)) {
      const u = this.go(m);
      if (!u) continue;
      any = true;
      let v;
      try { v = -this.quiet(-beta, -alpha, ply + 1); } finally { undo(pos, u); }
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return check && !any ? ply - MATE : alpha;
  }

  search(depth, alpha, beta, ply) {
    const { pos } = this;
    if (pos.half >= 100 || bare(pos)) return 0;
    const check = inCheck(pos);
    if (check) depth++;
    if (depth <= 0) {
      // Пат в конце перебора: иначе сильная сторона случайно отдаёт ничью.
      if (!check && !this.canMove()) return 0;
      return this.quiet(alpha, beta, ply);
    }
    this.tick();
    let any = false;
    for (const m of this.order(pseudo(pos), ply, 0)) {
      const u = this.go(m);
      if (!u) continue;
      any = true;
      let v;
      try { v = -this.search(depth - 1, -beta, -alpha, ply + 1); } finally { undo(pos, u); }
      if (v >= beta) { if (!u.cap) this.killers[ply] = m; return v; }
      if (v > alpha) alpha = v;
    }
    if (!any) return check ? ply - MATE : 0;
    return alpha;
  }

  canMove() {
    for (const m of pseudo(this.pos)) {
      const u = this.go(m);
      if (u) { undo(this.pos, u); return true; }
    }
    return false;
  }
}

/**
 * Оценки всех ходов, от лучшего к худшему: [{m, v}].
 * margin — насколько хуже лучшего ход ещё оценивается точно.
 * repeats(pos) — позиция уже была: повторять её при перевесе невыгодно.
 */
export function rank(position, { depth = 3, ms = 1000, margin = 0, repeats } = {}) {
  const pos = clone(position);
  const s = new Search(pos, ms);
  let list = legal(pos).map((m) => ({ m, v: 0 }));
  list = s.order(list.map((x) => x.m), 0, 0).map((m) => ({ m, v: 0 }));
  const again = new Map(repeats ? list.map(({ m }) => {
    const u = make(pos, m); const r = repeats(pos); undo(pos, u); return [m, r];
  }) : []);
  for (let d = 1; d <= depth; d++) {
    const done = [];
    let best = -Infinity;
    try {
      for (const { m } of list) {
        const u = make(pos, m);
        let v;
        try {
          // Окно чуть шире отступа: ходы хуже него получают верхнюю границу, а не точную оценку.
          const low = best === -Infinity ? -MATE * 2 : best - margin - 1;
          v = again.get(m) ? 0 : -s.search(d - 1, -MATE * 2, -low, 1);
        } finally { undo(pos, u); }
        done.push({ m, v });
        if (v > best) best = v;
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // Недосчитанная глубина годится, если лучший прежний ход уже пересмотрен.
      if (done.length) {
        const seen = new Set(done.map((x) => x.m));
        done.sort((a, z) => z.v - a.v);
        list = [...done, ...list.filter((x) => !seen.has(x.m)).map((x) => ({ m: x.m, v: Math.min(x.v, done[0].v - margin - 1) }))];
      }
      break;
    }
    list = done.sort((a, z) => z.v - a.v);
    if (list.length && Math.abs(list[0].v) > MATE - 100 && MATE - Math.abs(list[0].v) <= d) break; // мат найден
  }
  return list;
}

export function pickMove(pos, level, { rng = Math.random, repeats } = {}) {
  const L = LEVELS[level] || LEVELS[0];
  if (rng() < L.blunder) {
    const all = legal(pos);
    return all[Math.floor(rng() * all.length)];
  }
  const list = rank(pos, { depth: L.depth, ms: L.ms, margin: L.noise, repeats });
  // Мат сильные уровни ставят всегда, остальное — с разбросом.
  if (list[0].v > MATE - 100 && L.blunder === 0) return list[0].m;
  const near = list.filter((x) => x.v >= list[0].v - L.noise);
  return near[Math.floor(rng() * near.length)].m;
}

/** Ход для подсказки. */
export const hint = (pos, repeats) => rank(pos, { depth: 6, ms: 900, repeats })[0]?.m ?? null;

/**
 * Не ошибка ли ход: сколько теряется по сравнению с лучшим и чем ответит соперник.
 * Возвращает null, если всё в порядке, либо {reply, mate, loss}.
 */
export function blunder(position, m) {
  const pos = clone(position);
  const best = rank(pos, { depth: 3, ms: 500 })[0];
  if (!best || best.m === m) return null;
  const u = make(pos, m);
  const answers = rank(pos, { depth: 2, ms: 400 });
  undo(pos, u);
  if (!answers.length) return null;
  const v = -answers[0].v;
  const mate = v < 100 - MATE;
  if (mate ? best.v < 100 - MATE : best.v - v < 180) return null;
  // Партия и так решена в нашу пользу: не пугаем по мелочам.
  if (!mate && v > 900) return null;
  return { reply: answers[0].m, mate, loss: best.v - v };
}
