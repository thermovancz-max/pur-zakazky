'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT, CAVITY, calculate, compareVariants, toCents } = require('../js/calculator');
const offers = require('../js/offers');

const volume = { quantityMode: 'volume', netVolume: 30, volumeArea: 120 };
const calc = fields => calculate({ ...DEFAULT.job, ...fields }, DEFAULT.rates);
function withJob(fields) {
  const app = appHarness();
  for (const [k, v] of Object.entries(fields)) app.input('job_' + k, v);
  return app;
}

test('volume requires its own reference area and keeps the billed volume across thicknesses', () => {
  const standard = calc({});
  const result = calc({ ...volume, area: 9999, cycleCount: 123, thick: 111 });
  assert.deepEqual(result.errors, []);
  for (const field of ['volume', 't', 'area', 'kg', 'normDays', 'cost']) assert.equal(result[field], standard[field], field);
  assert.equal(calc({ ...volume, volumeArea: 100 }).t, 300);
  for (const bad of [0, -1, null, NaN, Infinity]) {
    assert.ok(calc({ ...volume, volumeArea: bad }).errors.length);
    assert.ok(calc({ ...volume, netVolume: bad }).errors.length);
  }
  const variants = compareVariants({ ...DEFAULT.job, ...volume, strategy: 5, manualVolumePrice: 2400 }, DEFAULT.rates);
  assert.deepEqual(variants.map(v => v.thickness), [210, 250, 290, 330]);
  for (const { calculation: c } of variants) {
    assert.deepEqual(c.errors, []);
    assert.equal(c.volume, 30);
    assert.equal(c.area, 30000 / c.t);
    assert.equal(c.price, 72000);
    assert.equal(c.total, 80640);
  }
});

for (const offerFormat of ['summary', 'detailed']) {
  test(offerFormat + ' volume rate survives reopening, PDF, SMS, archive and mode changes', async () => {
    const app = withJob({ ...volume, strategy: 5, manualVolumePrice: 2400, offerFormat, customer: 'Objem', number: 'N-VOLUME-001', address: 'Jeseník', distance: 90 });
    const fresh = appHarness({}, { stored: app.stored });
    const doc = fresh.document;
    doc.getElementById('printBtn').click();
    const model = fresh.read('previewModel');
    assert.equal(model.items[0].unit, 'm³');
    assert.equal(model.items[0].quantity, 30);
    for (const output of [doc.getElementById('previewContent').textContent, JSON.stringify(offers.buildPdfDefinition(model)), offers.offerMessage(model)]) {
      const text = output.replace(/\s+/g, '');
      assert.match(text, /30m³/);
      assert.match(text, /2400,00Kč\/m³/);
      assert.doesNotMatch(text, /cykl|Kč\/m²|NaN|undefined/);
    }
    doc.getElementById('closePreview').click();
    assert.equal(doc.getElementById('saveJob').disabled, false);
    await fresh.read('$("saveJob").onclick()');
    const issued = fresh.read('PURStorage.readArchive(storage)[0]');
    assert.equal(issued.revision, 1);
    assert.equal(issued.quote.price, 72000);
    assert.equal(issued.state.job.quantityMode, 'volume');
    assert.equal(issued.state.job.netVolume, 30);
    doc.getElementById('exportJobs').click();
    assert.equal(fresh.downloads.length, 1);
    assert.match(await fresh.downloads[0].text(), /30;"m³";2400;120;30;250;72000/);
    fresh.input('job_quantityMode', 'area');
    assert.equal(fresh.read('calculate(j,r).baseUnitPrice'), 620);
    fresh.input('job_quantityMode', 'volume');
    assert.equal(fresh.read('calculate(j,r).baseUnitPrice'), 2400);
    fresh.input('job_volumeArea', '');
    const incomplete = appHarness({}, { stored: fresh.stored });
    assert.equal(incomplete.read('j.volumeArea'), null);
    assert.equal(incomplete.document.getElementById('printBtn').disabled, true);
    assert.equal(incomplete.document.getElementById('clientMode').disabled, false);
    incomplete.document.getElementById('clientMode').click();
    assert.match(incomplete.document.getElementById('clientInputHint').textContent, /orientační plochu/);
    incomplete.input('job_volumeArea', 120);
    assert.equal(incomplete.document.getElementById('printBtn').disabled, false);
  });
}

test('custom margin changes only the job, preset buttons keep the chosen VAT', () => {
  assert.equal(calc({ strategy: 6, customMargin: 32 }).price, 77640);
  assert.deepEqual(calc({ strategy: 6, customMargin: 0 }).errors, []);
  for (const margin of [null, -1, 90, 100]) assert.ok(calc({ strategy: 6, customMargin: margin, commission: 10 }).errors.length);
  const app = withJob({ strategy: 6, customMargin: 32, vat: '21 %' });
  for (const key of [2, 1, 3, 4]) {
    app.document.querySelector('[data-preset="' + key + '"]').click();
    assert.equal(app.read('j.strategy'), key);
    assert.equal(app.read('j.vat'), '21 %');
    assert.equal(app.read('calculate(j,r).price'), calc({ strategy: key }).price);
  }
  assert.equal(app.read('JSON.stringify(r.margins)'), JSON.stringify(DEFAULT.rates.margins));
});

test('agreed total reconciles quantity × rounded rate and a separate surcharge in all units', () => {
  const simple = calc({ strategy: 7, targetPrice: 65000 });
  assert.equal(simple.baseUnitPrice, 541.67);
  assert.equal(simple.adjustment, -0.4);
  assert.equal(simple.total, 72800);
  for (const price of [null, 0, 3500, 65000.001]) assert.ok(calc({ strategy: 7, targetPrice: price, surcharge: 'Ano' }).errors.length);
  for (const fields of [{area: 120}, { quantityMode: 'cycles', cycleCount: 2345 }, volume]) {
    const app = withJob({ ...fields, strategy: 7, targetPrice: 65000.01, surcharge: 'Ano', offerFormat: 'detailed' });
    const model = app.read('currentOffer()');
    assert.equal(model.totals.price, 65000.01);
    assert.equal(model.totals.total, 72800.01);
    const [main, adjustment, extra] = model.items;
    assert.equal(toCents(main.amount), toCents(main.quantity * main.unitPrice));
    assert.match(adjustment.label, /Dorovnání/);
    assert.match(offers.offerMessage(model), /dorovnání na sjednanou cenu.*příplatek za nepřipravenost/);
    assert.equal(extra.amount, 3500);
    assert.equal(model.items.reduce((sum, item) => sum + toCents(item.amount), 0), 6500001);
  }
  const exact = withJob({ strategy: 7, targetPrice: 65000, surcharge: 'Ano' }).read('currentOffer()');
  assert.deepEqual(Array.from(exact.items, row => row.amount), [61500, 3500]);
});

test('cavities require explicit performance and omit cutting overlap, even after restart', () => {
  const app = withJob({ ...volume, construction: CAVITY });
  assert.equal(app.document.getElementById('printBtn').disabled, true);
  app.input('job_cavityPerf', 60);
  const fresh = appHarness({}, { stored: app.stored });
  const result = fresh.read('calculate(j,r)');
  assert.equal(result.perf, 60);
  assert.equal(result.normDays, 2);
  assert.equal(result.over, 0);
  assert.deepEqual(calc({ construction: CAVITY, cavityPerf: 60, overlap: null }).errors, []);
  assert.match(fresh.read('currentOffer().scope.method'), /Lití do dutin/);
  fresh.input('job_construction', DEFAULT.job.construction);
  assert.equal(fresh.read('calculate(j,r).over'), DEFAULT.job.overlap);
  assert.equal(fresh.read('calculate(j,r).kg'), calc({}).kg);
});

test('customer view returns to the previous form without exposing the pricing strategy', () => {
  const app = withJob({ strategy: 6, customMargin: 32, customer: 'Příklad' });
  const doc = app.document;
  doc.getElementById('tab_customer').click();
  doc.getElementById('clientMode').click();
  assert.equal(app.read('activeWorkspaceTab'), 'comparison');
  assert.doesNotMatch(doc.getElementById('priceSummary').textContent, /marž|proviz/i);
  doc.getElementById('clientMode').click();
  assert.equal(app.read('activeWorkspaceTab'), 'customer');
  assert.equal(app.read('j.customer'), 'Příklad');
});

test('customer dimensions, foam and site options reuse the live fields and survive a restart', () => {
  const app = withJob({ area: '', strategy: 1, vat: '21 %' });
  const doc = app.document;
  const get = id => doc.getElementById(id);
  const original = Array.from(doc.querySelectorAll('#jobForm .fields > .field'));
  const area = get('job_area');
  assert.equal(get('clientMode').disabled, false);
  get('clientMode').click();
  assert.ok(get('clientMeasures').contains(area));
  assert.ok(get('clientConditions').contains(get('job_cover')));
  assert.ok(get('printBtn').disabled);
  assert.match(get('clientInputHint').textContent, /plochu/);
  app.input('job_area', 100);
  doc.querySelectorAll('#variantCards [data-variant]')[2].click();
  assert.equal(app.read('calculate(j,r).t'), 290);
  app.input('job_thick', 200);
  app.input('job_foam', DEFAULT.rates.foams[1].name);
  app.input('job_construction', DEFAULT.rates.constructions[2]);
  app.input('job_cover', 'Náročné zakrytí');
  app.input('job_method', 'Volná plocha');
  assert.equal(app.read('calculate(j,r).t'), 200);
  assert.ok(get('clientInputHint').hidden);
  assert.equal(get('printBtn').disabled, false);
  const price = app.read('currentOffer().totals.price');
  for (let i = 0; i < 3; i++) {
    get('clientMode').click();
    if (i === 0) { assert.ok(get('uxConfirm').open); get('uxConfirm').close('apply'); }
    assert.ok(get('jobForm').contains(area));
    assert.deepEqual(Array.from(doc.querySelectorAll('#jobForm .fields > .field')), original);
    if (i !== 2) get('clientMode').click();
  }
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('currentOffer().totals.price'), price);
  for (const [k,v] of Object.entries({ area: 100, thick: 200, strategy: 1, vat: '21 %',
    foam: DEFAULT.rates.foams[1].name, construction: DEFAULT.rates.constructions[2],
    cover: 'Náročné zakrytí', method: 'Volná plocha' })) assert.equal(reopened.read('j.' + k), v);
});

test('customer errors do not reveal internal rates or work rules, including browser print', () => {
  const app = appHarness();
  const get = id => app.document.getElementById(id);
  get('clientMode').click();
  app.input('job_thick', 400);
  assert.match(get('clientInputHint').textContent, /100 až 350 mm/);
  assert.equal(get('mobileSummaryLink').getAttribute('href'), '#clientInputHint');
  assert.ok(get('printBtn').disabled);
  assert.equal(app.read('preparePrint()'), false);
  assert.doesNotMatch(get('offer').textContent, /ruční denní výkon|pokročil|provize|sazby|OOPP/i);
  app.input('job_thick', 250);
  app.input('job_construction', CAVITY);
  assert.match(get('clientInputHint').textContent, /individuální posouzení/);
  assert.ok(!get('clientEntry').contains(get('job_cavityPerf')));
  assert.ok(get('printBtn').disabled);
  app.input('job_construction', DEFAULT.job.construction);
  assert.equal(get('printBtn').disabled, false);
  assert.equal(get('mobileSummaryLink').getAttribute('href'), '#resultSummary');
});
