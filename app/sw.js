// Keeps a complete copy of the game (never your house) so it opens offline.
// The two lines below are written by `npm run release`.
const VERSION = '83e8299eed93';
const FILES = ["./","icons/icon-180.png","icons/icon-192.png","icons/icon-512.png","manifest.webmanifest","photo.html","src/builder.js","src/character.js","src/colours.js","src/crypto.js","src/dresser.js","src/editor.js","src/face.js","src/glb.js","src/layout.js","src/look.js","src/main.js","src/online.js","src/own.js","src/path.js","src/saver.js","src/server.js","src/stamps.js","src/store.js","src/straight.js","src/surface.js","src/things.js","src/world.js","style.css","vendor/three.core.js","vendor/three.module.js"];

const CACHE = `gameapp-${VERSION}`;

self.addEventListener('install', (e) => {
  // All files or none, straight from the web, so versions never get mixed.
  // The version in the address gets past older copies kept along the way.
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(FILES.map(async (f) => {
      const res = await fetch(`${f}?v=${VERSION}`, { cache: 'reload' });
      if (!res.ok) throw new Error(`${f}: ${res.status}`);
      await c.put(f, res);
    })))
    // Take over now. Otherwise the old version stays until every tab is closed.
    .then(() => self.skipWaiting()));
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
