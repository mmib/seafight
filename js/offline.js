// Сайт открывается и без интернета: регистрация sw.js и обновления.

/**
 * Сохраняет сайт на устройстве, чтобы он открывался без интернета.
 * ready() — всё сохранено; idle() — партии на экране нет и страницу можно перезагрузить.
 * Возвращает функцию: вызвать её на главном экране, чтобы включить скачанную новую версию.
 */
export function offline({ ready = () => {}, idle }) {
  const sw = navigator.serviceWorker;
  if (!sw) return () => {};
  let reg = null;
  let stale = false; // новая версия уже включена, а страница ещё старая
  const had = !!sw.controller;
  const update = () => {
    if (!idle()) return;
    if (stale) location.reload(); else if (had) reg?.waiting?.postMessage('activate');
  };
  sw.addEventListener('controllerchange', () => { if (had) { stale = true; update(); } });
  sw.ready.then(ready);
  sw.register('sw.js', { updateViaCache: 'none' }).then((r) => {
    reg = r;
    update();
    r.addEventListener('updatefound', () => {
      const w = r.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed') update(); });
    });
  }).catch(() => { /* сохранить не вышло: играем по сети */ });
  return update;
}
