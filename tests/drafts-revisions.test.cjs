'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../js/storage.js');
const calculator = require('../js/calculator.js');
const offers = require('../js/offers.js');
const { DEFAULT } = calculator;

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)), removeItem: key => data.delete(key) };
}
function quoteFrom(store, state, options = {}) {
  const result = calculator.calculate(state.job, state.rates);
  return storage.addToArchive(store, state,
    offers.createOffer(state.job, state.rates, result, calculator.compareVariants(state.job, state.rates)), result, options);
}
function started(store, name = 'Zákazník A') {
  const loaded = storage.load(store, DEFAULT, '2026-12-21');
  loaded.state.job.customer = name;
  assert.equal(loaded.save(loaded.state).ok, true);
  return loaded;
}

test('new offer preserves the previous draft including the latest in-memory edits and restores it by ID', () => {
  const store = memory(), loaded = started(store);
  const first = loaded.state;
  first.job.contact = 'telefon před přepnutím';
  const next = storage.newOffer(first, DEFAULT, '2026-12-21');
  next.job.customer = 'Zákazník B';
  assert.equal(loaded.save(next).ok, true);
  assert.equal(storage.listDrafts(store).length, 2);
  assert.notEqual(first.draftMeta.id, next.draftMeta.id);
  assert.equal(storage.load(store, DEFAULT).state.job.customer, 'Zákazník B');
  const restored = storage.openDraft(store, first.draftMeta.id, DEFAULT);
  assert.equal(restored.state.job.contact, 'telefon před přepnutím');
  assert.equal(store.getItem(storage.KEYS.activeDraft), first.draftMeta.id);
  assert.equal(storage.load(store, DEFAULT).state.job.customer, 'Zákazník A');
});

test('two tabs editing different concepts preserve both, but competing edits of the same concept are rejected', () => {
  const store = memory(), first = started(store), idA = first.state.draftMeta.id;
  const secondState = storage.newOffer(first.state, DEFAULT, '2026-12-21');
  assert.equal(first.save(secondState).ok, true);
  const tabA = storage.openDraft(store, idA, DEFAULT);
  const tabB = storage.openDraft(store, secondState.draftMeta.id, DEFAULT);
  tabA.state.job.customer = 'Práce obchodníka A';
  tabB.state.job.customer = 'Práce obchodníka B';
  assert.equal(tabA.save(tabA.state).ok, true);
  assert.equal(tabB.save(tabB.state).ok, true);
  const sameA = storage.openDraft(store, idA, DEFAULT);
  const sameB = storage.openDraft(store, idA, DEFAULT);
  sameA.state.job.contact = 'Změna A';
  assert.equal(sameA.save(sameA.state).ok, true);
  assert.deepEqual(sameB.save(sameB.state).ok, true, 'An unchanged stale tab can reload safely');
  sameB.state.job.contact = 'Změna B';
  const failed = sameB.save(sameB.state);
  assert.equal(failed.ok, false);
  assert.equal(failed.stale, true);
  assert.equal(sameB.state.job.contact, 'Změna B');
  assert.equal(storage.openDraft(store, idA, DEFAULT).state.job.contact, 'Změna A');
  assert.equal(storage.openDraft(store, secondState.draftMeta.id, DEFAULT).state.job.customer, 'Práce obchodníka B');
});

test('draft snapshots and historical revisions never replace company rates without an explicit settings save', () => {
  const store = memory(), loaded = started(store);
  const originalSettings = store.getItem(storage.KEYS.settings);
  loaded.state.rates.crewCost += 123;
  assert.equal(loaded.save(loaded.state).ok, true);
  assert.equal(store.getItem(storage.KEYS.settings), originalSettings);
  const issued = quoteFrom(store, loaded.state);
  const revision = storage.revisionState(issued, DEFAULT);
  assert.deepEqual(revision.rates, issued.state.rates);
  assert.equal(loaded.save(revision).ok, true);
  assert.equal(store.getItem(storage.KEYS.settings), originalSettings);
  const companyRates = storage.readSettings(store, DEFAULT);
  companyRates.crewCost += 987;
  assert.equal(loaded.save(revision, { writeSettings: true, settingsRates: companyRates }).ok, true);
  assert.deepEqual(storage.readSettings(store, DEFAULT), companyRates);
  assert.deepEqual(revision.rates, issued.state.rates);
  const revisionReloaded = storage.load(store, DEFAULT).state;
  assert.deepEqual(revisionReloaded.rates, issued.state.rates);
});

test('autosave does not acknowledge unrelated company rate changes before explicit settings conflict checks', () => {
  const store = memory(), first = started(store);
  const second = storage.load(store, DEFAULT);
  const changed = storage.readSettings(store, DEFAULT);
  changed.crewCost += 10;
  assert.equal(first.save(first.state, { writeSettings: true, settingsRates: changed }).ok, true);
  second.state.job.contact = 'Poznámka';
  assert.equal(second.save(second.state).ok, true);
  const staleSettings = storage.defaults(DEFAULT).rates;
  staleSettings.crewCost += 5;
  const rejected = second.save(second.state, { writeSettings: true, settingsRates: staleSettings });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.stale, true);
  assert.equal(storage.readSettings(store, DEFAULT).crewCost, changed.crewCost);
});

test('archived completed drafts stay closed during navigation and reopen only when content changes', () => {
  const store = memory(), loaded = started(store);
  const issued = quoteFrom(store, loaded.state);
  assert.equal(loaded.save(loaded.state).ok, true);
  assert.equal(storage.isIssuedDraft({ state: loaded.state }, storage.readArchive(store)), true);
  storage.archiveDraft(store, loaded.state.draftMeta.id);
  assert.equal(loaded.save(loaded.state).ok, true);
  assert.equal(storage.listDrafts(store).length, 0);
  loaded.state.job.area += 1;
  assert.equal(loaded.save(loaded.state).ok, true);
  assert.equal(storage.listDrafts(store).length, 1);
  assert.equal(storage.isIssuedDraft({ state: loaded.state }, [issued]), false);
});

test('revision identity is reserved before PDF work, local races preserve both source concepts and original PDF', () => {
  const store = memory(), loaded = started(store);
  loaded.state.job.number = 'N-2026-001';
  const pdf = { id: '550e8400-e29b-41d4-a716-446655440000', name: 'R01.pdf', size: 100 };
  const first = quoteFrom(store, loaded.state, { pdf });
  const originalBytes = JSON.stringify(storage.readArchive(store, { raw: true })[0]);
  const a = storage.revisionState(first, DEFAULT), b = storage.revisionState(first, DEFAULT);
  assert.equal(a.job.number, first.state.job.number);
  assert.deepEqual(a.rates, first.state.rates);
  const reserveA = storage.revisionMetadata(store, a), reserveB = storage.revisionMetadata(store, b);
  assert.equal(reserveA.revision, 2);
  assert.equal(reserveB.revision, 2);
  assert.notEqual(reserveA.versionId, reserveB.versionId);
  const second = quoteFrom(store, a, { revisionMeta: reserveA, pdf: { ...pdf, name: 'R02.pdf' } });
  assert.equal(second.id, reserveA.id);
  assert.throws(() => quoteFrom(store, b, { revisionMeta: reserveB }), { code: 'REVISION_CONFLICT' });
  assert.equal(b.draftMeta.baseQuoteId, first.id);
  const thirdMeta = storage.revisionMetadata(store, b);
  assert.equal(thirdMeta.revision, 3);
  quoteFrom(store, b, { revisionMeta: thirdMeta });
  assert.equal(JSON.stringify(storage.readArchive(store, { raw: true }).find(record => record.id === first.id)), originalBytes);
  assert.equal(storage.readArchive(store).find(record => record.id === second.id).baseQuoteId, first.id);
});

test('remote simultaneous revisions have distinct visible identities and preserve all archived bytes', () => {
  const store = memory(), loaded = started(store);
  const one = quoteFrom(store, loaded.state);
  const fork = memory({ [storage.KEYS.archive]: store.getItem(storage.KEYS.archive) });
  const firstDraft = storage.revisionState(one, DEFAULT), secondDraft = storage.revisionState(one, DEFAULT);
  firstDraft.job.area = 130;
  secondDraft.job.area = 140;
  const local = quoteFrom(store, firstDraft, { pdf: { id: 'one-file', name: 'R02-A.pdf', size: 101 } });
  const peer = quoteFrom(fork, secondDraft, { pdf: { id: 'two-file', name: 'R02-B.pdf', size: 102 } });
  const originalA = JSON.stringify(local), originalB = JSON.stringify(peer);
  store.setItem(storage.KEYS.archive, JSON.stringify([local, peer, one]));
  const records = storage.readArchive(store);
  assert.equal(records.length, 3);
  assert.equal(local.revision, 2);
  assert.equal(peer.revision, 2);
  assert.ok(records.filter(record => record.revision === 2).every(record => record.revisionConflict));
  assert.equal(records.find(record => record.id === one.id).revisionConflict, false);
  assert.notEqual(storage.revisionLabel(records[0], records), storage.revisionLabel(records[1], records));
  const csv = storage.archiveCsv(records);
  assert.match(csv, /Série nabídky/);
  assert.match(csv, /ID verze/);
  assert.ok(csv.includes(peer.versionId));
  const resolvedDraft = storage.revisionState(records.find(record => record.id === peer.id), DEFAULT);
  assert.equal(resolvedDraft.job.area, 140);
  const resolvedMeta = storage.revisionMetadata(store, resolvedDraft);
  assert.equal(resolvedMeta.revision, 3);
  assert.equal(resolvedMeta.baseQuoteId, peer.id);
  const resolved = quoteFrom(store, resolvedDraft, { revisionMeta: resolvedMeta });
  assert.equal(resolved.revision, 3);
  const raw = storage.readArchive(store, { raw: true });
  assert.equal(JSON.stringify(raw.find(record => record.id === local.id)), originalA);
  assert.equal(JSON.stringify(raw.find(record => record.id === peer.id)), originalB);
});

test('duplicating an offer retains technical work and rates, clears identity and route, and starts a new series', () => {
  const store = memory(), loaded = started(store);
  Object.assign(loaded.state.job, { area: 222, address: 'Původní stavba', customerAddress: 'Původní adresa',
    contact: 'a@example.test', customerIco: '12345678', number: 'N-2026-002' });
  const original = quoteFrom(store, loaded.state);
  const copy = storage.duplicateState(original, DEFAULT, '2026-12-22');
  for (const key of ['customer', 'customerAddress', 'customerIco', 'customerDic', 'contact', 'number', 'address']) assert.equal(copy.job[key], '');
  assert.equal(copy.job.area, 222);
  assert.deepEqual(copy.rates, original.state.rates);
  assert.deepEqual(copy.job.route, DEFAULT.job.route);
  assert.equal(copy.job.date, '2026-12-22');
  assert.equal(copy.draftMeta.baseQuoteId, null);
  assert.notEqual(copy.draftMeta.seriesId, original.seriesId);
});

test('corrupt concept collections are preserved until explicit recovery; healthy drafts do not replace corrupt settings', () => {
  const store = memory(), loaded = started(store);
  store.setItem(storage.KEYS.drafts, '{broken');
  const broken = storage.load(store, DEFAULT);
  assert.ok(broken.warning);
  assert.equal(broken.save(broken.state).ok, true, 'An unchanged fallback can reload without writing');
  const healthyRates = storage.readSettings(store, DEFAULT);
  healthyRates.crewCost += 11;
  assert.equal(broken.save(broken.state, { writeSettings: true, settingsRates: healthyRates }).ok, true);
  assert.equal(storage.readSettings(store, DEFAULT).crewCost, healthyRates.crewCost);
  broken.state.job.customer = 'Nelze uložit do poškozeného seznamu';
  assert.equal(broken.save(broken.state).ok, false);
  assert.equal(store.getItem(storage.KEYS.drafts), '{broken');
  const healthy = memory();
  const initial = started(healthy);
  healthy.setItem(storage.KEYS.settings, '{broken settings');
  const current = storage.load(healthy, DEFAULT);
  current.state.job.contact = 'Ještě lze zachovat';
  assert.equal(current.save(current.state).ok, true);
  assert.equal(current.save(current.state, { writeSettings: true }).ok, false);
  assert.equal(healthy.getItem(storage.KEYS.settings), '{broken settings');
  assert.equal(storage.openDraft(healthy, initial.state.draftMeta.id, DEFAULT).state.job.contact, 'Ještě lze zachovat');
});

test('backup preserves pending company settings separately from historical rates and restores them only explicitly', () => {
  const store = memory(), loaded = started(store);
  const issued = quoteFrom(store, loaded.state, { pdf: { id: 'preserved-pdf', name: 'R01.pdf', size: 101 } });
  const history = store.getItem(storage.KEYS.archive);
  const revision = storage.revisionState(issued, DEFAULT);
  assert.equal(loaded.save(revision).ok, true);
  const settings = storage.readSettings(store, DEFAULT);
  settings.crewCost += 987;
  settings.hotel = null;
  const exported = storage.exportBackup(revision, '2026-12-21T12:00:00Z', { settingsRates: settings });
  const envelope = JSON.parse(exported);
  assert.equal(envelope.exportedAt, '2026-12-21T12:00:00Z');
  assert.deepEqual(envelope.state.rates, issued.state.rates);
  assert.equal(envelope.state.companySettings, undefined);
  assert.deepEqual(envelope.companySettings.rates, settings);
  const restored = storage.importBackup(exported, DEFAULT);
  assert.deepEqual(restored.rates, issued.state.rates);
  assert.deepEqual(restored.companySettings, settings);
  assert.equal(loaded.save(restored).ok, true);
  assert.equal(storage.readSettings(store, DEFAULT).crewCost, issued.state.rates.crewCost);
  assert.equal(storage.load(store, DEFAULT).state.companySettings, undefined);
  assert.equal(loaded.save(restored, { writeSettings: true, settingsRates: restored.companySettings }).ok, true);
  assert.deepEqual(storage.readSettings(store, DEFAULT), settings);
  assert.deepEqual(storage.load(store, DEFAULT).state.rates, issued.state.rates);
  assert.equal(store.getItem(storage.KEYS.archive), history);
});

test('legacy backup date API remains compatible and malformed optional company settings fail visibly', () => {
  const state = storage.defaults(DEFAULT);
  const old = storage.exportBackup(state, '2026-12-21T11:00:00Z');
  assert.equal(JSON.parse(old).exportedAt, '2026-12-21T11:00:00Z');
  assert.equal(storage.importBackup(old, DEFAULT).companySettings, undefined);
  const modern = JSON.parse(storage.exportBackup(state, { settingsRates: state.rates }));
  assert.match(modern.exportedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(modern.companySettings.rates, state.rates);
  modern.companySettings.version = 2;
  assert.throws(() => storage.importBackup(JSON.stringify(modern), DEFAULT), /firemní nastavení/);
});

test('removing the first legacy revision preserves the remaining lineage, rates, PDF and newer explicit revisions', () => {
  const store = memory(), loaded = started(store);
  loaded.state.job.number = 'N-LEGACY';
  const template = quoteFrom(store, loaded.state);
  const legacy = (id, day, area) => {
    const record = structuredClone(template);
    Object.assign(record, { id, savedAt: '2026-12-' + day + 'T12:00:00Z', pdf: { id: id + '-pdf', name: id + '.pdf', size: 101 } });
    record.state.job.area = area;
    for (const key of ['seriesId', 'revision', 'baseQuoteId', 'draftId', 'versionId']) delete record[key];
    delete record.state.draftMeta;
    return record;
  };
  const first = legacy('old-first', '01', 100), second = legacy('old-second', '02', 120);
  store.setItem(storage.KEYS.archive, JSON.stringify([second, first]));
  const derivedSecond = storage.readArchive(store).find(record => record.id === second.id);
  assert.equal(derivedSecond.revision, 2);
  const third = quoteFrom(store, storage.revisionState(derivedSecond, DEFAULT));
  assert.equal(third.revision, 3);
  storage.removeFromArchive(store, first.id);
  const visible = storage.readArchive(store).find(record => record.id === second.id);
  assert.equal(visible.seriesId, derivedSecond.seriesId);
  assert.equal(visible.revision, 2);
  const raw = storage.readArchive(store, { raw: true });
  const remaining = raw.find(record => record.id === second.id);
  assert.equal(remaining.seriesId, derivedSecond.seriesId);
  assert.equal(remaining.revision, 2);
  assert.equal(remaining.baseQuoteId, first.id);
  assert.deepEqual(remaining.state, second.state);
  assert.deepEqual(remaining.quote, second.quote);
  assert.deepEqual(remaining.pdf, second.pdf);
  assert.deepEqual(raw.find(record => record.id === third.id), third);
  const next = storage.revisionMetadata(store, storage.revisionState(storage.readArchive(store).find(record => record.id === second.id), DEFAULT));
  assert.equal(next.seriesId, third.seriesId);
  assert.equal(next.revision, 4);
});
