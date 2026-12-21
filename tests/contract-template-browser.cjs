'use strict';
// Run after npm run build with Playwright, Chromium and pdfjs-dist available.
const { chromium } = require('playwright');
const { createServer } = require('node:http');
const { once } = require('node:events');
const { readFile } = require('node:fs/promises');
const { deflateRawSync } = require('node:zlib');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');

function documentArchive(xml) {
  const file = Buffer.from('word/document.xml');
  const raw = Buffer.from(xml);
  const compressed = deflateRawSync(raw);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(compressed.length, 18);
  header.writeUInt32LE(raw.length, 22);
  header.writeUInt16LE(file.length, 26);
  const local = Buffer.concat([header, file, compressed]);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(compressed.length, 20);
  central.writeUInt32LE(raw.length, 24);
  central.writeUInt16LE(file.length, 28);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + file.length, 12);
  end.writeUInt32LE(local.length, 16);
  return Buffer.concat([local, central, file, end]);
}

async function main() {
  const { default: worker } = await import('../dist/worker.mjs');
  const pdfjs = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const server = createServer(async (req, res) => {
    const response = await worker.fetch(new Request('http://' + req.headers.host + req.url), {});
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const xml =
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    '<w:p><w:r><w:t>Ujednání z Wordu &lt;bez formátování&gt; pro {{</w:t></w:r>' +
    '<w:r><w:t>objednatel}}</w:t></w:r><w:del><w:r><w:delText>Smazaná věta</w:delText></w:r></w:del></w:p>' +
    '<w:p><w:r><w:t>Cena dle nabídky {{cena_s_dph}}.</w:t><w:br/><w:t>Označení {{cislo_smlouvy}}.</w:t></w:r></w:p>' +
    '</w:body></w:document>';
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ acceptDownloads: true, locale: 'cs-CZ' });
    page.setDefaultTimeout(15000);
    page.on('dialog', (dialog) => dialog.accept());
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    await page.clock.setFixedTime(new Date('2027-01-16T12:00:00Z'));
    await page.goto(origin + '/');
    const act = (key) => page.locator('[data-act="' + key + '"]:visible').last().click();
    const settings = async () => {
      await page.locator('#uxPerson').click();
      await page.locator('#settingsBtn').click();
      const panel = page.locator('#contractTemplateSettings');
      if (!(await panel.evaluate((element) => element.open))) await panel.locator('summary').click();
    };
    const openEditor = () => page.getByText('Soubor je načtený. Zkontrolujte text a uložte vzor.').waitFor();
    const readJob = () => page.evaluate(async () => (await PUROrders.repository('pur-zakazky-1').all())[0]);
    async function saveDownload(click) {
      const [download] = await Promise.all([page.waitForEvent('download'), click()]);
      return readFile(await download.path());
    }
    async function pdfText(data) {
      const doc = await pdfjs.getDocument({ data: new Uint8Array(data) }).promise;
      const text = [];
      for (let number = 1; number <= doc.numPages; number++) {
        const content = await (await doc.getPage(number)).getTextContent();
        text.push(...content.items.map((item) => item.str));
      }
      await doc.destroy();
      return text.join('').replace(/\s+/g, '');
    }
    const readContract = async () => {
      await act('contract');
      await page.locator('#modalHeading', { hasText: 'Náhled smlouvy' }).waitFor();
      const bytes = await saveDownload(() => act('pdf'));
      await act('close');
      return pdfText(bytes);
    };
    const offerRow = page.locator('.offerRow', { hasText: 'N-2026-025' });
    const downloadSavedOffer = () => saveDownload(() => offerRow.locator('[data-act^="ux-saved-pdf-"]').click());

    await page.click('#uxOffer');
    await page.click('#newOfferBtn');
    await page.fill('#job_address', 'Lipová 151, Jeseník');
    await page.fill('#job_distance', '50');
    await page.click('#tab_customer');
    await page.fill('#job_number', 'N-2026-025');
    await page.fill('#job_customer', 'Adam Vzorový');
    assert.ok(await page.locator('#job_customerIco').isVisible());
    assert.ok(await page.locator('#job_customerAddress').isVisible());
    await page.fill('#job_customerAddress', 'Jesenní 2, Jeseník');
    await page.click('#saveJob');
    await offerRow.waitFor();
    const savedPrice = await offerRow.locator('.offerPrice b').textContent();
    const originalOffer = await downloadSavedOffer();
    await settings();
    await page.locator('#contractTemplateFile').setInputFiles({
      name: 'vzor.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: documentArchive(xml),
    });
    await openEditor();
    const imported = await page.locator('#contractTemplateText').inputValue();
    assert(imported.includes('pro {{objednatel}}'));
    assert(imported.includes('\n\nCena dle nabídky {{cena_s_dph}}.\nOznačení {{cislo_smlouvy}}.'));
    assert(!imported.includes('Smazaná věta'));
    await page.click('#contractTemplateSave');
    await page.click('#closeSettings');
    await page.click('#uxOffers');
    assert.equal(await offerRow.locator('.offerPrice b').textContent(), savedPrice);
    assert.deepEqual(await downloadSavedOffer(), originalOffer);
    await offerRow.locator('[data-act^="quote-accept-"]').click();
    await page.waitForSelector('#officeContract');
    await page.locator('#editContract > summary').click();
    await page.fill('#f-contractTerm', 'Do 30 dnů od připravenosti stavby');
    const job = await readJob();
    assert.equal(job.contractTemplate, imported);
    assert.deepEqual(await saveDownload(() => act('download-offer')), originalOffer);
    const price = (await page.evaluate((value) => Number(value).toLocaleString('cs-CZ'), job.s.totals.total)).replace(/\s+/g, '');
    const text = await readContract();
    assert(text.includes('Smluvníujednání'));
    assert(text.includes('UjednánízWordu<bezformátování>proAdamVzorový'));
    assert(text.includes('Cenadlenabídky' + price + 'Kč'));
    assert(text.includes('CelkemvčetněDPH' + price + 'Kč'));
    assert(!text.includes('{{'));

    await page.click('#uxOffer');
    await settings();
    await page.click('#contractTemplateReset');
    assert.equal(await page.locator('#contractTemplateText').inputValue(), '');
    await page.click('#closeSettings');
    await page.click('#orderList');
    await page.locator('.caseRow', { hasText: 'Adam Vzorový' }).locator('.registerEntry').click();
    await page.reload();
    await page.waitForSelector('#officeContract');
    assert.equal(await readContract(), text);
    assert.deepEqual((await readJob()).s.totals, job.s.totals);
    console.log('DOCX import, custom PDF, archived offer, fixed pricing and frozen contract template OK');
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
