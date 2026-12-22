'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

async function mixedRegister(t) {
  const h = await ordersHarness();
  t.after(h.dispose);
  for (const [id, value] of [
    ['job_customer', 'Petr Novák'], ['job_number', 'N-2026-001'],
    ['job_address', 'Krnov'], ['job_distance', 50], ['job_area', 35],
  ]) h.input(id, value);
  h.document.getElementById('saveJob').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  const issued = structuredClone(h.read('PURStorage.readArchive(storage)[0]'));
  await h.act('new-offer');
  for (const [id, value] of [
    ['job_customer', 'Jana Malá'], ['job_number', 'N-2026-002'],
    ['job_address', 'Jeseník'], ['job_distance', 40], ['job_area', 82.5],
  ]) h.input(id, value);
  const draftId = h.read('state.draftMeta.id');
  const draftTotal = h.read('calculate(j,r).total');
  h.document.getElementById('uxOffers').click();
  await h.settle(() => h.root.querySelectorAll('.draftRow,.offerRow').length === 2);
  return { h, issued, draftId, draftTotal };
}

test('drafts and issued offers share compact records without group headings and retain their actions', async t => {
  const { h, issued, draftId, draftTotal } = await mixedRegister(t);
  const entries = h.by('entries');
  assert.equal(entries.getAttribute('role'), 'list');
  assert.equal(entries.children.length, 2);
  assert.equal(entries.querySelectorAll('h2,section').length, 0);
  for (const row of entries.children) assert.equal(row.getAttribute('role'), 'listitem');
  const draft = entries.querySelector('.draftRow');
  const quote = entries.querySelector('.offerRow');
  assert.match(draft.querySelector('.who').textContent, /Jana Malá/);
  assert.match(draft.querySelector('.reference').textContent, /N-2026-002.*Koncept/);
  assert.equal(draft.querySelector('.offerPlace').textContent, 'Jeseník');
  assert.match(draft.querySelector('.amount').textContent, /82,5 m²/);
  assert.equal(Number(draft.querySelector('.offerPrice b').textContent.replace(/\s|Kč/g, '').replace(',', '.')),
    Number(draftTotal.toFixed(2)));
  assert(draft.querySelector('.draftUpdated').getAttribute('datetime'));
  assert.equal(quote.querySelector('.revisionTag').textContent, 'V01');
  assert.equal(quote.querySelector('.revisionTag').closest('.reference').querySelector('b').textContent, 'N-2026-001');
  assert.match(quote.querySelector('.amount').textContent, /35 m²/);
  assert.equal(quote.querySelector('.offerPlace').textContent, 'Krnov');
  assert.equal(quote.querySelector('.offerDate').getAttribute('datetime'), issued.state.job.date);
  const draftAction=entries.querySelector('[data-act="draft-open-'+draftId+'"]');
  assert(draftAction?.getAttribute('aria-label'));
  assert.equal(quote.querySelectorAll('[data-act^="ux-saved-pdf-"],[data-act^="quote-accept-"]').length,0);
  await h.act('ux-info-'+issued.id);
  assert(h.by('modal').querySelector('[data-act="ux-saved-pdf-'+issued.id+'"]'));
  assert(h.by('modal').querySelector('[data-act="quote-accept-'+issued.id+'"]'));
  await h.act('close');
  const toolbar = h.by('find').parentElement;
  assert.equal(h.by('offerFilter').parentElement, toolbar);
  assert.equal(h.by('entryCount').parentElement, toolbar);
  assert.equal(h.by('entryCount').textContent, '2 záznamy');
  await h.act('draft-open-' + draftId);
  assert.equal(h.read('state.draftMeta.id'), draftId);
  assert.equal(h.read('j.customer'), 'Jana Malá');
  assert.deepEqual(structuredClone(h.read('PURStorage.readArchive(storage)[0]')), issued);
});

test('register search and filters keep incomplete drafts available and never turn missing prices into zero', async t => {
  const { h, issued } = await mixedRegister(t);
  await h.act('new-offer');
  h.input('job_customer', 'Rozpracovaný bez rozměrů');
  h.input('job_area', '');
  const incompleteId = h.read('state.draftMeta.id');
  h.document.getElementById('uxOffers').click();
  await h.settle(() => h.root.querySelectorAll('.draftRow,.offerRow').length === 3);
  const incomplete = h.root.querySelector('[data-act="draft-open-' + incompleteId + '"]').closest('.draftRow');
  assert.equal(incomplete.querySelector('.offerPrice b').textContent, '—');
  assert.doesNotMatch(incomplete.textContent, /NaN|undefined|Infinity/);
  const search = async text => {
    h.by('find').value = text;
    h.by('find').dispatchEvent(new h.dom.Event('input', { bubbles: true }));
    await h.settle();
  };
  const filter = async value => {
    h.by('offerFilter').value = value;
    h.by('offerFilter').dispatchEvent(new h.dom.Event('change', { bubbles: true }));
    await h.settle();
  };
  await search('petr novak');
  assert.equal(h.by('entries').children.length, 1);
  assert.match(h.by('entries').textContent, /Petr Novák/);
  assert.equal(h.by('entryCount').textContent, '1 záznam');
  await search('');
  await filter('drafts');
  assert.equal(h.by('entries').querySelectorAll('.draftRow').length, 2);
  assert.equal(h.by('entries').querySelectorAll('.offerRow').length, 0);
  await filter('all');
  assert.equal(h.by('entries').querySelectorAll('.offerRow').length, 1);
  assert.equal(h.by('entries').querySelectorAll('.draftRow').length, 0);
  await filter('latest');
  assert.equal(h.by('entryCount').textContent, '3 záznamy');
  await h.act('draft-open-' + incompleteId);
  assert.equal(h.read('j.customer'), 'Rozpracovaný bez rozměrů');
  assert.equal(h.read('j.area'), null);
  assert.deepEqual(structuredClone(h.read('PURStorage.readArchive(storage)[0]')), issued);
});
