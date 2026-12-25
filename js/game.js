// Правила игры: чистые функции без DOM и сети.

export const N = 10;
export const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
export const LETTERS = 'АБВГДЕЖЗИК';

const inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N;

export function cellsOf({ x, y, len, dir }) {
  return Array.from({ length: len }, (_, i) =>
    dir === 'v' ? [x, y + i] : [x + i, y]);
}

export function isShip(s) {
  return !!s && [s.x, s.y, s.len].every(Number.isInteger) &&
    s.len >= 1 && s.len <= 4 && (s.dir === 'h' || s.dir === 'v') &&
    cellsOf(s).every(([x, y]) => inside(x, y));
}

/** Можно ли поставить ship рядом с others (корабли не касаются даже углами). */
export function canPlace(others, ship) {
  if (!isShip(ship)) return false;
  const mine = cellsOf(ship);
  return others.every((o) => cellsOf(o).every(([ox, oy]) =>
    mine.every(([x, y]) => Math.max(Math.abs(x - ox), Math.abs(y - oy)) > 1)));
}

export function validFleet(ships) {
  if (!Array.isArray(ships) || ships.length !== FLEET.length || !ships.every(isShip)) return false;
  const lens = ships.map((s) => s.len).sort((a, b) => b - a);
  return lens.every((l, i) => l === FLEET[i]) &&
    ships.every((s, i) => canPlace(ships.slice(0, i), s));
}

/** Все допустимые места для корабля длины len. */
export function placements(others, len, dirs = ['h', 'v']) {
  const out = [];
  for (const dir of len === 1 ? ['h'] : dirs) {
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const s = { x, y, len, dir };
        if (canPlace(others, s)) out.push(s);
      }
    }
  }
  return out;
}

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

export function randomFleet(rng = Math.random) {
  for (;;) {
    const ships = [];
    for (const len of FLEET) {
      const s = pick(placements(ships, len), rng);
      if (!s) break;
      ships.push(s);
    }
    if (ships.length === FLEET.length) return ships;
  }
}

/** Ближайшее допустимое место к want не дальше maxDist клеток, иначе null. */
export function nearest(others, want, maxDist) {
  let best = null;
  let bestD = maxDist + 1e-9;
  for (const s of placements(others, want.len, [want.dir])) {
    const d = Math.hypot(s.x - want.x, s.y - want.y);
    if (d <= bestD && (!best || d < bestD)) { best = s; bestD = d; }
  }
  return best;
}

// --- Журнал: [{by: 0|1, x, y, r: 'miss'|'hit'|'sunk', ship?}] ---

/** Что известно о поле, по которому стреляет by. Массив из 100: null|miss|hit|sunk|halo */
export function gridOf(log, by) {
  const g = Array(N * N).fill(null);
  for (const e of log) {
    if (e.by !== by) continue;
    if (e.r !== 'sunk') { g[e.y * N + e.x] = e.r; continue; }
    const cells = cellsOf(e.ship);
    for (const [cx, cy] of cells) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx, y = cy + dy;
          if (inside(x, y) && g[y * N + x] === null) g[y * N + x] = 'halo';
        }
      }
    }
    for (const [x, y] of cells) g[y * N + x] = 'sunk';
  }
  return g;
}

export const sunkBy = (log, by) => log.filter((e) => e.by === by && e.r === 'sunk').map((e) => e.ship);

/** Длины ещё не потопленных кораблей соперника игрока by. */
export function remaining(log, by) {
  const left = [...FLEET];
  for (const s of sunkBy(log, by)) left.splice(left.indexOf(s.len), 1);
  return left;
}

export function winnerOf(log) {
  for (const p of [0, 1]) if (sunkBy(log, p).length === FLEET.length) return p;
  return null;
}

/** Чей ход: попал — стреляешь снова, промах — ход переходит. */
export function turnOf(first, log) {
  if (winnerOf(log) !== null) return null;
  const last = log[log.length - 1];
  if (!last) return first;
  return last.r === 'miss' ? 1 - last.by : last.by;
}

/** Результат выстрела by по расстановке ships; null, если клетка уже открыта. */
export function resolveShot(ships, log, by, x, y) {
  const g = gridOf(log, by);
  if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(x, y) || g[y * N + x] !== null) return null;
  const ship = ships.find((s) => cellsOf(s).some(([a, b]) => a === x && b === y));
  if (!ship) return { by, x, y, r: 'miss' };
  const dead = cellsOf(ship).every(([a, b]) => (a === x && b === y) || g[b * N + a] === 'hit');
  return dead
    ? { by, x, y, r: 'sunk', ship: { x: ship.x, y: ship.y, len: ship.len, dir: ship.dir } }
    : { by, x, y, r: 'hit' };
}

/** Согласуется ли присланный соперником результат с тем, что уже известно. */
export function plausible(log, e) {
  const g = gridOf(log, e.by);
  if (g[e.y * N + e.x] !== null) return false;
  if (e.r === 'miss' || e.r === 'hit') return true;
  if (e.r !== 'sunk' || !isShip(e.ship) || !remaining(log, e.by).includes(e.ship.len)) return false;
  const cells = cellsOf(e.ship);
  return cells.some(([a, b]) => a === e.x && b === e.y) &&
    cells.every(([a, b]) => (a === e.x && b === e.y) || g[b * N + a] === 'hit');
}
