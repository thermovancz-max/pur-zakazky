'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../js/storage.js');
const { DEFAULT } = require('../js/calculator.js');
const { sharedWorkspace, sharedApp, memoryStorage, until } = require('./helpers/shared-workspace-harness.cjs');
const copy = value => JSON.parse(JSON.stringify(value));

function offlineDraft() {
  const local = memoryStorage(), loaded = S.load(local, DEFAULT, '2026-12-21');
  Object.assign(loaded.state.job, { customer: 'Dříve offline zákazník', address: 'Krnov', distance: 0 });
  loaded.save(loaded.state);
  return { local, loaded, original: copy(loaded.state) };
}

test('an offline number collision reaches the active editor and manual correction completes real shared synchronization', async t => {
  const remote = await sharedWorkspace();
  await remote.archive.reserveOfferNumber({ seriesId: 'company-existing-offer' });
  const { local, original } = offlineDraft();
  const app = sharedApp(remote, Object.fromEntries(local.values)); t.after(app.dispose);
  await until(() => app.statuses.some(status => status.code === 'OFFER_NUMBER_CONFLICT'));
  const rejected = app.statuses.find(status => status.code === 'OFFER_NUMBER_CONFLICT');
  assert.equal(rejected.pending, true);
  assert.equal(rejected.bootstrapReady, true);
  assert.match(rejected.message, /Číslo nabídky.*jiná nabídka/);
  assert.equal(remote.traffic.filter(row => row.url === '/api/workspace' && row.method === 'POST').length, 1);
  assert.equal(app.read('numberingReady'), true, 'A rejected upload must not deadlock number confirmation');
  await until(() => app.read('numberRequests.size') === 0);
  const before = S.readDraftRecords(app.localStorage).find(row => row.id === original.draftMeta.id);
  assert.deepEqual({ job: before.job, rates: before.rates }, { job: original.job, rates: original.rates });
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  assert.equal(S.readArchive(app.localStorage).length, 0);

  app.input('job_number', 'N0002');
  const retry = app.document.querySelector('[data-offer-number-retry]');
  assert.ok(retry, 'The corrected number can be confirmed from the visible save requirements');
  retry.click();
  await until(() => app.read('offerNumbers.confirmed(state.draftMeta.seriesId, j.number)'));
  await app.window.purCloud.flush();
  assert.equal(app.document.getElementById('saveJob').disabled, false);
  assert.equal(app.statuses.at(-1).error, false);
  assert.equal(app.window.purCloud.draftState(original.draftMeta.id), 'saved');
  const saved = (await remote.archive.workspace()).items.find(row => row.key === 'draft:' + original.draftMeta.id).value;
  assert.equal(saved.meta.seriesId, original.draftMeta.seriesId);
  assert.deepEqual({ ...saved.job, number: original.job.number }, original.job);
  assert.deepEqual(saved.rates, original.rates);
  assert.equal(saved.job.number, 'N0002');
  assert.equal((await remote.archive.reserveOfferNumber({ seriesId: original.draftMeta.seriesId })).number, 'N0002');
  assert.equal((await remote.archive.reserveOfferNumber({ seriesId: 'company-existing-offer' })).number, 'N0001');
});

test('a different central number for the same series is reported without changing the historical offer or PDF reference', async t => {
  const remote = await sharedWorkspace();
  const { local, loaded, original } = offlineDraft();
  await remote.archive.reserveOfferNumber({ seriesId: original.draftMeta.seriesId, preferredNumber: 'N0007' });
  const historical = {
    id: 'already-issued', seriesId: original.draftMeta.seriesId, revision: 1, versionId: 'already-issued',
    state: copy(original), quote: { price: 1200, supplier: 'Historický dodavatel' }, savedAt: '2026-12-21T09:00:00.000Z',
    pdf: { id: 'c2a2fab0-83c0-4b56-a2b9-7ef24e7ad3b1', name: 'N0001-V01.pdf', size: 31 },
  };
  local.setItem(S.KEYS.archive, JSON.stringify([historical]));
  loaded.state.draftMeta.baseQuoteId = historical.id; loaded.save(loaded.state);
  const archiveBefore = local.getItem(S.KEYS.archive);
  const app = sharedApp(remote, Object.fromEntries(local.values)); t.after(app.dispose);
  await until(() => app.statuses.some(status => status.code === 'OFFER_NUMBER_MISMATCH'));
  assert.equal(app.read('numberingReady'), true);
  await until(() => app.read('numberRequests.size') === 0);
  assert.equal(app.read('j.number'), 'N0001');
  assert.equal(app.document.getElementById('saveJob').disabled, true);
  assert.equal(app.document.querySelector('[data-offer-number-resolve]'), null, 'An issued series cannot be automatically renumbered');
  const requestsBefore = remote.traffic.filter(row => row.url === '/api/workspace/offer-number').length;
  await app.read('ensureSharedNumber({retry:true,reassign:true})');
  assert.equal(remote.traffic.filter(row => row.url === '/api/workspace/offer-number').length, requestsBefore);
  assert.equal(app.localStorage.getItem(S.KEYS.archive), archiveBefore);
  assert.equal(remote.traffic.some(row => row.url.startsWith('/api/evidence/')), false, 'Error recovery must not replace the original PDF');
  assert.equal((await remote.archive.reserveOfferNumber({ seriesId: original.draftMeta.seriesId })).number, 'N0007');
});

for (const scenario of [
  { code: 'OFFER_NUMBER_CONFLICT', label: /Přidělit nové číslo/, expected: 'N0002' },
  { code: 'OFFER_NUMBER_MISMATCH', label: /Převzít firemní číslo/, expected: 'N0007' },
]) {
  test(scenario.code + ': the explicit recovery action corrects only the unpublished active draft', async t => {
    const remote = await sharedWorkspace(), { local, original } = offlineDraft();
    await remote.archive.reserveOfferNumber(scenario.code === 'OFFER_NUMBER_CONFLICT'
      ? { seriesId: 'company-existing-offer' }
      : { seriesId: original.draftMeta.seriesId, preferredNumber: scenario.expected });
    const app = sharedApp(remote, Object.fromEntries(local.values)); t.after(app.dispose);
    await until(() => !!app.document.querySelector('[data-offer-number-resolve]'));
    assert.equal(app.read('numberErrorCodes.get(state.draftMeta.seriesId)'), scenario.code);
    assert.equal(app.document.getElementById('saveJob').disabled, true);
    const resolve = app.document.querySelector('[data-offer-number-resolve]');
    assert.match(resolve.textContent, scenario.label);
    resolve.click();
    await until(() => app.read('j.number') === scenario.expected && app.read('numberRequests.size') === 0);
    await app.window.purCloud.flush();
    assert.equal(app.document.getElementById('saveJob').disabled, false);
    assert.equal(app.statuses.at(-1).error, false);
    assert.equal(app.document.getElementById('job_number').readOnly, true);
    assert.equal(app.read('state.draftMeta.id'), original.draftMeta.id);
    assert.equal(app.read('state.draftMeta.seriesId'), original.draftMeta.seriesId);
    const saved = (await remote.archive.workspace()).items.find(row => row.key === 'draft:' + original.draftMeta.id).value;
    assert.equal(saved.job.number, scenario.expected);
    assert.deepEqual({ ...saved.job, number: original.job.number }, original.job);
    assert.deepEqual(saved.rates, original.rates);
    assert.equal(S.readArchive(app.localStorage).length, 0, 'Correction does not itself issue a version or PDF');
    assert.equal(remote.traffic.some(row => row.url.startsWith('/api/evidence/')), false);
    assert.ok(remote.traffic.some(row => row.url === '/api/workspace/offer-number' && row.result?.number === scenario.expected && !Object.hasOwn(row.body, 'preferredNumber')));
  });
}

test('a late number-recovery response cannot renumber a version issued meanwhile in another tab', async t => {
  const remote = await sharedWorkspace(), { local, original } = offlineDraft();
  await remote.archive.reserveOfferNumber({ seriesId: 'company-existing-offer' });
  const app = sharedApp(remote, Object.fromEntries(local.values)); t.after(app.dispose);
  await until(() => !!app.document.querySelector('[data-offer-number-resolve]'));
  let release, started = false;
  const gate = new Promise(resolve => { release = resolve; });
  remote.beforeRequest = request => {
    if (request.url === '/api/workspace/offer-number' && !Object.hasOwn(request.body, 'preferredNumber')) {
      started = true;
      return gate;
    }
  };
  t.after(() => release());
  app.document.querySelector('[data-offer-number-resolve]').click();
  await until(() => started);
  const issued = { id: 'issued-in-another-tab', seriesId: original.draftMeta.seriesId, revision: 1,
    state: copy(original), quote: { price: 1200, supplier: 'Původní dodavatel' }, savedAt: '2026-12-21T11:00:00.000Z',
    pdf: { id: 'c2a2fab0-83c0-4b56-a2b9-7ef24e7ad3b1', name: 'N0001-V01.pdf', size: 31 } };
  const frozen = JSON.stringify([issued]);
  app.localStorage.setItem(S.KEYS.archive, frozen);
  release();
  await until(() => app.read('numberRequests.size') === 0);
  assert.equal(app.read('j.number'), 'N0001');
  assert.equal(app.localStorage.getItem(S.KEYS.archive), frozen);
  assert.equal(app.document.querySelector('[data-offer-number-resolve]'), null);
  assert.match(app.document.getElementById('saveRequirements').textContent, /Mezitím vznikla vydaná verze/);
  assert.equal(app.document.getElementById('saveJob').disabled, true);
});
