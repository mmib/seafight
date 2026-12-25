// Рисование полей в SVG и жесты: прицеливание и расстановка.

import { N, FLEET, LETTERS, cellsOf, canPlace, nearest, placements } from './game.js';

const NS = 'http://www.w3.org/2000/svg';

function shipPath(len) {
  const e = len * 10;
  return `M3 1.9H${e - 5}Q${e - 1.8} 2.6 ${e - 0.7} 5Q${e - 1.8} 7.4 ${e - 5} 8.1H3Q1.1 8.1 1.1 5Q1.1 1.9 3 1.9Z`;
}

/** Корабль, вид сверху. Координаты в клетках, клетка = 10 единиц. */
export function shipSvg(s, cls = '', attrs = '') {
  const pos = s.dir === 'v'
    ? `translate(${s.x * 10 + 10} ${s.y * 10}) rotate(90)`
    : `translate(${s.x * 10} ${s.y * 10})`;
  let deck = '';
  for (let i = 0; i < s.len; i++) {
    const c = i * 10 + 5 - (s.len > 1 && i === s.len - 1 ? 1.4 : 0);
    deck += s.len > 2 && i === 1
      ? `<rect class="deck" x="${c - 3}" y="3.4" width="6" height="3.2" rx="1"/>`
      : `<path class="gun" d="M${c} 5h3.4"/><circle class="deck" cx="${c}" cy="5" r="1.5"/>`;
  }
  return `<g class="ship ${cls}" ${attrs} transform="${pos}"><path class="hull" d="${shipPath(s.len)}"/>${deck}</g>`;
}

const BURST = 'M5 .9 6 3.3 8.3 2 7.2 4.3 9.3 5.2 7.1 6 8 8.3 5.8 7.1 4.9 9.2 4 7 1.7 8.1 2.9 5.9.8 4.9 3 4 2 1.7 4.2 3Z';

function markSvg(kind, x, y, fresh) {
  const inner = {
    miss: '<circle class="miss" cx="5" cy="5" r="1.9"/>',
    halo: '<circle class="halo" cx="5" cy="5" r=".8"/>',
    hit: `<path class="burst" d="${BURST}"/>`,
    sunk: '<path class="cross" d="M2.8 2.8 7.2 7.2M7.2 2.8 2.8 7.2"/>',
  }[kind];
  const ring = fresh ? '<circle class="ripple" cx="5" cy="5" r="4"/>' : '';
  return `<g transform="translate(${x * 10} ${y * 10})"><g class="mark ${fresh ? 'fresh' : ''}">${inner}</g>${ring}</g>`;
}

function gridSvg() {
  let s = '<rect class="sea" x="0" y="0" width="100" height="100" rx="1.5"/><path class="lines" d="';
  for (let i = 1; i < N; i++) s += `M${i * 10} 0V100M0 ${i * 10}H100`;
  s += '"/>';
  for (let i = 0; i < N; i++) {
    s += `<text class="lbl" x="${i * 10 + 5}" y="-1.8">${LETTERS[i]}</text>`;
    s += `<text class="lbl" x="-3.6" y="${i * 10 + 6.7}">${i + 1}</text>`;
  }
  return s;
}

function makeSvg(host, viewBox, label) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  svg.innerHTML = `${gridSvg()}<g class="l-ships"></g><g class="l-marks"></g><g class="l-over"></g>`;
  host.replaceChildren(svg);
  return svg;
}

/** Точка касания в координатах SVG. */
function toLocal(svg, e) {
  return new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
}

export class Board {
  constructor(host, label, onFire) {
    this.svg = makeSvg(host, '-7 -7 108 108', label);
    this.layer = (n) => this.svg.querySelector(`.l-${n}`);
    this.grid = Array(100).fill(null);
    this.active = false;
    if (onFire) this._aiming(onFire);
  }

  /** ships — корабли для показа, grid — отметки, last — последний выстрел. */
  update({ ships = [], ghosts = [], grid, last, fresh, active = false }) {
    const key = JSON.stringify([ships, ghosts, grid, last]);
    this.grid = grid;
    this.active = active;
    if (!active) this._aim(null);
    if (key === this.key) return;
    this.key = key;
    this.layer('ships').innerHTML =
      ships.map((s) => {
        const dead = cellsOf(s).every(([x, y]) => grid[y * N + x] === 'sunk');
        return shipSvg(s, dead ? 'dead' : '');
      }).join('') + ghosts.map((s) => shipSvg(s, 'survivor')).join('');
    let m = '';
    grid.forEach((v, i) => {
      if (!v) return;
      const x = i % N, y = Math.floor(i / N);
      m += markSvg(v, x, y, fresh && last && last.x === x && last.y === y);
    });
    if (last) m += `<rect class="last" x="${last.x * 10 + 0.4}" y="${last.y * 10 + 0.4}" width="9.2" height="9.2" rx="1"/>`;
    this.layer('marks').innerHTML = m;
  }

  _aim(c) {
    this.target = c;
    const free = c && this.grid[c.y * N + c.x] === null;
    this.layer('over').innerHTML = !c ? '' :
      `<g class="aim ${free ? '' : 'no'}"><rect x="${c.x * 10}" y="0" width="10" height="100"/>` +
      `<rect x="0" y="${c.y * 10}" width="100" height="10"/>` +
      `<rect class="cell" x="${c.x * 10}" y="${c.y * 10}" width="10" height="10" rx="1"/></g>`;
  }

  _aiming(onFire) {
    const { svg } = this;
    let id = null;
    const at = (e) => {
      const p = toLocal(svg, e);
      const x = Math.floor(p.x / 10), y = Math.floor(p.y / 10);
      return x >= 0 && y >= 0 && x < N && y < N ? { x, y } : null;
    };
    const end = () => { id = null; this._aim(null); };
    svg.style.touchAction = 'none';
    svg.addEventListener('pointerdown', (e) => {
      if (!this.active || id !== null || e.button) return;
      id = e.pointerId;
      svg.setPointerCapture(id);
      this._aim(at(e));
    });
    svg.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      if (this.active) this._aim(at(e));
    });
    svg.addEventListener('pointerup', (e) => {
      if (e.pointerId !== id) return;
      const c = this.active && at(e);
      end();
      if (c && this.grid[c.y * N + c.x] === null) onFire(c.x, c.y);
    });
    svg.addEventListener('pointercancel', (e) => { if (e.pointerId === id) end(); });
  }
}

// --- Расстановка -----------------------------------------------------------

const DOCK = 0.8; // масштаб кораблей в порту

/** Места в порту: снизу для вертикального экрана, справа для горизонтального. */
function dockSlots(wide) {
  const rows = wide ? [[0], [1], [2], [3, 4], [5, 6], [7, 8, 9]] : [[0, 1, 2], [3, 4, 5, 6, 7, 8, 9]];
  const slots = [];
  rows.forEach((row, r) => {
    let x = wide ? 107 : 0;
    for (const i of row) {
      slots[i] = { x, y: wide ? 12 + r * 13 : 105 + r * 12 };
      x += FLEET[i] * 10 * DOCK + 3;
    }
  });
  return slots;
}

export class Setup {
  /** onChange(ships, moved): ships — 10 мест, null означает «в порту». */
  constructor(host, onChange) {
    this.host = host;
    this.onChange = onChange;
    this.ships = FLEET.map(() => null);
    this.mq = matchMedia('(orientation: landscape)');
    this.mq.addEventListener('change', () => this._build());
    this._build();
  }

  set(ships) {
    this.ships = ships;
    this.drag = null;
    this._draw();
  }

  _build() {
    const wide = this.mq.matches;
    this.drag = null;
    this.slots = dockSlots(wide);
    this.svg = makeSvg(this.host, wide ? '-7 -7 150 108' : '-7 -7 108 135', 'Расстановка кораблей');
    this.svg.style.touchAction = 'none';
    this.svg.addEventListener('pointerdown', (e) => this._down(e));
    this.svg.addEventListener('pointermove', (e) => this._move(e));
    this.svg.addEventListener('pointerup', (e) => this._up(e));
    this.svg.addEventListener('pointercancel', (e) => {
      if (e.pointerId === this.drag?.id) { this.drag = null; this._draw(); }
    });
    this._draw();
  }

  _others(i) { return this.ships.filter((s, j) => s && j !== i); }

  _draw(shake = -1) {
    const d = this.drag;
    let h = '';
    this.ships.forEach((s, i) => {
      if (d?.moved && d.i === i) return;
      if (s) { h += shipSvg(s, i === shake ? 'shake' : ''); return; }
      const p = this.slots[i];
      h += `<g transform="translate(${p.x} ${p.y}) scale(${DOCK})">${shipSvg({ x: 0, y: 0, len: FLEET[i], dir: 'h' })}</g>`;
    });
    this.svg.querySelector('.l-ships').innerHTML = h;
    let o = '';
    if (d?.moved) {
      const ok = d.snap && canPlace(this._others(d.i), d.snap);
      const show = d.near || d.snap;
      if (show) {
        const w = show.dir === 'h' ? show.len * 10 : 10, hh = show.dir === 'h' ? 10 : show.len * 10;
        o += `<rect class="drop ${d.near ? 'ok' : 'bad'}" x="${show.x * 10}" y="${show.y * 10}" width="${w}" height="${hh}" rx="2"/>`;
      }
      o += shipSvg({ x: d.fx, y: d.fy, len: FLEET[d.i], dir: d.dir }, `lifted ${ok || d.near ? '' : 'bad'}`);
    }
    this.svg.querySelector('.l-over').innerHTML = o;
  }

  _hit(p) {
    for (let i = 0; i < FLEET.length; i++) {
      const s = this.ships[i];
      if (s && cellsOf(s).some(([x, y]) => x === Math.floor(p.x / 10) && y === Math.floor(p.y / 10))) {
        return { i, dir: s.dir, gx: p.x / 10 - s.x, gy: p.y / 10 - s.y };
      }
      const q = this.slots[i];
      const w = FLEET[i] * 10 * DOCK;
      if (!s && p.x >= q.x - 1.5 && p.x <= q.x + w + 1.5 && p.y >= q.y - 2 && p.y <= q.y + 10) {
        return { i, dir: 'h', gx: (p.x - q.x) / 10 / DOCK, gy: 0.5 };
      }
    }
    return null;
  }

  _down(e) {
    if (this.drag || e.button) return;
    const p = toLocal(this.svg, e);
    const h = this._hit(p);
    if (!h) return;
    this.svg.setPointerCapture(e.pointerId);
    this.drag = { ...h, id: e.pointerId, sx: e.clientX, sy: e.clientY, moved: false };
  }

  _move(e) {
    const d = this.drag;
    if (e.pointerId !== d?.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) return;
    d.moved = true;
    const p = toLocal(this.svg, e);
    d.fx = p.x / 10 - d.gx;
    d.fy = p.y / 10 - d.gy;
    const over = p.x > -5 && p.y > -5 && p.x < 104 && p.y < 104;
    const want = { x: Math.round(d.fx), y: Math.round(d.fy), len: FLEET[d.i], dir: d.dir };
    const inField = cellsOf(want).every(([x, y]) => x >= 0 && y >= 0 && x < N && y < N);
    d.snap = over && inField ? want : null;
    d.near = over ? nearest(this._others(d.i), want, 1.5) : null;
    d.out = !over;
    this._draw();
  }

  _up(e) {
    const d = this.drag;
    if (e.pointerId !== d?.id) return;
    this.drag = null;
    if (d.moved) {
      if (d.near) this.ships[d.i] = d.near;
      else if (d.out) this.ships[d.i] = null;
      this._draw();
      this.onChange(this.ships, true);
    } else {
      this._tap(d);
    }
  }

  /** Тап: корабль на поле поворачивается, корабль из порта встаёт на свободное место. */
  _tap(d) {
    const s = this.ships[d.i];
    const others = this._others(d.i);
    let next;
    if (!s) {
      const all = placements(others, FLEET[d.i]);
      next = all[Math.floor(Math.random() * all.length)];
    } else {
      if (s.len === 1) return;
      const k = Math.floor(s.dir === 'h' ? d.gx : d.gy);
      const want = s.dir === 'h'
        ? { x: s.x + k, y: s.y - k, len: s.len, dir: 'v' }
        : { x: s.x - k, y: s.y + k, len: s.len, dir: 'h' };
      next = nearest(others, want, 3.7);
    }
    if (next) this.ships[d.i] = next;
    this._draw(next ? -1 : d.i);
    this.onChange(this.ships, !!next);
  }
}

/** Силуэты флота; потопленные перечёркнуты. left — длины уцелевших. */
export function fleetSvg(left) {
  const rest = [...left];
  const rows = [[4, 3, 3], [2, 2, 2, 1, 1, 1, 1]];
  let h = '';
  rows.forEach((row, r) => {
    let x = 0;
    for (const len of row) {
      const i = rest.indexOf(len);
      if (i >= 0) rest.splice(i, 1);
      h += `<g transform="translate(${x} ${r * 12})">${shipSvg({ x: 0, y: 0, len, dir: 'h' }, i >= 0 ? '' : 'gone')}` +
        `${i >= 0 ? '' : `<path class="cross" d="M1 5H${len * 10 - 1}"/>`}</g>`;
      x += len * 10 + 3;
    }
  });
  return `<svg viewBox="0 0 119 22" role="img" aria-label="Осталось кораблей: ${left.length}">${h}</svg>`;
}
