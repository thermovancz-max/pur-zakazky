'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const store = require('../js/storage.js');
const orders = require('../js/order-store.js');
function sample(extra = {}) {
  const input = store.defaults(calc.DEFAULT);
  Object.assign(
    input.job,
    {
      number: 'N-2026-001',
      date: '2026-12-20',
      customer: 'Adam Vzorový',
      address: 'Jeseník',
      advance: true,
      advancePercent: 37.5,
    },
    extra
  );
  return input;
}
test('An accepted offer retains its own rates, price adjustment, site, terms and deposit', () => {
  const input = sample({ strategy: 7, targetPrice: 65000, customerAddress: 'Brno' });
  const result = orders.snapshot(input);
  assert.equal(result.s.totals.price, 65000);
  assert.equal(result.s.adjustment, -0.4);
  assert.equal(result.s.totals.advance, 27300);
  assert.equal(result.s.totals.balance, 45500);
  assert.equal(result.s.client.worksite, 'Jeseník');
  assert.equal(result.s.client.address, 'Brno');
  input.rates.offerTerms = 'nová pravidla';
  input.job.area = 1;
  assert.notEqual(result.input.rates.offerTerms, input.rates.offerTerms);
  assert.equal(result.input.job.area, 120);
  assert.equal(result.s.qty, 120);
});
test('Archived pricing mismatch and incomplete identity stop a conversion', () => {
  assert.throws(() => orders.snapshot(sample(), { price: 0 }), /přepočtu/);
  for (const key of ['customer', 'address', 'number', 'date'])
    assert.throws(
      () => orders.snapshot(sample({ [key]: '' })),
      (err) => err.field === key
    );
});
test('Orders preserve the commercial unit independently of estimated area and material', () => {
  for (const [input, amount, unit] of [
    [{}, 120, 'm²'],
    [{ quantityMode: 'volume', netVolume: 30, volumeArea: 120 }, 30, 'm³'],
    [{ quantityMode: 'cycles', cycleCount: 2819 }, 2819, 'cyklů'],
  ]) {
    const source = orders.snapshot(sample(input));
    assert.equal(source.s.qty, amount);
    assert.equal(source.s.u, unit);
    assert.equal(source.s.rate, source.model.scope.baseRate);
    assert(source.s.plan.iso > 0 && source.s.plan.poly > 0);
  }
});
test('Calendar overlap includes boundary days but ignores self, closed and cancelled cases', () => {
  const source = orders.snapshot(sample());
  const item = orders.create(source, '2026-12-20', 'job');
  Object.assign(item.form, { from: '2027-01-02', to: '2027-01-03' });
  const other = { ...item, id: 'other', form: { from: '2027-01-01', to: '2027-01-02' } };
  assert.deepEqual(
    orders.conflict([item, other, { ...other, phase: 4 }, { ...other, cancelled: true }], item),
    [other]
  );
  other.form.to = '2027-01-01';
  assert.deepEqual(orders.conflict([other], item), []);
  other.visit = { from: '2027-01-03', to: '2027-01-04' };
  assert.deepEqual(orders.conflict([other], item), [other]);
  assert.equal(other.form.to, '2027-01-01');
});
test('Missing total cost is distinct from zero. Recorded usage cannot reprice a job.', () => {
  const c = orders.create(orders.snapshot(sample()), '2026-12-20', 'example');
  const net = c.s.totals.price;
  for (const x of ['', ' ', '-2', 'nan']) {
    c.form.actualCost = x;
    assert.equal(orders.evaluation(c), null);
  }
  Object.assign(c.form, { done: '142', iso: '930', actualCost: '12345,23' });
  assert.equal(orders.evaluation(c).profit, calc.roundMoney(net - 12345.23));
  assert.equal(c.s.totals.price, net);
  c.form.actualCost = '0';
  assert.equal(orders.evaluation(c).margin, 1);
});
