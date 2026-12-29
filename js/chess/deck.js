// Выбор фразы без повторов: у каждого списка своя перемешанная колода номеров.
// Колоды сохраняются, поэтому факты не повторяются и от партии к партии.

const KEY = 'chess:decks';

/** box — хранилище {get, set}. Возвращает choose(ключ, список). */
export function makeChoose(box, random = Math.random) {
  const saved = box.get(KEY);
  const decks = saved && typeof saved === 'object' ? saved : {};
  return (key, list) => {
    if (list.length < 2) return list[0];
    const old = decks[key];
    let { left = [], last = -1, size = 0 } = old && Array.isArray(old.left) ? old : {};
    if (size !== list.length || !left.length) { // список изменился или кончился
      left = list.map((_, i) => i);
      for (let i = left.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [left[i], left[j]] = [left[j], left[i]];
      }
      if (left.at(-1) === last) left.unshift(left.pop()); // та же фраза дважды подряд
    }
    last = left.pop();
    decks[key] = { left, last, size: list.length };
    box.set(KEY, decks);
    return list[last] ?? list[0];
  };
}
