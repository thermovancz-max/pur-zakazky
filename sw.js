'use strict';

const ROOT = new URL('./', self.location.href).href;
const PREFIX = 'pur-pwa-' + encodeURIComponent(new URL(ROOT).pathname) + '-';
// Change the release suffix whenever an app-shell file changes.
const RELEASE = 'pur-thermovan-2-4-2-desktop';
const CACHE = PREFIX + RELEASE;
const ASSETS = [
  './js/route-start.js', './navigation.css', './contract-template.css', './js/contract-template.js', './js/navigation.js',
  './jobs.css', './js/order-store.js', './js/orders.js', './js/workspace-sync.js', './js/backup.js', './js/offer-numbers.js',
  './', './styles.css', './workspace.css', './client.css', './offer.css', './js/calculator.js', './js/customer-contact.js', './js/storage.js',
  './js/offers.js', './js/mapy-config.js', './js/maps.js', './js/routing.js', './js/app.js', './public/mapy/logo.svg', './manifest.webmanifest', './apple-touch-icon.png',
  './icon-192.png', './icon-512.png', './icon-maskable.png',
];
const PDF_FILES = ['pdfmake.min.js', 'vfs_fonts.js', 'offer-pdf.js', 'offer-model-pdf.js'];
const PDF_ASSETS = ['./pdf/', './public/pdf/'].flatMap(directory => PDF_FILES.map(file => directory + file));
const CACHEABLE = new Set([...ASSETS, ...PDF_ASSETS].map(path => new URL(path, ROOT).href));

function usable(response, url) {
  return response && response.ok && response.type !== 'opaque'
    && (!url.endsWith('.js') || !response.headers.get('content-type')?.includes('text/html'));
}

async function cachePdf(cache) {
  // PDF support must not prevent the calculator from installing. A missing PDF
  // asset is retried and cached on its first successful use by the fetch handler.
  for (const directory of ['./public/pdf/', './pdf/']) {
    const results = await Promise.all(PDF_FILES.map(async file => {
      const url = new URL(directory + file, ROOT).href;
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (!usable(response, url)) return false;
        await cache.put(url, response);
        return true;
      } catch { return false; }
    }));
    if (results.every(Boolean)) return;
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ASSETS.map(path => new Request(new URL(path, ROOT), { cache: 'reload' })));
    await cachePdf(cache);
    // Keep an open draft on its current version until the user accepts the update.
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE && (
      key.startsWith(PREFIX) || key === 'pur-pwa-kompaktni-6'
    )).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

async function cachedAsset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (usable(response, request.url)) {
    try { await cache.put(request, response.clone()); }
    catch { /* Online use still works if browser storage is full. */ }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(ROOT)) return;
  if (request.mode === 'navigate') {
    const url = new URL(request.url);
    if (url.pathname !== new URL(ROOT).pathname || url.search) return;
    event.respondWith((async () => {
      // Cache-first navigation matches the JS/CSS version installed together.
      const cache = await caches.open(CACHE);
      // This host redirects /index.html to /. A redirected cached response
      // cannot be returned for a navigation request in Chrome.
      const shell = await cache.match(ROOT);
      return shell && !shell.redirected ? shell : fetch(request);
    })());
  } else if (CACHEABLE.has(request.url)) {
    event.respondWith(cachedAsset(request));
  }
});
