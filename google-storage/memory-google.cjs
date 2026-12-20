'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');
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
      this.columns = 26;
    }
    setName(name) {
      this.name = name;
    }
    setFrozenRows() {}
    setColumnWidths() {}
    getMaxRows() {
      return this.max;
    }
    getMaxColumns() {
      return this.columns;
    }
    deleteColumns(at, n) {
      assert.equal(at + n, this.columns + 1);
      assert.equal(this.rows.length, 0);
      this.columns -= n;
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
      gzip: (b) => ctx.Utilities.newBlob(gzipSync(b.bytes)),
      ungzip: (b) => ctx.Utilities.newBlob(gunzipSync(b.bytes)),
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

module.exports = { memoryGoogle };
