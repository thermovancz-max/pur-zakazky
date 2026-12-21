'use strict';
// Optional binary PDF regression. Uses the shipped pdfmake and the same PDF.js
// development dependency as the browser scripts; no browser or network is used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const pdfMake = require('../public/pdf/pdfmake.min.js');
const fonts = require('../public/pdf/vfs_fonts.js');
const calculator = require('../js/calculator.js');
const storage = require('../js/storage.js');
const offers = require('../js/offers.js');

async function main() {
  const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'pur-revision-pdf-'));
  fs.mkdirSync(out, { recursive: true });
  const pdfjs = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  pdfMake.addVirtualFileSystem(fonts);
  let count = 0;
  for (const mode of ['area', 'cycles', 'volume', 'URSA']) {
    const state = storage.defaults(calculator.DEFAULT);
    Object.assign(state.job, {
      customer: 'Ověření nabídky', customerPhone: '+420 777 123 456', customerEmail: 'zakaznik@example.invalid',
      customerIco: '00012345', customerDic: 'CZ00012345', customerAddress: 'Ulice 12, 790 01 Jeseník', address: 'Jeseník', number: 'N-2026-UX', date: '2026-12-21',
      quantityMode: mode === 'URSA' ? 'area' : mode, cycleCount: 2819, netVolume: 30, volumeArea: 120,
      ...(mode === 'URSA' ? { technology: 'ursa', ursaArea: 120 } : {}),
    });
    if (mode === 'URSA') Object.assign(state.rates, {
      ursaBagPrice: 500, ursaMachine: 1000, ursaWage: 4000, ursaPpe: 200, ursaLoosePerf: 30, ursaCavityPerf: 15,
    });
    const calculation = calculator.calculate(state.job, state.rates);
    assert.deepEqual(calculation.errors, []);
    for (const draft of [false, true]) {
      const meta = { id: 'pdf-test-id', seriesId: 'pdf-test-series', revision: 2, label: 'V02', versionId: 'ABCD1234' };
      const model = offers.createOffer(state.job, state.rates, calculation,
        calculator.compareVariants(state.job, state.rates), draft ? { draft: true } : { revision: meta });
      const bytes = await pdfMake.createPdf(offers.buildPdfDefinition(model)).getBuffer();
      assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
      const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
      let text = '';
      for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map(item => item.str).join(' ');
      const compact = text.replace(/\s+/g, '');
      assert(compact.includes('Ověřenínabídky'));
      assert(compact.includes('N-2026-UX'));
      assert(compact.includes('Jeseník'));
      assert(compact.includes('+420777123456'));
      assert(compact.includes('zakaznik@example.invalid'));
      assert(compact.includes('IČO:00012345'));
      assert(compact.includes('DIČ:CZ00012345'));
      assert(compact.includes('Ulice12,79001Jeseník'));
      assert(!/marže|provize|náklady/i.test(compact));
      assert.equal(compact.includes('PRACOVNÍNÁHLED'), draft);
      assert.equal(compact.includes('V02'), !draft);
      assert.equal(compact.includes('ABCD1234'), !draft);
      assert(compact.includes(mode === 'cycles' ? 'Kč/cyklus' : mode === 'volume' ? 'Kč/m³' : 'm²'));
      fs.writeFileSync(path.join(out, mode + (draft ? '-draft' : '-V02') + '.pdf'), bytes);
      console.log(mode + ' ' + (draft ? 'draft' : 'V02') + ': ' + doc.numPages + ' page(s), identity, units and document status OK');
      await doc.destroy();
      count++;
    }
  }
  console.log(count + ' binary PDF checks passed. Output: ' + out);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
