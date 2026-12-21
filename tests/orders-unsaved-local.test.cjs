'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function fixture(id = 'unsaved-contract', phase = 1) {
  const state = storage.defaults(calc.DEFAULT, '2025-01-01');
  Object.assign(state.job, { number: 'N-UNSAVED-1', date: '2025-01-01', customer: 'Zákazník',
    customerAddress: 'Krnov', address: 'Stavba, Krnov', distance: 45 });
  const record = orders.create(orders.snapshot(state), '2025-01-02', id);
  record.updated = '2025-01-02T10:00:00Z';
  record.phase = phase;
  return record;
}
function input(h, id, value) {
  const element = h.by(id);
  element.value = value;
  element.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
}
function selectFile(h, file) {
  const element = h.by('signedContract');
  Object.defineProperty(element, 'files', { configurable: true, value: [file] });
  element.dispatchEvent(new h.dom.Event('change', { bubbles: true }));
}

test('local edits remain unsaved through the write queue and an error, then retry clears the guard', async t => {
  const record = fixture();
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const commit = h.repo.commit.bind(h.repo);
  let release;
  h.repo.commit = async (...args) => {
    await new Promise(resolve => { release = resolve; });
    return commit(...args);
  };
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  input(h, 'f-no', 'S-NEULOZENO');
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true, 'the guard includes queued work before IndexedDB resolves');
  await h.settle(() => Boolean(release));
  assert.notEqual(h.jobs.get(record.id).form.no, 'S-NEULOZENO');
  release();
  await h.settle(() => !h.window.purOrders.hasUnsavedLocal());
  assert.equal(h.jobs.get(record.id).form.no, 'S-NEULOZENO');
  h.repo.commit = commit;
  h.setCommitError(Error('Místní úložiště je plné.'));
  await h.orderInput('f-contractTerm', 'Zatím pouze v otevřené kartě');
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true);
  assert.notEqual(h.jobs.get(record.id).form.contractTerm, 'Zatím pouze v otevřené kartě');
  assert.equal(h.by('f-contractTerm').value, 'Zatím pouze v otevřené kartě');
  h.setCommitError(null);
  await h.act('retry-job');
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  assert.equal(h.jobs.get(record.id).form.contractTerm, 'Zatím pouze v otevřené kartě');
});

test('selected signature bytes are unsaved during file reading and failed commit, then clear after a successful upload', async t => {
  const record = fixture('unsaved-upload');
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const file = new File(['%PDF-pending-signature'], 'Podpis.pdf', { type: 'application/pdf' });
  const originalSlice = file.slice.bind(file);
  let release;
  Object.defineProperty(file, 'slice', { configurable: true, value: (...args) => ({
    arrayBuffer: () => new Promise(resolve => { release = async () => resolve(await originalSlice(...args).arrayBuffer()); }),
  }) });
  h.setCommitError(Error('Zápis dokumentu se nezdařil.'));
  selectFile(h, file);
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true);
  await h.settle(() => Boolean(release));
  assert.equal(h.jobs.get(record.id).documents.length, 0);
  await release();
  await h.settle();
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true);
  assert.equal(h.blobs.size, 0);
  h.setCommitError(null);
  selectFile(h, new File(['%PDF-pending-signature'], 'Podpis.pdf', { type: 'application/pdf' }));
  await h.settle();
  assert.equal(h.jobs.get(record.id).documents.filter(file => file.kind === 'contract').length, 1);
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
});

test('a remote-only company write does not trigger the local-unsaved guard', async t => {
  const record = fixture('remote-pending', 2);
  record.version = 1;
  record.evidence = { version: 1, localVersion: 0, documents: [] };
  let finish;
  const h = await ordersHarness({ records: [record], evidence: true, hash: '#zakazky/' + record.id + '/detail',
    fetch: async (url, options = {}) => {
      if (url === '/api/evidence') return Response.json({ items: [{ id: record.id, version: 1, phase: 2 }] });
      if (url === '/api/evidence/' + record.id && options.method === 'POST')
        return new Promise(resolve => { finish = () => resolve(Response.json({ version: 2 })); });
      if (url === '/api/evidence/' + record.id) return Response.json({ record, version: 1 });
      throw Error('Unexpected mocked request: ' + url);
    } });
  t.after(h.dispose);
  await h.settle(() => Boolean(finish));
  assert.equal(h.window.purOrders.hasPending(), true);
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  finish();
  await h.settle(() => !h.window.purOrders.hasPending());
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
});

test('a hand-drawn customer signature is unsaved until it is stored or explicitly cleared', async t => {
  const record = fixture('unsaved-ink', 2);
  record.visit = { from: '2025-01-03', to: '2025-01-03', time: '08:00', team: 'Posádka 1' };
  Object.assign(record.form, { done: String(record.s.qty), depth: String(record.s.depth),
    workDate: '2025-01-03', delivery: '2025-01-03', cycles: '3200',
    by: 'Petr Nový', person: 'Zákazník', outcome: 'clean' });
  record.form.scopeConfirmation = orders.scopeConfirmation(record.form);
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const prototype = h.dom.HTMLCanvasElement.prototype;
  const originals = Object.fromEntries(['getContext', 'getBoundingClientRect', 'setPointerCapture'].map(key => [key, prototype[key]]));
  prototype.getContext = () => ({ clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {} });
  prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 100 });
  prototype.setPointerCapture = () => {};
  t.after(() => { for (const [key, value] of Object.entries(originals)) prototype[key] = value; });
  await h.act('sign');
  const canvas = h.by('ink');
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  canvas.onpointerdown({ button: 0, pointerId: 1, clientX: 10, clientY: 10, preventDefault() {} });
  canvas.onpointermove({ pointerId: 1, clientX: 100, clientY: 30 });
  canvas.onpointerup({ pointerId: 1 });
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true);
  await h.act('clear');
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
});
