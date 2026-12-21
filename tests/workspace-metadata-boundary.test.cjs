'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { memoryGoogle } = require('../google-storage/memory-google.cjs');

const endpoint = 'https://script.google.com/macros/s/test/exec';
function draft(id, metadata = {}) {
  return { version: 1, id, job: { customer: 'Zákazník' }, rates: {},
    meta: { id, seriesId: id, baseQuoteId: null, ...metadata } };
}
const malformed = [
  ['createdAt', 42], ['updatedAt', 42], ['createdAt', null], ['updatedAt', {}],
  ['archived', 'false'], ['archived', null],
];

test('the adapter refuses malformed draft metadata before writing to Google', async () => {
  const db = memoryGoogle(); db.ctx.setup();
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  let requests = 0;
  const archive = googleArchive({ endpoint, secret: db.values.get('PUR_STORAGE_SECRET'),
    fetchImpl: (...args) => { requests++; return db.fetchImpl(...args); } });
  for (const [field, value] of malformed) {
    await assert.rejects(archive.saveWorkspace({ requestId: randomUUID(), changes: [
      { key: 'draft:invalid-meta', expectedVersion: 0, value: draft('invalid-meta', { [field]: value }) },
    ] }), { code: 'INVALID' }, field + ' must be validated before transmission');
  }
  assert.equal(requests, 0, 'malformed metadata never reaches the provider');
});

test('Apps Script rejects malformed draft metadata without committing any workspace record', () => {
  const db = memoryGoogle(); db.ctx.setup();
  for (const [field, value] of malformed) {
    const reply = db.call('saveWorkspace', { requestId: randomUUID(), changes: [
      { key: 'draft:invalid-meta', expectedVersion: 0, value: draft('invalid-meta', { [field]: value }) },
    ] });
    assert.equal(reply.error, 'INVALID', field + ' must be rejected at the durable boundary');
  }
  assert.deepEqual(db.call('workspace').items, []);
});

test('the adapter rejects malformed metadata received from a provider snapshot', async () => {
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const db = memoryGoogle(); db.ctx.setup();
  for (const [field, value] of malformed) {
    const archive = googleArchive({ endpoint, secret: db.values.get('PUR_STORAGE_SECRET'),
      fetchImpl: async () => Response.json({ ok: true, items: [
        { key: 'draft:invalid-meta', version: 1, value: draft('invalid-meta', { [field]: value }) },
      ] }) });
    await assert.rejects(archive.workspace(), { code: 'INTEGRITY' });
  }
});

test('legacy absent or empty timestamps and boolean archive flags survive the complete Google round trip', async () => {
  const db = memoryGoogle(); db.ctx.setup();
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const archive = googleArchive({ endpoint, secret: db.values.get('PUR_STORAGE_SECRET'), fetchImpl: db.fetchImpl });
  const values = [
    draft('legacy-missing'),
    draft('legacy-empty', { createdAt: '', updatedAt: '', archived: false }),
    draft('known-time', { createdAt: '2026-12-20T08:00:00Z', updatedAt: '2026-12-21T09:00:00Z', archived: true }),
  ];
  await archive.saveWorkspace({ requestId: randomUUID(), changes: values.map(value => (
    { key: 'draft:' + value.id, expectedVersion: 0, value }
  )) });
  const saved = (await archive.workspace()).items;
  for (const value of values) assert.deepEqual(saved.find(item => item.key === 'draft:' + value.id).value, value);
});
