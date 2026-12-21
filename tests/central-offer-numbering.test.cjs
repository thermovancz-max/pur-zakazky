'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { request } = require('node:http');
const { once } = require('node:events');
const { memoryGoogle } = require('../google-storage/memory-google.cjs');

const endpoint = 'https://script.google.com/macros/s/test/exec';
const ledgerName = 'Nabídky — čísla';
function draft(id, seriesId, number) {
  return { version: 1, id, job: { number, customer: 'Zákazník' }, rates: {},
    meta: { id, seriesId, baseQuoteId: null, archived: false,
      createdAt: '2026-12-21T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z' } };
}
function quote(id, seriesId, number, revision = 1) {
  return { id, ...(seriesId ? { seriesId, revision } : {}),
    state: { job: { number, supplierProfile: 'PP' }, rates: {} },
    quote: { price: 1200, supplier: 'Historický dodavatel' }, savedAt: '2026-12-21T10:00:00.000Z' };
}
async function fixture(fetchOverride) {
  const db = memoryGoogle();
  db.ctx.setup();
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const archive = googleArchive({ endpoint, secret: db.values.get('PUR_STORAGE_SECRET'),
    fetchImpl: fetchOverride ? (url, opts) => fetchOverride(db, url, opts) : db.fetchImpl });
  const save = changes => archive.saveWorkspace({ requestId: randomUUID(), changes });
  return { db, archive, save };
}

// Persist the pre-numbering workspace format without using the current allocator.
// The standalone audit repro additionally produces this history with the actual old Code.gs.
function legacyHistory(db, batches, seeded = false) {
  assert.equal(db.call('workspace').ok, true);
  const versions = new Map();
  for (const batch of batches) {
    const request = 'req:' + randomUUID(), parts = [], records = [];
    const first = db.tab('Kalkulačka — data').getLastRow() + 1;
    for (const { key, value } of batch) {
      const version = (versions.get(key) || 0) + 1;
      versions.set(key, version);
      const encoded = 'js:' + Buffer.from(JSON.stringify(value)).toString('base64');
      const start = first + parts.length;
      for (let offset = 0; offset < encoded.length; offset += 32000)
        parts.push([request, key, offset / 32000, 'd:' + encoded.slice(offset, offset + 32000)]);
      records.push([key, version, start, first + parts.length - start, db.ctx.digest_(encoded)]);
    }
    db.ctx.put_(db.tab('Kalkulačka — data'), first, parts);
    db.ctx.put_(db.tab('Kalkulačka — verze'), db.tab('Kalkulačka — verze').getLastRow() + 1,
      [[request, db.ctx.digest_(JSON.stringify(batch)), 'm:' + JSON.stringify(records)]]);
  }
  if (seeded) {
    const book = db.books.values().next().value;
    const sheet = book.insertSheet(ledgerName);
    const claims = db.ctx.workspaceOfferClaims_(db.ctx.workspaceHistoryItems_(
      { parts: db.tab('Kalkulačka — data'), journal: db.tab('Kalkulačka — verze') },
      db.ctx.workspaceIndex_({ parts: db.tab('Kalkulačka — data'), journal: db.tab('Kalkulačka — verze') }).history));
    const unique = new Map(claims.map(claim => [JSON.stringify(claim), claim]));
    db.ctx.put_(sheet, 1, [['Série nabídky', 'Číslo nabídky', 'Původní skupina'],
      ...[...unique.values()].map(({ seriesId, number, legacyGroup }) => ['s:' + seriesId, 'n:' + number, 'g:' + (legacyGroup || '')])]);
    db.values.set('PUR_OFFER_NUMBERS_READY', '1');
    db.values.set('PUR_OFFER_NUMBERS_SEEDED', '1');
  }
}
const singleton = number => ({ version: 1, job: { number, supplierProfile: 'PP' } });

test('legacy singleton history preserves consumed numbers and lets the current migrated concept keep its number', async () => {
  const { db, archive, save } = await fixture();
  legacyHistory(db, [[{ key: 'draft', value: singleton('N0001') }], [{ key: 'draft', value: singleton('N0002') }]]);
  assert.equal((await archive.workspace()).items[0].value.job.number, 'N0002');
  assert.deepEqual(await archive.reserveOfferNumber({ seriesId: 'legacy-shared' }), { seriesId: 'legacy-shared', number: 'N0002' });
  await save([{ key: 'draft:legacy-shared', expectedVersion: 0, value: draft('legacy-shared', 'legacy-shared', 'N0002') }]);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'after-upgrade' })).number, 'N0003');
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'legacy-shared', preferredNumber: 'N0001' }), { code: 'OFFER_NUMBER_MISMATCH' });
  for (const number of ['N0001', 'N0002'])
    await assert.rejects(archive.reserveOfferNumber({ seriesId: 'unrelated-' + number, preferredNumber: number }), { code: 'OFFER_NUMBER_CONFLICT' });
});

test('legacy singleton keeps its proven raw quote link without sharing the number with a modern series', async () => {
  const { db, archive, save } = await fixture();
  const issued = quote('old-issued', null, 'N0001');
  legacyHistory(db, [[{ key: 'draft', value: singleton('N0001') }, { key: 'quote:old-issued', value: issued }]]);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'legacy-shared' })).number, 'N0001');
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'legacy-old-issued' })).number, 'N0001');
  await save([{ key: 'draft:legacy-shared', expectedVersion: 0, value: draft('legacy-shared', 'legacy-shared', 'N0001') },
    { key: 'quote:old-revision', expectedVersion: 0, value: quote('old-revision', 'legacy-old-issued', 'N0001', 2) }]);
  assert.deepEqual((await archive.workspace()).items.find(row => row.key === 'quote:old-issued').value, issued);
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'unrelated-modern', preferredNumber: 'N0001' }), { code: 'OFFER_NUMBER_CONFLICT' });
});

test('singleton migration leaves ambiguous legacy groups and unrelated modern owners as explicit conflicts', async () => {
  const first = quote('legacy-one', null, 'N0001'), other = quote('legacy-two', null, 'N0001');
  other.quote.supplier = 'Jiný historický dodavatel';
  for (const issued of [[first, other], [quote('modern-issued', 'another-modern-series', 'N0001')]]) {
    const { db, archive } = await fixture();
    legacyHistory(db, [[{ key: 'draft', value: singleton('N0001') },
      ...issued.map(value => ({ key: 'quote:' + value.id, value }))]], true);
    await assert.rejects(archive.reserveOfferNumber({ seriesId: 'legacy-shared' }), { code: 'OFFER_NUMBER_CONFLICT' });
    await assert.rejects(archive.reserveOfferNumber({ seriesId: 'unrelated', preferredNumber: 'N0001' }), { code: 'OFFER_NUMBER_CONFLICT' });
    assert.equal((await archive.reserveOfferNumber({ seriesId: 'next-free' })).number, 'N0002');
  }
});

test('already-seeded singleton repair survives a lost durable write without changing original reservation rows', async () => {
  const { db, archive } = await fixture();
  legacyHistory(db, [[{ key: 'draft', value: singleton('N0001') }], [{ key: 'draft', value: singleton('N0002') }]], true);
  const original = JSON.parse(JSON.stringify(db.tab(ledgerName).rows));
  const realFlush = db.ctx.SpreadsheetApp.flush;
  let fail = true;
  db.ctx.SpreadsheetApp.flush = () => {
    if (fail && db.tab(ledgerName).rows.length > original.length) { fail = false; throw Error('reply lost after repair rows were written'); }
    return realFlush();
  };
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'legacy-shared' }), { code: 'STORAGE_ERROR' });
  db.ctx.SpreadsheetApp.flush = realFlush;
  assert.deepEqual(await archive.reserveOfferNumber({ seriesId: 'legacy-shared' }), { seriesId: 'legacy-shared', number: 'N0002' });
  const count = db.tab(ledgerName).rows.length;
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'legacy-shared' })).number, 'N0002');
  assert.equal(db.tab(ledgerName).rows.length, count);
  assert.deepEqual(db.tab(ledgerName).rows.slice(0, original.length), original);
  for (const number of ['N0001', 'N0002'])
    await assert.rejects(archive.reserveOfferNumber({ seriesId: 'retry-unrelated-' + number, preferredNumber: number }), { code: 'OFFER_NUMBER_CONFLICT' });
});

test('a blank current legacy singleton receives a fresh durable number while prior numbers remain consumed', async () => {
  const { db, archive } = await fixture();
  legacyHistory(db, [[{ key: 'draft', value: singleton('N0001') }], [{ key: 'draft', value: singleton('') }]], true);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'legacy-shared' })).number, 'N0002');
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'legacy-shared' })).number, 'N0002');
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'reuse-old', preferredNumber: 'N0001' }), { code: 'OFFER_NUMBER_CONFLICT' });
});

test('legacy singleton repair preserves an already-issued modern series despite a different later singleton number', async () => {
  const { db, archive } = await fixture();
  legacyHistory(db, [[{ key: 'draft', value: singleton('N0001') },
    { key: 'quote:modern-issued', value: quote('modern-issued', 'legacy-shared', 'N0001') }],
    [{ key: 'draft', value: singleton('N0002') }]], true);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'legacy-shared' })).number, 'N0001');
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'legacy-shared', preferredNumber: 'N0002' }), { code: 'OFFER_NUMBER_MISMATCH' });
  assert.equal((await archive.workspace()).items.find(row => row.key === 'quote:modern-issued').value.state.job.number, 'N0001');
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'next-modern' })).number, 'N0003');
});

test('two simultaneous series reserve distinct numbers and repeated same-series requests return one durable number', async () => {
  const { db, archive } = await fixture();
  const [a, b, retryA] = await Promise.all([
    archive.reserveOfferNumber({ seriesId: 'series-a' }),
    archive.reserveOfferNumber({ seriesId: 'series-b' }),
    archive.reserveOfferNumber({ seriesId: 'series-a' }),
  ]);
  assert.deepEqual(a, { seriesId: 'series-a', number: 'N0001' });
  assert.deepEqual(b, { seriesId: 'series-b', number: 'N0002' });
  assert.deepEqual(retryA, a);
  assert.equal(db.tab(ledgerName).rows.length, 3);
  db.flags.locked = true;
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'series-c' }), { code: 'BUSY' });
  db.flags.locked = false;
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'series-c' })).number, 'N0003');
});

test('a lost reservation response is safely retried by seriesId without consuming another number', async () => {
  let loseReply = true;
  const { db, archive } = await fixture(async (google, url, opts) => {
    const response = await google.fetchImpl(url, opts);
    if (JSON.parse(opts.body).action === 'reserveOfferNumber' && loseReply) {
      loseReply = false;
      throw Error('reply was lost after the durable write');
    }
    return response;
  });
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'retry-me' }), { code: 'TRANSPORT' });
  assert.deepEqual(await archive.reserveOfferNumber({ seriesId: 'retry-me' }), { seriesId: 'retry-me', number: 'N0001' });
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'next-one' })).number, 'N0002');
  assert.equal(db.tab(ledgerName).rows.length, 3);
});

test('manual numbers and existing records are retained, revisions share their number, and counters grow past four digits', async () => {
  const { db, archive, save } = await fixture();
  const manual = '  Zakázka 2026/7  ';
  await save([{ key: 'draft:manual', expectedVersion: 0, value: draft('manual', 'manual-series', manual) }]);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'manual-series' })).number, manual);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'manual-series', preferredNumber: 'Zakázka 2026/7' })).number, manual);
  await archive.reserveOfferNumber({ seriesId: 'high-manual', preferredNumber: 'N9999' });
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'new-auto' })).number, 'N10000');
  const first = quote('q1', 'new-auto', 'N10000');
  const second = quote('q2', 'new-auto', 'N10000', 2);
  await save([{ key: 'quote:q1', expectedVersion: 0, value: first }, { key: 'quote:q2', expectedVersion: 0, value: second }]);
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'new-auto' })).number, 'N10000');
  assert.deepEqual((await archive.workspace()).items.find(row => row.key === 'quote:q1').value, first);
  assert.equal(db.tab(ledgerName).rows.length, 4);
});

test('workspace writes reject colliding different series and changes to an already assigned series number atomically', async () => {
  const { db, archive, save } = await fixture();
  await archive.reserveOfferNumber({ seriesId: 'original' });
  await save([{ key: 'draft:one', expectedVersion: 0, value: draft('one', 'original', 'N0001') },
    { key: 'quote:foreign-base', expectedVersion: 0, value: quote('foreign-base', 'foreign-base-series', 'N0050') }]);
  const before = await archive.workspace(), ledger = JSON.stringify(db.tab(ledgerName).rows);
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'other', preferredNumber: 'n1' }), { code: 'OFFER_NUMBER_CONFLICT' });
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'original', preferredNumber: 'N0005' }), { code: 'OFFER_NUMBER_MISMATCH' });
  await assert.rejects(save([
    { key: 'draft:free', expectedVersion: 0, value: draft('free', 'free-series', 'N0060') },
    { key: 'draft:collision', expectedVersion: 0, value: draft('collision', 'foreign', 'N0001') },
  ]), { code: 'OFFER_NUMBER_CONFLICT' });
  await assert.rejects(save([{ key: 'draft:one', expectedVersion: 1, value: draft('one', 'original', 'CUSTOM') }]), { code: 'OFFER_NUMBER_MISMATCH' });
  const wrongBase = draft('one', 'original', 'N0050');
  wrongBase.meta.baseQuoteId = 'foreign-base';
  await assert.rejects(save([{ key: 'draft:one', expectedVersion: 1, value: wrongBase }]), { code: 'OFFER_NUMBER_MISMATCH' });
  assert.deepEqual(await archive.workspace(), before);
  assert.equal(JSON.stringify(db.tab(ledgerName).rows), ledger, 'An invalid batch cannot reserve its earlier unrelated number');
});

test('after PDF staging the central quote write still rejects another series claiming a reserved number', async () => {
  const { archive, save } = await fixture();
  await archive.reserveOfferNumber({ seriesId: 'owner' });
  const fileId = randomUUID(), blob = new Blob(['%PDF-1.7\nnumber collision test'], { type: 'application/pdf' });
  await archive.stage(fileId, fileId, blob);
  const competing = quote('issued-other', 'other-series', 'N0001');
  competing.pdf = { id: fileId, name: 'N0001-V01.pdf', size: blob.size };
  await assert.rejects(save([{ key: 'quote:issued-other', expectedVersion: 0, value: competing }]), { code: 'OFFER_NUMBER_CONFLICT' });
  assert.deepEqual((await archive.workspace()).items, []);
});

test('draft and quote tombstones never release their consumed numbers, including an upgrade from old workspace history', async () => {
  const { db, archive, save } = await fixture();
  const legacy = quote('old-quote', null, 'N0040');
  await save([{ key: 'quote:old-quote', expectedVersion: 0, value: legacy },
    { key: 'draft:old-draft', expectedVersion: 0, value: draft('old-draft', 'old-draft-series', 'N0050') }]);
  await save([{ key: 'quote:old-quote', expectedVersion: 1, value: null },
    { key: 'draft:old-draft', expectedVersion: 1, value: null }]);
  // Model an upgrade: the old committed journal exists, the new ledger has not been seeded.
  db.tab(ledgerName).rows.length = 1;
  db.values.delete('PUR_OFFER_NUMBERS_SEEDED');
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'after-upgrade' })).number, 'N0051');
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'reuse-deleted', preferredNumber: 'N0040' }), { code: 'OFFER_NUMBER_CONFLICT' });
  assert.ok((await archive.workspace()).items.every(row => row.value === null));
});

test('legacy aliases survive deletion of the first raw version without merging unrelated modern series', async () => {
  const { db, archive, save } = await fixture();
  const first = quote('legacy-first', null, 'N0030'), second = quote('legacy-second', null, 'N0030');
  first.savedAt = '2026-01-01'; second.savedAt = '2026-02-01';
  await save([{ key: 'quote:legacy-first', expectedVersion: 0, value: first },
    { key: 'quote:legacy-second', expectedVersion: 0, value: second }]);
  await save([{ key: 'quote:legacy-first', expectedVersion: 1, value: null }]);
  db.tab(ledgerName).rows.length = 1;
  db.values.delete('PUR_OFFER_NUMBERS_SEEDED');
  const survived = await archive.reserveOfferNumber({ seriesId: 'legacy-legacy-second', preferredNumber: 'N0030' });
  assert.equal(survived.number, 'N0030');
  const revised = quote('legacy-third', survived.seriesId, 'N0030', 2);
  await save([{ key: 'quote:legacy-third', expectedVersion: 0, value: revised }]);
  assert.deepEqual((await archive.workspace()).items.find(row => row.key === 'quote:legacy-second').value, second);
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'unrelated-modern', preferredNumber: 'N0030' }), { code: 'OFFER_NUMBER_CONFLICT' });
});

test('failed sheet and workspace commits remain retryable and never recycle a reservation', async () => {
  const { db, archive } = await fixture();
  await archive.reserveOfferNumber({ seriesId: 'first' });
  db.flags.fail = ledgerName;
  await assert.rejects(archive.reserveOfferNumber({ seriesId: 'retry-ledger' }), { code: 'STORAGE_ERROR' });
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'retry-ledger' })).number, 'N0002');
  const write = { requestId: randomUUID(), changes: [{ key: 'draft:durable', expectedVersion: 0,
    value: draft('durable', 'durable-series', 'N0070') }] };
  db.flags.fail = 'Kalkulačka — verze';
  await assert.rejects(archive.saveWorkspace(write), { code: 'STORAGE_ERROR' });
  assert.equal((await archive.reserveOfferNumber({ seriesId: 'after-failure' })).number, 'N0071');
  assert.deepEqual(await archive.saveWorkspace(write), { versions: { 'draft:durable': 1 } });
  assert.deepEqual(await archive.saveWorkspace(write), { versions: { 'draft:durable': 1 } });
  assert.equal((await archive.workspace()).items.length, 1);
});

test('numbering rejects malformed requests and unexpected adapter replies without changing data', async () => {
  const { db, archive } = await fixture();
  for (const payload of [{}, { seriesId: '../x' }, { seriesId: 'ok', preferredNumber: '' },
    { seriesId: 'ok', preferredNumber: 'x\ny' }, { seriesId: 'ok', preferredNumber: 'x'.repeat(121) }]) {
    await assert.rejects(archive.reserveOfferNumber(payload), { code: 'INVALID' });
    assert.equal(db.call('reserveOfferNumber', payload).error, 'INVALID');
  }
  assert.equal(db.call('reserveOfferNumber', { seriesId: 'not-authorized', secret: 'wrong' }).error, 'UNAUTHORIZED');
  assert.equal(db.tab(ledgerName), undefined);
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const invalid = googleArchive({ endpoint, secret: db.values.get('PUR_STORAGE_SECRET'),
    fetchImpl: async () => Response.json({ ok: true, seriesId: 'another-series', number: 'N0001' }) });
  await assert.rejects(invalid.reserveOfferNumber({ seriesId: 'my-series' }), { code: 'INTEGRITY' });
});

async function serverFixture(t, archive) {
  const { preview } = await import('../server.mjs');
  const origin = 'https://preview.example', password = randomBytes(24).toString('hex'), fieldToken = randomBytes(24).toString('hex');
  const server = preview({ fetch: async () => new Response('<html></html>') }, { origin, password, archive,
    applicators: archive ? [{ id: 'worker-1', name: 'Pracovník', digest: createHash('sha256').update(fieldToken).digest('hex') }] : [] });
  server.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  function call(path, { method = 'POST', body, session, from = origin, type = 'application/json', context } = {}) {
    const bytes = typeof body === 'string' ? body : body === undefined ? undefined : JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: server.address().port, path, method, headers: {
        Host: 'preview.example', ...(from == null ? {} : { Origin: from }), 'Content-Type': type,
        ...(session ? { Cookie: session } : {}), ...(context ? { 'x-pur-context': context } : {}),
        ...(bytes === undefined ? {} : { 'Content-Length': Buffer.byteLength(bytes) }),
      } }, res => { const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString(),
      })); });
      req.on('error', reject); req.end(bytes);
    });
  }
  async function login(field = false) {
    const result = await call(field ? '/aplikator' : '/login', { type: 'application/x-www-form-urlencoded',
      body: new URLSearchParams({ password: field ? fieldToken : password }).toString() });
    assert.equal(result.status, 303); return result.headers['set-cookie'][0].split(';')[0];
  }
  return { call, login };
}

test('offer-number route preserves session, origin, role and context gates and reports typed failures', async t => {
  const { archive } = await fixture();
  const { call, login } = await serverFixture(t, archive);
  const path = '/api/workspace/offer-number', body = { seriesId: 'office-series' };
  assert.equal((await call(path, { body })).status, 401);
  const session = await login(), fieldSession = await login(true);
  assert.equal((await call(path, { body, session: fieldSession })).status, 403);
  assert.equal((await call(path, { body, session, from: null })).status, 403);
  assert.equal((await call(path, { body, session, from: 'https://other.example' })).status, 403);
  assert.equal((await call(path, { body, session, context: 'worker-1' })).status, 401);
  assert.equal((await call(path, { session, method: 'GET' })).status, 405);
  assert.equal((await call(path, { body: 'bad json', session })).status, 400);
  assert.equal((await call(path, { body, session, type: 'text/plain' })).status, 415);
  const good = await call(path, { body, session, context: 'office' });
  assert.equal(good.status, 200); assert.deepEqual(JSON.parse(good.text), { ...body, number: 'N0001' });
  assert.equal((await call(path, { body, session })).text, good.text);
  const concurrent = await Promise.all(['office-b', 'office-c'].map(seriesId => call(path, { body: { seriesId }, session })));
  assert.ok(concurrent.every(response => response.status === 200));
  assert.equal(new Set(concurrent.map(response => JSON.parse(response.text).number)).size, 2);
  const conflict = await call(path, { body: { seriesId: 'another', preferredNumber: 'N0001' }, session });
  assert.equal(conflict.status, 409); assert.equal(JSON.parse(conflict.text).error, 'OFFER_NUMBER_CONFLICT');
  const failed = await serverFixture(t, { reserveOfferNumber: async () => { throw Error('private upstream details'); } });
  const failedResponse = await failed.call(path, { body, session: await failed.login() });
  assert.equal(failedResponse.status, 502); assert.doesNotMatch(failedResponse.text, /private|upstream/);
  const disabled = await serverFixture(t);
  assert.equal((await disabled.call(path, { body, session: await disabled.login() })).status, 503);
});
