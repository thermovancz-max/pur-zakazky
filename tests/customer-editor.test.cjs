'use strict';
const { test: nodeTest } = require('node:test');
const test = (name, fn) => nodeTest(name, { timeout: 15000 }, fn);
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT } = require('../js/calculator.js');
const storage = require('../js/storage.js');

const legacyContact = '+420777123456; jana@example.test';
function legacyCustomer(contact = legacyContact) {
  const job = { ...DEFAULT.job, number: 'N-2026-CONTACT', customer: 'Jana Novotná',
    date: '2026-12-21', address: 'Krnov', distance: 42.5, contact };
  // Model an actual old record, with only its combined contact field.
  for (const key of ['customerPhone', 'customerEmail', 'customerContactNote']) delete job[key];
  return appHarness({ [storage.KEYS.legacy]: JSON.stringify({ job, rates: DEFAULT.rates }) });
}
function identity(app) {
  for (const [key, value] of Object.entries({ number: 'N-2026-PRIVATE', customer: 'Jana Novotná',
    address: 'Krnov', distance: 42.5 })) app.input('job_' + key, value);
}
const value = (app, key) => app.document.getElementById('job_' + key).value;

test('legacy combined contacts populate separate fields while preserving the original text and ambiguous notes', () => {
  const app = legacyCustomer();
  assert.equal(value(app, 'customerPhone'), '+420777123456');
  assert.equal(value(app, 'customerEmail'), 'jana@example.test');
  assert.equal(app.read('j.contact'), legacyContact, 'loading alone must not rewrite the old contact');
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(value(reopened, 'customerPhone'), '+420777123456');
  assert.equal(value(reopened, 'customerEmail'), 'jana@example.test');
  assert.equal(reopened.read('j.contact'), legacyContact);

  const ambiguous = '+420777123456 nebo +420777987654; přes recepci';
  const uncertain = legacyCustomer(ambiguous);
  assert.equal(value(uncertain, 'customerPhone'), '', 'two possible numbers must not be reduced to an arbitrary one');
  const note = uncertain.document.getElementById('job_customerContactNote');
  assert.ok(note, 'unstructured legacy information stays visible for editing');
  for (const fragment of ['+420777123456', '+420777987654', 'přes recepci']) assert.ok(note.value.includes(fragment));
  assert.equal(uncertain.read('j.contact'), ambiguous);
});

test('phone and email can be edited independently and both survive reopening the same draft', () => {
  const app = appHarness();
  identity(app);
  assert.equal(app.document.getElementById('job_customerPhone').type, 'tel');
  assert.equal(app.document.getElementById('job_customerEmail').type, 'email');
  app.input('job_customerPhone', '+420777123456');
  assert.equal(value(app, 'customerEmail'), '');
  app.input('job_customerEmail', 'jana@example.test');
  assert.equal(value(app, 'customerPhone'), '+420777123456');
  app.input('job_customerPhone', '+420777222333');
  assert.equal(value(app, 'customerEmail'), 'jana@example.test');
  app.input('job_customerEmail', 'fakturace@example.test');
  assert.equal(value(app, 'customerPhone'), '+420777222333');
  const id = app.read('state.draftMeta.id');
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('state.draftMeta.id'), id);
  assert.equal(value(reopened, 'customerPhone'), '+420777222333');
  assert.equal(value(reopened, 'customerEmail'), 'fakturace@example.test');
  assert.ok(reopened.read('j.contact').includes('+420777222333'));
  assert.ok(reopened.read('j.contact').includes('fakturace@example.test'));
  assert.ok(!reopened.read('j.contact').includes('+420777123456'));
  assert.ok(!reopened.read('j.contact').includes('jana@example.test'));
});

test('deleting a migrated phone does not resurrect it from the legacy combined contact on later edits or reloads', () => {
  const app = legacyCustomer();
  app.input('job_customerPhone', '');
  assert.equal(app.read('j.customerPhone'), '');
  assert.equal(value(app, 'customerEmail'), 'jana@example.test');
  assert.ok(!app.read('j.contact').includes('+420777123456'));
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(value(reopened, 'customerPhone'), '');
  assert.equal(value(reopened, 'customerEmail'), 'jana@example.test');
  reopened.input('job_customerEmail', 'novy@example.test');
  const again = appHarness({}, { stored: app.stored });
  assert.equal(value(again, 'customerPhone'), '');
  assert.equal(again.read('j.customerPhone'), '');
  assert.equal(value(again, 'customerEmail'), 'novy@example.test');
  assert.ok(!again.read('j.contact').includes('+420777123456'));
});

test('IČO, DIČ and the billing address are visible in the customer tab without expanding details', () => {
  const app = appHarness();
  const doc = app.document;
  doc.getElementById('tab_customer').click();
  for (const key of ['customerIco', 'customerDic', 'customerAddress']) {
    const input = doc.getElementById('job_' + key);
    assert.ok(input.closest('#customerPanel'), key);
    assert.equal(input.closest('details'), null, key + ' is not folded away');
    assert.equal(input.closest('[hidden]'), null, key + ' is visible in the selected tab');
    assert.ok(doc.querySelector('label[for="job_' + key + '"]').textContent.trim(), key + ' has a visible label');
  }
  assert.ok(doc.getElementById('customerLookupStatus'), 'the existing ARES status remains next to IČO');
});

test('editing and reopening the billing address leaves the worksite, route and calculated distance unchanged', () => {
  const app = appHarness();
  identity(app);
  const before = app.read('JSON.stringify({ address:j.address, distance:j.distance, source:j.distanceSource, route:j.route, price:calculate(j,r).price })');
  app.input('job_customerAddress', 'Fakturační 12, 790 01 Jeseník');
  assert.equal(app.read('JSON.stringify({ address:j.address, distance:j.distance, source:j.distanceSource, route:j.route, price:calculate(j,r).price })'), before);
  assert.equal(value(app, 'address'), 'Krnov');
  assert.equal(app.document.getElementById('customerWorksite').value, 'Krnov');
  assert.equal(value(app, 'distance'), '42.5');
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(value(reopened, 'customerAddress'), 'Fakturační 12, 790 01 Jeseník');
  assert.equal(reopened.read('JSON.stringify({ address:j.address, distance:j.distance, source:j.distanceSource, route:j.route, price:calculate(j,r).price })'), before);
  assert.equal(reopened.document.getElementById('customerWorksite').value, 'Krnov');
});

test('a private customer can issue a fixed offer with blank optional phone, email and business identifiers', async () => {
  const app = appHarness();
  identity(app);
  for (const key of ['customerPhone', 'customerEmail', 'customerIco', 'customerDic', 'customerAddress']) {
    app.input('job_' + key, '');
    assert.equal(app.document.getElementById('job_' + key).hasAttribute('required'), false, key);
  }
  assert.deepEqual(JSON.parse(app.read('JSON.stringify(fixedOfferIssues(calculate(j,r)))')), []);
  assert.equal(app.document.getElementById('saveJob').disabled, false);
  await app.read('$("saveJob").onclick()');
  const records = storage.readArchive(app.localStorage);
  assert.equal(records.length, 1);
  assert.equal(records[0].state.job.customer, 'Jana Novotná');
  for (const key of ['contact', 'customerPhone', 'customerEmail', 'customerIco', 'customerDic', 'customerAddress'])
    assert.equal(records[0].state.job[key], '', key);
  assert.ok(Number.isFinite(records[0].quote.price));
});
