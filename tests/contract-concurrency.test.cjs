'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calculator = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function draft(id) {
  const state = storage.defaults(calculator.DEFAULT, '2025-01-01');
  Object.assign(state.job, { number: 'N0001', date: '2025-01-01', customer: 'Přijatý zákazník V01',
    customerAddress: 'Fakturační 12, Krnov', address: 'Stavba 34, Opava', distance: 40 });
  const record = orders.create(orders.snapshot(state), '2025-01-02', id);
  record.updated = '2025-01-02T10:00:00Z';
  return record;
}
async function issue(h, changes) {
  for (const [key, value] of Object.entries(changes)) h.input('job_' + key, value);
  const before = h.read('PURStorage.readArchive(storage).length');
  h.document.getElementById('saveJob').click();
  await h.settle(() => h.read('PURStorage.readArchive(storage).length') === before + 1 &&
    Boolean(h.root.querySelector('.offerRow')));
  return structuredClone(h.read('PURStorage.readArchive(storage)[0]'));
}
function selectSignature(h, contents = '%PDF-signed-original') {
  const input = h.by('signedContract');
  let files = [new File([contents], 'Podepsana.pdf', { type: 'application/pdf' })];
  Object.defineProperty(input, 'files', { configurable: true, get: () => files });
  // Linkedom has no native file picker; resetting value must clear its FileList
  // exactly as it does in a browser when a user explicitly discards a selection.
  Object.defineProperty(input, 'value', { configurable: true,
    get: () => files.length ? 'C:\\fakepath\\Podepsana.pdf' : '',
    set: value => { if (value === '') files = []; } });
  input.dispatchEvent(new h.dom.Event('change', { bubbles: true }));
}

for (const selectedRevision of [1, 2]) {
  test('a fresh company index opens the existing V01 job when V0' + selectedRevision + ' is accepted during its refresh', async t => {
    let remote, offerFile, delayIndex = false, finishIndex;
    const h = await ordersHarness({ evidence: true, fetch: async url => {
      if (url === '/api/evidence') {
        if (!delayIndex) return Response.json({ items: [] });
        return new Promise(resolve => { finishIndex = () => resolve(Response.json({ items: [{
          id: remote.id, archiveId: remote.archiveId, reference: remote.reference, version: 1,
          offer: remote.s.no, contract: remote.form.no, customer: remote.s.client.name,
          place: remote.s.client.worksite, total: remote.s.totals.total, phase: 1,
          cancelled: false, outcome: '', from: '', to: '', time: '', started: '', updatedAt: remote.updated,
        }] })); });
      }
      if (url === '/api/evidence/' + remote?.id) return Response.json({ record: remote, version: 1 });
      if (url === '/api/evidence/' + remote?.id + '/files/accepted-pdf') return new Response(offerFile);
      throw Error('Unexpected mocked request: ' + url);
    } });
    t.after(h.dispose);
    const first = await issue(h, { number: 'N0001', date: '2025-01-01', customer: 'Přijatý zákazník V01',
      customerAddress: 'Fakturační 12, Krnov', address: 'Stavba 34, Opava', distance: 40 });
    let selected = first;
    if (selectedRevision === 2) {
      await h.act('ux-info-' + first.id);
      await h.act('quote-revise-' + first.id);
      selected = await issue(h, { customer: 'Změněný zákazník V02', area: 160 });
      assert.notEqual(selected.quote.total, first.quote.total);
    }
    remote = orders.create(orders.snapshot(first.state, first.quote, first), '2025-01-02', 'existing-company-job');
    remote.archiveId = first.id;
    remote.updated = '2025-01-02T10:00:00Z';
    offerFile = h.quoteFiles.get(first.pdf.id);
    remote.documents.push({ id: 'accepted-pdf', kind: 'offer', name: offerFile.name, at: remote.updated });
    delayIndex = true;
    await h.act('refresh-register');
    await h.settle(() => Boolean(finishIndex));
    await h.act('ux-info-' + selected.id);
    h.root.querySelector('[data-act="quote-accept-' + selected.id + '"]').click();
    await h.settle(() => h.document.getElementById('ordersRoot').hasAttribute('aria-busy'));
    finishIndex();
    await h.settle();
    assert.equal(h.jobs.size, 1, 'one existing company job is imported instead of blocking or creating another');
    assert.equal(h.jobs.has('existing-company-job'), true, 'the job retains its company identity');
    const saved = h.jobs.get('existing-company-job');
    assert.equal(saved.archiveId, first.id);
    assert.equal(saved.s.offerVersion.revision, 1);
    assert.equal(saved.s.client.name, 'Přijatý zákazník V01');
    assert.equal(saved.s.totals.total, first.quote.total);
    assert.equal(await h.blobs.get('accepted-pdf').blob.text(), await offerFile.text());
    assert.equal(h.by('pageHeading').textContent, 'Přijatý zákazník V01');
    assert.equal(h.by('sheet').open, false);
    assert.equal(h.by('problem').hidden, true);
  });
}

test('a signature final transaction cannot discard an edit made while its acknowledgement is pending', async t => {
  const record = draft('signature-commit-race');
  record.form.contractTerm = 'Původní sjednaná lhůta';
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const commit = h.repo.commit.bind(h.repo);
  let finishWrite;
  h.repo.commit = async (...args) => {
    const version = await commit(...args);
    if (args[1]?.some(file => file.kind === 'contract')) await new Promise(resolve => { finishWrite = resolve; });
    return version;
  };
  selectSignature(h);
  await h.settle(() => Boolean(finishWrite));
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true);
  const editor = h.by('f-contractTerm');
  // A native user cannot type into a disabled control. If editing is permitted,
  // the new value must survive the document transaction just like any other edit.
  const expected = editor.disabled ? 'Původní sjednaná lhůta' : 'Úprava během ukládání podpisu';
  if (!editor.disabled) {
    editor.value = expected;
    editor.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  }
  await new Promise(resolve => setImmediate(resolve));
  finishWrite();
  await h.settle();
  assert.equal(h.by('f-contractTerm').value, expected, 'a successful attachment cannot erase an allowed edit');
  assert.equal(h.jobs.get(record.id).form.contractTerm, expected);
  assert.equal(h.jobs.get(record.id).documents.filter(file => file.kind === 'contract').length, 1);
  assert.equal(h.by('f-contractTerm').disabled, false, 'editing is restored after the document is stored');
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  assert.equal(h.by('recordSaveLine').dataset.state, 'saved');
  await h.orderInput('f-contractTerm', 'Oprava po uložení podpisu');
  assert.equal(h.jobs.get(record.id).form.contractTerm, 'Oprava po uložení podpisu');
  assert.equal(h.by('signedContractStatus').hidden, false, 'later edits still require explicit reconciliation');
});

test('a failed signature final transaction restores editing and keeps its unsaved file status honest', async t => {
  const record = draft('signature-commit-failure');
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const commit = h.repo.commit.bind(h.repo);
  let failWrite;
  h.repo.commit = async (...args) => {
    if (args[1]?.some(file => file.kind === 'contract'))
      return new Promise((resolve, reject) => { failWrite = () => reject(Error('Zápis podepsaného PDF selhal.')); });
    return commit(...args);
  };
  selectSignature(h);
  await h.settle(() => Boolean(failWrite));
  failWrite();
  await h.settle();
  assert.equal(h.by('f-contractTerm').disabled, false);
  assert.equal(h.jobs.get(record.id).documents.length, 0);
  assert.equal(h.window.purOrders.hasUnsavedLocal(), true, 'selected bytes are still not persisted');
  assert.match(h.by('problem').textContent, /Zápis podepsaného PDF selhal/);
  assert.equal(h.by('recordSaveLine').dataset.state, 'error', 'the selected attachment must not be reported as saved');
  await h.orderInput('f-contractTerm', 'Zachováno po chybě zápisu');
  assert.equal(h.jobs.get(record.id).form.contractTerm, 'Zachováno po chybě zápisu');
  assert.equal(h.by('recordSaveLine').dataset.state, 'error', 'saving the form alone does not save selected bytes');
  h.repo.commit = commit;
  selectSignature(h);
  await h.settle();
  assert.equal(h.jobs.get(record.id).documents.filter(file => file.kind === 'contract').length, 1);
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  assert.equal(h.by('recordSaveLine').dataset.state, 'saved');
});

test('a signature final transaction waits for the last permitted autosave before committing its document', async t => {
  const record = draft('signature-flush-race');
  const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  const commit = h.repo.commit.bind(h.repo);
  let finishFirstSave, finishSecondSave, documentAttempted = false;
  h.repo.commit = async (...args) => {
    if (args[1]?.some(file => file.kind === 'contract')) {
      documentAttempted = true;
      return commit(...args);
    }
    const version = await commit(...args);
    if (args[0].form.contractTerm === 'Úprava A během čtení PDF')
      await new Promise(resolve => { finishFirstSave = resolve; });
    if (args[0].form.contractTerm === 'Úprava B během čekání na uložení')
      await new Promise(resolve => { finishSecondSave = resolve; });
    return version;
  };
  const file = new File(['%PDF-delayed-read'], 'Podepsana.pdf', { type: 'application/pdf' });
  const slice = file.slice.bind(file);
  let finishRead;
  Object.defineProperty(file, 'slice', { value: (...args) => ({ arrayBuffer: () => new Promise(resolve => {
    finishRead = async () => resolve(await slice(...args).arrayBuffer());
  }) }) });
  const selected = h.by('signedContract');
  Object.defineProperty(selected, 'files', { configurable: true, value: [file] });
  selected.dispatchEvent(new h.dom.Event('change', { bubbles: true }));
  await h.settle(() => Boolean(finishRead));
  const editor = h.by('f-contractTerm');
  assert.equal(editor.disabled, false, 'reading a file does not prevent editing');
  editor.value = 'Úprava A během čtení PDF';
  editor.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  await h.settle(() => Boolean(finishFirstSave));
  await finishRead();
  await new Promise(resolve => setImmediate(resolve));
  const expected = editor.disabled ? 'Úprava A během čtení PDF' : 'Úprava B během čekání na uložení';
  if (!editor.disabled) {
    editor.value = expected;
    editor.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  }
  finishFirstSave();
  await h.settle(() => documentAttempted);
  finishSecondSave?.();
  await h.settle();
  const saved = h.jobs.get(record.id);
  assert.equal(saved.documents.filter(item => item.kind === 'contract').length, 1,
    'one-window autosaves cannot cause an optimistic-version conflict with the document');
  assert.equal(saved.form.contractTerm, expected);
  assert.equal(h.by('f-contractTerm').value, expected);
  assert.equal(h.by('f-contractTerm').disabled, false);
  assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
  assert.equal(saved.documents.find(item => item.kind === 'contract').contractSnapshot.contractTerm, '',
    'the signature still refers to selection time, before either edit');
  assert.equal(h.by('signedContractStatus').hidden, false);
});

for (const destination of ['back-overview', 'uxOffers', 'orderList', 'uxOffer']) {
  test('unpersisted attachment navigation to ' + destination + ' preserves the detail on cancel and discards only explicitly', async t => {
    const record = draft('navigation-' + destination);
    let discard = false;
    const prompts = [];
    const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail',
      confirm: message => { prompts.push(message); return discard; } });
    t.after(h.dispose);
    h.setCommitError(Error('Přílohu nelze uložit.'));
    selectSignature(h);
    await h.settle();
    h.setCommitError(null);
    const selected = h.by('signedContract'), file = selected.files[0];
    const route = h.context.location.hash, state = structuredClone(h.context.history.state);
    const navigate = async () => {
      if (destination === 'back-overview') await h.act(destination);
      else { h.document.getElementById(destination).click(); await h.settle(); }
    };
    await navigate();
    assert.equal(prompts.length, 1, 'a real unpersisted attachment needs an explicit discard decision');
    assert.equal(h.by('signedContract'), selected, 'cancel leaves the same detail and file input mounted');
    assert.equal(selected.files[0], file);
    assert.equal(h.context.location.hash, route);
    assert.deepEqual(structuredClone(h.context.history.state), state);
    assert.equal(h.document.getElementById('orderList').getAttribute('aria-current'), 'page');
    assert.equal(h.window.purOrders.hasUnsavedLocal(), true);
    assert.equal(h.by('recordSaveLine').dataset.state, 'error');
    discard = true;
    await navigate();
    assert.equal(prompts.length, 2);
    assert.equal(selected.files.length, 0, 'only confirmed navigation clears the native selection');
    assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
    assert.equal(h.jobs.get(record.id).documents.length, 0);
    const active = destination === 'uxOffers' ? 'uxOffers' : destination === 'uxOffer' ? 'uxOffer' : 'orderList';
    assert.equal(h.document.getElementById(active).getAttribute('aria-current'), 'page');
    if (destination === 'uxOffer') assert.equal(h.document.getElementById('purEditorDialog')?.open, true);
    else {
      assert.ok(h.by('entries'));
      assert.equal(h.by('stage').hasAttribute('data-offers'), destination === 'uxOffers');
    }
    h.document.getElementById('orderList').click();
    await h.settle();
    assert.equal(prompts.length, 2, 'normal navigation without selected bytes adds no prompt');
  });
}

for (const destination of ['saved-history', 'offers-hash', 'editor-hash']) {
  test('unpersisted attachment navigation through ' + destination + ' restores the current route when cancelled', async t => {
    const record = draft('history-' + destination);
    let discard = false;
    const prompts = [];
    const h = await ordersHarness({ records: [record], hash: '#zakazky/' + record.id + '/detail',
      confirm: message => { prompts.push(message); return discard; } });
    t.after(h.dispose);
    h.setCommitError(Error('Přílohu nelze uložit.'));
    selectSignature(h);
    await h.settle();
    h.setCommitError(null);
    const selected = h.by('signedContract'), file = selected.files[0];
    const route = h.context.location.hash, state = structuredClone(h.context.history.state);
    const targetState = destination === 'saved-history' ? { purView: { ...state.purView, offerView: true,
      showAllJobs: true, filters: { query: '', phase: '' } } } : null;
    const targetHash = destination === 'editor-hash' ? '/' : '#nabidky';
    const back = async () => {
      h.context.history.replaceState(structuredClone(targetState), '', targetHash);
      const event = new h.dom.Event('popstate');
      Object.defineProperty(event, 'state', { value: structuredClone(targetState) });
      h.window.dispatchEvent(event);
      await h.settle();
    };
    await back();
    assert.equal(prompts.length, 1, 'history navigation checks selected bytes before replacing the detail');
    assert.equal(h.by('signedContract'), selected);
    assert.equal(selected.files[0], file);
    assert.equal(h.context.location.hash, route, 'cancelling browser navigation restores the detail route');
    assert.deepEqual(structuredClone(h.context.history.state), state);
    assert.equal(h.document.getElementById('orderList').getAttribute('aria-current'), 'page');
    assert.equal(h.by('recordSaveLine').dataset.state, 'error');
    discard = true;
    await back();
    assert.equal(prompts.length, 2);
    assert.equal(selected.files.length, 0);
    assert.equal(h.window.purOrders.hasUnsavedLocal(), false);
    if (destination === 'editor-hash') {
      assert.equal(h.document.getElementById('purEditorDialog')?.open, true);
      assert.equal(h.document.getElementById('uxOffer').getAttribute('aria-current'), 'page');
    } else {
      assert.ok(h.by('entries'));
      assert.equal(h.by('stage').hasAttribute('data-offers'), true);
      assert.equal(h.document.getElementById('uxOffers').getAttribute('aria-current'), 'page');
    }
  });
}
