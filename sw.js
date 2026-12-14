// Cache only the anonymous application shell. Identity, entries, media requests,
// third-party resources and URLs carrying query parameters bypass this worker.
const CACHE = 'promises-shell-v5';
const scope = self.registration.scope;
const home = new URL('Promises.html', scope).href;
const assets = new Set([
  'Promises.html', 'Landing.html', 'Auth.html', 'manifest.json', 'brand.svg',
  'promises.css', 'app.mjs', 'web-request.mjs', 'live.mjs', 'artwork.mjs', 'catalogue.mjs', 'alternatives.mjs', 'pairings.mjs', 'engine.mjs', 'matching.mjs',
  'faith-head.mjs', 'semantic-head.mjs', 'auth.mjs', 'voice.mjs', 'speech-worker.mjs',
].map(file => new URL(file, scope).href));

async function loadStatic(url, event) {
  const response = await fetch(url, { credentials: 'omit', cache: 'no-cache', redirect: 'error' });
  const policy = response.headers.get('Cache-Control') || '';
  if (response.status === 200 && !/private|no-store/i.test(policy)) {
    const copy = response.clone();
    const write = caches.open(CACHE).then(cache => cache.put(url, copy));
    if (event) event.waitUntil(write.catch(() => {}));
    else await write;
  } else if (!event) {
    throw new Error('Static asset unavailable');
  }
  return response;
}

self.addEventListener('install', event => {
  event.waitUntil(Promise.all([...assets].map(url => loadStatic(url))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key === 'promises-v1' || (key.startsWith('promises-shell-') && key !== CACHE)) {
        await caches.delete(key);
      }
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('Authorization') || request.headers.has('Range')) return;
  const url = request.url === scope ? home : request.url;
  if (!assets.has(url)) return;

  // Prefer current files on each visit, so a new deployment needs no hard refresh.
  event.respondWith(loadStatic(url, event).catch(async () => {
    const cache = await caches.open(CACHE);
    return await cache.match(url) || (request.mode === 'navigate' && await cache.match(home)) || Response.error();
  }));
});
