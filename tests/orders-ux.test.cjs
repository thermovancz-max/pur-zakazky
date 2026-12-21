'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const orders = require('../js/order-store.js');

test('Job visual states distinguish rejection, reservations, cancellation and successful handover', () => {
  assert.equal(orders.stateStyle({ phase: 1, form: {} }), 'draft');
  assert.equal(orders.stateStyle({ phase: 2, form: {} }), 'active');
  assert.equal(orders.stateStyle({ phase: 3, form: {} }), 'waiting');
  assert.equal(orders.stateStyle({ phase: 4, form: { outcome: 'clean' } }), 'done');
  assert.equal(orders.stateStyle({ phase: 4, form: { outcome: 'defect' } }), 'defect');
  assert.equal(orders.stateStyle({ phase: 4, form: { outcome: 'refused' } }), 'refused');
  assert.equal(orders.stateStyle({ phase: 4, cancelled: true, form: { outcome: 'clean' } }), 'cancelled');
});

test('Contact actions use a valid standalone phone and an encoded place, never arbitrary href text', () => {
  const links = orders.contactLinks('tel. +420 777 123 456, e-mail jan@example.cz', 'Na Příkopě 12, Jeseník');
  assert.equal(links.tel, 'tel:+420777123456');
  assert.equal(links.phone, '+420777123456');
  assert.equal(new URL(links.map).hostname, 'mapy.com');
  assert.equal(new URL(links.map).searchParams.get('q'), 'Na Příkopě 12, Jeseník');
  assert.equal(orders.contactLinks('00420 777 123 456', '').tel, 'tel:+420777123456');
  assert.equal(orders.contactLinks('777 123 456', '').tel, 'tel:777123456');
  for (const contact of ['jan123456789@example.cz', 'IČO 23169249', 'Datum 21.12.2026', 'javascript:alert(1)', '']) {
    assert.equal(orders.contactLinks(contact, '').tel, '');
  }
  assert.equal(orders.contactLinks('', '').map, '');
  const unusual = 'Jeseník & zoom=1 <script>';
  assert.equal(new URL(orders.contactLinks('', unusual).map).searchParams.get('q'), unusual);
});

test('Parallel visits warn only about a shared team or applicator, with unknown allocation distinguished', () => {
  const visit = { from: '2027-01-03', to: '2027-01-04', team: 'Posádka Sever', workerId: 'worker-1' };
  const current = { id: 'one', phase: 2, visit };
  const make = (id, patch) => ({ id, phase: 2, visit: { ...visit, ...patch } });
  const sameTeam = make('two', { team: ' posádka   SEVER ', workerId: 'worker-2' });
  const samePerson = make('three', { team: 'Jih' });
  const otherTeam = make('four', { team: 'Jih', workerId: 'worker-4' });
  const unknown = make('five', { team: '', workerId: '' });
  const ended = { ...sameTeam, id: 'ended', phase: 4 };
  const anotherDay = make('six', { from: '2027-01-06', to: '2027-01-06' });
  const overlaps = orders.scheduleOverlaps([current, sameTeam, samePerson, otherTeam, unknown, ended, anotherDay], current);
  assert.deepEqual(overlaps.map(item => [item.job.id, item.collision, item.unassigned]), [
    ['two', true, false], ['three', true, false], ['four', false, false], ['five', false, true],
  ]);
  assert.equal(orders.scheduleOverlaps([otherTeam], { ...current, visit: { ...visit, team: '', workerId: '' } })[0].unassigned, true);
});

test('Scope confirmation survives reload only for the exact confirmed values; historical signed records remain readable', () => {
  const record = { phase: 2, form: { done: '120', depth: '250', workDate: '2026-12-21', scopeConfirmation: '' } };
  assert.equal(orders.confirmedScope(record), false, 'entered quantities alone are not confirmation');
  record.form.scopeConfirmation = orders.scopeConfirmation(record.form);
  assert.equal(orders.confirmedScope(structuredClone(record)), true);
  for (const [field, value] of [['done', '135'], ['depth', '300'], ['workDate', '2026-12-20']]) {
    const afterReload = JSON.parse(JSON.stringify(record));
    afterReload.form[field] = value;
    assert.equal(orders.confirmedScope(afterReload), false, field + ' changed since confirmation');
  }
  const unchecked = structuredClone(record);
  unchecked.form.scopeConfirmation = '';
  assert.equal(orders.confirmedScope(JSON.parse(JSON.stringify(unchecked))), false);
  assert.equal(orders.confirmedScope({ phase: 4, form: { done: '120', depth: '250', workDate: '2026-12-21' } }), true);
});
