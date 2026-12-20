'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const test = require('node:test');
const orders = require('../js/order-store.js');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');

function memoryGoogle() {
  const values = new Map(),
    assets = new Map(),
    books = new Map();
  const flags = { locked: false, fail: null };
  const secret = randomBytes(32).toString('hex');
  values.set('PUR_STORAGE_SECRET', secret);
  const props = { getProperty: (k) => values.get(k) || null, setProperty: (k, v) => values.set(k, v) };
  const iterator = (xs) => ({ hasNext: () => xs.length > 0, next: () => xs.shift() });
  class Item {
    constructor(name, parent) {
      this.id = randomUUID();
      this.name = name;
      this.parent = parent;
      this.sharing = 'private';
      assets.set(this.id, this);
    }
    getName() {
      return this.name;
    }
    getId() {
      return this.id;
    }
    getUrl() {
      return 'fixture/' + this.id;
    }
    getOwner() {
      return { getEmail: () => 'owner@example.invalid' };
    }
    getEditors() {
      return [];
    }
    getViewers() {
      return [];
    }
    isTrashed() {
      return false;
    }
    getSharingAccess() {
      return this.sharing;
    }
    getParents() {
      return iterator(this.parent ? [this.parent] : []);
    }
    moveTo(folder) {
      this.parent = folder;
      return this;
    }
    getBlob() {
      return this.blob;
    }
    getMimeType() {
      return this.blob.type;
    }
    getSize() {
      return this.blob.bytes.length;
    }
  }
  class Folder extends Item {
    createFolder(name) {
      return new Folder(name, this);
    }
    createFile(blob) {
      const f = new Item(blob.name, this);
      f.blob = blob;
      return f;
    }
    children(name, folder) {
      return iterator(
        [...assets.values()].filter(
          (i) => i.name === name && i.parent === this && i instanceof Folder === folder
        )
      );
    }
    getFoldersByName(name) {
      return this.children(name, true);
    }
    getFilesByName(name) {
      return this.children(name, false);
    }
  }
  class Tab {
    constructor(name) {
      this.name = name;
      this.rows = [];
      this.max = 2;
    }
    setName(name) {
      this.name = name;
    }
    setFrozenRows() {}
    setColumnWidths() {}
    getMaxRows() {
      return this.max;
    }
    insertRowsAfter(at, n) {
      assert.equal(at, this.max);
      this.max += n;
    }
    getLastRow() {
      return this.rows.length;
    }
    getRange(row, col, len, width) {
      const tab = this;
      assert(row >= 1 && col === 1 && len > 0 && len + row - 1 <= this.max);
      return {
        setFontWeight() {
          return this;
        },
        setNumberFormat() {
          return this;
        },
        setValues(v) {
          if (flags.fail === tab.name) {
            flags.fail = null;
            throw new Error('injected failure');
          }
          assert.equal(v.length, len);
          v.forEach((xs, i) => {
            assert.equal(xs.length, width);
            for (const x of xs) if (typeof x === 'string') assert(!x.startsWith('=') && x.length < 50000);
            tab.rows[row + i - 1] = [...xs];
          });
          return this;
        },
        getValues() {
          return Array.from({ length: len }, (_, i) => (tab.rows[row + i - 1] || []).slice(0, width));
        },
      };
    }
  }
  class Book extends Item {
    constructor(name) {
      super(name);
      this.tabs = [new Tab('List 1')];
      books.set(this.id, this);
    }
    getSheets() {
      return this.tabs;
    }
    getSheetByName(n) {
      return this.tabs.find((s) => s.name === n);
    }
    insertSheet(n) {
      const tab = new Tab(n);
      this.tabs.push(tab);
      return tab;
    }
  }
  const ctx = vm.createContext({
    PropertiesService: { getScriptProperties: () => props },
    SpreadsheetApp: { create: (n) => new Book(n), openById: (id) => books.get(id), flush: () => {} },
    DriveApp: {
      Access: { PRIVATE: 'private' },
      createFolder: (n) => new Folder(n),
      getFolderById: (id) => assets.get(id),
      getFileById: (id) => assets.get(id),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => (flags.locked ? false : (flags.locked = true)),
        releaseLock: () => {
          flags.locked = false;
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ setMimeType: () => s }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (alg, data) => createHash(alg).update(Buffer.from(data)).digest(),
      base64Encode: (b) => Buffer.from(b).toString('base64'),
      base64Decode: (b) => [...new Int8Array(Buffer.from(b, 'base64'))],
      newBlob: (b, type, name) => ({
        name,
        type,
        bytes: Buffer.from(b),
        getBytes: () => [...new Int8Array(Buffer.from(b))],
        getDataAsString: () => Buffer.from(b).toString('utf8'),
      }),
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'Code.gs'), 'utf8'), ctx);
  const call = (action, args = {}) => {
    const contents = JSON.stringify({ secret, action, ...args });
    return JSON.parse(
      ctx.doPost({
        postData: { type: 'application/json; charset=utf-8', length: Buffer.byteLength(contents), contents },
      })
    );
  };
  const tab = (name) => [...books.values()][0].getSheetByName(name);
  const fetchImpl = async (_url, init) => {
    const text = ctx.doPost({
      postData: {
        type: init.headers['Content-Type'],
        length: Buffer.byteLength(init.body),
        contents: init.body,
      },
    });
    return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8' } });
  };
  return {
    call,
    ctx,
    flags,
    assets,
    books,
    values,
    tab,
    files: () => [...assets.values()].filter((a) => a.blob),
    fetchImpl,
  };
}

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
