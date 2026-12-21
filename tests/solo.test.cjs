'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT, CAVITY, calculate, compareVariants } = require('../js/calculator');
const storage = require('../js/storage');

const solo = { ...DEFAULT.job, crew: 1 };
const rates = { ...DEFAULT.rates, soloWage: 3800, soloPpe: 200 };
const calc = (job = {}, overrides = {}) => calculate({ ...solo, ...job }, { ...rates, ...overrides });
const cost = (out, key) => new Map(out.costItems).get(key);

test('solo percentage follows the adjusted two-person norm at each thickness in all units', () => {
  for (const fields of [{}, { quantityMode: 'cycles', cycleCount: 2500 },
    { quantityMode: 'volume', netVolume: 30, volumeArea: 120 }]) {
    const pair = compareVariants({ ...DEFAULT.job, ...fields }, rates);
    const one = compareVariants({ ...solo, ...fields }, rates);
    for (const [i, { calculation: single }] of one.entries()) {
      const two = pair[i].calculation;
      assert.deepEqual(single.errors, []);
      assert.equal(single.perf, two.perf * 0.6);
      assert.ok(Math.abs(single.normHours - two.normHours / 0.6) < 1e-8);
      assert.equal(single.reserve, Math.ceil(two.normDays / 0.6));
      for (const key of ['kg', 'area', 'volume', 'cycles', 'R']) assert.equal(single[key], two[key]);
    }
  }
});

test('one worker changes paid days, trips and price without scaling the machine', () => {
  const job = { distance: 50, cover: 'Náročné zakrytí', strategy: 1 };
  const one = calc(job, { hours: 10 });
  assert.equal(one.perf.toFixed(1), '40.6');
  assert.equal(one.normHours.toFixed(1), '29.6');
  assert.equal(one.days, 3);
  assert.equal(one.trips, 3);
  assert.equal(one.km, 300);
  assert.equal(one.price, 75480);
  assert.equal(cost(one, 'Posádka'), 120 / (102 * 0.78 * 0.85 * 0.6) * 3800);
  assert.equal(cost(one, 'Stroj a OOPP'), 3 * (1800 + 200));
  const away = calc({ ...job, distance: 120, mealDays: 2, paidDays: 4 }, { hotelUnit: 'Osoba' });
  assert.equal(away.reserve, 3);
  assert.equal(away.trips, 1);
  assert.equal(away.nights, 3);
  assert.equal(cost(away, 'Stravné a ubytování'), 2 * 450 + 3 * 1800);
});

test('unset solo costs keep valid planning but never produce a quote, explicit zero is allowed', () => {
  assert.equal(DEFAULT.rates.soloWage, null);
  assert.equal(DEFAULT.rates.soloPpe, null);
  assert.equal(calc({}, { crewCost: 1, ppe: 0 }).price, 92160);
  const free = calc({}, { soloWage: 0, soloPpe: 0 });
  assert.equal(cost(free, 'Posádka'), 0);
  assert.equal(cost(free, 'Stroj a OOPP'), 3 * 1800);
  for (const bad of [{ soloWage: null }, { soloPpe: null }, { soloPpe: -1 }, { soloWage: Infinity }]) {
    const invalid = calc({}, bad);
    assert.ok(invalid.missingSoloRates);
    assert.equal(invalid.price, undefined);
    assert.equal(invalid.days, 3);
    assert.equal(invalid.trips, 3);
    assert.equal(calc({ crew: 2 }, bad).price, 85200);
  }
});

test('manual output, cavities, layers and old saved manual quotes do not rescale performance', () => {
  for (const input of [{ performance: 'Ruční výkon', manualPerf: 60, layers: 2 },
    { construction: CAVITY, cavityPerf: 60 }]) {
    const manual = calc(input);
    assert.deepEqual(manual.errors, []);
    assert.equal(manual.perf, 60);
    assert.equal(manual.reserve, 2);
    const legacy = { ...DEFAULT.rates, crewCost: 3990, ppe: 174 };
    delete legacy.soloWage;
    delete legacy.soloPpe;
    const migrated = storage.normalize({ job: { ...solo, ...input }, rates: legacy }, DEFAULT);
    const restored = calculate(migrated.job, migrated.rates);
    assert.equal(cost(restored, 'Posádka'), 2 * 3990);
    assert.equal(cost(restored, 'Stroj a OOPP'), 2 * (1800 + 174));
  }
  for (const job of [{ layers: 2 }, { thick: 400 }, { crew: 3 }]) {
    assert.match(calc(job).errors.join(), /ruční denní výkon/);
  }
});

test('the first solo setup is saved, two-person jobs remain unchanged and older archive prices are stable', async () => {
  const app = appHarness();
  const doc = app.document;
  assert.equal(doc.getElementById('soloSummary').hidden, true);
  app.input('job_crew', 1);
  assert.equal(doc.getElementById('soloSummary').hidden, false);
  assert.match(doc.getElementById('realizationMetrics').textContent, /51,6 m²\/den/);
  assert.match(doc.getElementById('logisticsSummary').textContent, /540 km/);
  assert.equal(doc.getElementById('printBtn').disabled, true);
  assert.equal(doc.getElementById('saveJob').disabled, true);
  doc.getElementById('tab_comparison').click();
  assert.match(doc.getElementById('woolChart').textContent, /264 mm/);
  assert.match(doc.getElementById('comparisonBasis').textContent, /Odhad práce/);
  assert.equal(doc.querySelectorAll('.variantReason').length, 0);
  assert.match(doc.querySelector('.selected .variantAmount').textContent, /18,6 h/);
  doc.querySelector('[data-variant="O 40 mm více"]').click();
  assert.equal(app.read('j.thickVariant'), 'O 40 mm více');
  doc.querySelector('[data-variant="Zadaná"]').click();
  doc.getElementById('editSoloRates').click();
  assert.equal(doc.getElementById('settingsOverlay').hidden, false);
  assert.equal(doc.getElementById('rates_soloWage').closest('details').open, true);
  app.input('rates_soloWage', 3800);
  assert.equal(doc.getElementById('printBtn').disabled, true);
  app.input('rates_soloPpe', 200);
  doc.getElementById('closeSettings').click();
  assert.match(doc.getElementById('comparisonBasis').textContent, /Ceny bez DPH/);
  assert.equal(doc.getElementById('printBtn').disabled, false);
  assert.equal(app.read('calculate(j,r).price'), 92160);
  for (const [key, value] of Object.entries({ number: 'N-SOLO-001', customer: 'Samostatná posádka', address: 'Jeseník', distance: 90 }))
    app.input('job_' + key, value);
  assert.equal(doc.getElementById('saveJob').disabled, false);
  await app.read('$("saveJob").onclick()');
  const issued = app.read('PURStorage.readArchive(storage)[0]');
  assert.equal(issued.revision, 1);
  assert.equal(issued.quote.price, 92160);
  const original = JSON.stringify(issued);
  const fresh = appHarness({}, { stored: app.stored });
  assert.equal(fresh.read('calculate(j,r).price'), 92160);
  fresh.input('job_crew', 2);
  assert.equal(fresh.read('calculate(j,r).price'), 85200);
  fresh.document.getElementById('newOfferBtn').click();
  fresh.input('job_crew', 1);
  assert.equal(fresh.read('calculate(j,r).price'), 92160);
  fresh.input('rates_soloWage', 3700);
  fresh.input('rates_soloPpe', 100);
  assert.equal(fresh.read('r.soloWage'), 3700);
  fresh.document.querySelector('[data-load-job]').click();
  assert.equal(fresh.read('state.draftMeta.baseQuoteId'), issued.id);
  assert.equal(fresh.read('calculate(j,r).price'), 92160, 'opening a revision preserves the issued price');
  assert.equal(fresh.read('r.soloWage'), 3800);
  assert.equal(fresh.read('r.soloPpe'), 200);
  assert.equal(fresh.read('PURStorage.readSettings(storage, DEFAULT).soloWage'), 3700);
  assert.equal(fresh.read('PURStorage.readSettings(storage, DEFAULT).soloPpe'), 100);
  assert.equal(fresh.read('previewReprice()'), true);
  assert.equal(fresh.read('calculate(j,r).price'), 92160, 'previewing new rates does not change the price');
  assert.equal(fresh.read('applyCurrentRates()'), true);
  assert.equal(fresh.read('calculate(j,r).price'), 91320);
  assert.equal(fresh.read('r.soloWage'), 3700);
  assert.equal(fresh.read('r.soloPpe'), 100);
  assert.equal(JSON.stringify(fresh.read('PURStorage.readArchive(storage)[0]')), original);
  await fresh.read('$("saveJob").onclick()');
  const revisions = fresh.read('PURStorage.readArchive(storage)');
  assert.equal(revisions.length, 2);
  const revised = revisions.find(record => record.id !== issued.id);
  assert.equal(revised.revision, 2);
  assert.equal(revised.seriesId, issued.seriesId);
  assert.equal(revised.quote.price, 91320);
  assert.equal(JSON.stringify(revisions.find(record => record.id === issued.id)), original);
  fresh.input('job_performance', 'Ruční výkon');
  fresh.input('job_manualPerf', 100);
  assert.equal(fresh.read('calculate(j,r).normHours'), 9.6);
  assert.equal(fresh.document.getElementById('soloPerformance').textContent, 'Ruční výkon');
});
