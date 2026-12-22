'use strict';
const { test: nodeTest } = require('node:test');
const test = (name, fn) => nodeTest(name, { timeout: 15000 }, fn);
const assert = require('node:assert/strict');
const { appHarness } = require('./helpers/app-harness.cjs');
const { KEYS } = require('../js/storage.js');
const calculator = require('../js/calculator.js');
const offers = require('../js/offers.js');
const storage = require('../js/storage.js');
const price = app => app.read('calculate(j,r).price');
function identity(app, number = 'N-2026-041') {
  app.input('job_customer', 'Alena Novotná');
  app.input('job_number', number);
  app.input('job_address', 'Jeseník');
  app.input('job_distance', '90');
}
async function issue(app) {
  await app.read('$("saveJob").onclick()');
  return app.read('PURStorage.readArchive(storage)[0]');
}

test('incomplete drafts autosave while fixed versions explain each missing identity field and link to it', async () => {
  const app = appHarness();
  app.input('job_area', '145');
  const doc = app.document;
  assert.equal(app.read('state.job.area'), 145);
  assert.equal(doc.getElementById('saveJob').disabled, true);
  assert.equal(app.read('j.number'), 'N0001');
  assert.doesNotMatch(doc.getElementById('saveRequirements').textContent, /číslo nabídky/);
  assert.match(doc.getElementById('saveRequirements').textContent, /zákazníka/);
  assert.match(doc.getElementById('saveRequirements').textContent, /místo realizace/);
  let focused = false;
  doc.getElementById('job_customer').addEventListener('focus', () => { focused = true; });
  doc.querySelector('#saveRequirements [data-focus-field="job_customer"]').click();
  assert.equal(doc.getElementById('customerPanel').hidden, false);
  assert.equal(focused, true);
  await app.read('$("saveJob").onclick()');
  assert.equal(app.read('PURStorage.readArchive(storage).length'), 0);
  identity(app);
  assert.equal(doc.getElementById('saveJob').disabled, false);
  assert.match(doc.getElementById('editorReference').textContent, /N-2026-041/);
  assert.equal(doc.getElementById('editorCustomer').textContent, 'Alena Novotná');
  assert.equal(doc.getElementById('job_customerIco').closest('details'), null);
  app.input('customerWorksite', 'Brno');
  assert.equal(doc.getElementById('job_address').value, 'Brno');
  app.input('job_address', 'Olomouc');
  assert.equal(doc.getElementById('customerWorksite').value, 'Olomouc');
});

test('new offer keeps the previous draft and opening it restores its customer and calculation', async () => {
  const app = appHarness();
  identity(app);
  app.input('job_area', '145');
  const id = app.read('state.draftMeta.id');
  const amount = price(app);
  assert.equal(await app.window.purDrafts.create(), true);
  assert.notEqual(app.read('state.draftMeta.id'), id);
  assert.ok(!app.read('j.customer'));
  assert.equal(app.read('PURStorage.listDrafts(storage).length'), 2);
  assert.equal(await app.window.purDrafts.open(id), true);
  assert.equal(app.read('j.customer'), 'Alena Novotná');
  assert.equal(app.read('j.area'), 145);
  assert.equal(price(app), amount);
});

test('revising a saved offer preserves its rates until explicit repricing, without changing company settings or history', async () => {
  const app = appHarness();
  identity(app);
  const originalPrice = price(app);
  const record = await issue(app);
  assert.ok(record?.id);
  assert.equal(record.revision, 1);
  const originalRates = record.state.rates.crewCost;
  app.input('rates_crewCost', '11000');
  assert.equal(price(app), originalPrice, 'a version-linked draft keeps its old rates');
  assert.equal(app.read('PURStorage.readSettings(storage,DEFAULT).crewCost'), 11000);
  assert.equal(await app.window.purDrafts.newRevision(record), true);
  assert.equal(price(app), originalPrice);
  assert.equal(app.read('r.crewCost'), originalRates);
  assert.equal(app.read('PURStorage.readSettings(storage,DEFAULT).crewCost'), 11000);
  assert.equal(app.read('previewReprice()'), true);
  assert.equal(price(app), originalPrice, 'the comparison alone does not apply the new rates');
  assert.match(app.document.getElementById('repriceComparison').textContent, /Nynější cena bez DPH/);
  assert.equal(app.read('applyCurrentRates()'), true);
  assert.equal(app.read('r.crewCost'), 11000);
  assert.notEqual(price(app), originalPrice);
  assert.equal(app.read('PURStorage.readArchive(storage)[0].state.rates.crewCost'), originalRates);
  const next = await issue(app);
  assert.equal(next.seriesId, record.seriesId);
  assert.equal(next.revision, 2);
  assert.equal(next.baseQuoteId, record.id);
  assert.equal(app.read('PURStorage.readArchive(storage).length'), 2);
});

test('duplicate for another customer clears identity and starts a distinct offer series', async () => {
  const app = appHarness();
  identity(app);
  app.input('job_area', '160');
  app.input('job_customerEmail', 'alena@example.test');
  const record = await issue(app);
  assert.equal(await app.window.purDrafts.duplicate(record), true);
  assert.notEqual(app.read('state.draftMeta.seriesId'), record.seriesId);
  for (const key of ['customer', 'address', 'contact', 'customerPhone', 'customerEmail', 'customerIco', 'customerDic', 'customerAddress'])
    assert.ok(!app.read('j.' + key), key);
  assert.equal(app.read('j.number'), 'N0002');
  assert.equal(app.read('j.area'), 160);
  assert.equal(app.read('r.crewCost'), record.state.rates.crewCost);
  assert.equal(app.document.getElementById('customerPanel').hidden, false);
  assert.equal(app.document.getElementById('saveJob').disabled, true);
});

test('a storage failure prevents switching to a new draft and retains the unsaved current inputs', async () => {
  const app = appHarness();
  identity(app);
  const id = app.read('state.draftMeta.id');
  app.localStorage.setItem = () => { throw Error('quota'); };
  app.input('job_customer', 'Rozpracovaná změna');
  assert.equal(await app.window.purDrafts.create(), false);
  assert.equal(app.read('state.draftMeta.id'), id);
  assert.equal(app.read('j.customer'), 'Rozpracovaná změna');
  assert.equal(app.document.getElementById('editorSaveState').dataset.state, 'error');
});

test('new immutable PDF models expose revision metadata, while draft previews and legacy models stay distinct', () => {
  const state = storage.defaults(calculator.DEFAULT);
  Object.assign(state.job, { date: '2026-12-21', number: 'N-2026-041', customer: 'Alena Novotná', address: 'Jeseník' });
  const result = calculator.calculate(state.job, state.rates);
  const rev = { revision: 2, label: 'V02', versionId: 'A19C72', createdAt: '2026-12-21T11:30:00Z' };
  const fixed = offers.createOffer(state.job, state.rates, result, [], { revision: rev });
  const html = offers.renderOffer(fixed);
  assert.match(html, /V02/);
  assert.match(html, /A19C72/);
  assert.match(html, /Uloženo:/);
  const pdf = JSON.stringify(offers.buildPdfDefinition(fixed));
  assert.match(pdf, /V02/);
  assert.match(pdf, /A19C72/);
  assert.equal(Object.isFrozen(fixed.revision), true);
  const draft = offers.createOffer(state.job, state.rates, result, [], { draft: true });
  assert.match(offers.renderOffer(draft), /PRACOVNÍ NÁHLED/);
  const legacy = offers.createOffer(state.job, state.rates, result);
  assert.doesNotMatch(offers.renderOffer(legacy), /PRACOVNÍ NÁHLED|Verze:|Uloženo:/);
});

function workspaceHooks(app) {
  let hooks;
  app.context.Event = app.dom.Event;
  app.context.CustomEvent = app.dom.CustomEvent;
  app.window.dispatchEvent = event => {
    for (const listener of app.handlers[event.type] || []) listener(event);
    return true;
  };
  app.context.PURWorkspaceSync = { create(options) {
    hooks = options;
    return { changed() {}, flush() {}, start() {}, useLocal() {}, useRemote() {} };
  } };
  app.read('connectWorkspace()');
  return hooks;
}
function incomingRates(app, values, write = app.localStorage.setItem) {
  const settings = JSON.parse(app.localStorage.getItem(KEYS.settings));
  Object.assign(settings.rates, values);
  write(KEYS.settings, JSON.stringify(settings));
}

test('only an untouched first draft adopts the first incoming company rates', () => {
  const fresh = appHarness();
  const freshHooks = workspaceHooks(fresh);
  incomingRates(fresh, { crewCost: 12000 });
  freshHooks.onRestore();
  assert.equal(fresh.read('r.crewCost'), 12000);
  assert.equal(fresh.document.getElementById('rates_crewCost').value, '12000');

  const started = appHarness();
  started.input('job_area', '145');
  const previous = started.read('r.crewCost');
  const startedHooks = workspaceHooks(started);
  incomingRates(started, { crewCost: 13000 });
  startedHooks.onRestore();
  assert.equal(started.read('r.crewCost'), previous, 'a draft already edited keeps its rate snapshot');
  assert.equal(started.read('j.area'), 145);
  assert.equal(started.document.getElementById('rates_crewCost').value, '13000');
  started.input('rates_overnightThresholdKm', '123');
  assert.equal(started.read('PURStorage.readSettings(storage,DEFAULT).crewCost'), 13000,
    'editing another company field must not overwrite freshly received values');

  const reopened = appHarness({}, { stored: fresh.stored });
  const reopenedHooks = workspaceHooks(reopened);
  incomingRates(reopened, { crewCost: 15000 });
  reopenedHooks.onRestore();
  assert.equal(reopened.read('r.crewCost'), 12000, 'a pre-existing draft is never repriced by sync');
  assert.equal(reopened.read('settingsRates.crewCost'), 15000);
});

test('incoming company settings and successful background sync preserve an unsaved customer edit', () => {
  const app = appHarness();
  const hooks = workspaceHooks(app);
  const write = app.localStorage.setItem;
  app.localStorage.setItem = (key, value) => {
    if (key === KEYS.drafts) throw new Error('quota');
    write(key, value);
  };
  app.input('job_customer', 'Neuložená změna');
  incomingRates(app, { crewCost: 12000 }, write);
  hooks.onRestore();
  hooks.onStatus({ message: 'Evidence aktualizována', pending: false, error: false, conflict: false });
  assert.equal(app.read('j.customer'), 'Neuložená změna');
  assert.equal(app.document.getElementById('job_customer').value, 'Neuložená změna');
  assert.equal(app.document.getElementById('editorSaveState').dataset.state, 'error');
  assert.equal(app.document.getElementById('reloadStored').hidden, false);
});

test('a backup preserves unsaved company settings separately from a historical rate snapshot', async () => {
  const app = appHarness();
  identity(app);
  await issue(app);
  const snapshotRate = app.read('r.crewCost');
  const hooks = workspaceHooks(app);
  const write = app.localStorage.setItem;
  app.localStorage.setItem = (key, value) => {
    if (key === KEYS.settings) throw new Error('quota');
    write(key, value);
  };
  app.input('rates_crewCost', '14000');
  incomingRates(app, { overnightThresholdKm: 160 }, write);
  hooks.onRestore();
  hooks.onStatus({ message: 'Evidence aktualizována', pending: false, error: false, conflict: false });
  assert.equal(app.read('r.crewCost'), snapshotRate);
  assert.equal(app.read('settingsRates.crewCost'), 14000);
  assert.equal(app.document.getElementById('rates_crewCost').value, '14000');
  assert.equal(app.document.getElementById('editorSaveState').dataset.state, 'error');
  app.localStorage.setItem = write;
  app.input('rates_overnightThresholdKm', '170');
  assert.match(app.document.getElementById('storageMessage').textContent, /jiná karta|kolega/,
    'the pending edit must keep its old baseline instead of silently overwriting remote settings');
  app.read('exportBackup()');
  const backup = app.downloads.at(-1);
  const text = await backup.text();
  const exported = JSON.parse(text);
  assert.equal(exported.state.rates.crewCost, snapshotRate);
  assert.equal(exported.companySettings.rates.crewCost, 14000);
  const restored = appHarness();
  restored.context.backupEvent = { target: { files: [backup], value: 'backup.json' } };
  await restored.read('restoreBackup(backupEvent)');
  assert.equal(restored.read('r.crewCost'), snapshotRate);
  assert.equal(restored.read('PURStorage.readSettings(storage,DEFAULT).crewCost'), 14000);
  assert.equal(restored.read('state.companySettings'), undefined);
});

test('global origin edits never invalidate the preserved route of a historical revision', async () => {
  const app = appHarness();
  identity(app);
  const record = await issue(app);
  const oldPrice = price(app);
  const oldDistance = app.read('j.distance');
  app.input('rates_originAddress', 'Nové sídlo firmy');
  assert.equal(app.read('j.distance'), oldDistance);
  assert.equal(price(app), oldPrice);
  assert.equal(app.read('r.crewCost'), record.state.rates.crewCost);
});

test('PDF completion blocks draft switches and reload, preserves later edits, and navigates only for unchanged content', async () => {
  let reloads = 0;
  const app = appHarness({}, { reload: () => { reloads += 1; } });
  identity(app);
  const record = await issue(app);
  assert.equal(await app.window.purDrafts.newRevision(record), true);
  const currentId = app.read('state.draftMeta.id');
  app.context.CustomEvent = app.dom.CustomEvent;
  app.window.dispatchEvent = () => true;
  app.window.indexedDB = {};
  app.context.PURWorkspaceSync = { saveQuotePdf: async file => ({ id: 'pdf-test', name: file.name, size: file.size }) };
  let finishPdf;
  app.window.makeOfferPdf = () => new Promise(resolve => { finishPdf = resolve; });
  let navigationEvents = 0;
  app.document.addEventListener('pur-saved-offer', () => { navigationEvents += 1; });
  const pending = app.read('$("saveJob").onclick()');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.document.getElementById('saveJob').getAttribute('aria-busy'), 'true');
  for (const action of [
    () => app.window.purDrafts.create(),
    () => app.window.purDrafts.open(record.draftId),
    () => app.window.purDrafts.newRevision(record),
    () => app.window.purDrafts.duplicate(record),
  ]) assert.equal(await action(), false);
  app.document.getElementById('reloadStored').click();
  assert.equal(reloads, 0);
  let readBackup = false;
  app.context.busyImportEvent = { target: { value: 'file.json', files: [{ text() { readBackup = true; return ''; } }] } };
  await app.read('restoreBackup(busyImportEvent)');
  assert.equal(readBackup, false);
  assert.equal(app.read('state.draftMeta.id'), currentId);
  assert.match(app.document.getElementById('notice').textContent, /dokončuje verze nabídky/);
  app.input('job_customer', 'Pozdější rozepsaná změna');
  finishPdf(new Blob(['%PDF-fake-platform-output'], { type: 'application/pdf' }));
  await pending;
  const issued = app.read('PURStorage.readArchive(storage)[0]');
  assert.equal(issued.state.job.customer, 'Alena Novotná');
  assert.equal(app.read('j.customer'), 'Pozdější rozepsaná změna');
  assert.equal(app.read('state.draftMeta.baseQuoteId'), issued.id);
  assert.equal(app.read('state.draftMeta.archived'), false);
  assert.equal(navigationEvents, 0);
  app.window.makeOfferPdf = async () => new Blob(['%PDF-fake-platform-output'], { type: 'application/pdf' });
  await issue(app);
  assert.equal(navigationEvents, 1);
  assert.equal(app.read('state.draftMeta.archived'), true);
});
