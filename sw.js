// Работа без интернета. Все файлы сайта хранятся одним набором, поэтому старые
// и новые модули не смешиваются. VERSION обновляет «npm run stamp».

const VERSION = 'b67669a635ce';
const FILES = [
  'index.html', 'chess.html', 'style.css', 'chess.css', 'manifest.webmanifest', 'chess.webmanifest',
  'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'js/common.js', 'js/offline.js', 'js/relay.js', 'js/mqtt.js', 'js/sound.js',
  'js/main.js', 'js/match.js', 'js/game.js', 'js/ai.js', 'js/ui.js',
  'js/chess/main.js', 'js/chess/match.js', 'js/chess/rules.js', 'js/chess/engine.js', 'js/chess/worker.js',
  'js/chess/coach.js', 'js/chess/openings.js', 'js/chess/facts.js', 'js/chess/deck.js',
  'js/chess/speech.js', 'js/chess/ui.js',
];
const PREFIX = 'seafight-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  // reload — мимо кеша браузера, иначе в новый набор попадут старые файлы
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

// Страница сама говорит, когда можно включить новую версию: не посреди партии.
self.addEventListener('message', (e) => { if (e.data === 'activate') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const { method, url } = e.request;
  const scope = self.registration.scope;
  if (method !== 'GET' || !url.startsWith(scope)) return;
  const path = url.slice(scope.length).split(/[?#]/)[0] || 'index.html';
  if (!FILES.includes(path)) return;
  e.respondWith((async () => (await (await caches.open(CACHE)).match(scope + path)) || fetch(e.request))());
});
