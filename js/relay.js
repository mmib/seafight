// Связь через серверы-посредники MQTT. Каждая сторона оставляет на сервере
// хранимый снимок своего состояния, поэтому игрокам не нужно быть в сети
// одновременно, а устройства не соединяются напрямую.
//
// Все серверы работают параллельно: снимки можно получать дважды и в любом
// порядке, так что достаточно, чтобы работал любой из них.

import { Mqtt } from './mqtt.js';

const RELAYS = globalThis.SEAFIGHT_RELAYS || [
  { url: 'wss://broker.hivemq.com:8884/mqtt', v: 5 },
  { url: 'wss://broker.emqx.io:8084/mqtt', v: 4 },
  // Не хранит комнаты, зато порт 443 открыт почти в любой сети (отели, школы).
  // Логин общедоступный, из документации shiftr.io.
  { url: 'wss://public.cloud.shiftr.io', v: 4, user: 'public', pass: 'public' },
];
const ROOT = 'mb-seafight/2/';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // без похожих 0/O, 1/I/L
const PING = 4000;
const AWAY = 13000;

const bytes = (n) => crypto.getRandomValues(new Uint8Array(n));
export const newCode = () => Array.from(bytes(5), (b) => ALPHABET[b % ALPHABET.length]).join('');
export const newToken = () => Array.from(bytes(12), (b) => b.toString(16).padStart(2, '0')).join('');
export const cleanCode = (s) => String(s).toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 5);
export const isCode = (s) => s.length === 5 && [...s].every((c) => ALPHABET.includes(c));

export class Link {
  /**
   * o.root — корень адресов, свой у каждой игры; o.role 'host'|'guest', o.code, o.token — id этого устройства;
   * o.guest() — id принятого гостя; o.admit(id, isNew) — занять место гостем;
   * o.state() — мой снимок; o.onState(s), o.onEmoji(i), o.onJoined(), o.onStatus(st):
   * connecting | offline | waiting | nohost | busy | away | online
   */
  constructor(o) {
    this.o = o;
    this.host = o.role === 'host';
    this.startAt = Date.now();
    this.seenAt = 0;
    this.emojis = new Set();
    this.confirmed = false; // сервер вернул мне мою комнату
    this.room = null;       // комната создателя глазами гостя
    const t = (o.root || ROOT) + o.code;
    this.t = { host: `${t}/h`, guest: `${t}/g/`, liveHost: `${t}/lh`, liveGuest: `${t}/lg/` };
    const topics = this.host
      ? [this.t.host, `${this.t.guest}+`, `${this.t.liveGuest}+`]
      : [this.t.host, this.t.liveHost];
    this.relays = RELAYS.map((server) => new Mqtt(server, topics, {
      onUp: () => { this.upAt ||= Date.now(); this.publish(); this._live({ t: 'ping', need: 1 }); this._update(); },
      onDown: () => this._update(),
      onMessage: (topic, m, stored) => { if (!this.stopped) this._message(topic, m, stored); },
    }));
    this.timer = setInterval(() => { this._live(this.host || this.room ? { t: 'ping' } : { t: 'ping', need: 1 }); this._update(); }, PING);
    this.vis = () => {
      if (document.visibilityState === 'hidden') {
        this._live({ t: 'bye' });
        this.hiddenAt = Date.now();
      } else if (Date.now() - (this.hiddenAt || Date.now()) > 2000) {
        this.relays.forEach((r) => r.connect()); // после сна сокет часто уже мёртв
      } else {
        this._live({ t: 'ping' });
      }
    };
    this.net = () => this.relays.forEach((r) => r.connect());
    this.bye = () => this._live({ t: 'bye' });
    document.addEventListener('visibilitychange', this.vis);
    addEventListener('online', this.net);
    addEventListener('pagehide', this.bye);
    this._update();
  }

  get up() { return !!this.relays?.some((r) => r.up); }
  get live() { return this.up && Date.now() - this.seenAt < AWAY; }
  get mine() { return !!this.room && (!this.room.guest || this.room.guest === this.o.token); }

  /** Отправить своё текущее состояние. */
  publish() {
    if (this.host) this._pub(this.t.host, { guest: this.o.guest(), s: this.o.state() }, true);
    else if (this.mine) this._pub(this.t.guest + this.o.token, { s: this.o.state() }, true);
  }

  emoji(i) { this._live({ t: 'emoji', i, id: newToken() }); }

  /** Убрать комнату с сервера. */
  forget() {
    this._pub(this.host ? this.t.host : this.t.guest + this.o.token, null, true);
  }

  stop() {
    this._live({ t: 'bye' });
    this.stopped = true;
    clearInterval(this.timer);
    document.removeEventListener('visibilitychange', this.vis);
    removeEventListener('online', this.net);
    removeEventListener('pagehide', this.bye);
    this.relays.forEach((r) => r.stop());
  }

  _pub(topic, m, retain) { this.relays?.forEach((r) => r.publish(topic, m, retain)); }
  _live(m) { this._pub(this.host ? this.t.liveHost : this.t.liveGuest + this.o.token, m, false); }

  _message(topic, m, stored) {
    if (this.host) this._toHost(topic, m, stored); else this._toGuest(topic, m, stored);
    this._update();
  }

  _toHost(topic, m, stored) {
    if (topic === this.t.host) { if (m) this.confirmed = true; return; }
    if (!m || typeof m !== 'object') return;
    const id = topic.slice(topic.lastIndexOf('/') + 1);
    if (!/^[0-9a-f]{24}$/.test(id)) return;
    if (this.o.guest() !== id) {
      if (m.t === 'bye') return;
      // Место свободно либо прежний гость пропал, а новый стучится прямо сейчас.
      const vacant = !this.o.guest();
      const gone = !stored && !this.live && Date.now() - (this.upAt || Date.now()) > AWAY;
      if (!(vacant || gone) || !this.o.admit(id, !vacant)) return;
      this.seenAt = 0;
      this.publish();
      this.o.onJoined();
    }
    if (topic.startsWith(this.t.guest)) {
      if (!stored) this._seen();
      this.o.onState(m.s);
    } else {
      this._signal(m);
    }
  }

  _toGuest(topic, m, stored) {
    if (topic === this.t.host) {
      const before = this.mine && this.room.guest;
      this.room = m && typeof m === 'object' ? m : null;
      if (!this.mine) return;
      if (!stored) this._seen();
      this.o.onJoined();
      this.o.onState(m.s);
      if (!before) this.publish(); // занимаю место
    } else if (m && this.mine) {
      this._signal(m);
    }
  }

  _signal(m) {
    if (m.t === 'bye') { this.seenAt = 0; return; }
    this._seen();
    if (m.need === 1) this.publish(); // только что подключился и мог пропустить моё состояние
    if (m.t === 'emoji' && typeof m.id === 'string' && !this.emojis.has(m.id)) {
      this.emojis.add(m.id);
      this.o.onEmoji(m.i);
    }
  }

  _seen() {
    const back = !this.live;
    this.seenAt = Date.now();
    if (back) { this.publish(); this._live({ t: 'ping' }); } // вернулся: пусть сразу получит моё состояние
  }

  _update() {
    if (this.stopped) return;
    const now = Date.now();
    let st;
    if (!this.up) st = !this.upAt && now - this.startAt < 8000 ? 'connecting' : 'offline';
    else if (this.host && !this.o.guest()) st = this.confirmed ? 'waiting' : 'connecting';
    else if (!this.host && !this.room) st = now - this.upAt > 3500 ? 'nohost' : 'connecting';
    else if (!this.host && !this.mine) st = 'busy';
    else st = this.live ? 'online' : 'away';
    if (st !== this.status) { this.status = st; this.o.onStatus(st); }
  }
}
