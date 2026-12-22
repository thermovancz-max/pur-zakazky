'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const { DEFAULT, calculate, compareVariants, toCents } = require('../js/calculator.js');
const offers = require('../js/offers.js');
const { createOffer, renderOffer, buildPdfDefinition } = offers;

const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mMQT8sGAAGAAOl7u4IsAAAAAElFTkSuQmCC';
const jpeg = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCOAOTb/9k=';
const signatureOnlyPng = 'data:image/png;base64,iVBORw0KGgo=';
// Valid chunk checksums, with a truncated compressed pixel stream in the IDAT chunk.
const malformedPngPixels = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGOQTJl2AgADiWMhASYAAAAASUVORK5CYII=';
const sumItems = model => model.items.reduce((total, item) => total + toCents(item.amount), 0);
const compact = value => value.replace(/\s/g, '');
const dom = model => parseHTML('<html><body>' + renderOffer(model) + '</body></html>').document;

function inputs(jobFields = {}, rateFields = {}) {
  const { job, rates } = structuredClone(DEFAULT);
  Object.assign(job, { date: '2026-12-03' }, jobFields);
  Object.assign(rates, rateFields);
  return { job, rates };
}

function offer(jobFields, rateFields) {
  const { job, rates } = inputs(jobFields, rateFields);
  const calculation = calculate(job, rates);
  assert.deepEqual(calculation.errors, []);
  return createOffer(job, rates, calculation, compareVariants(job, rates));
}

test('summary quantity uses exact area and the base unit price, with a separate surcharge', () => {
  const model = offer({ area: 100.125, strategy: 5, manualPrice: 500.005, surcharge: 'Ano' });
  assert.deepEqual(model.items.map(item => [item.quantity, item.unit, item.unitPrice, item.amount]), [
    [100.125, 'm²', 500.01, 50063.50],
    [1, 'soubor', 3500, 3500],
  ]);
  assert.equal(model.items[1].label, 'Příplatek za nepřipravenost');
  assert.equal(model.totals.price, 53563.50);
  assert.match(compact(dom(model).querySelector('tbody').textContent), /100,125m²500,01Kč50063,50Kč/);
});

test('detailed prices are assigned in cents and add to the same sales price as the summary', () => {
  const job = { logisticsMode: 'manual', nights: 1, mealDays: 1, other: 750, surcharge: 'Ano', fixed: 493.99, commission: 3.71 };
  const summary = offer(job);
  const detailed = offer({ ...job, offerFormat: 'detailed' });
  assert.deepEqual(summary.totals, detailed.totals);
  assert.equal(sumItems(summary), toCents(summary.totals.price));
  assert.equal(sumItems(detailed), sumItems(summary));
  assert.deepEqual(detailed.items.map(item => item.label), [
    'Izolace a aplikace', 'Příprava a dokončení', 'Doprava', 'Zázemí', 'Ostatní sjednané práce',
    'Příplatek za nepřipravenost',
  ]);
  assert.ok(detailed.items.every(item => item.quantity === 1 && item.unit === 'soubor' && item.unitPrice === item.amount));
  assert.match(detailed.items[0].description, /250\smm/);
  assert.match(detailed.items[2].description, /180\skm/);
  for (const value of [JSON.stringify(detailed), renderOffer(detailed), JSON.stringify(buildPdfDefinition(detailed))]) {
    assert.doesNotMatch(value, /provize|marže|náklad|costItems|commission|normDays|493.99/i);
  }
});

test('detailed accommodation uses calculated nights and ignores stale manual nights during automatic commuting', () => {
  const overnightJob = { distance: 140, paidDays: 3, nights: 0 };
  const summary = offer(overnightJob);
  const detailed = offer({ ...overnightJob, offerFormat: 'detailed' });
  const accommodation = detailed.items.find(item => item.label === 'Zázemí');
  assert.equal(accommodation.description, 'Ubytování · 2\u00a0noci');
  assert.deepEqual(detailed.totals, summary.totals);
  assert.equal(sumItems(detailed), sumItems(summary));
  for (const rendered of [renderOffer(detailed), JSON.stringify(buildPdfDefinition(detailed))]) {
    assert.match(rendered, /Ubytování · 2\s*noci/);
    assert.doesNotMatch(rendered, /logisticsMode|overnightThresholdKm|normDays|normHours|travelCost|accommodationCost/);
  }

  const commuting = offer({ offerFormat: 'detailed', distance: 100, paidDays: 3, nights: 7, mealDays: 1 });
  assert.equal(commuting.items.find(item => item.label === 'Zázemí').description, 'Zázemí při realizaci');
  assert.equal(commuting.items.find(item => item.label === 'Doprava').description, '600\u00a0km celkem');
  assert.doesNotMatch(renderOffer(commuting), /Ubytování/);
  assert.doesNotMatch(JSON.stringify(buildPdfDefinition(commuting)), /Ubytování/);
  const sameDay = offer({ offerFormat: 'detailed', distance: 140, paidDays: 1, nights: 7 });
  assert.equal(sameDay.items.some(item => item.label === 'Zázemí'), false);

  const { job, rates } = inputs({ offerFormat: 'detailed', logisticsMode: 'manual', nights: 2 });
  const oldCalculation = calculate(job, rates);
  delete oldCalculation.nights;
  const compatible = createOffer(job, rates, oldCalculation);
  assert.equal(compatible.items.find(item => item.label === 'Zázemí').description, 'Ubytování · 2\u00a0noci');
});

test('detailed preparation describes the actual calculator quantities in both document views', () => {
  const manual = offer({ offerFormat: 'detailed', foil: 3, tape: 7, bags: 2 });
  const automatic = offer({ offerFormat: 'detailed' });
  for (const [model, materials] of [
    [manual, 'Fólie: 3\u00a0m² · Páska: 7\u00a0bm · Pytle: 2\u00a0ks'],
    [automatic, 'Fólie: 30\u00a0m² · Páska: 60\u00a0bm · Pytle: 25\u00a0ks'],
  ]) {
    const preparation = model.items.find(item => item.label === 'Příprava a dokončení');
    assert.ok(preparation.description.includes(materials));
    assert.ok(dom(model).querySelectorAll('.item-description')[1].textContent.includes(materials));
    assert.ok(JSON.stringify(buildPdfDefinition(model)).includes(materials));
  }
});

test('largest remainders get haléře first and equal remainders follow the item order', () => {
  const { job, rates } = inputs({
    offerFormat: 'detailed', strategy: 5, manualPrice: 0.04, area: 1, paidDays: 1,
    performance: 'Ruční výkon', manualPerf: 1,
    foil: 1, tape: 0, bags: 0, distance: 1, trips: 1, other: 3,
  }, { iso: 0, crewCost: 1, machine: 0, ppe: 0, foilCost: 1, km: 1 });
  for (const foam of rates.foams) foam.price = 0;
  const calculation = calculate(job, rates);
  assert.deepEqual(calculation.errors, []);
  const detailed = createOffer(job, rates, calculation);
  assert.deepEqual(detailed.items.map(item => item.amount), [0.01, 0, 0.01, 0.02]);
  assert.equal(sumItems(detailed), 4);
});

test('zero work weights fall back to the base line, and a zero-price active surcharge stays explicit', () => {
  const { job, rates } = inputs({
    offerFormat: 'detailed', strategy: 5, fixed: 0, surcharge: 'Ano',
  }, { iso: 0, crewCost: 0, machine: 0, ppe: 0, foilCost: 0, tapeCost: 0, bagCost: 0, km: 0, surchargeCost: 0 });
  for (const foam of rates.foams) foam.price = 0;
  const detailed = createOffer(job, rates, calculate(job, rates));
  assert.deepEqual(detailed.items.map(item => item.amount), [74400, 0]);
  assert.equal(detailed.items[0].unit, 'm²');
  assert.equal(detailed.items[1].label, 'Příplatek za nepřipravenost');
});

test('all four VAT modes use the calculated rates and the same Czech wording in HTML and PDF', () => {
  for (const [vat, rate, amount, total, label] of [
    ['12 %', 0.12, 10224, 95424, 'DPH 12 %'],
    ['21 %', 0.21, 17892, 103092, 'DPH 21 %'],
    ['Neplátce', 0, 0, 85200, 'Dodavatel není plátcem DPH.'],
    ['Přenesení daňové povinnosti', 0, 0, 85200, 'Daň odvede zákazník – přenesení daňové povinnosti.'],
  ]) {
    const model = offer({ vat });
    assert.deepEqual(model.totals, { vatMode: vat, vatRate: rate, price: 85200, vat: amount, total });
    assert.ok(dom(model).querySelector('.printtotal').textContent.includes(label));
    assert.ok(JSON.stringify(buildPdfDefinition(model)).includes(label));
  }
  assert.equal(offer({ logisticsMode: 'manual' }).totals.price, 80520);
  const incomplete = offer({ vat: 'Vyberte režim', date: '2026-02-30' }, { supplier: '', valid: null });
  assert.equal(incomplete.issued, '');
  assert.equal(incomplete.validThrough, '');
  assert.equal(incomplete.totals.total, null);
  assert.match(dom(incomplete).querySelector('.printtotal').textContent, /Režim DPH není vybrán/);
});

test('optional alternatives keep actual thickness, resistance, net and gross prices, and identify the main offer', () => {
  const model = offer({ thick: 300, includeAlternatives: true });
  const [thinner, selected, thicker, invalid] = model.alternatives;
  assert.deepEqual(model.alternatives.map(variant => variant.thickness), [260, 300, 340, 380]);
  assert.deepEqual(model.alternatives.map(variant => variant.selected), [false, true, false, false]);
  assert.equal(selected.resistance, 0.3 / 0.037);
  assert.equal(selected.price, model.totals.price);
  assert.equal(selected.total, model.totals.total);
  assert.equal(selected.difference, 0);
  assert.ok(thinner.difference < 0);
  assert.equal(toCents(thicker.difference), toCents(thicker.price) - toCents(selected.price));
  assert.equal(invalid.available, false);
  assert.deepEqual([invalid.resistance, invalid.price, invalid.total, invalid.difference], [null, null, null, null]);
  assert.match(invalid.reason, /mimo rozsah/);
  assert.match(dom(model).querySelector('.alternative-selected').textContent, /Hlavní nabídka/);
  assert.match(JSON.stringify(buildPdfDefinition(model)), /Hlavní nabídka/);
  assert.equal(dom(offer({ includeAlternatives: false })).querySelector('.alternatives'), null);
});

test('the optional energy panel uses the comparison inputs, without changing price or exporting company figures', () => {
  const data = { area: 120, thick: 250, heatingPrice: 4.8, supportAmount: 10000 };
  const without = offer(data);
  const model = offer({ ...data, includeAlternatives: true });
  assert.equal(without.energy, null);
  assert.equal(dom(without).querySelector('.offer-energy'), null);
  assert.deepEqual(model.totals, without.totals);
  assert.deepEqual(model.items, without.items);
  assert.ok(Object.isFrozen(model.energy.bars[0]));
  assert.equal(model.energy.bars[0].fraction, 250 / 264);
  assert.equal(model.energy.bars[1].fraction, 1);
  for (const output of [dom(model).body.textContent, JSON.stringify(buildPdfDefinition(model))]) {
    const text = compact(output);
    for (const value of ['61991Kč', '12915kWh', '4,8Kč/kWh', 'Orientačnínávratnost',
      'Sdotací10000,00Kč', '264mm', 'Vybráno', 'U=1,4']) assert.ok(text.includes(value), value);
    assert.doesNotMatch(text, /provize|marže|ziskzakázky|internínáklady/i);
  }
});

test('missing tariff or invalid grant never produces a made-up payback', () => {
  const noTariff = offer({ includeAlternatives: true });
  const invalidGrant = offer({ includeAlternatives: true, heatingPrice: 4.8, supportAmount: 999999 });
  assert.equal(compact(noTariff.energy.metrics[0].value), '12915kWh');
  assert.equal(compact(invalidGrant.energy.metrics[0].value), '61991Kč');
  for (const model of [noTariff, invalidGrant]) {
    assert.equal(model.energy.metrics.length, 1);
    for (const output of [renderOffer(model), JSON.stringify(buildPdfDefinition(model))]) {
      assert.doesNotMatch(compact(output), /návratnost|999999|NaN|Infinity|undefined/);
    }
  }
});

test('the main price panel gives the billed quantity and base rate even in a detailed offer', () => {
  for (const [data, amount, unit] of [
    [{ area: 120, manualPrice: 620 }, '120m²', '620,00Kč/m²'],
    [{ quantityMode: 'cycles', cycleCount: 2500, manualCyclePrice: 24.9 }, '2500cyklů', '24,90Kč/cyklus'],
    [{ quantityMode: 'volume', netVolume: 30, volumeArea: 120, manualVolumePrice: 2400 }, '30m³', '2400,00Kč/m³'],
  ]) {
    const model = offer({ ...data, offerFormat: 'detailed', strategy: 5, includeAlternatives: true });
    const text = compact(dom(model).querySelector('.printtotal').textContent);
    assert.ok(text.includes(amount) && text.includes(unit));
    assert.equal(text.includes('Odhadplochy'), Boolean(data.quantityMode));
    assert.equal(model.energy.note.includes('odhadu plochy'), Boolean(data.quantityMode));
  }
});

test('snapshot is deeply frozen and detached from later edits to job, rates and calculations', () => {
  const { job, rates } = inputs({ customer: 'Firma a.s.', includeAlternatives: true }, { offerTerms: 'Vlastní text.' });
  const calculation = calculate(job, rates);
  const variants = compareVariants(job, rates);
  const model = createOffer(job, rates, calculation, variants);
  const original = JSON.stringify(model);
  assert.ok(Object.isFrozen(model));
  assert.ok(Object.isFrozen(model.customer));
  assert.ok(Object.isFrozen(model.scope.layers[0]));
  assert.ok(Object.isFrozen(model.items[0]));
  assert.ok(Object.isFrozen(model.alternatives[0]));
  job.customer = 'Změněný zákazník';
  rates.offerTerms = 'Změněné podmínky';
  calculation.layers[0].name = 'Změněná vrstva';
  calculation.price = 0;
  variants[0].calculation.total = 0;
  variants[0].label = 'Změněná varianta';
  assert.equal(JSON.stringify(model), original);
});

test('HTML escapes fields and preserves customer, contact, scope, bank and custom multiline terms', () => {
  const text = '<img src=x onerror="alert(1)"> & \'';
  const model = offer({
    customer: text, customerAddress: text, customerIco: '00012345', customerDic: 'CZ00012345',
    contact: text, number: text, address: text, detail: text,
  }, { supplier: text, bank: text, offerTerms: text + '\nDruhý řádek.' });
  const document = dom(model);
  assert.equal(document.querySelector('img'), null);
  assert.equal(document.querySelector('.offer-terms').textContent, text + '\nDruhý řádek.');
  assert.match(document.querySelector('.printhead .meta').textContent, /3\.\s*12\.\s*2026.*17\.\s*12\.\s*2026/);
  assert.ok(document.querySelector('.printcols').textContent.includes('IČO: 00012345 · DIČ: CZ00012345'));
  assert.ok(document.querySelector('.end').textContent.includes(text));
  assert.match(document.querySelector('.printcols').textContent, /Místo realizace/);
  assert.match(document.body.textContent, /Termín realizace: Dle dohody/);
  assert.doesNotMatch(dom(offer()).body.textContent, /záloh|splatnost|slev/i);
});

test('imported inquiry text stays out of archived offer address and contact sections', () => {
  const enquiry = 'Poptávka: Potřebujeme zateplit střechu.\nAdresa stavby: Jeseník\nZdroj: gmail:123';
  const model = offer({ customerAddress: 'Fakturační 12, Krnov', address: 'Stavba 34, Jeseník',
    customerEmail: 'klient@example.cz', customerContactNote: enquiry });
  assert.equal(model.customer.address, 'Fakturační 12, Krnov');
  assert.equal(model.customer.worksite, 'Stavba 34, Jeseník');
  assert.equal(model.customer.contactNote, '');
  assert.doesNotMatch(model.customer.contact, /Poptávka|gmail:123|Potřebujeme zateplit/);
  for (const rendered of [renderOffer(model), JSON.stringify(buildPdfDefinition(model))])
    assert.doesNotMatch(rendered, /Poptávka|gmail:123|Potřebujeme zateplit/);
});

test('logo accepts image data only and appears in both outputs', () => {
  for (const logo of [png, jpeg]) {
    const model = offer({}, { logo });
    assert.equal(dom(model).querySelector('.offer-logo').getAttribute('src'), logo);
    assert.ok(JSON.stringify(buildPdfDefinition(model)).includes(logo));
    assert.equal(model.logoWarning, '');
  }
  for (const logo of [
    'https://example.invalid/logo.png',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/png;base64,PHN2Zz4=',
    png + '" onload="alert(1)',
  ]) {
    assert.equal(offer({}, { logo }).logo, '');
  }
});

test('incomplete or damaged PNG and JPEG data are left out of the snapshot with a warning', () => {
  for (const logo of [
    signatureOnlyPng,
    png.slice(0, -16),
    png.replace('DElEQVR42mMQ', 'DElEQVR42mNQ'), // A changed pixel byte with the original chunk checksum.
    'data:image/jpeg;base64,/9j/2Q==',
    jpeg.slice(0, -4),
  ]) {
    const model = offer({}, { logo });
    assert.equal(model.logo, '');
    assert.match(model.logoWarning, /poškozené/);
    assert.equal(dom(model).querySelector('.offer-logo'), null);
  }
});

function pdfAdapter() {
  const pdfMake = require('../public/pdf/pdfmake.min.js');
  pdfMake.addVirtualFileSystem(require('../public/pdf/vfs_fonts.js'));
  const adapter = fs.readFileSync(path.join(__dirname, '../public/pdf/offer-model-pdf.js'), 'utf8');
  const window = { pdfMake };
  vm.runInNewContext(adapter, { window, PUROffers: offers });
  return window.makeOfferPdf;
}

async function assertPdf(blob) {
  assert.ok(blob instanceof Blob);
  assert.equal(blob.type, 'application/pdf');
  assert.ok(blob.size > 1000);
  const bytes = Buffer.from(await blob.arrayBuffer());
  assert.match(bytes.subarray(0, 16).toString('ascii'), /^%PDF-/);
  assert.match(bytes.subarray(-32).toString('ascii'), /%%EOF/);
  return bytes;
}

test('the browser adapter returns a real PDF blob from vendored pdfmake and Roboto fonts', async () => {
  const makeOfferPdf = pdfAdapter();
  for (const logo of [png, jpeg]) {
    const model = offer({
      customer: 'Žluťoučká firma', number: '2026-01', address: 'Říční 12, Jeseník',
      includeAlternatives: true, offerFormat: 'detailed', surcharge: 'Ano',
    }, { offerTerms: 'Ujednání platí pro uvedený rozsah.\nPodmínky upřesníme při objednávce.', logo });
    const blob = await makeOfferPdf(model, () => assert.fail('Valid logo unexpectedly omitted'));
    const bytes = await assertPdf(blob);
    assert.ok(bytes.includes('/Subtype /Image'));
  }
});

test('malformed logos preserve a real PDF and produce a visible-warning message', async () => {
  const makeOfferPdf = pdfAdapter();
  for (const [logo, warning, acceptedLogo] of [
    [signatureOnlyPng, /poškozené/, ''],
    [malformedPngPixels, /nepodařilo vložit/, malformedPngPixels],
  ]) {
    const model = offer({}, { logo });
    assert.equal(model.logo, acceptedLogo);
    const warnings = [];
    const bytes = await assertPdf(await makeOfferPdf(model, message => warnings.push(message)));
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], warning);
    assert.ok(!bytes.includes('/Subtype /Image'));
    assert.equal(model.logo, acceptedLogo);
    assert.equal(model.totals.total, 95424);
  }
});
