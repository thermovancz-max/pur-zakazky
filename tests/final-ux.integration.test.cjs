'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { appHarness } = require('./helpers/app-harness.cjs');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function quoteFixture() {
  const app = appHarness();
  for (const [key, value] of Object.entries({ number: 'N-FINAL-UX', customer: 'Jana Novotná',
    area: 35, thick: 250, foam: 'S500 – měkká', address: 'Krnov', distance: 0 })) {
    app.input('job_' + key, value);
  }
  return app;
}

function assertSingleExplanation(app, field, label) {
  const doc = app.document;
  const errors = JSON.parse(app.read('JSON.stringify(calculate(j,r).errors)'));
  assert.equal(errors.length, 1, 'this scenario isolates one calculation error');
  const message = errors[0];
  assert.equal(doc.getElementById('alert').hidden, false);
  assert.equal(doc.getElementById('alert').textContent, message);
  // The main alert owns the explanation; the header and save action should
  // provide navigation without repeating that whole sentence.
  for (const id of ['editorActionHint', 'saveRequirements']) {
    assert.ok(!doc.getElementById(id)?.textContent.includes(message), id + ' does not repeat the explanation');
  }
  const link = doc.querySelector('#saveRequirements [data-focus-field="' + field + '"]');
  assert.ok(link, 'the save requirement retains its field target');
  assert.ok(link.textContent.includes(label), 'the compact action names the affected field');
  assert.equal(doc.getElementById('saveJob').disabled, true);
  return link;
}

function assertFocus(app, link, field, panel) {
  const input = app.document.getElementById(field);
  const focused = [];
  input.addEventListener('focus', () => focused.push(field));
  link.click();
  assert.deepEqual(focused, [field]);
  assert.equal(app.document.getElementById(panel).hidden, false);
  assert.equal(input.closest('[hidden]'), null);
}

test('returning from the signature preview leaves one handover action in phase 3', async t => {
  const state = storage.defaults(calc.DEFAULT);
  Object.assign(state.job, { number: 'N-FINAL-HANDOVER', customer: 'Jana Novotná',
    address: 'Krnov', customerAddress: 'Krnov', distance: 42, date: '2025-01-01' });
  const record = orders.create(orders.snapshot(state), '2025-01-01', 'final-handover');
  record.phase = 2;
  record.visit = { from: '2025-01-01', to: '2025-01-01', time: '08:00', team: 'Posádka 1' };
  Object.assign(record.form, { done: String(record.s.qty), depth: String(record.s.depth),
    workDate: '2025-01-01', delivery: '2025-01-01', cycles: '3200',
    by: 'Petr Nový', person: 'Jana Novotná', outcome: 'clean' });
  record.form.scopeConfirmation = orders.scopeConfirmation(record.form);
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  // Canvas drawing is a browser service. The real handover action, validation,
  // persistence, preview and return flow remain under test.
  const prototype = h.dom.HTMLCanvasElement.prototype;
  const originalContext = prototype.getContext;
  prototype.getContext = () => ({ clearRect() {} });
  t.after(() => { prototype.getContext = originalContext; });
  for (let attempt = 0; attempt < 2; attempt++) {
    await h.act('sign');
    assert.equal(h.jobs.get(record.id).phase, 3, h.by('problem')?.textContent);
    assert.equal(h.by('modalHeading').textContent, 'Kontrola zákazníkem');
    assert.equal(h.by('sheet').open, true);
    await h.act('close');
    assert.equal(h.by('sheet').open, false);
    const actions = [...h.root.querySelectorAll('[data-act="sign"]')].filter(button => !button.closest('[hidden]'));
    assert.equal(actions.length, 1);
    assert.equal(actions[0].textContent.trim(), 'Předat k podpisu');
    assert.ok(actions[0].closest('#handover .deliveryActions'));
    assert.equal(h.root.querySelector('.orderHeading [data-act="sign"]'), null);
  }
});

test('missing kilometers have one full explanation and a compact action focusing Km tam', () => {
  const app = quoteFixture();
  app.input('job_distance', '');
  const link = assertSingleExplanation(app, 'job_distance', 'Km tam');
  assert.equal(app.document.getElementById('job_distance').getAttribute('aria-errormessage'), 'alert');
  app.document.getElementById('tab_customer').click();
  assertFocus(app, link, 'job_distance', 'calculationPanel');
  app.input('job_distance', '0');
  assert.equal(app.document.getElementById('alert').hidden, true);
  assert.equal(app.document.querySelector('#saveRequirements [data-focus-field="job_distance"]'), null);
  assert.equal(app.document.getElementById('saveJob').disabled, false);
});

test('a different calculation error stays concise and its action opens the folded input', () => {
  const app = quoteFixture();
  app.input('job_bags', '1.5');
  const link = assertSingleExplanation(app, 'job_bags', 'Pytle');
  const input = app.document.getElementById('job_bags');
  const details = [];
  for (let parent = input.parentElement; parent; parent = parent.parentElement) {
    if (parent.tagName === 'DETAILS') { parent.open = false; details.push(parent); }
  }
  assert.ok(details.length > 0);
  app.document.getElementById('tab_customer').click();
  assertFocus(app, link, 'job_bags', 'calculationPanel');
  for (const detail of details) assert.equal(detail.open, true);
});

test('missing customer and worksite stay explicit and focus the corresponding customer fields', () => {
  const app = quoteFixture();
  app.input('job_customer', '');
  app.input('job_address', '');
  app.input('job_distance', '0');
  const doc = app.document;
  assert.deepEqual(JSON.parse(app.read('JSON.stringify(calculate(j,r).errors)')), []);
  for (const [field, text] of [['job_customer', 'Doplňte zákazníka'], ['customerWorksite', 'Doplňte místo realizace']]) {
    doc.getElementById('tab_calculation').click();
    const link = doc.querySelector('#saveRequirements [data-focus-field="' + field + '"]');
    assert.ok(link);
    assert.equal(link.textContent, text);
    assertFocus(app, link, field, 'customerPanel');
  }
  assert.equal(doc.getElementById('saveJob').disabled, true);
});
