'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calculator = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function recordFixture() {
  const state = storage.defaults(calculator.DEFAULT);
  Object.assign(state.job, { number: 'N-BACKUP-01', date: '2026-12-21', customer: 'Zákazník zálohy',
    address: 'Jeseník', customerAddress: 'Jeseník', distance: 45 });
  const record = orders.create(orders.snapshot(state), '2026-12-21', 'backup-job');
  record.version = 1;
  record.updated = '2026-12-21T10:00:00.000Z';
  record.phase = 2;
  record.visit = { from: '2026-12-21', to: '2026-12-21', time: '08:00', team: 'Posádka 1' };
  record.evidence = { version: 1, localVersion: 1, documents: [] };
  return record;
}
function changeWorker(h, value) {
  const input = h.by('f-by');
  assert.ok(input, 'The actual job form is open');
  input.value = value;
  input.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
}
const nextTurn = () => new Promise(resolve => setImmediate(resolve));

// Control only the remote-save debounce; local commits, the UI and preparation
// use the real production promises and handlers in ordersHarness.
function debounceClock(h) {
  const timers = new Map(), created = [];
  const nativeSet = h.context.setTimeout, nativeClear = h.context.clearTimeout;
  h.context.setTimeout = (callback, delay) => {
    if (delay !== 1400) return nativeSet(callback, delay);
    const token = { callback, delay };
    timers.set(token, callback); created.push(token);
    return token;
  };
  h.context.clearTimeout = token => {
    if (timers.has(token) || created.includes(token)) timers.delete(token);
    else nativeClear(token);
  };
  return { timers, created };
}
async function evidenceHarness(t, { copy = null } = {}) {
  const record = recordFixture(), posts = [];
  const h = await ordersHarness({ records: [record], evidence: true, hash: '#zakazky/' + record.id + '/detail',
    beforeScripts: copy ? ({ context }) => {
      context.PURBackup = {
        storage: native => native, isLocalCopy: () => false, listCopies: () => [],
        context: () => ({ id: null, assertCurrent() {
          copy.checks++;
          if (!copy.current) throw Error('Byla otevřena jiná kopie dat.');
        } }),
      };
    } : undefined,
    fetch: async (url, options = {}) => {
      if (url === '/api/evidence') return Response.json({ items: [{ id: record.id, version: 1, phase: 2, ...record.visit }] });
      if (url === '/api/evidence/' + record.id && options.method !== 'POST') return Response.json({ record, version: 1 });
      if (url === '/api/evidence/' + record.id && options.method === 'POST') {
        const body = JSON.parse(options.body); posts.push(body);
        return Response.json({ version: body.expectedVersion + 1 });
      }
      throw Error('Unexpected request: ' + url);
    },
  });
  t.after(h.dispose);
  return { h, record, posts, clock: debounceClock(h) };
}

test('prepareBackup waits for the full local save chain and returns an isolated current record with its repository', async t => {
  const record = recordFixture();
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const commit = h.repo.commit.bind(h.repo), started = [];
  let finishFirst;
  const gate = new Promise(resolve => { finishFirst = resolve; });
  t.after(finishFirst);
  h.repo.commit = async (value, files) => {
    started.push(value.form.by);
    if (started.length === 1) await gate;
    return commit(value, files);
  };
  changeWorker(h, 'První rozepsaná změna');
  changeWorker(h, 'Druhá rozepsaná změna');
  let completed = false;
  const pending = h.window.purOrders.prepareBackup().then(result => { completed = true; return result; });
  await nextTurn();
  assert.deepEqual(started, ['První rozepsaná změna']);
  assert.equal(completed, false, 'Export cannot inspect the database before the queued writes settle');
  assert.equal(h.jobs.get(record.id).form.by, record.form.by);
  finishFirst();
  const backup = await pending;
  t.after(backup.release);
  assert.deepEqual(started, ['První rozepsaná změna', 'Druhá rozepsaná změna']);
  assert.equal(backup.repository, h.repo);
  assert.equal(backup.repository, h.window.purOrders.backupRepository);
  assert.equal(backup.currentRecord.form.by, 'Druhá rozepsaná změna');
  assert.equal(backup.currentRecord.version, record.version + 2);
  assert.deepEqual(backup.currentRecord, await backup.repository.get(record.id));
  backup.currentRecord.form.by = 'Úprava kopie pro export';
  const another = await h.window.purOrders.prepareBackup();
  t.after(another.release);
  assert.equal(another.currentRecord.form.by, 'Druhá rozepsaná změna', 'The exported snapshot does not mutate the active form');
  assert.equal(h.jobs.get(record.id).form.by, 'Druhá rozepsaná změna');
  backup.release(); backup.release(); another.release();
});

test('a failed local commit remains exportable, while requireSaved rejects without replacing the persisted job', async t => {
  const record = recordFixture();
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const persisted = await h.repo.get(record.id);
  h.setCommitError(Error('Úložiště je plné.'));
  changeWorker(h, 'Práce zachráněná jen ze současného formuláře');
  const exportable = await h.window.purOrders.prepareBackup({ requireSaved: false });
  t.after(exportable.release);
  assert.equal(exportable.currentRecord.form.by, 'Práce zachráněná jen ze současného formuláře');
  assert.equal(exportable.currentRecord.version, persisted.version);
  assert.equal(exportable.repository, h.repo);
  assert.deepEqual(await h.repo.get(record.id), persisted);
  exportable.release(); exportable.release();
  await assert.rejects(h.window.purOrders.prepareBackup({ requireSaved: true }), /Úložiště je plné/);
  assert.deepEqual(await h.repo.get(record.id), persisted, 'The failed strict preparation must retain the saved version');
  assert.equal(h.by('f-by').value, 'Práce zachráněná jen ze současného formuláře');
  const retryExport = await h.window.purOrders.prepareBackup();
  t.after(retryExport.release);
  assert.equal(retryExport.currentRecord.form.by, 'Práce zachráněná jen ze současného formuláře');
  retryExport.release();
});

test('nested preparation pauses remote writes until the last release and each release is idempotent', async t => {
  const { h, record, posts, clock } = await evidenceHarness(t);
  await h.orderInput('f-by', 'Změna čekající na firemní zápis');
  assert.equal(clock.timers.size, 1);
  const first = await h.window.purOrders.prepareBackup(), second = await h.window.purOrders.prepareBackup();
  t.after(first.release); t.after(second.release);
  assert.equal(clock.timers.size, 0);
  first.release(); first.release();
  assert.equal(clock.timers.size, 0, 'Another open backup still holds the pause');
  second.release();
  assert.equal(clock.timers.size, 1);
  const token = [...clock.timers.keys()][0], count = clock.created.length;
  second.release(); first.release();
  assert.equal(clock.created.length, count);
  assert.equal([...clock.timers.keys()][0], token, 'Repeated release must not restart or duplicate the save');
  assert.equal(posts.length, 0);
  assert.equal(h.jobs.get(record.id).form.by, 'Změna čekající na firemní zápis');
  const next = await h.window.purOrders.prepareBackup();
  t.after(next.release);
  assert.equal(clock.timers.size, 0, 'An idempotent release leaves the pause count usable for the next export');
  next.release();
  assert.equal(clock.timers.size, 1);
});

test('releasing a backup after switching the active copy does not restart writes from the previous copy', async t => {
  const copy = { current: true, checks: 0 };
  const { h, record, posts, clock } = await evidenceHarness(t, { copy });
  await h.orderInput('f-by', 'Údaje původní kopie');
  const saved = await h.repo.get(record.id);
  assert.equal(clock.timers.size, 1);
  const backup = await h.window.purOrders.prepareBackup();
  t.after(backup.release);
  assert.equal(clock.timers.size, 0);
  copy.current = false;
  assert.doesNotThrow(backup.release);
  assert.equal(clock.timers.size, 0);
  await assert.rejects(h.window.purOrders.prepareBackup(), /jiná kopie dat/);
  copy.current = true;
  backup.release();
  assert.equal(clock.timers.size, 0, 'Discarded paused writes do not revive on a second release');
  assert.equal(posts.length, 0);
  assert.deepEqual(await h.repo.get(record.id), saved);
  assert.equal(backup.currentRecord.form.by, 'Údaje původní kopie');
  assert.ok(copy.checks >= 3);
});
