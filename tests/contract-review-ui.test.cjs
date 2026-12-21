'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

const compact = value => String(value).replace(/\s+/g, ' ').trim();
function fixture({ id = 'contract-review-a', phase = 1, vat = '12 %', advance = true } = {}) {
  const state = storage.defaults(calc.DEFAULT, '2026-12-21');
  Object.assign(state.job, {
    number: 'N-2026-REVIEW', date: '2026-12-21', customer: 'Objednatel s.r.o.',
    customerAddress: 'Fakturační 12, Krnov', address: 'Stavba 34, Opava',
    customerIco: '12345678', customerDic: 'CZ12345678',
    customerPhone: '+420 777 123 456', customerEmail: 'objednatel@example.invalid',
    vat, advance, advancePercent: 30,
  });
  storage.syncCustomerContact(state.job);
  const record = orders.create(orders.snapshot(state), '2026-12-21', id);
  record.updated = '2026-12-21T12:00:00Z';
  record.phase = phase;
  record.s.supplier = { name: 'Zhotovitel s.r.o.', address: 'Sídlo 56, Bruntál', ico: '87654321', dic: 'CZ87654321',
    contact: '+420 777 654 321\nzhotovitel@example.invalid' };
  // Accepted amounts are independent of today's calculator and company prices.
  const taxed = vat === '12 %';
  record.s.totals = { price: 100000, vatMode: vat, vatRate: taxed ? 0.12 : 0,
    vat: taxed ? 12000 : 0, total: taxed ? 112000 : 100000,
    ...(advance ? { advancePercent: 30, advance: taxed ? 33600 : 30000, balance: taxed ? 78400 : 70000 } : {}) };
  record.s.terms = 'Podmínky převzaté z přijaté nabídky.';
  record.model.bank = '987654321/0100';
  record.form.contractTerm = 'Do 30 dnů od připravenosti stavby';
  record.form.extra = 'Přístup ze dvora';
  return record;
}
async function open(record, options = {}) {
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail', ...options });
  const specs = [];
  h.window.pdfMake.createPdf = spec => ({ getBlob: async () => {
    specs.push(spec);
    return new Blob(['%PDF-contract-review-' + specs.length], { type: 'application/pdf' });
  } });
  return { h, specs };
}
function financialRows(h) {
  return [...h.root.querySelectorAll('.contractTotals>div')].map(row =>
    [compact(row.querySelector('dt').textContent), compact(row.querySelector('dd').textContent)]);
}
function documentText(spec) {
  return JSON.stringify(spec.content) + JSON.stringify(spec.footer(1, 1));
}

test('contract screen has a compact accepted financial summary, both parties and one confirmation', async t => {
  const record = fixture();
  const { h, specs } = await open(record);
  t.after(h.dispose);
  assert.deepEqual(financialRows(h), [
    ['Cena bez DPH', '100 000 Kč'], ['DPH 12 %', '12 000 Kč'], ['Celkem včetně DPH', '112 000 Kč'],
    ['Záloha 30 %', '33 600 Kč'], ['Doplatek po záloze', '78 400 Kč'],
  ]);
  const summary = compact(h.by('contractSummary').textContent);
  for (const value of ['Objednatel s.r.o.', 'Fakturační 12, Krnov', 'IČO 12345678', 'DIČ CZ12345678',
    '+420 777 123 456', 'objednatel@example.invalid', 'Zhotovitel s.r.o.', 'Sídlo 56, Bruntál',
    'IČO 87654321', 'DIČ CZ87654321', 'zhotovitel@example.invalid', record.s.no, record.form.no, record.form.contractTerm, 'Bankovní spojení:', record.model.bank])
    assert(summary.includes(value), value);
  assert(!summary.includes(record.s.client.worksite), 'the compact card does not duplicate the separate scope section');
  assert.equal(h.root.querySelectorAll('[data-act=confirm]').length, 1);
  assert.equal(h.root.querySelector('.orderHeading [data-act=confirm]'), null);
  assert(h.root.querySelector('#officeContract [data-act=confirm]'));
  assert(h.root.querySelector('.contractActions [data-act=contract]').classList.contains('forest'));
  assert.equal(h.root.querySelector('.contractGrandTotal dt').textContent, 'Celkem včetně DPH');
  assert.equal(specs.length, 0);
});

test('full contract preview is read only and its frozen sections produce the downloaded PDF', async t => {
  const record = fixture();
  record.contractTemplate = 'Převzaté smluvní znění.\n\nObjednatel {{objednatel}}. Cena {{cena_s_dph}}. {{podminky}}';
  const { h, specs } = await open(record);
  t.after(h.dispose);
  const before = JSON.stringify(h.jobs.get(record.id));
  await h.act('contract');
  assert.equal(h.by('modalHeading').textContent, 'Náhled smlouvy');
  assert.equal(h.by('sheet').getAttribute('aria-labelledby'), 'modalHeading');
  assert.equal(h.by('sheet').open, true);
  assert.equal(specs.length, 0, 'opening preview does not create or store a PDF');
  const paper = h.root.querySelector('.paper');
  const sections = [...paper.querySelectorAll('section')];
  assert(paper.textContent.includes(record.s.client.worksite));
  assert(paper.textContent.includes(record.s.details));
  assert(paper.textContent.includes('Převzaté smluvní znění.'));
  assert(paper.textContent.includes('Přístup ze dvora'));
  assert(!paper.textContent.includes('{{'));
  assert.equal(JSON.stringify(h.jobs.get(record.id)), before);
  h.read('settingsRates.contractTemplate = "Jiné nové firemní znění"; settingsRates.hourlyCost = 99999; settingsRates.bank = "111111/0800"');
  await h.act('pdf');
  assert.equal(specs.length, 1);
  const blocks = specs[0].content.filter(block => block.stack?.length === 3 && block.stack[2].canvas);
  const plainSections = sections.filter(section => section.querySelector('h3').textContent !== 'Smluvní ujednání');
  assert.equal(blocks.length, plainSections.length);
  for (let i = 0; i < blocks.length; i++) {
    assert.equal(blocks[i].stack[0].text, plainSections[i].querySelector('h3').textContent);
    assert.equal(blocks[i].stack[1].text, plainSections[i].querySelector('p').textContent);
  }
  assert(documentText(specs[0]).includes('Převzaté smluvní znění.'));
  assert(!documentText(specs[0]).includes('Jiné nové firemní znění'));
  assert(documentText(specs[0]).includes(record.model.bank));
  assert(!documentText(specs[0]).includes('111111/0800'));
  assert.equal(specs[0].footer(1, 1).columns[0].text, record.reference + '  /  ' + record.form.no);
  await h.act('pdf');
  assert.equal(specs.length, 1, 'repeated download reuses the exact reviewed PDF');
  assert.equal(JSON.stringify(h.jobs.get(record.id)), before);
  assert.equal(h.blobs.size, 0);
});

for (const vat of ['Neplátce', 'Přenesení daňové povinnosti']) {
  test('contract states the accepted ' + vat + ' mode and no advance without inventing a tax rate', async t => {
    const record = fixture({ vat, advance: false });
    delete record.model.bank;
    const { h, specs } = await open(record);
    t.after(h.dispose);
    assert.deepEqual(financialRows(h), [
      ['Cena bez DPH', '100 000 Kč'], ['DPH ' + vat, '0 Kč'], ['Celkem k úhradě', '100 000 Kč'],
      ['Záloha', 'Není sjednána'], ['Doplatek', '100 000 Kč'],
    ]);
    await h.act('contract');
    await h.act('pdf');
    assert(documentText(specs[0]).includes('DPH ' + vat + ' 0'));
    assert(!documentText(specs[0]).includes('DPH 0 %'));
    assert(!h.by('contractSummary').textContent.includes('Bankovní spojení'));
    assert(!documentText(specs[0]).includes('Bankovní spojení'));
  });
}

test('a historical advance with no percentage keeps the stored amount and identifies the missing percentage', async t => {
  const record = fixture();
  delete record.s.totals.advancePercent;
  const { h, specs } = await open(record);
  t.after(h.dispose);
  assert.deepEqual(financialRows(h)[3], ['Záloha · procento neuvedeno', '33 600 Kč']);
  await h.act('contract');
  await h.act('pdf');
  assert(documentText(specs[0]).includes('Záloha · procento neuvedeno'));
  assert(!documentText(specs[0]).includes('Záloha 30 %'));
});

test('editing contract data refreshes the compact card and invalidates an already open review', async t => {
  const record = fixture();
  const { h, specs } = await open(record);
  t.after(h.dispose);
  await h.act('contract');
  await h.orderInput('f-no', 'S-UPRAVENA');
  await h.orderInput('f-contractTerm', 'Nová sjednaná lhůta');
  assert(h.by('contractSummary').textContent.includes('S-UPRAVENA'));
  assert(h.by('contractSummary').textContent.includes('Nová sjednaná lhůta'));
  await h.act('pdf');
  assert.equal(specs.length, 0);
  assert.match(h.by('modalError').textContent, /Údaje smlouvy se od otevření náhledu změnily/);
  assert.equal(h.createdUrls.size, 0);
  await h.act('close');
  await h.act('contract');
  await h.act('pdf');
  assert.equal(specs.length, 1);
  assert(documentText(specs[0]).includes('S-UPRAVENA'));
  assert(documentText(specs[0]).includes('Nová sjednaná lhůta'));
});

test('email preparation first shows the same full contract review and then attaches its PDF and original offer', async t => {
  const record = fixture();
  const offer = { id: 'accepted-offer', kind: 'offer', name: 'Nabidka-V01.pdf', at: record.updated,
    blob: new Blob(['%PDF-original-accepted-offer'], { type: 'application/pdf' }) };
  const { blob, ...meta } = offer;
  record.documents.push(meta);
  const { h, specs } = await open(record, { files: [offer] });
  t.after(h.dispose);
  const before = JSON.stringify(h.jobs.get(record.id));
  await h.act('email-contract');
  assert.equal(h.by('modalHeading').textContent, 'Náhled smlouvy');
  assert.equal(h.by('mailTo'), null);
  assert.equal(specs.length, 0);
  const previewPrice = [...h.root.querySelectorAll('.paper section')]
    .find(section => section.querySelector('h3').textContent === 'Cena podle nabídky').querySelector('p').textContent;
  await h.act('contract-review-email');
  assert.equal(h.by('modalHeading').textContent, 'Připravit e-mail se smlouvou');
  assert.equal(h.by('mailTo').value, 'objednatel@example.invalid');
  assert.equal(specs.length, 1);
  assert(specs[0].content.some(block => block.stack?.[1]?.text === previewPrice));
  assert.equal(h.root.querySelectorAll('[data-act^="mail-attachment-"]').length, 2);
  assert(h.root.querySelector('[data-act="mail-attachment-1"]').textContent.includes(offer.name));
  assert.equal(h.blobs.get(offer.id).blob, blob);
  assert.equal(JSON.stringify(h.jobs.get(record.id)), before);
});

test('an existing signed contract previews and downloads its original bytes without generating or replacing a document', async t => {
  const record = fixture({ phase: 2 });
  const signed = { id: 'signed-contract', kind: 'contract', name: 'Podepsana-smlouva.pdf', at: record.updated,
    blob: new Blob(['%PDF-original-signed-immutable-bytes'], { type: 'application/pdf' }) };
  const { blob, ...meta } = signed;
  record.documents.push(meta);
  const { h, specs } = await open(record, { files: [signed] });
  t.after(h.dispose);
  const before = JSON.stringify(h.jobs.get(record.id));
  const urls = new Map(), create = h.context.URL.createObjectURL;
  h.context.URL.createObjectURL = value => { const url = create(value); urls.set(url, value); return url; };
  await h.act('contract');
  assert.equal(h.by('modalHeading').textContent, 'Náhled smlouvy');
  assert.equal(h.root.querySelector('.paper'), null, 'a signed PDF is never shown as a reconstructed proposal');
  const preview = h.root.querySelector('iframe.contractPdfPreview');
  assert(preview);
  const url = preview.getAttribute('src');
  assert.equal(urls.get(url), blob);
  await h.act('pdf');
  assert.equal(specs.length, 0);
  assert.equal(urls.size, 2);
  assert([...urls.values()].every(value => value === blob));
  assert.equal(JSON.stringify(h.jobs.get(record.id)), before);
  assert.equal(h.blobs.size, 1);
  await h.act('close');
  assert(h.revokedUrls.has(url));
});


test('a contract changed while PDF generation is pending is not downloaded under the old review', async t => {
  const record = fixture();
  const { h, specs } = await open(record);
  t.after(h.dispose);
  let release;
  h.window.pdfMake.createPdf = spec => ({ getBlob: async () => {
    specs.push(spec);
    return new Promise(resolve => { release = () => resolve(new Blob(['%PDF-delayed'], { type: 'application/pdf' })); });
  } });
  await h.act('contract');
  h.root.querySelector('[data-act=pdf]').click();
  await h.settle(() => Boolean(release));
  const field = h.by('f-contractTerm');
  field.value = 'Upraveno během generace PDF';
  field.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  release();
  await h.settle();
  assert.equal(specs.length, 1);
  assert.equal(h.createdUrls.size, 0, 'a stale generated PDF is never offered as the current contract');
  assert.match(h.by('modalError').textContent, /Údaje smlouvy se od otevření náhledu změnily/);
  assert.equal(h.jobs.get(record.id).form.contractTerm, 'Upraveno během generace PDF');
  assert.equal(h.jobs.get(record.id).documents.length, 0);
});
