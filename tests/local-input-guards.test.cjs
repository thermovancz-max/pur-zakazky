'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../js/storage.js');
const { appHarness } = require('./helpers/app-harness.cjs');

function identity(app) {
  for (const [key, value] of Object.entries({ customer: 'Jana Novotná', address: 'Krnov', distance: 42.5 }))
    app.input('job_' + key, value);
}
function attemptUnload(app) {
  const event = { prevented: false, returnValue: undefined, preventDefault() { this.prevented = true; } };
  for (const handler of app.handlers.beforeunload || []) handler(event);
  return event;
}

test('a malformed optional email stays in the draft and blocks issuing until corrected, with a field-specific action', async () => {
  const app = appHarness();
  identity(app);
  app.input('job_customerEmail', 'toto-neni-email');
  const input = app.document.getElementById('job_customerEmail');
  assert.equal(app.read('j.customerEmail'), 'toto-neni-email', 'invalid text must not be discarded');
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.equal(app.document.getElementById('customerEmailError').hidden, false);
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  const link = app.document.querySelector('[data-focus-field="job_customerEmail"]');
  assert.ok(link);
  let focused = false;
  input.focus = () => { focused = true; };
  link.click();
  assert.equal(focused, true);
  assert.equal(app.document.getElementById('customerPanel').hidden, false);
  await app.read('$("saveJob").onclick()');
  assert.equal(storage.readArchive(app.localStorage).length, 0);
  assert.equal(appHarness({}, { stored: app.stored }).read('j.customerEmail'), 'toto-neni-email');

  app.input('job_customerEmail', 'jana+stavba@firma.cz');
  assert.equal(input.hasAttribute('aria-invalid'), false);
  assert.equal(app.document.getElementById('customerEmailError').hidden, true);
  assert.equal(app.document.getElementById('saveJob').disabled, false);
  await app.read('$("saveJob").onclick()');
  assert.equal(storage.readArchive(app.localStorage)[0].state.job.customerEmail, 'jana+stavba@firma.cz');
});

test('blank optional email and ambiguous historic contact notes remain usable', async () => {
  assert.equal(storage.validEmail(''), true);
  assert.equal(storage.validEmail(null), true);
  assert.equal(storage.validEmail(' kontakt+strecha@sub.firma.cz '), true);
  for (const email of ['bez-zavinace', 'dva@@firma.cz', 'a b@firma.cz', 'x@.cz', 'x@-firma.cz', 'x@firma..cz'])
    assert.equal(storage.validEmail(email), false, email);
  const app = appHarness();
  identity(app);
  app.input('job_customerEmail', '');
  app.read("j.customerContactNote = 'E-mail zatím neuveden, volejte recepci'; PURStorage.syncCustomerContact(j); save();");
  assert.equal(app.document.getElementById('saveJob').disabled, false);
  await app.read('$("saveJob").onclick()');
  const record = storage.readArchive(app.localStorage)[0];
  assert.equal(record.state.job.customerEmail, '');
  assert.match(record.state.job.customerContactNote, /volejte recepci/);
});

test('close and reload warn only for locally unsaved editor data and stop warning after retry succeeds', () => {
  const app = appHarness();
  app.input('job_customer', 'Původní zákazník');
  assert.equal(attemptUnload(app).prevented, false);
  const realSet = app.localStorage.setItem;
  app.localStorage.setItem = () => { throw Object.assign(Error('quota'), { name: 'QuotaExceededError' }); };
  app.input('job_customer', 'Neuložený zákazník');
  assert.equal(app.window.purDrafts.hasUnsavedLocal(), true);
  const blocked = attemptUnload(app);
  assert.equal(blocked.prevented, true);
  assert.equal(blocked.returnValue, '');
  assert.equal(appHarness({}, { stored: app.stored }).read('j.customer'), 'Původní zákazník');
  app.localStorage.setItem = realSet;
  assert.equal(app.read('save()'), true);
  assert.equal(attemptUnload(app).prevented, false);
  assert.equal(appHarness({}, { stored: app.stored }).read('j.customer'), 'Neuložený zákazník');
});

test('remote-only pending or conflict states do not prompt on exit; local job writes and offer PDF work do', () => {
  const app = appHarness();
  for (const status of ['pending', 'error', 'conflict']) {
    app.read(`setEditorStatus('Čeká na firemní evidenci', '${status}')`);
    assert.equal(app.window.purDrafts.hasPending(), true);
    assert.equal(attemptUnload(app).prevented, false, status);
  }
  app.document.getElementById('saveJob').setAttribute('aria-busy', 'true');
  assert.equal(attemptUnload(app).prevented, true);
  app.document.getElementById('saveJob').removeAttribute('aria-busy');
  app.window.purOrders = { hasUnsavedLocal: () => true };
  assert.equal(attemptUnload(app).prevented, true);
  app.window.purOrders.hasUnsavedLocal = () => false;
  assert.equal(attemptUnload(app).prevented, false);
});
