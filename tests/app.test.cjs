'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { parseHTML } = require('linkedom');
const { KEYS } = require('../js/storage.js');
const compact = text => parseHTML('<html><body>' + text + '</body></html>').document.body.textContent.replace(/\s/g, '');

function price(app) { return app.read('calculate(j, r).price'); }
function assertWorkspaceTab(app, selected) {
  for (const name of ['calculation', 'customer', 'comparison']) {
    const tab = app.document.getElementById('tab_' + name);
    const panel = app.document.getElementById(name + 'Panel');
    assert.equal(tab.getAttribute('aria-selected'), String(name === selected), name);
    // Native buttons have tabindex 0 without an attribute. Linkedom's numeric
    // getter reports -1 for an explicit zero, so inspect the actual attribute.
    assert.equal(Number(tab.getAttribute('tabindex') ?? 0), name === selected ? 0 : -1, name);
    assert.equal(panel.hidden, name !== selected, name);
  }
}
function canShare(app) {
  app.input('job_customer', 'Testovací zákazník');
  app.input('job_address', 'Jeseník');
  app.input('job_distance', '90');
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('loads the static entry, renders four variants and updates the actual job from input events', () => {
  const app = appHarness();
  assert.equal(app.document.querySelectorAll('.variantCard').length, 4);
  assert.equal(app.document.querySelectorAll('.variantCard.selected').length, 1);
  assert.equal(price(app), 85200);
  assert.ok(compact(app.document.getElementById('priceSummary').textContent).includes('85200Kč'));
  app.input('job_area', '100');
  assert.equal(app.read('j.area'), 100);
  assert.equal(JSON.parse(app.stored.get('pur-kalkulacka-draft-v1')).job.area, 100);
  const firstVariant = app.document.querySelector('button[data-variant]');
  firstVariant.click();
  assert.equal(app.read('calculate(j,r).t'), 210);
  assert.equal(app.document.querySelector('.variantCard.selected h3').textContent, '210 mm');
});

test('mobile price follows area, paid days and the selected variant using the same amount as the full summary', () => {
  const app = appHarness();
  const doc = app.document;
  const quote = doc.getElementById('mobileQuote');
  const link = doc.getElementById('mobileSummaryLink');
  assert.equal(quote.closest('header')?.id, 'workspaceHeader');
  assert.equal(doc.getElementById('mobilePriceLabel').textContent, 'Cena bez DPH');
  assert.equal(link.getAttribute('href'), '#resultSummary');
  assert.equal(link.textContent, 'Cena a čas');
  const target = doc.querySelector(link.getAttribute('href'));
  assert.ok(target.contains(doc.getElementById('priceSummary')));
  assert.ok(target.contains(doc.getElementById('realizationSummary')));
  assert.equal(target.getAttribute('tabindex'), '-1');
  const checkPrice = expected => {
    assert.equal(price(app), expected);
    assert.equal(compact(doc.getElementById('mobilePrice').textContent), expected + 'Kč');
    assert.equal(doc.getElementById('mobilePrice').textContent,
      doc.querySelector('#priceSummary .quotePrice strong').textContent);
    assert.notEqual(quote.dataset.state, 'error');
  };
  checkPrice(85200);
  app.input('job_area', '100');
  checkPrice(73700);
  app.input('job_paidDays', '3');
  checkPrice(81800);
  doc.getElementById('tab_comparison').click();
  doc.querySelector('button[data-variant]').click();
  assert.equal(app.read('calculate(j,r).t'), 210);
  checkPrice(73400);
});

test('mobile summary replaces stale prices with a link to the visible error and recovers when input is corrected', () => {
  const app = appHarness();
  const doc = app.document;
  const quote = doc.getElementById('mobileQuote');
  const mobilePrice = doc.getElementById('mobilePrice');
  const link = doc.getElementById('mobileSummaryLink');
  const alert = doc.getElementById('alert');
  const previousPrice = mobilePrice.textContent;
  app.input('job_area', '');
  assert.equal(quote.dataset.state, 'error');
  assert.equal(mobilePrice.textContent, '—');
  assert.ok(!quote.textContent.includes(previousPrice));
  assert.equal(link.textContent, 'Chyba zadání');
  assert.equal(link.getAttribute('href'), '#alert');
  assert.equal(doc.querySelector(link.getAttribute('href')), alert);
  assert.equal(doc.querySelectorAll('#alert').length, 1);
  assert.equal(alert.getAttribute('role'), 'status');
  assert.equal(alert.getAttribute('tabindex'), '-1');
  assert.equal(alert.closest('[hidden]'), null);
  assert.equal(alert.parentElement, doc.getElementById('workspace'));
  assert.match(alert.textContent, /Plocha a tloušťka musí být kladné/);
  const sections = [...doc.getElementById('workspace').children];
  assert.ok(sections.indexOf(alert) < sections.indexOf(doc.querySelector('.workspaceLayout')),
    'The full error must be reached before the input panels and summary');
  doc.getElementById('tab_customer').click();
  assert.equal(alert.closest('[hidden]'), null);
  assert.equal(mobilePrice.textContent, '—');
  assert.equal(link.getAttribute('href'), '#alert');

  doc.getElementById('tab_calculation').click();
  app.input('job_area', '100');
  assert.equal(alert.hidden, true);
  assert.notEqual(quote.dataset.state, 'error');
  assert.equal(compact(mobilePrice.textContent), '73700Kč');
  assert.equal(mobilePrice.textContent, doc.querySelector('#priceSummary .quotePrice strong').textContent);
  assert.equal(link.textContent, 'Cena a čas');
  assert.equal(link.getAttribute('href'), '#resultSummary');

  app.input('job_paidDays', '1');
  assert.equal(alert.hidden, false);
  assert.match(alert.textContent, /Dny v ceně jsou nižší/);
  assert.notEqual(quote.dataset.state, 'error', 'A warning does not invalidate the quoted price');
  assert.equal(compact(mobilePrice.textContent), '65600Kč');
  assert.equal(link.getAttribute('href'), '#resultSummary');
});

test('Ctrl+P builds fresh values, invalid input never prints an old offer', () => {
  const app = appHarness();
  app.window.print();
  assert.ok(compact(app.printed.at(-1)).includes('85200'));
  app.input('job_area', '100');
  const newPrice = price(app);
  app.window.print();
  assert.ok(compact(app.printed.at(-1)).includes(String(newPrice)));
  assert.ok(!compact(app.printed.at(-1)).includes('85200'));
  app.input('job_area', '');
  assert.equal(app.document.getElementById('printBtn').disabled, true);
  app.window.print();
  assert.match(app.printed.at(-1), /Nabídku nelze vytisknout/);
  assert.ok(!compact(app.printed.at(-1)).includes(String(newPrice)));
});

test('main realization summary separates normative time, reservation and editable costed days', () => {
  const app = appHarness();
  const summary = app.document.getElementById('realizationSummary');
  const values = () => [...summary.querySelectorAll('.metric strong')].map(element => compact(element.textContent));
  assert.equal(summary.closest('main')?.id, 'workspace');
  assert.equal(app.document.getElementById('settingsOverlay').hidden, true);
  assert.equal(app.document.querySelectorAll('#job_paidDays').length, 1);
  assert.equal(app.document.getElementById('job_paidDays').closest('section'), summary);
  assert.deepEqual(values(), ['11,2h', '2dny']);
  assert.ok(compact(summary.textContent).includes('1,4dnepři8h/den'));
  assert.equal(compact(app.document.getElementById('job_paidDays_help').textContent), 'Stroj,OOPPacesty');

  const paidDaysInput = app.document.getElementById('job_paidDays');
  const crewInput = app.document.getElementById('job_crew');
  assert.equal(crewInput.value, '2');
  app.input('job_paidDays', '3');
  assert.equal(app.document.getElementById('job_paidDays'), paidDaysInput);
  assert.equal(app.document.getElementById('job_crew'), crewInput);
  assert.deepEqual(values(), ['11,2h', '2dny']);
  assert.equal(compact(app.document.getElementById('job_paidDays_help').textContent), 'Stroj,OOPPacesty');
  assert.equal(JSON.parse(app.stored.get(KEYS.draft)).job.paidDays, 3);
  assert.equal(price(app), 93240);
  app.input('job_paidDays', '');
  assert.deepEqual(values(), ['11,2h', '2dny']);
  assert.equal(app.read('j.paidDays'), null);
  assert.equal(price(app), 85200);
  assert.equal(compact(app.document.getElementById('job_paidDays_help').textContent), 'Stroj,OOPPacesty');

  app.input('rates_hours', '6');
  assert.deepEqual(values(), ['8,4h', '2dny']);
  assert.equal(compact(app.document.getElementById('job_paidDays_help').textContent), 'Stroj,OOPPacesty');
  assert.equal(price(app), 85200);
  app.input('rates_hours', '8');
  app.document.querySelector('button[data-variant]').click();
  assert.deepEqual(values(), ['9,5h', '2dny']);
  assert.equal(price(app), 75120);
});

test('unavailable performance clears work-time estimates and manual performance restores them', () => {
  const app = appHarness();
  const summary = app.document.getElementById('realizationSummary');
  const values = () => [...summary.querySelectorAll('.metric strong')].map(element => compact(element.textContent));
  app.input('job_crew', '3');
  assert.deepEqual(values(), ['—', '—']);
  assert.equal(app.document.getElementById('job_crew').value, '3');
  assert.ok(!compact(summary.textContent).includes('11,2h'));
  assert.ok(!compact(summary.textContent).includes('16h'));
  assert.match(summary.textContent, /Doplňte platné zadání/);
  app.input('job_performance', 'Ruční výkon');
  app.input('job_manualPerf', '100');
  assert.deepEqual(values(), ['9,6h', '2dny']);
  app.read('openPreview()');
  assert.doesNotMatch(app.document.getElementById('previewContent').textContent,
    /Normový odhad práce|Rezervace posádky|Dny zahrnuté do ceny|Práce v ceně/);
});

test('compact workspace separates calculation, customer and comparison while keeping manual route controls folded', () => {
  const app = appHarness();
  const doc = app.document;
  assert.ok(doc.querySelector('.resultSummary #priceSummary'));
  assert.ok(doc.querySelector('.resultSummary #realizationSummary'));
  assert.ok(doc.querySelector('.resultSummary #pricingControls #job_strategy'));
  assert.ok(doc.querySelector('#calculationPanel #routeSection #job_address'));
  assert.ok(doc.querySelector('#calculationPanel #routeSection #job_distance'));
  assert.ok(doc.querySelector('#jobForm .technicalSection #job_area'));
  assert.equal(doc.querySelector('#jobForm #job_customer'), null);
  assert.ok(doc.querySelector('#customerPanel #customerForm #job_customer'));
  assert.ok(doc.querySelector('#customerPanel #offerOptions #job_offerFormat'));
  assert.ok(doc.querySelector('#comparisonPanel #variantCards'));
  assert.ok(doc.querySelector('details.routeDetails #logisticsControls #job_logisticsMode'));
  for (const selector of ['.routeDetails', '.summaryHelp']) {
    assert.equal(doc.querySelector(selector).hasAttribute('open'), false);
  }
  assertWorkspaceTab(app, 'calculation');
  assert.equal(doc.querySelectorAll('#job_address').length, 1);
  assert.equal(doc.querySelectorAll('#job_crew').length, 1);
  assert.equal(doc.getElementById('wrap_job_trips').hidden, true);
  assert.equal(doc.getElementById('wrap_job_nights').hidden, true);
  assert.match(doc.getElementById('routeStatus').textContent, /ručně/i);
});

test('switching workspace tabs preserves edited values, input nodes and the saved offer', () => {
  const app = appHarness();
  const doc = app.document;
  app.input('job_area', '175.5');
  app.input('job_paidDays', '3');
  doc.getElementById('tab_customer').click();
  assertWorkspaceTab(app, 'customer');
  app.input('job_customer', 'Rozepsaný zákazník');
  app.input('job_number', 'CN-123');
  app.input('job_offerFormat', 'detailed');
  app.input('job_includeAlternatives', true);
  const inputs = ['job_area', 'job_paidDays', 'job_customer', 'job_number', 'job_offerFormat', 'job_includeAlternatives']
    .map(id => ({ id, element: doc.getElementById(id) }));
  const currentState = app.read('JSON.stringify(state)');
  const storedState = new Map(app.stored);
  const currentPrice = price(app);
  const mobilePrice = doc.getElementById('mobilePrice');
  const mobilePriceText = mobilePrice.textContent;
  let inputEvents = 0;
  let writes = 0;
  doc.addEventListener('input', () => { inputEvents += 1; });
  const setItem = app.localStorage.setItem;
  app.localStorage.setItem = (key, value) => { writes += 1; setItem(key, value); };
  for (const name of ['comparison', 'calculation', 'customer', 'calculation']) {
    doc.getElementById('tab_' + name).click();
    assertWorkspaceTab(app, name);
    for (const { id, element } of inputs) {
      assert.equal(doc.getElementById(id), element, id);
      assert.equal(doc.querySelectorAll('#' + id).length, 1, id);
    }
    assert.equal(app.read('JSON.stringify(state)'), currentState);
    assert.deepEqual(app.stored, storedState);
    assert.equal(price(app), currentPrice);
    assert.equal(doc.getElementById('mobilePrice'), mobilePrice);
    assert.equal(mobilePrice.textContent, mobilePriceText);
  }
  assert.equal(inputEvents, 0, 'Switching panels must not redispatch input events');
  assert.equal(writes, 0, 'Switching panels must not rewrite the saved offer');
  assert.equal(doc.getElementById('job_area').value, '175.5');
  assert.equal(doc.getElementById('job_paidDays').value, '3');
  assert.equal(doc.getElementById('job_customer').value, 'Rozepsaný zákazník');
  assert.equal(doc.getElementById('job_number').value, 'CN-123');
  assert.equal(doc.getElementById('job_offerFormat').value, 'detailed');
  assert.equal(doc.getElementById('job_includeAlternatives').checked, true);
});

test('workspace tabs move focus with arrows and Home/End while maintaining accessible selection', () => {
  const app = appHarness();
  const doc = app.document;
  const tabs = Object.fromEntries(['calculation', 'customer', 'comparison']
    .map(name => [name, doc.getElementById('tab_' + name)]));
  let focused;
  assert.equal(doc.getElementById('workspaceTabs').getAttribute('role'), 'tablist');
  assert.deepEqual(Array.from(doc.querySelectorAll('#workspaceTabs button'), tab => tab.textContent),
    ['Kalkulace', 'Zákazník', 'Varianty']);
  for (const [name, tab] of Object.entries(tabs)) {
    tab.addEventListener('focus', () => { focused = name; });
    assert.equal(tab.getAttribute('role'), 'tab');
    const panel = doc.getElementById(tab.getAttribute('aria-controls'));
    assert.equal(panel.getAttribute('role'), 'tabpanel');
    assert.equal(panel.getAttribute('aria-labelledby'), tab.id);
  }
  tabs.calculation.focus();
  assert.equal(focused, 'calculation');
  assertWorkspaceTab(app, 'calculation');
  for (const [from, key, destination] of [
    ['calculation', 'ArrowRight', 'customer'],
    ['customer', 'ArrowRight', 'comparison'],
    ['comparison', 'ArrowRight', 'calculation'],
    ['calculation', 'ArrowLeft', 'comparison'],
    ['comparison', 'ArrowLeft', 'customer'],
    ['customer', 'Home', 'calculation'],
    ['calculation', 'End', 'comparison'],
    ['comparison', 'ArrowLeft', 'customer'],
  ]) {
    const event = Object.assign(new app.dom.Event('keydown', { bubbles: true, cancelable: true }), { key });
    tabs[from].dispatchEvent(event);
    assert.equal(event.defaultPrevented, true, key);
    assert.equal(focused, destination, key);
    assertWorkspaceTab(app, destination);
  }
  const leaveTabs = Object.assign(new app.dom.Event('keydown', { bubbles: true, cancelable: true }), { key: 'Tab' });
  tabs.customer.dispatchEvent(leaveTabs);
  assert.equal(leaveTabs.defaultPrevented, false);
  assertWorkspaceTab(app, 'customer');
});

test('customer tab keeps the price but leaves the shared work controls on calculation and comparison', () => {
  const app = appHarness();
  const doc = app.document;
  const sidebar = doc.querySelector('.workspaceLayout > aside.resultSummary');
  assert.ok(sidebar);
  app.input('job_paidDays', '3');
  for (const name of ['customer', 'comparison', 'calculation']) {
    doc.getElementById('tab_' + name).click();
    assertWorkspaceTab(app, name);
    for (const id of ['priceSummary', 'job_strategy', 'job_vat', 'printBtn']) {
      const element = doc.getElementById(id);
      assert.equal(element.closest('.resultSummary'), sidebar, id);
      assert.equal(element.closest('.workspaceTabPanel'), null, id);
      assert.equal(element.closest('[hidden]'), null, id);
    }
    for (const id of ['realizationSummary', 'job_paidDays', 'job_crew', 'workHelp']) {
      assert.equal(Boolean(doc.getElementById(id).closest('[hidden]')), name === 'customer', id);
    }
    assert.equal(doc.getElementById('mobileSummaryLink').textContent, name === 'customer' ? 'Nabídka' : 'Cena a čas');
    assert.equal(doc.getElementById('job_paidDays').value, '3');
    assert.equal(price(app), 93240);
    assert.ok(compact(doc.getElementById('priceSummary').textContent).includes('93240Kč'));
    assert.equal(compact(doc.getElementById('job_paidDays_help').textContent), 'Stroj,OOPPacesty');
  }
  app.input('job_paidDays', '');
  assert.equal(price(app), 85200);
});

test('changing days, distance and the settings threshold updates automatic trips and nights', () => {
  const app = appHarness();
  const result = () => app.read('calculate(j,r)');
  const summary = app.document.getElementById('logisticsSummary');
  const values = () => [...summary.querySelectorAll('.logisticsMetric strong')].map(element => compact(element.textContent));
  app.input('job_paidDays', '3');
  app.input('job_distance', '100');
  assert.equal(result().trips, 3);
  assert.equal(result().nights, 0);
  assert.equal(result().km, 600);
  assert.deepEqual(values(), ['Dennídojezd', '3×', 'Beznoclehu']);
  assert.equal(compact(summary.querySelector('small').textContent), '600kmcelkem');
  app.input('job_distance', '100.001');
  assert.equal(result().trips, 1);
  assert.equal(result().nights, 2);
  assert.equal(result().km, 200.002);
  assert.deepEqual(values(), ['Snoclehem', '1×', '2noci']);
  assert.equal(compact(summary.querySelector('small').textContent), '200,002kmcelkem');
  app.input('rates_overnightThresholdKm', '150');
  assert.equal(result().trips, 3);
  assert.equal(result().nights, 0);
  app.input('rates_overnightThresholdKm', '100');
  app.input('job_paidDays', '1');
  assert.equal(result().trips, 1);
  assert.equal(result().nights, 0);
  assert.deepEqual(values(), ['Jednodennídojezd', '1×', 'Beznoclehu']);
});

test('manual exception starts from current automatic values and a migrated offer opts in explicitly', () => {
  const app = appHarness();
  app.input('job_paidDays', '3');
  app.input('job_distance', '150');
  const previous = price(app);
  app.input('job_logisticsMode', 'manual');
  assert.equal(app.read('j.trips'), 1);
  assert.equal(app.read('j.nights'), 2);
  assert.equal(price(app), previous);
  assert.equal(app.document.getElementById('job_nights').value, '2');
  assert.equal(app.document.getElementById('wrap_job_nights').hidden, false);
  app.input('job_nights', '0');
  assert.ok(price(app) < previous);
  app.document.getElementById('enableAutoLogistics').click();
  assert.equal(price(app), previous);
  assert.equal(app.document.getElementById('job_logisticsMode').value, 'auto');

  const legacy = appHarness({ [KEYS.draft]: JSON.stringify({ version: 1, job: { area: 120, distance: 90, trips: 1, nights: 0 } }) });
  assert.equal(price(legacy), 80520);
  assert.equal(legacy.document.getElementById('enableAutoLogistics').hidden, false);
  legacy.document.getElementById('enableAutoLogistics').click();
  assert.equal(price(legacy), 85200);
  assert.equal(legacy.document.getElementById('enableAutoLogistics').hidden, true);
});

test('Mapy controls connect route distance to pricing and keep the key outside backup and offer', async () => {
  const key = 'fixture-map-key-not-a-real-credential';
  const requests = [];
  const place = (name, lon, lat) => ({ name, label: 'Město', type: 'regional.municipality',
    position: { lon, lat }, location: 'Česko' });
  const app = appHarness({}, { fetch: async (url, options) => {
    const parsed = new URL(url);
    requests.push({ url: parsed, options });
    const data = parsed.pathname.endsWith('/geocode')
      ? { items: [parsed.searchParams.get('query') === 'Jeseník'
        ? place('Jeseník', 17.2046, 50.2294) : place('Olomouc', 17.25, 49.59)] }
      : { length: 100001, duration: 5400, routePoints: [] };
    return { ok: true, status: 200, json: async () => data };
  } });
  app.input('mapyApiKey', key);
  app.document.getElementById('saveMapyKey').click();
  assert.equal(app.document.getElementById('mapyApiKey').value, '');
  app.input('job_address', 'Olomouc');
  assert.equal(app.read('j.distance'), null);
  assert.equal(app.document.getElementById('printBtn').disabled, true);
  app.input('job_paidDays', '3');
  await app.read('routing.requestRoute()');
  assert.equal(requests.length, 3);
  assert.equal(app.read('j.distance'), 100.001);
  assert.equal(app.read('j.distanceSource'), 'mapy');
  assert.equal(app.read('calculate(j,r).nights'), 2);
  assert.equal(app.document.getElementById('printBtn').disabled, false);
  assert.match(app.document.getElementById('routeStatus').textContent, /Olomouc/);
  for (const request of requests) {
    assert.ok(!request.url.href.includes(key));
    assert.equal(request.options.headers['X-MAPY-API-KEY'], key);
  }
  assert.ok(!app.read('PURStorage.exportBackup(state)').includes(key));
  app.read('openPreview()');
  assert.ok(!app.document.getElementById('previewContent').textContent.includes(key));
  assert.ok(!JSON.stringify(app.read('previewModel')).includes(key));
  app.read('closePreview()');
  app.input('job_address', 'Jiné místo');
  assert.equal(app.read('j.distance'), null);
  assert.equal(app.document.getElementById('job_distance').value, '');
  app.window.print();
  assert.match(app.printed.at(-1), /Nabídku nelze vytisknout/);
  app.input('job_distance', '80');
  assert.equal(app.read('j.distanceSource'), 'manual');
  assert.equal(app.read('calculate(j,r).trips'), 3);
});

test('visible preview and PDF use the same frozen model while native print after closing uses new data', async () => {
  const app = appHarness();
  canShare(app);
  let captured;
  app.window.makeOfferPdf = async model => { captured = model; return new Blob(['%PDF'], { type: 'application/pdf' }); };
  app.read('openPreview()');
  await settle();
  assert.ok(captured);
  assert.equal(captured, app.read('previewModel'));
  assert.equal(Object.isFrozen(captured), true);
  const displayed = app.document.getElementById('previewContent').innerHTML;
  app.read('j.area = 100; render()');
  app.document.getElementById('doPrint').click();
  assert.equal(app.printed.at(-1), displayed);
  app.read('closePreview()');
  app.window.print();
  assert.notEqual(app.printed.at(-1), displayed);
});

test('new offer returns to calculation, retains company settings and forgets the previous customer', () => {
  const app = appHarness();
  app.input('rates_supplier', 'Zachovaný dodavatel');
  app.input('rates_crewCost', '7312');
  app.input('rates_offerTerms', 'Vlastní podmínky.');
  app.input('job_customer', 'Původní zákazník');
  app.input('job_number', 'CN-123');
  app.document.getElementById('tab_comparison').click();
  assertWorkspaceTab(app, 'comparison');
  app.document.getElementById('newOfferBtn').click();
  assertWorkspaceTab(app, 'calculation');
  assert.equal(app.read('r.supplier'), 'Zachovaný dodavatel');
  assert.equal(app.read('r.crewCost'), 7312);
  assert.equal(app.read('r.offerTerms'), 'Vlastní podmínky.');
  assert.ok(!app.read('j.customer'));
  assert.equal(app.read('j.number'), 'N0002');
  assert.equal(app.read('j.date'), app.read('today()'));
});

test('sharing cancellation does not download and unsupported sharing downloads the prepared PDF', async () => {
  const app = appHarness();
  canShare(app);
  app.read('openPreview()');
  await settle();
  app.context.navigator.canShare = () => true;
  app.context.navigator.share = async () => { const error = new Error('cancel'); error.name = 'AbortError'; throw error; };
  await app.read('sharePreview()');
  assert.equal(app.downloads.length, 0);
  app.context.navigator.canShare = () => false;
  await app.read('sharePreview()');
  assert.equal(app.downloads.length, 1);
  assert.equal(app.downloads[0].type, 'application/pdf');
  assert.match(app.downloads[0].name, /^cenova-nabidka-PUR.*\.pdf$/);
});

test('storage errors remain visible outside settings and empty foil coefficient blocks pricing', () => {
  const app = appHarness();
  app.localStorage.setItem = () => { throw new Error('quota'); };
  app.input('job_customer', 'Neuložený zákazník');
  assert.equal(app.document.getElementById('storageWarning').hidden, false);
  const coefficient = app.document.querySelector('[data-table="covers"][data-row="0"][data-col="2"]');
  coefficient.value = '';
  coefficient.dispatchEvent(new app.dom.Event('input', { bubbles: true }));
  assert.equal(app.document.getElementById('printBtn').disabled, true);
  app.input('job_foil', '0');
  assert.equal(app.document.getElementById('printBtn').disabled, false);
});

test('importing an email enquiry never stores its body as customer contact data or exports it to PDF', () => {
  const enquiry = 'Poptávka: původní text zákazníka\nZdroj: gmail:source-1';
  const app = appHarness({}, {
    confirm: () => true,
    beforeScripts({ context, document }) {
      document.documentElement.setAttribute('data-protected', '');
      context.sessionStorage = {
        getItem: () => JSON.stringify({ from: 'klient@example.cz', subject: 'Střecha', text: enquiry, key: 'gmail:source-1' }),
        removeItem() {},
      };
    },
  });
  assert.equal(app.read('j.customerContactNote'), '');
  assert.doesNotMatch(JSON.stringify(app.read('currentOffer()')), /Poptávka|gmail:source-1|původní text zákazníka/);
});

test('accepting an app update saves the current draft before activation; quota failure keeps the page', async () => {
  const { calls, workerEvents, options } = updatePlatform();
  const app = appHarness({}, options);
  for (const handler of app.handlers.load) await handler();
  assert.equal(app.document.getElementById('updateNotice').hidden, false);
  const save = app.localStorage.setItem;
  app.localStorage.setItem = () => { throw new Error('quota'); };
  app.input('job_number', 'Rozepsaná nabídka');
  app.document.getElementById('updateApp').click();
  assert.equal(calls.activations, 0);
  app.localStorage.setItem = save;
  app.document.getElementById('updateApp').click();
  assert.equal(calls.activations, 1);
  assert.equal(JSON.parse(app.stored.get('pur-kalkulacka-draft-v1')).job.number, 'Rozepsaná nabídka');
  workerEvents.controllerchange();
  assert.equal(calls.reloads, 1);
});

test('missing VAT allows a preview with a clear notice but never printing a monetary offer', () => {
  const app = appHarness();
  app.input('job_vat', 'Vyberte režim');
  app.read('openPreview()');
  assert.equal(app.document.getElementById('previewOverlay').hidden, false);
  assert.match(app.document.getElementById('previewMissing').textContent, /DPH/);
  assert.equal(app.document.getElementById('doPrint').disabled, true);
  assert.equal(app.document.getElementById('shareOfferBtn').disabled, true);
  app.window.print();
  assert.match(app.printed.at(-1), /Nabídku nelze vytisknout/);
});

test('a rejected imported logo is explained in preview without blocking a valid offer', async () => {
  const app = appHarness();
  canShare(app);
  app.read('r.logo = "data:image/png;base64,iVBORw0KGgo="; openPreview()');
  await settle();
  assert.equal(app.read('previewModel.logo'), '');
  assert.match(app.document.getElementById('previewMissing').textContent, /logo/i);
  assert.equal(app.document.getElementById('doPrint').disabled, false);
  assert.equal(app.document.getElementById('shareOfferBtn').disabled, false);
});

test('PDF logo recovery warning stays visible during download', async () => {
  const app = appHarness();
  canShare(app);
  app.window.makeOfferPdf = async (_model, onWarning) => {
    onWarning('PDF bylo vytvořeno bez poškozeného loga.');
    return new Blob(['%PDF'], { type: 'application/pdf' });
  };
  app.read('openPreview()');
  await settle();
  assert.match(app.document.getElementById('shareStatus').textContent, /bez poškozeného loga/);
  await app.read('sharePreview()');
  assert.equal(app.downloads.length, 1);
  assert.match(app.document.getElementById('shareStatus').textContent, /bez poškozeného loga/);
});

test('fractional thickness agrees across the selection controls, headline and offer', () => {
  const app = appHarness();
  app.input('job_thick', '250.5');
  const minus = app.document.querySelector('button[data-variant]');
  assert.match(minus.textContent, /210,5 mm/);
  minus.click();
  for (const selector of ['.variantCard.selected h3', '#jobSpec', '#priceSummary h2']) {
    assert.match(app.document.querySelector(selector).textContent, /210,5 mm/);
  }
  app.document.getElementById('printBtn').click();
  assert.match(app.document.getElementById('previewContent').textContent, /210,5\smm/);
});

test('advanced thickness selection rejects unavailable variants and permits recovery when the current one becomes invalid', () => {
  const app = appHarness();
  const doc = app.document;
  const minus = 'O 40 mm méně';
  const select = doc.getElementById('job_thickVariant');
  const minusOption = Array.from(select.options).find(option => option.value === minus);
  app.input('job_thick', '120');
  assert.ok(minusOption.disabled);
  assert.ok(doc.querySelector('button[data-variant]').disabled);
  app.input('job_thickVariant', minus);
  assert.equal(app.read('j.thickVariant'), 'Zadaná');
  assert.equal(select.value, 'Zadaná');
  assert.equal(doc.getElementById('printBtn').disabled, false);

  app.input('job_thick', '250');
  assert.equal(minusOption.disabled, false);
  app.input('job_thickVariant', minus);
  assert.equal(app.read('j.thickVariant'), minus);
  app.input('job_thick', '120');
  assert.ok(minusOption.disabled);
  assert.equal(select.value, minus);
  assert.equal(app.read('j.thickVariant'), minus);
  assert.ok(doc.getElementById('printBtn').disabled);
  assert.equal(doc.getElementById('alert').hidden, false);
  app.input('job_thickVariant', 'Zadaná');
  assert.equal(app.read('j.thickVariant'), 'Zadaná');
  assert.equal(doc.getElementById('printBtn').disabled, false);
});

function updatePlatform() {
  const workerEvents = {};
  const calls = { activations: 0, reloads: 0 };
  const registration = {
    waiting: { postMessage(message) { assert.equal(message.type, 'SKIP_WAITING'); calls.activations += 1; } },
    addEventListener() {},
  };
  const serviceWorker = {
    controller: {},
    addEventListener(type, handler) { workerEvents[type] = handler; },
    async register() { return registration; },
  };
  return { calls, workerEvents, options: { secure: true, navigator: { serviceWorker }, reload: () => { calls.reloads += 1; } } };
}

for (const [bad, raw] of [['drafts', '{"broken'], ['settings', '{"version":2,"rates":{"crewCost":12345}}']]) {
  test('preserves the healthy sibling and protects unreadable ' + bad + ' through autosaves and updates', async () => {
    const seed = appHarness();
    seed.input('rates_supplier', 'Uložený dodavatel');
    seed.input('job_customer', 'Uložený zákazník');
    seed.stored.set(KEYS[bad], raw);
    seed.stored.set(KEYS.legacy, 'původní uložené údaje');
    const platform = updatePlatform();
    let confirmed = false;
    const app = appHarness({}, { stored: seed.stored, ...platform.options, confirm: () => confirmed });
    const doc = app.document;
    assert.equal(app.read(bad === 'drafts' ? 'r.supplier' : 'j.customer'), bad === 'drafts' ? 'Uložený dodavatel' : 'Uložený zákazník');
    doc.getElementById('settingsBtn').click();
    doc.getElementById('closeSettings').click();
    assert.equal(app.read('save()'), true, 'untouched fallback can safely reload');
    const healthyInput = bad === 'drafts' ? 'rates_supplier' : 'job_customer';
    const healthy = bad === 'drafts' ? 'settings' : 'draft';
    app.input(healthyInput, 'Uložená změna');
    assert.ok(app.stored.get(KEYS[healthy]).includes('Uložená změna'));
    const unsavedInput = bad === 'drafts' ? 'job_customer' : 'rates_supplier';
    app.input(unsavedInput, 'Úprava jen v této kartě');
    assert.equal(app.stored.get(KEYS[bad]), raw);
    for (const handler of app.handlers.load) await handler();
    doc.getElementById('updateApp').click();
    assert.equal(platform.calls.activations, 0);
    platform.workerEvents.controllerchange();
    doc.getElementById('updateApp').click();
    assert.equal(platform.calls.reloads, 0);
    assert.equal(app.stored.get(KEYS[bad]), raw);
    assert.equal(doc.getElementById('storageWarning').hidden, false);
    assert.match(doc.getElementById('storageMessage').textContent, /zálohu/);
    app.read('exportBackup()');
    assert.match(await app.downloads.at(-1).text(), /Úprava jen v této kartě/);
    doc.getElementById('printBtn').click();
    assert.match(doc.getElementById('previewContent').textContent, /Úprava jen v této kartě/);
    doc.getElementById('closePreview').click();
    if (bad === 'drafts') {
      const input = doc.getElementById('importBackup');
      input.files = [app.downloads.at(-1)];
      await app.read('restoreBackup({ target: $("importBackup") })');
      assert.equal(app.stored.get(KEYS[bad]), raw);
      confirmed = true;
      await app.read('restoreBackup({ target: $("importBackup") })');
      assert.equal(JSON.parse(app.stored.get(KEYS.draft)).job.customer, 'Úprava jen v této kartě');
    } else {
      doc.getElementById('reset').click();
      assert.equal(app.stored.get(KEYS[bad]), raw);
      confirmed = true;
      doc.getElementById('reset').click();
      assert.equal(JSON.parse(app.stored.get(KEYS.settings)).version, 1);
    }
    assert.equal(doc.getElementById('storageWarning').hidden, true);
    assert.equal(app.stored.get(KEYS.legacy), 'původní uložené údaje');
  });
}

test('two app contexts preserve newer rates and customer when the stale tab closes settings or accepts an update', async () => {
  const newer = appHarness();
  const platform = updatePlatform();
  const stale = appHarness({}, { stored: newer.stored, ...platform.options });
  newer.input('rates_crewCost', '10101');
  newer.input('job_customer', 'Aktuální zákazník');
  const persisted = new Map(newer.stored);
  const doc = stale.document;
  doc.getElementById('settingsBtn').click();
  doc.getElementById('closeSettings').click();
  assert.deepEqual(newer.stored, persisted);
  for (const handler of stale.handlers.load) await handler();
  platform.workerEvents.controllerchange();
  doc.getElementById('updateApp').click();
  assert.equal(platform.calls.reloads, 1);
  assert.deepEqual(newer.stored, persisted);
});

test('a stale edited tab retains exportable local changes, blocks update and offers an explicit reload', async () => {
  const newer = appHarness();
  const platform = updatePlatform();
  let discard = false, appConfirmations = 0, browserConfirmations = 0;
  const stale = appHarness({}, { stored: newer.stored, ...platform.options,
    confirm: () => { appConfirmations++; return discard; },
    // Model the browser boundary: reload runs beforeunload and the user may cancel.
    reload() {
      const event = { defaultPrevented: false, returnValue: undefined,
        preventDefault() { this.defaultPrevented = true; } };
      for (const handler of stale.handlers.beforeunload || []) handler(event);
      if (event.defaultPrevented) {
        browserConfirmations++;
        assert.equal(event.returnValue, '');
        if (!discard) return;
      }
      platform.options.reload();
    },
  });
  const doc = stale.document;
  for (const handler of stale.handlers.load) await handler();
  newer.input('job_customer', 'Novější zákazník');
  newer.input('rates_crewCost', '10101');
  const persisted = new Map(newer.stored);
  stale.input('job_customer', 'Místní zákazník');
  stale.input('rates_crewCost', '7812');
  doc.getElementById('updateApp').click();
  assert.equal(platform.calls.activations, 0);
  platform.workerEvents.controllerchange();
  doc.getElementById('updateApp').click();
  assert.equal(platform.calls.reloads, 0);
  assert.deepEqual(newer.stored, persisted);
  assert.match(doc.getElementById('storageMessage').textContent, /jiná karta.*zálohu/);
  stale.read('exportBackup()');
  const backup = JSON.parse(await stale.downloads.at(-1).text());
  assert.equal(backup.state.job.customer, 'Místní zákazník');
  assert.equal(backup.state.rates.crewCost, 7812);
  const reload = doc.getElementById('reloadStored');
  assert.equal(reload.hidden, false);
  reload.click();
  assert.equal(platform.calls.reloads, 0);
  discard = true;
  reload.click();
  assert.equal(platform.calls.reloads, 1);
  assert.equal(browserConfirmations, 2, 'one browser confirmation for each explicit attempt');
  assert.equal(appConfirmations, 0, 'there is no duplicate application confirmation');
  assert.deepEqual(newer.stored, persisted);
});
