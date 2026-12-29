// Тренер: короткие пояснения к ходам для ребёнка.
//
// Фразы без «ты нашёл / ты нашла». Поле hint у фразы значит, что она подсказывает,
// что делать дальше: в игре с живым соперником такие фразы не показываем.
//
// Вариант фразы выбирает choose(ключ, список). В игре это колода без повторов (deck.js),
// без неё — случайный выбор. У одного ключа список всегда одной длины.

import {
  P, N, B, R, Q, K, RAYS, type, color, file, row, from, to, promo, legal, make, undo, play, captured,
  attacksFrom, attackers, inCheck, clone, toUci, square,
} from './rules.js';
import { VALUE } from './engine.js';
import { OPENINGS } from './openings.js';
import { FACTS } from './facts.js';

const NOM = ['', 'пешка', 'конь', 'слон', 'ладья', 'ферзь', 'король'];
const ACC = ['', 'пешку', 'коня', 'слона', 'ладью', 'ферзя', 'короля'];
const INS = ['', 'пешкой', 'конём', 'слоном', 'ладьёй', 'ферзём', 'королём'];
const TWO = ['', 'двух пешек', 'двух коней', 'двух слонов', 'две ладьи', 'двух ферзей'];
const fem = (t) => t === P || t === R;
const past = (t, verb) => verb + (fem(t) ? 'а' : ''); // напал / напала
const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const pieceAcc = (t) => ACC[t];
const any = (_, list) => list[Math.floor(Math.random() * list.length)];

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

/** Клетки вокруг s, занятые фигурами цвета c; null, если есть другие. */
const walled = (pos, s, c, dirs = RAYS[s]) => dirs.every(([d]) => d === undefined || (pos.b[d] && color(pos.b[d]) === c));

/** Мат с собственным именем: 'smothered' — спёртый, 'back' — по последней горизонтали. */
function namedMate(after, by) {
  const c = after.turn, s = after.k[c];
  if (by.length !== 1) return null;
  const t = type(after.b[by[0]]);
  if (t === N) return walled(after, s, c) ? 'smothered' : null;
  if ((t !== R && t !== Q) || row(s) !== (c ? 0 : 7) || row(by[0]) !== row(s)) return null;
  return walled(after, s, c, RAYS[s].filter(([d]) => d !== undefined && row(d) !== row(s))) ? 'back' : null;
}

const END = {
  mate: [
    'Шах и мат! Король под боем, и спастись ему нельзя.',
    'Мат! Королю некуда уйти, закрыться нечем, партия окончена.',
    'Шах и мат! Вот ради этого и играют в шахматы.',
    'Мат! Король попал в ловушку, и выхода из неё нет.',
    'Шах и мат! Фигуры дружно закрыли королю все дорожки.',
  ],
  stalemate: [
    'Пат! Шаха нет, но ходить некуда. Это ничья.',
    'Это пат: король не под боем, а ходов не осталось. Ничья!',
    'Пат! Ни одного хода, но и шаха нет. Никто не победил.',
  ],
  bare: [
    'Ничья: осталось слишком мало фигур, чтобы поставить мат.',
    'Фигур почти не осталось, мат уже не поставить. Ничья!',
  ],
  fifty: [
    'Ничья: 50 ходов подряд никто ничего не съел и не двигал пешки.',
    'Правило пятидесяти ходов: ни взятий, ни ходов пешками. Ничья!',
  ],
  repeat: [
    'Ничья: одна и та же позиция повторилась три раза.',
    'Фигуры в третий раз стоят точно так же. По правилам это ничья!',
  ],
};

/**
 * Пояснение к сделанному ходу.
 * moves — журнал вместе с этим ходом, result — итог партии, mine — ход мой,
 * hints — можно ли подсказывать. Возвращает {text, squares, big} или null;
 * big — важное: стоит дать время прочитать. fact — можно рассказать факт, если о ходе
 * сказать нечего; у такого ответа тоже стоит поле fact.
 */
export function comment({ before, m, after, moves, result, mine, hints = true, fact = false, choose = any }) {
  const main = describe({ before, m, after, moves, result, mine, hints, choose });
  // После хода соперника важнее всего то, что он грозит сделать или прозевал.
  const w = mine || !hints || result ? null : warn(before, m, after, choose);
  if (w) return main?.big ? { ...main, text: `${main.text} ${w.text}`, squares: [...main.squares, ...w.squares] } : w;
  if (main || !fact) return main;
  return { text: choose('fact', FACTS), squares: [], big: true, hint: false, fact: true };
}

function warn(before, m, after, choose) {
  const me = after.turn;
  const say = (key, list, squares) => ({ text: choose(key, list), squares, big: true, hint: true });
  if (inCheck(after)) return null; // сначала спасаем короля
  if (mateIn1(after, me) !== null) {
    return say('w-mate', [
      'Смотри внимательно: можно поставить мат!',
      'Стоп! Здесь есть мат в один ход. Поищи его!',
      'Король соперника в беде: есть ход, который ставит мат!',
      'Не спеши: прямо сейчас можно закончить партию матом!',
    ], []);
  }
  const threat = mateIn1(after, 1 - me);
  if (threat !== null) {
    return say('w-threat', [
      'Осторожно: соперник грозит поставить мат!',
      'Тревога! Соперник грозит матом следующим ходом. Защищай короля!',
      'Береги короля: соперник грозит поставить мат в один ход!',
    ], [to(threat)]);
  }
  const free = danger(after, 1 - me)[0];
  if (free && free.v >= 200) {
    const x = ACC[free.t];
    return say('w-free', [
      `Смотри: ${x} соперника можно выгодно съесть!`,
      `Соперник зевнул! Можно забрать ${x}.`,
      `Проверь взятия: ${x} соперника можно съесть с выгодой.`,
      `Есть добыча: можно съесть ${x}!`,
    ], [free.s]);
  }
  const old = new Set(danger(before, me).map((x) => x.s));
  const risk = danger(after, me).find((x) => x.v >= 200 && !old.has(x.s));
  if (risk) {
    const x = ACC[risk.t];
    return say('w-risk', [
      `Осторожно: соперник хочет съесть ${x}!`,
      `Береги ${x}: соперник уже нацелился!`,
      `Соперник напал на ${x}. Уведи или защити!`,
      `Внимание: ${x} могут съесть. Что будем делать?`,
    ], [risk.s]);
  }
  return null;
}

function describe({ before, m, after, moves, result, mine, hints, choose }) {
  const n = moves.length;
  const pick = (key, ...a) => choose(key, a);
  const say = (text, squares = [], big = true, hint = false) => ({ text, squares, big, hint });
  const f = from(m), d = to(m);
  const t = type(before.b[f]);
  const c = before.turn;
  const eaten = captured(before, m);
  const king = after.k[1 - c];

  const Nom = cap(NOM[t]); // Конь
  const verb = (v) => `${Nom} ${past(t, v)}`; // Конь напал

  if (result?.kind === 'mate') {
    const by = attackers(after, king, c);
    if (n === 4) return say('Мат на втором ходу! Быстрее в шахматах не бывает. Это «дурацкий мат».', [d, king]);
    if (n <= 9 && t === Q && (d === 13 || d === 53)) {
      return say(pick('m-child', 'Детский мат! Ферзь и слон вместе ударили по слабой пешке рядом с королём.',
        'Детский мат! Рядом с королём есть слабая пешка: её защищает только он сам.'), [d, king]);
    }
    const kind = namedMate(after, by);
    if (kind === 'smothered') {
      return say(pick('m-smothered', 'Спёртый мат! Короля заперли свои же фигуры, а конь через них перепрыгнул.',
        'Мат конём! Свои фигуры окружили короля, и бежать некуда. Это знаменитый спёртый мат.'), [...by, king]);
    }
    if (kind === 'back') {
      return say(pick('m-back', 'Мат по последней горизонтали! Королю не хватило форточки: свои фигуры закрыли выход.',
        'Мат на крайней линии! Вот почему короля полезно выпускать через форточку.'), [...by, king]);
    }
    return say(choose('mate', END.mate), [d, king]);
  }
  if (END[result?.kind]) return say(choose(result.kind, END[result.kind]), result.kind === 'stalemate' ? [king] : []);

  const check = inCheck(after);
  if (t === K && Math.abs(d - f) === 2) {
    const long = file(d) === 2;
    return say((long
      ? pick('castle-long', 'Рокировка в длинную сторону! Ладья сразу встала ближе к центру.',
        'Рокировка! Длинная: король отошёл от центра, а ладья перепрыгнула через него.',
        'Рокировка в длинную сторону: здесь ладья пробегает целых три клетки!')
      : pick('castle', 'Рокировка! Король спрятался в домик, а ладья вышла в бой.',
        'Рокировка: единственный ход, когда идут сразу две фигуры!',
        'Рокировка! Теперь король за стеной из пешек.',
        'Рокировка в короткую сторону. Так короля прячут чаще всего!')) + (check ? ' И ещё шах!' : ''));
  }
  if (promo(m)) {
    const x = ACC[promo(m)];
    return say(pick('promo', `Ура! Пешка дошла до края и превратилась в ${x}!`,
      `Превращение! Маленькая пешка превратилась в ${x}!`,
      `Пешка прошла весь путь и превратилась в ${x}! Вот это карьера.`) + (check ? ' И сразу шах!' : ''), [d]);
  }
  if (eaten && d === before.ep && t === P) {
    return say(pick('ep', 'Взятие на проходе! Пешка съела ту, что пыталась проскочить мимо.',
      'Взятие на проходе! Самый хитрый ход пешки: так можно только сразу, следующим ходом.'), [d]);
  }

  const targets = fork(after, d);
  if (targets) {
    const [a, b] = targets.map((s) => type(after.b[s]));
    const whom = a === b ? TWO[a] : `${ACC[a]} и ${ACC[b]}`;
    const base = `Вилка! ${verb('напал')} сразу на ${whom}.`;
    return say(t === N
      ? pick('fork-n', base, `${base} Конь — главный мастер вилок!`, `${base} От коня не закрыться: он прыгает через фигуры.`)
      : pick('fork', base, `${base} Двойной удар!`, `${base} Обе цели сразу не спасти!`), targets.slice(0, 2));
  }

  if (check) {
    const by = attackers(after, king, c);
    if (by.length > 1) {
      return say(pick('double', 'Двойной шах! Короля бьют сразу две фигуры.',
        'Двойной шах! Закрыться нельзя: королю придётся уходить.',
        'Двойной шах! Одно из самых сильных оружий в комбинациях.'), by);
    }
    if (by[0] !== d) {
      const x = type(after.b[by[0]]);
      const base = `Открытый шах! ${Nom} ${fem(t) ? 'отошла' : 'отошёл'}, а шах дал${fem(x) ? 'а' : ''} ${NOM[x]}.`;
      return say(pick('open', base, `${base} Фигура сзади будто сидела в засаде!`, `${base} На таких шахах держится комбинация «мельница».`), by);
    }
    if (eaten) {
      const x = ACC[type(eaten)];
      return say(pick('eat-check', `${verb('съел')} ${x}, и это шах!`, `${verb('съел')} ${x} с шахом!`, `Шах со взятием! ${verb('съел')} ${x}.`), [king]);
    }
    return say(mine
      ? pick('check', `Шах ${INS[t]}! Королю нужно спасаться.`, 'Шах! Король под боем.', `Шах! ${Nom} нападает на короля.`,
        `Шах ${INS[t]}! Теперь соперник обязан ответить на него.`, 'Шах! С таких ходов часто начинаются комбинации.')
      : pick('check-me', 'Шах! Спасай короля: уйди, закройся или съешь того, кто нападает.',
        `Шах ${INS[t]}! Короля надо спасать прямо сейчас.`,
        'Нам шах! Есть три спасения: уйти, закрыться или съесть нападающего.',
        'Шах! Без паники: сначала посмотри, нельзя ли съесть нападающего.'), [king]);
  }

  if (eaten) {
    const e = type(eaten);
    const back = gain(after, d); // что отдадим в ответ
    const last = moves[n - 2];
    const base = `${verb('съел')} ${ACC[e]}`;
    // Предыдущим ходом соперник сам взял на этой клетке
    if (last && last.slice(2, 4) === toUci(m).slice(2, 4) && beforeWasCapture(before, moves)) {
      return say(pick('trade', `${base} в ответ. Это размен.`, `Размен: ${base.toLowerCase()} в ответ.`,
        `${base} в ответ. Фигур на доске стало меньше.`, `Ответное взятие: ${base.toLowerCase()}.`), [d]);
    }
    if (hints && back >= 100) {
      return VALUE[e] - back <= -150
        ? say(pick('eat-bad', `${base}, но ${ACC[t]} теперь могут съесть в ответ.`,
          `${base}. Смело! Только ${ACC[t]} могут съесть, и это дороже.`,
          `${base}. Это жертва? ${cap(ACC[t])} могут съесть в ответ.`), [d], true, true)
        : say(pick('eat-trade', `${base}. Похоже на размен: ${ACC[t]} могут съесть в ответ.`,
          `${base}. В ответ могут съесть ${ACC[t]}: получится размен.`), [d], true, true);
    }
    if (hints && e !== P) {
      return say(pick('eat', `Отлично! ${base}.`, `${base}. Вкусно!`, `Ням! ${base}.`, `Хлоп! ${base}.`, `Есть! ${base}.`, `${base}. Вот это добыча!`), [d]);
    }
    return say(pick('eat-plain', `${base}.`, `Взятие: ${base.toLowerCase()}.`, `Хлоп! ${base}.`), [d], e !== P);
  }

  const pinned = pin(after, d);
  if (pinned) {
    const x = type(after.b[pinned[0]]);
    const a = fem(x) ? 'а' : '';
    return say(pick('pin', `Связка! ${cap(NOM[x])} прикрывает короля и привязан${a} к месту.`,
      `Связка! ${cap(NOM[x])} стоит на одной линии со своим королём и уйти с неё не может.`,
      `Связка! ${cap(NOM[x])} будто на верёвочке: за ${fem(x) ? 'ней' : 'ним'} король.`), pinned);
  }

  const opening = n <= 10 && OPENINGS[moves.join(' ')];
  if (opening) return say(choose(`o:${moves.join(' ')}`, opening), [], n > 2);

  if (hints && mine) {
    const mateNext = mateIn1(after, c);
    if (mateNext !== null) {
      return say(pick('g-mate', 'Ого, теперь ты грозишь поставить мат!', 'Сильно! Следующим ходом ты грозишь матом.',
        'Угроза мата! Заметит ли соперник?'), [to(mateNext)], true, true);
    }
    const old = new Set(danger(before, 1 - c).map((x) => x.s));
    const hit = attacksFrom(after, d);
    const goal = danger(after, 1 - c).find((x) => x.v >= 200 && !old.has(x.s) && hit.includes(x.s));
    if (goal) {
      const x = ACC[goal.t];
      return say(pick('hit', `${verb('напал')} на ${x}. Хороший ход!`, `${verb('напал')} на ${x}. Сопернику придётся защищаться!`,
        `Есть цель! ${verb('напал')} на ${x}.`, `Ход с угрозой: ${NOM[t]} нападает на ${x}.`), [goal.s], true, true);
    }
    const saved = danger(before, c).find((x) => x.s === f && x.v >= 200);
    if (saved && !danger(after, c).some((x) => x.s === d)) {
      const w = `${Nom} ${fem(t) ? 'спаслась' : 'спасся'} от нападения`;
      return say(pick('saved', `${w}. Правильно!`, `Вовремя! ${w}.`, `${w}. Своих надо беречь!`), [d]);
    }
  }

  const home = c ? 0 : 7;
  if (t === P) {
    const left = c ? 7 - row(d) : row(d);
    if (left === 1) {
      return say(pick('p-1', 'Ещё один шаг, и пешка превратится!', 'Пешка у самой цели: остался один шаг!',
        'Пешка почти дошла! Ферзь уже близко.'), [d]);
    }
    if (left === 2) {
      return say(pick('p-2', 'Пешка уже близко к краю доски. Там её ждёт превращение!', 'Пешка забралась далеко в лагерь соперника!',
        'Чем ближе пешка к краю, тем она ценнее. Осталось два шага!'), [d], false);
    }
    if (n <= 8 && [27, 28, 35, 36].includes(d)) {
      return say(pick('centre', 'Пешка заняла центр. Центр важно держать!', 'Пешка в центре открывает дорогу слонам и ферзю.',
        'Пешка шагнула в центр. За эти клетки сражаются в любом дебюте!', 'Ход в центр: оттуда пешка теснит фигуры соперника.'), [], false);
    }
  }
  if (t === K && before.castle >> (c * 2) & 3) {
    return say(pick('no-castle', 'Король сходил, поэтому рокировка больше невозможна.', 'Король пошёл сам. Теперь рокировку сделать нельзя.'), [], false);
  }
  if (n <= 20 && row(f) === home) {
    if (t === N) {
      return file(d) === 0 || file(d) === 7
        ? say(pick('n-edge', 'Конь на краю доски бьёт мало клеток. В центре он сильнее.', 'Конь ушёл на край. Там ему тесновато!',
          'Старая шахматная мудрость: конь на краю доски стоит плохо.'), [d], false)
        : say(pick('n-out', 'Конь поскакал в бой!', 'Конь вышел ближе к центру: там он бьёт больше клеток.', 'Конь выпрыгнул из-за пешек.',
          'Конь в игре! В начале партии важно вывести всех.', 'Иго-го! Конь вышел на поле боя.'), [], false);
    }
    if (t === B) {
      return say(pick('b-out', 'Слон вышел на длинную дорогу.', 'Слон вышел в бой!', 'Слон на свободе. Теперь он видит далеко.',
        'Ещё одна фигура в игре: слон вышел из дома.', 'Слон занял диагональ.'), [], false);
    }
    if (t === Q && n <= 8) {
      return say(pick('q-out', `Ферзь вышел рано. ${mine ? 'Береги его' : 'Это смело'}: за ним любят гоняться!`,
        'Ферзь уже в бою! Обычно сначала выводят коней и слонов.', 'Ранний выход ферзя. С него начинается и детский мат!'), [d], false);
    }
  }
  if (t === R && ![0, 1, 2, 3, 4, 5, 6, 7].some((r) => type(after.b[r * 8 + file(d)]) === P)) {
    return say(pick('r-open', 'Ладья встала на открытую дорогу: пешки ей не мешают.', 'Ладья заняла открытую линию. Здесь ей раздолье!',
      'Открытая линия — любимое место ладьи.'), [d], false);
  }
  return null;
}

/** Был ли последний сделанный до позиции before ход взятием: после взятия счётчик ходов сброшен. */
function beforeWasCapture(before, moves) {
  const s = square(moves[moves.length - 2].slice(2, 4));
  return before.half === 0 && type(before.b[s]) !== P; // ход пешки тоже сбрасывает счётчик
}

// --- Подсказка и предупреждение --------------------------------------------

/** Две ступени подсказки: сначала какой фигурой, потом куда и зачем. */
export function hintText(pos, m, stage, choose = any) {
  const pick = (key, ...a) => choose(`h-${key}`, a);
  const t = type(pos.b[from(m)]);
  if (stage === 1) {
    return pick('look', `Посмотри на ${ACC[t]}. Куда лучше пойти?`, `Попробуй сходить ${INS[t]}. А куда?`,
      `Обрати внимание на ${ACC[t]}: есть хороший ход.`, `Сейчас хорошо пойти ${INS[t]}. Поищи клетку!`);
  }
  const after = play(pos, m);
  const d = to(m);
  const eaten = captured(pos, m);
  const c = pos.turn;
  if (inCheck(after) && !legal(after).length) return pick('mate', `Ходи ${INS[t]}: это мат!`, `Мат в один ход! Ходи ${INS[t]}.`);
  if (t === K && Math.abs(d - from(m)) === 2) {
    return pick('castle', 'Сделай рокировку: король спрячется в домик.', 'Пора сделать рокировку: король уйдёт из центра.');
  }
  if (promo(m)) return pick('promo', `Проведи пешку: она станет ${INS[promo(m)]}!`, `Шагай пешкой до края: она превратится в ${ACC[promo(m)]}!`);
  if (fork(after, d)) {
    return pick('fork', `Ходи ${INS[t]}: получится вилка, нападение сразу на две фигуры!`, `Здесь есть вилка! Ходи ${INS[t]} и нападай на двоих сразу.`);
  }
  if (inCheck(pos)) return `Король под боем! ${eaten ? `Съешь ${ACC[type(eaten)]}` : t === K ? 'Уведи его' : `Закрой его ${INS[t]}`}.`;
  if (eaten) {
    const x = ACC[type(eaten)];
    return pick('eat', `${cap(INS[t])} можно съесть ${x}.`, `Съешь ${x}! Ходи ${INS[t]}.`, `Есть взятие: ${INS[t]} съедаем ${x}.`);
  }
  if (danger(pos, c).some((x) => x.s === from(m) && x.v >= 200)) {
    const it = fem(t) ? 'её' : 'его';
    return pick('save', `${cap(ACC[t])} хотят съесть. Уведи ${it} сюда.`, `Спаси ${ACC[t]}: здесь безопаснее.`);
  }
  if (inCheck(after)) return pick('check', `Ходи ${INS[t]}: будет шах!`, `Дай шах! Ходи ${INS[t]}.`);
  if (t === P) return pick('pawn', 'Шагни пешкой сюда.', 'Здесь поможет ход пешкой.', 'Двинь пешку вот сюда.');
  if (row(from(m)) === (c ? 0 : 7) && (t === N || t === B)) {
    return pick('out', `Выведи ${ACC[t]} в бой: здесь ${NOM[t]} сильнее.`, `Пора вывести ${ACC[t]}: вот хорошее место.`);
  }
  return pick('move', `Ходи ${INS[t]} сюда: здесь ${NOM[t]} сильнее.`, `Хорошее место: ходи сюда ${INS[t]}.`, `Поставь ${ACC[t]} сюда.`);
}

/** Предупреждение по ответу движка или null, если объяснить нечего. */
export function warning(pos, m, bad, choose = any) {
  if (!bad) return null;
  const after = play(pos, m);
  const squares = [from(bad.reply), to(bad.reply)];
  if (bad.mate) {
    return { text: choose('bad-mate', ['После этого хода соперник сможет поставить мат!', 'Опасно: в ответ соперник поставит мат!',
      'Стоп! Так король попадёт под мат.']), squares };
  }
  const x = captured(after, bad.reply);
  if (!x || gain(after, to(bad.reply)) < 100) return null;
  const a = ACC[type(x)];
  return { text: choose('bad', [`После этого хода ${a} могут съесть!`, `Погоди: так соперник сможет съесть ${a}!`,
    `Проверь ещё раз: после этого хода можно потерять ${a}!`]), squares };
}
