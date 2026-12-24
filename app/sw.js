// Keeps a complete copy of the game (never your house) so it opens offline.
// The two lines below are written by `npm run release`.
const VERSION = 'd0d4c5665f40';
const FILES = ["./","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","manifest.webmanifest","src/builder.js","src/character.js","src/colours.js","src/crypto.js","src/editor.js","src/layout.js","src/main.js","src/saver.js","src/stamps.js","src/store.js","src/surface.js","src/things.js","src/world.js","style.css","vendor/three.core.js","vendor/three.module.js"];

const CACHE = `gameapp-${VERSION}`;

self.addEventListener('install', (e) => {
  // All files or none, straight from the web, so versions never get mixed.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(
    keys.filter((k) => k.startsWith('gameapp-') && k !== CACHE).map((k) => caches.delete(k)),
  )));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE)
    .then((c) => c.match(e.request, { ignoreSearch: true }))
    .then((hit) => hit ?? fetch(e.request)));
});
