'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calculator = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function fixture(changes = {}) {
  const state = storage.defaults(calculator.DEFAULT);
  Object.assign(state.job, {
    number: 'N-2026-KONTAKT', date: '2026-12-21', customer: 'Zákazník pro ověření kontaktu',
    address: 'Jeseník', customerAddress: 'Ulice 12, 790 01 Jeseník',
    contact: '+420 777 123 456; starsi@example.invalid', ...changes,
  });
  const record = orders.create(orders.snapshot(state), '2026-12-21', 'contact-job');
  record.phase = 2;
  record.documents.push({ id: 'offer-contact-file', name: 'nabidka.pdf', kind: 'offer', at: '2026-12-21T09:00:00Z' });
  const files = [{ id: 'offer-contact-file', name: 'nabidka.pdf', blob: new Blob(['%PDF-fixture'], { type: 'application/pdf' }) }];
  return { record, files };
}

test('separate customer contacts reach the job call action and prepared email recipient', async t => {
  const { record, files } = fixture({ customerPhone: '+420 602 345 678', customerEmail: 'novy@example.invalid', customerContactNote: '' });
  const h = await ordersHarness({ records: [record], files, hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  assert.equal(h.root.querySelector('a[href^="tel:"]').getAttribute('href'), 'tel:+420602345678');
  assert.doesNotMatch(h.by('stage').textContent, /starsi@example/);
  await h.act('email-offer');
  assert.equal(h.by('mailTo').value, 'novy@example.invalid');
});

test('older job snapshots retain their contact actions, while deliberately cleared contacts do not return', async t => {
  for (const clear of [false, true]) {
    const { record, files } = fixture(clear ? { customerPhone: '', customerEmail: '', customerContactNote: '' } : {});
    if (!clear) {
      // An existing job issued before separate contact fields were introduced.
      delete record.s.client.phone;
      delete record.s.client.email;
      delete record.s.client.contactNote;
    }
    const h = await ordersHarness({ records: [record], files, hash: '#zakazky/' + record.id + '/detail' });
    t.after(h.dispose);
    assert.equal(h.root.querySelector('a[href^="tel:"]')?.getAttribute('href') || '', clear ? '' : 'tel:+420777123456');
    await h.act('email-offer');
    assert.equal(h.by('mailTo').value, clear ? '' : 'starsi@example.invalid');
  }
});

test('offer detail opens the four-panel mail composer for the archived quote', async t => {
  const { record, files } = fixture({ customerEmail: 'novy@example.invalid' });
  record.archiveId = 'quote-contact';
  const h = await ordersHarness({ records: [record], files, hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const mailLink = h.document.createElement('a');
  mailLink.id = 'purMailNav';
  h.document.body.append(mailLink);
  let destination = '';
  h.context.location.assign = url => { destination = url; };
  await h.act('email-offer');
  assert.equal(destination, '/mail-client?offerId=quote-contact');
  assert.equal(h.by('mailTo'), null);
});
