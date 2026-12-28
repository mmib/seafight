// Общее для морского боя и шахмат: хранилище, сообщения, вход в комнату.

import { newToken, cleanCode, isCode } from './relay.js';
import { play, isMuted, toggleMuted } from './sound.js';

export const $ = (s) => document.querySelector(s);
export const EMOJI = ['😀', '😂', '😮', '😭', '👍', '🔥'];

export const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* игра идёт и без сохранения */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* не страшно */ } },
};
const TOKEN = 'seafight:token';
export const token = store.get(TOKEN) || newToken();
store.set(TOKEN, token);

// Не даём экрану погаснуть, пока соперник думает.
let lock = null;
let want = false;
async function keepAwake() {
  if (!want || lock || document.visibilityState !== 'visible') return;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!want || lock) { l.release(); return; }
    lock = l;
    l.addEventListener('release', () => { if (lock === l) lock = null; });
  } catch { /* не поддерживается */ }
}
document.addEventListener('visibilitychange', keepAwake);
export function awake(on) {
  want = on;
  if (on) { keepAwake(); return; }
  lock?.release().catch(() => {});
  lock = null;
}

export function fly(e) {
  const el = document.createElement('span');
  el.textContent = e;
  el.addEventListener('animationend', () => el.remove());
  $('#fly').replaceChildren(el);
  play('emoji');
}

let toastT;
export function toast(text) {
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { $('#toast').hidden = true; }, 2200);
}

// Пока второй игрок не вошёл
const LOBBY_TEXT = {
  waiting: 'Комната готова. Жду второго игрока…',
  offline: 'Нет связи с сервером игры. Проверь интернет или отключи VPN и блокировщик рекламы. Пробую ещё…',
};
const JOIN_TEXT = {
  connecting: 'Подключаюсь…',
  nohost: 'Игры с таким кодом нет. Проверь код или создай новую игру.',
  busy: 'В этой комнате уже играют двое. Создай новую игру.',
  offline: LOBBY_TEXT.offline,
};
// Во время игры
export const NET_TEXT = {
  connecting: 'Подключаюсь…',
  offline: 'Нет связи, восстанавливаю…',
  away: 'Соперник отошёл. Партия сохранена.',
  nohost: 'Комната закрыта. Создай новую игру.',
  busy: 'Место занято. Создай новую игру.',
};

/** Заполняет экран ожидания второго игрока и возвращает его имя. */
export function roomScreen(ses, net) {
  if (ses.mode === 'host') {
    // Код показываем, только когда по нему действительно можно войти.
    const opened = net === 'waiting';
    $('#code').textContent = opened ? ses.code : '•••••';
    $('#b-share').disabled = !opened;
    $('#lobby-status').textContent = LOBBY_TEXT[net] || 'Открываю комнату…';
    return 'lobby';
  }
  $('#join-title').textContent = 'Вход в игру';
  $('#join-code').value = ses.code;
  $('#join-status').textContent = JOIN_TEXT[net] || '';
  return 'join';
}

/** Кнопки входа по коду, возврата в меню и «Поделиться». */
export function wireRoom({ show, load, mayReplace, join, leave, code, title, invite }) {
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
    const c = cleanCode($('#join-code').value);
    if (!isCode(c)) { $('#join-status').textContent = 'В коде 5 букв и цифр.'; return; }
    $('#join-code').blur();
    if (load()?.code === c || mayReplace()) join(c);
  };
  document.querySelectorAll('.b-home').forEach((b) => { b.onclick = leave; });
  $('#b-share').onclick = async () => {
    const url = `${location.origin}${location.pathname}#r=${code()}`;
    try {
      if (navigator.share) return await navigator.share({ title, text: invite, url });
      await navigator.clipboard.writeText(url);
      toast('Ссылка скопирована');
    } catch (e) {
      if (e.name !== 'AbortError') prompt('Скопируй ссылку:', url);
    }
  };
}

/** Смайлики и кнопка звука. */
export function wireCommon(link) {
  EMOJI.forEach((e, i) => {
    const b = document.createElement('button');
    b.textContent = e;
    b.onclick = () => {
      if (!link()?.live) return toast('Соперник отошёл');
      link().emoji(i);
      fly(e);
    };
    $('#emojis').append(b);
  });
  const sound = $('#b-sound');
  sound.classList.toggle('muted', isMuted());
  sound.onclick = () => sound.classList.toggle('muted', toggleMuted());
}

/** Код комнаты из ссылки; убирает его из адресной строки. */
export function roomInHash() {
  const code = cleanCode(new URLSearchParams(location.hash.slice(1)).get('r') || '');
  if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  return isCode(code) ? code : null;
}
