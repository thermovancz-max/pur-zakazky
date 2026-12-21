'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const calculator = require('../js/calculator.js');
const storage = require('../js/storage.js');
const offers = require('../js/offers.js');
const orders = require('../js/order-store.js');
const { DEFAULT } = calculator;
const keys = ['customerPhone', 'customerEmail', 'customerContactNote'];
const legacyContact = 'tel. +420 777 123 456, e-mail jan@example.cz';

function legacyState(contact = legacyContact) {
  const state = storage.defaults(DEFAULT);
  Object.assign(state.job, { customer: 'Jan Novák', number: 'N-CONTACT-001', date: '2026-12-21',
    customerAddress: 'Fakturační 10, Brno', address: 'Stavba 20, Jeseník', customerIco: '00123456',
    customerDic: 'CZ00123456', contact });
  for (const key of keys) delete state.job[key];
  return state;
}
function memory() {
  const data = new Map();
  return { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, String(value)),
    removeItem: key => data.delete(key) };
}
function model(state) {
  const calculation = calculator.calculate(state.job, state.rates);
  return offers.createOffer(state.job, state.rates, calculation, calculator.compareVariants(state.job, state.rates));
}

test('legacy contact migration separates only clear channels, preserves its text and keeps quote content equivalent', () => {
  const old = legacyState(), before = JSON.stringify(old);
  const migrated = storage.normalize(old, DEFAULT, { snapshot: true });
  assert.equal(migrated.job.customerPhone, '+420 777 123 456');
  assert.equal(migrated.job.customerEmail, 'jan@example.cz');
  assert.equal(migrated.job.customerContactNote, '');
  assert.equal(migrated.job.contact, legacyContact);
  assert.equal(storage.customerContact(migrated.job).contact, legacyContact);
  assert.equal(storage.quoteContent(migrated), storage.quoteContent(old));
  assert.equal(JSON.stringify(old), before);
  assert.equal(model(old).customer.contact, legacyContact);
  assert.equal(model(migrated).customer.contact, legacyContact);
  assert.deepEqual(model(migrated).totals, model(old).totals);
});

test('ambiguous legacy contacts and extra instructions survive without selecting or inventing a phone or email', () => {
  for (const text of ['777 123 456 / 777 654 321', 'jan@example.cz; eva@example.cz',
    'pan Novák, volejte večer', 'IČO 23169249', 'bad@@example.cz']) {
    const migrated = storage.normalize(legacyState(text), DEFAULT);
    assert.equal(migrated.job.customerPhone, '');
    assert.equal(migrated.job.customerEmail, '');
    assert.equal(migrated.job.customerContactNote, text);
    assert.equal(storage.customerContact(migrated.job).contact, text);
  }
  const withNote = storage.normalize(legacyState('pan Novák; tel. +420 777 123 456; e-mail jan@example.cz; volat po 17 h'), DEFAULT);
  assert.equal(withNote.job.customerPhone, '+420 777 123 456');
  assert.equal(withNote.job.customerEmail, 'jan@example.cz');
  assert.equal(withNote.job.customerContactNote, 'pan Novák; volat po 17 h');
  assert.equal(storage.customerContact({ contact: '777 123 456' }).phone, '777 123 456');
});

test('explicit clearing survives synchronization, backup, reload and contact links without reviving old channels', () => {
  const state = storage.normalize(legacyState(), DEFAULT);
  state.job.customerPhone = '';
  assert.equal(storage.customerContact(state.job).phone, '');
  assert.doesNotMatch(storage.customerContact(state.job).contact, /777/);
  storage.syncCustomerContact(state.job);
  assert.equal(state.job.contact, 'jan@example.cz');
  const restored = storage.importBackup(storage.exportBackup(state), DEFAULT);
  assert.equal(restored.job.customerPhone, '');
  assert.equal(model(restored).customer.phone, '');
  assert.equal(orders.contactLinks(model(restored).customer).tel, '');
  restored.job.customerEmail = '';
  storage.syncCustomerContact(restored.job);
  const twice = storage.normalize(restored, DEFAULT);
  assert.equal(twice.job.contact, '');
  assert.equal(twice.job.customerEmail, '');
  assert.equal(orders.contactLinks({ contact: legacyContact, phone: '', email: '' }).email, '');
  assert.equal(orders.contactLinks({ contact: legacyContact, phone: '', email: '' }).tel, '');
});

test('loading and saving an issued legacy concept keeps it archived and leaves its history and PDF untouched', () => {
  const store = memory(), loaded = storage.load(store, DEFAULT, '2026-12-21');
  Object.assign(loaded.state, legacyState());
  assert.equal(loaded.save(loaded.state).ok, true);
  const calculation = calculator.calculate(loaded.state.job, loaded.state.rates);
  const issued = storage.addToArchive(store, loaded.state, model(loaded.state), calculation,
    { pdf: { id: randomUUID(), name: 'original-legacy.pdf', size: 101 } });
  assert.equal(loaded.save(loaded.state).ok, true);
  storage.archiveDraft(store, loaded.state.draftMeta.id);
  const originalArchive = store.getItem(storage.KEYS.archive);
  const reopened = storage.load(store, DEFAULT);
  assert.equal(reopened.state.job.customerPhone, '+420 777 123 456');
  assert.equal(reopened.save(reopened.state).ok, true);
  assert.equal(storage.listDrafts(store).length, 0);
  assert.equal(storage.isIssuedDraft({ state: reopened.state }, storage.readArchive(store)), true);
  assert.equal(store.getItem(storage.KEYS.archive), originalArchive);
  const revision = storage.revisionState(issued, DEFAULT);
  assert.equal(revision.job.customerEmail, 'jan@example.cz');
  assert.deepEqual(revision.rates, issued.state.rates);
  assert.deepEqual(model(revision).totals, issued.quote && model(issued.state).totals);
  reopened.state.job.customerPhone = '';
  storage.syncCustomerContact(reopened.state.job);
  assert.equal(reopened.save(reopened.state).ok, true);
  assert.equal(storage.listDrafts(store).length, 1);
  assert.equal(store.getItem(storage.KEYS.archive), originalArchive);
});

test('structured contacts reach offer HTML, PDF data and an independent job snapshot without changing prices', () => {
  const state = storage.defaults(DEFAULT);
  Object.assign(state.job, { customer: 'Jan Novák', number: 'N-CONTACT-002', date: '2026-12-21',
    address: 'Stavba 20, Jeseník', customerAddress: 'Fakturační 10, Brno', customerIco: '00123456', customerDic: 'CZ00123456',
    customerPhone: '+420 777 123 456', customerEmail: 'jan@example.cz', customerContactNote: 'Volat po 17 h' });
  const before = calculator.calculate(state.job, state.rates).price;
  storage.syncCustomerContact(state.job);
  const offer = model(state), snapshot = orders.snapshot(state);
  for (const party of [offer.customer, snapshot.s.client]) {
    assert.equal(party.phone, '+420 777 123 456');
    assert.equal(party.email, 'jan@example.cz');
    assert.equal(party.contactNote, 'Volat po 17 h');
    assert.match(party.contact, /777.*\njan@example\.cz.*\nVolat/s);
    assert.equal(party.ico, '00123456');
    assert.equal(party.dic, 'CZ00123456');
  }
  for (const output of [offers.renderOffer(offer), JSON.stringify(offers.buildPdfDefinition(offer))])
    for (const text of ['+420 777 123 456', 'jan@example.cz', 'Volat po 17 h', 'Fakturační 10, Brno', 'Stavba 20, Jeseník', '00123456', 'CZ00123456'])
      assert.ok(output.includes(text), text);
  assert.equal(offer.totals.price, before);
  state.job.customerEmail = 'changed@example.cz';
  assert.equal(snapshot.s.client.email, 'jan@example.cz');
  const links = orders.contactLinks(snapshot.s.client);
  assert.equal(links.tel, 'tel:+420777123456');
  assert.equal(links.email, 'jan@example.cz');
  assert.equal(new URL(links.map).searchParams.get('q'), state.job.address);
  assert.equal(orders.contactLinks(legacyContact, 'Jeseník').email, 'jan@example.cz');
});

test('a duplicate clears every customer contact field while a revision preserves the selected source', () => {
  const state = storage.normalize(legacyState('Jan Novák, tel. +420 777 123 456; jan@example.cz'), DEFAULT);
  const issued = { id: 'existing', seriesId: 'original-series', revision: 1, state };
  const revision = storage.revisionState(issued, DEFAULT);
  assert.deepEqual(storage.customerContact(revision.job), storage.customerContact(state.job));
  const copy = storage.duplicateState(issued, DEFAULT, '2026-12-22');
  for (const key of ['contact', ...keys, 'customer', 'customerIco', 'customerDic', 'customerAddress', 'address'])
    assert.equal(copy.job[key], '', key);
  assert.notEqual(copy.draftMeta.seriesId, issued.seriesId);
});

test('the applicator projection retains separated contacts and the legacy fallback', async () => {
  const { fieldArchive } = await import('../integrations/field-archive.mjs');
  const state = storage.normalize(legacyState(), DEFAULT);
  const record = orders.create(orders.snapshot(state), '2026-12-21', randomUUID());
  record.phase = 2;
  record.visit = { workerId: 'worker-contact', from: '2026-12-22', to: '2026-12-22', time: '08:00', team: 'A' };
  const api = fieldArchive({ get: async () => ({ record, version: 1 }) }, 'worker-contact');
  const result = await api.get(record.id);
  const client = result.record.s.client;
  assert.equal(client.phone, '+420 777 123 456');
  assert.equal(client.email, 'jan@example.cz');
  assert.equal(client.contact, legacyContact);
  assert.equal(orders.contactLinks(client).tel, 'tel:+420777123456');
  assert.equal(client.address, undefined);
  assert.equal(client.ico, undefined);
});

test('new version display metadata uses V while previously stored PDF metadata is not rewritten', () => {
  const store = memory(), state = storage.normalize(legacyState(), DEFAULT);
  const meta = storage.revisionMetadata(store, state);
  assert.equal(meta.label, 'V01');
  const issued = storage.addToArchive(store, state, model(state), calculator.calculate(state.job, state.rates), { revisionMeta: meta });
  assert.equal(storage.revisionLabel(issued), 'V01');
  assert.equal(storage.revisionMetadata(store, storage.revisionState(issued, DEFAULT)).label, 'V02');
  assert.match(storage.archiveCsv(storage.readArchive(store)), /"Verze"/);
});
