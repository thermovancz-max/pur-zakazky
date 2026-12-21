'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');

test('annual and monthly results use the same estimate, independent of price and support validation', () => {
  const { document, input } = appHarness();
  const get = id => document.getElementById(id);
  const results = () => get('energyResults').textContent.replace(/\s/g, '');
  input('job_strategy', 1);
  input('job_distance', 50);
  input('job_cover', 'Náročné zakrytí');
  input('job_paidDays', 2);
  get('clientMode').click();
  assert.match(results(), /12915kWh.*Zadejtecenu/);
  input('job_heatingPrice', 4.8);
  assert.match(results(), /61991Kč.*1,3roku.*16měsíců/);
  const price = get('priceSummary').textContent;
  get('monthly').click();
  assert.match(results(), /5166Kč.*1076kWh.*1,3roku/);
  assert.equal(get('monthly').getAttribute('aria-pressed'), 'true');
  assert.equal(get('priceSummary').textContent, price);
  input('job_supportAmount', 999999);
  assert.match(results(), /Zkontrolujtevýšidotace/);
  get('clientMode').click();
  assert.ok(get('uxConfirm').open);
  get('uxConfirm').close('apply');
  assert.match(results(), /Úsporazarok61991Kč/);
});

test('the draft uses the selected supplier and public specification, never the customer record or internal figures', () => {
  const { document, input } = appHarness();
  const get = id => document.getElementById(id);
  input('job_customer', 'Neveřejný zákazník');
  input('job_address', 'Neveřejná adresa');
  input('job_distance', 50);
  input('job_quantityMode', 'cycles');
  input('job_cycleCount', 2500);
  assert.equal(get('clientContact').hidden, true);
  get('clientMode').click();
  const mail = decodeURIComponent(get('contactEmail').getAttribute('href')).replace(/\s/g, '');
  assert.match(mail, /^mailto:.*2500cyklů.*250mm/);
  assert.doesNotMatch(mail, /neveřejn|marž|interní|proviz|Kč|B2C/i);
  get('clientMode').click();
  input('job_supplierProfile', 'CHPB');
  get('clientMode').click();
  assert.equal(get('clientContact').hidden, true);
});

test('changing dimensions cancels a pending direct PDF to avoid stale downloads', async () => {
  const { document, input, window, downloads } = appHarness();
  document.getElementById('clientMode').click();
  const button = document.getElementById('clientPdf');
  let resolve;
  const pending = new Promise(done => { resolve = done; });
  window.makeOfferPdf = () => pending;
  const first = button.onclick();
  await Promise.resolve();
  input('job_area', 88);
  resolve(new Blob(['pdf']));
  await first;
  assert.equal(downloads.length, 0);
  await button.onclick();
  assert.equal(downloads.length, 1);
  assert.equal(button.disabled, false);
});
