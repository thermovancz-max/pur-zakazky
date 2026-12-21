'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const numbering = require('../js/offer-numbers.js');
const storageApi = require('../js/storage.js');
const { DEFAULT } = require('../js/calculator.js');
const { appHarness } = require('./helpers/app-harness.cjs');
const copy = value => JSON.parse(JSON.stringify(value));
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise(resolve => setTimeout(resolve, 2));
async function until(predicate, message) {
  const end = Date.now() + 3000;
  while (!predicate() && Date.now() < end) await tick();
  assert.ok(predicate(), message || 'condition did not settle');
}
function memory(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { values, getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}
function server(first = 1) {
  const items = new Map(), numbers = new Map();
  let next = first;
  const api = { items, numbers, requests: [], posts: [], online: true, reserveGate: null, readGate: null,
    put(key, value) { items.set(key, { key, version: (items.get(key)?.version || 0) + 1, value: copy(value) }); },
    async fetch(url, options = {}) {
      if (!api.online) throw Error('offline');
      if (url === '/api/workspace/offer-number') {
        assert.equal(options.credentials, 'same-origin');
        assert.equal(options.headers['X-PUR-Context'], 'office');
        const request = JSON.parse(options.body); api.requests.push(request);
        if (api.reserveGate) await api.reserveGate.promise;
        const { seriesId, preferredNumber } = request;
        let value = numbers.get(seriesId);
        if (value && preferredNumber && numbering.canonical(value) !== numbering.canonical(preferredNumber))
          return Response.json({ error: 'OFFER_NUMBER_MISMATCH', message: 'Série už má jiné číslo.' }, { status: 409 });
        if (!value) {
          value = preferredNumber || 'N' + String(next++).padStart(4, '0');
          if ([...numbers.values()].some(other => numbering.canonical(other) === numbering.canonical(value)))
            return Response.json({ error: 'OFFER_NUMBER_CONFLICT', message: 'Toto číslo patří jiné nabídce.' }, { status: 409 });
          numbers.set(seriesId, value);
        }
        return Response.json({ seriesId, number: value });
      }
      assert.equal(url, '/api/workspace');
      if (options.method !== 'POST') {
        if (api.readGate) await api.readGate.promise;
        return Response.json({ items: [...items.values()] });
      }
      const request = JSON.parse(options.body); api.posts.push(request);
      if (request.changes.some(change => (items.get(change.key)?.version || 0) !== change.expectedVersion))
        return Response.json({ error: 'CONFLICT' }, { status: 409 });
      const versions = {};
      for (const change of request.changes) { api.put(change.key, change.value); versions[change.key] = items.get(change.key).version; }
      return Response.json({ versions });
    },
  };
  return api;
}
function sharedApp(remote, initial = {}, extra = {}) {
  const timers = new Set();
  const app = appHarness(initial, {
    fetch: remote.fetch.bind(remote), modulesBeforeApp: ['offer-numbers', 'workspace-sync'],
    ...extra,
    beforeScripts({ context, document, window, handlers, dom }) {
      document.documentElement.setAttribute('data-workspace', '');
      Object.assign(context, { crypto: webcrypto, TextEncoder, AbortSignal, Event: dom.Event, CustomEvent: dom.CustomEvent,
        setTimeout(callback, ms) { const timer = setTimeout(callback, ms); timers.add(timer); return timer; },
        clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); },
      });
      window.dispatchEvent = event => { for (const fn of handlers[event.type] || []) fn(event); return true; };
      context.addEventListener = window.addEventListener.bind(window);
      context.dispatchEvent = window.dispatchEvent;
    },
  });
  app.dispose = () => { for (const timer of timers) clearTimeout(timer); };
  return app;
}

test('shared reservation caches a series, preserves manual numbers and rejects a different owner', async () => {
  const remote = server(), local = memory(), api = numbering.create({ storage: local, fetchImpl: remote.fetch.bind(remote) });
  const first = await api.reserve('s-one');
  assert.equal(first.number, 'N0001');
  assert.equal(api.confirmed('s-one', 'N1'), true);
  assert.deepEqual(await api.reserve('s-one'), first);
  assert.equal(remote.requests.length, 1);
  assert.equal((await api.reserve('s-manual', { preferredNumber: 'CP-2026/7' })).number, 'CP-2026/7');
  await assert.rejects(api.reserve('s-other', { preferredNumber: 'N0001' }), { code: 'OFFER_NUMBER_CONFLICT' });
  assert.equal(api.confirmed('s-other', 'N0001'), false);
  assert.ok(!Object.values(storageApi.KEYS).includes(numbering.cacheKey), 'backups never copy server acknowledgements');
});

test('concurrent requests for the same series are combined and a lost response retries the durable reservation', async () => {
  const remote = server(), gate = defer(); remote.reserveGate = gate;
  const api = numbering.create({ storage: memory(), fetchImpl: remote.fetch.bind(remote) });
  const a = api.reserve('same'), b = api.reserve('same');
  assert.equal(remote.requests.length, 1); gate.resolve();
  assert.deepEqual(await a, await b);
  let lose = true;
  const retry = numbering.create({ storage: memory(), fetchImpl: async (...args) => {
    const reply = await remote.fetch(...args); if (lose) { lose = false; throw Error('lost response'); } return reply;
  } });
  await assert.rejects(retry.reserve('lost'), { code: 'OFFER_NUMBER_OFFLINE' });
  assert.equal((await retry.reserve('lost')).number, remote.numbers.get('lost'));
  assert.equal(remote.numbers.size, 2);
});

test('malformed reply, cache quota and inherited-property series IDs never produce a false confirmation', async () => {
  const local = memory();
  const invalid = numbering.create({ storage: local, fetchImpl: async () => Response.json({ seriesId: 'other', number: 'N0001' }) });
  await assert.rejects(invalid.reserve('a'), { code: 'OFFER_NUMBER_INVALID_RESPONSE' });
  assert.equal(invalid.number('a'), '');
  const remote = server(), api = numbering.create({ storage: local, fetchImpl: remote.fetch.bind(remote) });
  for (const id of ['constructor', '__proto__']) {
    const result = await api.reserve(id);
    assert.equal(typeof result.number, 'string');
    assert.equal(api.confirmed(id, result.number), true);
  }
  assert.equal(remote.requests.length, 2);
  const quota = numbering.create({ storage: { getItem: () => null, setItem() { throw Error('quota'); } }, fetchImpl: remote.fetch.bind(remote) });
  await assert.rejects(quota.reserve('quota'), { code: 'OFFER_NUMBER_CACHE' });
  assert.equal(quota.confirmed('quota', remote.numbers.get('quota')), false);
});

test('shared bootstrap adopts company rates before allocating a number and never publishes default rates', async t => {
  const remote = server(27);
  remote.put('settings', { version: 1, rates: { ...copy(DEFAULT.rates), crewCost: 12000 } });
  remote.readGate = defer(); remote.reserveGate = defer();
  const app = sharedApp(remote); t.after(app.dispose);
  assert.equal(app.read('j.number'), '');
  assert.equal(remote.requests.length, 0, 'reservation waits for the initial workspace read');
  remote.readGate.resolve();
  await until(() => remote.requests.length === 1, 'reservation started after sync');
  assert.equal(app.read('r.crewCost'), 12000);
  assert.equal(app.stored.has(storageApi.KEYS.offerNumber), false, 'no number is invented while reservation is pending');
  remote.reserveGate.resolve();
  await until(() => app.read('j.number') === 'N0027');
  await app.window.purCloud.flush();
  assert.equal(app.read('r.crewCost'), 12000);
  for (const batch of remote.posts) for (const change of batch.changes) {
    if (change.key === 'settings') assert.equal(change.value.rates.crewCost, 12000);
    if (change.key.startsWith('draft:') && change.value) assert.equal(change.value.rates.crewCost, 12000);
  }
  assert.equal(JSON.parse(app.stored.get(storageApi.KEYS.offerNumber)).last, 27, 'the local high-water mark records the actual server number for backup recovery');
  assert.equal(app.document.getElementById('job_number').readOnly, true);
});

test('late reservation for draft A does not assign its number to draft B and both can be reopened', async t => {
  const remote = server(); remote.reserveGate = defer();
  const app = sharedApp(remote); t.after(app.dispose);
  await until(() => remote.requests.length === 1);
  const firstId = app.read('state.draftMeta.id'), firstSeries = app.read('state.draftMeta.seriesId');
  assert.equal(await app.window.purDrafts.create(), true);
  const secondId = app.read('state.draftMeta.id'), secondSeries = app.read('state.draftMeta.seriesId');
  await until(() => remote.requests.length === 2);
  remote.reserveGate.resolve();
  await until(() => !!app.read('j.number'));
  assert.equal(app.read('state.draftMeta.id'), secondId);
  assert.equal(app.read('j.number'), remote.numbers.get(secondSeries));
  assert.notEqual(app.read('j.number'), remote.numbers.get(firstSeries));
  await app.window.purDrafts.open(firstId);
  await until(() => !!app.read('j.number'));
  assert.equal(app.read('j.number'), remote.numbers.get(firstSeries));
});

test('offline shared draft remains editable and is never issued with a locally invented number', async t => {
  const remote = server(); remote.online = false;
  const app = sharedApp(remote); t.after(app.dispose);
  await app.window.purCloud.flush();
  app.input('job_customer', 'Offline zákazník');
  app.input('job_address', 'Jeseník'); app.input('job_distance', 0);
  assert.equal(app.read('j.number'), '');
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  assert.equal(JSON.parse(app.stored.get(storageApi.KEYS.draft)).job.customer, 'Offline zákazník');
  remote.online = true; await app.window.purCloud.flush();
  await until(() => !!app.read('j.number'));
  assert.equal(app.document.getElementById('saveJob').disabled, false);
});

test('delayed publication confirms number before PDF and freezes matching customer, scope and calculation', async t => {
  const remote = server(), app = sharedApp(remote); t.after(app.dispose);
  await until(() => !!app.read('j.number'));
  for (const [field, value] of Object.entries({ customer: 'Původní zákazník', address: 'Krnov', distance: 42, area: 35 })) app.input('job_' + field, value);
  const before = JSON.parse(app.read('JSON.stringify(state)'));
  const oldPrice = app.read('calculate(j,r).price');
  const models = [];
  app.window.makeOfferPdf = async model => { models.push(copy(model)); return new Blob(['%PDF-frozen-original'], { type: 'application/pdf' }); };
  app.context.PURWorkspaceSync.saveQuotePdf = async file => ({ id: webcrypto.randomUUID(), name: file.name, size: file.size });
  remote.reserveGate = defer();
  const count = remote.requests.length;
  const publishing = app.document.getElementById('saveJob').onclick();
  await until(() => remote.requests.length > count);
  assert.equal(models.length, 0, 'no PDF is built before central confirmation');
  app.input('job_customer', 'Pozdější úprava'); app.input('job_area', 80);
  remote.reserveGate.resolve(); await publishing;
  const archive = storageApi.readArchive(app.localStorage);
  assert.equal(archive.length, 1);
  assert.equal(archive[0].state.job.customer, before.job.customer);
  assert.equal(archive[0].state.job.area, 35);
  assert.equal(archive[0].quote.price, oldPrice);
  assert.ok(JSON.stringify(models[0]).includes('Původní zákazník'));
  assert.ok(!JSON.stringify(models[0]).includes('Pozdější úprava'));
  assert.equal(app.read('j.customer'), 'Pozdější úprava');
  assert.equal(app.read('j.area'), 80);
  assert.equal(app.read('state.draftMeta.archived'), false);
});

test('standalone storage keeps local numbering while shared loads can explicitly defer allocation', () => {
  const local = memory(), shared = memory();
  assert.equal(storageApi.load(local, DEFAULT, '2026-12-21').state.job.number, 'N0001');
  const loaded = storageApi.load(shared, DEFAULT, '2026-12-21', { autoNumber: false });
  assert.equal(loaded.state.job.number, '');
  loaded.save(loaded.state);
  assert.equal(storageApi.openDraft(shared, loaded.state.draftMeta.id, DEFAULT, '2026-12-21', { autoNumber: false }).state.job.number, '');
  assert.equal(shared.getItem(storageApi.KEYS.offerNumber), null);
});


test('a rejected final number confirmation leaves no fixed PDF or archive and keeps the editable draft', async t => {
  const remote = server(), app = sharedApp(remote); t.after(app.dispose);
  await until(() => !!app.read('j.number'));
  for (const [field, value] of Object.entries({ customer: 'Zákazník při kolizi', address: 'Krnov', distance: 42 })) app.input('job_' + field, value);
  const series = app.read('state.draftMeta.seriesId'), original = app.read('j.number');
  remote.numbers.set(series, 'N9999');
  let pdfs = 0;
  app.window.makeOfferPdf = async () => { pdfs++; return new Blob(['%PDF-never'], { type: 'application/pdf' }); };
  await app.document.getElementById('saveJob').onclick();
  assert.equal(pdfs, 0);
  assert.equal(storageApi.readArchive(app.localStorage).length, 0);
  assert.equal(app.read('j.number'), original);
  assert.equal(app.read('j.customer'), 'Zákazník při kolizi');
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  const resolve = app.document.querySelector('[data-offer-number-resolve]');
  assert.ok(resolve, 'The failed final confirmation offers an explicit recovery for this unpublished draft');
  assert.match(resolve.textContent, /Převzít firemní číslo/);
});
