import { FLEET, gridOf, remaining, sunkBy, randomFleet } from './game.js';
import { Match } from './match.js';
import { pickShot } from './ai.js';
import { Link, newCode, newToken, cleanCode, isCode } from './net.js';
import { Board, Setup, shipSvg, fleetSvg } from './ui.js';
import { play, isMuted, toggleMuted } from './sound.js';

const $ = (s) => document.querySelector(s);
const EMOJI = ['😀', '😂', '😮', '😭', '👍', '🔥'];
const KEY = 'seafight:session';
const TOKEN = 'seafight:token';

// --- Хранилище -------------------------------------------------------------

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* игра идёт и без сохранения */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* не страшно */ } },
};
const token = store.get(TOKEN) || newToken();
store.set(TOKEN, token);

/** Текущая игра: {mode: 'host'|'guest'|'bot', code, guest, joined, match, bot} */
let ses = null;
let link = null;
let net = '';
let seen = { g: 0, log: 0, turn: null };
let botTimer = null;
let screen = 'home';

function save() {
  if (!ses) return;
  store.set(KEY, {
    mode: ses.mode, code: ses.code, guest: ses.guest, joined: ses.joined,
    draft: ses.draft, match: ses.match.s, bot: ses.bot?.s,
  });
}

function load() {
  const d = store.get(KEY);
  if (!d?.match?.log || !['host', 'guest', 'bot'].includes(d.mode)) return null;
  const s = { ...d, match: new Match(d.mode === 'guest' ? 1 : 0, d.match) };
  s.bot = d.mode === 'bot' ? new Match(1, d.bot) : null;
  return s;
}

// --- Начало и конец игры ---------------------------------------------------

function open(s) {
  close();
  ses = s;
  net = '';
  seen = { g: ses.match.s.g, log: ses.match.s.log.length, turn: ses.match.turn };
  save();
  setup.set(ses.draft?.length === FLEET.length ? ses.draft : FLEET.map(() => null));
  if (ses.mode === 'bot') {
    botSync();
  } else {
    link = new Link({
      role: ses.mode, code: ses.code, token,
      admit, onOpen: () => { ses.joined = true; save(); sendState(); render(); },
      onData, onStatus: (st) => { net = st; render(); },
    });
  }
  keepAwake();
  render();
}

function close() {
  link?.stop();
  link = null;
  clearTimeout(botTimer);
  botTimer = null;
  ses = null;
  lock?.release().catch(() => {});
  lock = null;
}

function goHome() {
  save();
  close();
  show('home');
}

function join(code) {
  const old = load();
  // Своя же ссылка или повторный вход: продолжаем с того же места.
  if (old && old.code === code) return open(old);
  open({ mode: 'guest', code, joined: false, match: new Match(1) });
}

/** Пускаем первого гостя; до начала боя место может занять другое устройство. */
function admit(guest, live) {
  if (ses.guest === guest) return true;
  if (ses.guest && (live || ses.match.s.log.length)) return false;
  if (ses.guest) ses.match.forgetOpponent();
  ses.guest = guest;
  save();
  return true;
}

// Не даём экрану погаснуть, пока соперник думает.
let lock = null;
async function keepAwake() {
  if (!ses || lock || document.visibilityState !== 'visible') return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!ses || lock) { l.release(); return; }
    lock = l;
    l.addEventListener('release', () => { if (lock === l) lock = null; });
  } catch { /* не поддерживается */ }
}
document.addEventListener('visibilitychange', keepAwake);

// --- Обмен -----------------------------------------------------------------

function sendState() { link?.send({ t: 'state', s: ses.match.snapshot() }); }

function onData(m) {
  if (m.t === 'state') {
    let reply = false;
    try { reply = ses.match.receive(m.s); } catch { /* испорченное сообщение */ }
    save();
    if (reply) sendState();
    render();
  } else if (m.t === 'emoji' && EMOJI[m.i]) {
    fly(EMOJI[m.i]);
  }
}

/** Моё состояние изменилось: сохранить, отправить, перерисовать. */
function changed() {
  save();
  if (ses.bot) botSync(); else sendState();
  render();
}

function botSync() {
  const { match, bot } = ses;
  if (!bot.s.ready) bot.setReady(randomFleet());
  if (bot.phase === 'over' && !bot.s.rematch) bot.wantRematch();
  let toBot = true, toMe = true;
  while (toBot || toMe) {
    const a = toBot && match.snapshot(), b = toMe && bot.snapshot();
    toBot = toMe = false;
    if (a) toMe = bot.receive(a);
    if (b) toBot = match.receive(b);
    if (!bot.s.ready) { bot.setReady(randomFleet()); toMe = true; }
  }
  save();
  if (bot.myTurn && !botTimer) {
    botTimer = setTimeout(() => {
      botTimer = null;
      bot.fire(...pickShot(gridOf(bot.s.log, 1), remaining(bot.s.log, 1)));
      botSync();
      render();
    }, 900 + Math.random() * 700);
  }
}

// --- Экраны ----------------------------------------------------------------

const enemy = new Board($('#enemy .board'), 'Поле соперника', (x, y) => {
  if (!ses || (link && !link.live)) return toast('Нет связи с соперником');
  if (ses.match.fire(x, y)) changed();
});
const mine = new Board($('#mine .board'), 'Моё поле');
const setup = new Setup($('#setup-board'), (ships, moved) => {
  if (moved) play('place');
  ses.draft = ships;
  save();
  render();
});

function show(name) {
  screen = name;
  document.body.dataset.screen = name;
  if (name === 'home') {
    $('#b-resume').hidden = !load();
    $('#net').hidden = true;
  }
}

const NET_TEXT = {
  connecting: 'Подключаюсь…',
  waiting: 'Жду второго игрока…',
  nohost: 'Создатель игры сейчас не на связи. Пусть вернётся в игру и держит её на экране. Не закрывай страницу: войдёшь автоматически.',
  lost: 'Связь прервалась, восстанавливаю…',
  failed: 'Не получается соединиться. Попробуйте подключить оба устройства к Wi-Fi. Пробую ещё…',
  busy: 'В этой комнате уже играют двое. Создай новую игру.',
};

function render() {
  if (!ses) return;
  const { match } = ses;
  const { s, phase, role } = match;

  if (!ses.joined && ses.mode !== 'bot') {
    if (ses.mode === 'host') {
      // Код показываем, только когда по нему действительно можно войти.
      const opened = net === 'waiting';
      $('#code').textContent = opened ? ses.code : '•••••';
      $('#b-share').disabled = !opened;
      $('#lobby-status').textContent = {
        waiting: 'Комната открыта. Жду второго игрока… Отправив ссылку, вернись сюда и не гаси экран: иначе второй игрок не сможет войти.',
        failed: 'Комната не открывается: нет связи с сервером игры. Попробуй другую сеть, отключи VPN или блокировщик рекламы. Пробую ещё…',
      }[net] || 'Открываю комнату…';
      show('lobby');
    } else {
      $('#join-title').textContent = 'Вход в игру';
      $('#join-code').value = ses.code;
      $('#join-status').textContent = NET_TEXT[net] || '';
      show('join');
    }
    return;
  }

  const online = ses.mode === 'bot' || net === 'online';
  const bar = $('#net');
  bar.hidden = online;
  bar.textContent = { nohost: 'Соперник не в сети, жду…', waiting: 'Соперник не в сети, жду…' }[net] || NET_TEXT[net] || '';

  if (s.g !== seen.g) { // началась новая партия
    seen = { g: s.g, log: 0, turn: null };
    ses.draft = null;
    setup.set(FLEET.map(() => null));
    save();
  }

  const banner = $('#banner');
  let text, go = false;
  if (phase === 'setup' || phase === 'wait') {
    const ready = phase === 'wait';
    text = ready ? 'Соперник расставляет корабли' : s.oppReady && ses.mode !== 'bot' ? 'Соперник уже готов' : 'Расставь корабли';
    $('#game').classList.toggle('locked', ready);
    for (const id of ['#b-random', '#b-clear']) $(id).disabled = ready;
    $('#b-ready').disabled = ready || setup.ships.some((x) => !x);
    show('setup');
  } else {
    const over = phase === 'over';
    const won = match.winner === role;
    const mineTurn = match.turn === role;
    text = over ? (won ? 'Победа!' : 'Поражение') : mineTurn ? (s.pending ? 'Летит снаряд…' : 'Твой ход') : 'Ход соперника';
    go = over ? won : mineTurn;

    const news = s.log.slice(seen.log);
    const last = s.log[s.log.length - 1];
    const lastBy = (p) => (last && last.by === p ? last : null);
    enemy.update({
      ships: sunkBy(s.log, role),
      ghosts: over && s.oppShips ? s.oppShips.filter((a) => !sunkBy(s.log, role).some((b) => a.x === b.x && a.y === b.y)) : [],
      grid: gridOf(s.log, role), last: lastBy(role), fresh: news.length > 0, active: match.myTurn && online,
    });
    mine.update({ ships: s.ships, grid: gridOf(s.log, 1 - role), last: lastBy(1 - role), fresh: news.length > 0 });
    $('#enemy').className = over ? '' : mineTurn ? 'focus' : 'dim';
    $('#mine').className = over || mineTurn ? '' : 'focus';
    const left = remaining(s.log, role);
    if ($('#fleet').dataset.left !== left.join()) {
      $('#fleet').dataset.left = left.join();
      $('#fleet').innerHTML = fleetSvg(left);
    }
    $('#fleet').hidden = over;
    $('#emojis').hidden = ses.mode === 'bot' || over;
    $('#result').hidden = !over;
    if (over) {
      $('#score').hidden = ses.mode === 'bot';
      $('#score').textContent = `Я ${s.score[role]} : ${s.score[1 - role]} Соперник`;
      $('#b-rematch').disabled = s.rematch;
      $('#b-rematch').textContent = s.rematch ? 'Жду соперника…' : s.oppRematch && ses.mode !== 'bot' ? 'Соперник хочет реванш!' : 'Реванш';
    }
    show('battle');

    if (news.length) play(news[news.length - 1].r);
    if (news.length && over) setTimeout(() => play(won ? 'win' : 'lose'), 700);
    else if (match.turn === role && seen.turn !== role) setTimeout(() => play('turn'), news.length ? 500 : 0);
    seen.log = s.log.length;
    seen.turn = match.turn;
  }
  if (banner.textContent !== text) banner.textContent = text;
  banner.classList.toggle('go', go);
}

function fly(e) {
  const el = document.createElement('span');
  el.textContent = e;
  el.addEventListener('animationend', () => el.remove());
  $('#fly').replaceChildren(el);
  play('emoji');
}

let toastT;
function toast(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { $('#toast').hidden = true; }, 2200);
}

// --- Кнопки ----------------------------------------------------------------

/** Новая игра заменяет сохранённую: незаконченную партию спросим. */
function mayReplace() {
  const old = load();
  return !old || old.mode === 'bot' || !old.joined ||
    confirm('Начать новую игру? Прошлая игра и её счёт пропадут.');
}

$('#b-resume').onclick = () => { const s = load(); if (s) open(s); };
$('#b-create').onclick = () => {
  if (mayReplace()) open({ mode: 'host', code: newCode(), guest: null, joined: false, match: new Match(0) });
};
$('#b-bot').onclick = () => {
  if (mayReplace()) open({ mode: 'bot', joined: true, match: new Match(0), bot: new Match(1) });
};
$('#b-join').onclick = () => {
  $('#join-title').textContent = 'Введи код игры';
  $('#join-code').value = '';
  $('#join-status').textContent = '';
  show('join');
  $('#join-code').focus();
};
$('#join-code').oninput = (e) => { e.target.value = cleanCode(e.target.value); };
$('#join-form').onsubmit = (e) => {
  e.preventDefault();
  const code = cleanCode($('#join-code').value);
  if (!isCode(code)) { $('#join-status').textContent = 'В коде 5 букв и цифр.'; return; }
  $('#join-code').blur();
  if (load()?.code === code || mayReplace()) join(code);
};
document.querySelectorAll('.b-home').forEach((b) => {
  b.onclick = () => {
    const unused = ses && !ses.joined;
    close();
    if (unused) store.del(KEY); // комната, куда никто не пришёл
    show('home');
  };
});
$('.b-exit').onclick = goHome;

$('#b-share').onclick = async () => {
  const url = `${location.origin}${location.pathname}#r=${ses.code}`;
  try {
    if (navigator.share) return await navigator.share({ title: 'Морской бой', text: 'Сыграем в морской бой?', url });
    await navigator.clipboard.writeText(url);
    toast('Ссылка скопирована');
  } catch (e) {
    if (e.name !== 'AbortError') prompt('Скопируй ссылку:', url);
  }
};

$('#b-random').onclick = () => { setup.set(randomFleet()); setup.onChange(setup.ships, true); };
$('#b-clear').onclick = () => { setup.set(FLEET.map(() => null)); setup.onChange(setup.ships, false); };
$('#b-ready').onclick = () => { if (ses.match.setReady(setup.ships)) changed(); };
$('#b-rematch').onclick = () => { if (ses.match.wantRematch()) changed(); };

EMOJI.forEach((e, i) => {
  const b = document.createElement('button');
  b.textContent = e;
  b.onclick = () => {
    if (!link?.live) return toast('Нет связи с соперником');
    link.send({ t: 'emoji', i });
    fly(e);
  };
  $('#emojis').append(b);
});

const soundButton = $('#b-sound');
soundButton.classList.toggle('muted', isMuted());
soundButton.onclick = () => soundButton.classList.toggle('muted', toggleMuted());

// --- Запуск ----------------------------------------------------------------

$('.hero').innerHTML = `${shipSvg({ x: 1, y: -1, len: 4, dir: 'h' })}${shipSvg({ x: 6, y: 0.4, len: 3, dir: 'h' })}${shipSvg({ x: 0, y: 0.6, len: 1, dir: 'h' })}` +
  [0, 1, 2].map((i) => `<path class="wave" d="M${[40, 9, 18][i]} ${[-9, 18, 24][i]}q4 -3 8 0t8 0t8 0t8 0${i ? 't8 0t8 0' : ''}"/>`).join('');

function route() {
  const code = cleanCode(new URLSearchParams(location.hash.slice(1)).get('r') || '');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  if (isCode(code)) {
    if (load()?.code === code || mayReplace()) return join(code);
    return show('home');
  }
  // После обновления страницы сразу возвращаемся в игру.
  const s = ses ? null : load();
  if (s) open(s); else if (!ses) show('home');
}
addEventListener('hashchange', route);
route();
