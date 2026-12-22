'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const orders = require('../js/order-store.js');
const { ordersHarness } = require('./helpers/orders-harness.cjs');

function fixture({ mode = 'area', phase = 2, id = 'ui-job-1', outcome = '', ...job } = {}) {
  const state = storage.defaults(calc.DEFAULT, '2026-12-20');
  Object.assign(state.job, {
    number: 'N-2026-UX', date: '2026-12-20', customer: 'Zkušební zákazník',
    address: 'Jeseník', customerAddress: 'Jeseník', contact: '+420 777 123 456; zakaznik@example.invalid',
    quantityMode: mode, cycleCount: 2819, netVolume: 30, volumeArea: 120,
  }, job);
  const record = orders.create(orders.snapshot(state), '2026-12-20', id);
  record.updated = '2026-12-20T12:00:00Z';
  record.phase = phase;
  const today = new Date().toISOString().slice(0, 10);
  record.visit = { from: today, to: today, time: '08:00', team: 'Posádka Jeseník', workerId: 'worker-1' };
  record.form.outcome = outcome;
  return record;
}

function workerOptions(record) {
  record.evidence = { version: 1, localVersion: record.version, documents: [] };
  return {
    records: [record], fieldId: 'worker-1', evidence: true,
    fetch: async (url, options = {}) => {
      if (url === '/api/evidence') return Response.json({ items: [{ id: record.id, version: 1, phase: record.phase, ...record.visit }] });
      if (url === '/api/evidence/' + record.id && options.method === 'POST') return Response.json({ record, version: 2 });
      if (url === '/api/evidence/' + record.id) return Response.json({ record, version: 1 });
      throw Error('Unexpected request: ' + url);
    },
  };
}

test('job heading reports its own persistence, exposes retry and preserves the unsaved work', async t => {
  const record = fixture();
  const h = await ordersHarness({ ...workerOptions(record), hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  await h.act('open-' + record.id);
  assert.match(h.by('recordSaveMessage').textContent, /Uloženo/);
  assert.match(h.by('recordSaveMessage').getAttribute('title'), /Uloženo ve firmě/);
  assert.match(h.root.querySelector('.orderHeading').textContent, /Zapsat realizaci/);
  h.setCommitError(Error('Nedostatek místa.'));
  await h.orderInput('f-by', 'Petr Nový');
  assert.equal(h.by('recordSaveLine').dataset.state, 'error');
  assert.equal(h.by('recordRetry').hidden, false);
  assert.match(h.by('recordSaveMessage').textContent, /Nedostatek místa/);
  assert.equal(h.jobs.get(record.id).form.by, '');
  h.setCommitError(null);
  await h.act('retry-job');
  assert.equal(h.jobs.get(record.id).form.by, 'Petr Nový');
  assert.equal(h.by('recordRetry').hidden, true);
  assert.match(h.by('recordSaveMessage').textContent, /Uloženo/);
  assert.match(h.by('recordSaveMessage').getAttribute('title'), /Uloženo ve firmě/);
  assert(h.events.some(event => event.type === 'pur-record-status' && event.detail.id === record.id));
});

for (const mode of ['area', 'volume', 'cycles']) {
  test('actual scope must be confirmed before a customer preview in ' + mode, async t => {
    const record = fixture({ mode });
    const h = await ordersHarness({ ...workerOptions(record), hash: '#zakazky/' + record.id + '/detail' });
    t.after(h.dispose);
    await h.act('open-' + record.id);
    await h.orderInput('f-by', 'Petr Nový');
    await h.act('unsigned');
    assert.match(h.by('problem').textContent, /Potvrďte skutečný rozsah/);
    assert(!h.by('sheet').open);
    assert.equal(h.jobs.get(record.id).form.done, '');
    if (mode === 'cycles') {
      assert.equal(h.by('f-done').value, '');
      await h.orderInput('f-done', 2819);
    } else await h.orderInput('f-cycles', 3250);
    await h.orderInput('f-scopeConfirmed', true);
    assert.equal(h.jobs.get(record.id).form.done, String(record.s.qty));
    assert.equal(h.jobs.get(record.id).form.depth, String(record.s.depth));
    const outcome = h.root.querySelector('input[name=result][value=clean]');
    outcome.checked = true;
    outcome.dispatchEvent(new h.dom.Event('input', { bubbles: true }));
    await h.settle();
    await h.act('unsigned');
    assert.equal(h.by('modalHeading').textContent, 'Kontrola protokolu');
    assert(h.by('sheet').open);
    assert.match(h.by('modal').textContent, /Zkušební zákazník/);
    assert.match(h.by('modal').textContent, mode === 'cycles' ? /cyklů/ : mode === 'volume' ? /m³/ : /m²/);
  });
}

test('completed handover puts the result, objections and protocol above closed details', async t => {
  const record = fixture({ phase: 4, outcome: 'defect' });
  Object.assign(record.form, { done: '120', depth: '250', person: 'Zkušební zákazník', delivery: '2026-12-20', remark: 'Doplnit okraj', due: '2026-12-23' });
  record.documents.push({ id: 'protocol-1', kind: 'protocol', name: 'protokol.pdf', at: record.updated });
  const h = await ordersHarness({ ...workerOptions(record), hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  await h.act('open-' + record.id);
  const summary = h.root.querySelector('.completionSummary');
  assert(summary.classList.contains('defect'));
  assert.match(summary.textContent, /Převzato s výhradami.*Doplnit okraj/s);
  assert(summary.querySelector('[data-act=latest-protocol]'));
  assert(!h.by('completedDetails').open);
  assert.equal(h.by('handover'), null);
  assert(h.by('stage').innerHTML.indexOf('completionSummary') < h.by('stage').innerHTML.indexOf('completedDetails'));
});

test('job contact links work and photo previews release resources when leaving the job', async t => {
  const record = fixture();
  record.documents.push({ id: 'photo-1', kind: 'photo', name: 'stavba.png', at: record.updated });
  const h = await ordersHarness({ records: [record], files: [{ id: 'photo-1', name: 'stavba.png', blob: new Blob(['image'], { type: 'image/png' }) }], hash: '#zakazky/' + record.id + '/detail' });
  t.after(h.dispose);
  await h.settle(() => Boolean(h.root.querySelector('[data-photo-preview] img')));
  assert.equal(h.root.querySelector('a[href^="tel:"]').getAttribute('href'), 'tel:+420777123456');
  assert.equal(new URL(h.root.querySelector('a[href^="https://mapy.com/"]').getAttribute('href')).searchParams.get('q'), 'Jeseník');
  assert.match(h.root.querySelector('.photoUpload').textContent, /Přidat fotografie/);
  assert.equal(h.createdUrls.size, 1);
  await h.act('quote');
  assert.deepEqual([...h.revokedUrls], [...h.createdUrls]);
  assert.equal(h.document.getElementById('purEditorDialog')?.open, true);
});

test('only a supplied field account name is prefilled and the worker can change it', async t => {
  const record = fixture();
  record.visit.from = record.visit.to = new Date().toISOString().slice(0, 10);
  record.evidence = { version: 1, localVersion: record.version, documents: [] };
  const h = await ordersHarness({ records: [record], fieldId: 'worker-1', fieldName: 'Petr "Karel" Novák', evidence: true,
    fetch: async url => {
      if (url === '/api/evidence') return Response.json({ items: [{ id: record.id, version: 1, phase: 2, ...record.visit }] });
      if (url === '/api/evidence/' + record.id) return Response.json({ record, version: 1 });
      throw Error('Unexpected request: ' + url);
    },
  });
  t.after(h.dispose);
  await h.act('open-' + record.id);
  assert.equal(h.by('f-by').value, 'Petr "Karel" Novák');
  await h.orderInput('f-by', 'Jiný člen posádky');
  assert.equal(h.jobs.get(record.id).form.by, 'Jiný člen posádky');
  assert.equal(h.by('officeContract'), null);
  assert.equal(h.root.querySelector('[data-act=contract]'), null);
});

test('editor and register keep a second customer draft while issuing and browsing a revision', async t => {
  const h = await ordersHarness();
  t.after(h.dispose);
  h.input('job_customer', 'První zákazník');
  h.input('job_number', 'N-2026-101');
  h.input('job_address', 'Jeseník');
  h.input('job_distance', 50);
  h.document.getElementById('saveJob').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  let archive = h.read('PURStorage.readArchive(storage)');
  assert.equal(archive.length, 1);
  const first = structuredClone(archive[0]);
  assert.equal(first.revision, 1);
  assert(h.quoteFiles.has(first.pdf.id));
  assert.match(h.by('entries').textContent, /V01/);
  await h.act('new-offer');
  h.input('job_customer', 'Druhý zákazník');
  const secondDraft = h.read('state.draftMeta.id');
  h.document.getElementById('uxOffers').click();
  await h.settle(() => Boolean(h.root.querySelector('.draftRow')));
  assert.match(h.by('entries').textContent, /Druhý zákazník/);
  await h.act('ux-info-' + first.id);
  await h.act('quote-revise-' + first.id);
  assert.equal(h.read('j.customer'), 'První zákazník');
  assert.equal(h.read('r.crewCost'), first.state.rates.crewCost);
  h.input('job_area', 130);
  h.document.getElementById('saveJob').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow .revisionTag')) && /V02/.test(h.by('entries').textContent));
  archive = h.read('PURStorage.readArchive(storage)');
  assert.equal(archive.length, 2);
  const second = archive.find(record => record.revision === 2);
  assert.equal(second.seriesId, first.seriesId);
  assert.notEqual(second.pdf.id, first.pdf.id);
  assert.equal(archive.find(record => record.id === first.id).pdf.id, first.pdf.id);
  assert.equal(h.root.querySelectorAll('.offerRow').length, 1);
  assert.match(h.by('entries').textContent, /Druhý zákazník/);
  await h.act('ux-info-' + second.id);
  assert.match(h.root.querySelector('.offerRevisionHistory').textContent, /V02.*V01/s);
  await h.act('close');
  await h.act('draft-open-' + secondDraft);
  assert.equal(h.read('j.customer'), 'Druhý zákazník');
  assert.equal(h.read('state.draftMeta.id'), secondDraft);
});

test('converted offers remain searchable with a link to their job and original PDF', async t => {
  const h = await ordersHarness();
  t.after(h.dispose);
  for (const [id, value] of [['job_customer','Přijatá nabídka'],['job_number','N-2026-102'],['job_address','Jeseník'],['job_distance',50],['job_customerAddress','Jeseník']]) h.input(id, value);
  h.document.getElementById('saveJob').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  const record = h.read('PURStorage.readArchive(storage)[0]');
  h.read(`(() => {
    const currentRates = PURStorage.readSettings(storage, DEFAULT);
    const company = PUROffers.supplierFor(j, currentRates);
    company.contractTemplate = 'Aktuální schválený firemní vzor';
    settingsRates = currentRates;
    loaded.save(state, { writeSettings: true, settingsRates: currentRates });
  })()`);
  await h.act('ux-info-' + record.id);
  await h.act('quote-accept-' + record.id);
  assert.ok(h.by('officeContract'), 'Smlouva opens its preparation directly');
  assert.equal(h.jobs.size, 1);
  const job = [...h.jobs.values()][0];
  assert.equal(job.archiveId, record.id);
  assert.equal(job.s.client.name, record.state.job.customer);
  assert.equal(job.s.no, record.state.job.number);
  assert.equal(job.contractTemplate, 'Aktuální schválený firemní vzor');
  assert.equal(h.root.querySelector('.orderHeading [data-act=confirm]'), null);
  assert.equal(h.root.querySelectorAll('#officeContract [data-act=confirm]').length, 1);
  const acceptedFile = h.blobs.get(job.documents.find(file => file.kind === 'offer').id);
  assert.equal(await acceptedFile.blob.text(), await h.quoteFiles.get(record.pdf.id).text());
  h.document.getElementById('uxOffers').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  assert.match(h.by('entries').textContent, /Propojeno se zakázkou/);
  await h.act('ux-info-' + record.id);
  assert(h.root.querySelector('[data-act="offer-job-' + job.id + '"]'));
  h.by('find').value = 'N-2026-102';
  h.by('find').dispatchEvent(new h.dom.Event('input', { bubbles: true }));
  assert.equal(h.root.querySelectorAll('.offerRow').length, 1);
  await h.act('offer-job-' + job.id);
  assert.equal(h.by('pageHeading').textContent, 'Přijatá nabídka');
});

test('an incomplete historical offer opens a new revision before a contract can be created', async t => {
  const h = await ordersHarness();
  t.after(h.dispose);
  const old = h.read(`(() => {
    const snapshot = copy(state);
    snapshot.job.customer = '';
    snapshot.job.number = '';
    snapshot.job.address = '';
    const calculation = calculate(snapshot.job,snapshot.rates);
    const model = PUROffers.createOffer(snapshot.job,snapshot.rates,calculation,compareVariants(snapshot.job,snapshot.rates));
    return PURStorage.addToArchive(storage,snapshot,model,calculation);
  })()`);
  h.document.getElementById('uxOffers').click();
  await h.settle(() => Boolean(h.root.querySelector('.offerRow')));
  await h.act('ux-info-' + old.id);
  await h.act('quote-accept-' + old.id);
  assert.match(h.by('modalHeading').textContent, /novou verzi/);
  assert.equal(h.by('acceptedOn'), null);
  assert.equal(h.jobs.size, 0);
  await h.act('ux-complete-' + old.id);
  assert.equal(h.read('state.draftMeta.baseQuoteId'), old.id);
  assert.equal(h.read('PURStorage.readArchive(storage).length'), 1);
  assert.equal(h.read('PURStorage.readArchive(storage)[0].state.job.customer'), '');
});

for (const failed of [false, true]) test('offer register explains a pending PDF and shows its ' + (failed ? 'failure' : 'completion') + ' without changing drafts', async t => {
  const h = await ordersHarness();
  t.after(h.dispose);
  let finishPdf, rejectPdf;
  h.window.makeOfferPdf = () => new Promise((resolve, reject) => { finishPdf = resolve; rejectPdf = reject; });
  for (const [id, value] of [['job_customer','Pomalé PDF'],['job_number','N-2026-103'],['job_address','Jeseník'],['job_distance',50]]) h.input(id, value);
  const id = h.read('state.draftMeta.id');
  const pending = h.document.getElementById('saveJob').onclick();
  await h.settle(() => Boolean(finishPdf));
  h.document.getElementById('uxOffers').click();
  await h.settle(() => Boolean(h.root.querySelector('[data-act=new-offer]')));
  await h.act('new-offer');
  assert.equal(h.read('state.draftMeta.id'), id);
  assert(!h.by('problem').hidden);
  assert.match(h.by('problem').textContent, /dokončuje verze nabídky/);
  if (failed) rejectPdf(Error('PDF se nepodařilo sestavit.'));
  else finishPdf(new Blob(['%PDF-finished'], { type: 'application/pdf' }));
  await pending;
  await h.settle();
  assert.equal(h.read('state.draftMeta.id'), id);
  assert.equal(h.root.querySelectorAll('.offerRow').length, failed ? 0 : 1);
  if (failed) {
    assert(!h.by('problem').hidden);
    assert.match(h.by('problem').textContent, /Verzi nabídky se nepodařilo uložit/);
  } else {
    assert(h.by('problem').hidden);
    assert.equal(h.root.querySelectorAll('.draftRow').length, 0);
  }
});
