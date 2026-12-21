'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { memoryGoogle } = require('../google-storage/memory-google.cjs');
const orders = require('../js/order-store.js');
const storage = require('../js/storage.js');
const { DEFAULT } = require('../js/calculator.js');

function fixture() {
  const db = memoryGoogle();
  db.ctx.setup();
  const state = storage.defaults(DEFAULT);
  Object.assign(state.job, { number: 'N0001', customer: 'Jana Novotná', address: 'Krnov',
    customerAddress: 'Testovací 123, Krnov', date: '2026-12-20', distance: 42.5 });
  const record = JSON.parse(JSON.stringify(orders.create(orders.snapshot(state), '2026-12-20')));
  const save = (value, version) => db.call('save', { record: value, expectedVersion: version, requestId: randomUUID() });
  return { db, record, save };
}

test('company evidence accepts a corrected acceptance date in a draft but preserves the immutable accepted offer', () => {
  const { db, record, save } = fixture();
  assert.equal(save(record, 0).version, 1);
  record.accepted = '2026-12-21';
  assert.equal(save(record, 1).version, 2);
  assert.equal(db.call('get', { id: record.id }).record.accepted, '2026-12-21');
  const tampered = structuredClone(record);
  tampered.s.totals.total += 1;
  assert.equal(save(tampered, 2).error, 'INTEGRITY');
  record.phase = 2;
  assert.equal(save(record, 2).version, 3);
  record.accepted = '2026-12-22';
  assert.equal(save(record, 3).error, 'INTEGRITY');
  assert.equal(db.call('get', { id: record.id }).record.accepted, '2026-12-21');
});

test('company evidence preserves appended reconciliation history for signed contract metadata', () => {
  const { db, record, save } = fixture();
  const doc = { id: randomUUID(), kind: 'contract', name: 'Podepsana-smlouva.pdf' };
  const signed = { id: doc.id, mimeType: 'application/pdf', base64: Buffer.from('%PDF-1.7\nsigned\n%%EOF').toString('base64') };
  const snapshot = { version: 1, source: record.s, accepted: record.accepted, no: record.form.no,
    billing: record.form.billing, contractTerm: '', extra: '', template: '', bank: '' };
  record.documents.push({ ...doc, contractSnapshot: snapshot });
  assert.equal(db.call('save', { record, files: [signed], expectedVersion: 0, requestId: randomUUID() }).version, 1);
  record.contractReconciliations = [{ documentId: doc.id, at: '2026-12-21T11:00:00Z', snapshot }];
  assert.equal(save(record, 1).version, 2);
  const tampered = structuredClone(record);
  tampered.contractReconciliations[0].snapshot.no = 'S-ZMENENA';
  assert.equal(save(tampered, 2).error, 'INTEGRITY');
  assert.equal(save({ ...record, contractReconciliations: [] }, 2).error, 'INTEGRITY');
  for (const invalid of [{}, [{ documentId: randomUUID(), at: '2026-12-21T11:00:00Z', snapshot }],
    [{ documentId: doc.id, at: '2026-12-21T11:00:00Z', snapshot: { ...snapshot, contractTerm: 42 } }]])
    assert.equal(save({ ...record, contractReconciliations: invalid }, 2).error, 'INVALID');
  assert.deepEqual(db.call('get', { id: record.id }).record.contractReconciliations, record.contractReconciliations);
});

test('a closed contract cannot return to draft and unlock its acceptance date while work phases remain reversible', () => {
  const { db, record, save } = fixture();
  assert.equal(save(record, 0).version, 1);
  record.phase = 2;
  assert.equal(save(record, 1).version, 2);
  assert.equal(save({ ...record, phase: 1 }, 2).error, 'INTEGRITY');
  assert.equal(save({ ...record, phase: 1, accepted: '2026-12-21' }, 2).error, 'INTEGRITY');
  assert.equal(db.call('get', { id: record.id }).record.phase, 2);
  record.phase = 3;
  assert.equal(save(record, 2).version, 3);
  record.phase = 2;
  assert.equal(save(record, 3).version, 4);
  assert.equal(save({ ...record, accepted: '2026-12-21' }, 4).error, 'INTEGRITY');
});
