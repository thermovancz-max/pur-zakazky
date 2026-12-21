'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const storageApi = require('../js/storage.js');
const { KEYS } = storageApi;
const { create } = require('../js/workspace-sync.js');
const { randomUUID } = require('node:crypto');

const settings = (label) => ({ version: 1, rates: { supplier: label } });
const draft = (label, id = 'shared-test') => ({ version: 1, id, job: { customer: label }, rates: {},
  meta: { id, seriesId: id, baseQuoteId: null, archived: false,
    createdAt: '2026-12-21T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z' } });
const quote = (id, name = id) => ({
  id,
  savedAt: '2027-01-21T11:00:00.000Z',
  state: { job: { customer: name }, rates: {} },
  quote: { price: 799 },
});

function publishedQuote(id, name = id) {
  const raw = quote(id, name), normalized = storageApi.readArchive({ getItem: () => JSON.stringify([raw]) })[0];
  return { ...raw, seriesId: normalized.seriesId, revision: normalized.revision,
    baseQuoteId: normalized.baseQuoteId, versionId: normalized.versionId };
}

function localStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    read: (key) => key === 'draft' ? JSON.parse(values.get(KEYS.drafts) ?? '[]').find(record => record.id === 'shared-test') || null
      : JSON.parse(values.get(KEYS[key]) ?? 'null'),
    write(name, value) {
      if (name === 'draft') {
        const drafts = JSON.parse(values.get(KEYS.drafts) ?? '[]').filter(record => record.id !== value.id);
        drafts.push(value); this.setItem(KEYS.drafts, JSON.stringify(drafts)); return;
      }
      this.setItem(KEYS[name], JSON.stringify(value));
    },
  };
}

function fakeWorkspace() {
  const data = new Map();
  const receipts = new Map();
  const posts = [];
  const server = {
    online: true,
    loseReply: false,
    rejectWrite: false,
    beforeResponse: null,
    posts,
    read: (key) => data.get(key),
    remote(key, value) {
      const current = data.get(key);
      data.set(key, { key, version: (current?.version || 0) + 1, value });
    },
    async fetch(input, options) {
      assert.equal(input, '/api/workspace');
      assert.equal(options.credentials, 'same-origin');
      if (!server.online) throw Error('offline');
      if (options.method !== 'POST') {
        const payload = JSON.stringify({ items: Array.from(data.values()) });
        if (server.beforeResponse) await server.beforeResponse();
        return new Response(payload, { headers: { 'Content-Type': 'application/json' } });
      }
      const payload = JSON.parse(options.body);
      const { changes, requestId } = payload;
      posts.push(payload);
      assert.match(requestId, /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
      assert.ok(changes.length <= 250);
      assert.ok(Buffer.byteLength(options.body) <= 8 * 1024 * 1024);
      if (server.rejectWrite) {
        server.rejectWrite = false;
        throw Error('interrupted before write');
      }
      if (receipts.has(requestId)) return Response.json(receipts.get(requestId));
      if (changes.some(({ key, expectedVersion }) => (data.get(key)?.version || 0) !== expectedVersion))
        return Response.json({ error: 'CONFLICT' }, { status: 409 });
      const versions = {};
      for (const { key, value } of changes) {
        server.remote(key, value);
        versions[key] = data.get(key).version;
      }
      const reply = { versions };
      receipts.set(requestId, reply);
      if (server.loseReply) {
        server.loseReply = false;
        throw Error('response lost after write');
      }
      return Response.json(reply);
    },
  };
  return server;
}

function instance(storage, server, options = {}) {
  let restored = 0;
  let status;
  const sync = create({
    storage,
    fetchImpl: server.fetch.bind(server),
    onStatus: (value) => {
      status = value;
    },
    onRestore: () => {
      restored += 1;
    },
    debounceMs: 1,
    ...options,
  });
  return { sync, status: () => status, restored: () => restored };
}

test('startup defaults for the same selected draft yield to cloud while unrelated keys are ignored', async () => {
  const server = fakeWorkspace();
  server.remote('settings', settings('Firemní'));
  server.remote('draft:shared-test', draft('Firemní draft'));
  server.remote('quote:one', quote('one'));
  server.remote('unrelated-key', { secret: 'example' });
  const a = localStorage({ customKey: 'kept' });
  const first = instance(a, server);
  a.write('settings', settings('Startup'));
  a.write('draft', draft('Startup draft'));
  await first.sync.start();
  assert.deepEqual(a.read('settings'), settings('Firemní'));
  assert.deepEqual(a.read('draft'), draft('Firemní draft'));
  assert.deepEqual(a.read('archive'), [quote('one')]);
  assert.equal(first.restored(), 1);
  assert.equal(a.getItem('customKey'), 'kept');
  assert.equal(a.getItem('unrelated-key'), null);
  assert.equal(first.sync.quoteState('one'), 'saved');
  assert.equal(first.sync.quoteState('anything-else'), 'unknown');
  assert.equal(server.posts.length, 0);
});

test('first local records publish to empty cloud and deleted quotes restore as tombstones', async () => {
  const server = fakeWorkspace();
  const a = localStorage();
  a.write('settings', settings('Sazby'));
  a.write('draft', draft('Neuložená nabídka'));
  a.write('archive', [quote('one'), quote('two')]);
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(first.sync.quoteState('one'), 'saved');
  assert.deepEqual(
    server.posts[0].changes.map((change) => change.key),
    ['draft:shared-test', 'quote:one', 'quote:two', 'settings']
  );
  a.write('archive', [quote('two')]);
  await first.sync.flush();
  assert.deepEqual(server.read('quote:one'), { key: 'quote:one', version: 2, value: null });

  const b = localStorage();
  const second = instance(b, server);
  await second.sync.start();
  assert.deepEqual(b.read('draft'), a.read('draft'));
  assert.deepEqual(b.read('archive'), [publishedQuote('two')]);

  // A stale local copy that never observed the previous version must not resurrect the deleted offer.
  const untracked = localStorage();
  untracked.write('archive', [quote('one')]);
  const third = instance(untracked, server);
  await third.sync.start();
  assert.equal(third.status().conflict, true);
  assert.equal(third.sync.quoteState('one'), 'conflict');
  assert.equal(server.read('quote:one').value, null);
  assert.deepEqual(untracked.read('archive'), [publishedQuote('one'), publishedQuote('two')]);
});

test('startup defaults stay recognizable after an offline restart and migrated local records are protected', async () => {
  const server = fakeWorkspace();
  server.remote('settings', settings('Firemní'));
  const a = localStorage();
  const initial = instance(a, server);
  a.write('settings', settings('Startup'));
  server.online = false;
  await initial.sync.start();
  assert.equal(initial.status().error, true);
  server.online = true;
  const restart = instance(a, server);
  await restart.sync.start();
  assert.deepEqual(a.read('settings'), settings('Firemní'));
  assert.equal(server.posts.length, 0);

  const localMigration = localStorage();
  const migrated = instance(localMigration, server);
  localMigration.write('settings', settings('Přeneseno z legacy'));
  await migrated.sync.start({ preserveInitial: true });
  assert.equal(migrated.status().conflict, true);
  assert.deepEqual(localMigration.read('settings'), settings('Přeneseno z legacy'));
});

test('opening a first empty workspace does not publish an untouched form', async () => {
  const server = fakeWorkspace();
  const a = localStorage();
  const first = instance(a, server);
  a.write('settings', settings('Výchozí'));
  a.write('draft', draft(''));
  await first.sync.start();
  assert.equal(server.posts.length, 0);
  a.write('draft', draft('První zákazník'));
  await first.sync.flush();
  assert.deepEqual(
    server.posts[0].changes.map((change) => change.key),
    ['draft:shared-test']
  );
  assert.equal(server.read('settings'), undefined);
  a.write('settings', settings('Upravené sazby'));
  await first.sync.flush();
  assert.deepEqual(server.read('settings').value, settings('Upravené sazby'));
});

test('both sides changing the draft preserves local edits until explicit confirmation against the current conflict', async () => {
  const server = fakeWorkspace();
  server.remote('draft:shared-test', draft('Základ'));
  const a = localStorage();
  const first = instance(a, server);
  await first.sync.start();
  a.write('draft', draft('Místní změna'));
  server.remote('draft:shared-test', draft('Firemní změna'));
  await first.sync.flush();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(a.read('draft'), draft('Místní změna'));
  assert.deepEqual(server.read('draft:shared-test').value, draft('Firemní změna'));
  assert.equal(server.posts.length, 0);

  server.remote('draft:shared-test', draft('Mezitím ještě novější'));
  await first.sync.useRemote();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(a.read('draft'), draft('Místní změna'));
  await first.sync.useRemote();
  assert.equal(first.status().conflict, false);
  assert.deepEqual(a.read('draft'), draft('Mezitím ještě novější'));
});

test('draft conflict permits independent quotes and allows deliberate use of the local version', async () => {
  const server = fakeWorkspace();
  server.remote('draft:shared-test', draft('Základ'));
  const a = localStorage();
  const first = instance(a, server);
  await first.sync.start();
  a.write('draft', draft('Místní změna'));
  a.write('archive', [quote('local')]);
  server.remote('draft:shared-test', draft('Firemní změna'));
  server.remote('quote:remote', quote('remote'));
  await first.sync.flush();
  assert.equal(first.status().conflict, true);
  assert.equal(first.sync.quoteState('local'), 'saved');
  assert.equal(first.sync.quoteState('remote'), 'saved');
  assert.deepEqual(a.read('archive'), [publishedQuote('local'), quote('remote')]);
  assert.deepEqual(
    server.posts[0].changes.map((change) => change.key),
    ['quote:local']
  );
  assert.deepEqual(server.read('quote:local').value, publishedQuote('local'));
  a.write('draft', draft('Upraveno po zobrazení konfliktu'));
  await first.sync.useLocal();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(server.read('draft:shared-test').value, draft('Firemní změna'));
  await first.sync.useLocal();
  assert.equal(first.status().conflict, false);
  assert.deepEqual(server.read('draft:shared-test').value, draft('Upraveno po zobrazení konfliktu'));
});

test('retries reuse the request ID before write and recover an acknowledged version after a lost response and restart', async () => {
  const server = fakeWorkspace();
  const a = localStorage();
  a.write('draft', draft('První'));
  const first = instance(a, server);
  server.rejectWrite = true;
  await first.sync.start();
  assert.equal(first.status().error, true);
  assert.deepEqual(a.read('draft'), draft('První'));
  assert.equal(server.read('draft:shared-test'), undefined);
  server.loseReply = true;
  await first.sync.flush();
  assert.equal(first.status().error, true);
  assert.equal(server.posts[0].requestId, server.posts[1].requestId);
  assert.deepEqual(server.read('draft:shared-test').value, draft('První'));
  a.write('draft', draft('Druhá'));
  const restart = instance(a, server);
  await restart.sync.start();
  assert.equal(restart.status().error, false);
  assert.deepEqual(server.read('draft:shared-test'), { key: 'draft:shared-test', version: 2, value: draft('Druhá') });
  assert.deepEqual(a.read('draft'), draft('Druhá'));
  assert.equal(server.posts[2].changes[0].expectedVersion, 1);
});

test('another tab editing while cloud reads leaves the edits intact and prevents overwriting the cloud', async () => {
  const server = fakeWorkspace();
  server.remote('draft:shared-test', draft('Základ'));
  const a = localStorage();
  const first = instance(a, server);
  await first.sync.start();
  server.remote('draft:shared-test', draft('Změněno v cloudu'));
  server.beforeResponse = () => a.write('draft', draft('Změna v jiné kartě'));
  await first.sync.flush();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(a.read('draft'), draft('Změna v jiné kartě'));
  assert.deepEqual(server.read('draft:shared-test').value, draft('Změněno v cloudu'));
  assert.equal(server.posts.length, 0);
});

test('recovery rolls back earlier writes if an updated setting no longer fits in local storage', async () => {
  const server = fakeWorkspace();
  server.remote('settings', settings('Firemní'));
  server.remote('draft:shared-test', draft('Firemní draft'));
  const a = localStorage();
  const first = instance(a, server);
  a.write('settings', settings('Startup'));
  a.write('draft', draft('Startup draft'));
  const store = a.setItem;
  a.setItem = (key, value) => {
    if (key === KEYS.settings && value === JSON.stringify(settings('Firemní'))) throw Error('quota');
    store(key, value);
  };
  await first.sync.start();
  assert.equal(first.restored(), 0);
  assert.equal(first.status().error, true);
  assert.deepEqual(a.read('settings'), settings('Startup'));
  assert.deepEqual(a.read('draft'), draft('Startup draft'));
});

test('bulk migration splits both record and request limits without losing later offers', async () => {
  const server = fakeWorkspace();
  const a = localStorage();
  const base = Array.from({ length: 252 }, (_, i) => quote('record-' + i.toString().padStart(3, '0')));
  const large = Array.from({ length: 4 }, (_, i) => quote('large-' + i, 'ž'.repeat(1250000)));
  a.write('archive', [...base, ...large]);
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(first.status().error, false);
  assert.equal(first.sync.quoteState('record-251'), 'saved');
  assert.ok(server.posts.length >= 3);
  assert.equal(server.posts.flatMap((post) => post.changes).length, base.length + large.length);
  assert.equal(server.read('quote:record-251').value.quote.price, 799);
  assert.equal(server.read('quote:large-3').value.state.job.customer.length, 1250000);
});

test('a missing local quote PDF leaves that quote pending and does not block the rest of the evidence', async () => {
  const server = fakeWorkspace();
  const a = localStorage();
  const localQuote = { ...quote('offer'), pdf: { id: randomUUID(), name: 'nabidka.pdf', size: 30 } };
  a.write('archive', [localQuote, quote('legacy')]);
  a.write('draft', draft('Místní zákazník'));
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(first.status().error, true);
  assert.equal(first.status().pending, true);
  assert.equal(first.sync.quoteState('offer'), 'pending');
  assert.equal(first.sync.quoteState('legacy'), 'saved');
  assert.deepEqual(server.read('draft:shared-test').value, draft('Místní zákazník'));
  assert.deepEqual(a.read('archive'), [localQuote, quote('legacy')]);
});

test('automatic sync observes meaningful local changes after startup without exposing unrelated storage', async () => {
  const a = localStorage({ [KEYS.legacy]: '{"unrelated":"example"}' });
  const server = fakeWorkspace();
  let resolve;
  const uploaded = new Promise((done) => {
    resolve = done;
  });
  const sync = create({
    storage: a,
    fetchImpl: server.fetch.bind(server),
    onStatus: ({ message }) => {
      if (message === 'Uloženo do firemní evidence') resolve();
    },
    debounceMs: 0,
  });
  await sync.start();
  a.write('draft', draft('Vyplněná nabídka'));
  sync.changed();
  await uploaded;
  assert.deepEqual(server.posts[0].changes, [
    { key: 'draft:shared-test', expectedVersion: 0, value: draft('Vyplněná nabídka') },
  ]);
});

test('colleagues work on independent draft IDs and remote changes never select another active draft', async () => {
  const server = fakeWorkspace();
  server.remote('settings', settings('Firemní sazby'));
  const a = localStorage(), b = localStorage();
  a.write('drafts', [draft('Zákazník A', 'concept-a')]);
  b.write('drafts', [draft('Zákazník B', 'concept-b')]);
  a.setItem(KEYS.activeDraft, 'concept-a');
  b.setItem(KEYS.activeDraft, 'concept-b');
  const first = instance(a, server), second = instance(b, server);
  await first.sync.start();
  await second.sync.start();
  await first.sync.flush();
  assert.equal(first.status().conflict, false);
  assert.equal(second.status().conflict, false);
  assert.equal(first.sync.draftState('concept-a'), 'saved');
  assert.equal(second.sync.draftState('concept-b'), 'saved');
  assert.equal(a.getItem(KEYS.activeDraft), 'concept-a');
  assert.equal(b.getItem(KEYS.activeDraft), 'concept-b');
  assert.deepEqual(new Set(a.read('drafts').map(record => record.id)), new Set(['concept-a', 'concept-b']));
  const draftsA = a.read('drafts');
  draftsA.find(record => record.id === 'concept-a').job.customer = 'Změna A';
  a.write('drafts', draftsA);
  const draftsB = b.read('drafts');
  draftsB.find(record => record.id === 'concept-b').job.customer = 'Změna B';
  b.write('drafts', draftsB);
  await Promise.all([first.sync.flush(), second.sync.flush()]);
  await first.sync.flush();
  await second.sync.flush();
  assert.equal(server.read('draft:concept-a').value.job.customer, 'Změna A');
  assert.equal(server.read('draft:concept-b').value.job.customer, 'Změna B');
  assert.equal(first.status().conflict, false);
  assert.equal(second.status().conflict, false);
  assert.equal(a.getItem(KEYS.activeDraft), 'concept-a');
  assert.equal(b.getItem(KEYS.activeDraft), 'concept-b');
  assert.equal(server.read('draft'), undefined, 'New clients never write the legacy singleton');
  assert.deepEqual(server.read('settings').value, settings('Firemní sazby'));
});

test('legacy shared draft is preserved once as a selectable concept, without overriding active work or legacy source', async () => {
  const server = fakeWorkspace();
  const legacy = { version: 1, job: { customer: 'Původní společný zákazník' },
    customerAres: { ico: '12345678', fields: { customer: 'Původní společný zákazník' } } };
  server.remote('draft', legacy);
  server.remote('settings', settings('Původní společné sazby'));
  const a = localStorage();
  a.write('drafts', [draft('Můj zákazník', 'mine')]);
  a.setItem(KEYS.activeDraft, 'mine');
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(first.status().error, false);
  assert.deepEqual(server.read('draft'), { key: 'draft', version: 1, value: legacy });
  assert.equal(a.getItem(KEYS.activeDraft), 'mine');
  assert.equal(a.read('drafts').find(record => record.id === 'mine').job.customer, 'Můj zákazník');
  const imported = a.read('drafts').find(record => record.id === 'legacy-shared');
  assert.deepEqual(imported.job, legacy.job);
  assert.deepEqual(imported.customerAres, legacy.customerAres);
  assert.deepEqual(imported.rates, settings('Původní společné sazby').rates);
  assert.equal(server.read('draft:legacy-shared').version, 1);
  await first.sync.flush();
  assert.equal(a.read('drafts').filter(record => record.id === 'legacy-shared').length, 1);
  assert.equal(server.read('draft:legacy-shared').version, 1);
  const b = localStorage();
  const second = instance(b, server);
  await second.sync.start();
  assert.equal(b.getItem(KEYS.activeDraft), null, 'A fresh device does not auto-open a colleague’s concept');
  assert.deepEqual(b.read('drafts').find(record => record.id === 'legacy-shared'), imported);
});

test('restoring remote sibling drafts preserves the active concept rate snapshot', async () => {
  const { DEFAULT } = require('../js/calculator.js');
  const a = localStorage();
  const loaded = storageApi.load(a, DEFAULT, '2026-12-21');
  loaded.state.job.customer = 'Můj klient';
  loaded.state.rates.crewCost += 111;
  assert.equal(loaded.save(loaded.state).ok, true);
  const chosen = loaded.state.draftMeta.id;
  const server = fakeWorkspace();
  server.remote('draft:colleague', draft('Kolega', 'colleague'));
  const companyRates = storageApi.readSettings(a, DEFAULT);
  companyRates.crewCost += 999;
  server.remote('settings', { version: 1, rates: companyRates });
  const first = instance(a, server);
  await first.sync.start();
  // Rates differ on first contact: their existing conflict mechanism is preserved.
  assert.equal(a.getItem(KEYS.activeDraft), chosen);
  const restored = storageApi.load(a, DEFAULT).state;
  assert.equal(restored.job.customer, 'Můj klient');
  assert.equal(restored.rates.crewCost, loaded.state.rates.crewCost);
  assert.ok(storageApi.listDrafts(a).some(item => item.id === 'colleague'));
});

test('deleted last concept cannot resurrect from the compatibility cache on reload or synchronization', async () => {
  const { DEFAULT } = require('../js/calculator.js');
  const a = localStorage(), server = fakeWorkspace();
  const loaded = storageApi.load(a, DEFAULT, '2026-12-21');
  loaded.state.job.customer = 'Odstraněný koncept';
  assert.equal(loaded.save(loaded.state).ok, true);
  const id = loaded.state.draftMeta.id;
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(server.read('draft:' + id).value.job.customer, 'Odstraněný koncept');
  server.remote('draft:' + id, null);
  await first.sync.flush();
  assert.deepEqual(a.read('drafts'), []);
  assert.match(a.getItem(KEYS.draft), /Odstraněný koncept/, 'Legacy cache may remain for recovery but is no longer authoritative');
  const reloaded = storageApi.load(a, DEFAULT, '2026-12-21');
  assert.notEqual(reloaded.state.draftMeta.id, id);
  assert.notEqual(reloaded.state.job.customer, 'Odstraněný koncept');
  assert.equal(reloaded.save(reloaded.state).ok, true);
  await first.sync.flush();
  assert.equal(server.read('draft:' + id).value, null);
  assert.ok(!storageApi.listDrafts(a, { includeArchived: true }).some(record => record.id === id));
});

test('archived concepts stay archived after cloud restore and are not silently recreated by an unchanged open tab', async () => {
  const { DEFAULT } = require('../js/calculator.js');
  const a = localStorage(), server = fakeWorkspace();
  const loaded = storageApi.load(a, DEFAULT, '2026-12-21');
  loaded.state.job.customer = 'Dokončený koncept';
  assert.equal(loaded.save(loaded.state).ok, true);
  const id = loaded.state.draftMeta.id, first = instance(a, server);
  await first.sync.start();
  const archived = structuredClone(server.read('draft:' + id).value);
  archived.meta.archived = true;
  server.remote('draft:' + id, archived);
  await first.sync.flush();
  assert.equal(storageApi.listDrafts(a).length, 0);
  assert.equal(loaded.save(loaded.state).ok, true);
  await first.sync.flush();
  assert.equal(storageApi.listDrafts(a).length, 0);
  assert.equal(server.read('draft:' + id).value.meta.archived, true);
});

test('corrupt local concept collection is never overwritten by cloud recovery', async () => {
  const a = localStorage(), server = fakeWorkspace();
  server.remote('draft:remote', draft('Vzdálený klient', 'remote'));
  a.setItem(KEYS.drafts, '{broken original collection');
  a.setItem(KEYS.activeDraft, 'my-unreadable-draft');
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(first.status().error, true);
  assert.equal(a.getItem(KEYS.drafts), '{broken original collection');
  assert.equal(a.getItem(KEYS.activeDraft), 'my-unreadable-draft');
  assert.equal(server.posts.length, 0);
});


test('numbering and attachment 409 errors preserve their code and do not retry an identical workspace write', async t => {
  for (const code of ['OFFER_NUMBER_CONFLICT', 'OFFER_NUMBER_MISMATCH', 'MISSING_FILE', 'IDEMPOTENCY_CONFLICT']) {
    await t.test(code, async () => {
      const a = localStorage(), server = fakeWorkspace();
      const original = { ...draft('Původní klient'), job: { customer: 'Původní klient', number: 'N0001' } };
      a.write('draft', original);
      server.remote('settings', settings('Firemní sazby'));
      let posts = 0;
      const first = instance(a, server, {
        fetchImpl: async (url, options) => {
          if (options.method === 'POST') {
            posts++;
            return Response.json({ error: code, message: 'Konkrétní příčina: ' + code }, { status: 409 });
          }
          return server.fetch(url, options);
        },
      });
      await first.sync.start();
      assert.equal(posts, 1, 'A domain error is not an optimistic version race');
      assert.equal(first.status().code, code);
      assert.equal(first.status().message, 'Konkrétní příčina: ' + code);
      assert.equal(first.status().error, true);
      assert.equal(first.status().pending, true);
      assert.equal(first.status().conflict, false);
      assert.equal(first.status().bootstrapReady, true, 'Number correction is available after the initial company read');
      assert.equal(first.restored(), 1);
      assert.deepEqual(a.read('settings'), settings('Firemní sazby'));
      assert.deepEqual(a.read('draft'), original, 'The rejected record remains available for correction');
      assert.equal(first.sync.draftState('shared-test'), 'pending');
    });
  }
});

test('bootstrap readiness is not reported before a successful remote read and applied restoration', async () => {
  const a = localStorage(), server = fakeWorkspace(), statuses = [];
  server.online = false;
  server.remote('settings', settings('Firemní sazby'));
  let restored = false;
  const sync = create({ storage: a, fetchImpl: server.fetch.bind(server),
    onRestore() { restored = true; },
    onStatus(detail) {
      if (detail.bootstrapReady) assert.equal(restored, true);
      statuses.push(detail);
    },
  });
  await sync.start();
  assert.equal(statuses.at(-1).error, true);
  assert.ok(statuses.every(detail => detail.bootstrapReady === false));
  server.online = true;
  await sync.flush();
  assert.equal(statuses.at(-1).bootstrapReady, true);
  assert.equal(statuses.at(-1).error, false);
  assert.deepEqual(a.read('settings'), settings('Firemní sazby'));
});

test('a genuine workspace version 409 still re-reads the competing version and preserves local work', async () => {
  const a = localStorage(), server = fakeWorkspace();
  a.write('draft', draft('Místní změna'));
  let reads = 0;
  server.beforeResponse = () => {
    reads++;
    if (reads === 1) server.remote('draft:shared-test', draft('Souběžná firemní změna'));
  };
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(server.posts.length, 1);
  assert.equal(reads, 2);
  assert.equal(first.status().conflict, true);
  assert.equal(first.status().code, undefined);
  assert.deepEqual(a.read('draft'), draft('Místní změna'));
  assert.deepEqual(server.read('draft:shared-test').value, draft('Souběžná firemní změna'));
});


test('synchronized remote draft and quote numbers survive later tombstones in the local high-water counter', async () => {
  const server = fakeWorkspace(), a = localStorage();
  a.write('offerNumber', { version: 1, last: 1 });
  const remoteDraft = draft('Koncept'); remoteDraft.job.number = 'N0012';
  const remoteQuote = publishedQuote('numbered'); remoteQuote.state.job.number = 'N0020';
  server.remote('draft:shared-test', remoteDraft); server.remote('quote:numbered', remoteQuote);
  const first = instance(a, server);
  await first.sync.start();
  assert.equal(storageApi.readOfferNumbering(a).last, 20);
  assert.deepEqual(a.read('draft'), remoteDraft);
  assert.deepEqual(a.read('archive'), [remoteQuote]);
  server.remote('draft:shared-test', null); server.remote('quote:numbered', null);
  await first.sync.flush();
  assert.deepEqual(a.read('drafts'), []); assert.deepEqual(a.read('archive'), []);
  assert.equal(storageApi.readOfferNumbering(a).last, 20);
});

test('number preservation and restored records roll back together when either write exceeds quota', async () => {
  for (const blocked of [KEYS.offerNumber, KEYS.archive]) {
    const server = fakeWorkspace(), a = localStorage();
    a.write('offerNumber', { version: 1, last: 1 });
    const remoteQuote = publishedQuote('numbered'); remoteQuote.state.job.number = 'N0002';
    server.remote('quote:numbered', remoteQuote);
    const write = a.setItem; let failed = false;
    a.setItem = (key, value) => {
      if (key === blocked && !failed) { failed = true; throw Error('quota'); }
      write(key, value);
    };
    const first = instance(a, server);
    await first.sync.start();
    assert.equal(first.status().error, true);
    assert.equal(first.status().pending, true);
    assert.equal(first.restored(), 0);
    assert.equal(a.getItem(KEYS.archive), null);
    assert.equal(a.getItem('pur-kalkulacka-workspace-sync-v1'), null);
    assert.equal(storageApi.readOfferNumbering(a).last, 1);
    await first.sync.flush();
    assert.equal(first.status().error, false);
    assert.equal(storageApi.readOfferNumbering(a).last, 2);
    assert.deepEqual(a.read('archive'), [remoteQuote]);
  }
});

test('an older low counter is advanced before a remote tombstone removes its last local numbered source', async () => {
  const server = fakeWorkspace(), a = localStorage();
  const remoteQuote = publishedQuote('old-numbered'); remoteQuote.state.job.number = 'N0042';
  server.remote('quote:old-numbered', remoteQuote);
  const first = instance(a, server); await first.sync.start();
  // Model persisted metadata from an older app version, before high-water tracking on pull.
  a.write('offerNumber', { version: 1, last: 1 });
  server.remote('quote:old-numbered', null);
  await first.sync.flush();
  assert.deepEqual(a.read('archive'), []);
  assert.equal(storageApi.readOfferNumbering(a).last, 42);
});

test('a newer counter written by another tab during restore is retained while the sync retries its guarded write', async () => {
  const server = fakeWorkspace(), a = localStorage();
  a.write('offerNumber', { version: 1, last: 1 });
  const remoteQuote = publishedQuote('numbered'); remoteQuote.state.job.number = 'N0002';
  server.remote('quote:numbered', remoteQuote);
  const write = a.setItem; let changed = false;
  a.setItem = (key, value) => {
    write(key, value);
    if (key === KEYS.archive && !changed) {
      changed = true; write(KEYS.offerNumber, JSON.stringify({ version: 1, last: 9 }));
    }
  };
  const first = instance(a, server); await first.sync.start();
  assert.equal(first.status().error, false);
  assert.equal(first.restored(), 1);
  assert.equal(storageApi.readOfferNumbering(a).last, 9);
  assert.deepEqual(a.read('archive'), [remoteQuote]);
});
