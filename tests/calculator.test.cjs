const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');
const vm = require('node:vm');
const { DEFAULT, calculate, compareVariants, roundMoney, toCents } = require('../js/calculator.js');

const job = overrides => ({ ...DEFAULT.job, ...overrides });
const rates = () => structuredClone(DEFAULT.rates);

function mapyJob(lengthMeters = 100000) {
  return job({
    address: 'Olomouc, Horní náměstí 1', distanceSource: 'mapy',
    distance: lengthMeters / 1000, paidDays: 2,
    route: {
      ...DEFAULT.job.route,
      originQuery: 'Jeseník', destinationQuery: 'Olomouc, Horní náměstí 1',
      originName: 'Jeseník', destinationName: 'Horní náměstí 1, Olomouc',
      startLon: 17.205, startLat: 50.229, endLon: 17.25, endLat: 49.59,
      lengthMeters, durationSeconds: 6700, calculatedAt: '2026-12-03T10:00:00.000Z',
    },
  });
}

function assertValid(result) {
  assert.deepEqual(result.errors, []);
}

test('a manual m² rate that rounds to zero must not produce a free quote', () => {
  const quote = manualPrice => calculate(job({ strategy: 5, area: 100, distance: 0, manualPrice }), rates());
  assert.match(quote(0.001).errors.join(' '), /ruční cenu v Kč za m²/);
  assertValid(quote(0.01));
  assert.equal(quote(0.01).price, 1);
});

test('loads in a browser without a module loader', () => {
  const source = fs.readFileSync(require.resolve('../js/calculator.js'), 'utf8');
  const browser = {};
  vm.runInNewContext(source, browser);
  const calculator = browser.PURCalculator;
  assert.equal(calculator.calculate(calculator.DEFAULT.job, calculator.DEFAULT.rates).price, 85200);
});

test('retains production estimates and includes a return journey on each default work day', () => {
  const result = calculate(job(), rates());
  assertValid(result);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.cost, 52754.09);
  assert.equal(result.baseUnitPrice, 710);
  assert.equal(result.perM, 710);
  assert.equal(result.effectivePerM, 710);
  assert.equal(result.price, 85200);
  assert.equal(result.vat, 10224);
  assert.equal(result.total, 95424);
  assert.equal(result.perf, 85.9248);
  assert.equal(result.kg, 392.04);
  assert.equal(result.bags, 25);
  assert.ok(Math.abs(result.normDays - 1.3965700240210044) < 1e-12);
  assert.ok(Math.abs(result.normHours - 11.172560192168035) < 1e-12);
  assert.equal(result.reserve, 2);
  assert.equal(result.days, 2);
  assert.equal(result.hours, result.normHours);
  assert.equal(result.logisticsMode, 'commute');
  assert.equal(result.trips, 2);
  assert.equal(result.nights, 0);
  assert.equal(result.km, 360);
  assert.equal(result.travelCost, 5760);
  assert.equal(result.accommodationCost, 0);
});

test('manual site days change daily costs without rounding labor or changing the reservation', () => {
  const baseline = calculate(job(), rates());
  for (const [paidDays, expectedCost] of [[1, 47724.09], [3, 57784.09]]) {
    const result = calculate(job({ paidDays }), rates());
    assertValid(result);
    assert.equal(result.normDays, baseline.normDays);
    assert.equal(result.normHours, baseline.normHours);
    assert.equal(result.reserve, 2);
    assert.equal(result.days, paidDays);
    assert.equal(result.hours, baseline.normHours);
    assert.equal(new Map(result.costItems).get('Posádka'), baseline.normDays * DEFAULT.rates.crewCost);
    assert.equal(result.cost, expectedCost);
    assert.notEqual(result.price, baseline.price);
    assert.deepEqual(result.warnings, paidDays === 1
      ? ['Dny v ceně jsou nižší než odhad. Zkontrolujte stroj, OOPP a dopravu.'] : []);
  }
});

test('automatic logistics uses daily returns through the distance limit and only intervening nights beyond it', () => {
  const cases = [
    [100, 1, 'commute', 1, 0, 200, 3200, 0],
    [100, 2, 'commute', 2, 0, 400, 6400, 0],
    [100, 3, 'commute', 3, 0, 600, 9600, 0],
    [100.001, 1, 'overnight', 1, 0, 200.002, 3200.032, 0],
    [100.001, 2, 'overnight', 1, 1, 200.002, 3200.032, 1800],
    [100.001, 3, 'overnight', 1, 2, 200.002, 3200.032, 3600],
  ];
  for (const [distance, paidDays, mode, trips, nights, km, travelCost, accommodationCost] of cases) {
    const input = Object.freeze(job({ distance, paidDays, trips: null, nights: -5 }));
    const result = calculate(input, rates());
    assertValid(result);
    assert.equal(result.logisticsMode, mode);
    assert.equal(result.trips, trips);
    assert.equal(result.nights, nights);
    assert.equal(result.km, km);
    assert.equal(result.travelCost, travelCost);
    assert.equal(result.accommodationCost, accommodationCost);
    assert.equal(new Map(result.costItems).get('Doprava'), travelCost);
    assert.equal(new Map(result.costItems).get('Stravné a ubytování'), accommodationCost);
    assert.equal(input.trips, null);
    assert.equal(input.nights, -5);
  }
});

test('an adjustable overnight limit is inclusive and only an absent old setting defaults to 100 km', () => {
  const settings = rates();
  settings.overnightThresholdKm = 80;
  const input = job({ distance: 90, paidDays: 3 });
  const overnight = calculate(input, settings);
  assertValid(overnight);
  assert.equal(overnight.trips, 1);
  assert.equal(overnight.nights, 2);

  settings.overnightThresholdKm = 0;
  const atOrigin = calculate({ ...input, distance: 0 }, settings);
  assertValid(atOrigin);
  assert.equal(atOrigin.logisticsMode, 'commute');
  assert.equal(atOrigin.trips, 3);
  assert.equal(atOrigin.km, 0);
  assert.equal(atOrigin.nights, 0);
  assert.equal(calculate({ ...input, distance: 0.001 }, settings).nights, 2);

  delete settings.overnightThresholdKm;
  assert.equal(calculate({ ...input, distance: 100 }, settings).logisticsMode, 'commute');
  assert.equal(calculate({ ...input, distance: 100.001 }, settings).logisticsMode, 'overnight');
  for (const invalid of [null, '', '100', -1, NaN, Infinity]) {
    settings.overnightThresholdKm = invalid;
    const result = calculate(input, settings);
    assert.deepEqual(result.errors, ['Limit vzdálenosti pro nocleh musí být nezáporné číslo.']);
    assert.equal(Number.isFinite(result.price), false);
  }
  for (const logisticsMode of [null, '', 'overnight', true]) {
    assert.deepEqual(calculate(job({ logisticsMode }), rates()).errors, ['Neplatný režim dopravy.']);
  }
});

test('automatic accommodation retains per-crew or per-person rates and independent meal days', () => {
  const input = job({ distance: 120, paidDays: 3, mealDays: 3 });
  const settings = rates();
  const perCrew = calculate(input, settings);
  assertValid(perCrew);
  assert.equal(perCrew.trips, 1);
  assert.equal(perCrew.nights, 2);
  assert.equal(perCrew.travelCost, 3840);
  assert.equal(perCrew.accommodationCost, 3600);
  assert.equal(new Map(perCrew.costItems).get('Stravné a ubytování'), 6300);
  settings.hotelUnit = 'Osoba';
  const perPerson = calculate(input, settings);
  assertValid(perPerson);
  assert.equal(perPerson.accommodationCost, 7200);
  assert.equal(new Map(perPerson.costItems).get('Stravné a ubytování'), 9900);
  assert.equal(perPerson.travelCost, perCrew.travelCost);
  assert.equal(perPerson.cost - perCrew.cost, 3600);
});

test('manual logistics and older callers preserve explicit trips and nights under time pricing', () => {
  const legacy = job();
  delete legacy.logisticsMode;
  const original = calculate(legacy, rates());
  assertValid(original);
  assert.equal(original.logisticsMode, 'manual');
  assert.equal(original.trips, 1);
  assert.equal(original.nights, 0);
  assert.equal(original.cost, 49874.09);
  assert.equal(original.price, 80520);

  const settings = rates();
  settings.overnightThresholdKm = null; // An unused automatic limit does not invalidate manual logistics.
  const input = job({ logisticsMode: 'manual', distance: 120, paidDays: 3, trips: 4, nights: 5 });
  const manual = calculate(input, settings);
  assertValid(manual);
  assert.equal(manual.logisticsMode, 'manual');
  assert.equal(manual.trips, 4);
  assert.equal(manual.nights, 5);
  assert.equal(manual.km, 960);
  assert.equal(manual.travelCost, 15360);
  assert.equal(manual.accommodationCost, 9000);
  for (const key of ['trips', 'nights']) {
    for (const invalid of [null, -1, 1.5]) {
      assert.deepEqual(calculate({ ...input, [key]: invalid }, settings).errors,
        [key === 'trips' ? 'Zpáteční výjezdy musí být celé nezáporné číslo.' : 'Počet nocí musí být celé nezáporné číslo.']);
    }
  }
});

test('a saved Mapy route matches normalized addresses and survives a JSON round trip without mutation', () => {
  const input = mapyJob(101250.25);
  input.route.originQuery = '  JESENI\u0301K\n';
  input.route.destinationQuery = ' OLOMOUC,\t Horní   NÁMĚSTÍ 1 ';
  input.route.calculatedAt = '2020-01-02T03:04:05Z'; // A saved route does not need a new request merely because it is old.
  const settings = rates();
  const before = JSON.stringify({ job: input, rates: settings });
  const saved = JSON.parse(before);
  Object.freeze(saved.job.route);
  Object.freeze(saved.job);
  const result = calculate(saved.job, saved.rates);
  assertValid(result);
  assert.equal(result.logisticsMode, 'overnight');
  assert.equal(result.km, input.distance * 2);
  assert.equal(result.nights, 1);
  assert.equal(JSON.stringify(saved), before);
});

test('Mapy distances use the exact inclusive 100 km limit and reject a rounded stored distance', () => {
  for (const [lengthMeters, mode, trips, nights] of [
    [100000, 'commute', 2, 0],
    [100000.1, 'overnight', 1, 1],
  ]) {
    const input = mapyJob(lengthMeters);
    const result = calculate(input, rates());
    assertValid(result);
    assert.equal(result.logisticsMode, mode);
    assert.equal(result.trips, trips);
    assert.equal(result.nights, nights);
    assert.equal(result.km, lengthMeters / 1000 * 2 * trips);
    assert.equal(result.travelCost, result.km * DEFAULT.rates.km);
  }
  const rounded = mapyJob(100000.1);
  rounded.distance = 100;
  const result = calculate(rounded, rates());
  assert.match(result.errors.join(' '), /Načtěte dojezd znovu/);
  assert.equal(Number.isFinite(result.price), false);
});

test('stale saved Mapy routes cannot produce a price after either address or the distance changes', () => {
  const cases = [
    ['new destination', (input) => { input.address = 'Brno'; }],
    ['new origin', (input, settings) => { settings.originAddress = 'Praha'; }],
    ['blank destination', (input) => { input.address = ' '; }],
    ['blank origin', (input, settings) => { settings.originAddress = ''; }],
    ['missing destination query', (input) => { delete input.route.destinationQuery; }],
    ['missing origin query', (input) => { delete input.route.originQuery; }],
    ['different route destination', (input) => { input.route.destinationQuery = 'Olomouc, Horní náměstí 2'; }],
    ['different route origin', (input) => { input.route.originQuery = 'Jesenice'; }],
    ['different distance', (input) => { input.distance = 90; }],
    ['different route length', (input) => { input.route.lengthMeters = 90000; }],
  ];
  for (const [label, change] of cases) {
    const input = mapyJob();
    const settings = rates();
    change(input, settings);
    const result = calculate(input, settings);
    assert.match(result.errors.join(' '), /Uložená trasa Mapy.com.*Načtěte dojezd znovu/, label);
    assert.equal(result.cost, undefined, label);
    assert.equal(result.price, undefined, label);
    assert.ok(compareVariants(input, settings).every(variant => !variant.available), label);
  }
});

test('malformed saved Mapy metadata requires a fresh route while zero length and duration remain valid', () => {
  for (const field of ['lengthMeters', 'durationSeconds']) {
    for (const value of [undefined, null, '', '100000', -1, NaN, Infinity]) {
      const input = mapyJob();
      input.route[field] = value;
      const result = calculate(input, rates());
      assert.match(result.errors.join(' '), /Načtěte dojezd znovu/, `${field}: ${value}`);
      assert.equal(result.price, undefined);
    }
  }
  for (const [field, value] of [
    ['startLon', null], ['startLon', -180.001], ['startLat', NaN], ['startLat', 90.001],
    ['endLon', Infinity], ['endLon', 180.001], ['endLat', '49.59'], ['endLat', -90.001],
    ['originName', ' '], ['destinationName', null], ['restricted', 'false'],
    ['calculatedAt', null], ['calculatedAt', '2026-12-03'], ['calculatedAt', '2026-13-03T10:00:00Z'],
  ]) {
    const input = mapyJob();
    input.route[field] = value;
    const result = calculate(input, rates());
    assert.match(result.errors.join(' '), /Načtěte dojezd znovu/, `${field}: ${value}`);
    assert.equal(result.price, undefined);
  }
  for (const route of [undefined, null, [], {}, 'route']) {
    const result = calculate({ ...mapyJob(), route }, rates());
    assert.match(result.errors.join(' '), /Načtěte dojezd znovu/);
    assert.equal(result.price, undefined);
  }
  const samePlace = mapyJob(0);
  Object.assign(samePlace.route, { durationSeconds: 0, startLon: -180, startLat: 90, endLon: 180, endLat: -90 });
  const result = calculate(samePlace, rates());
  assertValid(result);
  assert.equal(result.travelCost, 0);
  assert.equal(result.logisticsMode, 'commute');
  assert.equal(result.nights, 0);
});

test('only explicit manual distance or a missing legacy source bypasses route metadata validation', () => {
  for (const distanceSource of [undefined, 'manual']) {
    const manual = job({ distanceSource, route: null });
    const result = calculate(manual, rates());
    assertValid(result);
    assert.equal(result.price, 85200);
  }
  const legacy = job({ route: null });
  delete legacy.distanceSource;
  delete legacy.logisticsMode;
  assert.equal(calculate(legacy, rates()).price, 80520);

  for (const distanceSource of [null, '', 'maps', false, 0, {}, ['manual']]) {
    const result = calculate({ ...mapyJob(), distanceSource }, rates());
    assert.match(result.errors.join(' '), /Neplatný zdroj vzdálenosti/);
    assert.equal(result.price, undefined);
  }
  const mismatched = calculate(job({ distanceSource: 'mapy' }), rates());
  assert.match(mismatched.errors.join(' '), /Načtěte dojezd znovu/);
  assert.equal(mismatched.price, undefined);
});

test('working-day length converts hours without changing daily performance or costs', () => {
  const baseline = calculate(job(), rates());
  const settings = rates();
  settings.hours = 6;
  const result = calculate(job(), settings);
  assertValid(result);
  assert.equal(result.perf, baseline.perf);
  assert.equal(result.normDays, baseline.normDays);
  assert.ok(Math.abs(result.normHours - 8.379420144126026) < 1e-12);
  assert.equal(result.reserve, 2);
  assert.equal(result.days, 2);
  assert.equal(result.hours, result.normHours);
  assert.equal(result.hourlyWage, DEFAULT.rates.crewCost / 6);
  assert.deepEqual(result.costItems, baseline.costItems);
  assert.equal(result.price, baseline.price);
});

test('requires only the coverage coefficients used by automatic quantities', () => {
  const settings = rates();
  const cover = settings.covers[0];
  cover[2] = 0;
  cover[3] = 0;
  const zero = calculate(job(), settings);
  assertValid(zero);
  assert.equal(zero.foil, 0);
  assert.equal(zero.tape, 0);

  for (const [field, index] of [['foil', 2], ['tape', 3]]) {
    for (const blank of [null, '', undefined]) {
      cover[index] = blank;
      const automatic = calculate(job(), settings);
      assert.deepEqual(automatic.errors, ['Neplatné množství zakrytí nebo odpadu.']);
      const manual = calculate(job({ [field]: 0 }), settings);
      assertValid(manual);
      assert.equal(manual[field], 0);
    }
    cover[index] = 0;
  }
  cover.splice(2, 2);
  assertValid(calculate(job({ foil: 12, tape: 2 }), settings));
});

test('applies the same additive surcharge to all five strategies', () => {
  const settings = rates();
  for (const strategy of [2, 5]) {
    const base = calculate(job({ strategy }), settings);
    const charged = calculate(job({ strategy, surcharge: 'Ano' }), settings);
    assertValid(charged);
    assert.equal(charged.baseUnitPrice, base.baseUnitPrice);
    assert.equal(charged.basePrice, base.basePrice);
    assert.equal(charged.perM, base.baseUnitPrice);
    assert.equal(charged.effectivePerM, charged.price / DEFAULT.job.area);
    assert.equal(charged.price - base.price, 3500);
    assert.deepEqual(charged.prices, base.prices.map(price => price + 3500));
    assert.deepEqual(charged.strategyPrices, base.strategyPrices.map(entry => ({
      ...entry, surcharge: 3500, price: entry.price + 3500,
    })));
  }
});

test('rounds money at each defined step and calculates actual margin from the final sale', () => {
  assert.equal(toCents(500.005), 50001);
  assert.equal(toCents(1e-7), 0);
  assert.equal(toCents(-1.005), -101);
  assert.equal(roundMoney(1.0049999999999997), 1);
  assert.ok(Number.isNaN(roundMoney(NaN)));

  const roundedUnit = calculate(job({ area: 100, strategy: 5, manualPrice: 500.005 }), rates());
  assertValid(roundedUnit);
  assert.equal(roundedUnit.perM, 500.01);
  assert.equal(roundedUnit.basePrice, 50001);

  const settings = rates();
  settings.surchargeCost = 0.005;
  const fractional = calculate(job({ area: 28.49, strategy: 5, manualPrice: 1, vat: '21 %',
    surcharge: 'Ano', commission: 21 }), settings);
  assertValid(fractional);
  assert.equal(fractional.basePrice, 28.49);
  assert.equal(fractional.surcharge, 0.01);
  assert.equal(fractional.price, 28.50);
  assert.equal(fractional.vat, 5.99);
  assert.equal(fractional.commission, 5.99);
  assert.equal(fractional.total, 34.49);
  const cost = fractional.costItems.reduce((sum, [, amount]) => sum + amount, 0);
  assert.equal(fractional.margin, (fractional.price - cost - fractional.commission) / fractional.price);

  const areaTie = calculate(job({ area: 0.29, strategy: 5, manualPrice: 0.50 }), settings);
  assertValid(areaTie);
  assert.equal(areaTie.basePrice, 0.15);
});

test('compares four variants using the original thickness and prices without VAT', () => {
  const settings = rates();
  settings.variants[1][0] = 'Podle zadání';
  const input = Object.freeze(job({ thickVariant: settings.variants[3][0], surcharge: 'Ano' }));
  const variants = compareVariants(input, settings);
  assert.deepEqual(variants.map(variant => variant.key), settings.variants.map(([label]) => label));
  assert.deepEqual(variants.map(variant => variant.label), settings.variants.map(([label]) => label));
  assert.deepEqual(variants.map(variant => variant.offset), [-40, 0, 40, 80]);
  assert.deepEqual(variants.map(variant => variant.thickness), [210, 250, 290, 330]);
  assert.deepEqual(variants.map(variant => variant.selected), [false, false, false, true]);
  assert.deepEqual(variants.map(variant => variant.available), [true, true, true, true]);
  assert.deepEqual(variants.map(variant => variant.difference), [-30600, -20520, -10560, 0]);
  assert.equal(input.thick, 250);
  for (const variant of variants) {
    assert.deepEqual(variant.calculation, calculate({ ...input, thickVariant: variant.key }, settings));
  }
});

test('leaves differences unavailable if the selected thickness is invalid', () => {
  const settings = rates();
  const input = job({ thick: 30, thickVariant: settings.variants[0][0], performance: 'Ruční výkon', manualPerf: 80 });
  const variants = compareVariants(input, settings);
  assert.deepEqual(variants.map(variant => variant.thickness), [-10, 30, 70, 110]);
  assert.deepEqual(variants.map(variant => variant.available), [false, true, true, true]);
  assert.ok(variants.every(variant => Number.isNaN(variant.difference)));
  assert.deepEqual(variants[0].calculation.errors, ['Plocha a tloušťka musí být kladné.']);
  assert.ok(calculate(job({ thick: 0 }), settings).errors.length);
});

test('preserves the two-layer calculation and requires manual performance there', () => {
  const settings = rates();
  const input = job({ layers: 2 });
  for (const invalidInput of [input, ...[null, 0, NaN].map(manualPerf => ({
    ...input, performance: 'Ruční výkon', manualPerf,
  }))]) {
    const invalid = calculate(invalidInput, settings);
    assert.deepEqual(invalid.errors, ['Zadejte ruční denní výkon v pokročilých volbách.']);
    for (const field of ['normDays', 'normHours', 'reserve', 'days', 'hours']) {
      assert.equal(Number.isFinite(invalid[field]), false, field);
    }
  }
  const manual = { ...input, performance: 'Ruční výkon', manualPerf: 90 };
  const result = calculate(manual, settings);
  assertValid(result);
  assert.equal(result.perf, 90);
  assert.equal(result.volume, 30);
  assert.equal(result.spray, 33);
  assert.equal(result.cycleMethod, 'Kombinovaný odhad');
  assert.deepEqual(result.layers.map(({ mm, add, passes }) => ({ mm, add, passes })), [
    { mm: 30, add: 0, passes: null }, { mm: 220, add: 25, passes: 7 },
  ]);
  assert.deepEqual(calculate({ ...manual, first: 250 }, settings).errors, ['Neplatná tloušťka první vrstvy.']);
  assert.deepEqual(calculate({ ...manual, second: 'Neexistující pěna' }, settings).errors, ['Neplatné parametry pěny.']);
});

test('handles missing tables, damaged rows and unknown selections without throwing', () => {
  for (const table of ['conditions', 'covers', 'finishes', 'variants', 'foams', 'norms', 'margins', 'methods', 'constructions']) {
    for (const invalid of [null, {}, [null]]) {
      const settings = rates();
      settings[table] = invalid;
      assert.ok(calculate(job(), settings).errors.length, table);
      assert.equal(compareVariants(job(), settings).length, 4);
    }
  }
  assert.ok(calculate(null, null).errors.length);
  assert.ok(calculate(job({ method: 'Neexistující metoda' }), rates()).errors.length);
  assert.ok(calculate(job({ strategy: 6 }), rates()).errors.length);
  const unknownVat = calculate(job({ vat: 'toString' }), rates());
  assert.deepEqual(unknownVat.warnings, ['Vyberte režim DPH.']);
  assert.ok(Number.isNaN(unknownVat.total));
});

test('ceil increases the automatic unit price for any quotient above an integer', () => {
  const settings = rates();
  for (const key of ['iso', 'crewCost', 'machine', 'ppe', 'km', 'foilCost', 'tapeCost', 'bagCost']) {
    settings[key] = 0;
  }
  settings.foams[0].price = 0;
  settings.margins[0][1] = 0;
  const input = job({ area: 100, strategy: 1, fixed: 100 });
  assert.equal(calculate(input, settings).baseUnitPrice, 1);
  const result = calculate({ ...input, fixed: 100.000000005 }, settings);
  assertValid(result);
  assert.equal(result.baseUnitPrice, 2);
  assert.equal(result.basePrice, 200);
});

test('rejects duplicate and blank thickness variant keys without selecting either duplicate', () => {
  const settings = rates();
  const duplicate = settings.variants[0][0];
  settings.variants[1][0] = duplicate;
  settings.variants[2][0] = ' ';
  const input = job({ thickVariant: duplicate });
  const error = 'Neplatná varianta tloušťky.';
  assert.deepEqual(calculate(input, settings).errors, [error]);
  assert.deepEqual(calculate({ ...input, thickVariant: ' ' }, settings).errors, [error]);

  const variants = compareVariants(input, settings);
  assert.deepEqual(variants.map(variant => variant.offset), [-40, 0, 40, 80]);
  assert.deepEqual(variants.map(variant => variant.thickness), [NaN, NaN, NaN, 330]);
  assert.deepEqual(variants.map(variant => variant.selected), [false, false, false, false]);
  assert.deepEqual(variants.map(variant => variant.available), [false, false, false, true]);
  assert.ok(variants.every(variant => Number.isNaN(variant.difference)));
});

test('rounds decimal ties up and leaves genuine sub-half-cent products down', () => {
  const settings = rates();
  for (const [area, manualPrice, expected] of [
    [0.49999999999999994, 0.25, 0.12], [0.5, 0.25, 0.13],
    [6.874999999999999, 1, 6.87], [6.875, 1, 6.88],
  ]) {
    const result = calculate(job({ area, strategy: 5, manualPrice }), settings);
    assertValid(result);
    assert.equal(result.basePrice, expected);
  }
  const result = calculate(job({ area: 1, strategy: 5, manualPrice: 1, commission: 0.49999999999999994 }), settings);
  assertValid(result);
  assert.equal(result.commission, 0);
});
