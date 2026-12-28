// Доска в SVG: фигуры, подсветка, ходы касанием и перетаскиванием. Клетка = 10 единиц.

import { type, color, file, row, from, to, promo, K } from './rules.js';

const BASE = '<path d="M2.3 8.9H7.7V8.1Q7.7 7.4 7 7.4H3Q2.3 7.4 2.3 8.1Z"/>';
const SHAPES = [
  '',
  `<path d="M4.2 4.3H5.8Q5.8 6.4 6.9 7.4H3.1Q4.2 6.4 4.2 4.3Z"/>${BASE}<circle cx="5" cy="3.4" r="1.45"/>`,
  `<path d="M3.2 7.4Q3.1 5.7 4.8 4.6L3.5 5.1Q2.5 5.5 2.1 4.5L3.6 2.6 3.9 1.2 4.9 2Q7.6 2.4 7.3 5.5L7 7.4Z"/>${BASE}<circle class="ink" cx="4.3" cy="3.1" r=".32"/>`,
  `<path d="M5 1.9Q7.1 3.7 6.3 5.2L5.7 5.7 6.5 7.4H3.5L4.3 5.7 3.7 5.2Q2.9 3.7 5 1.9Z"/>${BASE}<circle cx="5" cy="1.5" r=".6"/><path class="line" d="M5 3.2V4.8M4.2 4H5.8"/>`,
  `<path d="M2.8 1.6H4V2.4H4.5V1.6H5.5V2.4H6V1.6H7.2V3.5L6.4 4.1 6.8 7.4H3.2L3.6 4.1 2.8 3.5Z"/>${BASE}<path class="line" d="M3.6 4.1H6.4"/>`,
  `<path d="M1.9 2.8L3.5 4.7 3.8 2.1 5 4.4 6.2 2.1 6.5 4.7 8.1 2.8 7 7.4H3Z"/>${BASE}<circle cx="1.9" cy="2.5" r=".5"/><circle cx="3.8" cy="1.7" r=".5"/><circle cx="6.2" cy="1.7" r=".5"/><circle cx="8.1" cy="2.5" r=".5"/>`,
  `<path class="plus" d="M5 .8V3.4M4 1.7H6"/><path d="M5 3.7Q6 2.7 7.3 3.2 8.8 4.1 6.9 7.4H3.1Q1.2 4.1 2.7 3.2 4 2.7 5 3.7Z"/>${BASE}<path class="line" d="M5 3.7V7.2"/>`,
];

export const pieceSvg = (p) => `<g class="piece ${color(p) ? 'black' : 'white'}">${SHAPES[type(p)]}</g>`;
export const pieceIcon = (p) => `<svg viewBox="1 .5 8 9" aria-hidden="true">${pieceSvg(p)}</svg>`;

const NS = 'http://www.w3.org/2000/svg';

export class Board {
  /** onMove(список ходов из одной клетки в другую, перетащено ли): несколько — при превращении. */
  constructor(host, onMove) {
    this.onMove = onMove;
    this.moves = [];
    this.sel = null;
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.setAttribute('viewBox', '0 0 80 80');
    this.svg.setAttribute('role', 'img');
    this.svg.setAttribute('aria-label', 'Шахматная доска');
    this.svg.innerHTML = '<g class="l-squares"></g><g class="l-marks"></g><g class="l-pieces"></g><g class="l-over"></g>';
    host.replaceChildren(this.svg);
    this.svg.style.touchAction = 'none';
    this.svg.addEventListener('pointerdown', (e) => this._down(e));
    this.svg.addEventListener('pointermove', (e) => this._move(e));
    this.svg.addEventListener('pointerup', (e) => this._up(e));
    this.svg.addEventListener('pointercancel', (e) => { if (e.pointerId === this.drag?.id) { this.drag = null; this._draw(); } });
  }

  _layer(n) { return this.svg.querySelector(`.l-${n}`); }
  _xy(s) { return this.flip ? [70 - file(s) * 10, 70 - row(s) * 10] : [file(s) * 10, row(s) * 10]; }

  /**
   * pos, flip — внизу чёрные, moves — доступные ходы, last — последний ход,
   * check — клетка короля под шахом, danger — свои фигуры в опасности,
   * focus — клетки, о которых говорит тренер, arrow — ход-подсказка,
   * slide — показать движение последнего хода.
   */
  update(v) {
    const old = this.v;
    this.v = v;
    this.moves = v.moves;
    if (v.flip !== this.flip || !old) { this.flip = v.flip; this._squares(); }
    if (old?.pos !== v.pos) { this.sel = null; this.drag = null; }
    if (!v.moves.length) { this.sel = null; this.drag = null; }
    this._draw();
    if (v.slide && v.last !== null) this._slide(v.last);
  }

  _squares() {
    let h = '';
    for (let s = 0; s < 64; s++) {
      const [x, y] = this._xy(s);
      const dark = (file(s) + row(s)) & 1;
      h += `<rect class="${dark ? 'dark' : 'light'}" x="${x}" y="${y}" width="10" height="10"/>`;
      const cl = dark ? 'on-dark' : 'on-light';
      if (y === 70) h += `<text class="${cl}" x="${x + 9.4}" y="79.3" text-anchor="end">${'abcdefgh'[file(s)]}</text>`;
      if (x === 0) h += `<text class="${cl}" x=".6" y="${y + 2.6}">${8 - row(s)}</text>`;
    }
    this._layer('squares').innerHTML = h;
  }

  _draw() {
    const { pos, last, check, danger, focus, arrow } = this.v;
    const box = (s, cl, pad = 0) => {
      const [x, y] = this._xy(s);
      return `<rect class="${cl}" x="${x + pad}" y="${y + pad}" width="${10 - pad * 2}" height="${10 - pad * 2}"/>`;
    };
    let h = '';
    if (last !== null) h += box(from(last), 'last') + box(to(last), 'last');
    if (check >= 0) h += box(check, 'check');
    for (const s of danger) h += box(s, 'danger', 0.5);
    for (const s of focus) h += box(s, 'focus', 0.5);
    if (this.sel !== null) h += box(this.sel, 'sel');
    this._layer('marks').innerHTML = h;

    h = '';
    pos.b.forEach((p, s) => {
      if (!p || (this.drag?.moved && this.drag.s === s)) return;
      const [x, y] = this._xy(s);
      h += `<g transform="translate(${x} ${y})"><g data-s="${s}">${pieceSvg(p)}</g></g>`;
    });
    this._layer('pieces').innerHTML = h;

    h = '';
    if (this.sel !== null) {
      for (const d of new Set(this.moves.filter((m) => from(m) === this.sel).map(to))) {
        const [x, y] = this._xy(d);
        h += pos.b[d] ? `<circle class="take" cx="${x + 5}" cy="${y + 5}" r="4.3"/>`
          : `<circle class="dot" cx="${x + 5}" cy="${y + 5}" r="1.6"/>`;
      }
    }
    if (arrow !== null) {
      const [a, b] = [this._xy(from(arrow)), this._xy(to(arrow))].map(([x, y]) => [x + 5, y + 5]);
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const deg = Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI;
      h += `<path class="arrow" transform="translate(${a[0]} ${a[1]}) rotate(${deg})" d="M3 -.8H${len - 3}V-2.4L${len + 1} 0 ${len - 3} 2.4V.8H3Z"/>`;
    }
    const d = this.drag;
    if (d?.moved) {
      if (d.over !== null && this._options(d.s, d.over).length) h += box(d.over, 'drop', 0.4);
      h += `<g class="lifted" transform="translate(${d.x - 7} ${d.y - 9}) scale(1.4)">${pieceSvg(pos.b[d.s])}</g>`;
    }
    this._layer('over').innerHTML = h;
  }

  _slide(m) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const run = (a, b) => {
      const [x0, y0] = this._xy(a), [x1, y1] = this._xy(b);
      this.svg.querySelector(`[data-s="${b}"]`)?.animate(
        [{ transform: `translate(${x0 - x1}px, ${y0 - y1}px)` }, { transform: 'none' }],
        { duration: 260, easing: 'ease-out' });
    };
    const f = from(m), t = to(m);
    run(f, t);
    if (type(this.v.pos.b[t]) === K && Math.abs(t - f) === 2) run(t > f ? t + 1 : t - 2, (f + t) / 2); // ладья при рокировке
  }

  _options(a, b) { return this.moves.filter((m) => from(m) === a && to(m) === b); }

  _at(e) {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(this.svg.getScreenCTM().inverse());
    let x = Math.floor(p.x / 10), y = Math.floor(p.y / 10);
    const inside = x >= 0 && y >= 0 && x < 8 && y < 8;
    if (this.flip) { x = 7 - x; y = 7 - y; }
    return { x: p.x, y: p.y, s: inside ? y * 8 + x : null };
  }

  _go(a, b, dragged) {
    const list = this._options(a, b);
    this.sel = null;
    if (list.length) this.onMove(list.sort((x, y) => promo(y) - promo(x)), dragged); else this._draw();
  }

  _down(e) {
    if (this.drag || e.button || !this.moves.length) return;
    const { s } = this._at(e);
    if (s === null) return;
    const p = this.v.pos.b[s];
    if (p && color(p) === this.v.pos.turn) {
      this.drag = { id: e.pointerId, s, was: this.sel === s, sx: e.clientX, sy: e.clientY, moved: false, over: null };
      this.svg.setPointerCapture(e.pointerId);
      this.sel = s;
      this._draw();
    } else if (this.sel !== null) {
      this._go(this.sel, s, false);
    }
  }

  _move(e) {
    const d = this.drag;
    if (e.pointerId !== d?.id) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) return;
    d.moved = true;
    const { x, y, s } = this._at(e);
    Object.assign(d, { x, y, over: s });
    this._draw();
  }

  _up(e) {
    const d = this.drag;
    if (e.pointerId !== d?.id) return;
    this.drag = null;
    if (d.moved && d.over !== null && d.over !== d.s) { this._go(d.s, d.over, true); return; }
    if (!d.moved && d.was) this.sel = null; // повторный тап снимает выделение
    this._draw();
  }
}
