'use strict';
// Optional real-browser test. Run on a local HTTP server, never on a published app.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const origin = process.argv[2] || 'http://127.0.0.1:8769/';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname));
const out = process.argv[3] || fs.mkdtempSync(path.join(os.tmpdir(), 'pur-results-'));
fs.mkdirSync(out, { recursive: true });
const compact = value => value.replace(/\s+/g, '');

async function extractPdf(filename) {
  const pdf = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  const doc = await pdf.getDocument({ data: new Uint8Array(fs.readFileSync(filename)), useSystemFonts: true }).promise;
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const text = content.items.map(item => item.str).join(' ');
    assert.ok(text.trim().length, 'empty page');
    pages.push(text);
  }
  await doc.destroy();
  return compact(pages.join(' '));
}

async function exercise(cycles) {
  const mode = cycles ? 'cycles' : 'area';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pur-profile-'));
  const errors = [];
  const viewport = cycles ? { width: 390, height: 844 } : { width: 1366, height: 860 };
  let context;
  let page;
  async function launch(offline = false) {
    context = await chromium.launchPersistentContext(dir, {
      headless: true, acceptDownloads: true, viewport, locale: 'cs-CZ',
      args: ['--disable-background-networking'],
    });
    page = context.pages()[0];
    page.setDefaultTimeout(45000);
    page.on('pageerror', err => errors.push(err.message));
    if (offline) await context.setOffline(true);
    await page.goto(origin);
    await page.locator('#job_quantityMode').waitFor();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    console.log(mode, offline ? 'offline restart' : 'online start', 'ready');
  }
  const input = (key, value) => page.fill('#job_' + key, String(value));
  const select = async (key, value) => {
    if (key !== 'strategy') return page.selectOption('#job_' + key, value);
    const advanced = page.locator('#adjustPrice');
    if (Number(value) >= 5 && !(await advanced.evaluate(element => element.open))) {
      await advanced.locator('summary').click();
    }
    return page.click('#job_strategy [data-preset="' + value + '"]');
  };
  const screenshot = name => page.screenshot({ path: path.join(out, mode + '-' + name + '.png') });
  const enterClient = () => page.locator('#uxMobileClient:visible, #uxClient:visible').click();
  async function leaveClient() {
    await page.click('#clientMode');
    const changes = page.locator('#uxConfirm[open] [value=apply]');
    if (await changes.isVisible()) await changes.click();
    await page.locator('body:not(.clientMode)').waitFor();
  }
  async function checkLayout(tab) {
    await page.click('#tab_' + tab);
    const work = await page.locator('#realizationSummary').boundingBox();
    const quote = await page.locator('.quoteCard').boundingBox();
    const panel = await page.locator('#' + tab + 'Panel').boundingBox();
    const calculation = tab === 'calculation';
    const dispatch = await page.locator('#dispatchSection').boundingBox();
    const economy = await page.locator('#economySection').boundingBox();
    assert.equal(Boolean(dispatch), calculation);
    assert.equal(Boolean(economy), calculation);
    assert.equal(Boolean(work), tab !== 'customer');
    if (tab === 'customer') {
      assert.ok(await page.isHidden('#workHelp'));
      assert.ok(await page.isHidden('#job_crew') && await page.isHidden('#job_paidDays'));
      assert.ok(await page.isVisible('#printBtn'));
      if (cycles) {
        assert.equal(await page.locator('#mobileSummaryLink').innerText(), 'Nabídka');
        assert.ok(Math.abs(quote.width - panel.width) <= 1);
      } else {
        const tabs = await page.locator('#workspaceTabs').boundingBox();
        assert.ok(quote.x >= panel.x + panel.width);
        assert.ok(Math.abs(tabs.y - quote.y) <= 1);
      }
    } else if (calculation) {
      const route = await page.locator('#routeSection').boundingBox();
      const pricing = await page.locator('#pricingControls').boundingBox();
      const preview = await page.locator('#printBtn').boundingBox();
      assert.ok(Math.abs(work.y - route.y - route.height - (cycles ? 14 : 12)) <= 1);
      assert.ok(Math.abs(dispatch.y - work.y - work.height - 12) <= 1);
      assert.ok(Math.abs(dispatch.width - work.width) <= 1 && Math.abs(dispatch.x - work.x) <= 1);
      assert.ok(economy.y >= pricing.y + pricing.height);
      if (cycles) assert.ok(economy.y + economy.height <= preview.y);
      else assert.ok(preview.y + preview.height <= pricing.y);
      assert.ok(economy.x > quote.x && economy.x + economy.width < quote.x + quote.width);
      if (cycles) assert.ok(quote.y >= dispatch.y + dispatch.height);
      else {
        assert.ok(quote.x >= dispatch.x + dispatch.width);
        assert.ok(Math.abs(dispatch.y + dispatch.height - quote.y - quote.height) <= 1);
      }
    } else if (cycles) assert.ok(work.y >= quote.y + quote.height - 1);
    else {
      assert.ok(Math.abs((work.y + work.height) - (quote.y + quote.height)) <= 1, tab);
      assert.ok(Math.abs(work.width - panel.width) <= 1 && Math.abs(work.x - panel.x) <= 1, tab);
      assert.ok(Math.abs(work.y - (panel.y + panel.height) - 12) <= 1, tab);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  const getFile = async (selector, filename) => {
    const pending = page.waitForEvent('download');
    await page.click(selector);
    const download = await pending;
    const file = path.join(out, filename);
    await download.saveAs(file);
    return file;
  };
  const customer = cycles ? 'Zkouška cyklů' : 'Zkouška plochy';
  const expected = cycles
    ? ['2500cyklů', '27,19Kč/cyklus', '67975,00Kč', '76132,00Kč', 'Odhadplochy:90,14m²', 'ChytrápěnaBohemia', '22839,60Kč', '53292,40Kč']
    : ['123,5m²', '612,40Kč', '75631,40Kč', '84707,17Kč', 'PetrDrochýtek'];
  function verify(text) {
    for (const fragment of [...expected, compact(customer)]) assert.ok(text.includes(fragment), fragment + ' missing from ' + text);
    assert.doesNotMatch(text, /NaN|undefined|Infinity|Ziskzakázky|Provize|Internínáklady/);
    if (cycles) assert.doesNotMatch(text, /Kč\/m²|PetrDrochýtek|1668332173|pdrochytek|23169249/);
    else assert.doesNotMatch(text, /cykl|Odhadplochy|CHPB|Záloha30/);
  }
  try {
    await launch();
    assert.deepEqual(await page.locator('#workspaceTabs button').allTextContents(),
      ['Kalkulace', 'Zákazník a nabídka', 'Varianty a úspora']);
    assert.equal(await page.locator('#workspaceTabs [aria-selected=true]').innerText(), 'Kalkulace');
    assert.equal(await page.locator('#job_strategy button').count(), 7);
    for (const id of ['clientContact', 'energyPeriod', 'clientPdf']) assert.ok(await page.isHidden('#' + id));
    assert.equal(await page.locator('#pricingControls select').count(), 1);
    await checkLayout('calculation');
    await select('strategy', '1');
    // Change finish on a fixed two-day site and verify the resulting customer document.
    await input('paidDays', 2);
    await input('distance', 50);
    if (cycles) {
      await select('quantityMode', 'cycles');
      await input('cycleCount', 2500);
    }
    await enterClient();
    if (cycles) await page.click('#clientMore summary');
    await select('method', 'K hraně bez ořezu');
    await select('cover', 'Náročné zakrytí');
    const net = async () => compact(await page.locator('.quotePrice strong').innerText());
    assert.equal(await net(), cycles ? '53800Kč' : '63000Kč');
    await select('condition', 'Standard');
    assert.equal(await net(), cycles ? '51725Kč' : '60600Kč');
    await select('finish', 'Složitý úklid / ořez');
    assert.equal(await net(), cycles ? '52725Kč' : '61800Kč');
    await page.click('#printBtn');
    const finishPdf = await extractPdf(await getFile('#getPdf', mode + '-cleanup.pdf'));
    const amounts = cycles ? ['2500cyklů', '21,09Kč/cyklus', '52725,00Kč', '59052,00Kč']
      : ['120m²', '515,00Kč', '61800,00Kč', '69216,00Kč'];
    for (const text of [finishPdf, compact(await page.locator('#previewContent').innerText())]) {
      for (const fragment of amounts) assert.ok(text.includes(fragment), fragment);
      assert.doesNotMatch(text, /Ziskzakázky|marž|OOPP|normovýčas|Práceposádky/i);
    }
    await page.click('#closePreview');
    await leaveClient();
    await page.click('#tab_calculation');
    assert.equal(await page.inputValue('#job_paidDays'), '2');
    assert.match(await page.locator('#economyRows').innerText(), /Zisk zakázky \(marže\)/);
    if (cycles) {
      await input('cycleCount', '');
      await select('quantityMode', 'area');
    }
    await select('method', 'Rastr s ořezem');
    await select('cover', 'Minimální zakrytí');
    await select('condition', 'Vysoký strop / lešení');
    await select('finish', 'Standardní úklid');
    await input('distance', 90);
    await input('paidDays', '');
    console.log(mode, 'site conditions, cleanup, immediate pricing and PDF verified');
    await page.click('#workHelp summary');
    assert.match(compact(await page.locator('#workHelp').innerText()), /Akcepoužívámarži.*25%.*Normovýčasplatí/);
    for (const id of ['costBreakdown', 'materialBreakdown']) {
      const section = page.locator('details').filter({ has: page.locator('#' + id) });
      await section.locator('summary').click();
      assert.ok(await page.locator('#' + id).isVisible());
    }
    await enterClient();
    assert.equal(await page.locator('#workHelp').count(), 0);
    for (const id of ['workSummary', 'economySection', 'dispatchSection']) assert.ok(await page.isHidden('#' + id));
    for (const id of ['quantityMode', 'area', 'thick', 'foam', 'construction']) {
      assert.equal(await page.isVisible('#job_' + id), true, id);
    }
    if (cycles) await page.click('#clientMore summary');
    for (const id of ['method', 'condition', 'cover', 'finish']) {
      assert.equal(await page.isVisible('#job_' + id), true, id);
    }
    const privateText = /Ekonomika zakázky|Dispečink|Interní náklady|Zisk zakázky|marž|Cykly za normový den|posádka|provize|cenová strategie|B2C|B2B|OOPP|Normový čas|Jak se počítá cena a čas|Dny v ceně/i;
    assert.doesNotMatch(await page.locator('body').innerText(), privateText);
    await input('heatingPrice', 4.8);
    assert.match(compact(await page.locator('#energyResults').innerText()), /61991Kč/);
    await page.click('#monthly');
    assert.match(compact(await page.locator('#energyResults').innerText()), /5166Kč/);
    await page.click('#yearly');
    const sideColor = await page.locator('.quoteControls').evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(sideColor, 'rgba(0, 0, 0, 0)');
    assert.ok(await page.locator('#contactEmail').isVisible());
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (!cycles) {
      const left = await page.locator('#comparisonPanel').boundingBox();
      const right = await page.locator('.quoteCard').boundingBox();
      assert.ok(Math.abs((left.y + left.height) - (right.y + right.height)) <= 1);
    }
    await page.locator('#variantCards [data-variant]').nth(2).click();
    await input('thick', 200);
    await page.selectOption('#job_construction', { index: 2 });
    await page.selectOption('#job_foam', { index: 1 });
    if (cycles) await select('quantityMode', 'cycles');
    else await input('area', '');
    assert.ok(await page.isVisible('#clientInputHint'));
    assert.ok(await page.isDisabled('#printBtn'));
    assert.ok(await page.isDisabled('#clientPdf'));
    assert.doesNotMatch(await page.locator('body').innerText(), privateText);
    await input(cycles ? 'cycleCount' : 'area', cycles ? 2500 : 100);
    assert.match(await page.locator('#priceSummary').innerText(), /200 mm/);
    assert.ok(await page.isHidden('#clientInputHint'));
    const direct = await extractPdf(await getFile('#clientPdf', mode + '-client-direct.pdf'));
    await page.click('#printBtn');
    const clientPdf = await extractPdf(await getFile('#getPdf', mode + '-client-inputs.pdf'));
    assert.equal(direct, clientPdf);
    const clientPrint = path.join(out, mode + '-client-print.pdf');
    await page.pdf({ path: clientPrint, format: 'A4', printBackground: true });
    for (const text of [clientPdf, await extractPdf(clientPrint), compact(await page.locator('#previewContent').innerText())]) {
      assert.match(text, /H200\/SF640100/);
      assert.match(text, /Stropnepochozípůdy/);
      assert.match(text, /200mm/);
      if (cycles) {
        assert.match(text, /2500cyklů/);
        assert.match(text, /Kč\/cyklus/);
        assert.doesNotMatch(text, /Kč\/m²/);
      } else assert.match(text, /100m²/);
      assert.doesNotMatch(text, /Dispečink|marž|Provize|Internínáklady|Cenovástrategie|Normovýčas|Dnyvceně|posádk|Jaksepočítácenaačas/i);
    }
    await page.click('#closePreview');
    await leaveClient();
    assert.equal(await page.inputValue('#job_thick'), '200');
    assert.equal(await page.inputValue(cycles ? '#job_cycleCount' : '#job_area'), cycles ? '2500' : '100');
    assert.equal(await page.inputValue('#job_foam'), 'H200 / SF 640100');
    await select('quantityMode', 'area');
    await input('area', 120);
    await input('thick', 250);
    await page.selectOption('#job_construction', { index: 0 });
    await page.selectOption('#job_foam', { index: 0 });
    assert.ok(await page.isVisible('#costBreakdown') && await page.isVisible('#materialBreakdown'));
    assert.equal(await page.locator('#workHelp').getAttribute('open'), null);
    for (const button of await page.locator('#economySection summary, #dispatchSection summary').all()) await button.click();
    await select('strategy', '2');
    await checkLayout('customer');
    await checkLayout('comparison');
    assert.ok(await page.isHidden('#energyPeriod'));
    await enterClient();
    await page.reload();
    await page.locator('#clientMeasures #job_area').waitFor();
    assert.doesNotMatch(await page.locator('body').innerText(), privateText);
    assert.equal(await page.locator('#workHelp').count(), 0);
    await leaveClient();
    assert.equal(await page.locator('#tab_comparison').getAttribute('aria-selected'), 'true');
    await page.reload();
    await page.locator('#workHelp summary').waitFor();
    await checkLayout('calculation');
    console.log(mode, 'all tab layouts, company details and client privacy verified');
    // Test rates live in this temporary profile only.
    await input('crew', 1);
    assert.match(await page.locator('#realizationSummary').innerText(), /60 % výkonu dvojice/);
    await page.click('#tab_customer');
    assert.ok(await page.isHidden('#workSummary'));
    if (cycles) {
      await page.click('#mobileSummaryLink');
      assert.ok(await page.isVisible('#rates_soloWage'));
      await page.click('#closeSettings');
      assert.ok(await page.locator('#mobileSummaryLink').evaluate(el => el === document.activeElement));
    }
    await page.click('#tab_calculation');
    assert.equal(await page.inputValue('#job_crew'), '1');
    assert.match(await page.locator('#realizationMetrics').innerText(), /51,6 m²\/den/);
    assert.equal(await page.isDisabled('#printBtn'), true);
    await page.click(cycles ? '#mobileSummaryLink' : '#editSoloRates');
    assert.equal(await page.inputValue('#rates_soloWage'), '');
    assert.equal(await page.inputValue('#rates_soloPpe'), '');
    await page.fill('#rates_soloWage', '3800');
    await page.click('#closeSettings');
    assert.equal(await page.isDisabled('#printBtn'), true);
    await page.click('#editSoloRates');
    assert.ok(await page.locator('#rates_soloPpe').evaluate(el => el === document.activeElement));
    await page.fill('#rates_soloPpe', '200');
    await page.click('#closeSettings');
    if (cycles) {
      await select('quantityMode', 'cycles');
      await input('cycleCount', 2500);
    }
    await context.close();
    await launch(true);
    assert.equal(await page.inputValue('#job_crew'), '1');
    assert.equal(await page.inputValue('#rates_soloWage'), '3800');
    assert.equal(await page.inputValue('#rates_soloPpe'), '200');
    await page.click('#printBtn');
    const soloPdf = await extractPdf(await getFile('#getPdf', mode + '-solo.pdf'));
    for (const text of [compact(await page.locator('#previewContent').innerText()), soloPdf]) {
      const fragments = cycles ? ['2500cyklů', '26,88Kč/cyklus', '67200,00Kč', '75264,00Kč'] :
        ['120m²', '768,00Kč', '92160,00Kč', '103219,20Kč'];
      for (const entry of fragments) assert.ok(text.includes(entry), entry + ' missing from ' + text);
      assert.doesNotMatch(text, /OOPP|výkonudvojice|Sazbyprojednoho/i);
    }
    await page.click('#closePreview');
    await input('crew', 2);
    assert.equal(await page.isVisible('#soloSummary'), false);
    assert.ok(compact(await page.locator('#priceSummary').innerText()).includes(cycles ? '67975Kč' : '85200Kč'));
    console.log(mode, 'solo time, rates, restart, PDF and switch back verified');
    await select('quantityMode', mode);
    await input(cycles ? 'cycleCount' : 'area', cycles ? 2500 : 123.5);
    if (!cycles) {
      await select('strategy', '5');
      await input('manualPrice', '612.40');
    }
    await input('address', 'Jeseník');
    await input('distance', 90);
    await page.evaluate(() => window.scrollTo(0, 0));
    await screenshot('input');
    await page.click('#tab_customer');
    await input('customer', customer);
    await input('number', 'TEST-' + mode);
    if (cycles) {
      await select('supplierProfile', 'CHPB');
      await page.check('#job_advance');
      await select('offerFormat', 'detailed');
      await page.check('#job_includeAlternatives');
    }
    await page.locator('#uxSaveMobile:visible, #saveJob:visible').click();
    await page.locator('.offerRow').waitFor();
    await screenshot('customer');
    const csv = fs.readFileSync(await getFile('[data-act=ux-csv]', mode + '.csv'), 'utf8');
    assert.ok(csv.includes(customer) && csv.includes(cycles ? '2500;"cyklus";27,19' : '123,5;"m²";612,4'));
    // The last edit must survive a complete browser restart without another manual save.
    await page.click('#uxOffer');
    await page.click('#tab_customer');
    await input('detail', 'Poslední úprava');
    await context.close();
    await launch(true);
    assert.equal(await page.inputValue('#job_quantityMode'), mode);
    assert.equal(await page.inputValue(cycles ? '#job_cycleCount' : '#job_area'), cycles ? '2500' : '123.5');
    assert.equal(await page.inputValue('#job_customer'), customer);
    assert.equal(await page.inputValue('#job_detail'), 'Poslední úprava');
    assert.equal(await page.inputValue('#job_offerFormat'), cycles ? 'detailed' : 'summary');
    assert.equal(await page.inputValue('#job_supplierProfile'), cycles ? 'CHPB' : 'PP');
    assert.equal(await page.isChecked('#job_advance'), cycles);
    assert.equal(await page.isChecked('#job_includeAlternatives'), cycles);
    assert.equal(await page.locator('.savedJob').count(), 1);
    for (const format of cycles ? ['detailed', 'summary'] : ['summary', 'detailed']) {
      await page.click('#tab_customer');
      await select('offerFormat', format);
      await page.click('#printBtn');
      const preview = compact(await page.locator('#previewContent').innerText());
      const pdf = await extractPdf(await getFile('#getPdf', mode + '-' + format + '.pdf'));
      const printed = path.join(out, mode + '-' + format + '-print.pdf');
      await page.pdf({ path: printed, format: 'A4', printBackground: true });
      for (const text of [preview, pdf, await extractPdf(printed)]) {
        assert.doesNotMatch(text, /Ekonomikazakázky|Dispečink|Ziskzakázky|Internínáklady|Cyklyzanormovýden|Graco/i);
        assert.ok(text.includes('Posledníúprava'));
        if (cycles || format === 'summary') verify(text);
        else for (const fragment of ['123,5m²', '75631,40Kč', '84707,17Kč', 'Izolaceaaplikace']) assert.ok(text.includes(fragment));
      }
      if (cycles) {
        assert.ok(await page.locator('#previewDialog').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      }
      await screenshot(format);
      await page.click('#closePreview');
      console.log(mode, format, 'offline preview + downloaded PDF + browser print verified');
    }
    if (cycles) {
      await page.click('#tab_customer');
      assert.equal(await page.inputValue('#job_advancePercent'), '30');
      await input('advancePercent', '101');
      assert.ok(await page.isDisabled('#printBtn') && await page.isDisabled('#saveJob'));
      await input('advancePercent', '37.5');
      await page.uncheck('#job_advance');
      assert.ok(await page.isHidden('#job_advancePercent'));
      await page.check('#job_advance');
      await context.close();
      await launch(true);
      assert.equal(await page.inputValue('#job_advancePercent'), '37.5');
      await page.click('#printBtn');
      const pdf = await extractPdf(await getFile('#getPdf', 'cycles-advance-375.pdf'));
      const printed = path.join(out, 'cycles-advance-375-print.pdf');
      await page.pdf({ path: printed, format: 'A4', printBackground: true });
      for (const text of [compact(await page.locator('#previewContent').innerText()), pdf, await extractPdf(printed)]) {
        for (const fragment of ['2500cyklů', '27,19Kč/cyklus', 'Záloha37,5%', '28549,50Kč', '47582,50Kč', '76132,00Kč']) {
          assert.ok(text.includes(fragment), fragment + ' missing from ' + text);
        }
        assert.doesNotMatch(text, /Záloha30%|Kč\/m²/);
      }
      await page.click('#closePreview');
      console.log('37.5% advance after offline restart, preview, PDF and print verified');
    }
    page.on('dialog', dialog => dialog.accept());
    await page.click('#newOfferBtn');
    await page.click('#uxOffers');
    await page.locator('.offerRow .offerFacts').click();
    await page.locator('.offerDetailTools [data-act^=quote-revise-]').click();
    assert.equal(await page.inputValue('#job_advancePercent'), '30');
    assert.equal(await page.inputValue('#job_customer'), customer);
    assert.equal(await page.inputValue('#job_detail'), '');
    assert.equal(await page.inputValue('#job_quantityMode'), mode);
    if (cycles) {
      await select('strategy', '5');
      await input('manualCyclePrice', '32.45');
      await page.click('#printBtn');
      const manual = await extractPdf(await getFile('#getPdf', 'cycles-manual.pdf'));
      for (const fragment of ['2500cyklů', '32,45Kč/cyklus', '81125,00Kč', '90860,00Kč']) {
        assert.ok(manual.includes(fragment), fragment);
      }
      await page.click('#closePreview');
      console.log('manual cycle price verified after opening archived quote');
    }
    await page.click('#tab_comparison');
    await input('heatingPrice', '2.8');
    await input('supportAmount', '1000');
    assert.match(await page.locator('#woolChart').innerText(), /264 mm/);
    await screenshot('comparison');
    const variants = await page.locator('#variantCards').boundingBox();
    const savings = await page.locator('#insulationComparison').boundingBox();
    const help = page.locator('.summaryHelp:visible > summary');
    assert.equal(await help.count(), 3);
    const heights = await help.evaluateAll(all => all.map(el => el.getBoundingClientRect().height));
    assert.equal(new Set(heights).size, 1);
    if (!cycles) {
      const left = await help.nth(0).boundingBox();
      const right = await help.nth(1).boundingBox();
      assert.ok(Math.abs(left.y - right.y) < 1);
    }
    for (const [i, expected] of ['R je tepelný odpor', 'Výchozí U', 'Normový čas platí'].entries()) {
      const section = page.locator('.summaryHelp:visible').nth(i);
      const paragraph = section.locator('p').filter({ hasText: expected });
      assert.equal(await paragraph.isVisible(), false);
      await help.nth(i).click();
      assert.ok(await paragraph.isVisible());
      await help.nth(i).click();
      assert.equal(await paragraph.isVisible(), false);
    }
    if (cycles) assert.ok(savings.y >= variants.y + variants.height);
    else {
      assert.ok(savings.x >= variants.x + variants.width);
      const work = await page.locator('#realizationSummary').boundingBox();
      const quote = await page.locator('.quoteCard').boundingBox();
      const preview = await page.locator('#printBtn').boundingBox();
      assert.ok(work.y >= Math.max(variants.y + variants.height, savings.y + savings.height));
      assert.ok(work.x <= variants.x && work.x + work.width >= savings.x + savings.width - 1);
      assert.ok(quote.x >= Math.max(variants.x + variants.width, savings.x + savings.width) - 1);
      const price = await page.locator('#priceSummary').boundingBox();
      assert.ok(price.y + price.height <= preview.y);
      assert.ok(preview.y + preview.height <= quote.y + quote.height);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (!cycles) {
      await page.click('#tab_calculation');
      await select('quantityMode', 'volume');
      await input('netVolume', 30);
      await input('volumeArea', 120);
      await select('strategy', '2');
      await input('crew', 1);
      await page.click('#printBtn');
      const volumeSolo = await extractPdf(await getFile('#getPdf', 'volume-solo.pdf'));
      for (const fragment of ['30m³', '3069,97Kč/m³', '92099,10Kč', '103150,99Kč']) assert.ok(volumeSolo.includes(fragment), fragment);
      await page.click('#closePreview');
      await input('crew', 2);
      await select('strategy', '5');
      await input('manualVolumePrice', 2400);
      await page.click('#tab_customer');
      await input('customer', 'Zkouška objemu');
      await input('number', 'TEST-objem');
      await context.close();
      await launch(true);
      for (const [field, value] of Object.entries({quantityMode: 'volume', netVolume: '30', volumeArea: '120', manualVolumePrice: '2400'})) {
        assert.equal(await page.inputValue('#job_' + field), value);
      }
      await page.click('#tab_calculation');
      await enterClient();
      for (const id of ['settingsBtn', 'pricingControls', 'job_strategy', 'marginSummary', 'realizationSummary',
        'economySection', 'dispatchSection', 'economyRows', 'dispatchRows', 'costBreakdown', 'materialBreakdown']) {
        assert.equal(await page.locator('#' + id).isVisible(), false, id);
      }
      const variant = page.locator('#variantCards [data-variant]');
      await variant.nth(2).click();
      assert.doesNotMatch(await page.locator('#woolChart').innerText(), /264 mm/);
      await page.locator('#variantCards .variantCard').filter({hasText: '250 mm'}).locator('button').click();
      assert.match(await page.locator('#woolChart').innerText(), /264 mm/);
      await screenshot('customer-view');
      await leaveClient();
      assert.equal(await page.locator('#job_netVolume').isVisible(), true);
      for (const format of ['summary', 'detailed']) {
        await page.click('#tab_customer');
        await select('offerFormat', format);
        await page.click('#printBtn');
        const preview = compact(await page.locator('#previewContent').innerText());
        const pdf = await extractPdf(await getFile('#getPdf', 'volume-' + format + '.pdf'));
        const printed = path.join(out, 'volume-' + format + '-print.pdf');
        await page.pdf({ path: printed, format: 'A4', printBackground: true });
        for (const text of [preview, pdf, await extractPdf(printed)]) {
          for (const fragment of ['Zkouškaobjemu', '30m³', '2400,00Kč/m³', '72000,00Kč', '80640,00Kč', '250mm']) {
            assert.ok(text.includes(fragment), fragment + ' missing from ' + text);
          }
          assert.doesNotMatch(text, /cykl|Kč\/m²|NaN|undefined|Infinity/);
        }
        await page.click('#closePreview');
      }
      await page.click('#tab_calculation');
      await select('quantityMode', 'area');
      await input('area', 120);
      await select('strategy', '7');
      await input('targetPrice', 65000);
      await page.click('#printBtn');
      const target = await extractPdf(await getFile('#getPdf', 'area-target.pdf'));
      for (const fragment of ['Dorovnánínasjednanoucenu', '65000,00Kč', '72800,00Kč']) assert.ok(target.includes(fragment), fragment);
      await page.click('#closePreview');
      console.log('volume restart, both PDF formats, client comparison and exact net price verified');
    }
    assert.deepEqual(errors, []);
  } finally {
    await context?.close();
    if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith('pur-profile-')) {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}

(async () => {
  console.log('Outputs:', out);
  if (process.env.PUR_BROWSER_MODE !== 'area') await exercise(true);
  if (process.env.PUR_BROWSER_MODE !== 'cycles') await exercise(false);
})().catch(err => { console.error(err); process.exitCode = 1; });
