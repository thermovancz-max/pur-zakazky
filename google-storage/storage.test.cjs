'use strict';
const { memoryGoogle } = require('./memory-google.cjs');
const { randomUUID, randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const test = require('node:test');
const orders = require('../js/order-store.js');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');

function makeRecord(number = 'N-2026-001') {
  const s = storage.defaults(calc.DEFAULT);
  Object.assign(s.job, {
    number,
    customer: '=1+1',
    address: 'Testovací 123',
    date: '2026-12-20',
    quantityMode: 'cycles',
    cycleCount: 2819,
  });
  const record = orders.create(orders.snapshot(s), '2026-12-20');
  record.version = 3;
  record.form.extra = 'Příliš žluťoučký kůň. '.repeat(2100);
  const file = {
    id: randomUUID(),
    mimeType: 'application/pdf',
    base64: Buffer.from('%PDF-1.7\nsyntetický podpis\n%%EOF').toString('base64'),
  };
  record.documents.push({ id: file.id, kind: 'offer', name: 'nabídka.pdf', at: new Date().toISOString() });
  // The actual wire format omits optional undefined fields (e.g. finalDepth for PUR).
  return {
    record: JSON.parse(JSON.stringify(record)),
    files: [file],
    expectedVersion: 0,
    requestId: randomUUID(),
  };
}
function workspaceChanges(id = 'ml-9q') {
  const state = storage.defaults(calc.DEFAULT);
  state.job.customer = '=Výpočet pouze jako text';
  return [
    { key: 'settings', expectedVersion: 0, value: { version: 1, rates: state.rates } },
    {
      key: 'draft',
      expectedVersion: 0,
      value: {
        version: 1,
        job: state.job,
        customerAres: { ico: '11111111', fields: { customer: 'Žďárský zákazník' } },
      },
    },
    {
      key: 'quote:' + id,
      expectedVersion: 0,
      value: {
        id,
        state,
        quote: { price: 7894.33, total: 9552.14 },
        savedAt: '2026-12-20T19:00:00.000Z',
      },
    },
  ];
}

test('Independent draft records round-trip through the real adapter and preserve optimistic concurrency per concept', async () => {
  const db = memoryGoogle();
  db.ctx.setup();
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const archive = googleArchive({ endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: db.values.get('PUR_STORAGE_SECRET'), fetchImpl: db.fetchImpl });
  const makeDraft = (id, name) => {
    const state = storage.defaults(calc.DEFAULT);
    state.job.customer = name;
    return { version: 1, id, job: state.job, rates: state.rates,
      meta: { id, seriesId: id, baseQuoteId: null, archived: false,
        createdAt: '2026-12-21T10:00:00.000Z', updatedAt: '2026-12-21T10:00:00.000Z' } };
  };
  const a = makeDraft('draft-a', 'První klient'), b = makeDraft('draft-b', 'Druhý klient');
  await archive.saveWorkspace({ requestId: randomUUID(), changes: [
    { key: 'draft:draft-a', expectedVersion: 0, value: a },
    { key: 'draft:draft-b', expectedVersion: 0, value: b },
  ] });
  const rows = new Map((await archive.workspace()).items.map(item => [item.key, item]));
  assert.deepEqual(rows.get('draft:draft-a').value, a);
  assert.deepEqual(rows.get('draft:draft-b').value, b);
  a.job.contact = 'Upraveno obchodníkem';
  await archive.saveWorkspace({ requestId: randomUUID(), changes: [
    { key: 'draft:draft-a', expectedVersion: 1, value: a },
  ] });
  await assert.rejects(archive.saveWorkspace({ requestId: randomUUID(), changes: [
    { key: 'draft:draft-a', expectedVersion: 1, value: a },
  ] }), { code: 'CONFLICT' });
  b.meta.archived = true;
  await archive.saveWorkspace({ requestId: randomUUID(), changes: [
    { key: 'draft:draft-b', expectedVersion: 1, value: b },
  ] });
  const finalRows = new Map((await archive.workspace()).items.map(item => [item.key, item]));
  assert.equal(finalRows.get('draft:draft-a').version, 2);
  assert.equal(finalRows.get('draft:draft-b').value.meta.archived, true);
  assert.equal(finalRows.has('draft'), false);
  await assert.rejects(archive.saveWorkspace({ requestId: randomUUID(), changes: [
    { key: 'draft:draft-c', expectedVersion: 0, value: a },
  ] }), { code: 'INVALID' });
});

test('Workspace initializes alongside a live job archive and restores full values and tombstones', async () => {
  const db = memoryGoogle();
  db.ctx.setup();
  const { call, books, tab } = db;
  assert.equal(books.values().next().value.tabs.length, 4);
  assert.equal(call('workspace', { secret: 'wrong' }).error, 'UNAUTHORIZED');
  assert.equal(books.values().next().value.tabs.length, 4);
  const job = makeRecord();
  job.record.archiveId = 'legacy-cached-no-9';
  assert.equal(call('save', job).version, 1);
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const archive = googleArchive({
    endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: db.values.get('PUR_STORAGE_SECRET'),
    fetchImpl: db.fetchImpl,
  });
  assert.deepEqual(await archive.workspace(), { items: [] });
  assert.equal(books.values().next().value.tabs.length, 6);
  db.ctx.setup();
  assert.equal(books.values().next().value.tabs.length, 6);
  const changes = workspaceChanges();
  changes[0].value.rates.testString = 'Příliš žluťoučký kůň úpěl ďábelské ódy.';
  changes[0].value.rates.logo = 'data:image/png;base64,' + randomBytes(1024 * 1024).toString('base64');
  changes[0].value.rates.chpb.logo = 'data:image/png;base64,' + randomBytes(1024 * 1024).toString('base64');
  changes[0].value.rates.contractTemplate = 'Dílo pro {{objednatel}} dle nabídky {{cislo_nabidky}}.';
  changes[0].value.rates.chpb.contractTemplate = 'Podmínky dodavatele pro {{misto_realizace}}.';
  const write = { changes, requestId: randomUUID() };
  assert.deepEqual(await archive.saveWorkspace(write), {
    versions: { settings: 1, draft: 1, 'quote:ml-9q': 1 },
  });
  assert.equal(tab('Kalkulačka — verze').rows.length, 2);
  assert(tab('Kalkulačka — data').rows.length > 10);
  const byKey = new Map((await archive.workspace()).items.map((item) => [item.key, item]));
  for (const { key, value } of changes) assert.deepEqual(byKey.get(key), { key, version: 1, value });
  const remove = {
    changes: [{ key: 'quote:ml-9q', expectedVersion: 1, value: null }],
    requestId: randomUUID(),
  };
  assert.deepEqual(await archive.saveWorkspace(remove), { versions: { 'quote:ml-9q': 2 } });
  assert.deepEqual(
    (await archive.workspace()).items.find((x) => x.key === 'quote:ml-9q'),
    {
      key: 'quote:ml-9q',
      version: 2,
      value: null,
    }
  );
  assert.equal(call('get', { id: job.record.id }).record.s.no, job.record.s.no);
  assert.equal(call('list').items.length, 1);
  assert.equal(call('list').items[0].archiveId, 'legacy-cached-no-9');
});

test('Workspace can reopen the exact archived offer PDF and rejects missing, unrelated and deleted copies', async () => {
  const db = memoryGoogle();
  db.ctx.setup();
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const archive = googleArchive({
    endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: db.values.get('PUR_STORAGE_SECRET'),
    fetchImpl: db.fetchImpl,
  });
  const [change] = workspaceChanges().filter(({ key }) => key.startsWith('quote:'));
  const bytes = Buffer.from('%PDF-1.7\nOriginál nabídky pro tuto zkoušku\n%%EOF');
  const meta = { id: randomUUID(), name: 'nabídka.pdf', size: bytes.length };
  change.value.pdf = meta;
  const write = { changes: [change], requestId: randomUUID() };
  await assert.rejects(archive.saveWorkspace(write), { code: 'MISSING_FILE' });
  await archive.stage(meta.id, meta.id, new Blob([bytes], { type: 'application/pdf' }));
  await assert.rejects(archive.quotePdf(change.value.id), { code: 'NOT_FOUND' });
  await assert.rejects(archive.file(meta.id, meta.id), { code: 'NOT_FOUND' });
  assert.deepEqual(await archive.saveWorkspace(write), { versions: { [change.key]: 1 } });
  assert.deepEqual(await archive.saveWorkspace(write), { versions: { [change.key]: 1 } });
  assert.equal(db.files().length, 1);
  assert.deepEqual((await archive.workspace()).items[0].value.pdf, meta);
  assert.deepEqual(Buffer.from(await (await archive.quotePdf(change.value.id)).arrayBuffer()), bytes);
  const [stored] = db.files();
  const intact = stored.getBlob();
  const changed = Buffer.from(intact.getBytes());
  changed[8] ^= 0x01;
  stored.blob = db.ctx.Utilities.newBlob(changed, intact.type, intact.name);
  await assert.rejects(archive.quotePdf(change.value.id), { code: 'INTEGRITY' });
  stored.blob = intact;
  assert.equal(db.call('workspaceQuotePdf', { key: change.key, secret: 'wrong' }).error, 'UNAUTHORIZED');
  assert.equal(db.call('workspaceQuotePdf', { key: 'settings' }).error, 'INVALID');
  await assert.rejects(archive.quotePdf('neexistent'), { code: 'NOT_FOUND' });
  await archive.saveWorkspace({
    changes: [{ key: change.key, expectedVersion: 1, value: null }],
    requestId: randomUUID(),
  });
  await assert.rejects(archive.quotePdf(change.value.id), { code: 'NOT_FOUND' });
});

test('Archive sizes cover both permitted supplier logos and the maximum contract templates', async () => {
  const db = memoryGoogle();
  db.ctx.setup();
  const firstLogo = 'data:image/png;base64,' + randomBytes(1024 * 1024).toString('base64');
  const secondLogo = 'data:image/png;base64,' + randomBytes(1024 * 1024).toString('base64');
  const template = '李'.repeat(40000);
  const job = makeRecord('N-2026-099');
  const rates = job.record.input.rates;
  Object.assign(rates, { logo: firstLogo, contractTemplate: template });
  Object.assign(rates.chpb, { logo: secondLogo, contractTemplate: template });
  job.record.model.logo = firstLogo;
  job.record.contractTemplate = template;
  assert.ok(Buffer.byteLength(JSON.stringify(job.record)) > 4 * 1024 * 1024);
  assert.deepEqual(db.call('save', job), { ok: true, id: job.record.id, version: 1 });
  const reopened = db.call('get', { id: job.record.id });
  assert.equal(reopened.ok, true);
  assert.deepEqual(reopened.record, job.record);
  const [quoted] = workspaceChanges().filter((row) => row.key.startsWith('quote:'));
  quoted.value.state.rates = rates;
  assert.ok(Buffer.byteLength(JSON.stringify(quoted.value)) <= 3 * 1024 * 1024);
  assert.deepEqual(db.call('saveWorkspace', { changes: [quoted], requestId: randomUUID() }), {
    ok: true, versions: { [quoted.key]: 1 },
  });
  assert.deepEqual(db.call('workspace').items[0].value, quoted.value);
});

test('Workspace commits batches atomically and recovers data-only writes and lost replies', () => {
  const { call, flags, tab, ctx } = memoryGoogle();
  ctx.setup();
  assert.deepEqual(call('workspace'), { ok: true, items: [] });
  const journal = tab('Kalkulačka — verze');
  const parts = tab('Kalkulačka — data');
  const write = { changes: workspaceChanges(), requestId: randomUUID() };
  flags.fail = parts.name;
  assert.equal(call('saveWorkspace', write).error, 'STORAGE_ERROR');
  assert.equal(parts.rows.length, 1);
  flags.fail = journal.name;
  assert.equal(call('saveWorkspace', write).error, 'STORAGE_ERROR');
  assert(parts.rows.length > 1);
  const stagedRows = parts.rows.length;
  assert.equal(journal.rows.length, 1);
  assert.deepEqual(call('workspace').items, []);
  const reply = call('saveWorkspace', write);
  assert.equal(reply.ok, true);
  assert.equal(parts.rows.length, stagedRows);
  assert.equal(journal.rows.length, 2);
  assert.deepEqual(call('saveWorkspace', write), reply);
  assert.equal(parts.rows.length, stagedRows);
  assert.equal(journal.rows.length, 2);

  const fresh = workspaceChanges();
  fresh[1].expectedVersion = 1;
  fresh[1].value.job.customer = 'Po potvrzení';
  const stale = fresh[0];
  assert.deepEqual(call('saveWorkspace', { changes: [fresh[1], stale], requestId: randomUUID() }), {
    ok: false,
    error: 'CONFLICT',
    key: 'settings',
    version: 1,
  });
  assert.equal(journal.rows.length, 2);
  assert.equal(
    call('workspace').items.find((x) => x.key === 'draft').value.job.customer,
    '=Výpočet pouze jako text'
  );
  assert.deepEqual(call('saveWorkspace', { changes: [fresh[1]], requestId: randomUUID() }).versions, {
    draft: 2,
  });
  assert.deepEqual(
    call('saveWorkspace', write),
    reply,
    'old retries return first receipt without reversing the later edit'
  );
  assert.equal(call('workspace').items.find((x) => x.key === 'draft').value.job.customer, 'Po potvrzení');

  const altered = structuredClone(write);
  altered.changes[1].value.job.customer = 'Jiný požadavek';
  assert.equal(call('saveWorkspace', altered).error, 'IDEMPOTENCY_CONFLICT');
});

test('Workspace rejects invalid keys, incompatible values, oversize data and changed chunks', async () => {
  const db = memoryGoogle();
  db.ctx.setup();
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const archive = googleArchive({
    endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: db.values.get('PUR_STORAGE_SECRET'),
    fetchImpl: db.fetchImpl,
  });
  const write = (changes, requestId = randomUUID()) => ({ changes, requestId });
  const [settings, draft, offer] = workspaceChanges();
  for (const values of [
    [{ ...settings, key: '__proto__' }],
    [{ ...settings, value: null }],
    [{ ...draft, value: { version: 2, job: {} } }],
    [{ ...offer, key: 'quote:another' }],
    [settings, settings],
  ]) {
    assert.equal(db.call('saveWorkspace', write(values)).error, 'INVALID');
    await assert.rejects(archive.saveWorkspace(write(values)), { code: 'INVALID' });
  }
  const hugeDraft = { ...draft, value: { version: 1, job: { text: 'é'.repeat((3 * 1024 * 1024) / 2) } } };
  await assert.rejects(archive.saveWorkspace(write([hugeDraft])), { code: 'TOO_LARGE' });
  assert.equal(db.call('saveWorkspace', write([hugeDraft])).error, 'TOO_LARGE');
  assert.equal(db.call('saveWorkspace', write([draft])).ok, true);
  await assert.rejects(archive.saveWorkspace(write([draft])), { code: 'CONFLICT', key: 'draft', version: 1 });
  const row = db.tab('Kalkulačka — data').rows[1];
  row[3] = row[3].substring(0, row[3].length - 4) + 'AAAA';
  await assert.rejects(archive.workspace(), { code: 'INTEGRITY' });
});

test('Only manual setup provisions a private sheet, and is safe to repeat', () => {
  const { ctx, call, books, assets, values, flags } = memoryGoogle();
  assert.equal(call('list', { secret: 'wrong' }).error, 'UNAUTHORIZED');
  assert.equal(call('setup').error, 'INVALID');
  assert.equal(call('list').error, 'STORAGE_ERROR');
  assert.equal(books.size, 0);
  assert.deepEqual(ctx.setup(), ctx.setup());
  assert.equal(books.size, 1);
  assert.equal(assets.size, 2);
  assert.equal([...books.values()][0].tabs.length, 4);
  flags.locked = true;
  assert.equal(call('list').error, 'BUSY');
  flags.locked = false;
  assets.get(values.get('PUR_ROOT_ID')).sharing = 'public';
  assert.equal(call('list').error, 'INTEGRITY');
});

test('Original record, contract changes, signed PDF and photos survive retrieval, duplicates and stale writes', () => {
  const { ctx, call, files, tab } = memoryGoogle();
  ctx.setup();
  const req = makeRecord(),
    { record: r } = req,
    id = r.id,
    file = req.files[0];
  const saved = call('save', req);
  assert.deepEqual(saved, { ok: true, id, version: 1 });
  assert.equal(tab('Zakázky').rows[1][2], '\u200b=1+1');
  assert(tab('Data').rows.length > 3);
  assert.deepEqual(call('get', { id }).record, r);
  assert.equal(call('get', { id }).record.s.u, 'cyklů');
  assert.deepEqual(call('file', { id, fileId: file.id }).file, file);
  assert.equal(call('save', { ...req, requestId: randomUUID() }).error, 'CONFLICT');
  assert.equal(call('save', { ...req, record: { ...r, version: 20 } }).error, 'IDEMPOTENCY_CONFLICT');
  assert.equal(call('save', makeRecord()).error, 'DUPLICATE');
  assert.equal(files().length, 1);
  const photo = {
    id: randomUUID(),
    mimeType: 'image/png',
    base64: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64'),
  };
  const signed = { ...file, id: randomUUID() };
  for (const f of [photo, signed]) {
    assert(call('stage', { id, file: f }).ok);
    assert(call('stage', { id, file: f }).ok);
    assert.equal(call('file', { id, fileId: f.id }).error, 'NOT_FOUND');
  }
  assert.equal(files().length, 3);
  const next = structuredClone(r);
  next.version++;
  next.phase = 4;
  next.visit = { from: '2026-12-21', to: '2026-12-22' };
  next.documents.push(
    { id: photo.id, name: 'foto.png', kind: 'photo' },
    { id: signed.id, name: 'podepsano.pdf', kind: 'protocol' }
  );
  next.reports = [{ document: signed.id, signedAt: new Date().toISOString(), fields: { outcome: 'defect' } }];
  const save2 = { requestId: randomUUID(), record: next, expectedVersion: 1 };
  assert.deepEqual(call('save', save2), { ok: true, id, version: 2 });
  assert.deepEqual(call('save', req), saved);
  assert.deepEqual(call('get', { id }).record, next);
  assert.equal(call('list').items[0].version, 2);
  assert.equal(call('list').items[0].from, next.visit.from);
  assert.equal(tab('Zakázky').rows.length, 2);
  assert.equal(tab('Zakázky').rows[1][7], 2);
  for (const f of [file, signed, photo]) assert.deepEqual(call('file', { id, fileId: f.id }).file, f);
  const changed = structuredClone(next);
  changed.reports[0].fields.outcome = 'clean';
  assert.equal(
    call('save', { expectedVersion: 2, requestId: randomUUID(), record: changed }).error,
    'INTEGRITY'
  );
});
test('Retries repair interrupted writes in Drive, data, commit marker and summary without duplicate jobs or files', () => {
  for (const failed of ['Soubory', 'Data', 'Verze', 'Zakázky']) {
    const req = makeRecord();
    const id = req.record.id;
    const db = memoryGoogle();
    db.ctx.setup();
    db.flags.fail = failed;
    assert.equal(db.call('save', req).error, 'STORAGE_ERROR');
    const writtenChunks = db.tab('Data').rows.length;
    assert.equal(db.call('list').items.length, failed === 'Zakázky' ? 1 : 0);
    assert.deepEqual(db.call('save', req), { ok: true, id, version: 1 });
    if (writtenChunks > 1) assert.equal(db.tab('Data').rows.length, writtenChunks);
    assert.equal(db.files().length, 1);
    assert.equal(db.tab('Verze').rows.length, 2);
    assert.equal(db.tab('Zakázky').rows.length, 2);
    assert.deepEqual(db.call('get', { id }).record, req.record);
  }
});
test('No public or foreign documents, no altered binary and no unlinked file downloads', () => {
  const db = memoryGoogle();
  db.ctx.setup();
  const { call } = db;
  const req = makeRecord(),
    id = req.record.id,
    f = req.files[0];
  assert.equal(call('save', { ...req, files: [] }).error, 'MISSING_FILE');
  assert.equal(call('stage', { id, file: { ...f, mimeType: 'image/png' } }).error, 'INVALID');
  assert.equal(call('stage', { id, file: { ...f, base64: 'YQ==' } }).error, 'INVALID');
  assert.equal(
    call('stage', { id, file: { ...f, base64: 'a'.repeat(16 * 1024 * 1024 + 4) } }).error,
    'TOO_LARGE'
  );
  assert(call('save', req).ok);
  assert.equal(call('stage', { id: randomUUID(), file: f }).error, 'INTEGRITY');
  const obj = db.files()[0],
    parent = obj.parent,
    get = () => call('file', { id, fileId: f.id });
  obj.sharing = 'public';
  assert.equal(get().error, 'INTEGRITY');
  obj.sharing = 'private';
  obj.parent = parent.parent;
  assert.equal(get().error, 'INTEGRITY');
  obj.parent = parent;
  const original = obj.blob;
  obj.blob = db.ctx.Utilities.newBlob(Buffer.alloc(obj.getSize()), f.mimeType, 'other');
  assert.equal(get().error, 'INTEGRITY');
  obj.blob = original;
  db.tab('Data').rows[1][3] += 'x';
  assert.equal(call('get', { id }).error, 'INTEGRITY');
});

test('Real server adapter and Apps Script exchange a complete record and exact PDF bytes offline', async () => {
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const { ctx, values, fetchImpl, files } = memoryGoogle();
  ctx.setup();
  const api = googleArchive({
    endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: values.get('PUR_STORAGE_SECRET'),
    fetchImpl,
  });
  const {
    record,
    files: [pdf],
  } = makeRecord();
  const blob = new Blob([Buffer.from(pdf.base64, 'base64')], { type: pdf.mimeType });
  const opts = { expectedVersion: 0, requestId: api.requestId(), attachments: [{ id: pdf.id, blob }] };
  const v1 = await api.save(record, opts);
  assert.deepEqual(await api.save(record, opts), v1);
  assert.equal((await api.list())[0].id, record.id);
  assert.deepEqual(await api.get(record.id), { record, version: 1 });
  const remote = await api.file(record.id, pdf.id);
  assert.equal(remote.type, blob.type);
  assert.deepEqual(await remote.arrayBuffer(), await blob.arrayBuffer());
  assert.equal(files().length, 1);
  await assert.rejects(api.save(record, { ...opts, requestId: api.requestId() }), {
    code: 'CONFLICT',
    version: 1,
  });
});
