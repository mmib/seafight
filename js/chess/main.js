import { K, legal, find, play as playMove, toUci, promo, from, type, color, inCheck } from './rules.js';
import { ChessMatch } from './match.js';
import { LEVELS, VALUE } from './engine.js';
import { comment, danger, hintText, warning } from './coach.js';
import { makeChoose } from './deck.js';
import { Board, pieceIcon, pieceSvg } from './ui.js';
import { speak, hush, hasVoice, isVoiceOn, toggleVoice, onVoices, isSpeaking } from './speech.js';
import { Link, newCode } from '../relay.js';
import { play } from '../sound.js';
import { $, EMOJI, store, token, toast, fly, awake, roomScreen, wireRoom, wireCommon, roomInHash, NET_TEXT } from '../common.js';
import { offline } from '../offline.js';

const KEY = 'chess:session';
const ASSIST = 'chess:assist';
const TURN = 'chess:turn';
const SIDE = ['Белые', 'Чёрные'];
const ROOT = 'mb-chess/1/';
const choose = makeChoose(store);

// Факты звучат редко: только после хода соперника (на общем экране — любого), не раньше 12-го полухода,
// не чаще раза в 24 полухода и не больше двух за партию.
const FACT_FROM = 12, FACT_GAP = 24, FACT_MAX = 2;

/**
 * Текущая игра: {mode: 'host'|'guest'|'bot'|'local', code, guest, joined, match, level, assist, facts}
 * local — вдвоём на одном экране.
 * facts — рассказанные в этой партии факты: {g, list: [{n, u, text}]}
 */
let ses = null;
let link = null;
let net = '';
let seen = null;       // {g, n}: какая часть партии уже показана
let notes = [];        // пояснения: [{who, text, squares}]
const said = new Map(); // готовые пояснения, чтобы текст не менялся после показа
let trying = null;     // мой ход, который проверяет помощник: {m, warn}
let choosing = null;   // варианты превращения
let tip = null;        // подсказка: {m, stage, text}
let tipBusy = false;
let botWait = null;    // пока соперник думает
let dragged = false;

// --- Движок ----------------------------------------------------------------

let worker = null;
let asked = 0;
const waiting = new Map();

function ask(msg) {
  return new Promise((resolve) => {
    const id = ++asked;
    waiting.set(id, { msg, resolve });
    if (worker === null) startWorker();
    if (worker) worker.postMessage({ ...msg, id }); else runHere(id);
  });
}
function startWorker() {
  const failed = () => { // старый браузер: считаем на месте
    worker = false;
    for (const id of [...waiting.keys()]) runHere(id);
  };
  try {
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { waiting.get(data.id)?.resolve(data.r); waiting.delete(data.id); };
    worker.onerror = failed;
  } catch { failed(); }
}
async function runHere(id) {
  const { run } = await import('./worker.js');
  const w = waiting.get(id);
  waiting.delete(id);
  w?.resolve(run(w.msg));
}

// --- Начало и конец игры ---------------------------------------------------

const linked = (s) => s.mode === 'host' || s.mode === 'guest';
/** Мой ли это ход. На общем экране все ходы свои. */
const own = (i) => ses.mode === 'local' || i % 2 === ses.match.mine;

function save() {
  if (!ses) return;
  const { mode, code, guest, joined, level, assist, facts } = ses;
  store.set(KEY, { mode, code, guest, joined, level, assist, facts, match: ses.match.s });
}

function load() {
  const d = store.get(KEY);
  if (!Array.isArray(d?.match?.moves) || !['host', 'guest', 'bot', 'local'].includes(d.mode)) return null;
  return { ...d, match: new ChessMatch(d.mode === 'guest' ? 1 : 0, d.match, 0, d.mode === 'local') };
}

function open(s) {
  close();
  ses = s;
  net = '';
  seen = null;
  said.clear();
  save();
  if (linked(ses)) {
    link = new Link({
      root: ROOT, role: ses.mode, code: ses.code, token,
      guest: () => ses.guest, admit,
      state: () => ses.match.snapshot(),
      onJoined: () => { if (!ses.joined) { ses.joined = true; save(); render(); } },
      onState, onEmoji: (i) => { if (EMOJI[i]) fly(EMOJI[i]); },
      onStatus: (st) => { net = st; render(); },
    });
  }
  awake(true);
  render();
  think();
}

function close() {
  link?.stop();
  link = null;
  botWait = null;
  ses = null;
  resetTurn();
  hush();
  awake(false);
}

function resetTurn() {
  trying = null;
  choosing = null;
  tip = null;
}

function join(code) {
  const old = load();
  if (old && old.code === code) return open(old);
  open({ mode: 'guest', code, joined: false, match: new ChessMatch(1) });
}

/** Гость занимает место; до первого хода его может сменить другое устройство. */
function admit(guest, replace) {
  if (replace) {
    if (ses.match.s.moves.length) return false;
    ses.match.forgetOpponent();
  }
  ses.guest = guest;
  save();
  return true;
}

function onState(s) {
  let reply = false;
  try { reply = ses.match.receive(s); } catch { /* испорченное сообщение */ }
  save();
  if (reply) link.publish();
  render();
}

/** Моё состояние изменилось: сохранить, отправить, перерисовать. */
function changed() {
  resetTurn();
  save();
  link?.publish();
  render();
  think();
}

// --- Ходы ------------------------------------------------------------------

const same = (s, n, g) => ses === s && s.match.s.moves.length === n && s.match.s.g === g;
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** Ход компьютера. Если за время раздумья ход вернули, ответ отбрасывается. */
async function think() {
  const s = ses;
  if (s?.mode !== 'bot' || s.match.over || s.match.myTurn) return;
  const { g, moves } = s.match.s;
  const n = moves.length;
  const me = botWait = {};
  const alive = () => botWait === me && same(s, n, g);
  const important = notes.at(-1)?.big;
  const [m] = await Promise.all([
    ask({ kind: 'move', moves: [...moves], level: s.level }),
    pause(important ? 2300 : 800 + Math.random() * 500),
  ]);
  // Даём тренеру договорить, но не дольше пяти секунд.
  for (let i = 0; i < 25 && alive() && isSpeaking(); i++) await pause(200);
  if (!alive()) return;
  botWait = null;
  s.match.reply(m);
  resetTurn();
  save();
  render();
}

/** Игрок выбрал ход на доске. */
function chosen(list, byDrag) {
  if (!ses.match.myTurn || trying) return;
  if (link && !link.up) return toast('Нет связи');
  dragged = byDrag;
  if (list.length > 1) { choosing = list; tip = null; render(); return; }
  attempt(list[0]);
}

async function attempt(m) {
  const s = ses;
  choosing = null;
  tip = null;
  if (s.mode !== 'bot' || !s.assist) return commit(m);
  const { g, moves } = s.match.s;
  const { pos } = s.match;
  const t = trying = { m, warn: null };
  render();
  const bad = await ask({ kind: 'check', moves: [...moves], uci: toUci(m) });
  if (trying !== t || !same(s, moves.length, g)) return;
  t.warn = warning(pos, m, bad, choose);
  if (!t.warn) return commit(m);
  speak(`${t.warn.text} Точно так пойти?`, true);
  render();
}

function commit(m) {
  if (ses.match.move(toUci(m))) changed(); else { resetTurn(); render(); }
}

async function askHint() {
  const s = ses;
  if (!s.match.myTurn || trying || tipBusy) return;
  choosing = null;
  let m = tip?.m;
  const stage = tip ? 2 : 1;
  if (!tip) {
    const { g, moves } = s.match.s;
    const n = moves.length;
    tipBusy = true;
    render();
    m = await ask({ kind: 'hint', moves: [...moves] });
    tipBusy = false;
    if (!same(s, n, g) || trying || choosing || m === null) { render(); return; }
  }
  tip = { m, stage, text: hintText(s.match.pos, m, stage, choose) };
  speak(tip.text, true);
  render();
}

// --- Пояснения -------------------------------------------------------------

/** Пояснение к ходу i. Выбирается один раз: дальше на экране тот же текст, что прозвучал. */
function noteFor(i) {
  const { g, moves } = ses.match.s;
  const key = `${g}:${moves.slice(0, i + 1)}`;
  if (!said.has(key)) said.set(key, makeNote(i));
  return said.get(key);
}

function makeNote(i) {
  const { match } = ses;
  const u = match.s.moves[i];
  const mine = own(i);
  const local = ses.mode === 'local';
  const who = local ? SIDE[i % 2] : mine ? 'Твой ход' : 'Соперник';
  if (u === 'resign' && local) return { who, mine, text: i % 2 ? 'Чёрные сдались. Победили белые!' : 'Белые сдались. Победили чёрные!', squares: [], big: true };
  if (u === 'resign') return { who, mine, text: mine ? 'Партия окончена. В следующий раз получится!' : 'Соперник сдался. Победа!', squares: [], big: true };
  if (ses.facts?.g !== match.s.g) ses.facts = { g: match.s.g, list: [] };
  const { list } = ses.facts;
  const n = i + 1;
  const told = list.find((x) => x.n === n && x.u === u); // страницу перезагрузили
  if (told) return { who: 'Интересно', mine, text: told.text, squares: [], big: true };
  const before = match.hist[i];
  const c = comment({
    before, m: find(before, u), after: match.hist[i + 1],
    moves: match.s.moves.slice(0, i + 1),
    result: i === match.s.moves.length - 1 ? match.result : null,
    mine, hints: ses.mode === 'bot', choose,
    fact: (!mine || local) && n >= FACT_FROM && list.length < FACT_MAX && list.every((x) => n - x.n >= FACT_GAP),
  });
  if (c?.fact) { list.push({ n, u, text: c.text }); save(); }
  return c && { who: c.fact ? 'Интересно' : who, mine, ...c };
}

function updateNotes() {
  const n = ses.match.s.moves.length;
  // Мой последний ход и ответ на него
  const start = n && !own(n - 1) ? n - 2 : n - 1;
  notes = [];
  for (let i = Math.max(0, start); i < n; i++) { const x = noteFor(i); if (x) notes.push({ ...x, i }); }
}

// --- Экраны ----------------------------------------------------------------

const board = new Board($('#board'), chosen);

const updateSite = offline({
  ready: () => { $('#offline').hidden = false; },
  idle: () => !ses && document.body.dataset.screen === 'home',
});

function show(name) {
  document.body.dataset.screen = name;
  if (name === 'home') { $('#b-resume').hidden = !load(); updateSite(); }
}

function lost(pos, c) {
  // Съеденные фигуры цвета c. Превращённая пешка считается съеденной: на доске её нет.
  const left = [0, 8, 2, 2, 2, 1];
  pos.b.forEach((p) => { if (p && color(p) === c && type(p) !== K) left[type(p)]--; });
  const out = [];
  for (let t = 5; t > 0; t--) for (let i = 0; i < left[t]; i++) out.push(t | (c << 3));
  return out;
}

const worth = (pos, c) => pos.b.reduce((a, p) => a + (p && color(p) === c ? Math.round(VALUE[type(p)] / 100) : 0), 0);

function setHtml(el, h) { if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } }

function render() {
  if (!ses) return;
  if (!ses.joined && linked(ses)) return show(roomScreen(ses, net));

  const { match } = ses;
  const { s, result, mine } = match;
  const bot = ses.mode === 'bot';
  const local = ses.mode === 'local';
  const over = match.over;
  const online = !link || link.up;
  $('#net').textContent = NET_TEXT[net] || '';

  // Что нового с прошлого раза
  const n = s.moves.length;
  const newGame = !seen || seen.g !== s.g;
  const added = newGame ? 0 : n - seen.n;
  if (newGame || added) {
    if (added) resetTurn();
    updateNotes();
  }
  seen = { g: s.g, n };

  // Доска
  const pos = trying ? playMove(match.pos, trying.m) : match.pos;
  const lastUci = s.moves[n - 1] === 'resign' ? s.moves[n - 2] : s.moves[n - 1];
  const hist = match.hist;
  const last = trying ? trying.m : lastUci ? find(hist[hist.length - 2], lastUci) : null;
  const note = notes.at(-1);
  // Движение показываем один раз: проверяемый ход уже стоит на доске, перетащенный тоже.
  let slide = added === 1 && s.moves[n - 1] !== 'resign' && (!own(n - 1) || !(dragged || (bot && ses.assist)));
  if (trying && !trying.shown) { slide = !dragged; trying.shown = true; }
  const turning = store.get(TURN) === true;
  const low = local ? (turning ? pos.turn : 0) : mine; // чей цвет внизу
  board.update({
    pos, last,
    flip: low === 1,
    moves: match.myTurn && online && !trying && !choosing ? legal(match.pos) : [],
    check: inCheck(pos) ? pos.k[pos.turn] : -1,
    danger: bot && ses.assist && match.myTurn && !trying ? danger(match.pos, mine).map((x) => x.s) : [],
    focus: trying?.warn ? trying.warn.squares : trying ? [] : tip ? (tip.stage === 1 ? [from(tip.m)] : []) : note && note.i === n - 1 ? note.squares : [],
    arrow: tip?.stage === 2 ? tip.m : null,
    slide,
  });

  const rows = [lost(pos, low), lost(pos, 1 - low)];
  const diff = worth(pos, low) - worth(pos, 1 - low);
  const plus = (d) => (d > 0 ? `<b>+${d}</b>` : '');
  setHtml($('#lost-top'), rows[0].map(pieceIcon).join('') + plus(-diff));
  setHtml($('#lost-bottom'), rows[1].map(pieceIcon).join('') + plus(diff));

  // Заголовок
  const won = over && (local ? result.winner !== null : result.winner === match.role);
  const foe = bot ? LEVELS[ses.level] : null;
  const text = over ? (result.winner === null ? 'Ничья' : local ? `Победили ${SIDE[result.winner].toLowerCase()}!` : won ? 'Победа!' : 'Поражение')
    : local ? `Ход ${mine ? 'чёрных' : 'белых'}` : match.myTurn ? 'Твой ход' : foe ? `${foe.icon} ${foe.name} думает…` : 'Ход соперника';
  if ($('#banner').textContent !== text) $('#banner').textContent = text;
  $('#banner').classList.toggle('go', over ? won : match.myTurn);

  // Тренер
  let lines;
  if (trying?.warn) lines = [{ who: 'Подумай', text: `${trying.warn.text} Точно так пойти?` }];
  else if (choosing) lines = [{ who: 'Пешка дошла до края!', text: 'В кого она превратится?' }];
  else if (tip) lines = [{ who: 'Подсказка', text: tip.text }];
  else if (tipBusy) lines = [{ who: 'Подсказка', text: 'Сейчас подумаю…' }];
  else if (notes.length) lines = notes;
  else if (!n) lines = [{ who: 'Начинаем!', text: local ? 'Белые ходят первыми. Нажми на фигуру, и увидишь её ходы.' : mine ? 'У тебя чёрные фигуры. Белые ходят первыми.' : 'У тебя белые фигуры, они ходят первыми. Нажми на фигуру, и увидишь её ходы.' }];
  else lines = [];
  setHtml($('#notes'), lines.map((x) => `<p><b>${x.who}${x.who.endsWith('!') ? '' : ':'}</b> ${x.text}</p>`).join(''));
  $('#coach').classList.toggle('alert', !!trying?.warn);

  // Кнопки
  const asking = trying?.warn ? 'warn' : choosing ? `promo${mine}` : '';
  if ($('#ask').dataset.kind !== asking) {
    $('#ask').dataset.kind = asking;
    $('#ask').replaceChildren(...askButtons(asking));
  }
  $('#ask').hidden = !asking;
  $('#tools').hidden = !!asking || (over && !!link);
  $('#b-hint').hidden = !bot || over;
  $('#b-hint').disabled = !match.myTurn || !!trying || tipBusy || tip?.stage === 2;
  $('#b-hint').textContent = tip?.stage === 1 ? '💡 Покажи ход' : '💡 Подскажи';
  $('#b-undo').hidden = !!link;
  $('#b-turn').hidden = !local;
  $('#b-turn').setAttribute('aria-pressed', turning);
  $('#b-undo').disabled = !match.canUndo || !!trying;
  $('#b-resign').hidden = bot || over;
  $('#b-resign').disabled = !match.myTurn || !online || n < 2;
  $('#emojis').hidden = !link || over;
  $('#result').hidden = !over;
  if (over) {
    const draw = s.score[2] ? `, ничьих: ${s.score[2]}` : '';
    const [me, foeScore] = [s.score[match.role], s.score[1 - match.role]];
    $('#score').textContent = (local ? `Белые ${me} : ${foeScore} Чёрные` : `Я ${me} : ${foeScore} ${foe ? foe.name : 'Соперник'}`) + draw;
    $('#b-rematch').disabled = s.rematch;
    $('#b-rematch').textContent = s.rematch ? 'Жду соперника…' : s.oppRematch ? 'Соперник хочет реванш!' : 'Ещё раз';
  }
  show('play');

  if (added > 0) announce(added, won);
}

/** Звук и голос для новых ходов. */
function announce(added, won) {
  const { match } = ses;
  const { hist, result, over } = match;
  const n = match.s.moves.length;
  if (match.s.moves[n - 1] !== 'resign') {
    const count = (p) => p.b.reduce((a, x) => a + (x ? 1 : 0), 0);
    const ate = count(hist[hist.length - 2]) !== count(match.pos);
    play(inCheck(match.pos) && !over ? 'check' : ate ? 'capture' : 'move');
  }
  if (over) setTimeout(() => play(result.winner === null ? 'turn' : won ? 'win' : 'lose'), 500);
  for (const x of notes) if (x.i >= n - added) speak(x.text, own(x.i));
}

function askButtons(kind) {
  const make = (html, fn, cls = '', label) => {
    const b = document.createElement('button');
    b.innerHTML = html;
    b.className = cls;
    if (label) b.setAttribute('aria-label', label);
    b.onclick = fn;
    return b;
  };
  if (kind === 'warn') {
    return [
      make('Подумаю ещё', () => { resetTurn(); hush(); render(); }, 'primary'),
      make('Всё равно пойти', () => { hush(); commit(trying.m); }),
    ];
  }
  if (!kind) return [];
  const names = ['', '', 'Конь', 'Слон', 'Ладья', 'Ферзь'];
  return [
    ...choosing.map((m) => make(pieceIcon(promo(m) | (ses.match.mine << 3)), () => {
      const pick = choosing?.find((x) => promo(x) === promo(m));
      if (pick) attempt(pick);
    }, 'pick', names[promo(m)])),
    make('✕', () => { choosing = null; render(); }, 'pick', 'Отмена'),
  ];
}

// --- Кнопки ----------------------------------------------------------------

function mayReplace() {
  const old = load();
  return !old || old.mode === 'bot' || !old.joined || (old.mode === 'local' && !old.match.s.moves.length) ||
    confirm('Начать новую игру? Прошлая игра и её счёт пропадут.');
}

$('#b-resume').onclick = () => { const s = load(); if (s) open(s); };
$('#b-create').onclick = () => {
  if (mayReplace()) open({ mode: 'host', code: newCode(), guest: null, joined: false, match: new ChessMatch(0) });
};
$('#b-bot').onclick = () => show('levels');
$('#b-local').onclick = () => {
  if (mayReplace()) open({ mode: 'local', joined: true, match: new ChessMatch(0, null, 0, true) });
};
$('#assist').checked = store.get(ASSIST) !== false;
$('#assist').onchange = (e) => store.set(ASSIST, e.target.checked);
LEVELS.forEach((l, level) => {
  const b = document.createElement('button');
  b.className = 'level';
  b.innerHTML = `<i>${l.icon}</i><span>${l.name}<small>${l.about}</small></span>`;
  b.onclick = () => {
    if (mayReplace()) open({ mode: 'bot', joined: true, level, assist: $('#assist').checked, match: new ChessMatch(0, null, 0) });
  };
  $('#level-list').append(b);
});
wireRoom({
  show, load, mayReplace, join,
  leave() {
    const unused = ses && !ses.joined;
    if (unused) link?.forget();
    close();
    if (unused) store.del(KEY); // комната, куда никто не пришёл
    show('home');
  },
  code: () => ses.code, title: 'Шахматы', invite: 'Сыграем в шахматы?',
});
$('.b-exit').onclick = () => { save(); close(); show('home'); };

$('#b-hint').onclick = askHint;
$('#b-undo').onclick = () => {
  if (!ses.match.undo()) return;
  botWait = null;
  hush();
  play('place');
  changed();
};
$('#b-turn').onclick = () => { store.set(TURN, store.get(TURN) !== true); render(); };
$('#b-resign').onclick = () => {
  const text = ses.mode === 'local' ? `${SIDE[ses.match.mine]} сдаются?` : 'Сдаться и закончить партию?';
  if (ses.match.myTurn && confirm(text) && ses?.match.move('resign')) changed();
};
$('#b-rematch').onclick = () => {
  if (!link) ses.match.next(); else if (!ses.match.wantRematch()) return;
  changed();
};

wireCommon(() => link);
$('#b-sound').addEventListener('click', hush);
const voiceButton = $('#b-voice');
voiceButton.classList.toggle('muted', !isVoiceOn());
voiceButton.onclick = () => {
  voiceButton.classList.toggle('muted', !toggleVoice());
  if (isVoiceOn()) speak(notes.at(-1)?.text || 'Привет! Я буду рассказывать про ходы.', true);
};
onVoices(() => { voiceButton.hidden = !hasVoice(); });

// --- Запуск ----------------------------------------------------------------

$('.hero').innerHTML = [4, 2, 3, 5, 6, 1].map((t, i) =>
  `<g transform="translate(${i * 10} 1)">${pieceSvg(t | (i % 2 << 3))}</g>`).join('');

function route() {
  const code = roomInHash();
  if (code) {
    if (load()?.code === code || mayReplace()) return join(code);
    return show('home');
  }
  const s = ses ? null : load();
  if (s) open(s); else if (!ses) show('home');
}
addEventListener('hashchange', route);
route();
