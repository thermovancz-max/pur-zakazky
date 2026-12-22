'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function jobFixture(id, name, pending = false) {
  const state = storage.defaults(calc.DEFAULT);
  Object.assign(state.job, { number: 'N-STATUS-' + id, date: '2026-12-21', customer: name,
    address: 'Krnov', customerAddress: 'Krnov', distance: 42.5 });
  const record = orders.create(orders.snapshot(state), '2026-12-21', id);
  record.version = 1;
  record.updated = '2026-12-21T12:00:00Z';
  record.phase = 2;
  record.visit = { from: '2026-12-21', to: '2026-12-21', time: '08:00', team: 'Posádka 1' };
  record.form.by = 'Testovací pracovník';
  record.evidence = { version: 1, localVersion: pending ? 0 : 1, documents: [] };
  return record;
}

// Inspect the known persistence indicators in their active surfaces. Layout and
// unrelated status regions (routing, ARES, etc.) are outside this functional test.
function visibleSaveIndicators(h) {
  const ids = [];
  const top = h.document.getElementById('cloudStatus');
  if (!top.hidden && top.textContent.trim()) ids.push('cloudStatus');
  const editor = h.document.getElementById('editorSaveState');
  if (!h.document.body.classList.contains('inOrders') && !editor.closest('[hidden]')) ids.push('editorSaveState');
  if (h.document.body.classList.contains('inOrders')) {
    const record = h.by('recordSaveMessage');
    if (record && !record.closest('[hidden]')) ids.push('recordSaveMessage');
    const footer = h.by('local');
    if (!footer.hidden && footer.textContent.trim()) ids.push('local');
  }
  return ids;
}
function indicatorSnapshot(element) {
  return { text: element.textContent, title: element.title, hidden: element.hidden,
    state: element.dataset.state, fullMessage: element.dataset.fullMessage,
    context: element.dataset.context, recordId: element.dataset.recordId,
    className: element.className };
}
async function openJob(h, id) {
  h.document.getElementById('orderList').click();
  await h.settle(() => Boolean(h.root.querySelector('[data-act="office-' + id + '"]')));
  await h.act('office-' + id);
}
function deferredEvidence(records) {
  const remote = new Map(records.map(record => [record.id, { record, version: record.evidence.version }]));
  const posts = [];
  let first = null;
  let failRetry = false;
  function success(request) {
    const version = request.expectedVersion + 1;
    remote.set(request.record.id, { record: request.record, version });
    return Response.json({ version });
  }
  return {
    posts,
    get pending() { return Boolean(first); },
    finishFirst(error) {
      assert.ok(first, 'the test has a pending company save');
      const { resolve, request } = first;
      first = null;
      failRetry = Boolean(error);
      resolve(error ? Response.json({ message: error }, { status: 503 }) : success(request));
    },
    async fetch(url, options = {}) {
      if (url === '/api/evidence') return Response.json({ items: [...remote].map(([id, value]) => ({
        id, version: value.version, phase: value.record.phase, ...value.record.visit,
      })) });
      const id = decodeURIComponent(String(url).slice('/api/evidence/'.length));
      if (options.method === 'POST' && remote.has(id)) {
        const request = JSON.parse(options.body);
        posts.push(request);
        if (posts.length === 1) return new Promise(resolve => { first = { resolve, request }; });
        if (failRetry) {
          failRetry = false;
          return Response.json({ message: 'Dočasná chyba evidence pro zakázku A.' }, { status: 503 });
        }
        return success(request);
      }
      if (remote.has(id)) return Response.json(remote.get(id));
      throw Error('Unexpected mocked evidence request: ' + url);
    },
  };
}
function workspaceHooks(h) {
  let hooks;
  h.context.PURWorkspaceSync.create = options => {
    hooks = options;
    return { changed() {}, flush: async () => {}, start() {}, useLocal() {}, useRemote() {} };
  };
  h.read('connectWorkspace()');
  return hooks;
}

test('editor and job details each expose one compact save status and retain the full message for the account', async t => {
  const record = jobFixture('status-a', 'Zakázka A');
  const h = await ordersHarness({ records: [record] });
  t.after(h.dispose);
  assert.deepEqual(visibleSaveIndicators(h), ['editorSaveState']);
  const editor = h.document.getElementById('editorSaveState');
  assert.equal(editor.textContent, '✓ Uloženo');
  assert.match(editor.title, /Koncept uložen v zařízení/);
  assert.equal(editor.dataset.fullMessage, editor.title);
  assert.equal(h.document.getElementById('cloudStatus').hidden, true);

  await openJob(h, record.id);
  assert.deepEqual(visibleSaveIndicators(h), ['recordSaveMessage']);
  assert.ok(h.by('recordSaveLine').closest('.jobIdentity .jobMeta'));
  assert.equal(h.by('recordSaveMessage').textContent, '✓ Uloženo');
  assert.equal(h.by('recordSaveMessage').title, 'Uloženo v tomto zařízení');
  assert.equal(h.by('recordSaveMessage').getAttribute('aria-label'), 'Uloženo v tomto zařízení');
  assert.equal(h.by('local').hidden, true);
  assert.equal(h.by('local').hasAttribute('role'), false);
  assert.equal(h.document.getElementById('cloudStatus').hidden, true);
  assert.equal(h.document.getElementById('cloudStatus').dataset.recordId, record.id);
  h.document.getElementById('uxPerson').click();
  assert.equal(h.document.getElementById('accountStatus').textContent, 'Uloženo v tomto zařízení');
  const detailMessage = h.document.getElementById('cloudStatus').dataset.fullMessage;
  h.document.getElementById('uxPerson').click();
  await h.act('back-overview');
  assert.ok(h.by('entries'), 'the return action opens the local list');
  const registerStatus = h.document.getElementById('cloudStatus');
  assert.equal(registerStatus.dataset.context, 'register');
  assert.equal(registerStatus.dataset.recordId, '');
  assert.equal(registerStatus.hidden, false);
  assert.ok(registerStatus.dataset.fullMessage);
  assert.notEqual(registerStatus.dataset.fullMessage, detailMessage, 'the list does not retain the old job detail');
  assert.equal(registerStatus.title, registerStatus.dataset.fullMessage);
  assert.equal(h.by('recordSaveLine'), null);
  assert.deepEqual(visibleSaveIndicators(h), ['cloudStatus']);
});

test('a delayed error for job A stays out of job B and reopening A exposes its own working retry action', async t => {
  const a = jobFixture('status-a', 'Zakázka A', true);
  const b = jobFixture('status-b', 'Zakázka B');
  const api = deferredEvidence([a, b]);
  const h = await ordersHarness({ records: [a, b], evidence: true,
    hash: '#zakazky/' + a.id + '/detail', fetch: api.fetch });
  t.after(h.dispose);
  await h.settle(() => api.pending);
  assert.equal(h.by('recordSaveLine').dataset.state, 'pending');
  assert.match(h.by('recordSaveMessage').textContent, /Ukládám zakázku/);
  assert.equal(h.document.getElementById('cloudStatus').hidden, true);
  await openJob(h, b.id);
  assert.equal(h.by('pageHeading').textContent, 'Zakázka B');
  const before = indicatorSnapshot(h.by('recordSaveMessage'));
  const topBefore = indicatorSnapshot(h.document.getElementById('cloudStatus'));
  api.finishFirst('Dočasná chyba evidence pro zakázku A.');
  await h.settle();
  assert.deepEqual(indicatorSnapshot(h.by('recordSaveMessage')), before);
  assert.deepEqual(indicatorSnapshot(h.document.getElementById('cloudStatus')), topBefore);
  assert.equal(h.by('recordRetry').hidden, true);
  assert.deepEqual(visibleSaveIndicators(h), ['recordSaveMessage']);

  await openJob(h, a.id);
  assert.equal(h.by('recordSaveLine').dataset.state, 'error');
  assert.match(h.by('recordSaveMessage').textContent, /Dočasná chyba evidence pro zakázku A/);
  assert.equal(h.by('recordSaveMessage').title, h.by('recordSaveMessage').textContent);
  assert.equal(h.by('recordRetry').hidden, false);
  assert.equal(h.by('retryJob'), null, 'there is no second retry or save-status row');
  assert.equal(h.root.querySelectorAll('[data-act="retry-job"]:not([hidden])').length, 1);
  await h.act('retry-job');
  assert.equal(api.posts.length, 3);
  assert.equal(api.posts[1].record.id, a.id);
  assert.equal(api.posts[2].record.id, a.id);
  assert.equal(h.jobs.get(a.id).evidence.localVersion, h.jobs.get(a.id).version);
  assert.equal(h.by('recordSaveLine').dataset.state, 'saved');
  assert.equal(h.by('recordSaveMessage').textContent, '✓ Uloženo');
  assert.equal(h.by('recordSaveMessage').title, 'Uloženo ve firmě');
  assert.equal(h.by('recordRetry').hidden, true);
  assert.deepEqual(visibleSaveIndicators(h), ['recordSaveMessage']);
});

test('returning to the editor keeps its own status when a hidden company job write completes later', async t => {
  const record = jobFixture('status-a', 'Zakázka A', true);
  const api = deferredEvidence([record]);
  const h = await ordersHarness({ records: [record], evidence: true,
    hash: '#zakazky/' + record.id + '/detail', fetch: api.fetch });
  t.after(h.dispose);
  await h.settle(() => api.pending);
  await h.act('quote');
  h.input('job_customer', 'Rozpracovaný zákazník v editoru');
  assert.equal(h.window.purOrders.hasPending(), true);
  const editor = indicatorSnapshot(h.document.getElementById('editorSaveState'));
  const top = indicatorSnapshot(h.document.getElementById('cloudStatus'));
  assert.deepEqual(visibleSaveIndicators(h), ['editorSaveState']);
  api.finishFirst();
  await h.settle(() => h.jobs.get(record.id).evidence.localVersion === h.jobs.get(record.id).version);
  assert.equal(h.window.purOrders.hasPending(), false);
  assert.deepEqual(indicatorSnapshot(h.document.getElementById('editorSaveState')), editor);
  assert.deepEqual(indicatorSnapshot(h.document.getElementById('cloudStatus')), top);
  assert.equal(h.read('j.customer'), 'Rozpracovaný zákazník v editoru');
  assert.deepEqual(visibleSaveIndicators(h), ['editorSaveState']);
});

test('calculator cloud callbacks never overwrite the tooltip or persistence identity of the open job', async t => {
  const record = jobFixture('status-a', 'Zakázka A');
  const h = await ordersHarness({ records: [record] });
  t.after(h.dispose);
  const hooks = workspaceHooks(h);
  await openJob(h, record.id);
  const line = indicatorSnapshot(h.by('recordSaveMessage'));
  const top = indicatorSnapshot(h.document.getElementById('cloudStatus'));
  for (const detail of [
    { message: 'Odesílám změny kalkulace', pending: true, error: false },
    { message: 'Kalkulace potvrzena serverem', pending: false, error: false },
    { message: 'Kalkulace čeká na spojení', pending: false, error: true },
  ]) {
    hooks.onStatus(detail);
    assert.deepEqual(indicatorSnapshot(h.by('recordSaveMessage')), line);
    assert.deepEqual(indicatorSnapshot(h.document.getElementById('cloudStatus')), top);
    assert.deepEqual(visibleSaveIndicators(h), ['recordSaveMessage']);
  }
  assert.equal(h.document.getElementById('editorSaveState').dataset.state, 'error', 'the hidden editor still receives its own status');
  h.document.getElementById('uxPerson').click();
  assert.equal(h.document.getElementById('accountStatus').textContent, 'Uloženo v tomto zařízení');
});
