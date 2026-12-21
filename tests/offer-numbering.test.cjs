'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../js/storage.js');
const calculator = require('../js/calculator.js');
const offers = require('../js/offers.js');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT } = calculator;
const date = '2026-12-21';
function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
}
function issue(store, state, options) {
  const result = calculator.calculate(state.job, state.rates);
  return storage.addToArchive(store, state,
    offers.createOffer(state.job, state.rates, result, calculator.compareVariants(state.job, state.rates)), result, options);
}
function identity(app) {
  app.input('job_customer', 'Alena Novotná');
  app.input('job_address', 'Jeseník');
  app.input('job_distance', '90');
}

test('first draft reserves N0001 before the editor saves, and reopening or refreshing preserves it', () => {
  const store = memory();
  const first = storage.load(store, DEFAULT, date);
  assert.equal(first.warning, '');
  assert.equal(first.state.job.number, 'N0001');
  assert.equal(store.getItem(storage.KEYS.settings), null, 'Load must not seed company settings before workspace sync exists');
  assert.equal(first.save(first.state).ok, true);
  assert.equal(storage.readDraftRecords(store)[0].job.number, 'N0001');
  const id = first.state.draftMeta.id;
  assert.equal(storage.load(store, DEFAULT, date).state.job.number, 'N0001');
  assert.equal(storage.openDraft(store, id, DEFAULT, date).state.job.number, 'N0001');
  assert.equal(storage.readOfferNumbering(store).last, 1);
  const next = storage.newOffer(first.state, DEFAULT, date, store);
  assert.equal(next.job.number, 'N0002');
  assert.equal(first.save(next).ok, true);
  assert.equal(storage.load(store, DEFAULT, date).state.job.number, 'N0002');
  assert.equal(storage.openDraft(store, id, DEFAULT, date).state.job.number, 'N0001');
});

test('existing unnumbered legacy and collection drafts receive a number, while manual numbers retain their exact text', () => {
  const legacy = { version: 1, job: { customer: 'Původní zákazník', number: '' } };
  const store = memory({ [storage.KEYS.draft]: JSON.stringify(legacy) });
  const first = storage.load(store, DEFAULT, date);
  assert.equal(first.state.job.number, 'N0001');
  assert.equal(storage.load(store, DEFAULT, date).state.job.number, 'N0001');
  assert.equal(store.getItem(storage.KEYS.legacyDraftBackup), JSON.stringify(legacy));
  first.state.job.number = '   '; // A pre-upgrade collection may also contain an empty field.
  assert.equal(first.save(first.state).ok, true);
  const migrated = storage.load(store, DEFAULT, date);
  assert.equal(migrated.state.job.number, 'N0002');
  migrated.state.job.number = '  Zakázka 2026/7  ';
  assert.equal(migrated.save(migrated.state).ok, true);
  assert.equal(storage.load(store, DEFAULT, date).state.job.number, '  Zakázka 2026/7  ');
});

test('allocation considers every draft and archive, uses at least four digits, and never lowers its counter', () => {
  const store = memory(), first = storage.load(store, DEFAULT, date);
  first.state.job.number = 'N0099';
  assert.equal(first.save(first.state).ok, true);
  storage.archiveDraft(store, first.state.draftMeta.id);
  const archived = issue(store, first.state);
  store.setItem(storage.KEYS.offerNumber, JSON.stringify({ version: 1, last: 10 }));
  assert.equal(storage.newOffer(first.state, DEFAULT, date, store).job.number, 'N0100');
  storage.removeFromArchive(store, archived.id);
  store.setItem(storage.KEYS.drafts, '[]');
  store.removeItem(storage.KEYS.activeDraft);
  assert.equal(storage.newOffer(first.state, DEFAULT, date, store).job.number, 'N0101');
  storage.restoreOfferNumbering(store, { version: 1, last: 9999 });
  assert.equal(storage.newOffer(first.state, DEFAULT, date, store).job.number, 'N10000');
  storage.restoreOfferNumbering(store, { version: 1, last: 5 });
  assert.equal(storage.newOffer(first.state, DEFAULT, date, store).job.number, 'N10001');
});

test('removing a legacy archive remembers its number even before any automatic allocation', () => {
  const state = storage.defaults(DEFAULT);
  state.job.number = 'N0450';
  const legacy = { id: 'legacy-number', state, quote: { price: 100 }, savedAt: date };
  const store = memory({ [storage.KEYS.archive]: JSON.stringify([legacy]) });
  storage.removeFromArchive(store, legacy.id);
  assert.equal(storage.load(store, DEFAULT, date).state.job.number, 'N0451');
});

test('a revision retains its offer number; a duplicate receives a new one without altering old records', () => {
  const store = memory(), first = storage.load(store, DEFAULT, date);
  const original = issue(store, first.state), originalBytes = JSON.stringify(storage.readArchive(store, { raw: true })[0]);
  const revision = storage.revisionState(original, DEFAULT, store);
  assert.equal(revision.job.number, 'N0001');
  assert.equal(first.save(revision).ok, true);
  revision.job.area += 1;
  const second = issue(store, revision);
  assert.equal(second.state.job.number, 'N0001');
  assert.equal(second.revision, 2);
  const duplicate = storage.duplicateState(second, DEFAULT, date, store);
  assert.equal(duplicate.job.number, 'N0002');
  assert.notEqual(duplicate.draftMeta.seriesId, second.seriesId);
  assert.equal(duplicate.job.customer, '');
  assert.equal(JSON.stringify(storage.readArchive(store, { raw: true }).find(record => record.id === original.id)), originalBytes);
});

test('a revision of a historical unnumbered offer gets a number only in its new draft', () => {
  const old = storage.defaults(DEFAULT);
  const historical = { id: 'historical-without-number', state: old, quote: { price: 100 }, savedAt: date };
  const original = JSON.stringify([historical]);
  const store = memory({ [storage.KEYS.archive]: original });
  const record = storage.readArchive(store)[0];
  const revision = storage.revisionState(record, DEFAULT, store);
  assert.equal(revision.job.number, 'N0001');
  assert.equal(revision.draftMeta.baseQuoteId, record.id);
  assert.equal(store.getItem(storage.KEYS.archive), original);
});

test('known collisions are rejected before PDF reservation and again after a remote offer arrives', () => {
  const store = memory(), first = storage.load(store, DEFAULT, date);
  const meta = storage.revisionMetadata(store, first.state);
  const other = storage.newOffer(first.state, DEFAULT, date, store);
  other.job.number = 'n0001';
  assert.equal(first.save(other).ok, true);
  assert.throws(() => storage.revisionMetadata(store, first.state), { code: 'OFFER_NUMBER_CONFLICT' });
  assert.equal(storage.readArchive(store).length, 0);
  other.job.number = 'N0002';
  assert.equal(first.save(other).ok, true);
  const remoteStore = memory(), remote = storage.load(remoteStore, DEFAULT, date);
  const peer = issue(remoteStore, remote.state);
  const archive = JSON.stringify([peer]);
  store.setItem(storage.KEYS.archive, archive);
  assert.throws(() => issue(store, first.state, { revisionMeta: meta }), { code: 'OFFER_NUMBER_CONFLICT' });
  assert.equal(store.getItem(storage.KEYS.archive), archive);
  assert.equal(first.state.job.number, 'N0001', 'A visible existing concept is never silently renumbered');
});

test('optional backup numbering preserves a deleted high-water mark and old backups remain supported', () => {
  const store = memory(), first = storage.load(store, DEFAULT, date);
  storage.restoreOfferNumbering(store, { version: 1, last: 500 });
  const text = storage.exportBackup(first.state, { storage: store });
  const payload = JSON.parse(text);
  assert.deepEqual(payload.offerNumbering, { version: 1, last: 500 });
  assert.equal(payload.state.offerNumbering, undefined);
  const restored = storage.importBackup(text, DEFAULT), target = memory();
  storage.restoreOfferNumbering(target, restored.offerNumbering);
  assert.equal(storage.newOffer(restored, DEFAULT, date, target).job.number, 'N0501');
  assert.equal(storage.importBackup(storage.exportBackup(first.state), DEFAULT).offerNumbering, undefined);
  payload.offerNumbering.last = -1;
  assert.throws(() => storage.importBackup(JSON.stringify(payload), DEFAULT), /číslování/);
});

test('counter corruption and failed writes do not prevent reading or backing up existing data', () => {
  const store = memory(), first = storage.load(store, DEFAULT, date);
  assert.equal(first.save(first.state).ok, true);
  const originalDraft = store.getItem(storage.KEYS.drafts);
  store.setItem(storage.KEYS.offerNumber, '{broken');
  const loaded = storage.load(store, DEFAULT, date);
  assert.equal(loaded.state.job.number, 'N0001');
  assert.match(loaded.warning, /číslování/);
  assert.equal(store.getItem(storage.KEYS.drafts), originalDraft);
  assert.doesNotThrow(() => storage.exportBackup(loaded.state, { storage: store }));
  assert.equal(JSON.parse(storage.exportBackup(loaded.state, { storage: store })).offerNumbering, undefined);
  const blocked = memory();
  blocked.setItem = () => { throw new Error('quota'); };
  const unsaved = storage.load(blocked, DEFAULT, date);
  assert.equal(unsaved.state.job.number, '');
  assert.match(unsaved.warning, /rezervovat/);
  assert.doesNotThrow(() => storage.load(null, DEFAULT, date));
});

test('editor starts numbered and supports new, duplicate, revision, refresh, and correction of a collision', async () => {
  const app = appHarness();
  assert.equal(app.read('j.number'), 'N0001');
  assert.equal(app.document.getElementById('job_number').value, 'N0001');
  identity(app);
  await app.read('$("saveJob").onclick()');
  const record = app.read('PURStorage.readArchive(storage)[0]');
  assert.equal(await app.window.purDrafts.newRevision(record), true);
  assert.equal(app.read('j.number'), 'N0001');
  assert.equal(await app.window.purDrafts.duplicate(record), true);
  assert.equal(app.read('j.number'), 'N0002');
  identity(app);
  app.input('job_number', 'N0001');
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  assert.match(app.document.getElementById('saveRequirements').textContent, /už používá jiná nabídka/);
  assert.ok(app.document.querySelector('#saveRequirements [data-focus-field="job_number"]'));
  await app.read('$("saveJob").onclick()');
  assert.equal(app.read('PURStorage.readArchive(storage).length'), 1);
  app.input('job_number', 'N0002');
  assert.equal(app.document.getElementById('saveJob').disabled, false);
  const refreshed = appHarness({}, { stored: app.stored });
  assert.equal(refreshed.read('j.number'), 'N0002');
  assert.equal(await refreshed.window.purDrafts.create(), true);
  assert.equal(refreshed.read('j.number'), 'N0003');
});

test('first numbered load still yields to company settings and does not publish an untouched starter', async () => {
  const { create } = require('../js/workspace-sync.js');
  const store = memory(), loaded = storage.load(store, DEFAULT, date);
  const remoteRates = { ...storage.defaults(DEFAULT).rates, crewCost: 12000 };
  const posts = [], statuses = [];
  let restores = 0;
  const sync = create({
    storage: store,
    onStatus: detail => statuses.push(detail),
    onRestore: () => { restores += 1; },
    async fetchImpl(url, options) {
      assert.equal(url, '/api/workspace');
      if (options.method !== 'POST') return Response.json({ items: [
        { key: 'settings', version: 1, value: { version: 1, rates: remoteRates } },
      ] });
      const payload = JSON.parse(options.body);
      posts.push(payload);
      return Response.json({ versions: Object.fromEntries(payload.changes.map(change => [change.key, change.expectedVersion + 1])) });
    },
  });
  assert.equal(loaded.save(loaded.state).ok, true);
  await sync.start({ preserveInitial: loaded.migrated });
  assert.equal(storage.readSettings(store, DEFAULT).crewCost, 12000);
  assert.equal(restores, 1);
  assert.equal(statuses.at(-1).conflict, false);
  assert.equal(posts.length, 0);
  assert.equal(storage.load(store, DEFAULT, date).state.job.number, 'N0001');
});

test('explicit counter recovery keeps the greatest healthy draft, archive, backup or local counter value', () => {
  const store = memory(), loaded = storage.load(store, DEFAULT, date);
  loaded.state.job.number = 'N0700';
  assert.equal(loaded.save(loaded.state).ok, true);
  const archivedState = structuredClone(loaded.state);
  archivedState.job.number = 'N0900';
  issue(store, archivedState);
  const draftsBefore = store.getItem(storage.KEYS.drafts), archiveBefore = store.getItem(storage.KEYS.archive);
  store.setItem(storage.KEYS.offerNumber, '{broken');
  assert.match(storage.load(store, DEFAULT, date).warning, /číslování/);
  assert.equal(store.getItem(storage.KEYS.offerNumber), '{broken');
  storage.restoreOfferNumbering(store, { version: 1, last: 500 });
  assert.equal(storage.readOfferNumbering(store).last, 900);
  assert.equal(store.getItem(storage.KEYS.drafts), draftsBefore);
  assert.equal(store.getItem(storage.KEYS.archive), archiveBefore);
  storage.restoreOfferNumbering(store, { version: 1, last: 1200 });
  storage.restoreOfferNumbering(store, { version: 1, last: 10 });
  assert.equal(storage.readOfferNumbering(store).last, 1200);
});

async function backupFile(app) {
  app.read('exportBackup()');
  return app.downloads.at(-1);
}
async function restoreFile(app, file) {
  app.context.numberingRestoreEvent = { target: { files: [file], value: 'backup.json' } };
  await app.read('restoreBackup(numberingRestoreEvent)');
}

test('confirmed backup restores customer data after the local number counter is corrupted', async () => {
  const app = appHarness();
  app.input('job_customer', 'Původní zákazník');
  const file = await backupFile(app);
  app.localStorage.setItem(storage.KEYS.offerNumber, '{broken');
  app.input('job_customer', 'Rozepsaná změna');
  await restoreFile(app, file);
  assert.equal(app.read('j.customer'), 'Původní zákazník');
  assert.equal(storage.readOfferNumbering(app.localStorage).last, 1);
  assert.equal(app.document.getElementById('storageWarning').hidden, true);
});

test('confirmed backup repairs a corrupt concept collection and assigns a number from healthy remaining sources', async () => {
  const historical = { id: 'preserved-history', state: storage.defaults(DEFAULT), quote: { price: 100 }, savedAt: date };
  historical.state.job.number = 'N0040';
  const archive = JSON.stringify([historical]);
  const app = appHarness({ [storage.KEYS.drafts]: '{broken', [storage.KEYS.archive]: archive,
    [storage.KEYS.offerNumber]: JSON.stringify({ version: 1, last: 50 }) });
  app.input('job_customer', 'Obnovit rozepsaného zákazníka');
  const file = await backupFile(app);
  assert.equal(app.read('j.number'), '');
  assert.equal(app.localStorage.getItem(storage.KEYS.drafts), '{broken');
  await restoreFile(app, file);
  assert.equal(app.read('j.customer'), 'Obnovit rozepsaného zákazníka');
  assert.equal(app.read('j.number'), 'N0051');
  assert.equal(storage.readDraftRecords(app.localStorage)[0].job.customer, 'Obnovit rozepsaného zákazníka');
  assert.equal(app.localStorage.getItem(storage.KEYS.archive), archive);
  assert.equal(app.document.getElementById('storageWarning').hidden, true);
});

test('backup on a fresh device replaces only its pristine starter, so the imported number is immediately usable', async () => {
  const source = appHarness();
  identity(source);
  const file = await backupFile(source);
  const target = appHarness(), starterId = target.read('state.draftMeta.id');
  await restoreFile(target, file);
  assert.equal(target.read('j.number'), 'N0001');
  assert.equal(target.read('j.customer'), 'Alena Novotná');
  const drafts = storage.listDrafts(target.localStorage);
  assert.equal(drafts.length, 1);
  assert.notEqual(drafts[0].id, starterId);
  assert.equal(target.document.getElementById('saveJob').disabled, false);
  assert.equal(await target.window.purDrafts.create(), true);
  assert.equal(target.read('j.number'), 'N0002');
  const working = appHarness();
  working.input('job_customer', 'Již rozepsaná práce');
  const workingId = working.read('state.draftMeta.id');
  await restoreFile(working, file);
  assert.equal(storage.listDrafts(working.localStorage).find(draft => draft.id === workingId).state.job.customer, 'Již rozepsaná práce');
  assert.equal(storage.listDrafts(working.localStorage).length, 2);
  assert.match(working.document.getElementById('saveRequirements').textContent, /už používá jiná nabídka/);
  const stale = appHarness(), secondTab = appHarness({}, { stored: stale.stored });
  secondTab.input('job_customer', 'Práce z druhé karty');
  const peerBefore = storage.readDraftRecords(stale.localStorage)[0];
  await restoreFile(stale, file);
  const peerAfter = storage.readDraftRecords(stale.localStorage).find(draft => draft.id === peerBefore.id);
  assert.deepEqual(peerAfter, peerBefore, 'A stale blank starter cannot erase actual work saved by another tab');
});
