'use strict';
// Optional binary verification of the contract preview and its actual PDF output.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const pdfMake = require('../public/pdf/pdfmake.min.js');
const fonts = require('../public/pdf/vfs_fonts.js');
const calculator = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');
const compact = value => String(value).replace(/\s+/g, '');
const money = value => new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value);

async function main() {
  const output = process.argv[2];
  if (!output) throw Error('Provide an output directory for the verification PDFs.');
  fs.mkdirSync(output, { recursive: true });
  const pdfjs = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  pdfMake.addVirtualFileSystem(fonts);
  const cases = [
    { name: 'dph12-zaloha30', vat: '12 %', advance: true, advancePercent: 30 },
    { name: 'preneseni-bez-zalohy', vat: 'Přenesení daňové povinnosti', advance: false },
    { name: 'neplatce-zaloha100', vat: 'Neplátce', advance: true, advancePercent: 100 },
  ];
  for (const example of cases) {
    const state = storage.defaults(calculator.DEFAULT);
    Object.assign(state.job, {
      customer: 'Ověření smlouvy', customerAddress: 'Ulice 12, 790 01 Jeseník', customerIco: '00012345', customerDic: 'CZ00012345',
      customerPhone: '+420 777 123 456', customerEmail: 'smlouva@example.invalid', customerContactNote: '',
      number: 'N0001', date: '2026-12-20', address: 'Krnov', distance: 45,
      vat: example.vat, advance: example.advance, advancePercent: example.advancePercent ?? 30,
    });
    const acceptedVersion = { id: 'offer-' + example.name, seriesId: 'series-' + example.name,
      revision: 1, versionId: 'A1B2C3', savedAt: '2026-12-21T09:00:00Z' };
    const source = orders.snapshot(state, undefined, acceptedVersion);
    source.archiveId = acceptedVersion.id;
    const record = orders.create(source, '2026-12-21', 'contract-' + example.name);
    record.form.contractTerm = 'Dle sjednaného termínu';
    record.form.extra = 'Zajistit přístup ke stavbě.';
    const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
    const rendered = [];
    h.window.pdfMake = {
      createPdf(definition) {
        return { async getBlob() {
          const bytes = await pdfMake.createPdf(definition).getBuffer();
          rendered.push(bytes);
          return new Blob([bytes], { type: 'application/pdf' });
        } };
      },
    };
    try {
      await h.act('contract');
      assert.match(h.by('modalHeading').textContent, /Náhled smlouvy/);
      const preview = compact(h.by('modal').textContent);
      const expected = ['N0001 · V01', acceptedVersion.versionId, 'Datum přijetí nabídky', '21. 12. 2026', 'Ověření smlouvy', '00012345', 'CZ00012345', '+420 777 123 456', 'smlouva@example.invalid',
        'Ulice 12, 790 01 Jeseník', 'Krnov', example.vat, money(record.s.totals.price), money(record.s.totals.total),
        'Dle sjednaného termínu', 'Zajistit přístup ke stavbě.'];
      if (example.advance) expected.push(example.advancePercent + ' %', money(record.s.totals.advance), money(record.s.totals.balance));
      if (record.model.bank) expected.push(record.model.bank);
      for (const value of expected) assert(preview.includes(compact(value)), 'Missing from preview: ' + value);
      assert.equal(rendered.length, 0, 'Preview must not generate or store a PDF.');
      const download = [...h.by('modal').querySelectorAll('button[data-act]')].find(button => /Stáhnout.*PDF/.test(button.textContent));
      assert(download, 'Preview must offer a PDF download.');
      await h.act(download.dataset.act);
      assert.equal(rendered.length, 1);
      const bytes = rendered[0];
      const document = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
      assert.equal(document.numPages, 1, 'The concise contract fixture should fit on one page, including its acceptance date.');
      let text = '';
      for (let page = 1; page <= document.numPages; page++) text += (await (await document.getPage(page)).getTextContent()).items.map(item => item.str).join(' ');
      for (const value of expected) assert(compact(text).includes(compact(value)), 'Missing from PDF: ' + value);
      assert(!/provize|marže|interní náklady/i.test(text));
      fs.writeFileSync(path.join(output, example.name + '.pdf'), bytes);
      console.log(example.name + ': preview and ' + document.numPages + '-page binary PDF contain matching customer, VAT, advance and agreement details');
      await document.destroy();
    } finally { h.dispose(); }
  }
  console.log(cases.length + ' binary contract PDF checks passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
