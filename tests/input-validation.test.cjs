'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT, calculate } = require('../js/calculator.js');

const missingDistance = 'Doplňte jednosměrnou vzdálenost v poli „Km tam“.';
const invalidDistance = 'V poli „Km tam“ zadejte nezápornou vzdálenost v km.';
const calculation = app => JSON.parse(app.read('JSON.stringify(calculate(j, r))'));

// Include the fixed offer identity so its requirements cannot hide a calculation error.
function krnovOffer() {
  const app = appHarness();
  for (const [key, value] of Object.entries({
    number: 'N-2026-VAL', customer: 'Testovací zákazník', area: 35,
    thick: 250, foam: 'S500 – měkká', address: 'Krnov',
  })) app.input('job_' + key, value);
  return app;
}
function assertDistanceError(app, message = missingDistance) {
  const result = calculation(app);
  assert.deepEqual(result.errors, [message]);
  assert.deepEqual(result.inputErrors, [{ key: 'distance', message }]);
  assert.equal(result.price, undefined);
  const input = app.document.getElementById('job_distance');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(input.hasAttribute('data-calculation-invalid'), true);
  assert.equal(input.getAttribute('aria-errormessage'), 'alert');
  assert.equal(app.document.getElementById('alert').textContent, message);
  assert.equal(app.document.getElementById('printBtn').disabled, true);
  assert.equal(app.document.getElementById('saveJob').disabled, true);
}
function assertFixFocus(app, field) {
  const doc = app.document;
  const focused = [];
  for (const id of new Set(['job_area', 'job_cycleCount', 'job_distance', field])) {
    doc.getElementById(id).addEventListener('focus', () => focused.push(id));
  }
  doc.getElementById('tab_customer').click();
  assert.equal(doc.getElementById('calculationPanel').hidden, true);
  const action = doc.querySelector('#saveRequirements [data-focus-field="' + field + '"]');
  assert.ok(action, 'the error has an actionable explanation');
  assert.equal(action.dataset.focusField, field);
  action.click();
  assert.deepEqual(focused, [field]);
  assert.equal(doc.getElementById('calculationPanel').hidden, false);
}
function assertReady(app) {
  assert.deepEqual(calculation(app).errors, []);
  assert.ok(Number.isFinite(calculation(app).price));
  assert.equal(app.document.getElementById('printBtn').disabled, false);
  assert.equal(app.document.getElementById('saveJob').disabled, false);
  assert.equal(app.document.getElementById('job_distance').getAttribute('aria-invalid'), null);
  assert.equal(app.document.getElementById('job_distance').hasAttribute('data-calculation-invalid'), false);
  assert.equal(app.document.getElementById('job_distance').hasAttribute('aria-errormessage'), false);
  assert.equal(app.document.getElementById('alert').hidden, true);
  assert.notEqual(app.document.getElementById('mobilePrice').textContent, '—');
}

test('35 m², 250 mm S500 and Krnov explain the cleared distance and focus Km tam instead of valid quantities', () => {
  const app = krnovOffer();
  assert.equal(app.read('j.address'), 'Krnov');
  assert.equal(app.read('j.distance'), null, 'changing the site invalidates the previous route');
  assert.equal(app.document.getElementById('job_distance').value, '');
  assertDistanceError(app);
  assertFixFocus(app, 'job_distance');
  assert.equal(app.read('j.area'), 35);
  assert.equal(app.read('j.thick'), 250);
  assert.equal(app.read('j.foam'), 'S500 – měkká');
  for (const id of ['job_area', 'job_thick', 'job_cycleCount']) {
    assert.notEqual(app.document.getElementById(id).getAttribute('aria-invalid'), 'true', id);
  }
});

test('distance validation distinguishes missing and invalid values from explicit zero and fractional kilometers', () => {
  for (const distance of [null, undefined, '']) {
    const result = calculate({ ...DEFAULT.job, area: 35, distance }, DEFAULT.rates);
    assert.deepEqual(result.errors, [missingDistance], String(distance));
    assert.deepEqual(result.inputErrors, [{ key: 'distance', message: missingDistance }]);
    assert.equal(result.price, undefined);
  }
  for (const distance of [-1, NaN, Infinity, -Infinity, 'neplatné']) {
    const result = calculate({ ...DEFAULT.job, area: 35, distance }, DEFAULT.rates);
    assert.deepEqual(result.errors, [invalidDistance], String(distance));
    assert.deepEqual(result.inputErrors, [{ key: 'distance', message: invalidDistance }]);
    assert.equal(result.price, undefined);
  }
  for (const distance of [0, 0.1, 42.5]) {
    const result = calculate({ ...DEFAULT.job, area: 35, distance }, DEFAULT.rates);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.inputErrors || [], []);
    assert.ok(Number.isFinite(result.price));
    assert.equal(result.km, distance * 2 * result.trips);
  }
});

test('clearing or making kilometers negative blocks the price and valid input removes the error and restores output', () => {
  const app = krnovOffer();
  app.input('job_distance', '0');
  assertReady(app);
  assert.equal(app.read('j.distance'), 0);
  app.input('job_distance', '');
  assertDistanceError(app);
  assert.equal(app.document.getElementById('mobilePrice').textContent, '—');
  app.input('job_distance', '-1');
  assertDistanceError(app, invalidDistance);
  app.input('job_distance', '42.5');
  assertReady(app);
  assert.equal(app.document.getElementById('job_distance').value, '42.5');
  assert.equal(calculation(app).price, calculate({ ...DEFAULT.job, area: 35, distance: 42.5 }, DEFAULT.rates).price);
  assert.equal(app.read('j.area'), 35);
  assert.equal(app.read('j.thick'), 250);
});

test('reopening a draft preserves missing kilometers and later preserves an explicit zero without substituting defaults', () => {
  const first = krnovOffer();
  const draftId = first.read('state.draftMeta.id');
  const blank = appHarness({}, { stored: first.stored });
  assert.equal(blank.read('state.draftMeta.id'), draftId);
  assert.equal(blank.read('j.address'), 'Krnov');
  assert.equal(blank.read('j.area'), 35);
  assert.equal(blank.read('j.distance'), null);
  assert.equal(blank.document.getElementById('job_distance').value, '');
  assertDistanceError(blank);
  blank.input('job_distance', '0');
  const zero = appHarness({}, { stored: first.stored });
  assert.equal(zero.read('state.draftMeta.id'), draftId);
  assert.equal(zero.read('j.distance'), 0);
  assert.equal(zero.document.getElementById('job_distance').value, '0');
  assertReady(zero);
  assert.equal(calculation(zero).km, 0);
});

test('valid cycles with an inactive blank area still send a missing-distance correction to Km tam', () => {
  const app = krnovOffer();
  app.input('job_quantityMode', 'cycles');
  app.input('job_cycleCount', '2500');
  app.input('job_area', '');
  assert.equal(app.document.getElementById('wrap_job_area').hidden, true);
  assertDistanceError(app);
  assertFixFocus(app, 'job_distance');
  assert.notEqual(app.document.getElementById('job_cycleCount').getAttribute('aria-invalid'), 'true');
  app.input('job_distance', '0');
  assertReady(app);
  assert.equal(calculation(app).cycles, 2500);
  assert.equal(app.read('j.area'), null, 'the inactive area is not required for cycles');
});

test('missing, zero, negative and nonnumeric active quantities remain blocked and focus their own controls', () => {
  for (const [mode, key] of [['area', 'area'], ['cycles', 'cycleCount']]) {
    for (const value of ['', '0', '-1', 'neplatné']) {
      const app = krnovOffer();
      app.input('job_distance', '90');
      app.input('job_quantityMode', mode);
      app.input('job_' + key, value);
      const result = calculation(app);
      assert.ok(result.errors.length, mode + ': ' + value);
      assert.equal(result.price, undefined);
      assert.equal(app.document.getElementById('printBtn').disabled, true);
      assert.equal(app.document.getElementById('saveJob').disabled, true);
      assert.equal(app.document.getElementById('job_distance').hasAttribute('data-calculation-invalid'), false);
      assertFixFocus(app, 'job_' + key);
    }
  }
});

test('invalid trips, nights, meal days and bags open every containing detail and focus the actual field', () => {
  for (const [key, value] of [['trips', '-1'], ['nights', '1.5'], ['mealDays', '-1'], ['bags', '1.5']]) {
    const app = krnovOffer();
    app.input('job_distance', '90');
    app.input('job_logisticsMode', 'manual');
    app.input('job_' + key, value);
    const input = app.document.getElementById('job_' + key);
    const details = [];
    for (let parent = input.parentElement; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') { parent.open = false; details.push(parent); }
    }
    assert.ok(details.length > 0, key + ' starts in folded controls');
    const result = calculation(app);
    assert.equal(result.errors.length, 1, key);
    assert.equal(result.inputErrors.length, 1, key);
    assert.equal(result.inputErrors[0].key, key);
    assert.equal(input.getAttribute('aria-invalid'), 'true');
    assertFixFocus(app, 'job_' + key);
    for (const detail of details) assert.equal(detail.open, true, key + ' opens all parent details');
    assert.equal(input.closest('[hidden]'), null, key + ' is not left in a hidden panel');
    app.input('job_' + key, '0');
    assertReady(app);
    assert.equal(input.getAttribute('aria-invalid'), null);
    assert.equal(input.hasAttribute('data-calculation-invalid'), false);
  }
});

test('URSA with explicit test rates uses the same missing and negative kilometer errors and accepts zero', () => {
  const app = krnovOffer();
  // Synthetic values for exercising validation; they are not production prices.
  const testRates = { ursaBagPrice: 500, ursaMachine: 1000, ursaWage: 4000, ursaPpe: 200,
    ursaLoosePerf: 30, ursaCavityPerf: 15 };
  for (const [key, value] of Object.entries(testRates)) app.input('rates_' + key, value);
  app.document.querySelector('[data-technology="ursa"]').click();
  assert.equal(app.read('j.ursaArea'), 35);
  assertDistanceError(app);
  assertFixFocus(app, 'job_distance');
  assert.notEqual(app.document.getElementById('job_ursaArea').getAttribute('aria-invalid'), 'true');
  app.input('job_distance', '-1');
  assertDistanceError(app, invalidDistance);
  app.input('job_distance', '0');
  assertReady(app);
  assert.equal(calculation(app).ursa, true);
  assert.equal(calculation(app).km, 0);
  const direct = calculate({ ...DEFAULT.job, technology: 'ursa', ursaArea: 35, distance: null },
    { ...DEFAULT.rates, ...testRates });
  assert.deepEqual(direct.errors, [missingDistance]);
  assert.deepEqual(direct.inputErrors, [{ key: 'distance', message: missingDistance }]);
});
