'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const backup = require('../js/backup.js');
const storage = require('../js/storage.js');
const { DEFAULT } = require('../js/calculator.js');
const { appHarness } = require('./helpers/app-harness.cjs');

const copiesKey = 'pur-kalkulacka-backup-copies-v1';
const copyPrefix = id => 'pur-backup-copy:' + id + ':';
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) {
  const end = Date.now() + 2000;
  while (!predicate() && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 2));
  assert.ok(predicate(), 'UI operation did not reach its expected async boundary');
}

async function copiesHarness({ active = 'copy-a' } = {}) {
  const stored = new Map(), native = {
    get length() { return stored.size; }, key: index => [...stored.keys()][index] ?? null,
    getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, String(value)),
    removeItem: key => stored.delete(key),
  };
  const copies = [
    { id: null, label: 'Původní data', localOnly: false },
    { id: 'copy-a', label: 'Aktivní obnovená kopie', localOnly: true },
    { id: 'copy-b', label: 'Starší kopie <B>', localOnly: true },
  ];
  for (const [index, entry] of copies.entries()) {
    const store = backup.storage(native, { id: entry.id, staging: true });
    const loaded = storage.load(store, DEFAULT, '2026-12-21');
    Object.assign(loaded.state.job, { number: 'N' + String(index + 1).padStart(4, '0'), customer: entry.label, address: 'Krnov', distance: 0 });
    loaded.save(loaded.state);
    if (entry.id) native.setItem(copyPrefix(entry.id) + 'ready', '1');
  }
  native.setItem(copiesKey, JSON.stringify(copies));
  if (active) await backup.activate(active, { nativeStorage: native });

  const controls = { confirm: true, lockGate: null, failDatabase: null, afterDestroy: null };
  const prompts = [], prepared = [], destroyed = [], locks = [], reloaded = [], databases = new Map();
  let releases = 0;
  for (const entry of copies) for (const name of ['jobs', 'pdfs']) {
    const context = backup.context(native, { id: entry.id, staging: true });
    databases.set(context.databaseName(name), { originalContent: entry.label });
  }
  function provider(name, context) {
    const database = context.databaseName(name);
    return { baseName: name, name: database, async destroy() {
      assert.equal(context.staging, true);
      assert.ok(context.id, 'The UI must only supply an inactive restored-copy context');
      destroyed.push(database);
      if (controls.failDatabase === name) throw Error('Úložiště ' + name + ' blokuje jiné okno.');
      databases.delete(database);
      controls.afterDestroy?.(name);
    } };
  }
  const app = appHarness({}, {
    stored, modulesBeforeApp: ['backup'],
    confirm(message) { prompts.push(message); return controls.confirm; },
    reload() { reloaded.push(backup.context(native).id); },
    navigator: { locks: { async request(name, callback) {
      locks.push(name);
      if (controls.lockGate) await controls.lockGate.promise;
      return callback();
    } } },
    beforeScripts({ context, localStorage, window }) {
      Object.defineProperty(localStorage, 'length', { get: () => stored.size });
      localStorage.key = index => [...stored.keys()][index] ?? null;
      Object.assign(context, { crypto: webcrypto, TextEncoder, TextDecoder, structuredClone,
        PUROrders: { repository: (name, { context: selected }) => provider(name, selected) },
        PURWorkspaceSync: { quoteRepository: ({ context: selected }) => provider('pdfs', selected) },
      });
      window.purOrders = { async prepareBackup(options) {
        prepared.push({ requireSaved: options.requireSaved });
        return { repository: { baseName: 'jobs' }, currentRecord: null, release() { releases++; } };
      } };
    },
  });
  return { ...app, controls, prompts, prepared, destroyed, locks, reloaded, databases,
    releases: () => releases,
    remove: id => app.document.querySelector('[data-backup-remove="' + id + '"]'),
    open: id => app.document.querySelector('[data-backup-copy="' + (id || '') + '"]'),
    activeValues: () => [...stored].filter(([key]) => key.startsWith(copyPrefix(active))),
    originalValues: () => [...stored].filter(([key]) => Object.values(storage.KEYS).includes(key)),
  };
}

test('Settings exposes removal only for an inactive restored copy and cancellation changes nothing', async () => {
  const app = await copiesHarness();
  assert.equal(app.remove('copy-a'), null);
  assert.equal(app.remove(''), null);
  assert.ok(app.open(null), 'The original data can be reopened but not deleted');
  assert.ok(app.remove('copy-b'));
  assert.match(app.remove('copy-b').getAttribute('aria-label'), /Starší kopie <B>/);
  assert.equal(app.document.querySelector('#backupCopies B'), null, 'Copy labels remain escaped text');
  const before = [...app.stored];
  app.controls.confirm = false;
  await app.remove('copy-b').onclick();
  assert.equal(app.prompts.length, 1);
  assert.match(app.prompts[0], /Starší kopie <B>.*nabídek, zakázek a příloh/);
  assert.deepEqual([...app.stored], before);
  assert.deepEqual(app.prepared, []);
  assert.deepEqual(app.destroyed, []);
  assert.equal(app.reloaded.length, 0);
});

test('confirmed removal clears only the selected restored copy and preserves active and original data', async () => {
  const app = await copiesHarness(), active = app.activeValues(), original = app.originalValues();
  await app.remove('copy-b').onclick();
  assert.deepEqual(app.prepared, [{ requireSaved: false }]);
  assert.equal(app.releases(), 1);
  assert.deepEqual(app.locks, ['pur-backup-switch']);
  assert.deepEqual(app.destroyed, ['jobs-backup-copy-b', 'pdfs-backup-copy-b']);
  assert.equal([...app.stored.keys()].some(key => key.startsWith(copyPrefix('copy-b'))), false);
  assert.equal(backup.listCopies(app.localStorage).some(entry => entry.id === 'copy-b'), false);
  assert.deepEqual(app.activeValues(), active);
  assert.deepEqual(app.originalValues(), original);
  assert.ok(app.databases.has('jobs-backup-copy-a'));
  assert.ok(app.databases.has('pdfs'));
  assert.equal(app.remove('copy-b'), null);
  assert.match(app.document.getElementById('backupStatus').textContent, /byla odstraněna/);
  assert.equal(app.reloaded.length, 0);
});

test('removal remains usable after a failed local save and retries that unsaved form after space is freed', async () => {
  const app = await copiesHarness();
  const activeKey = backup.context(app.localStorage).key(storage.KEYS.drafts);
  const realSet = app.localStorage.setItem;
  let quota = true;
  app.localStorage.setItem = (key, value) => {
    if (quota && key === activeKey) throw Object.assign(Error('quota'), { name: 'QuotaExceededError' });
    return realSet(key, value);
  };
  app.input('job_customer', 'Neuložený aktuální zákazník');
  assert.equal(app.window.purDrafts.hasUnsavedLocal(), true);
  app.controls.afterDestroy = name => { if (name === 'pdfs') quota = false; };
  await app.remove('copy-b').onclick();
  assert.deepEqual(app.prepared, [{ requireSaved: false }]);
  assert.equal(app.read('j.customer'), 'Neuložený aktuální zákazník');
  assert.equal(app.window.purDrafts.hasUnsavedLocal(), false);
  assert.equal(storage.load(backup.storage(app.localStorage), DEFAULT).state.job.customer, 'Neuložený aktuální zákazník');
  assert.equal(app.reloaded.length, 0);
});

test('partial database removal is shown as retry-only and a successful retry removes the row', async () => {
  const app = await copiesHarness(), active = app.activeValues(), original = app.originalValues();
  app.controls.failDatabase = 'pdfs';
  await app.remove('copy-b').onclick();
  const pending = backup.listCopies(app.localStorage).find(entry => entry.id === 'copy-b');
  assert.equal(pending.deletionPending, true);
  assert.notEqual(app.stored.get(copyPrefix('copy-b') + 'ready'), '1', 'a partially removed copy is unavailable');
  assert.equal(app.open('copy-b'), null);
  assert.match(app.remove('copy-b').textContent, /Opakovat odstranění/);
  assert.match(app.remove('copy-b').closest('.backupCopy').textContent, /Odstranění nedokončeno/);
  assert.match(app.document.getElementById('backupStatus').textContent, /Odstranění kopie není dokončené/);
  assert.deepEqual(app.activeValues(), active);
  assert.deepEqual(app.originalValues(), original);
  assert.equal(app.read('backupBusy'), false);
  assert.equal(app.remove('copy-b').disabled, false);
  app.controls.failDatabase = null;
  await app.remove('copy-b').onclick();
  assert.equal(app.remove('copy-b'), null);
  assert.equal(app.releases(), 2);
  assert.deepEqual(app.destroyed, ['jobs-backup-copy-b', 'pdfs-backup-copy-b', 'jobs-backup-copy-b', 'pdfs-backup-copy-b']);
  assert.deepEqual(app.activeValues(), active);
  assert.deepEqual(app.originalValues(), original);
});

test('opening another copy waits for activation to finish before reload and preserves the current form first', async () => {
  const app = await copiesHarness({ active: null });
  app.input('job_customer', 'Aktuální uložený zákazník');
  app.controls.lockGate = defer();
  const opening = app.open('copy-b').onclick();
  await until(() => app.locks.length === 1);
  assert.deepEqual(app.prepared, [{ requireSaved: true }]);
  assert.equal(backup.context(app.localStorage).id, null);
  assert.deepEqual(app.reloaded, []);
  app.controls.lockGate.resolve();
  await opening;
  assert.deepEqual(app.reloaded, ['copy-b']);
  assert.equal(backup.context(app.localStorage).id, 'copy-b');
  assert.equal(app.releases(), 1);
  assert.equal(storage.load(backup.storage(app.localStorage, { id: null, staging: true }), DEFAULT).state.job.customer, 'Aktuální uložený zákazník');
});
