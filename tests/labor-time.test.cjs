'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT, calculate, compareVariants, roundMoney } = require('../js/calculator');
const storage = require('../js/storage');
const { appHarness } = require('./helpers/app-harness.cjs');

const example = { ...DEFAULT.job, method: 'K hraně bez ořezu', condition: 'Standard',
  distance: 50, cover: 'Náročné zakrytí', strategy: 1 };
const rates = { ...DEFAULT.rates, hours: 10 };
const harder = 'Složitý úklid / ořez';
const line = (result, key) => new Map(result.costItems).get(key);

test('finishing and site conditions affect labor even within a single reservation bracket', () => {
  for (const paidDays of [null, 2]) {
    const job = { ...example, paidDays };
    const normal = calculate(job, rates);
    const cleanup = calculate({ ...job, finish: harder }, rates);
    const high = calculate({ ...job, condition: 'Vysoký strop / lešení' }, rates);
    assert.deepEqual([normal.price, cleanup.price, high.price], [60600, 61800, 63000]);
    for (const result of [normal, cleanup, high]) {
      assert.deepEqual(result.errors, []);
      assert.equal(result.reserve, 2);
      assert.equal(result.trips, 2);
      assert.equal(result.hours, result.normHours);
      assert.equal(result.hourlyWage, 650);
      assert.equal(line(result, 'Stroj a OOPP'), 4300);
      assert.equal(result.travelCost, 3200);
      assert.ok(Math.abs(line(result, 'Posádka') - 650 * result.normHours) < 1e-8);
    }
    assert.equal(roundMoney(line(normal, 'Posádka')), 6620.83);
    assert.equal(roundMoney(line(cleanup, 'Posádka')), 7523.67);
    assert.ok(Math.abs(cleanup.normHours * 0.88 - normal.normHours) < 1e-10);
  }
});

test('crossing day boundaries charges extra equipment and travel only when applicable', () => {
  const job = { ...example, condition: 'Extrémní členitost' };
  const clean = calculate(job, rates);
  const hard = calculate({ ...job, finish: harder }, rates);
  const fixed = calculate({ ...job, paidDays: 2 }, rates);
  const fixedHard = calculate({ ...job, paidDays: 2, finish: harder }, rates);
  assert.deepEqual([clean.reserve, hard.reserve, fixed.days, fixedHard.days], [3, 4, 2, 2]);
  assert.deepEqual([clean.price, hard.price, fixed.price, fixedHard.price], [81960, 90360, 76920, 80400]);
  assert.equal(line(clean, 'Posádka'), line(fixed, 'Posádka'));
  assert.equal(line(hard, 'Posádka'), line(fixedHard, 'Posádka'));
  assert.equal(roundMoney(hard.cost - fixedHard.cost), 2 * (1800 + 350 + 100 * 16));
  const away = calculate({ ...job, distance: 140, finish: harder }, rates);
  assert.equal(away.trips, 1);
  assert.equal(away.nights, 3);
  assert.equal(away.accommodationCost, 3 * rates.hotel);
  assert.equal(line(away, 'Posádka'), line(hard, 'Posádka'));
});

test('an exact day and a partial day charge actual labor for one or two people', () => {
  for (const crew of [1, 2]) {
    const wage = crew === 1 ? 3800 : 6500;
    for (const area of [25, 100, 100.01]) {
      const o = calculate({ ...example, performance: 'Ruční výkon', manualPerf: 100, crew, area },
        { ...rates, soloWage: 3800, soloPpe: 200 });
      assert.deepEqual(o.errors, []);
      assert.equal(o.days, Math.ceil(area / 100));
      assert.equal(line(o, 'Posádka'), area / 100 * wage);
      assert.equal(line(o, 'Stroj a OOPP'), o.days * (1800 + (crew === 1 ? 200 : 350)));
    }
  }
});

test('price follows labor in all units and thicknesses, while agreed prices keep the new margin', () => {
  for (const input of [{}, { quantityMode: 'cycles', cycleCount: 2500 },
    { quantityMode: 'volume', netVolume: 30, volumeArea: 120 }]) {
    const job = { ...example, ...input, paidDays: 2, commission: 3, manualCyclePrice: 40,
      manualVolumePrice: 3000, customMargin: 24, targetPrice: 85000 };
    for (const strategy of [1, 2, 3, 4, 5, 6, 7]) {
      const normal = compareVariants({ ...job, strategy }, rates);
      const hard = compareVariants({ ...job, strategy, finish: harder }, rates);
      for (let i = 0; i < normal.length; i++) {
        const a = normal[i].calculation, b = hard[i].calculation;
        assert.deepEqual(a.errors, []);
        assert.deepEqual(b.errors, []);
        assert.ok(b.cost > a.cost);
        assert.equal(a.kg, b.kg);
        assert.equal(a.travelCost, b.travelCost);
        if (strategy === 5 || strategy === 7) {
          assert.equal(b.price, a.price);
          assert.ok(b.contribution < a.contribution && b.margin < a.margin);
        } else {
          assert.ok(b.price > a.price);
          const target = strategy === 6 ? job.customMargin : rates.margins[strategy - 1][1];
          assert.ok(b.margin >= target / 100 - 0.005 / b.price);
        }
      }
    }
  }
});

test('old saved offers and backups retain full days until the user converts the working copy', () => {
  const old = storage.defaults(DEFAULT);
  delete old.job.laborMode;
  const backup = storage.importBackup(storage.exportBackup(old), DEFAULT);
  assert.equal(calculate(backup.job, backup.rates).price, 91440);
  const saved = JSON.stringify([{ id: 'previous', state: old, quote: { price: 91440 } }]);
  const app = appHarness({ [storage.KEYS.archive]: saved });
  const doc = app.document;
  doc.querySelector('[data-load-job]').click();
  assert.equal(doc.getElementById('legacyLabor').hidden, false);
  assert.equal(app.read('currentOffer().totals.price'), 91440);
  assert.equal(app.read('calculate(j,r).hours'), 16);
  doc.getElementById('useNormTime').click();
  assert.equal(doc.getElementById('legacyLabor').hidden, true);
  assert.equal(app.read('currentOffer().totals.price'), 85200);
  assert.match(doc.getElementById('costBreakdown').textContent.replace(/\s/g, ''), /Práceposádky·11,17h9077,71Kč/);
  assert.equal(app.stored.get(storage.KEYS.archive), saved);
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('currentOffer().totals.price'), 85200);
  reopened.document.querySelector('[data-load-job]').click();
  assert.equal(reopened.read('currentOffer().totals.price'), 91440);
  reopened.document.getElementById('newOfferBtn').click();
  assert.equal(reopened.read('j.laborMode'), 'time');
});

test('current drafts keep all inputs and recalculate instantly on the next finish change', () => {
  const job = { ...example, paidDays: 2, customer: 'Zkouška času' };
  delete job.laborMode;
  const app = appHarness({ [storage.KEYS.draft]: JSON.stringify({ version: 1, job }),
    [storage.KEYS.settings]: JSON.stringify({ version: 1, rates }) });
  assert.equal(app.read('currentOffer().totals.price'), 60600);
  app.input('job_finish', harder);
  assert.equal(app.read('currentOffer().totals.price'), 61800);
  const next = appHarness({}, { stored: app.stored });
  assert.equal(next.read('j.customer'), job.customer);
  assert.equal(next.read('j.paidDays'), 2);
  assert.equal(next.read('j.finish'), harder);
  assert.equal(next.read('currentOffer().totals.price'), 61800);
});
