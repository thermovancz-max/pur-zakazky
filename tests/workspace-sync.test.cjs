'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { KEYS } = require('../js/storage.js');
const { create } = require('../js/workspace-sync.js');
const { randomUUID } = require('node:crypto');

const settings = (label) => ({ version: 1, rates: { supplier: label } });
const draft = (label) => ({ version: 1, job: { customer: label } });
const quote = (id, name = id) => ({
  id,
  savedAt: '2027-01-21T11:00:00.000Z',
  state: { job: { customer: name }, rates: {} },
  quote: { price: 799 },
});

function localStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    read: (key) => JSON.parse(values.get(KEYS[key]) ?? 'null'),
    write(name, value) {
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

test('fresh startup defaults yield to cloud data and the three approved records are restored', async () => {
  const server = fakeWorkspace();
  server.remote('settings', settings('Firemní'));
  server.remote('draft', draft('Firemní draft'));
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
    ['draft', 'quote:one', 'quote:two', 'settings']
  );
  a.write('archive', [quote('two')]);
  await first.sync.flush();
  assert.deepEqual(server.read('quote:one'), { key: 'quote:one', version: 2, value: null });

  const b = localStorage();
  const second = instance(b, server);
  await second.sync.start();
  assert.deepEqual(b.read('draft'), a.read('draft'));
  assert.deepEqual(b.read('archive'), [quote('two')]);

  // A stale local copy that never observed the previous version must not resurrect the deleted offer.
  const untracked = localStorage();
  untracked.write('archive', [quote('one')]);
  const third = instance(untracked, server);
  await third.sync.start();
  assert.equal(third.status().conflict, true);
  assert.equal(third.sync.quoteState('one'), 'conflict');
  assert.equal(server.read('quote:one').value, null);
  assert.deepEqual(untracked.read('archive'), [quote('one'), quote('two')]);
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
    ['draft']
  );
  assert.equal(server.read('settings'), undefined);
  a.write('settings', settings('Upravené sazby'));
  await first.sync.flush();
  assert.deepEqual(server.read('settings').value, settings('Upravené sazby'));
});

test('both sides changing the draft preserves local edits until explicit confirmation against the current conflict', async () => {
  const server = fakeWorkspace();
  server.remote('draft', draft('Základ'));
  const a = localStorage();
  const first = instance(a, server);
  await first.sync.start();
  a.write('draft', draft('Místní změna'));
  server.remote('draft', draft('Firemní změna'));
  await first.sync.flush();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(a.read('draft'), draft('Místní změna'));
  assert.deepEqual(server.read('draft').value, draft('Firemní změna'));
  assert.equal(server.posts.length, 0);

  server.remote('draft', draft('Mezitím ještě novější'));
  await first.sync.useRemote();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(a.read('draft'), draft('Místní změna'));
  await first.sync.useRemote();
  assert.equal(first.status().conflict, false);
  assert.deepEqual(a.read('draft'), draft('Mezitím ještě novější'));
});

test('draft conflict permits independent quotes and allows deliberate use of the local version', async () => {
  const server = fakeWorkspace();
  server.remote('draft', draft('Základ'));
  const a = localStorage();
  const first = instance(a, server);
  await first.sync.start();
  a.write('draft', draft('Místní změna'));
  a.write('archive', [quote('local')]);
  server.remote('draft', draft('Firemní změna'));
  server.remote('quote:remote', quote('remote'));
  await first.sync.flush();
  assert.equal(first.status().conflict, true);
  assert.equal(first.sync.quoteState('local'), 'saved');
  assert.equal(first.sync.quoteState('remote'), 'saved');
  assert.deepEqual(a.read('archive'), [quote('local'), quote('remote')]);
  assert.deepEqual(
    server.posts[0].changes.map((change) => change.key),
    ['quote:local']
  );
  assert.deepEqual(server.read('quote:local').value, quote('local'));
  a.write('draft', draft('Upraveno po zobrazení konfliktu'));
  await first.sync.useLocal();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(server.read('draft').value, draft('Firemní změna'));
  await first.sync.useLocal();
  assert.equal(first.status().conflict, false);
  assert.deepEqual(server.read('draft').value, draft('Upraveno po zobrazení konfliktu'));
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
  assert.equal(server.read('draft'), undefined);
  server.loseReply = true;
  await first.sync.flush();
  assert.equal(first.status().error, true);
  assert.equal(server.posts[0].requestId, server.posts[1].requestId);
  assert.deepEqual(server.read('draft').value, draft('První'));
  a.write('draft', draft('Druhá'));
  const restart = instance(a, server);
  await restart.sync.start();
  assert.equal(restart.status().error, false);
  assert.deepEqual(server.read('draft'), { key: 'draft', version: 2, value: draft('Druhá') });
  assert.deepEqual(a.read('draft'), draft('Druhá'));
  assert.equal(server.posts[2].changes[0].expectedVersion, 1);
});

test('another tab editing while cloud reads leaves the edits intact and prevents overwriting the cloud', async () => {
  const server = fakeWorkspace();
  server.remote('draft', draft('Základ'));
  const a = localStorage();
  const first = instance(a, server);
  await first.sync.start();
  server.remote('draft', draft('Změněno v cloudu'));
  server.beforeResponse = () => a.write('draft', draft('Změna v jiné kartě'));
  await first.sync.flush();
  assert.equal(first.status().conflict, true);
  assert.deepEqual(a.read('draft'), draft('Změna v jiné kartě'));
  assert.deepEqual(server.read('draft').value, draft('Změněno v cloudu'));
  assert.equal(server.posts.length, 0);
});

test('recovery rolls back earlier writes if an updated setting no longer fits in local storage', async () => {
  const server = fakeWorkspace();
  server.remote('settings', settings('Firemní'));
  server.remote('draft', draft('Firemní draft'));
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
  assert.deepEqual(server.read('draft').value, draft('Místní zákazník'));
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
    { key: 'draft', expectedVersion: 0, value: draft('Vyplněná nabídka') },
  ]);
});
