// Минимальный клиент MQTT 5 и 3.1.1 поверх WebSocket: только QoS 0, хранимые
// сообщения и автоматическое переподключение.

const enc = new TextEncoder();
const dec = new TextDecoder();
const KEEPALIVE = 30;       // секунд, обещание серверу
const PING = 10000;
const SILENCE = 16000;      // столько без единого байта — соединение мёртвое
const EXPIRY = 7 * 86400;   // сервер забудет комнату через неделю

const varint = (n) => {
  const out = [];
  do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 128; out.push(b); } while (n);
  return out;
};
const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
const packet = (head, body) => new Uint8Array([head, ...varint(body.length), ...body]);

function readVarint(b, i) {
  let n = 0, m = 1;
  for (let k = 0; k < 4; k++) {
    if (i >= b.length) return null;
    n += (b[i] & 127) * m;
    m *= 128;
    if (!(b[i++] & 128)) return [n, i];
  }
  throw new Error('bad varint');
}

export class Mqtt {
  /** server: {url, v: 5|4, user?, pass?}; v 4 — это MQTT 3.1.1 */
  constructor(server, topics, { onUp, onDown, onMessage }) {
    Object.assign(this, { ...server, topics, onUp, onDown, onMessage });
    this.up = false;
    this.delay = 1000;
    this.timer = setInterval(() => this._tick(), 5000);
    this.connect();
  }

  /** Новое соединение вместо текущего. */
  connect() {
    if (this.stopped) return;
    clearTimeout(this.retry);
    this.retry = null;
    this._close();
    this.heard = Date.now();
    let buf = new Uint8Array(0);
    let ws;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch { this._again(); return; }
    this.ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      const id = `sf${Math.random().toString(36).slice(2, 14)}`;
      const login = this.user ? [...str(this.user), ...str(this.pass)] : [];
      ws.send(packet(0x10, [...str('MQTT'), this.v, login.length ? 0xc2 : 2,
        KEEPALIVE >> 8, KEEPALIVE & 255, ...this._noProps(), ...str(id), ...login]));
    };
    ws.onmessage = (e) => {
      if (ws !== this.ws) return;
      this.heard = Date.now();
      const add = new Uint8Array(e.data);
      const all = new Uint8Array(buf.length + add.length);
      all.set(buf);
      all.set(add, buf.length);
      buf = all;
      try {
        while (buf.length >= 2) {
          const r = readVarint(buf, 1);
          if (!r || buf.length < r[1] + r[0]) break;
          const head = buf[0], body = buf.slice(r[1], r[1] + r[0]);
          buf = buf.slice(r[1] + r[0]);
          this._packet(head, body);
          if (ws !== this.ws) return;
        }
      } catch { this._lost(); }
    };
    ws.onclose = ws.onerror = () => { if (ws === this.ws) this._lost(); };
  }

  /** obj === null с retain удаляет хранимое сообщение. */
  publish(topic, obj, retain = false) {
    if (!this.up) return;
    const props = this.v === 5 && retain && obj ? [5, 2, EXPIRY >>> 24, (EXPIRY >>> 16) & 255, (EXPIRY >>> 8) & 255, EXPIRY & 255] : this._noProps();
    this._send(packet(retain ? 0x31 : 0x30, [...str(topic), ...props, ...(obj ? enc.encode(JSON.stringify(obj)) : [])]));
  }

  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this._close();
  }

  _noProps() { return this.v === 5 ? [0] : []; }
  _props(b, i) { return this.v === 5 ? readVarint(b, i) : [0, i]; }

  _send(p) { try { if (this.ws?.readyState === 1) this.ws.send(p); } catch { this._lost(); } }

  _close() {
    const ws = this.ws;
    this.ws = null;
    if (this.up) { this.up = false; this.onDown(); }
    try { ws?.close(); } catch { /* уже закрыт */ }
  }

  _lost() { this._close(); this._again(); }

  _again() {
    if (this.stopped || this.retry) return;
    this.retry = setTimeout(() => this.connect(), this.delay);
    this.delay = Math.min(this.delay * 2, 15000);
  }

  _tick() {
    if (!this.ws) return;
    const quiet = Date.now() - this.heard;
    if (quiet > SILENCE) this._lost();
    else if (this.up && quiet > PING - 5000) this._send(new Uint8Array([0xc0, 0]));
  }

  _packet(head, b) {
    const type = head >> 4;
    if (type === 2) { // CONNACK
      if (b[1] !== 0) return this._lost();
      this._send(packet(0x82, [0, 1, ...this._noProps(), ...this.topics.flatMap((t) => [...str(t), 0])]));
    } else if (type === 9) { // SUBACK
      const [n, i] = this._props(b, 2);
      if (b.slice(i + n).some((c) => c >= 128)) return this._lost();
      this.up = true;
      this.delay = 1000;
      this.onUp();
    } else if (type === 3) { // PUBLISH
      let i = 2 + (b[0] << 8) + b[1];
      const topic = dec.decode(b.slice(2, i));
      if ((head >> 1) & 3) i += 2;
      const [n, j] = this._props(b, i);
      let msg = null;
      try { msg = JSON.parse(dec.decode(b.slice(j + n))); } catch { /* пусто или мусор */ }
      this.onMessage(topic, msg, !!(head & 1));
    } else if (type === 14) { // DISCONNECT
      this._lost();
    }
  }
}
