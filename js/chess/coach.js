// Тренер: короткие пояснения к ходам для ребёнка.
//
// Фразы без «ты нашёл / ты нашла». Поле hint у фразы значит, что она подсказывает,
// что делать дальше: в игре с живым соперником такие фразы не показываем.

import {
  P, N, B, R, Q, K, RAYS, type, color, file, row, from, to, promo, legal, make, undo, play, captured,
  attacksFrom, attackers, inCheck, clone, toUci, square,
} from './rules.js';
import { VALUE } from './engine.js';

const NOM = ['', 'пешка', 'конь', 'слон', 'ладья', 'ферзь', 'король'];
const ACC = ['', 'пешку', 'коня', 'слона', 'ладью', 'ферзя', 'короля'];
const INS = ['', 'пешкой', 'конём', 'слоном', 'ладьёй', 'ферзём', 'королём'];
const TWO = ['', 'двух пешек', 'двух коней', 'двух слонов', 'две ладьи', 'двух ферзей'];
const fem = (t) => t === P || t === R;
const past = (t, verb) => verb + (fem(t) ? 'а' : ''); // напал / напала
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const pieceAcc = (t) => ACC[t];

// --- Кто что может съесть --------------------------------------------------

/** Сколько выиграет сторона, чей ход, начав брать на клетке s (с учётом ответных взятий). */
export function gain(pos, s) {
  let best = null;
  for (const m of legal(pos)) {
    if (to(m) !== s || !pos.b[s]) continue;
    if (best === null || VALUE[type(pos.b[from(m)])] < VALUE[type(pos.b[from(best)])]) best = m;
  }
  if (best === null) return 0;
  const v = VALUE[type(pos.b[s])];
  const u = make(pos, best);
  const back = gain(pos, s);
  undo(pos, u);
  return Math.max(0, v - back);
}

const asTurn = (pos, turn) => {
  const p = clone(pos);
  if (p.turn !== turn) { p.turn = turn; p.ep = -1; }
  return p;
};

/** Фигуры цвета c, которые соперник может выгодно съесть: [{s, t, v}], дорогие первыми. */
export function danger(pos, c) {
  const p = asTurn(pos, 1 - c);
  const out = [];
  p.b.forEach((x, s) => {
    if (!x || color(x) !== c || type(x) === K) return;
    if (!attackers(p, s, 1 - c).length) return;
    const v = gain(p, s);
    if (v >= 100) out.push({ s, t: type(x), v });
  });
  return out.sort((a, b) => b.v - a.v);
}

/** Мат в один ход для стороны c, если бы ход был её. */
export function mateIn1(pos, c) {
  const p = asTurn(pos, c);
  if (inCheck(p, 1 - c)) return null;
  return legal(p).find((m) => {
    const q = play(p, m);
    return inCheck(q) && !legal(q).length;
  }) ?? null;
}

// --- Приёмы ----------------------------------------------------------------

/** Вилка: сходившая фигура напала на две цели и сама не под боем. */
function fork(after, s) {
  const me = color(after.b[s]), t = type(after.b[s]);
  if (gain(asTurn(after, 1 - me), s) >= 100) return null;
  const mine = asTurn(after, me);
  const list = attacksFrom(after, s).filter((d) => {
    const x = after.b[d];
    if (!x || color(x) === me || type(x) === P) return false;
    if (type(x) === K) return true;
    if (t !== K && VALUE[type(x)] > VALUE[t] + 50) return true;
    return !attackers(after, d, 1 - me).length && gain(mine, d) >= 100;
  });
  if (list.length < 2) return null;
  return list.sort((a, b) => (type(after.b[b]) === K) - (type(after.b[a]) === K) || type(after.b[b]) - type(after.b[a]));
}

/** Связка: за фигурой соперника на той же линии стоит его король. */
function pin(after, s) {
  const p = after.b[s], t = type(p);
  if (t !== B && t !== R && t !== Q) return null;
  for (let d = t === B ? 4 : 0; d < (t === R ? 4 : 8); d++) {
    const on = RAYS[s][d].filter((x) => after.b[x]);
    if (on.length < 2 || color(after.b[on[0]]) === color(p) || type(after.b[on[0]]) === P) continue;
    if (after.b[on[1]] === (K | ((1 - color(p)) << 3))) return [on[0], on[1]];
  }
  return null;
}

// --- Начала партий ---------------------------------------------------------

const OPENINGS = {
  'e2e4': 'Пешка шагнула в центр. Так начинают чаще всего!',
  'd2d4': 'Ферзевая пешка вышла в центр. Крепкое начало!',
  'c2c4': 'Это английское начало.',
  'e2e4 c7c5': 'Это сицилианская защита, самая боевая из всех!',
  'e2e4 e7e6': 'Это французская защита: чёрные строят крепкую стену.',
  'e2e4 c7c6': 'Это защита Каро-Канн. Её назвали в честь двух шахматистов.',
  'e2e4 d7d5': 'Это скандинавская защита: спор за центр с первого хода!',
  'e2e4 e7e5 f2f4': 'Королевский гамбит! Белые отдают пешку ради атаки.',
  'e2e4 e7e5 b1c3': 'Это венская партия.',
  'e2e4 e7e5 g1f3 g8f6': 'Это русская партия!',
  'e2e4 e7e5 g1f3 b8c6 f1c4': 'Это итальянская партия. Ей больше 400 лет!',
  'e2e4 e7e5 g1f3 b8c6 f1b5': 'Это испанская партия. Её изучал ещё священник Руй Лопес.',
  'e2e4 e7e5 g1f3 b8c6 d2d4': 'Это шотландская партия.',
  'e2e4 e7e5 g1f3 b8c6 b1c3 g8f6': 'Это дебют четырёх коней: все кони уже скачут!',
  'd2d4 d7d5 c2c4': 'Ферзевый гамбит! Белые предлагают пешку, чтобы занять центр.',
  'd2d4 d7d5 c1f4': 'Это лондонская система: слон вышел на простор.',
};

const FACTS = [
  'А знаешь? Конь — единственная фигура, которая умеет прыгать через другие.',
  'А знаешь? Слон всю партию ходит по клеткам одного цвета.',
  'А знаешь? Шахматы придумали в Индии больше тысячи лет назад.',
  'А знаешь? Ферзь стоит примерно как девять пешек.',
  'А знаешь? Раньше ферзь был слабой фигурой и ходил всего на одну клетку.',
  'А знаешь? Слово «шахматы» пришло из Персии: «шах» — это король.',
  'А знаешь? Ладья стоит примерно как пять пешек.',
  'А знаешь? Конь в центре доски бьёт восемь клеток, а в углу только две.',
];

const END = {
  mate: ['Шах и мат! Король под боем, и спастись ему нельзя.'],
  stalemate: ['Пат! Шаха нет, но ходить некуда. Это ничья.'],
  bare: ['Ничья: осталось слишком мало фигур, чтобы поставить мат.'],
  fifty: ['Ничья: 50 ходов подряд никто ничего не съел и не двигал пешки.'],
  repeat: ['Ничья: одна и та же позиция повторилась три раза.'],
};

/**
 * Пояснение к сделанному ходу.
 * moves — журнал вместе с этим ходом, result — итог партии, mine — ход мой,
 * hints — можно ли подсказывать. Возвращает {text, squares, big} или null;
 * big — важное: стоит дать время прочитать.
 */
export function comment({ before, m, after, moves, result, mine, hints = true }) {
  const main = describe({ before, m, after, moves, result, mine, hints });
  if (mine || !hints || result) return main;
  // После хода соперника важнее всего то, что он грозит сделать или прозевал.
  const w = warn(before, m, after);
  if (!w) return main;
  return main?.big ? { ...main, text: `${main.text} ${w.text}`, squares: [...main.squares, ...w.squares] } : w;
}

function warn(before, m, after) {
  const me = after.turn;
  if (inCheck(after)) return null; // сначала спасаем короля
  const mate = mateIn1(after, me);
  if (mate !== null) return { text: 'Смотри внимательно: можно поставить мат!', squares: [], big: true, hint: true };
  const threat = mateIn1(after, 1 - me);
  if (threat !== null) return { text: 'Осторожно: соперник грозит поставить мат!', squares: [to(threat)], big: true, hint: true };
  const free = danger(after, 1 - me)[0];
  if (free && free.v >= 200) {
    return { text: `Смотри: ${ACC[free.t]} соперника можно выгодно съесть!`, squares: [free.s], big: true, hint: true };
  }
  const old = new Set(danger(before, me).map((x) => x.s));
  const risk = danger(after, me).find((x) => x.v >= 200 && !old.has(x.s));
  if (risk) return { text: `Осторожно: соперник хочет съесть ${ACC[risk.t]}!`, squares: [risk.s], big: true, hint: true };
  return null;
}

function describe({ before, m, after, moves, result, mine, hints }) {
  const n = moves.length;
  const pick = (...a) => a[n % a.length];
  const say = (text, squares = [], big = true, hint = false) => ({ text, squares, big, hint });
  const f = from(m), d = to(m);
  const t = type(before.b[f]);
  const c = before.turn;
  const eaten = captured(before, m);
  const king = after.k[1 - c];

  if (result?.kind === 'mate') {
    if (n <= 9 && t === Q && (d === 13 || d === 53)) {
      return say('Детский мат! Ферзь и слон вместе ударили по слабой пешке рядом с королём.', [d, king]);
    }
    return say(END.mate[0], [d, king]);
  }
  if (END[result?.kind]) return say(END[result.kind][0], result.kind === 'stalemate' ? [king] : []);

  const check = inCheck(after);
  if (t === K && Math.abs(d - f) === 2) {
    return say(pick('Рокировка! Король спрятался в домик, а ладья вышла в бой.',
      'Рокировка: единственный ход, когда идут сразу две фигуры!') + (check ? ' И ещё шах!' : ''));
  }
  if (promo(m)) {
    return say(`Ура! Пешка дошла до края и превратилась в ${ACC[promo(m)]}!${check ? ' И сразу шах!' : ''}`, [d]);
  }
  if (eaten && d === before.ep && t === P) {
    return say('Взятие на проходе! Пешка съела ту, что пыталась проскочить мимо.', [d]);
  }

  const targets = fork(after, d);
  if (targets) {
    const [a, b] = targets.map((s) => type(after.b[s]));
    const whom = a === b ? TWO[a] : `${ACC[a]} и ${ACC[b]}`;
    return say(`Вилка! ${cap(NOM[t])} ${past(t, 'напал')} сразу на ${whom}.`, targets.slice(0, 2));
  }

  if (check) {
    const by = attackers(after, king, c);
    if (by.length > 1) return say('Двойной шах! Короля бьют сразу две фигуры.', by);
    if (by[0] !== d) {
      return say(`Открытый шах! ${cap(NOM[t])} ${fem(t) ? 'отошла' : 'отошёл'}, а шах дал${fem(type(after.b[by[0]])) ? 'а' : ''} ${NOM[type(after.b[by[0]])]}.`, by);
    }
    const eat = eaten ? `${cap(NOM[t])} ${past(t, 'съел')} ${ACC[type(eaten)]}, и это шах!` : null;
    if (eat) return say(eat, [king]);
    return say(mine
      ? pick(`Шах ${INS[t]}! Королю нужно спасаться.`, 'Шах! Король под боем.')
      : 'Шах! Спасай короля: уйди, закройся или съешь того, кто нападает.', [king]);
  }

  if (eaten) {
    const e = type(eaten);
    const back = gain(after, d); // что отдадим в ответ
    const last = moves[n - 2];
    const base = `${cap(NOM[t])} ${past(t, 'съел')} ${ACC[e]}`;
    // Предыдущим ходом соперник сам взял на этой клетке
    if (last && last.slice(2, 4) === toUci(m).slice(2, 4) && beforeWasCapture(before, moves)) {
      return say(pick(`${base} в ответ. Это размен.`, `Размен: ${base.toLowerCase()} в ответ.`), [d]);
    }
    if (hints && back >= 100) {
      return VALUE[e] - back <= -150
        ? say(`${base}, но ${ACC[t]} теперь могут съесть в ответ.`, [d], true, true)
        : say(`${base}. Похоже на размен: ${ACC[t]} могут съесть в ответ.`, [d], true, true);
    }
    if (hints && e !== P) return say(pick(`Отлично! ${base}.`, `${base}. Вкусно!`, `Ням! ${base}.`), [d]);
    return say(`${base}.`, [d], e !== P);
  }

  const pinned = pin(after, d);
  if (pinned) {
    const x = type(after.b[pinned[0]]);
    return say(`Связка! ${cap(NOM[x])} прикрывает короля и привязан${fem(x) ? 'а' : ''} к месту.`, pinned);
  }

  const opening = n <= 6 && OPENINGS[moves.join(' ')];
  if (opening) return say(opening, [], n > 2);

  if (hints && mine) {
    const mateNext = mateIn1(after, c);
    if (mateNext !== null) return say('Ого, теперь ты грозишь поставить мат!', [to(mateNext)], true, true);
    const old = new Set(danger(before, 1 - c).map((x) => x.s));
    const hit = attacksFrom(after, d);
    const goal = danger(after, 1 - c).find((x) => x.v >= 200 && !old.has(x.s) && hit.includes(x.s));
    if (goal) return say(`${cap(NOM[t])} ${past(t, 'напал')} на ${ACC[goal.t]}. Хороший ход!`, [goal.s], true, true);
    const saved = danger(before, c).find((x) => x.s === f && x.v >= 200);
    if (saved && !danger(after, c).some((x) => x.s === d)) {
      return say(`${cap(NOM[t])} ${fem(t) ? 'спаслась' : 'спасся'} от нападения. Правильно!`, [d]);
    }
  }

  const home = c ? 0 : 7;
  if (t === P) {
    const left = c ? 7 - row(d) : row(d);
    if (left === 1) return say('Ещё один шаг, и пешка станет ферзём!', [d]);
    if (left === 2) return say('Пешка уже близко к краю доски. Там её ждёт превращение!', [d], false);
    if (n <= 8 && [27, 28, 35, 36].includes(d)) return say(pick('Пешка заняла центр. Центр важно держать!', 'Пешка в центре открывает дорогу слонам и ферзю.'), [], false);
  }
  if (t === K && before.castle >> (c * 2) & 3) {
    return say('Король сходил, поэтому рокировка больше невозможна.', [], false);
  }
  if (n <= 20 && row(f) === home) {
    if (t === N) {
      return file(d) === 0 || file(d) === 7
        ? say('Конь на краю доски бьёт мало клеток. В центре он сильнее.', [d], false)
        : say(pick('Конь поскакал в бой!', 'Конь вышел ближе к центру: там он бьёт больше клеток.'), [], false);
    }
    if (t === B) return say(pick('Слон вышел на длинную дорогу.', 'Слон вышел в бой. Скоро можно делать рокировку!'), [], false);
    if (t === Q && n <= 8) return say(`Ферзь вышел рано. ${mine ? 'Береги его' : 'Это смело'}: за ним любят гоняться!`, [d], false);
  }
  if (t === R && ![0, 1, 2, 3, 4, 5, 6, 7].some((r) => type(after.b[r * 8 + file(d)]) === P)) {
    return say('Ладья встала на открытую дорогу: пешки ей не мешают.', [d], false);
  }
  if (n > 8 && n % 7 === 0) return say(FACTS[(n / 7) % FACTS.length], [], false);
  return null;
}

/** Был ли последний сделанный до позиции before ход взятием: после взятия счётчик ходов сброшен. */
function beforeWasCapture(before, moves) {
  const s = square(moves[moves.length - 2].slice(2, 4));
  return before.half === 0 && type(before.b[s]) !== P; // ход пешки тоже сбрасывает счётчик
}

// --- Подсказка и предупреждение --------------------------------------------

/** Две ступени подсказки: сначала какой фигурой, потом куда и зачем. */
export function hintText(pos, m, stage) {
  const t = type(pos.b[from(m)]);
  if (stage === 1) return `Посмотри на ${ACC[t]}. Куда лучше пойти?`;
  const after = play(pos, m);
  const d = to(m);
  const eaten = captured(pos, m);
  const c = pos.turn;
  if (inCheck(after) && !legal(after).length) return `Ходи ${INS[t]}: это мат!`;
  if (t === K && Math.abs(d - from(m)) === 2) return 'Сделай рокировку: король спрячется в домик.';
  if (promo(m)) return `Проведи пешку: она станет ${INS[promo(m)]}!`;
  const targets = fork(after, d);
  if (targets) return `Ходи ${INS[t]}: получится вилка, нападение сразу на две фигуры!`;
  if (inCheck(pos)) return `Король под боем! ${eaten ? `Съешь ${ACC[type(eaten)]}` : t === K ? 'Уведи его' : `Закрой его ${INS[t]}`}.`;
  if (eaten) return `${cap(INS[t])} можно съесть ${ACC[type(eaten)]}.`;
  if (danger(pos, c).some((x) => x.s === from(m) && x.v >= 200)) return `${cap(ACC[t])} хотят съесть. Уведи ${fem(t) ? 'её' : 'его'} сюда.`;
  if (inCheck(after)) return `Ходи ${INS[t]}: будет шах!`;
  if (t === P) return 'Шагни пешкой сюда.';
  if (row(from(m)) === (c ? 0 : 7) && (t === N || t === B)) return `Выведи ${ACC[t]} в бой: здесь ${NOM[t]} сильнее.`;
  return `Ходи ${INS[t]} сюда: здесь ${NOM[t]} сильнее.`;
}

/** Предупреждение по ответу движка или null, если объяснить нечего. */
export function warning(pos, m, bad) {
  if (!bad) return null;
  const after = play(pos, m);
  const squares = [from(bad.reply), to(bad.reply)];
  if (bad.mate) return { text: 'После этого хода соперник сможет поставить мат!', squares };
  const x = captured(after, bad.reply);
  if (!x || gain(after, to(bad.reply)) < 100) return null;
  return { text: `После этого хода ${ACC[type(x)]} могут съесть!`, squares };
}
