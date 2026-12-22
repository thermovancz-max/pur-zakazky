'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

const plain = value => JSON.parse(JSON.stringify(value));
const compact = value => String(value).replace(/\s+/g, ' ').trim();
function fixture(id = 'version-contract') {
  const state = storage.defaults(calc.DEFAULT, '2025-01-01');
  Object.assign(state.job, { number: 'N0001', date: '2025-01-01', customer: 'Přijatý zákazník',
    customerAddress: 'Fakturační 12, Krnov', address: 'Stavba 34, Opava', distance: 45,
    customerPhone: '+420 777 123 456', customerEmail: 'objednatel@example.invalid',
    vat: '12 %', advance: true, advancePercent: 30 });
  storage.syncCustomerContact(state.job);
  const version = { id: 'accepted-v1', seriesId: 'series-a', revision: 1,
    versionId: 'A1B2C3', savedAt: '2025-01-01T10:00:00Z' };
  const source = orders.snapshot(state, undefined, version);
  source.archiveId = version.id;
  const record = orders.create(source, '2025-01-02', id);
  record.updated = '2025-01-02T10:00:00Z';
  record.form.contractTerm = 'Do 30 dnů od připravenosti stavby';
  return { record, version };
}
async function open(record, options = {}) {
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail', ...options });
  const specs = [];
  h.window.pdfMake.createPdf = spec => ({ getBlob: async () => {
    specs.push(spec);
    return new Blob(['%PDF-contract-' + specs.length], { type: 'application/pdf' });
  } });
  return { h, specs };
}
async function upload(h, name = 'Podepsana.pdf', contents = '%PDF-signed-original-bytes') {
  const input = h.by('signedContract');
  Object.defineProperty(input, 'files', { configurable: true,
    value: [new File([contents], name, { type: 'application/pdf' })] });
  input.dispatchEvent(new h.dom.Event('change', { bubbles: true }));
  await h.settle();
}
async function issue(h, changes = {}) {
  for (const [key, value] of Object.entries(changes)) h.input('job_' + key, value);
  const before = h.read('PURStorage.readArchive(storage).length');
  h.document.getElementById('saveJob').click();
  await h.settle(() => h.read('PURStorage.readArchive(storage).length') === before + 1 &&
    Boolean(h.root.querySelector('.offerRow')));
  return plain(h.read('PURStorage.readArchive(storage)[0]'));
}
async function acceptOffer(h, id) {
  await h.act('ux-info-' + id);
  await h.act('quote-accept-' + id);
}

test('Smlouva opens one editable preparation directly, permits missing billing and validates the field before preview', async t => {
  const h = await ordersHarness();
  t.after(h.dispose);
  const offer = await issue(h, { number: 'N0001', date: '2025-01-01', customer: 'Jana Nová',
    address: 'Krnov', distance: 40, customerAddress: '' });
  await acceptOffer(h, offer.id);
  assert.ok(h.by('officeContract'));
  assert.equal(h.by('sheet').open, false, 'there is no intake dialog');
  assert.equal(h.jobs.size, 1);
  const record = [...h.jobs.values()][0];
  assert.equal(record.phase, 1, 'opening preparation does not close the contract');
  assert.equal(record.archiveId, offer.id);
  for (const field of ['no', 'accepted', 'billing', 'contractTerm']) assert.ok(h.by('f-' + field));
  assert.equal(h.by('f-accepted').getAttribute('min'), '2025-01-01', 'date bounds use ISO source data, not the printed date');
  assert.equal(h.by('editContract').open, true);
  let focused = false;
  h.by('f-billing').addEventListener('focus', () => { focused = true; });
  await h.act('contract');
  assert.equal(h.by('sheet').open, false);
  assert.match(h.by('problem').textContent, /adresu objednatele/);
  assert.equal(focused, true);
  await h.orderInput('f-billing', 'Jiná 2, Jeseník');
  await h.orderInput('f-no', 'S-OPRAVA-1');
  await h.orderInput('f-accepted', '2025-01-02');
  await h.orderInput('f-contractTerm', 'Do 10 dnů od potvrzení');
  await h.act('contract');
  const text = compact(h.by('modal').textContent);
  for (const value of ['Jiná 2, Jeseník', 'S-OPRAVA-1', 'Do 10 dnů od potvrzení', 'N0001 · V01'])
    assert.ok(text.includes(value), value);
  assert.ok(text.replace(/\s+/g, '').includes('Datumpřijetínabídky:02.01.2025'), 'the selected acceptance date is present in the full contract preview');
  await h.act('close');
  h.document.getElementById('uxOffers').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  assert.equal(h.root.querySelector('[data-act="quote-accept-' + offer.id + '"]'), null);
  await h.act('ux-info-' + offer.id);
  await h.act('offer-job-' + record.id);
  assert.equal(h.jobs.size, 1, 'returning from the same offer reopens its existing draft');
  assert.equal(h.by('f-no').value, 'S-OPRAVA-1');
  assert.equal(h.jobs.get(record.id).s.client.address, '', 'the accepted offer remains immutable');
  assert.equal(h.jobs.get(record.id).form.billing, 'Jiná 2, Jeseník');
});

test('accepted V01 remains the source of the contract, PDF and link after a differently priced V02 is issued', async t => {
  const h = await ordersHarness();
  t.after(h.dispose);
  const first = await issue(h, { number: 'N0001', date: '2025-01-01', customer: 'Přijatý zákazník',
    address: 'Krnov', distance: 40, customerAddress: 'Fakturační 12, Krnov', vat: '12 %', advance: true });
  const originalPdf = await h.quoteFiles.get(first.pdf.id).text();
  await acceptOffer(h, first.id);
  const accepted = structuredClone([...h.jobs.values()][0]);
  assert.deepEqual(accepted.s.offerVersion, {
    archiveId: first.id, seriesId: first.seriesId, revision: 1, label: 'V01',
    versionId: first.versionId, createdAt: first.savedAt,
  });
  h.document.getElementById('uxOffers').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  await h.act('ux-info-' + first.id);
  await h.act('quote-revise-' + first.id);
  const second = await issue(h, { customer: 'Změněný zákazník V02', area: 160, vat: '21 %', advance: false });
  assert.equal(second.revision, 2);
  assert.notEqual(second.quote.total, first.quote.total);
  assert.match(h.root.querySelector('.convertedNote').textContent, /Zakázka vychází z V01/);
  await h.act('ux-info-' + second.id);
  assert.match(compact(h.by('modal').textContent), /přijaté nabídky N0001 · V01/);
  await h.act('offer-job-' + accepted.id);
  const current = h.jobs.get(accepted.id);
  assert.deepEqual(current.s, accepted.s);
  assert.equal(current.archiveId, first.id);
  assert.ok(compact(h.by('contractSummary').textContent).includes('N0001 · V01'));
  assert.ok(!h.by('contractSummary').textContent.includes('Změněný zákazník V02'));
  const attached = h.blobs.get(current.documents.find(file => file.kind === 'offer').id);
  assert.equal(await attached.blob.text(), originalPdf);
  const specs = [];
  h.window.pdfMake.createPdf = spec => ({ getBlob: async () => {
    specs.push(spec); return new Blob(['%PDF-current-contract'], { type: 'application/pdf' });
  } });
  await h.act('contract');
  assert.ok(compact(h.by('modal').textContent).includes('N0001 · V01 · ' + first.versionId));
  await h.act('pdf');
  assert.ok(JSON.stringify(specs[0]).includes('N0001 · V01 · ' + first.versionId));
  assert.deepEqual(h.jobs.get(accepted.id).s, accepted.s);
  assert.equal(await h.quoteFiles.get(first.pdf.id).text(), originalPdf);
});

test('legacy accepted versions are derived by archiveId without changing the historical frozen snapshot', () => {
  const { record, version } = fixture();
  delete record.s.offerVersion;
  const original = JSON.stringify(record);
  const newer = { ...version, id: 'newer-v2', revision: 2, versionId: 'D4E5F6' };
  const found = orders.acceptedOfferVersion(record, [newer, version]);
  assert.equal(found.archiveId, version.id);
  assert.equal(found.label, 'V01');
  assert.equal(found.versionId, version.versionId);
  found.label = 'changed outside';
  assert.equal(JSON.stringify(record), original);
  assert.equal(orders.acceptedOfferVersion(record, [newer]), null, 'unknown historical metadata is not invented');
});

test('a change after attaching signed PDF requires explicit reconciliation and preserves original metadata and bytes', async t => {
  const { record } = fixture();
  const { h } = await open(record);
  t.after(h.dispose);
  await upload(h);
  const signed = structuredClone(h.jobs.get(record.id).documents.find(file => file.kind === 'contract'));
  const bytes = await h.blobs.get(signed.id).blob.text();
  assert.deepEqual(signed.contractSnapshot, orders.contractSnapshot(record));
  assert.equal(h.by('signedContractStatus').hidden, true);
  await h.orderInput('f-no', 'S-PO-KONTROLE');
  await h.orderInput('f-contractTerm', 'Dle opraveného podepsaného znění');
  await h.orderInput('f-accepted', '2025-01-03');
  assert.equal(h.by('signedContractStatus').hidden, false);
  await h.act('confirm');
  assert.equal(h.by('modalHeading').textContent, 'Zkontrolovat podepsanou smlouvu');
  assert.ok(h.root.querySelector('iframe.contractPdfPreview'));
  assert.match(h.by('modal').textContent, /S-PO-KONTROLE/);
  const button = h.root.querySelector('[data-act=record-contract]');
  assert.equal(button.disabled, true);
  await h.act('record-contract');
  assert.equal(h.jobs.get(record.id).phase, 1);
  await h.orderInput('contractMatchesPdf', true);
  assert.equal(button.disabled, false);
  await h.act('record-contract');
  const saved = h.jobs.get(record.id);
  assert.equal(saved.phase, 2);
  assert.equal(saved.contractReconciliations.length, 1);
  assert.equal(saved.contractReconciliations[0].documentId, signed.id);
  assert.deepEqual(saved.contractReconciliations[0].snapshot, orders.contractSnapshot(saved));
  assert.deepEqual(saved.documents.find(file => file.id === signed.id), signed);
  assert.equal(await h.blobs.get(signed.id).blob.text(), bytes);
  assert.equal(saved.documents.filter(file => file.kind === 'draft').length, 1);
  assert.equal(h.by('f-no'), null, 'confirmed commercial fields are no longer editable');
});

test('legacy signed PDF needs review; a replacement signature appends history and binds the current data', async t => {
  const { record } = fixture('legacy-signature');
  const file = { id: 'legacy-file', kind: 'contract', name: 'Stara.pdf', at: record.updated,
    blob: new Blob(['%PDF-legacy-signed'], { type: 'application/pdf' }) };
  const { blob, ...meta } = file;
  record.documents.push(meta);
  const { h } = await open(record, { files: [file] });
  t.after(h.dispose);
  await h.act('confirm');
  assert.equal(Boolean(h.by('contractMatchesPdf').checked), false);
  assert.equal(h.root.querySelector('[data-act=record-contract]').disabled, true);
  await h.act('close');
  await h.orderInput('f-contractTerm', 'Opravené znění nového podpisu');
  await upload(h, 'Nova.pdf', '%PDF-replacement-signed');
  const documents = h.jobs.get(record.id).documents.filter(file => file.kind === 'contract');
  assert.equal(documents.length, 2);
  assert.deepEqual(documents[0], meta);
  assert.equal(h.blobs.get(file.id).blob, blob);
  assert.equal(documents[1].contractSnapshot.contractTerm, 'Opravené znění nového podpisu');
  assert.equal(h.by('signedContractStatus').hidden, true);
  await h.act('confirm');
  assert.equal(h.by('contractMatchesPdf'), null, 'a new signature matches the metadata captured during its upload');
  await h.act('record-contract');
  assert.equal(h.jobs.get(record.id).phase, 2);
  assert.equal(h.jobs.get(record.id).contractReconciliations, undefined);
  assert.equal(await h.blobs.get(file.id).blob.text(), '%PDF-legacy-signed');
});

test('a signature selected before an asynchronous file read keeps that original snapshot when fields change meanwhile', async t => {
  const { record } = fixture('async-signature-upload');
  const { h } = await open(record);
  t.after(h.dispose);
  const file = new File(['%PDF-selected-before-edit'], 'Podpis.pdf', { type: 'application/pdf' });
  const slice = file.slice.bind(file);
  let release;
  Object.defineProperty(file, 'slice', { value: (...args) => ({ arrayBuffer: () => new Promise(resolve => {
    release = async () => resolve(await slice(...args).arrayBuffer());
  }) }) });
  const input = h.by('signedContract');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new h.dom.Event('change', { bubbles: true }));
  await h.settle(() => Boolean(release));
  const field = h.by('f-no');
  field.value = 'S-NOVE-CISLO-BEHEM-UPLOAD';
  field.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  await h.settle(() => h.jobs.get(record.id).form.no === field.value);
  await release();
  await h.settle();
  const current = h.jobs.get(record.id);
  const signed = current.documents.find(item => item.kind === 'contract');
  assert.equal(current.form.no, 'S-NOVE-CISLO-BEHEM-UPLOAD', 'the later local edit is retained');
  assert.equal(signed.contractSnapshot.no, record.form.no, 'the signature marker captures selection time, before any await');
  assert.equal(await h.blobs.get(signed.id).blob.text(), '%PDF-selected-before-edit');
  assert.equal(h.by('signedContractStatus').hidden, false);
  await h.act('confirm');
  assert.ok(h.by('contractMatchesPdf'));
  assert.equal(h.root.querySelector('[data-act=record-contract]').disabled, true);
});

test('metadata changed during closure PDF generation is kept as a draft and cannot be silently confirmed', async t => {
  const { record } = fixture('async-closure');
  const { h } = await open(record);
  t.after(h.dispose);
  let release;
  h.window.pdfMake.createPdf = () => ({ getBlob: () => new Promise(resolve => {
    release = () => resolve(new Blob(['%PDF-stale-closure'], { type: 'application/pdf' }));
  }) });
  await h.act('confirm');
  h.root.querySelector('[data-act=record-contract]').click();
  await h.settle(() => Boolean(release));
  const field = h.by('f-contractTerm');
  field.value = 'Pozdější oprava během PDF';
  field.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  release();
  await h.settle();
  const saved = h.jobs.get(record.id);
  assert.equal(saved.phase, 1);
  assert.equal(saved.form.contractTerm, 'Pozdější oprava během PDF');
  assert.equal(saved.documents.length, 0);
  assert.match(h.by('modalError').textContent, /během přípravy změnily/);
});
