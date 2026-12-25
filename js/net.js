// Связь двух устройств через WebRTC (PeerJS) с автоматическим восстановлением.
//
// Создатель комнаты занимает на сервере PeerJS имя, полученное из кода, гость
// подключается к нему. Переподключает всегда гость; создатель следит, чтобы
// его имя оставалось доступным.

import { PEER_OPTIONS } from './config.js';

const PREFIX = 'mb-seafight-';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // без похожих 0/O, 1/I/L
const PING = 3000;
const DEAD = 10000;
const CONNECT_TIMEOUT = 15000;
const HOST_REFRESH = 45000;

const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export const newCode = () => Array.from(bytes(5), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const newToken = () => Array.from(bytes(12), (b) => b.toString(16).padStart(2, '0')).join('');
export const cleanCode = (s) => String(s).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 5);
export const isCode = (s) => s.length === 5 && [...s].every((c) => ALPHABET.includes(c));

export class Link {
  /**
   * o.role 'host'|'guest', o.code, o.token — секрет этого устройства;
   * o.admit(token, live) — пускать ли гостя (только для создателя);
   * o.onOpen(), o.onData(msg), o.onStatus(status):
   * connecting | waiting | online | lost | nohost | failed | busy
   */
  constructor(o) {
    this.o = o;
    this.live = false;
    this.fails = 0;
    this.gen = 0;
    this.lastTick = Date.now();
    this.wake = () => document.visibilityState === 'visible' && this._wake();
    document.addEventListener('visibilitychange', this.wake);
    addEventListener('online', this.wake);
    addEventListener('pageshow', this.wake);
    this.timer = setInterval(() => this._tick(), PING);
    this._status('connecting');
    this._boot();
  }

  send(msg) {
    if (!this.live) return;
    try { this.conn.send(msg); } catch { this._drop(); }
  }

  stop() {
    this.stopped = true;
    this.live = false;
    clearInterval(this.timer);
    clearTimeout(this.retryT);
    document.removeEventListener('visibilitychange', this.wake);
    removeEventListener('online', this.wake);
    removeEventListener('pageshow', this.wake);
    this._destroy();
  }

  _status(s) {
    if (this.stopped || this.status === s) return;
    this.status = s;
    this.o.onStatus(s);
  }

  _destroy() {
    this.gen++;
    this.conn = null;
    const p = this.peer;
    this.peer = null;
    try { p?.destroy(); } catch { /* уже закрыт */ }
  }

  _boot() {
    if (this.stopped) return;
    clearTimeout(this.retryT);
    this.retryT = null;
    this.live = false;
    this._destroy();
    this.bootAt = Date.now();
    const gen = this.gen;
    const on = (obj, ev, fn) => obj.on(ev, (...a) => { if (gen === this.gen && !this.stopped) fn(...a); });
    const host = this.o.role === 'host';
    // Постоянный token позволяет создателю сразу вернуть себе имя после перезагрузки.
    const peer = host
      ? new Peer(PREFIX + this.o.code, { ...PEER_OPTIONS, token: this.o.token })
      : new Peer({ ...PEER_OPTIONS });
    this.peer = peer;

    on(peer, 'open', () => {
      if (host) {
        this.fails = 0;
        if (!this.live) this._status(this.wasLive ? 'lost' : 'waiting');
      } else if (!this.conn) {
        const c = peer.connect(PREFIX + this.o.code, { reliable: true, serialization: 'json' });
        this.conn = c;
        on(c, 'open', () => c.send({ t: 'hello', token: this.o.token }));
        this._listen(on, c);
      }
    });
    on(peer, 'connection', (c) => {
      if (!host) return c.close();
      this.incomingAt = Date.now();
      this._listen(on, c);
    });
    on(peer, 'disconnected', () => {
      // Пропал только сервер знакомств; живое соединение продолжает работать.
      setTimeout(() => {
        if (gen !== this.gen || this.stopped || peer.destroyed || !peer.disconnected) return;
        try { peer.reconnect(); } catch { this._retry(); }
      }, 3000);
    });
    on(peer, 'error', (err) => {
      if (this.live) return;
      if (err.type === 'peer-unavailable') {
        this._status('nohost');
        this._retry(3000, false);
      } else {
        this._retry();
      }
    });
  }

  _listen(on, c) {
    on(c, 'data', (m) => {
      if (!m || typeof m !== 'object') return;
      if (this.o.role === 'host' && c !== this.conn) return this._greet(c, m);
      if (c !== this.conn) return;
      this.lastSeen = Date.now();
      if (m.t === 'busy') { this._status('busy'); this.stop(); return; }
      if (m.t === 'welcome') return this._online();
      if (m.t === 'ping') return;
      if (this.live) this.o.onData(m);
    });
    on(c, 'close', () => { if (c === this.conn) this._drop(); });
    on(c, 'error', () => { if (c === this.conn) this._drop(); });
  }

  _greet(c, m) {
    if (m.t !== 'hello' || typeof m.token !== 'string' || m.token.length > 64) return;
    if (!this.o.admit(m.token, this.live)) {
      c.send({ t: 'busy' });
      setTimeout(() => c.close(), 1500);
      return;
    }
    const old = this.conn;
    this.conn = c;
    try { old?.close(); } catch { /* уже закрыт */ }
    c.send({ t: 'welcome' });
    this._online();
  }

  _online() {
    this.live = true;
    this.wasLive = true;
    this.fails = 0;
    this.lastSeen = Date.now();
    this._status('online');
    this.o.onOpen();
  }

  _drop() {
    if (this.stopped) return;
    const c = this.conn;
    this.live = false;
    this.conn = null;
    try { c?.close(); } catch { /* уже закрыт */ }
    this._status('lost');
    if (this.o.role === 'guest') this._retry(500);
    else if (!this.peer || this.peer.disconnected) this._boot();
  }

  _retry(delay = 3000, countFail = true) {
    if (this.stopped || this.retryT) return;
    if (countFail && ++this.fails >= (this.o.role === 'host' ? 2 : 4)) this._status('failed');
    this.retryT = setTimeout(() => { this.retryT = null; this._boot(); }, delay);
  }

  _tick() {
    const now = Date.now();
    // Если вкладка спала, сначала дадим сопернику шанс ответить.
    if (now - this.lastTick > PING * 2) this.lastSeen = Math.max(this.lastSeen || 0, now - DEAD + PING * 1.5);
    this.lastTick = now;
    if (this.live) {
      this.send({ t: 'ping' });
      if (now - this.lastSeen > DEAD) this._drop();
    } else if (this.o.role === 'guest') {
      if (now - this.bootAt > CONNECT_TIMEOUT) this._retry(0);
    } else if (!this.peer?.open && now - this.bootAt > CONNECT_TIMEOUT) {
      this._retry(0); // сервер знакомств не отвечает
    } else if (now - this.bootAt > HOST_REFRESH && now - (this.incomingAt || 0) > CONNECT_TIMEOUT) {
      this._boot(); // сокет мог незаметно умереть
    }
  }

  _wake() {
    if (this.stopped) return;
    if (this.live) return this._tick();
    if (Date.now() - this.bootAt > 2000) this._boot();
  }
}
