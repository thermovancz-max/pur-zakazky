'use strict';
// Serve the worktree on loopback, then run node tests/presentation-browser.cjs http://127.0.0.1:8797/.
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');

const url = new URL(process.argv[2] || 'http://127.0.0.1:8797/');
assert(['127.0.0.1', 'localhost'].includes(url.hostname));

async function main() {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ locale: 'cs-CZ', viewport: { width: 1280, height: 850 } });
    page.setDefaultTimeout(16000);
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    const byId = id => page.locator('#' + id);
    const fillJob = (key, value) => byId('job_' + key).fill(String(value));
    const stored = key => page.evaluate(name => localStorage.getItem(PURStorage.KEYS[name]), key);
    const archiveDigest = async () => createHash('sha256').update(await stored('archive')).digest('hex');
    const dialog = byId('uxConfirm');
    const historical = page.locator('.offerRow', { hasText: 'HIST-025' });
    const draft = async () => JSON.parse(await stored('draft')).job;
    const visibleState = async () => page.evaluate(() => ({
      total: PURCalculator.calculate(j, r).total,
      crewCost: r.crewCost,
      name: j.customer,
      area: j.area,
    }));

    async function setCrewRate(amount) {
      await byId('uxPerson').click();
      await byId('settingsBtn').click();
      const rate = byId('rates_crewCost');
      await rate.evaluate(input => {
        for (let section = input.closest('details'); section; section = section.parentElement.closest('details')) {
          section.open = true;
        }
      });
      await rate.fill(String(amount));
      await byId('closeSettings').click();
    }

    async function openQuoteCopy(accept) {
      await historical.locator('[data-act^="ux-info-"]').click();
      await Promise.all([
        page.waitForEvent('dialog').then(async prompt => {
          assert.match(prompt.message(), /pracovní kopii s dnešními sazbami/);
          await (accept ? prompt.accept() : prompt.dismiss());
        }),
        page.locator('[data-act^="quote-open-"]:visible').click(),
      ]);
    }

    async function fitMobile() {
      assert.equal(await page.evaluate(() => innerWidth), 390);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      if (await dialog.isVisible()) {
        const bounds = await dialog.boundingBox();
        assert(bounds.x >= 0 && bounds.x + bounds.width <= 391);
      }
    }

    async function assertPresentation() {
      await page.locator('body.clientMode').waitFor();
      await byId('clientEntry').waitFor();
      assert(await byId('job_area').isVisible());
      for (const id of ['uxTop', 'pricingControls', 'economySection', 'job_customer', 'saveJob']) {
        assert.equal(await byId(id).isVisible(), false, `${id} musí v prezentaci zůstat skryté`);
      }
      await fitMobile();
    }

    await page.goto(url.href);
    await setCrewRate(7108);
    await fillJob('area', 120);
    await fillJob('address', 'Zkušební 20, Jeseník');
    await fillJob('distance', 50);
    await byId('tab_customer').click();
    await fillJob('number', 'HIST-025');
    await fillJob('customer', 'Historická nabídka');
    await fillJob('customerAddress', 'Zkušební 21, Jeseník');
    const historicalTotal = (await visibleState()).total;
    assert(historicalTotal > 0);
    await byId('saveJob').click();
    await historical.waitFor();
    const originalArchive = await archiveDigest();

    await byId('uxOffer').click();
    await setCrewRate(12403);
    await byId('tab_calculation').click();
    await fillJob('area', 136);
    await byId('tab_customer').click();
    await fillJob('customer', 'Rozpracovaná nabídka');
    const companyRates = await stored('settings');
    const companyDraft = await stored('draft');

    await byId('uxOffers').click();
    await openQuoteCopy(false);
    assert.equal(await stored('draft'), companyDraft);
    assert.equal(await stored('settings'), companyRates);
    await page.keyboard.press('Escape');
    await openQuoteCopy(true);
    await byId('calculationPanel').waitFor();
    const copy = await visibleState();
    assert.equal(copy.name, 'Historická nabídka');
    assert.equal(copy.area, 120);
    assert.equal(copy.crewCost, 12403);
    assert(copy.total > historicalTotal);
    assert.equal(await stored('settings'), companyRates);
    assert.equal(await archiveDigest(), originalArchive);

    await page.setViewportSize({ width: 390, height: 844 });
    await byId('tab_customer').click();
    const presentationDraft = await stored('draft');
    const baselineJob = await draft();
    await byId('uxMobileClient').click();
    await assertPresentation();
    await fillJob('area', 155);
    await fillJob('thick', 310);
    assert.equal(await stored('draft'), presentationDraft);
    assert.equal(await stored('settings'), companyRates);
    await byId('clientMode').click();
    await dialog.waitFor();
    const changes = await byId('uxDiff').textContent();
    await fitMobile();
    await dialog.getByRole('button', { name: 'Zpět', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await assertPresentation();
    assert.equal(await byId('job_area').inputValue(), '155');
    await byId('clientMode').click();
    await dialog.getByRole('button', { name: 'Ponechat původní' }).click();
    await byId('customerPanel').waitFor();
    assert.equal(await stored('draft'), presentationDraft);

    await byId('uxMobileClient').click();
    await fillJob('area', 179);
    await page.reload();
    await assertPresentation();
    assert.equal(await byId('job_area').inputValue(), '120');
    assert.equal(await stored('draft'), presentationDraft);
    assert.equal(await stored('settings'), companyRates);

    await fillJob('area', 146);
    await byId('clientMode').click();
    await dialog.getByRole('button', { name: 'Převzít změny' }).click();
    await byId('customerPanel').waitFor();
    assert.deepEqual(await draft(), { ...baselineJob, area: 146 });
    assert.equal(await stored('settings'), companyRates);
    assert.equal(await archiveDigest(), originalArchive);
    await page.reload();
    await byId('uxTop').waitFor();
    assert.equal((await visibleState()).area, 146);
    await fitMobile();
    assert.deepEqual(pageErrors, []);
    assert.match(changes, /Původní nabídka\n120 m².*\n\nVyzkoušená varianta\n155 m² · 310 mm/);
    console.log('Historická nabídka, aktuální sazby a bezpečný návrat z prezentace na 390 px: OK');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
