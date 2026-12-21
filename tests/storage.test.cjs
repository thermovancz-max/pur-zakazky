'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../js/storage.js');
const { DEFAULT, calculate } = require('../js/calculator.js');

function memory(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), removeItem: key => data.delete(key) };
}

test('legacy settings and draft migrate without losing zeroes, nulls or ARES metadata', () => {
  const old = structuredClone(DEFAULT);
  for (const key of ['logisticsMode', 'distanceSource', 'route']) delete old.job[key];
  delete old.rates.overnightThresholdKm;
  delete old.rates.originAddress;
  old.job.customer = 'Firma ze staré nabídky';
  old.job.distance = 0;
  old.job.trips = 2;
  old.job.nights = 3;
  old.rates.km = 0;
  old.rates.covers[0][2] = null;
  old.rates.foams[0].price = 101.25;
  old.customerAres = { ico: '12345678', fields: { customer: old.job.customer } };
  const store = memory({ [storage.KEYS.legacy]: JSON.stringify(old) });
  const loaded = storage.load(store, DEFAULT);
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.state.job.customer, old.job.customer);
  assert.equal(loaded.state.job.distance, 0);
  assert.equal(loaded.state.job.logisticsMode, 'manual');
  assert.equal(loaded.state.job.distanceSource, 'manual');
  assert.equal(loaded.state.job.trips, 2);
  assert.equal(loaded.state.job.nights, 3);
  assert.deepEqual(loaded.state.job.route, DEFAULT.job.route);
  assert.equal(loaded.state.rates.overnightThresholdKm, 100);
  assert.equal(loaded.state.rates.originAddress, 'Jeseník');
  assert.equal(loaded.state.rates.km, 0);
  assert.equal(loaded.state.rates.covers[0][2], null);
  assert.equal(loaded.state.rates.foams[0].price, 101.25);
  assert.equal(loaded.state.job.offerFormat, 'summary');
  assert.equal(loaded.state.job.includeAlternatives, false);
  assert.equal(loaded.state.rates.offerTerms, storage.DEFAULT_TERMS);
  assert.deepEqual(loaded.state.customerAres, old.customerAres);
  assert.equal(loaded.save(loaded.state).ok, true);
  assert.equal(storage.load(store, DEFAULT).migrated, false);
  assert.equal(store.getItem(storage.KEYS.legacy), JSON.stringify(old));
  assert.deepEqual(storage.load(store, DEFAULT).state, loaded.state);
});

test('new offer retains all rates and document preferences but clears customer identity', () => {
  const original = storage.defaults(DEFAULT);
  Object.assign(original.job, { customer: 'Zákazník', customerIco: '12345678', address: 'Stavba', number: '2026-7', detail: 'Poznámka', area: 333, offerFormat: 'detailed', includeAlternatives: true,
    logisticsMode: 'manual', distanceSource: 'mapy', trips: 4, nights: 3 });
  Object.assign(original.job.route, { originQuery: 'Jeseník', destinationQuery: 'Stavba',
    originName: 'Jeseník', destinationName: 'Stavba', lengthMeters: 125000,
    durationSeconds: 7000, calculatedAt: '2026-12-03T10:00:00Z' });
  original.rates.supplier = 'Moje firma';
  original.rates.crewCost = 7543;
  original.rates.logo = 'data:image/png;base64,abc=';
  original.rates.offerTerms = 'Vlastní podmínky.';
  original.rates.overnightThresholdKm = 150;
  original.rates.originAddress = 'Jeseník, Česko';
  original.customerAres = { ico: '12345678', fields: {} };
  const result = storage.newOffer(original, DEFAULT, '2026-12-03');
  assert.deepEqual(result.rates, original.rates);
  assert.notEqual(result.rates, original.rates);
  for (const key of ['customer', 'customerAddress', 'customerIco', 'customerDic', 'address', 'number', 'detail', 'contact']) assert.ok(!result.job[key], key);
  assert.equal(result.customerAres, undefined);
  assert.equal(result.job.area, DEFAULT.job.area);
  assert.equal(result.job.date, '2026-12-03');
  assert.equal(result.job.offerFormat, 'detailed');
  assert.equal(result.job.includeAlternatives, true);
  assert.equal(result.job.logisticsMode, 'auto');
  assert.equal(result.job.distanceSource, 'manual');
  assert.deepEqual(result.job.route, DEFAULT.job.route);
  assert.notEqual(result.job.route, original.job.route);
  assert.equal(result.rates.overnightThresholdKm, 150);
  assert.equal(result.rates.originAddress, 'Jeseník, Česko');
  assert.equal(original.job.customer, 'Zákazník');
});

test('backup round-trip preserves settings and excludes unknown keys', () => {
  const state = storage.defaults(DEFAULT);
  state.rates.foams[1].polyD = 0;
  state.job.manualPerf = null;
  state.job.distanceSource = 'mapy';
  state.job.distance = 101.25;
  state.job.address = 'Cílová adresa';
  Object.assign(state.job.route, { originQuery: 'Jeseník', destinationQuery: 'Cílová adresa',
    originName: 'Jeseník', destinationName: 'Cílová adresa',
    startLon: 17.205, startLat: 50.229, endLon: 17.25, endLat: 49.70,
    lengthMeters: 101250, durationSeconds: 6700, calculatedAt: '2026-12-03T10:00:00Z' });
  const result = storage.importBackup(storage.exportBackup(state, '2026-12-03T10:00:00Z'), DEFAULT);
  assert.deepEqual(result, state);
  assert.throws(() => storage.importBackup('not json', DEFAULT), /JSON/);
  assert.throws(() => storage.importBackup('{"application":"Other","version":1}', DEFAULT), /podporovaná/);
  assert.throws(() => storage.importBackup('{"application":"PURkalkulacka","version":1,"state":{}}', DEFAULT), /nabídku/);
  const payload = JSON.parse(storage.exportBackup(state));
  payload.state.rates.logo = 'data:image/svg+xml;base64,ABC';
  payload.state.rates.unknown = 'ignored';
  payload.state.rates.mapyApiKey = 'not-part-of-state';
  payload.state.job.route.apiKey = 'not-part-of-route';
  const cleaned = storage.importBackup(JSON.stringify(payload), DEFAULT);
  assert.equal(cleaned.rates.logo, '');
  assert.equal(cleaned.rates.unknown, undefined);
  assert.equal(cleaned.rates.mapyApiKey, undefined);
  assert.equal(cleaned.job.route.apiKey, undefined);
});

test('only pre-existing jobs migrate to manual logistics and keep their explicit trips', () => {
  const legacy = structuredClone(DEFAULT);
  delete legacy.job.logisticsMode;
  delete legacy.job.distanceSource;
  delete legacy.job.route;
  const records = memory({
    [storage.KEYS.settings]: JSON.stringify({ version: 1, rates: legacy.rates }),
    [storage.KEYS.draft]: JSON.stringify({ version: 1, job: legacy.job }),
  });
  const restored = storage.load(records, DEFAULT).state;
  assert.equal(restored.job.logisticsMode, 'manual');
  assert.equal(calculate(restored.job, restored.rates).price, 80520);
  const imported = storage.importBackup(storage.exportBackup(legacy), DEFAULT);
  assert.equal(imported.job.logisticsMode, 'manual');
  assert.equal(calculate(imported.job, imported.rates).price, 80520);
  const fresh = storage.normalize({ job: {}, rates: {} }, DEFAULT);
  assert.equal(fresh.job.logisticsMode, 'auto');
  assert.equal(calculate(fresh.job, fresh.rates).price, 85200);
  assert.equal(storage.load(memory(), DEFAULT).state.job.logisticsMode, 'auto');
  for (const logisticsMode of ['auto', 'manual', null, '', 'unknown', { invalid: true }]) {
    const state = storage.normalize({ ...legacy, job: { ...legacy.job, logisticsMode } }, DEFAULT);
    assert.deepEqual(state.job.logisticsMode, logisticsMode);
    if (!['auto', 'manual'].includes(logisticsMode)) assert.ok(calculate(state.job, state.rates).errors.length);
  }
});

test('route text normalizes without dropping distance metadata or resetting explicit logistics settings', () => {
  const original = storage.defaults(DEFAULT);
  original.job.logisticsMode = 'auto';
  original.job.distanceSource = 'mapy';
  original.rates.originAddress = 123;
  Object.assign(original.job.route, { originQuery: 123, destinationQuery: 456,
    originName: 789, destinationName: null, calculatedAt: 123456,
    lengthMeters: 125000, durationSeconds: 7500, restricted: true });
  const result = storage.normalize(original, DEFAULT);
  assert.equal(result.job.logisticsMode, 'auto');
  assert.equal(result.job.distanceSource, 'mapy');
  assert.equal(result.rates.originAddress, '123');
  assert.equal(result.job.route.originQuery, '123');
  assert.equal(result.job.route.destinationQuery, '456');
  assert.equal(result.job.route.originName, '789');
  assert.equal(result.job.route.destinationName, '');
  assert.equal(result.job.route.calculatedAt, '123456');
  assert.equal(result.job.route.lengthMeters, 125000);
  assert.equal(result.job.route.durationSeconds, 7500);
  assert.equal(result.job.route.restricted, true);
});

test('imports preserve invalid distance sources for validation and only missing legacy sources become manual', () => {
  for (const distanceSource of [null, '', 'unknown', false, 0, {}, ['manual']]) {
    const original = storage.defaults(DEFAULT);
    original.job.distanceSource = distanceSource;
    const imported = storage.importBackup(storage.exportBackup(original), DEFAULT);
    assert.deepEqual(imported.job.distanceSource, distanceSource);
    const result = calculate(imported.job, imported.rates);
    assert.match(result.errors.join(' '), /Neplatný zdroj vzdálenosti/);
    assert.equal(result.price, undefined);
  }
  const legacy = storage.defaults(DEFAULT);
  delete legacy.job.distanceSource;
  const imported = storage.importBackup(storage.exportBackup(legacy), DEFAULT);
  assert.equal(imported.job.distanceSource, 'manual');
  assert.equal(calculate(imported.job, imported.rates).price, 85200);

  const incompleteMapy = storage.defaults(DEFAULT);
  incompleteMapy.job.distanceSource = 'mapy';
  delete incompleteMapy.job.route;
  const restored = storage.importBackup(storage.exportBackup(incompleteMapy), DEFAULT);
  assert.equal(restored.job.distanceSource, 'mapy');
  assert.match(calculate(restored.job, restored.rates).errors.join(' '), /Načtěte dojezd znovu/);
});

test('imported malformed route restrictions remain invalid instead of becoming unrestricted', () => {
  const state = storage.defaults(DEFAULT);
  Object.assign(state.job, { address: 'Olomouc', distanceSource: 'mapy', distance: 125 });
  Object.assign(state.job.route, {
    originQuery: 'Jeseník', destinationQuery: 'Olomouc', originName: 'Jeseník', destinationName: 'Olomouc',
    startLon: 17.205, startLat: 50.229, endLon: 17.25, endLat: 49.59,
    lengthMeters: 125000, durationSeconds: 7500, calculatedAt: '2026-12-03T10:00:00Z',
  });
  assert.deepEqual(calculate(state.job, state.rates).errors, []);
  for (const restricted of [null, 'false', 'true', 0, 1, {}, []]) {
    state.job.route.restricted = restricted;
    const imported = storage.importBackup(storage.exportBackup(state), DEFAULT);
    assert.deepEqual(imported.job.route.restricted, restricted);
    const result = calculate(imported.job, imported.rates);
    assert.match(result.errors.join(' '), /Načtěte dojezd znovu/);
    assert.equal(result.price, undefined);
  }
  for (const restricted of [true, false, undefined]) {
    state.job.route.restricted = restricted;
    const imported = storage.importBackup(storage.exportBackup(state), DEFAULT);
    assert.equal(imported.job.route.restricted, restricted === undefined ? false : restricted);
    assert.deepEqual(calculate(imported.job, imported.rates).errors, []);
  }
});

test('corrupt saved data produces a visible warning without being overwritten on load', () => {
  const store = memory({ [storage.KEYS.legacy]: '{broken' });
  const loaded = storage.load(store, DEFAULT);
  assert.ok(loaded.warning);
  assert.equal(store.getItem(storage.KEYS.legacy), '{broken');
  assert.equal(store.getItem(storage.KEYS.settings), null);
  assert.ok(storage.load(null, DEFAULT).warning);
});

test('numeric identifiers in an old backup become text as displayed in the form', () => {
  const old = structuredClone(DEFAULT);
  old.rates.ico = 23169249;
  old.job.customerIco = 12345678;
  const normalized = storage.normalize(old, DEFAULT);
  assert.equal(normalized.rates.ico, '23169249');
  assert.equal(normalized.job.customerIco, '12345678');
});

test('partial save failure rolls back the complete previous state', () => {
  const store = memory();
  const session = storage.load(store, DEFAULT);
  const initial = session.state;
  session.save(initial);
  const old = new Map(store.data);
  const setItem = store.setItem;
  let rejectNextDraft = true;
  store.setItem = (key, value) => {
    if (key === storage.KEYS.draft && rejectNextDraft) { rejectNextDraft = false; throw new Error('quota'); }
    return setItem(key, value);
  };
  const next = structuredClone(initial);
  next.rates.supplier = 'New';
  next.job.customer = 'Different';
  assert.equal(session.save(next).ok, false);
  assert.deepEqual(store.data, old);
  assert.equal(session.save(next).ok, true);
  assert.deepEqual(storage.load(store, DEFAULT).state, next);
});

test('legacy migration preserves original bytes and later draft-only edits keep the exact settings bytes', () => {
  const store = memory({
    [storage.KEYS.settings]: '{ "version": 1, "rates": { "supplier": "Dodavatel" } }',
    [storage.KEYS.draft]: '{"version":1,"job":{"customer":"Zákazník"}}',
  });
  const written = [];
  const setItem = store.setItem;
  store.setItem = (key, value) => { written.push(key); setItem(key, value); };
  const session = storage.load(store, DEFAULT, '2026-12-03');
  assert.ok(session.save(session.state).ok);
  assert.equal(store.getItem(storage.KEYS.legacyDraftBackup), '{"version":1,"job":{"customer":"Zákazník"}}');
  written.length = 0;
  assert.ok(session.save(session.state).ok);
  assert.deepEqual(written, []);
  session.state.job.customer = 'Jiný zákazník';
  assert.ok(session.save(session.state).ok);
  assert.deepEqual(written, [storage.KEYS.drafts, storage.KEYS.draft]);
  assert.equal(store.getItem(storage.KEYS.settings), '{ "version": 1, "rates": { "supplier": "Dodavatel" } }');
});


test('historical missing or empty draft timestamps sort deterministically without rewriting stored records', () => {
  const records = ['legacy-b', 'legacy-a'].map(id => ({ version: 1, id, job: {}, rates: {},
    meta: { id, seriesId: id, baseQuoteId: null, archived: false } }));
  records[1].meta.createdAt = ''; records[1].meta.updatedAt = '';
  const raw = JSON.stringify(records), store = memory({ [storage.KEYS.drafts]: raw });
  assert.deepEqual(storage.readDraftRecords(store), records);
  assert.deepEqual(storage.listDrafts(store).map(record => record.id), ['legacy-a', 'legacy-b']);
  assert.deepEqual(storage.listDrafts(store).map(record => record.id), ['legacy-a', 'legacy-b']);
  assert.equal(store.getItem(storage.KEYS.drafts), raw);
  for (const key of ['createdAt', 'updatedAt']) for (const value of [42, null, [], {}, true]) {
    const invalid = structuredClone(records); invalid[0].meta[key] = value;
    store.setItem(storage.KEYS.drafts, JSON.stringify(invalid));
    assert.throws(() => storage.readDraftRecords(store), /Seznam rozpracovaných nabídek/);
    assert.equal(store.getItem(storage.KEYS.drafts), JSON.stringify(invalid));
  }
  for (const value of [42, null, [], {}, 'false', 'true']) {
    const invalid = structuredClone(records); invalid[0].meta.archived = value;
    store.setItem(storage.KEYS.drafts, JSON.stringify(invalid));
    assert.throws(() => storage.listDrafts(store), /Seznam rozpracovaných nabídek/);
  }
});
