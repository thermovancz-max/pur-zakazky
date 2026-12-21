'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const calc = require('../js/calculator.js');
const storageApi = require('../js/storage.js');
const offers = require('../js/offers.js');
const orders = require('../js/order-store.js');
const backup = require('../js/backup.js');
const { create: createSync } = require('../js/workspace-sync.js');

function memory() {
  const values = new Map(); let fail = () => false;
  return { values, get length() { return values.size; }, key: index => [...values.keys()][index] ?? null, getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (fail(key, String(value))) throw Error('QuotaExceededError'); values.set(key, String(value)); },
    removeItem: key => values.delete(key), setFailure(fn) { fail = fn; } };
}
const pdf = label => new Blob(['%PDF-1.7\n' + label + '\n%%EOF'], { type: 'application/pdf' });
const photo = () => new Blob([new Uint8Array([137,80,78,71,13,10,26,10]), 'synthetic-photo'], { type: 'image/png' });
function draft(state) {
  return { version: 1, id: state.draftMeta.id, job: state.job, rates: state.rates, meta: state.draftMeta };
}
function providers() {
  const databases = new Map(); let failure = null, corrupt = false;
  function provider(name, context) {
    const key = context.databaseName(name);
    if (!databases.has(key)) databases.set(key, name === 'jobs' ? { records: [], files: [] } : { files: [] });
    return { baseName: name, name: key,
      snapshot: async () => { context.assertCurrent(); return structuredClone(databases.get(key)); },
      async importSnapshot(value) {
        assert(context.staging);
        if (failure === name) throw Error('Synthetic ' + name + ' quota failure');
        databases.set(key, structuredClone(value));
        if (corrupt && name === 'pdfs') databases.get(key).files.pop();
      },
      async destroy() { assert(context.staging); databases.delete(key); },
    };
  }
  return { databases, provider, fail(name) { failure = name; }, corrupt() { corrupt = true; },
    createOrders: context => provider('jobs', context), createQuotes: context => provider('pdfs', context) };
}
function fixture() {
  const native = memory(), store = backup.storage(native), repos = providers();
  const states = ['První zákazník', 'Druhý zákazník'].map((customer, i) => {
    const state = storageApi.defaults(calc.DEFAULT, '2026-12-21');
    Object.assign(state.job, { customer, number: 'N' + (1001 + i), date: '2026-12-21', customerAddress: 'Krnov', address: 'Opava', distance: 30 });
    return state;
  });
  const files = [];
  function issue(state, label) {
    const calculation = calc.calculate(state.job, state.rates), model = offers.createOffer(state.job, state.rates, calculation, calc.compareVariants(state.job, state.rates));
    const blob = pdf(label), meta = { id: randomUUID(), name: label + '.pdf', size: blob.size };
    files.push({ id: meta.id, blob });
    return storageApi.addToArchive(store, state, model, calculation, { pdf: meta });
  }
  const q1 = issue(states[0], 'Prvni-V01');
  const revision = storageApi.revisionState(q1, calc.DEFAULT);
  revision.job.area += 10;
  const q2 = issue(revision, 'Prvni-V02'), q3 = issue(states[1], 'Druhy-V01');
  states[0] = revision;
  store.setItem(storageApi.KEYS.settings, JSON.stringify({ version: 1, rates: { ...states[1].rates, crewCost: 12345 } }));
  store.setItem(storageApi.KEYS.drafts, JSON.stringify(states.map(draft)));
  store.setItem(storageApi.KEYS.activeDraft, states[1].draftMeta.id);
  const records = states.map((state, index) => {
    const record = orders.create(orders.snapshot(state), '2026-12-21', randomUUID());
    record.updated = '2026-12-21T12:00:00Z'; record.phase = 2;
    record.archiveId = [q2, q3][index].id;
    return record;
  });
  const jobFiles = [];
  for (const [index, record] of records.entries()) {
    const file = { id: randomUUID(), name: 'Smlouva-' + index + '.pdf', kind: 'contract', at: record.updated, blob: pdf('original-contract-' + index) };
    const { blob, ...meta } = file; record.documents.push(meta); jobFiles.push(file);
  }
  const image = { id: randomUUID(), name: 'stavba.png', kind: 'photo', at: records[0].updated, blob: photo() };
  const { blob: imageBlob, ...imageMeta } = image; records[0].documents.push(imageMeta); jobFiles.push(image);
  repos.databases.set('jobs', { records, files: jobFiles }); repos.databases.set('pdfs', { files });
  native.setItem('pur-kalkulacka-mapy-key-v1', 'PRIVATE-MAPY-KEY-NOT-FOR-BACKUP');
  native.setItem('pur-private-reservation-v1', 'SERVER-CONFIRMATION-NOT-FOR-BACKUP');
  return { native, store, repos, states, records, files, jobFiles, archive: [q1, q2, q3],
    options: { storage: store, state: states[1], settingsRates: storageApi.readSettings(store, calc.DEFAULT),
      orders: repos.createOrders(backup.context(native)), quotes: repos.createQuotes(backup.context(native)) } };
}
async function restore(exported, target = memory(), repos = providers(), source = 'local') {
  const plan = await backup.inspect(exported.file, calc.DEFAULT);
  const result = await backup.import(plan, { source, nativeStorage: target, createOrders: repos.createOrders, createQuotes: repos.createQuotes });
  return { plan, result, target, repos, store: backup.storage(target) };
}

test('complete backup round-trips two offers, versions, jobs, exact PDF and photo bytes after a fresh load', async () => {
  const f = fixture(), originalArchive = f.store.getItem(storageApi.KEYS.archive);
  const pending = structuredClone(f.records[0]); pending.form.by = 'Neuložený pracovník';
  const exported = await backup.export({ ...f.options, currentRecord: pending });
  assert.deepEqual([exported.summary.drafts, exported.summary.quotes, exported.summary.jobs, exported.summary.files], [2,3,2,6]);
  const text = await exported.file.text();
  assert(!text.includes('PRIVATE-MAPY-KEY-NOT-FOR-BACKUP'));
  assert(!text.includes('SERVER-CONFIRMATION-NOT-FOR-BACKUP'));
  const restored = await restore(exported);
  const reloaded = storageApi.load(backup.storage(restored.target), calc.DEFAULT, '2026-12-22');
  assert.equal(reloaded.state.job.customer, 'Druhý zákazník');
  assert.equal(restored.store.getItem(storageApi.KEYS.archive), originalArchive);
  assert.equal(storageApi.readSettings(restored.store, calc.DEFAULT).crewCost, 12345);
  assert.equal(reloaded.state.rates.crewCost, f.states[1].rates.crewCost);
  const jobs = await restored.repos.createOrders(backup.context(restored.target)).snapshot();
  assert.equal(jobs.records.find(record => record.id === pending.id).form.by, pending.form.by);
  const quotes = await restored.repos.createQuotes(backup.context(restored.target)).snapshot();
  for (const file of f.files) assert.deepEqual(await quotes.files.find(found => found.id === file.id).blob.arrayBuffer(), await file.blob.arrayBuffer());
  for (const file of f.jobFiles) assert.deepEqual(await jobs.files.find(found => found.id === file.id).blob.arrayBuffer(), await file.blob.arrayBuffer());
  assert.equal(backup.isLocalCopy(restored.target), true);
});

test('different company and local records are accessible as two copies with original IDs and the previous live copy preserved', async () => {
  const f = fixture(), remoteRecord = structuredClone(f.records[0]); remoteRecord.form.extra = 'Firemní podmínka';
  const remoteDraft = draft(structuredClone(f.states[0])); remoteDraft.job.customer = 'Firemní zákazník';
  const company = { workspace: [{ key: 'settings', version: 7, value: { version: 1, rates: { ...f.states[0].rates, crewCost: 9999 } } },
      { key: 'draft:' + remoteDraft.id, version: 3, value: remoteDraft }],
    records: [{ record: remoteRecord, version: 5 }], quoteFiles: [], jobFiles: f.jobFiles };
  const exported = await backup.export({ ...f.options, remote: { snapshot: async () => company } });
  const target = memory(); target.setItem(storageApi.KEYS.settings, 'original-target-data');
  const old = backup.storage(target);
  const restored = await restore(exported, target);
  assert.equal(restored.plan.copies.length, 2);
  assert.equal(restored.result.copies.length, 2);
  assert.equal(storageApi.readSettings(restored.store, calc.DEFAULT).crewCost, 12345);
  assert.equal((await restored.repos.createOrders(backup.context(target)).snapshot()).records.find(record => record.id === remoteRecord.id).form.extra, '');
  const companyCopy = restored.result.copies.find(copy => copy.source === 'company');
  await backup.activate(companyCopy.id, { nativeStorage: target });
  const companyStore = backup.storage(target);
  assert.equal(storageApi.readSettings(companyStore, calc.DEFAULT).crewCost, 9999);
  assert.equal(storageApi.listDrafts(companyStore).find(record => record.id === remoteDraft.id).state.job.customer, 'Firemní zákazník');
  assert.equal((await restored.repos.createOrders(backup.context(target)).snapshot()).records.find(record => record.id === remoteRecord.id).form.extra, 'Firemní podmínka');
  assert.throws(() => old.setItem(storageApi.KEYS.settings, 'stale-write'), /jiná kopie/);
  await backup.activate(null, { nativeStorage: target });
  assert.equal(target.getItem(storageApi.KEYS.settings), 'original-target-data');
  assert.equal(backup.isLocalCopy(target), false);
});

test('legacy concept-only JSON remains importable and keeps company rates separate from the concept snapshot', async () => {
  const f = fixture();
  const old = storageApi.exportBackup(f.states[0], { settingsRates: f.options.settingsRates });
  const plan = await backup.inspect(old, calc.DEFAULT);
  assert.equal(plan.kind, 'legacy');
  assert.equal(plan.state.companySettings.crewCost, 12345);
  assert.equal(plan.state.rates.crewCost, f.states[0].rates.crewCost);
});

test('missing referenced originals stop export and a damaged blob, count or reference stops inspect before any restore writes', async () => {
  const f = fixture();
  const exported = await backup.export(f.options);
  f.repos.databases.get('pdfs').files.pop();
  await assert.rejects(backup.export(f.options), /Chybí původní PDF/);
  for (const corrupt of [value => { value.blobs[0].base64 = '!'.repeat(value.blobs[0].base64.length); },
    value => { value.counts.blobs++; }, value => { value.local.jobFiles[0].blobId = 'missing'; },
    value => { value.local.records[0].documents[0].id = randomUUID(); },
    value => { delete value.local.records[0].form.extra; },
    value => { value.local.quoteFiles[0].id = 'invalid-pdf-id'; }]) {
    const value = JSON.parse(await exported.file.text()); corrupt(value);
    await assert.rejects(backup.inspect(JSON.stringify(value), calc.DEFAULT));
  }
});

test('historical offers without an original PDF are explicitly identified, never regenerated', async () => {
  const f = fixture();
  const archived = JSON.parse(f.store.getItem(storageApi.KEYS.archive)); delete archived[0].pdf;
  f.store.setItem(storageApi.KEYS.archive, JSON.stringify(archived));
  const exported = await backup.export(f.options);
  assert.match(exported.summary.notes.join(' '), /1 historických nabídek nemá uložené původní PDF/);
  const restored = await restore(exported);
  assert.equal(storageApi.readArchive(restored.store, { raw: true })[0].pdf, undefined);
});

for (const stage of ['provider', 'readback', 'pointer']) {
  test(stage + ' failure never activates partial data and preserves the previous live storage and databases', async () => {
    const f = fixture(), exported = await backup.export(f.options), target = memory(), repos = providers();
    target.setItem(storageApi.KEYS.settings, 'original settings');
    repos.databases.set('jobs', { records: [{ id: 'existing-original' }], files: [] });
    const original = structuredClone(repos.databases.get('jobs'));
    if (stage === 'provider') repos.fail('pdfs');
    if (stage === 'readback') repos.corrupt();
    if (stage === 'pointer') target.setFailure(key => key === 'pur-kalkulacka-backup-active-v1');
    const plan = await backup.inspect(exported.file, calc.DEFAULT);
    await assert.rejects(backup.import(plan, { source: 'local', nativeStorage: target, createOrders: repos.createOrders, createQuotes: repos.createQuotes }), /Dosavadní data zůstala zachovaná/);
    assert.equal(backup.context(target).id, null);
    assert.equal(target.getItem(storageApi.KEYS.settings), 'original settings');
    assert.deepEqual(repos.databases.get('jobs'), original);
    assert.equal([...repos.databases.keys()].filter(key => key.includes('-backup-')).length, 0);
  });
}

test('a stale export is rejected and paused synchronization cannot publish restored data or resume the former copy', async () => {
  const f = fixture();
  await assert.rejects(backup.export({ ...f.options, unchanged: () => false }), /během přípravy změnila/);
  const native = memory(), store = backup.storage(native), calls = [];
  store.setItem(storageApi.KEYS.settings, JSON.stringify({ version: 1, rates: { supplier: 'Místní' } }));
  const data = new Map();
  const fetchImpl = async (path, request = {}) => {
    calls.push(request.method || 'GET');
    if (request.method !== 'POST') return Response.json({ items: [...data.values()] });
    const body = JSON.parse(request.body), versions = {};
    for (const item of body.changes) { versions[item.key] = item.expectedVersion + 1; data.set(item.key, { key: item.key, version: versions[item.key], value: item.value }); }
    return Response.json({ versions });
  };
  const sync = createSync({ storage: store, fetchImpl, debounceMs: 1 });
  await sync.start();
  const resume = await sync.pause(), before = calls.length;
  store.setItem(storageApi.KEYS.settings, JSON.stringify({ version: 1, rates: { supplier: 'Pending local' } }));
  sync.changed(); await sync.flush();
  assert.equal(calls.length, before);
  await restore(await backup.export(f.options), native);
  resume(); await sync.flush(); await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(calls.length, before);
  const restoredSync = createSync({ storage: backup.storage(native), fetchImpl });
  await restoredSync.start(); restoredSync.changed(); await restoredSync.flush();
  assert.equal(calls.length, before);
});

test('workspace export reads all company jobs and original files, including uncached records, using GET only', async () => {
  const f = fixture(), calls = [];
  const workspace = [{ key: 'settings', version: 1, value: { version: 1, rates: f.options.settingsRates } },
    ...f.states.map(state => ({ key: 'draft:' + state.draftMeta.id, version: 1, value: draft(state) })),
    ...f.archive.map(record => ({ key: 'quote:' + record.id, version: 1, value: record }))];
  const fetchImpl = async (path, request) => {
    calls.push({ path, method: request.method });
    assert.equal(request.method, 'GET');
    assert.equal(request.headers['X-PUR-Context'], 'office');
    if (path === '/api/workspace') return Response.json({ items: workspace });
    if (path === '/api/evidence') return Response.json({ items: f.records.map(record => ({ id: record.id, version: 4 })) });
    const quoteId = /^\/api\/workspace\/quotes\/([^/]+)\/pdf$/.exec(path)?.[1];
    if (quoteId) {
      const record = f.archive.find(record => record.id === quoteId);
      return new Response(f.files.find(file => file.id === record.pdf.id).blob);
    }
    const match = /^\/api\/evidence\/([^/]+)(?:\/files\/([^/]+))?$/.exec(path);
    if (match) {
      const record = f.records.find(record => record.id === match[1]);
      if (!match[2]) return Response.json({ record, version: 4 });
      assert(record.documents.some(file => file.id === match[2]));
      return new Response(f.jobFiles.find(file => file.id === match[2]).blob);
    }
    throw Error('Unexpected request: ' + path);
  };
  const exported = await backup.export({ ...f.options,
    orders: { snapshot: async () => ({ records: [], files: [] }) },
    quotes: { snapshot: async () => ({ files: [] }) },
    remote: backup.remote({ fetch: fetchImpl, workspace: true, evidence: true }) });
  assert.equal(exported.summary.jobs, 2);
  assert.equal(exported.summary.quotes, 3);
  assert.equal(exported.summary.files, 6);
  for (const record of f.records) assert(calls.some(call => call.path === '/api/evidence/' + record.id));
  assert.equal(calls.filter(call => call.path === '/api/workspace').length, 2, 'the remote version set is checked again after downloading files');
  const restored = await restore(exported);
  assert.deepEqual((await restored.repos.createOrders(backup.context(restored.target)).snapshot()).records.map(record => record.id).sort(), f.records.map(record => record.id).sort());
});


// A deterministic Web Locks boundary; all backup switching/deletion still uses
// the real implementation and the same lock name as production tabs.
function copyLocks() {
  let queue = Promise.resolve();
  return { request(name, action) {
    assert.equal(name, 'pur-backup-switch');
    const result = queue.then(action);
    queue = result.catch(() => {});
    return result;
  } };
}
async function inactiveCopy() {
  const f = fixture(), exported = await backup.export(f.options), target = memory(), repos = providers();
  target.setItem('original-preserved', 'original');
  const first = await restore(exported, target, repos);
  first.store.setItem('custom-copy-setting', 'also removed');
  const second = await restore(exported, target, repos);
  return { ...second, inactiveId: first.result.id, activeId: second.result.id, locks: copyLocks(),
    removeOptions: { nativeStorage: target, createOrders: repos.createOrders, createQuotes: repos.createQuotes } };
}

test('restoring either source preserves numbers learned by a real workspace pull before a later remote deletion', async () => {
  const native = memory(), store = backup.storage(native), loaded = storageApi.load(store, calc.DEFAULT, '2026-12-21');
  Object.assign(loaded.state.job, { customer: 'Klient', address: 'Opava', customerAddress: 'Krnov', distance: 30 });
  assert.equal(loaded.state.job.number, 'N0001');
  assert.equal(loaded.save(loaded.state, { writeSettings: true, settingsRates: loaded.state.rates }).ok, true);
  const other = storageApi.newOffer(loaded.state, calc.DEFAULT, '2026-12-21'); other.job.number = 'N0002';
  const archived = { id: 'remote-quote-two', savedAt: '2026-12-21T12:00:00Z', state: other, quote: { price: 100, total: 112 },
    seriesId: 'remote-series-two', revision: 1, baseQuoteId: null, versionId: 'remote-quote-two' };
  const remote = new Map([
    ['settings', { key: 'settings', version: 1, value: JSON.parse(store.getItem(storageApi.KEYS.settings)) }],
    ...storageApi.readDraftRecords(store).map(value => ['draft:' + value.id, { key: 'draft:' + value.id, version: 1, value }]),
    ['quote:' + archived.id, { key: 'quote:' + archived.id, version: 1, value: archived }],
  ]);
  const sync = createSync({ storage: store, fetchImpl: async (url, options) => {
    assert.equal(url, '/api/workspace'); assert.notEqual(options.method, 'POST');
    return Response.json({ items: [...remote.values()] });
  } });
  await sync.start();
  assert.equal(storageApi.readArchive(store)[0].state.job.number, 'N0002');
  const reloaded = storageApi.load(store, calc.DEFAULT, '2026-12-21');
  assert.equal(reloaded.save(reloaded.state).ok, true);
  assert.equal(storageApi.readOfferNumbering(store).last, 2, 'a successful pull remembers every observed remote number');
  remote.set('quote:' + archived.id, { key: 'quote:' + archived.id, version: 2, value: null });
  const before = store.getItem(storageApi.KEYS.archive);
  const exported = await backup.export({ storage: store, state: reloaded.state, settingsRates: reloaded.state.rates,
    orders: { snapshot: async () => ({ records: [], files: [] }) }, quotes: { snapshot: async () => ({ files: [] }) },
    remote: { snapshot: async () => ({ workspace: [...remote.values()], records: [], quoteFiles: [], jobFiles: [] }) } });
  assert.equal(store.getItem(storageApi.KEYS.archive), before, 'export does not apply the remote deletion to live data');
  assert.equal(storageApi.readOfferNumbering(store).last, 2);
  for (const source of ['local', 'company']) {
    const restored = await restore(exported, memory(), providers(), source);
    const active = storageApi.load(restored.store, calc.DEFAULT, '2026-12-21');
    assert.equal(storageApi.readOfferNumbering(restored.store).last, 2);
    assert.equal(storageApi.newOffer(active.state, calc.DEFAULT, '2026-12-21', restored.store).job.number, 'N0003');
    assert.equal(storageApi.readArchive(restored.store).length, source === 'company' ? 0 : 1);
  }
});

test('both restored copies retain the maximum from hidden drafts, company jobs and the saved counter without changing source documents', async () => {
  const f = fixture(), remoteDraft = draft(structuredClone(f.states[1])); remoteDraft.job.number = 'N5000';
  const remoteState = storageApi.newOffer(f.states[0], calc.DEFAULT, '2026-12-21');
  Object.assign(remoteState.job, { number: 'N9000', customer: 'Vzdálená zakázka', address: 'Opava', customerAddress: 'Krnov', distance: 30 });
  const remoteJob = orders.create(orders.snapshot(remoteState), '2026-12-21', randomUUID());
  remoteJob.updated = '2026-12-21T12:00:00Z';
  const remote = { snapshot: async () => ({ workspace: [{ key: 'draft:' + remoteDraft.id, version: 2, value: remoteDraft }],
    records: [{ record: remoteJob, version: 1 }], quoteFiles: [], jobFiles: [] }) };
  for (const counter of [6000, 12000]) {
    f.store.setItem(storageApi.KEYS.offerNumber, JSON.stringify({ version: 1, last: counter }));
    const exported = await backup.export({ ...f.options, remote });
    for (const source of ['local', 'company']) {
      const restored = await restore(exported, memory(), providers(), source);
      assert.equal(storageApi.readOfferNumbering(restored.store).last, Math.max(counter, 9000));
      const job = (await restored.repos.createOrders(backup.context(restored.target)).snapshot()).records.find(job => job.id === remoteJob.id);
      assert.deepEqual(job, JSON.parse(JSON.stringify(remoteJob)));
      const active = storageApi.load(restored.store, calc.DEFAULT, '2026-12-21');
      assert.equal(storageApi.newOffer(active.state, calc.DEFAULT, '2026-12-21', restored.store).job.number, 'N' + (Math.max(counter, 9000) + 1));
    }
  }
});

test('malformed UI text and nested job structures are rejected before restore, including the reported contractTerm case', async () => {
  const f = fixture(), exported = await backup.export(f.options);
  const corruptions = [
    record => { record.form.contractTerm = 42; }, record => { record.form.customerStatement = {}; },
    record => { record.form.workDate = 42; }, record => { record.form.team = ['A']; },
    record => { record.s.issued = 42; }, record => { record.s.client.name = {}; },
    record => { record.s.supplier.contact = []; }, record => { record.s.plan = []; },
    record => { record.visit = { from: ['2026-12-21'] }; }, record => { record.events = [null]; },
    record => { record.model.items = {}; }, record => { record.model.scope.layers = 5; },
    record => { record.evidence = { documents: 'invalid' }; }, record => { record.form.done = []; },
  ];
  for (const corrupt of corruptions) {
    const data = JSON.parse(await exported.file.text()); corrupt(data.local.records[0]);
    await assert.rejects(backup.inspect(JSON.stringify(data), calc.DEFAULT));
  }
  const malformed = structuredClone(f.records[0]); malformed.form.contractTerm = 42;
  await assert.rejects(backup.export({ ...f.options, currentRecord: malformed }), /contractTerm.*text/);
});

test('missing historical optional form fields survive unchanged and signed contract metadata is validated without changing PDF bytes', async () => {
  const f = fixture(), first = f.records[0];
  delete first.form.contractTerm; delete first.form.customerStatement; delete first.form.scopeConfirmation;
  first.form.hours = 3; // Older numeric fields are safe because the UI parses them explicitly.
  const second = f.records[1], file = second.documents.find(file => file.kind === 'contract');
  const snapshot = orders.contractSnapshot(second);
  file.contractSnapshot = snapshot;
  second.contractReconciliations = [{ documentId: file.id, at: '2026-12-21T12:30:00Z', snapshot: structuredClone(snapshot) }];
  const exported = await backup.export(f.options), restored = await restore(exported);
  const data = await restored.repos.createOrders(backup.context(restored.target)).snapshot();
  assert.equal(Object.hasOwn(data.records[0].form, 'contractTerm'), false);
  assert.equal(Object.hasOwn(data.records[0].form, 'customerStatement'), false);
  assert.equal(data.records[0].form.hours, 3);
  assert.deepEqual(data.records[1].documents, JSON.parse(JSON.stringify(second.documents)));
  assert.deepEqual(data.records[1].contractReconciliations, JSON.parse(JSON.stringify(second.contractReconciliations)));
  for (const original of f.jobFiles) assert.deepEqual(await data.files.find(file => file.id === original.id).blob.arrayBuffer(), await original.blob.arrayBuffer());
  for (const corrupt of [record => { record.documents[0].contractSnapshot.contractTerm = 42; },
    record => { record.documents[0].contractSnapshot.source.client = []; },
    record => { record.contractReconciliations[0].documentId = 'unknown'; },
    record => { record.contractReconciliations[0].snapshot.extra = {}; }]) {
    const value = JSON.parse(await exported.file.text()); corrupt(value.local.records[1]);
    await assert.rejects(backup.inspect(JSON.stringify(value), calc.DEFAULT));
  }
});

test('removing an inactive restored copy deletes its entire namespace and both databases while preserving active and original data', async () => {
  const f = await inactiveCopy(), activeRaw = [...f.target.values].filter(([key]) => key.startsWith('pur-backup-copy:' + f.activeId + ':'));
  const originalJobs = { records: [{ id: 'original' }], files: [] }; f.repos.databases.set('jobs', originalJobs);
  assert.deepEqual(await backup.removeCopy(f.inactiveId, { ...f.removeOptions, locks: f.locks }), { id: f.inactiveId, removed: true });
  assert.equal(backup.context(f.target).id, f.activeId);
  assert.equal(f.target.getItem('original-preserved'), 'original');
  assert.deepEqual(f.repos.databases.get('jobs'), originalJobs);
  assert.deepEqual([...f.target.values].filter(([key]) => key.startsWith('pur-backup-copy:' + f.activeId + ':')), activeRaw);
  assert.equal([...f.target.values.keys()].some(key => key.startsWith('pur-backup-copy:' + f.inactiveId + ':')), false);
  for (const name of ['jobs', 'pdfs']) {
    assert.equal(f.repos.databases.has(name + '-backup-' + f.inactiveId), false);
    assert.equal(f.repos.databases.has(name + '-backup-' + f.activeId), true);
  }
  assert.equal(backup.listCopies(f.target).some(copy => copy.id === f.inactiveId), false);
  await assert.rejects(backup.activate(f.inactiveId, { nativeStorage: f.target, locks: f.locks }), /není v seznamu/);
});

test('deletion protects the active copy and original data and refuses browsers without a cross-tab lock before any writes', async () => {
  const f = await inactiveCopy(), before = [...f.target.values], databases = [...f.repos.databases.keys()];
  await assert.rejects(backup.removeCopy(null, { ...f.removeOptions, locks: f.locks }), /Původní data nelze odstranit/);
  await assert.rejects(backup.removeCopy(f.activeId, { ...f.removeOptions, locks: f.locks }), /Právě otevřenou kopii/);
  await assert.rejects(backup.removeCopy(f.inactiveId, { ...f.removeOptions, locks: null }), /nepodporuje bezpečné odstranění/);
  assert.deepEqual([...f.target.values], before);
  assert.deepEqual([...f.repos.databases.keys()], databases);
});

test('a partially failed deletion is visibly pending, cannot be activated and can be safely retried after reload', async () => {
  const f = await inactiveCopy();
  const brokenQuotes = context => ({ ...f.repos.createQuotes(context), destroy: async () => { throw Error('Synthetic blocked database'); } });
  await assert.rejects(backup.removeCopy(f.inactiveId, { ...f.removeOptions, createQuotes: brokenQuotes, locks: f.locks }),
    error => error.code === 'BACKUP_REMOVE_INCOMPLETE' && error.deletionPending === true);
  assert.equal(backup.listCopies(f.target).find(copy => copy.id === f.inactiveId).deletionPending, true);
  assert.equal(f.target.getItem('pur-backup-copy:' + f.inactiveId + ':ready'), '0');
  assert.equal(f.repos.databases.has('jobs-backup-' + f.inactiveId), false);
  assert.equal(f.repos.databases.has('pdfs-backup-' + f.inactiveId), true);
  await assert.rejects(backup.activate(f.inactiveId, { nativeStorage: f.target, locks: f.locks }), /odstraňuje/);
  assert.equal(backup.context(f.target).id, f.activeId);
  await backup.removeCopy(f.inactiveId, { ...f.removeOptions, locks: copyLocks() });
  assert.equal(backup.listCopies(f.target).some(copy => copy.id === f.inactiveId), false);
  assert.equal(f.repos.databases.has('pdfs-backup-' + f.inactiveId), false);
});

test('marker and final registry failures never expose a partial copy and unfinished removal remains retryable', async () => {
  for (const stage of ['marker', 'registry']) {
    const f = await inactiveCopy();
    f.target.setFailure(key => key === (stage === 'marker' ? 'pur-backup-copy:' + f.inactiveId + ':ready' : 'pur-kalkulacka-backup-copies-v1'));
    await assert.rejects(backup.removeCopy(f.inactiveId, { ...f.removeOptions, locks: f.locks }));
    assert.equal(backup.context(f.target).id, f.activeId);
    if (stage === 'marker') {
      assert.equal(backup.listCopies(f.target).find(copy => copy.id === f.inactiveId).deletionPending, undefined);
      assert.equal(f.target.getItem('pur-backup-copy:' + f.inactiveId + ':ready'), '1');
      assert.equal(f.repos.databases.has('jobs-backup-' + f.inactiveId), true);
    } else {
      assert.equal(backup.listCopies(f.target).find(copy => copy.id === f.inactiveId).deletionPending, true);
      await assert.rejects(backup.activate(f.inactiveId, { nativeStorage: f.target, locks: f.locks }), /odstraňuje/);
    }
    f.target.setFailure(() => false);
    await backup.removeCopy(f.inactiveId, { ...f.removeOptions, locks: f.locks });
    assert.equal(backup.listCopies(f.target).some(copy => copy.id === f.inactiveId), false);
  }
});

test('activation from another tab cannot race an asynchronous copy deletion', async () => {
  const f = await inactiveCopy(); let entered, finish;
  const started = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { finish = resolve; });
  const delayedOrders = context => {
    const provider = f.repos.createOrders(context);
    return { ...provider, async destroy() { entered(); await gate; await provider.destroy(); } };
  };
  const removing = backup.removeCopy(f.inactiveId, { ...f.removeOptions, createOrders: delayedOrders, locks: f.locks });
  await started;
  let activated = false;
  const opening = backup.activate(f.inactiveId, { nativeStorage: f.target, locks: f.locks }).then(() => { activated = true; });
  const rejected = assert.rejects(opening, /není v seznamu/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(activated, false);
  assert.equal(backup.context(f.target).id, f.activeId);
  finish(); await removing; await rejected;
  assert.equal(backup.context(f.target).id, f.activeId);
});


test('removing an inactive copy frees space even when localStorage has no spare bytes for another flag', async () => {
  const f = await inactiveCopy();
  const bytes = values => [...values].reduce((sum, [key, value]) => sum + Buffer.byteLength(key + value), 0);
  const quota = bytes(f.target.values);
  f.target.setFailure((key, value) => {
    const next = new Map(f.target.values); next.set(key, value);
    return bytes(next) > quota;
  });
  await backup.removeCopy(f.inactiveId, { ...f.removeOptions, locks: f.locks });
  assert(bytes(f.target.values) < quota);
  assert.equal(backup.context(f.target).id, f.activeId);
  assert.equal(backup.listCopies(f.target).some(copy => copy.id === f.inactiveId), false);
});


test('complete restore rejects malformed draft metadata from every source before activation', async () => {
  const f = fixture(), exported = await backup.export(f.options), original = await exported.file.text();
  const cases = ['createdAt', 'updatedAt'].flatMap(key => [42, null, [], {}, true].map(invalid => ({ key, invalid })));
  cases.push(...[42, null, [], {}, 'false', 'true'].map(invalid => ({ key: 'archived', invalid })));
  for (const source of ['local', 'editor', 'company']) for (const { key, invalid } of cases) {
      const value = JSON.parse(original), drafts = JSON.parse(value.local.storage[storageApi.KEYS.drafts]);
      if (source === 'local') {
        drafts[0].meta[key] = invalid;
        value.local.storage[storageApi.KEYS.drafts] = JSON.stringify(drafts);
      } else if (source === 'editor') value.local.editor.state.draftMeta[key] = invalid;
      else {
        drafts[0].meta[key] = invalid;
        value.company = { workspace: [{ key: 'draft:' + drafts[0].id, version: 1, value: drafts[0] }],
          records: [], quoteFiles: [], jobFiles: [] };
        value.counts.companyItems = 1;
      }
      const target = memory(), repos = providers(); target.setItem('original-preserved', 'original');
      const file = new File([JSON.stringify(value)], 'invalid-draft-metadata.json', { type: 'application/json' });
      await assert.rejects(restore({ file }, target, repos), undefined, source + ' ' + key + ' ' + JSON.stringify(invalid));
      assert.deepEqual([...target.values], [['original-preserved', 'original']]);
      assert.equal(repos.databases.size, 0);
    }
});

test('complete backup keeps legacy missing and empty draft timestamps readable without rewriting their source metadata', async () => {
  const f = fixture(), drafts = JSON.parse(f.store.getItem(storageApi.KEYS.drafts));
  delete drafts[0].meta.createdAt; delete drafts[0].meta.updatedAt;
  drafts[1].meta.createdAt = ''; drafts[1].meta.updatedAt = '';
  f.states[1].draftMeta.createdAt = ''; f.states[1].draftMeta.updatedAt = '';
  const raw = JSON.stringify(drafts); f.store.setItem(storageApi.KEYS.drafts, raw);
  const exported = await backup.export(f.options);
  assert.equal(JSON.parse(await exported.file.text()).local.storage[storageApi.KEYS.drafts], raw);
  assert.equal(f.store.getItem(storageApi.KEYS.drafts), raw);
  const restored = await restore(exported), restoredRaw = restored.store.getItem(storageApi.KEYS.drafts);
  assert.equal(restoredRaw, raw);
  assert.deepEqual(storageApi.listDrafts(restored.store).map(record => record.id), drafts.map(record => record.id).sort());
  assert.equal(restored.store.getItem(storageApi.KEYS.drafts), restoredRaw);
});

test('backup after a synchronized quote tombstone never recycles its previously observed offer number', async () => {
  const native = memory(), store = backup.storage(native), loaded = storageApi.load(store, calc.DEFAULT, '2026-12-21');
  Object.assign(loaded.state.job, { customer: 'Klient', address: 'Opava', customerAddress: 'Krnov', distance: 30 });
  assert.equal(loaded.save(loaded.state, { writeSettings: true, settingsRates: loaded.state.rates }).ok, true);
  const other = storageApi.newOffer(loaded.state, calc.DEFAULT, '2026-12-21'); other.job.number = 'N0002';
  const archived = { id: 'remote-deleted-two', savedAt: '2026-12-21T12:00:00Z', state: other, quote: { price: 100, total: 112 },
    seriesId: 'remote-series-two', revision: 1, baseQuoteId: null, versionId: 'remote-deleted-two' };
  const remote = new Map([
    ['settings', { key: 'settings', version: 1, value: JSON.parse(store.getItem(storageApi.KEYS.settings)) }],
    ...storageApi.readDraftRecords(store).map(value => ['draft:' + value.id, { key: 'draft:' + value.id, version: 1, value }]),
    ['quote:' + archived.id, { key: 'quote:' + archived.id, version: 1, value: archived }],
  ]);
  const sync = createSync({ storage: store, fetchImpl: async (url, options) => {
    assert.equal(url, '/api/workspace'); assert.notEqual(options.method, 'POST');
    return Response.json({ items: [...remote.values()] });
  } });
  await sync.start();
  assert.deepEqual(storageApi.readArchive(store, { raw: true }), [archived], 'frozen offer data is unchanged');
  remote.set('quote:' + archived.id, { key: 'quote:' + archived.id, version: 2, value: null });
  await sync.flush();
  assert.deepEqual(storageApi.readArchive(store), []);
  const exported = await backup.export({ storage: store, state: loaded.state, settingsRates: loaded.state.rates,
    orders: { snapshot: async () => ({ records: [], files: [] }) }, quotes: { snapshot: async () => ({ files: [] }) },
    remote: { snapshot: async () => ({ workspace: [...remote.values()], records: [], quoteFiles: [], jobFiles: [] }) } });
  const restored = await restore(exported), active = storageApi.load(restored.store, calc.DEFAULT, '2026-12-21');
  assert.equal(storageApi.newOffer(active.state, calc.DEFAULT, '2026-12-21', restored.store).job.number, 'N0003');
});
