// Service worker: the app works offline after the first visit.
// Built by the `serviceWorker` plugin in vite.config.ts, which fills in the two placeholders.
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL = `shell-${VERSION}`;
// The pose model and its WASM rarely change and are big, so they live in their own cache
// across app updates, filled the first time an analysis runs.
const MEDIAPIPE = 'mediapipe-v1';

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('shell-') && key !== SHELL) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req));
  } else if (url.pathname.includes('/mediapipe/')) {
    event.respondWith(cacheFirst(req, MEDIAPIPE));
  } else {
    event.respondWith(cacheFirst(req, SHELL));
  }
});

/** Fresh page when online (so updates show up), cached page when offline or the network is slow. */
async function networkFirst(req) {
  const cache = await caches.open(SHELL);
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, reject) => setTimeout(() => reject(new Error('slow')), 4000)),
    ]);
    if (res.ok) await cache.put('./', res.clone());
    return res;
  } catch {
    return (await cache.match('./')) ?? (await cache.match('index.html')) ?? Response.error();
  }
}

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok && res.status === 200) await cache.put(req, res.clone());
  return res;
}
