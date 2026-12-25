// Компьютерный соперник. Видит только то же, что видел бы человек:
// сетку открытых клеток и длины оставшихся кораблей.

import { N } from './game.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export function pickShot(grid, left, rng = Math.random) {
  const at = (x, y) => (x < 0 || y < 0 || x >= N || y >= N ? 'edge' : grid[y * N + x]);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const all = grid.map((v, i) => [i % N, Math.floor(i / N), v]);
  const hits = all.filter(([, , v]) => v === 'hit');

  if (hits.length) {
    // Раненый корабль всегда один: продолжаем вдоль линии или пробуем вокруг.
    const line = hits.length > 1 ? (hits[0][1] === hits[1][1] ? 'h' : 'v') : null;
    const next = [];
    for (const [x, y] of hits) {
      for (const [dx, dy] of DIRS) {
        if (line === 'h' && dy) continue;
        if (line === 'v' && dx) continue;
        if (at(x + dx, y + dy) === null) next.push([x + dx, y + dy]);
      }
    }
    if (next.length) return pick(next);
  }

  // Поиск: случайная клетка, куда ещё помещается самый большой корабль.
  const fits = (x, y, len) => [[1, 0], [0, 1]].some(([dx, dy]) => {
    let run = 1;
    for (const s of [1, -1]) {
      for (let i = 1; i < len && at(x + dx * i * s, y + dy * i * s) === null; i++) run++;
    }
    return run >= len;
  });
  const open = all.filter(([, , v]) => v === null);
  const good = open.filter(([x, y]) => fits(x, y, left[0] || 1));
  const c = pick(good.length ? good : open);
  return [c[0], c[1]];
}
