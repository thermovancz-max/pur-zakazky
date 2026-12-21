'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');

const staff = 'test-worker-A';
const other = 'test-worker-B';
const time = '2026-02-13T10:00:00.000Z';

function document(kind, name) {
  return { id: randomUUID(), kind, name, at: time };
}
function fixtureJob(workerId) {
  return {
    id: randomUUID(),
    reference: 'Z-2026-111',
    sourceKey: 'office:internal-reference',
    accepted: '2026-02-10',
    phase: 2,
    version: 3,
    updated: time,
    visit: { workerId, from: '2026-02-11', to: '2026-02-11', time: '10:00', team: 'A', secret: 'private' },
    s: {
      type: 'PUR', u: 'm²', qty: 100, depth: 80, material: 'PUR', details: 'Dřevěný strop',
      no: 'C-private', issued: '2026-02-10', totals: { total: 9999 }, rate: 33, terms: 'private',
      client: { name: 'Klient', worksite: 'Test, 123', contact: '333333333', address: 'private', ico: 'private' },
      supplier: { name: 'Firma', address: 'Zkušební 14', ico: '12345678', bank: 'private' },
      plan: { hours: 2, cycles: 1256, margin: 'private' },
    },
    form: {
      no: 'S-123', extra: 'Vstup zezadu', billing: 'private', contractTerm: 'private', team: 'private',
      actualCost: 'private', workDate: '', by: '',
    },
    input: { private: 1 },
    model: { private: 2 },
    estimate: { private: 3 },
    documents: [document('offer', 'nabidka.pdf'), document('contract', 'smlouva.pdf'), document('photo', 'foto.jpg')],
    reports: [],
    events: [{ at: time, action: 'private' }],
  };
}

async function fixture() {
  const { fieldArchive } = await import('../integrations/field-archive.mjs');
  const mine = fixtureJob(staff);
  const theirs = fixtureJob(other);
  const unassigned = fixtureJob('');
  const cancelled = { ...fixtureJob(staff), cancelled: true };
  const unscheduled = fixtureJob(staff);
  unscheduled.visit.from = '';
  const draft = { ...fixtureJob(staff), phase: 1 };
  const jobs = new Map([mine, theirs, unassigned, cancelled, unscheduled, draft].map((record) => [
    record.id, { record, version: 1 },
  ]));
  const bytes = new Map();
  for (const { record } of jobs.values()) {
    for (const file of record.documents) {
      const type = file.kind === 'photo' ? 'image/jpeg' : 'application/pdf';
      bytes.set(file.id, { id: record.id, blob: new Blob([file.name], { type }) });
    }
  }
  const calls = [];
  const archive = {
    async list() {
      return [...jobs.values()].map(({ record, version }) => ({
        workerId: record.visit.workerId, from: record.visit.from, to: record.visit.to, time: record.visit.time,
        id: record.id, version, phase: record.phase, cancelled: record.cancelled, total: 9999, margin: 999,
        customer: record.s.client.name, reference: record.reference, offer: record.s.no, contract: record.form.no,
      }));
    },
    async get(id) { return structuredClone(jobs.get(id)); },
    async file(id, fileId) {
      calls.push(['file', id, fileId]);
      assert.equal(bytes.get(fileId)?.id, id);
      return bytes.get(fileId).blob;
    },
    async stage(id, fileId, blob) {
      calls.push(['stage', id, fileId]);
      if (bytes.has(fileId) && bytes.get(fileId).id !== id) {
        throw Object.assign(Error('Foreign asset'), { code: 'INTEGRITY' });
      }
      bytes.set(fileId, { id, blob });
      return { id, fileId };
    },
    async save(record, { expectedVersion, requestId }) {
      calls.push(['save', record.id, requestId]);
      const version = jobs.get(record.id).version;
      if (version !== expectedVersion) throw Object.assign(Error('Conflict'), { code: 'CONFLICT', version });
      for (const file of record.documents) assert.equal(bytes.get(file.id)?.id, record.id);
      jobs.set(record.id, { record: structuredClone(record), version: version + 1 });
      return { id: record.id, version: version + 1, requestId };
    },
  };
  return { api: fieldArchive(archive, staff), jobs, calls, mine, theirs, unassigned, cancelled, unscheduled, draft };
}

test('Aplikátor vidí jen přidělenou realizaci a její povolené přílohy', async () => {
  const { api, calls, jobs, mine, theirs, unassigned, cancelled, unscheduled, draft } = await fixture();
  const list = await api.list();
  assert.deepEqual(list.map(({ id }) => id), [mine.id]);
  assert.doesNotMatch(JSON.stringify(list), /999|private|contract|C-private|test-worker/i);
  const loaded = await api.get(mine.id);
  assert.equal(loaded.version, 1);
  assert.equal(loaded.record.form.no, 'S-123');
  assert.equal(loaded.record.s.client.worksite, 'Test, 123');
  assert.equal(loaded.record.s.plan.cycles, 1256);
  assert.equal(loaded.record.form.remarks, undefined);
  assert.equal(loaded.record.form.customerStatement, '');
  assert.deepEqual(loaded.record.documents.map(({ kind }) => kind), ['photo']);
  assert.doesNotMatch(JSON.stringify(loaded), /\b999\b|private|nabidka\.pdf|smlouva\.pdf|test-worker/i);

  const photo = mine.documents[2];
  const image = new Blob(['Testovací foto'], { type: 'image/jpeg' });
  assert.equal(await (await api.file(mine.id, photo.id)).text(), photo.name);
  for (const subject of [theirs, unassigned, cancelled, unscheduled, draft]) {
    await assert.rejects(api.get(subject.id), { code: 'NOT_FOUND' });
    await assert.rejects(api.file(subject.id, subject.documents[2].id), { code: 'NOT_FOUND' });
    await assert.rejects(api.stage(subject.id, randomUUID(), image), { code: 'NOT_FOUND' });
    await assert.rejects(api.save({ id: subject.id }, { expectedVersion: 1, requestId: randomUUID() }), { code: 'NOT_FOUND' });
  }
  await assert.rejects(api.file(mine.id, mine.documents[0].id), { code: 'NOT_FOUND' });
  await assert.rejects(api.file(mine.id, theirs.documents[2].id), { code: 'NOT_FOUND' });
  await assert.rejects(api.stage(mine.id, mine.documents[1].id, image), { code: 'NOT_FOUND' });
  assert.equal(calls.length, 1);
  await assert.rejects(api.stage(mine.id, theirs.documents[2].id, image), { code: 'INTEGRITY' });
  jobs.get(mine.id).record.visit.workerId = other;
  await assert.rejects(api.file(mine.id, photo.id), { code: 'NOT_FOUND' });
  assert.deepEqual(await api.list(), []);
});

test('Uložení sloučí skutečnost a podepsaný protokol. Podvržené kancelářské údaje zůstanou beze změny', async () => {
  const { api, jobs, calls, mine } = await fixture();
  const { record } = await api.get(mine.id);
  const upload = document('photo', 'kontrola.jpg');
  const protocol = document('protocol', 'predani.pdf');
  await api.stage(mine.id, upload.id, new Blob(['synthetic image'], { type: 'image/jpeg' }));
  await api.stage(mine.id, protocol.id, new Blob(['synthetic PDF'], { type: 'application/pdf' }));

  Object.assign(record, {
    phase: 4, accepted: '1900-01-01', cancelled: true, sourceKey: 'different',
    input: {}, model: {}, estimate: {}, visit: { workerId: other, from: '1900-01-01' },
  });
  record.s.totals = { total: 1 };
  Object.assign(record.form, {
    no: 'Podvrh', actualCost: '0', billing: 'Nová adresa', extra: 'Přepsat',
    workDate: '2026-02-11', delivery: '2026-02-11', by: 'Test A', person: 'Test B',
    done: '100', depth: '80', cycles: '1300', outcome: 'clean', customerStatement: 'Zkušební předání',
    scopeConfirmation: JSON.stringify(['100', '80', '2026-02-11']),
  });
  record.documents[0].name = 'nepřepisovat.jpg';
  record.documents.push(upload, { ...protocol, signedAt: time, signatory: 'Podvrh', worker: 'Podvrh' });
  record.reports.push({
    version: 1, document: protocol.id, signedAt: time,
    fields: { actualCost: '0' }, visit: { workerId: other },
  });
  const options = { requestId: randomUUID(), expectedVersion: 1 };
  assert.deepEqual(await api.save(record, options), { id: mine.id, version: 2, requestId: options.requestId });
  const merged = jobs.get(mine.id).record;
  for (const key of ['s', 'input', 'model', 'estimate', 'visit', 'accepted', 'sourceKey', 'cancelled'])
    assert.deepEqual(merged[key], mine[key], key);
  for (const key of ['actualCost', 'billing', 'no', 'extra']) assert.equal(merged.form[key], mine.form[key], key);
  assert.equal(merged.form.cycles, '1300');
  assert.equal(merged.form.scopeConfirmation, record.form.scopeConfirmation);
  assert.equal((await api.get(mine.id)).record.form.scopeConfirmation, record.form.scopeConfirmation);
  assert.equal(merged.phase, 4);
  assert.deepEqual(merged.documents.slice(0, mine.documents.length), mine.documents);
  assert.equal(merged.reports[0].fields.no, mine.form.no);
  assert.equal(merged.reports[0].fields.actualCost, undefined);
  assert.equal(merged.reports[0].visit.from, mine.visit.from);
  assert.equal(merged.documents.at(-1).signatory, 'Test B');
  assert.equal(await (await api.file(mine.id, protocol.id)).text(), 'synthetic PDF');

  assert.deepEqual(await api.save(record, options), { id: mine.id, version: 2, requestId: options.requestId });
  assert.equal(calls.filter(([op]) => op === 'save').length, 1);
  await assert.rejects(api.save({ ...record, form: { ...record.form, remark: 'Jiné údaje' } }, options), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(api.save(record, { ...options, requestId: randomUUID() }), { code: 'CONFLICT', version: 2 });
  const signed = (await api.get(mine.id)).record;
  await assert.rejects(api.save({ ...signed, phase: 2 }, { expectedVersion: 2, requestId: randomUUID() }), { code: 'INVALID' });
  assert.doesNotMatch(JSON.stringify(await api.get(mine.id)), /fieldWrite|private|Podvrh/);
});

test('Změna stavu smlouvy, mazání a přidání nepovolených dokumentů jsou odmítnuté', async () => {
  const { api, mine, calls } = await fixture();
  const { record } = await api.get(mine.id);
  const options = { requestId: randomUUID(), expectedVersion: 1 };
  await assert.rejects(api.save({ ...record, phase: 1 }, options), { code: 'INVALID' });
  await assert.rejects(api.save({ ...record, phase: 4 }, options), { code: 'INVALID' });
  await assert.rejects(api.save({ ...record, documents: [] }, options), { code: 'INVALID' });
  await assert.rejects(api.save({ ...record, documents: [...record.documents, document('contract', 'new.pdf')] }, options), { code: 'INVALID' });
  await assert.rejects(api.save({ ...record, documents: [...record.documents, { ...mine.documents[0], kind: 'protocol' }] }, options), { code: 'INVALID' });
  assert.deepEqual(calls, []);
});
