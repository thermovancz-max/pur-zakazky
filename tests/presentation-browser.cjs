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
    const activeDraftId = () => stored('activeDraft');
    const storedDraft = (draftId = null) => page.evaluate(id => {
      const selectedId = id || localStorage.getItem(PURStorage.KEYS.activeDraft);
      const record = PURStorage.readDraftRecords(localStorage).find(item => item.id === selectedId);
      if (!record) throw Error('Chybí konkrétní rozpracovaná nabídka ' + selectedId);
      return JSON.stringify(record);
    }, draftId);
    const draft = async () => JSON.parse(await storedDraft()).job;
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

    async function openQuoteRevision() {
      await historical.locator('[data-act^="ux-info-"]').click();
      await page.locator('.offerDetailTools [data-act^="quote-revise-"]').click();
      await byId('calculationPanel').waitFor();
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
    assert.ok(await page.locator('#job_customerIco').isVisible());
    assert.ok(await page.locator('#job_customerAddress').isVisible());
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
    const companyDraftId = await activeDraftId();
    const companyDraft = await storedDraft(companyDraftId);

    await byId('uxOffers').click();
    await historical.locator('[data-act^="ux-info-"]').click();
    await page.keyboard.press('Escape');
    assert.equal(await activeDraftId(), companyDraftId);
    assert.equal(await storedDraft(companyDraftId), companyDraft);
    assert.equal(await stored('settings'), companyRates);
    await openQuoteRevision();
    assert.notEqual(await activeDraftId(), companyDraftId);
    assert.equal(await storedDraft(companyDraftId), companyDraft);
    const revision = await visibleState();
    assert.equal(revision.name, 'Historická nabídka');
    assert.equal(revision.area, 120);
    assert.equal(revision.crewCost, 7108);
    assert.equal(revision.total, historicalTotal);
    assert.equal(await stored('settings'), companyRates);
    assert.equal(await archiveDigest(), originalArchive);

    // Historical rates stay fixed until the user accepts the separate comparison.
    const beforeReprice = await storedDraft();
    await byId('repriceCurrent').click();
    await byId('repriceDialog').waitFor();
    await byId('cancelReprice').click();
    assert.equal(await storedDraft(), beforeReprice);
    assert.deepEqual(await visibleState(), revision);
    await byId('repriceCurrent').click();
    await byId('applyReprice').click();
    await byId('repriceDialog').waitFor({ state: 'hidden' });
    const repriced = await visibleState();
    assert.equal(repriced.crewCost, 12403);
    assert(repriced.total > historicalTotal);
    assert.equal(await storedDraft(companyDraftId), companyDraft);
    assert.equal(await stored('settings'), companyRates);
    assert.equal(await archiveDigest(), originalArchive);

    await page.setViewportSize({ width: 390, height: 844 });
    await byId('tab_customer').click();
    const presentationDraft = await storedDraft();
    const baselineJob = await draft();
    await byId('uxMobileClient').click();
    await assertPresentation();
    await fillJob('area', 155);
    await fillJob('thick', 310);
    assert.equal(await storedDraft(), presentationDraft);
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
    assert.equal(await storedDraft(), presentationDraft);

    await byId('uxMobileClient').click();
    await fillJob('area', 179);
    await page.reload();
    await assertPresentation();
    assert.equal(await byId('job_area').inputValue(), '120');
    assert.equal(await storedDraft(), presentationDraft);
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
    console.log('Historická revize, výslovný přepočet sazeb, samostatné koncepty a návrat z prezentace na 390 px: OK');
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
