'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const offers = require('../js/offers');

function overview(initialStorage) {
  const app = appHarness({}, { stored: initialStorage });
  const field = id => app.document.getElementById(id);
  const set = values => {
    for (const [key, value] of Object.entries(values)) app.input('job_' + key, value);
  };
  const text = id => field(id).textContent.replace(/\s+/g, '');
  return { app, field, set, text };
}

test('company panels use the same material, work and prices as internal settings', () => {
  const { field, set, text } = overview();
  assert.equal(field('calculationPanel').lastElementChild, field('routeSection'));
  assert.equal(field('realizationSummary').nextElementSibling, field('dispatchSection'));
  assert.equal(field('pricingControls').nextElementSibling, field('economySection'));
  assert.equal(field('economySection').closest('.quoteCard'), field('printBtn').closest('.quoteCard'));
  assert.match(text('economyRows'), /Cenazam²710KčCenazačistým³2840Kč/);
  assert.match(text('economyRows'), /Internínáklady52754,09KčProvizezceny0KčZiskzakázky\(marže\)32445,91Kč·38,1%/);
  assert.ok(text('costs').startsWith(text('costBreakdown')));
  assert.match(text('dispatchRows'), /35,64m³.*204,2\/187,9kg.*470kg0,83.*2dny\/beznoclehu.*3328/);
  assert.match(text('dispatchNote'), /0,117794486kg\/cyklus/);
  assert.match(text('materialBreakdown'), /30m³.*25mm.*33m³.*8%.*392,04kg/);
  set({ distance: 160, paidDays: 3 });
  assert.match(text('dispatchRows'), /3dny\/2noci/);
  set({ method: 'Volná plocha', extra: 0 });
  assert.match(text('dispatchRows'), /Objemspřídavkem30m³/);
  assert.match(text('materialBreakdown'), /Přesahproořez0mm/);
});

test('company details follow the active tab and open pricing help is removed in customer mode', () => {
  const { field, set, text } = overview();
  set({ strategy: 1 });
  for (const tab of ['customer', 'comparison', 'calculation']) {
    field('tab_' + tab).click();
    assert.equal(field('economySection').hidden, tab !== 'calculation');
    assert.equal(field('dispatchSection').hidden, tab !== 'calculation');
    assert.equal(field('marginSummary').hidden, tab === 'calculation');
    field('workHelp').open = true;
    assert.match(text('workHelp'), /Akcepoužívámarži.*25%.*Normovýčasplatí/);
    field('clientMode').click();
    for (const id of ['workSummary', 'economySection', 'dispatchSection', 'marginSummary']) {
      assert.equal(field(id).hidden, true, id);
    }
    assert.equal(field('workHelp'), null);
    assert.doesNotMatch(text('workspace'), /Akcepoužívámarži|Normovýčasplatí|Provizejezahrnutá/);
    set({ area: 95 });
    field('clientMode').click();
    if (field('uxConfirm').open) field('uxConfirm').close('discard');
    assert.equal(field('workHelp').open, false);
    assert.equal(field('workSummary').hidden, tab === 'customer');
    assert.equal(field('economySection').hidden, tab !== 'calculation');
  }
});

test('400 mm uses manual output and does not import HTML performance or calibration', () => {
  const { set, text, field } = overview();
  set({ area: 100, thick: 400, condition: 'Standard', cover: 'Standardní zakrytí', distance: 40,
    strategy: 6, customMargin: 32 });
  assert.equal(field('printBtn').disabled, true);
  assert.doesNotMatch(text('economyRows'), /Kč/);
  set({ performance: 'Ruční výkon', manualPerf: 70 });
  assert.match(text('economyRows'), /876Kč.*2190Kč.*59565,76Kč.*28034,24Kč·32%/);
  assert.match(text('dispatchRows'), /45,9m³.*263\/241,9kg.*1,07.*2dny\/beznoclehu.*4286/);
  assert.match(text('materialBreakdown'), /40m³.*42,5m³.*504,9kg.*1,43dne/);
});

test('cycles are entered quantities and unit totals include surcharge without changing the offered base rate', () => {
  const { app, set, text } = overview();
  set({ quantityMode: 'cycles', cycleCount: 2500, strategy: 5, manualCyclePrice: 31.18,
    surcharge: 'Ano', commission: 5 });
  assert.match(text('economyRows'), /Celkemzacyklus32,58KčOrientačnězam³.*Provizezceny4072,5Kč/);
  assert.doesNotMatch(text('economyRows'), /m²/);
  assert.match(text('dispatchRows'), /ZadanécyklyGraco2500/);
  assert.match(text('dispatchNote'), /Početcyklůjezadaný/);
  const model = app.read('currentOffer()');
  assert.equal(model.items[0].unitPrice, 31.18);
  for (const output of [offers.renderOffer(model), JSON.stringify(offers.buildPdfDefinition(model)), offers.offerMessage(model)]) {
    assert.doesNotMatch(output, /Dispečink|Graco|Interní náklady|Zisk zakázky|Rozpis nákladů|Ekonomika zakázky/i);
  }
  const restored = overview(app.stored);
  assert.equal(restored.text('dispatchRows'), text('dispatchRows'));
  assert.equal(restored.text('economyRows'), text('economyRows'));
  restored.set({ cycleCount: 2500.5 });
  assert.match(restored.text('dispatchRows'), /ZadanécyklyGraco2500,5/);
});

test('volume, incomplete inputs, losses and missing solo rates cannot display stale results', () => {
  const { set, text, field } = overview();
  set({ quantityMode: 'volume', netVolume: 30, volumeArea: 120, strategy: 5, manualVolumePrice: 2400 });
  assert.match(text('economyRows'), /Cenazačistým³2400KčOrientačnězam²600Kč/);
  set({ manualVolumePrice: 100 });
  assert.ok(field('economyRows').querySelector('.loss'));
  set({ volumeArea: '' });
  assert.doesNotMatch(text('dispatchSection') + text('economySection'), /NaN|undefined|Infinity|2400Kč|3328/);
  assert.doesNotMatch(text('economyRows'), /Kč/);
  set({ volumeArea: 120, crew: 1 });
  assert.doesNotMatch(text('economyRows'), /Kč/);
  assert.match(text('dispatchRows'), /OdhadcyklůGraco3328/);
  assert.equal(field('printBtn').disabled, true);
});
