'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../sw.js'), 'utf8');
const { parseHTML } = require('linkedom');
const { appHarness } = require('./helpers/app-harness.cjs');
const root = 'https://example.test/pur/';

function runtime(worker = source, published = false) {
  const handlers = {};
  const cachesByName = new Map();
  const events = { activated: 0, claimed: 0, fetched: [] };
  let offline = false;
  let pdfUnavailable = false;
  let networkHtml = '<html>NETWORK VERSION</html>';
  const key = request => new URL(typeof request === 'string' ? request : request.url, root).href;
  async function fetch(request) {
    const url = key(request);
    events.fetched.push(url);
    if (offline) throw new Error('offline');
    const name = new URL(url).pathname.replace('/pur/', '');
    if (url.endsWith('index.html') || url === root) return new Response(networkHtml, { headers: { 'content-type': 'text/html' } });
    if (url.includes('/pdf/') && (pdfUnavailable || (published ? !name.startsWith('pdf/') : !name.startsWith('public/pdf/')))) {
      return new Response('missing', { status: 404 });
    }
    const file = path.join(__dirname, '..', published && name.startsWith('pdf/') ? 'public/' + name : name);
    if (!fs.existsSync(file)) return new Response('missing', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'content-type': name.endsWith('.js') ? 'text/javascript' : 'text/plain' } });
  }
  const caches = {
    async keys() { return [...cachesByName.keys()]; },
    async delete(name) { return cachesByName.delete(name); },
    async open(name) {
      if (!cachesByName.has(name)) cachesByName.set(name, new Map());
      const entries = cachesByName.get(name);
      return {
        async match(request) { return entries.get(key(request))?.clone(); },
        async put(request, response) { entries.set(key(request), response.clone()); },
        async addAll(requests) {
          const loaded = await Promise.all(requests.map(async request => {
            const response = await fetch(request);
            if (!response.ok) throw new Error('asset failed');
            return [key(request), response];
          }));
          for (const [url, response] of loaded) entries.set(url, response);
        },
      };
    },
  };
  const self = {
    location: { href: root + 'sw.js' },
    addEventListener(type, handler) { handlers[type] = handler; },
    async skipWaiting() { events.activated += 1; },
    clients: { async claim() { events.claimed += 1; } },
  };
  vm.runInNewContext(worker, { self, caches, fetch, URL, Request, Set, Promise });
  async function lifecycle(type, data) {
    let completed = Promise.resolve();
    handlers[type]({ data, waitUntil(promise) { completed = promise; } });
    await completed;
  }
  async function request(url, mode = 'cors', method = 'GET') {
    let response;
    handlers.fetch({ request: { url: new URL(url, root).href, mode, method }, respondWith(promise) { response = promise; } });
    return response;
  }
  return { lifecycle, request, fetch, caches, cachesByName, events, setOffline: value => { offline = value; }, setPdfUnavailable: value => { pdfUnavailable = value; }, setHtml: value => { networkHtml = value; } };
}

test('app shell installs atomically and serves the same version online and offline', async () => {
  const app = runtime();
  app.setHtml('<html>INSTALLED VERSION</html>');
  await app.lifecycle('install');
  assert.equal(app.events.activated, 0, 'install must not force an update');
  app.setHtml('<html>NEW NETWORK VERSION</html>');
  const online = await app.request('./', 'navigate');
  assert.equal(await online.text(), '<html>INSTALLED VERSION</html>');
  app.setOffline(true);
  assert.equal(await (await app.request('./', 'navigate')).text(), '<html>INSTALLED VERSION</html>');
  const offlineFetchCount = app.events.fetched.length;
  for (const name of ['calculator', 'storage', 'offers', 'maps', 'routing', 'app']) {
    const response = await app.request('./js/' + name + '.js');
    assert.equal(response.status, 200);
    assert.ok((await response.text()).length > 100);
  }
  for (const stylesheet of ['styles.css', 'workspace.css', 'client.css', 'offer.css']) {
    const response = await app.request('./' + stylesheet);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), fs.readFileSync(path.join(__dirname, '..', stylesheet), 'utf8'));
  }
  const mapyConfig = await app.request('./js/mapy-config.js');
  assert.equal(mapyConfig.status, 200);
  assert.match(await mapyConfig.text(), /PUR_MAPY_CONFIG = null/);
  const mapyLogo = await app.request('./public/mapy/logo.svg');
  assert.equal(mapyLogo.status, 200);
  assert.match(await mapyLogo.text(), /<svg[\s>]/);
  assert.equal(app.events.fetched.length, offlineFetchCount, 'cached scripts, stylesheets and Mapy attribution must not require a network request');
});

test('a PDF asset unavailable at install is cached after its first successful use', async () => {
  const app = runtime();
  app.setPdfUnavailable(true);
  await app.lifecycle('install');
  app.setPdfUnavailable(false);
  const first = await app.request('./public/pdf/offer-pdf.js');
  assert.equal(first.status, 200);
  const text = await first.text();
  const fetchCount = app.events.fetched.length;
  app.setOffline(true);
  const cached = await app.request('./public/pdf/offer-pdf.js');
  assert.equal(await cached.text(), text);
  assert.equal(app.events.fetched.length, fetchCount);
});

test('an accepted update activates and cleans only this app cache and known legacy cache', async () => {
  const app = runtime();
  await app.caches.open('pur-pwa-%2Fpur%2F-old');
  await app.caches.open('pur-pwa-kompaktni-6');
  await app.caches.open('pur-pwa-%2Fother%2F-release');
  await app.caches.open('unrelated-app');
  await app.lifecycle('install');
  await app.lifecycle('message', { type: 'OTHER' });
  assert.equal(app.events.activated, 0);
  await app.lifecycle('message', { type: 'SKIP_WAITING' });
  assert.equal(app.events.activated, 1);
  await app.lifecycle('activate');
  const keys = await app.caches.keys();
  assert.ok(!keys.includes('pur-pwa-%2Fpur%2F-old'));
  assert.ok(!keys.includes('pur-pwa-kompaktni-6'));
  assert.ok(keys.includes('pur-pwa-%2Fother%2F-release'));
  assert.ok(keys.includes('unrelated-app'));
  assert.equal(app.events.claimed, 1);
});

test('ARES, Mapy API, unrelated paths and writes are never intercepted', async () => {
  const app = runtime();
  assert.equal(await app.request('https://ares.gov.cz/api/test'), undefined);
  assert.equal(await app.request('https://api.mapy.com/v1/geocode?query=Jesenik'), undefined);
  assert.equal(await app.request('https://api.mapy.com/v1/routing/route?start=17.2,50.2&end=17.3,50.3'), undefined);
  assert.equal(await app.request('https://example.test/other/script.js'), undefined);
  assert.equal(await app.request('./js/app.js', 'cors', 'POST'), undefined);
  assert.equal(app.events.fetched.length, 0);
});

for (const directory of ['pdf', 'public/pdf']) {
  test('a previous-release tab shares from its DOM offline after cache cleanup under ' + directory, async () => {
    const app = runtime(source, directory === 'pdf');
    await app.caches.open('pur-pwa-kompaktni-6');
    await app.lifecycle('install');
    await app.lifecycle('activate');
    assert.ok(!app.cachesByName.has('pur-pwa-kompaktni-6'));
    app.setOffline(true);
    for (const name of ['pdfmake.min.js', 'vfs_fonts.js', 'offer-model-pdf.js']) {
      assert.equal((await app.request('./' + directory + '/' + name)).status, 200);
    }
    const legacy = await app.request('./' + directory + '/offer-pdf.js');
    const dom = parseHTML(`<html><body><article>
      <div><h1>Cenová nabídka</h1><p>Izolace</p><span class="meta">CN-123</span></div>
      <div><section><strong>Dodavatel</strong></section><section><b>Zákazník</b></section></div>
      <section><h2>Rozsah</h2><p><b>Pěna</b> S500</p></section>
      <table><tr><th>Položka</th><th>Množství</th><th>Cena</th><th>Celkem</th></tr>
        <tr><td>Izolace</td><td>1</td><td>620</td><td>620</td></tr></table>
      <div><div class="grand"><span>Celkem</span><b>620 Kč</b></div></div>
      <section><h2>Upřesnění</h2><p>Termín dle dohody.</p></section><p>Bankovní spojení</p>
    </article></body></html>`);
    const offer = dom.document.querySelector('article');
    const table = offer.querySelector('table');
    // Linkedom doesn't implement the table's rows/cells collections.
    table.rows = table.querySelectorAll('tr');
    for (const row of table.rows) row.cells = row.children;
    const pdfMake = require('../public/pdf/pdfmake.min.js');
    pdfMake.addVirtualFileSystem(require('../public/pdf/vfs_fonts.js'));
    const window = { pdfMake };
    vm.runInNewContext(await legacy.text(), { window, Node: dom.Node });
    const blob = await window.makeOfferPdf(offer);
    assert.equal(blob.type, 'application/pdf');
    assert.equal(await blob.slice(0, 5).text(), '%PDF-');
  });
}

test('the current app loads its model adapter while the previous-release worker controls the page', async () => {
  const previousWorker = fs.readFileSync(path.join(__dirname, 'fixtures/legacy-worker.js'), 'utf8');
  const old = runtime(previousWorker);
  await old.lifecycle('install');
  const app = appHarness();
  const generated = new Blob(['%PDF-model']);
  app.window.pdfMake = { createPdf: () => ({ getBlob: () => generated }) };
  const intercepted = [];
  const fromNetwork = [];
  app.context.serveScript = async url => {
    let response = await old.request(url);
    if (response) intercepted.push(url);
    else {
      fromNetwork.push(url);
      response = await old.fetch(url);
    }
    if (!response.ok) throw new Error('missing');
    if (url.endsWith('offer-model-pdf.js')) vm.runInContext(await response.text(), app.context);
  };
  await app.read('loadPdfScript = serveScript; loadPdfScripts()');
  assert.ok(intercepted.includes('./public/pdf/pdfmake.min.js'));
  assert.deepEqual(fromNetwork, ['./public/pdf/offer-model-pdf.js']);
  assert.equal(await app.window.makeOfferPdf(app.read('currentOffer()')), generated);
});
