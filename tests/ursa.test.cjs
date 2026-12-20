'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../js/calculator.js');
const O = require('../js/offers.js');
const S = require('../js/storage.js');
const { appHarness } = require('./helpers/app-harness.cjs');

// Synthetic rates belong only to the tests.
const rates = {
  ...C.DEFAULT.rates, ursaBagPrice:500, ursaMachine:1000, ursaWage:4000, ursaPpe:200,
  ursaLoosePerf:30, ursaCavityPerf:15,
};
const job = { ...C.DEFAULT.job, technology:'ursa', ursaArea:120, date:'2026-12-20', heatingPrice:4.8 };
const cavity = { ...job, ursaMethod:'cavity', ursaClosed:true, ursaDepth:240 };
const solve = (updates = {}, options = {}) => C.calculate({ ...job, ...updates }, { ...rates, ...options });
const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-8, a+' vs '+b);

test('URSA loose fill uses installed volume and declared settled R, with no second settlement factor', () => {
  const o = solve();
  assert.deepEqual(o.errors, []);
  assert.equal(o.t, 255);
  assert.equal(o.finalMm, 252);
  assert.equal(o.R, 7);
  near(o.volume, 30.6);
  near(o.kg, 612);
  assert.equal(o.packCount, 37);
  near(o.deliveredKg, 614.2);
  assert.equal(o.days, 2);
  near(o.normDays, 1.02);
  near(o.normHours, 8.16);
  assert.equal(o.km, 360);
  assert.equal(o.cost, 18500 + 4080 + 2400 + 5760);
  assert.equal(o.price, 49680);
  assert.equal(o.total, 55641.6);
  const energy = C.compareInsulation(o, 4.8, 1000);
  assert.equal(Math.round(energy.savings), 62197);
  near(energy.years, (o.total - 1000) / energy.savings);
  assert.equal(C.compareInsulation(o, 4.8, o.total+1).years,null);
  assert.deepEqual(C.insulationBars(o, energy), [['URSA po sesednutí',252],['PUR S500',259]]);
});

test('All 36 manufacturer rows respect both the mass and the tabular package minimum', () => {
  for (const mode of ['loose','cavity']) {
    assert.equal(C.URSA[mode].rows.length,18);
    for (const row of C.URSA[mode].rows) {
      for (const area of [0.1,100,120,165.75]) {
        const o = solve({ursaMethod:mode,ursaArea:area,ursaLooseMm:row.mm,ursaDepth:row.mm,ursaClosed:true});
        assert.deepEqual(o.errors,[]);
        assert.equal(o.R,row.R);
        assert.ok(o.packCount * 16.6 >= o.kg - 1e-7);
        assert.ok(o.packCount >= area*row.packs/100 - 1e-7);
        assert.ok(Number.isInteger(o.packCount));
      }
    }
  }
  const thick = solve({ursaLooseMm:295});
  assert.equal(thick.packMinimum,42);
  near(thick.kg,708);
  assert.equal(thick.packCount,43);
  assert.equal(thick.costItems[0][1],43*500);
});

test('A closed cavity uses the specified full depth and a separate daily output', () => {
  const o = solve(cavity);
  assert.equal(o.R,7.1);
  near(o.volume,28.8);
  near(o.kg,864);
  near(o.normDays,1.92);
  assert.equal(o.packCount,53);
  assert.equal(o.total,76608);
  assert.equal(Math.round(C.compareInsulation(o,4.8).savings),62279);
  assert.equal(C.compareVariants(cavity,rates).length,1);
  assert.equal(solve({...cavity,ursaCavityDensity:35}).packCount,61);
  const variants = C.compareVariants(job,rates);
  assert.deepEqual(variants.map(v=>v.thickness),[240,255,275,295]);
  assert.equal(variants.find(v=>v.selected).difference,0);
  assert.equal(variants[0].difference,-8640);
});

test('No made-up R or unit conversion for an unsuitable roof, density, depth or area', () => {
  const invalid = [{ursaMethod:'invalid'},{ursaSlope:10.01},{ursaSlope:null},{ursaSlope:-1},{ursaLooseMm:250},
    {ursaLooseDensity:19.99},{ursaLooseDensity:26},{ursaArea:null},{ursaArea:0},{ursaArea:Infinity},
    {...cavity,ursaClosed:false},{...cavity,ursaClosed:'false'},{...cavity,ursaDepth:250},
    {...cavity,ursaCavityDensity:29.9},{...cavity,ursaCavityDensity:40.1},{...cavity,ursaCavitySite:'Půda'}];
  for (const change of invalid) {
    const o = solve(change);
    assert.ok(o.errors.length);
    assert.equal(o.price,undefined);
    assert.equal(C.compareInsulation(o,4.8),null);
  }
  assert.ok(solve({ursaSlope:10,ursaLooseDensity:25}).price);
  assert.ok(solve({...cavity,ursaCavityDensity:40}).price);
});

test('Missing URSA prices never fall back to PUR, including manual pricing or a single worker', () => {
  for (const key of ['ursaBagPrice','ursaMachine','ursaWage','ursaPpe','ursaLoosePerf']) {
    const o = solve({strategy:5,ursaManualPrice:420}, {[key]:null});
    assert.ok(o.missingUrsaRates);
    assert.equal(o.price,undefined);
    assert.equal(o.cost,undefined);
    assert.ok(o.technicalValid);
    const energy = C.compareInsulation(o,4.8,0);
    assert.equal(energy.years,null);
    assert.equal(Math.round(energy.savings),62197);
    assert.throws(()=>O.createOffer(job,rates,o),/Neúplná/);
  }
  assert.ok(solve({crew:1},{soloWage:3000,soloPpe:0}).missingUrsaRates);
  const solo = solve({crew:1,distance:150},{ursaSoloWage:2700,ursaSoloPpe:0,ursaSoloLoosePerf:12});
  near(solo.normDays,2.55);
  assert.equal(solo.days,3);
  assert.equal(solo.nights,2);
  assert.equal(solo.trips,1);
  near(solo.costItems[1][1],6885);
  assert.equal(solo.costItems[2][1],3000);
  assert.ok(solve({crew:3}).errors.length);
  assert.ok(solve({strategy:7,targetPrice:100000}).errors.length);
  assert.equal(solve({strategy:7,ursaTargetPrice:52111.14}).price,52111.14);
});

test('Graco units, layers, performance, materials and overrides never leak into an URSA document or CSV', () => {
  const j = {...job,quantityMode:'cycles',cycleCount:2819,paidDays:8,manualPrice:800,
    layers:2,extra:99,overlap:50,advance:true,advancePercent:37.5,includeAlternatives:true,offerFormat:'detailed'};
  const o = solve(j,{cycleKg:null,iso:null,crewCost:null,machine:null,ppe:null});
  assert.equal(o.days,2);
  assert.equal(o.price,49680);
  const offer = O.createOffer(j,rates,o,C.compareVariants(j,rates));
  assert.equal(offer.totals.advance,20865.6);
  assert.equal(offer.items[0].unit,'m²');
  assert.equal(offer.scope.area,120);
  assert.equal(offer.alternatives.length,4);
  assert.match(offer.energy.bars[0].value,/^252\smm$/);
  assert.doesNotMatch(JSON.stringify(offer),/ořezu|cyklů|Graco|provize|OOPP|polyol|marže/i);
  const {localStorage} = appHarness();
  S.addToArchive(localStorage,{job:j,rates},offer,o);
  const csv = S.archiveCsv(S.readArchive(localStorage));
  assert.match(csv,/Volné foukání/);
  assert.doesNotMatch(csv,/2819/);
  assert.match(csv,/PUREFLOC Universal/);
  const c = solve(cavity);
  const model = O.createOffer({...cavity,includeAlternatives:true},rates,c,C.compareVariants(cavity,rates));
  assert.equal(model.alternatives.length,0);
  assert.ok(model.energy);
});

test('Switching insulation preserves the PUR draft, independent prices, and auto-saved URSA input', () => {
  const a = appHarness();
  const el = key => a.document.getElementById(key);
  const press = name => a.document.querySelector('[data-technology="'+name+'"]').click();
  a.input('job_quantityMode','cycles');
  a.input('job_cycleCount','2819');
  const before = a.read('calculate(j,r).price');
  press('ursa');
  assert.equal(el('job_ursaArea').value,'');
  a.input('job_ursaArea','120');
  assert.ok(el('printBtn').disabled);
  assert.match(el('dispatchRows').textContent,/37 × 16,6 kg/);
  assert.ok(el('wrap_job_cycleCount').hidden);
  for (const key of Object.keys(rates).filter(key=>key.startsWith('ursa') && rates[key]!=null)) {
    a.input('rates_'+key,String(rates[key]));
  }
  a.input('job_ursaPaidDays','3');
  assert.equal(a.read('calculate(j,r).days'),3);
  assert.ok(!el('printBtn').disabled);
  const restored = appHarness({}, {stored:a.stored});
  assert.equal(restored.read('j.technology'),'ursa');
  assert.equal(restored.read('calculate(j,r).days'),3);
  restored.document.querySelector('[data-technology="pur"]').click();
  assert.equal(restored.read('j.cycleCount'),2819);
  assert.equal(restored.read('calculate(j,r).price'),before);
});
