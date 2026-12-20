const CACHE = 'pur-pwa-kompaktni-6';
const ROOT = new URL('./', self.location.href).href;
const ASSETS = ['./','./index.html','./manifest.webmanifest','./apple-touch-icon.png','./icon-192.png','./icon-512.png','./icon-maskable.png'];
const PDF_ASSETS = ['pdfmake.min.js','vfs_fonts.js','offer-pdf.js'];
const PUBLISHED_PDF = PDF_ASSETS.map(file => './pdf/' + file);
const SOURCE_PDF = PDF_ASSETS.map(file => './public/pdf/' + file);
const CACHEABLE_ASSETS = [...ASSETS,...PUBLISHED_PDF,...SOURCE_PDF];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(async cache => {
    await cache.addAll(ASSETS);
    try {
      await cache.addAll(PUBLISHED_PDF);
    } catch {
      await cache.addAll(SOURCE_PDF).catch(() => {});
    }
    await self.skipWaiting();
  }));
});
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k=>k.startsWith('pur-pwa-') && k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())); });
self.addEventListener('fetch', event => {
 const req=event.request;
 if(req.method!=='GET'||!req.url.startsWith(ROOT))return;
 if(req.mode==='navigate') {
  event.respondWith(fetch(req).then(response => {if(!response.ok) return caches.open(CACHE).then(c=>c.match('./index.html')).then(cached=>cached||response); return response;}).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));
 } else if(CACHEABLE_ASSETS.some(p=>new URL(p,ROOT).href===req.url)){
  event.respondWith(caches.open(CACHE).then(cache=>cache.match(req)).then(cached=>cached||fetch(req)));
 }
});
