'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT, advancePayment, calculate, toCents } = require('../js/calculator');
const storage = require('../js/storage');
const offers = require('../js/offers');

test('one pricing group preserves each strategy ID, rate and VAT', () => {
  const app = appHarness();
  const doc = app.document;
  assert.equal(doc.querySelectorAll('#pricingControls select').length, 1);
  assert.equal(doc.querySelector('#pricingControls select').id, 'job_vat');
  const buttons = Array.from(doc.querySelectorAll('#job_strategy button'));
  assert.deepEqual(buttons.map(b => b.textContent), [
    'B2C38 %', 'Akce25 %', 'B2B20 %', 'Rámcová15 %', 'Ruční cena', 'Vlastní marže', 'Cílová cena',
  ]);
  app.input('job_customMargin', 24);
  app.input('job_targetPrice', 81000);
  for (const [index, id] of [2, 1, 3, 4, 5, 6, 7].entries()) {
    buttons[index].click();
    assert.equal(app.read('j.strategy'), id);
    assert.equal(app.read('j.vat'), '12 %');
    assert.deepEqual(buttons.filter(b => b.getAttribute('aria-pressed') === 'true'), [buttons[index]]);
    const price = app.read('calculate(j, r).price');
    assert.equal(price, calculate({ ...DEFAULT.job, strategy: id, customMargin: 24, targetPrice: 81000 }, DEFAULT.rates).price);
    assert.ok(doc.getElementById('priceSummary').textContent.includes(buttons[index].firstChild.textContent));
  }
});

test('old draft retains custom rates and the 30% advance while read-only labels are unified', () => {
  const rates = { ...DEFAULT.rates, margins: [['A – Konkurenční', 23.5], ['B – Standardní', 35], ['C – B2B', 19], ['D – Rámcová', 14]] };
  const job = { ...DEFAULT.job, strategy: 1, advance: true };
  delete job.advancePercent;
  const app = appHarness({ [storage.KEYS.legacy]: JSON.stringify({ job, rates }) });
  assert.equal(app.read('calculate(j,r).price'), calculate(job, rates).price);
  assert.equal(app.document.querySelector('#job_strategy [aria-pressed=true]').textContent, 'Akce23,5 %');
  assert.deepEqual(JSON.parse(app.read('JSON.stringify(r.margins)')), [['Akce', 23.5], ['B2C', 35], ['B2B', 19], ['Rámcová', 14]]);
  assert.equal(app.read('currentOffer().totals.advancePercent'), 30);
  assert.equal(advancePayment(job, 100).advance, 30);
});

test('advance rounds half cents once and leaves the exact remainder even at the limits', () => {
  assert.deepEqual(advancePayment({ advance: true, advancePercent: 50 }, 1.01),
    { advancePercent: 50, advance: 0.51, balance: 0.5 });
  for (const advancePercent of [0.01, 12.34, 30, 37.5, 99.99, 100]) {
    const result = advancePayment({ advance: true, advancePercent }, 84707.17);
    assert.equal(toCents(result.advance) + toCents(result.balance), 8470717);
    if (advancePercent === 100) assert.equal(result.balance, 0);
    if (advancePercent === 0.01) assert.equal(result.advance, 8.47);
  }
});

test('invalid active advances block the offer and archive, unchecked ones are omitted', () => {
  const app = appHarness();
  app.input('job_advance', true);
  for (const value of ['', -1, 0, 0.001, 33.333, 100.01]) {
    app.input('job_advancePercent', value);
    for (const key of ['printBtn', 'saveJob', 'clientMode']) assert.ok(app.document.getElementById(key).disabled);
    assert.equal(app.document.getElementById('job_advancePercent').getAttribute('aria-invalid'), 'true');
    assert.throws(() => app.read('currentOffer()'), /Zadejte zálohu/);
  }
  app.input('job_advancePercent', '');
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('j.advancePercent'), null);
  assert.ok(reopened.document.getElementById('printBtn').disabled);
  reopened.input('job_advance', false);
  assert.ok(reopened.document.getElementById('wrap_job_advancePercent').hidden);
  assert.equal(reopened.document.getElementById('printBtn').disabled, false);
  assert.doesNotMatch(offers.offerMessage(reopened.read('currentOffer()')), /záloha|doplatek/i);
});

test('a custom advance survives draft, supplier switch, preview, PDF, message and archive', async () => {
  const first = appHarness();
  for (const [key, value] of Object.entries({ number: 'N-2026-042', customer: 'Zkouška zálohy', address: 'Jeseník', distance: 90 }))
    first.input('job_' + key, value);
  first.input('job_advance', true);
  first.input('job_advancePercent', 37.5);
  const app = appHarness({}, { stored: first.stored });
  const original = app.read('currentOffer()');
  app.input('job_supplierProfile', 'CHPB');
  app.document.getElementById('printBtn').click();
  const model = app.read('previewModel');
  assert.notEqual(model.supplier.name, original.supplier.name);
  assert.deepEqual(model.totals, original.totals);
  assert.equal(model.totals.advance, 35784);
  assert.equal(model.totals.balance, 59640);
  for (const output of [app.document.getElementById('previewContent').textContent,
    JSON.stringify(offers.buildPdfDefinition(model)), offers.offerMessage(model)]) {
    const compact = output.replace(/\s+/g, '');
    for (const fragment of ['Záloha37,5%', '35784,00Kč', '59640,00Kč']) assert.ok(compact.includes(fragment), fragment);
  }
  app.document.getElementById('closePreview').click();
  await app.read('$("saveJob").onclick()');
  const records = storage.readArchive(app.localStorage);
  assert.equal(records.length, 1);
  assert.equal(records[0].quote.advancePercent, 37.5);
  assert.equal(records[0].quote.balance, 59640);
  const csv = storage.archiveCsv(records);
  assert.match(csv, /"Záloha \(\%\)";"Doplatek";"Série nabídky";"Verze";"ID verze";"Vychází z verze";"Datum uložení"/);
  assert.ok(csv.endsWith(';37,5;59640;"' + records[0].seriesId + '";"V01";"'
    + records[0].versionId + '";"";"' + records[0].savedAt + '"\r\n'));
  app.document.getElementById('newOfferBtn').click();
  assert.equal(app.read('j.advancePercent'), 30);
  assert.equal(app.read('j.advance'), false);
  app.document.querySelector('[data-load-job]').click();
  assert.equal(app.read('j.advancePercent'), 37.5);
  assert.equal(app.read('currentOffer().totals.balance'), 59640);
});
