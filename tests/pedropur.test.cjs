'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { DEFAULT, calculate, compareInsulation, toCents } = require('../js/calculator');
const storage = require('../js/storage');
const offers = require('../js/offers');

const compact = text => text.replace(/\s/g, '');
const job = { ...DEFAULT.job, quantityMode: 'cycles', cycleCount: 2500 };
function offerIdentity(app, customer = 'Testovací zákazník') {
  for (const [key, value] of Object.entries({ number: 'N-2026-041', customer, address: 'Jeseník', distance: 90 }))
    app.input('job_' + key, value);
}
const saveVersion = app => app.read('$("saveJob").onclick()');

test('time-based labor preserves calibration and the unit rounding rules for area and cycles', () => {
  const result = calculate({ ...DEFAULT.job, condition: 'Standard', cover: 'Standardní zakrytí', distance: 40 }, DEFAULT.rates);
  assert.equal(result.price, 78360);
  assert.equal(result.baseUnitPrice, 653);
  assert.equal(result.days, 2);
  assert.equal(result.kg, 392.04);
  assert.equal(Math.round(result.cycles), 3328);
  const byCycles = calculate(job, DEFAULT.rates);
  assert.equal(byCycles.price, 67975);
  assert.equal(byCycles.baseUnitPrice, 27.19);
  assert.equal(byCycles.area.toFixed(2), '90.14');
});

for (const offerFormat of ['summary', 'detailed']) {
  test(offerFormat + ' cycle quantity, manual CZK/cycle and surcharge agree in preview, PDF, SMS and after restart', () => {
    const app = appHarness();
    for (const [k, v] of Object.entries({ area: 9999, quantityMode: 'cycles', cycleCount: 1234, strategy: 5,
      manualCyclePrice: 40.55, surcharge: 'Ano', offerFormat, customer: 'Zkouška', advance: true })) app.input('job_' + k, v);
    const reopened = appHarness({}, { stored: app.stored });
    reopened.document.getElementById('printBtn').click();
    const model = reopened.read('previewModel');
    assert.equal(model.items[0].quantity, 1234);
    assert.equal(model.items[0].unit, 'cyklus');
    assert.equal(model.items[0].amount, 50038.7);
    assert.equal(model.totals.price, 53538.7);
    assert.equal(toCents(model.totals.advance) + toCents(model.totals.balance), toCents(model.totals.total));
    for (const output of [reopened.document.getElementById('previewContent').textContent,
      JSON.stringify(offers.buildPdfDefinition(model)), offers.offerMessage(model)]) {
      assert.match(compact(output), /1234cyklů/);
      assert.match(compact(output), /40,55Kč\/cyklus/);
      assert.doesNotMatch(compact(output), /9999m²|Kč\/m²|marže|provize/i);
    }
    reopened.input('job_quantityMode', 'area');
    assert.equal(reopened.read('calculate(j,r).baseUnitPrice'), 620);
    reopened.input('job_quantityMode', 'cycles');
    assert.equal(reopened.read('calculate(j,r).baseUnitPrice'), 40.55);
  });
}

test('bad mode or calibration never bills the dormant area and incomplete cycles stay editable', () => {
  for (const value of ['m3', null, { area: true }]) {
    const { job: invalid, rates } = storage.normalize({ job: { ...job, quantityMode: value }, rates: {} }, DEFAULT);
    assert.ok(calculate(invalid, rates).errors.length);
  }
  assert.ok(calculate(job, { ...DEFAULT.rates, cycleKg: 0 }).errors.length);
  const app = appHarness();
  app.input('job_quantityMode', 'cycles');
  app.input('job_cycleCount', '200');
  app.input('job_cycleCount', '');
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('j.quantityMode'), 'cycles');
  assert.equal(reopened.read('j.cycleCount'), null);
  assert.equal(reopened.document.getElementById('printBtn').disabled, true);
});

test('the two supplier profiles isolate edits, bank, terms, logo and contact without changing pricing or tax', () => {
  const app = appHarness();
  app.input('rates_bank', 'PP-only');
  app.input('rates_offerTerms', 'PP terms');
  app.input('job_vat', '21 %');
  app.input('job_supplierProfile', 'CHPB');
  const chpb = app.read('currentOffer()');
  assert.equal(chpb.supplier.ico, '04849183');
  assert.doesNotMatch(JSON.stringify(chpb), /PP-only|PP terms|703 426|pdrochytek|23169249/);
  assert.equal(chpb.totals.price, 85200);
  assert.equal(chpb.totals.vatRate, 0.21);
  app.input('rates_bank', 'CH-only');
  app.input('rates_offerTerms', 'CH terms');
  app.input('rates_valid', 7);
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('currentOffer().bank'), 'CH-only');
  assert.equal(reopened.read('supplier().valid'), 7);
  reopened.input('job_supplierProfile', 'PP');
  assert.equal(reopened.read('currentOffer().bank'), 'PP-only');
  assert.equal(reopened.read('currentOffer().terms'), 'PP terms');
  assert.equal(reopened.read('supplier().valid'), 14);
  assert.doesNotMatch(JSON.stringify(reopened.read('currentOffer()')), /CH-only|CH terms|04849183/);
  const restored = storage.importBackup(reopened.read('PURStorage.exportBackup(state)'), DEFAULT);
  assert.equal(restored.rates.chpb.bank, 'CH-only');
});

test('the customer panel shows no idle archive or offer option explanations', async () => {
  const app = appHarness();
  const doc = app.document;
  assert.equal(doc.querySelector('.archiveBody').textContent.trim(), '');
  assert.equal(doc.querySelector('#wrap_job_supplierProfile .fieldHelp, #wrap_job_offerFormat .fieldHelp'), null);
  const csv = doc.getElementById('exportJobs');
  assert.equal(csv.disabled, true);
  assert.match(csv.title, /nákladů a zisku/);
  offerIdentity(app);
  await saveVersion(app);
  assert.match(doc.getElementById('archiveStatus').textContent, /uložena/);
  assert.equal(csv.disabled, false);
  assert.equal(doc.querySelectorAll('.savedJob').length, 1);
  doc.querySelector('[data-remove-job]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(csv.disabled, true);
  assert.match(doc.getElementById('archiveStatus').textContent, /smazána/);
});

test('sent or job-linked offers cannot be removed and failed checks preserve the offer', async () => {
  for (const blocked of ['sent', 'job', 'unavailable']) {
    let confirmed = 0, statusCalls = 0, offerId = '';
    const app = appHarness({}, {
      confirm: () => { confirmed++; return true; },
      fetch: async (url, options = {}) => {
        if (url === '/api/evidence/') return { ok: true, json: async () => ({
          items: blocked === 'job' ? [{ archiveId: offerId }] : [],
        }) };
        if (url === '/api/mail/compose/offer-status') {
          statusCalls++;
          return blocked === 'unavailable' ? { ok: false } : { ok: true, json: async () => ({ status: blocked === 'sent' ? 'sent' : 'draft' }) };
        }
        throw Error('Unexpected request: ' + url + ' ' + JSON.stringify(options));
      },
    });
    offerIdentity(app);
    await saveVersion(app);
    offerId = storage.readArchive(app.localStorage)[0].id;
    app.document.documentElement.setAttribute('data-evidence', '');
    app.document.querySelector(`[data-remove-job="${offerId}"]`).click();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(storage.readArchive(app.localStorage).some(item => item.id === offerId), true, blocked);
    assert.equal(confirmed, 0, blocked);
    assert.match(app.document.getElementById('archiveStatus').textContent, /nelze smazat|nepodařilo ověřit|nezdařilo ověřit/i, blocked);
    assert.equal(statusCalls, blocked === 'job' ? 0 : 1, blocked);
  }
});

test('IČO fills empty company fields, preserves manual input and restores the result after reopening', async () => {
  const requests = [];
  const app = appHarness({}, { fetch: async url => {
    requests.push(url);
    return { ok: true, json: async () => ({
      ico: '00123456', obchodniJmeno: 'Testovací firma', dic: 'CZ00123456',
      sidlo: { textovaAdresa: 'Adresa z registru' },
    }) };
  } });
  app.input('job_customerAddress', 'Ručně zadaná adresa');
  app.input('job_customerIco', '00 123 456');
  const status = app.document.getElementById('customerLookupStatus');
  assert.match(status.textContent, /Vyhledávám/);
  await app.read('clearTimeout(customerLookupTimer); loadAresCustomer(j.customerIco)');
  assert.equal(requests.length, 1);
  assert.ok(requests[0].endsWith('/00123456'));
  assert.match(status.textContent, /Doplněno z ARES/);
  const reopened = appHarness({}, { stored: app.stored });
  assert.equal(reopened.read('j.customer'), 'Testovací firma');
  assert.equal(reopened.read('j.customerDic'), 'CZ00123456');
  assert.equal(reopened.read('j.customerAddress'), 'Ručně zadaná adresa');
  reopened.input('job_customerIco', '');
  assert.equal(reopened.read('j.customer'), '');
  assert.equal(reopened.read('j.customerDic'), '');
  assert.equal(reopened.read('j.customerAddress'), 'Ručně zadaná adresa');
});

test('archive keeps immutable snapshots, escapes HTML, neutralizes CSV formulas and quotes separators', async () => {
  const app = appHarness();
  const doc = app.document;
  offerIdentity(app, '=SUM(1;2) "A" <img src=x>');
  app.input('job_quantityMode', 'cycles');
  app.input('job_cycleCount', 2500);
  await saveVersion(app);
  const original = storage.readArchive(app.localStorage)[0];
  app.input('job_cycleCount', 3500);
  app.input('job_customer', 'Další zákazník');
  app.input('job_quantityMode', 'area');
  await saveVersion(app);
  assert.deepEqual(storage.readArchive(app.localStorage).find(record => record.id === original.id), original);
  assert.equal(doc.querySelectorAll('.savedJob').length, 2);
  assert.equal(doc.querySelector('#savedJobs img'), null);
  doc.getElementById('exportJobs').click();
  const csv = await app.downloads[0].text();
  assert.match(csv, /"Náklady";"Zisk zakázky"/);
  assert.match(csv, /"Série nabídky";"Verze";"ID verze";"Vychází z verze";"Datum uložení"/);
  assert.match(csv, /"'=SUM\(1;2\) ""A"" <img src=x>"/);
  assert.match(csv, /2500;"cyklus";27,19/);
  assert.match(csv, /120;"m²";710/);
  doc.querySelectorAll('[data-load-job]')[1].click();
  assert.equal(app.read('j.cycleCount'), 2500);
  doc.querySelector('[data-remove-job]').click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(storage.readArchive(app.localStorage).length, 1);
  assert.equal(app.read('j.cycleCount'), 2500);
});

test('corrupt archive or storage quota cannot erase the draft or falsely report success', async () => {
  const app = appHarness({ [storage.KEYS.archive]: 'bad' });
  offerIdentity(app, 'Zachovat');
  const draft = app.stored.get(storage.KEYS.draft);
  const drafts = app.stored.get(storage.KEYS.drafts);
  await saveVersion(app);
  assert.equal(app.stored.get(storage.KEYS.archive), 'bad');
  assert.match(app.document.getElementById('archiveStatus').textContent, /Seznam zakázek nelze načíst/);
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  app.stored.delete(storage.KEYS.archive);
  app.localStorage.setItem = () => { throw Error('quota'); };
  app.input('job_customer', 'Neuložená změna k záloze');
  await saveVersion(app);
  assert.match(app.document.getElementById('storageMessage').textContent, /nepodařilo uložit/);
  assert.equal(app.document.getElementById('editorSaveState').dataset.state, 'error');
  assert.equal(app.stored.get(storage.KEYS.draft), draft);
  assert.equal(app.stored.get(storage.KEYS.drafts), drafts);
  assert.equal(storage.readArchive(app.localStorage).length, 0);
  assert.equal(app.read('j.customer'), 'Neuložená změna k záloze');
  const backup = storage.importBackup(app.read('PURStorage.exportBackup(state, { settingsRates })'), DEFAULT);
  assert.equal(backup.job.customer, 'Neuložená změna k záloze');
});

test('heat comparison uses actual area estimate, measured resistance and manual support only', () => {
  const output = calculate(job, DEFAULT.rates);
  const result = compareInsulation(output, 2.8, 1000);
  assert.equal(result.woolMm, 264);
  assert.equal(result.savings, result.energy * 2.8);
  assert.equal(result.years, (output.total - 1000) / result.savings);
  assert.equal(compareInsulation(output, null, null).years, null);
  assert.equal(compareInsulation(output, 2.8, 999999).years, null);
  assert.equal(compareInsulation({ ...output, R: NaN }, 2.8, 0), null);
  assert.deepEqual(calculate({ ...job, heatingPrice: 4.8, supportAmount: 10000 }, DEFAULT.rates), output);
});

test('copy uses the displayed quote, supports a blocked clipboard and never sends a message', async () => {
  let copied;
  const clipboard = { writeText: async value => { copied = value; } };
  const app = appHarness({}, { navigator: { clipboard } });
  app.input('job_quantityMode', 'cycles');
  app.input('job_cycleCount', 2500);
  app.input('job_supplierProfile', 'CHPB');
  app.input('job_advance', true);
  app.read('openPreview()');
  app.read('j.cycleCount = 3000');
  await app.read('copyOfferMessage()');
  assert.match(compact(copied), /2500cyklů,27,19Kč\/cyklus/);
  assert.match(compact(copied), /22839,60Kč/);
  assert.doesNotMatch(copied, /Petr Drochýtek|náklady|marže|provize/);
  clipboard.writeText = async () => { throw Error('denied'); };
  const field = app.document.getElementById('messageFallback');
  field.select = () => {};
  await app.read('copyOfferMessage()');
  assert.equal(field.hidden, false);
  assert.equal(field.value, copied);
});

test('opening an archive record cannot partially replace a protected or concurrently edited draft', async () => {
  const first = appHarness();
  offerIdentity(first, 'Archiv');
  await saveVersion(first);
  const record = storage.readArchive(first.localStorage)[0];
  const stale = appHarness({}, { stored: first.stored });
  first.input('job_customer', 'Novější změna');
  const drafts = first.stored.get(storage.KEYS.drafts);
  const archive = first.stored.get(storage.KEYS.archive);
  assert.equal(await stale.window.purDrafts.newRevision(record), false);
  assert.equal(JSON.parse(first.stored.get(storage.KEYS.draft)).job.customer, 'Novější změna');
  assert.equal(first.stored.get(storage.KEYS.drafts), drafts);
  first.stored.set(storage.KEYS.settings, 'corrupt');
  const protectedTab = appHarness({}, { stored: first.stored });
  assert.equal(await protectedTab.window.purDrafts.newRevision(record), false);
  assert.equal(first.stored.get(storage.KEYS.settings), 'corrupt');
  assert.equal(JSON.parse(first.stored.get(storage.KEYS.draft)).job.customer, 'Novější změna');
  assert.equal(first.stored.get(storage.KEYS.drafts), drafts);
  assert.equal(first.stored.get(storage.KEYS.archive), archive);
});

test('every cycle alternative keeps its own rate and estimate in both representations', () => {
  const app = appHarness();
  app.input('job_quantityMode', 'cycles');
  app.input('job_cycleCount', 2500);
  app.input('job_includeAlternatives', true);
  const model = app.read('currentOffer()');
  for (const output of [offers.renderOffer(model), JSON.stringify(offers.buildPdfDefinition(model))]) {
    assert.match(compact(output), /Porovnánítlouštěkizolace·2500cyklů/);
    assert.equal((output.match(/Kč\/cyklus/g) || []).length, 5);
    assert.match(compact(output), /Odhadplochy:69,83m²/);
    assert.doesNotMatch(output, /Kč\/m²/);
  }
});
