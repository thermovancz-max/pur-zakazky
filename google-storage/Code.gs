// PUR — private Google Sheets + Drive adapter. Copy only this file into a standalone Apps Script project.
// All HTTP requests arrive from the application server. No secret, Drive ID or OAuth token goes in a URL.
const PUR_ = {
  index: ['ID', 'Zakázka', 'Zákazník', 'Stav', 'Od', 'Do', 'K úhradě vč. DPH', 'Verze', 'Změněno UTC'],
  versions: [
    'ID',
    'Verze',
    'Požadavek',
    'Otisk požadavku',
    'Nabídka',
    'První řádek',
    'Částí',
    'SHA-256',
    'Přehled',
  ],
  parts: ['ID', 'Požadavek', 'Pořadí', 'Data UTF-8 / Base64'],
  files: ['ID', 'Soubor', 'Disk', 'MIME', 'Bajtů', 'SHA-256', 'Uloženo UTC'],
  names: { index: 'Zakázky', versions: 'Verze', parts: 'Data', files: 'Soubory' },
  mime: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
  maxFile: 12 * 1024 * 1024,
  maxBatch: 15 * 1024 * 1024,
  maxJson: 5 * 1024 * 1024, // Two supplier logos and the selected logo in the frozen offer model.
  chunk: 32000,
};

const WORKSPACE_ = {
  journal: ['Požadavek', 'Otisk požadavku', 'Změny'],
  parts: ['Požadavek', 'Klíč', 'Část', 'Obsah'],
  names: { journal: 'Kalkulačka — verze', parts: 'Kalkulačka — data' },
  maxChanges: 250,
  maxValueBytes: 3 * 1024 * 1024, // Two 1 MiB supplier logos, plus Base64 and settings.
  maxBatchBytes: 8 * 1024 * 1024,
};

function check_(test, code, version) {
  if (!test) {
    const err = new Error(code || 'INVALID');
    err.pur = { ok: false, error: code || 'INVALID' };
    if (version !== undefined) err.pur.version = version;
    throw err;
  }
}
function locked_(work) {
  const lock = LockService.getScriptLock();
  check_(lock.tryLock(15000), 'BUSY');
  try {
    return work();
  } finally {
    try {
      SpreadsheetApp.flush();
    } finally {
      lock.releaseLock();
    }
  }
}
function private_(item, parent) {
  const owner = item.getOwner();
  check_(owner && !item.isTrashed() && item.getSharingAccess() === DriveApp.Access.PRIVATE, 'INTEGRITY');
  check_(
    item
      .getEditors()
      .concat(item.getViewers())
      .every((u) => u.getEmail() === owner.getEmail()),
    'INTEGRITY'
  );
  if (parent) {
    const parents = item.getParents();
    check_(parents.hasNext() && parents.next().getId() === parent.getId() && !parents.hasNext(), 'INTEGRITY');
  }
  return item;
}

// This function is invoked manually in the owner's editor. It is not exposed as an HTTP action.
function setup() {
  return locked_(() => {
    const props = PropertiesService.getScriptProperties();
    check_(String(props.getProperty('PUR_STORAGE_SECRET') || '').trim().length >= 32, 'UNAUTHORIZED');
    const storage = open_(props, true);
    return { spreadsheet: storage.book.getUrl(), folder: storage.root.getUrl() };
  });
}
function open_(props, setup) {
  const folderId = props.getProperty('PUR_ROOT_ID'),
    sheetId = props.getProperty('PUR_SHEET_ID');
  check_((folderId && sheetId) || (setup && (!sheetId || folderId)), 'STORAGE_ERROR');
  const root = private_(folderId ? DriveApp.getFolderById(folderId) : DriveApp.createFolder('PUR — zakázky'));
  if (!folderId) props.setProperty('PUR_ROOT_ID', root.getId());
  const book = sheetId ? SpreadsheetApp.openById(sheetId) : SpreadsheetApp.create('PUR — evidence zakázek');
  const source = DriveApp.getFileById(book.getId());
  if (!sheetId) {
    source.moveTo(root);
    props.setProperty('PUR_SHEET_ID', book.getId());
    book.getSheets()[0].setName(PUR_.names.index);
  }
  private_(source, root);
  const db = { root, book };
  Object.keys(PUR_.names).forEach((key) => {
    let tab = book.getSheetByName(PUR_.names[key]);
    if (setup && !tab && !props.getProperty('PUR_READY')) tab = book.insertSheet(PUR_.names[key]);
    check_(tab, 'INTEGRITY');
    if (setup && tab.getLastRow() === 0 && !props.getProperty('PUR_READY')) {
      tab.getRange(1, 1, 1, PUR_[key].length).setValues([PUR_[key]]).setFontWeight('bold');
      tab.setFrozenRows(1);
      if (key === 'index') tab.setColumnWidths(1, PUR_[key].length, 175);
    }
    check_(
      tab.getRange(1, 1, 1, PUR_[key].length).getValues()[0].join('|') === PUR_[key].join('|'),
      'INTEGRITY'
    );
    db[key] = tab;
  });
  if (setup) props.setProperty('PUR_READY', '1');
  return db;
}

function doPost(e) {
  let result;
  try {
    const data = e && e.postData;
    check_(data && /^application\/json(?:\s*;|$)/i.test(data.type));
    check_(Math.max(Number(data.length || 0), data.contents.length) <= 24 * 1024 * 1024, 'TOO_LARGE');
    let req;
    try {
      req = JSON.parse(data.contents);
    } catch (_) {
      check_(false);
    }
    const props = PropertiesService.getScriptProperties();
    const secret = props.getProperty('PUR_STORAGE_SECRET');
    check_(secret && secret.trim().length >= 32 && req && req.secret === secret, 'UNAUTHORIZED');
    check_(
      ['save', 'stage', 'list', 'get', 'file', 'workspace', 'saveWorkspace', 'workspaceQuotePdf'].includes(
        req.action
      )
    );
    delete req.secret;
    result = locked_(() => {
      const db = open_(props, false);
      if (req.action === 'workspace' || req.action === 'saveWorkspace' || req.action === 'workspaceQuotePdf')
        return executeWorkspace_(openWorkspace_(props, db.book), req, db);
      return execute_(db, req);
    });
  } catch (err) {
    result = err.pur || { ok: false, error: 'STORAGE_ERROR' };
  }
  return ContentService.createTextOutput(JSON.stringify(result)).setMimeType(ContentService.MimeType.JSON);
}
function rows_(sheet, width) {
  const count = sheet.getLastRow() - 1;
  return count > 0 ? sheet.getRange(2, 1, count, width).getValues() : [];
}
function put_(sheet, at, values) {
  const missing = at + values.length - 1 - sheet.getMaxRows();
  if (missing > 0) sheet.insertRowsAfter(sheet.getMaxRows(), Math.max(100, missing));
  sheet.getRange(at, 1, values.length, values[0].length).setNumberFormat('@').setValues(values);
}
function uuid_(s) {
  check_(typeof s === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(s));
  return s;
}
function digest_(input) {
  return 'sha:' + Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, input));
}
function stable_(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stable_).join(',') + ']';
  return (
    '{' +
    Object.keys(v)
      .sort()
      .map((k) => JSON.stringify(k) + ':' + stable_(v[k]))
      .join(',') +
    '}'
  );
}
function workspaceKey_(key) {
  return (
    key === 'settings' ||
    key === 'draft' ||
    (typeof key === 'string' && /^quote:[A-Za-z0-9_-]{1,100}$/.test(key))
  );
}
function workspaceValue_(key, value) {
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (key === 'settings') return isObject(value) && value.version === 1 && isObject(value.rates);
  if (key === 'draft')
    return (
      isObject(value) &&
      value.version === 1 &&
      isObject(value.job) &&
      (value.customerAres === undefined || isObject(value.customerAres))
    );
  return (
    value === null ||
    (isObject(value) &&
      value.id === key.slice(6) &&
      isObject(value.state) &&
      isObject(value.state.job) &&
      isObject(value.state.rates) &&
      isObject(value.quote) &&
      Number.isFinite(value.quote.price) &&
      (value.pdf === undefined || workspacePdf_(value.pdf)) &&
      (value.savedAt === undefined || typeof value.savedAt === 'string'))
  );
}
function workspacePdf_(pdf) {
  return (
    pdf &&
    typeof pdf.id === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(pdf.id) &&
    typeof pdf.name === 'string' &&
    pdf.name.length > 0 &&
    pdf.name.length <= 180 &&
    Number.isSafeInteger(pdf.size) &&
    pdf.size >= 5 &&
    pdf.size <= PUR_.maxFile
  );
}

function workspacePdfEntry_(files, pdf) {
  // A proposal uploads under its own ID, segregated from accepted job attachments.
  const entry = files.find((row) => row[0] === pdf.id && row[1] === pdf.id);
  check_(entry, 'MISSING_FILE');
  check_(entry[3] === 'application/pdf' && Number(entry[4]) === pdf.size, 'INTEGRITY');
  return entry;
}

// Workspace sheets are initialized under the same lock as archive jobs. Existing pilots
// get the new tabs on their first authenticated call, without changing their job sheets.
function openWorkspace_(props, book) {
  const db = {};
  const ready = props.getProperty('PUR_WORKSPACE_READY') === '1';
  for (const kind of Object.keys(WORKSPACE_.names)) {
    let tab = book.getSheetByName(WORKSPACE_.names[kind]);
    if (!tab && !ready) tab = book.insertSheet(WORKSPACE_.names[kind]);
    check_(tab, 'INTEGRITY');
    const header = WORKSPACE_[kind];
    if (!ready && tab.getLastRow() === 0) {
      if (tab.getMaxColumns() > header.length)
        tab.deleteColumns(header.length + 1, tab.getMaxColumns() - header.length);
      tab.getRange(1, 1, 1, header.length).setValues([header]).setFontWeight('bold');
      tab.setFrozenRows(1);
    }
    check_(tab.getRange(1, 1, 1, header.length).getValues()[0].join('|') === header.join('|'), 'INTEGRITY');
    db[kind] = tab;
  }
  if (!ready) {
    SpreadsheetApp.flush();
    props.setProperty('PUR_WORKSPACE_READY', '1');
  }
  return db;
}

function workspaceIndex_(db) {
  const current = new Map(),
    receipts = new Map();
  const lastPart = db.parts.getLastRow();
  for (const [request, fingerprint, metadata] of rows_(db.journal, WORKSPACE_.journal.length)) {
    check_(typeof request === 'string' && request.startsWith('req:') && !receipts.has(request), 'INTEGRITY');
    check_(typeof fingerprint === 'string' && fingerprint.startsWith('sha:'), 'INTEGRITY');
    check_(typeof metadata === 'string' && metadata.startsWith('m:'), 'INTEGRITY');
    let changes;
    try {
      changes = JSON.parse(metadata.slice(2));
    } catch (_) {
      check_(false, 'INTEGRITY');
    }
    check_(
      Array.isArray(changes) && changes.length > 0 && changes.length <= WORKSPACE_.maxChanges,
      'INTEGRITY'
    );
    const versions = {};
    for (const change of changes) {
      check_(Array.isArray(change) && change.length === 5, 'INTEGRITY');
      const [key, version, start, count, hash] = change;
      check_(workspaceKey_(key) && !(key in versions), 'INTEGRITY');
      const previous = current.get(key);
      check_(Number.isSafeInteger(version) && version === (previous ? previous.version : 0) + 1, 'INTEGRITY');
      check_(
        count === 0
          ? key.startsWith('quote:') && start === 0 && hash === ''
          : Number.isSafeInteger(count) &&
              count > 0 &&
              count <= Math.ceil((WORKSPACE_.maxValueBytes * 4) / 3 / PUR_.chunk) + 1 &&
              Number.isSafeInteger(start) &&
              start >= 2 &&
              start + count - 1 <= lastPart &&
              typeof hash === 'string' &&
              hash.startsWith('sha:'),
        'INTEGRITY'
      );
      current.set(key, { key, version, start, count, hash, request });
      versions[key] = version;
    }
    receipts.set(request, { fingerprint, versions });
  }
  return { current, receipts };
}

function decodeWorkspaceValue_(entry, rows) {
  const encoded = rows
    .map(([request, key, seq, content], index) => {
      check_(
        request === entry.request &&
          key === entry.key &&
          seq !== '' &&
          Number(seq) === index &&
          typeof content === 'string' &&
          content.startsWith('d:'),
        'INTEGRITY'
      );
      return content.slice(2);
    })
    .join('');
  check_(digest_(encoded) === entry.hash, 'INTEGRITY');
  let value;
  try {
    check_(encoded.startsWith('gz:') || encoded.startsWith('js:'), 'INTEGRITY');
    let blob = Utilities.newBlob(Utilities.base64Decode(encoded.slice(3)));
    if (encoded.startsWith('gz:')) blob = Utilities.ungzip(blob);
    check_(blob.getBytes().length <= WORKSPACE_.maxValueBytes, 'INTEGRITY');
    value = JSON.parse(blob.getDataAsString('UTF-8'));
  } catch (_) {
    check_(false, 'INTEGRITY');
  }
  check_(workspaceValue_(entry.key, value), 'INTEGRITY');
  return value;
}

function listWorkspace_(db, current) {
  const items = [];
  const active = [...current.values()].filter((row) => row.count > 0).sort((a, b) => a.start - b.start);
  // Read consecutive live records together. Skip gaps of obsolete payloads and keep
  // each range bounded even after a large migration of local quotes.
  for (let first = 0; first < active.length; ) {
    const start = active[first].start;
    let stop = start + active[first].count,
      next = first + 1;
    while (
      next < active.length &&
      active[next].start === stop &&
      active[next].start + active[next].count - start <= 100
    ) {
      stop += active[next].count;
      next++;
    }
    const rows = db.parts.getRange(start, 1, stop - start, WORKSPACE_.parts.length).getValues();
    for (let i = first; i < next; i++) {
      const entry = active[i];
      const offset = entry.start - start;
      const value = decodeWorkspaceValue_(entry, rows.slice(offset, offset + entry.count));
      items.push({ key: entry.key, version: entry.version, value });
    }
    first = next;
  }
  for (const row of current.values())
    if (row.count === 0) items.push({ key: row.key, version: row.version, value: null });
  return { ok: true, items };
}

function executeWorkspace_(db, req, archive) {
  const { current, receipts } = workspaceIndex_(db);
  if (req.action === 'workspace') return listWorkspace_(db, current);
  if (req.action === 'workspaceQuotePdf') {
    check_(workspaceKey_(req.key) && req.key.startsWith('quote:'));
    const entry = current.get(req.key);
    check_(entry?.count, 'NOT_FOUND');
    const record = decodeWorkspaceValue_(
      entry,
      db.parts.getRange(entry.start, 1, entry.count, WORKSPACE_.parts.length).getValues()
    );
    check_(record.pdf, 'NOT_FOUND');
    const file = workspacePdfEntry_(rows_(archive.files, PUR_.files.length), record.pdf);
    const bytes = readFile_(archive, file);
    return {
      ok: true,
      file: { id: record.pdf.id, mimeType: 'application/pdf', base64: Utilities.base64Encode(bytes) },
    };
  }
  const request = 'req:' + uuid_(req.requestId);
  check_(Array.isArray(req.changes) && req.changes.length > 0 && req.changes.length <= WORKSPACE_.maxChanges);
  const keys = new Set();
  let size = 0;
  const changes = req.changes.map((change) => {
    check_(change && workspaceKey_(change.key) && !keys.has(change.key));
    keys.add(change.key);
    const { key, expectedVersion, value } = change;
    check_(
      Number.isSafeInteger(expectedVersion) &&
        expectedVersion >= 0 &&
        expectedVersion < Number.MAX_SAFE_INTEGER
    );
    check_(workspaceValue_(key, value));
    if (value === null) return { key, expectedVersion, value, encoded: null };
    const blob = Utilities.newBlob(JSON.stringify(value));
    const bytes = blob.getBytes();
    size += bytes.length;
    check_(bytes.length <= WORKSPACE_.maxValueBytes && size <= WORKSPACE_.maxBatchBytes, 'TOO_LARGE');
    const gzip = bytes.length >= 16384 ? Utilities.gzip(blob).getBytes() : [];
    const encoded =
      gzip.length && gzip.length < bytes.length
        ? 'gz:' + Utilities.base64Encode(gzip)
        : 'js:' + Utilities.base64Encode(bytes);
    return { key, expectedVersion, value, encoded };
  });
  // Key order in the JSON transport must not change the idempotency result.
  let fingerprint;
  try {
    fingerprint = digest_(
      stable_(changes.map(({ key, expectedVersion, value }) => [key, expectedVersion, value]))
    );
  } catch (_) {
    check_(false);
  }
  const receipt = receipts.get(request);
  if (receipt) {
    check_(receipt.fingerprint === fingerprint, 'IDEMPOTENCY_CONFLICT');
    return { ok: true, versions: receipt.versions };
  }
  for (const { key, expectedVersion } of changes) {
    const stored = current.get(key);
    const version = stored ? stored.version : 0;
    if (version !== expectedVersion) return { ok: false, error: 'CONFLICT', key, version };
  }
  const pdfs = changes
    .filter(({ key, value }) => key.startsWith('quote:') && value?.pdf)
    .map(({ value }) => value.pdf);
  if (pdfs.length) {
    const files = rows_(archive.files, PUR_.files.length);
    for (const pdf of pdfs) workspacePdfEntry_(files, pdf);
  }

  const parts = [];
  const records = changes.map(({ key, expectedVersion, encoded }) => {
    if (encoded === null) return [key, expectedVersion + 1, 0, 0, ''];
    const offset = parts.length;
    for (let i = 0; i < encoded.length; i += PUR_.chunk)
      parts.push([request, key, i / PUR_.chunk, 'd:' + encoded.slice(i, i + PUR_.chunk)]);
    return [key, expectedVersion + 1, offset, parts.length - offset, digest_(encoded)];
  });
  let start = db.parts.getLastRow() + 1;
  if (parts.length) {
    const prior = start - parts.length;
    // A previous attempt can leave a complete batch of chunks without a receipt.
    // Recover it if it is still the tail, otherwise leave it unreachable.
    if (
      prior >= 2 &&
      db.parts
        .getRange(prior, 1, parts.length, WORKSPACE_.parts.length)
        .getValues()
        .every(
          (row, i) =>
            row.length === parts[i].length &&
            row.every((cell, j) =>
              j === 2 ? cell !== '' && Number(cell) === parts[i][j] : cell === parts[i][j]
            )
        )
    )
      start = prior;
    else put_(db.parts, start, parts);
    SpreadsheetApp.flush();
  }
  for (const row of records) if (row[3]) row[2] += start;
  const meta = 'm:' + JSON.stringify(records);
  check_(meta.length < 49000, 'TOO_LARGE');
  // One receipt row publishes the entire batch. Uncommitted chunks are ignored.
  put_(db.journal, db.journal.getLastRow() + 1, [[request, fingerprint, meta]]);
  SpreadsheetApp.flush();
  const versions = {};
  for (const [key, version] of records) versions[key] = version;
  return { ok: true, versions };
}
function validate_(r) {
  check_(r && r.s && r.s.client && r.s.supplier && r.form && r.input && r.model);
  uuid_(r.id);
  check_(
    typeof r.s.no === 'string' && r.s.no.trim() && typeof r.s.supplier.ico === 'string' && r.s.supplier.ico
  );
  check_(r.sourceKey === JSON.stringify([r.s.supplier.ico, r.s.no.toLowerCase()]));
  check_(Number.isSafeInteger(r.version) && r.version >= 0 && [1, 2, 3, 4].includes(r.phase));
  const v = r.visit || r.form;
  for (const x of [r.reference, r.s.client.name, v.from, v.to])
    check_(typeof x === 'string' && x.length < 1024);
  check_(r.s.totals && Number.isFinite(r.s.totals.total));
  check_(Array.isArray(r.documents) && r.documents.length <= 250 && Array.isArray(r.events));
  const byId = new Map();
  r.documents.forEach((d) => {
    check_(
      d && !byId.has(uuid_(d.id)) && ['offer', 'draft', 'contract', 'protocol', 'photo'].includes(d.kind)
    );
    check_(typeof d.name === 'string' && d.name.length <= 512 && !('blob' in d));
    byId.set(d.id, d);
  });
  check_(Array.isArray(r.reports || []));
  (r.reports || []).forEach((p) => check_(byId.has(p.document) && byId.get(p.document).kind === 'protocol'));
  if (r.phase === 4) check_(r.reports && r.reports.length > 0);
  return byId;
}
function latest_(history) {
  const current = new Map();
  history.forEach((row) => {
    const last = current.get(row[0]);
    if (!last || Number(row[1]) > Number(last[1])) current.set(row[0], row);
  });
  return current;
}
function readRecord_(db, row) {
  check_(row, 'NOT_FOUND');
  const n = Number(row[6]);
  const maxEncoded = 4 * Math.ceil(PUR_.maxJson / 3);
  check_(Number.isInteger(n) && n > 0 && n <= Math.ceil(maxEncoded / PUR_.chunk), 'INTEGRITY');
  const parts = db.parts.getRange(Number(row[5]), 1, n, 4).getValues();
  const encoded = parts
    .map((p, i) => {
      check_(p[0] === row[0] && p[1] === row[2] && Number(p[2]) === i &&
        typeof p[3] === 'string' && p[3].startsWith('d:'), 'INTEGRITY');
      return p[3].slice(2);
    })
    .join('');
  check_(encoded.length <= maxEncoded && digest_(encoded) === row[7], 'INTEGRITY');
  const bytes = Utilities.base64Decode(encoded);
  check_(bytes.length <= PUR_.maxJson, 'INTEGRITY');
  const record = JSON.parse(Utilities.newBlob(bytes).getDataAsString('UTF-8'));
  check_(record.id === row[0], 'INTEGRITY');
  return record;
}
function brief_(r, version) {
  const v = r.visit || r.form;
  return {
    id: r.id,
    reference: r.reference,
    customer: r.s.client.name,
    place: r.s.client.worksite || '',
    offer: r.s.no || '',
    archiveId: r.archiveId || '',
    contract: r.form.no || '',
    outcome: r.form.outcome || '',
    started: !!(r.form.workDate || r.form.done || r.form.cycles || r.form.packs),
    time: v.time || '',
    workerId: (r.visit && r.visit.workerId) || '',
    phase: r.phase,
    version,
    updatedAt: new Date().toISOString(),
    from: v.from,
    to: v.to,
    cancelled: !!r.cancelled,
    total: r.s.totals.total,
  };
}
function project_(db, row) {
  const s = JSON.parse(row[8]);
  const status = s.cancelled
    ? 'Zrušeno'
    : ['', 'Smlouva', 'Realizace', 'Předání', 'Uzavřený protokol'][s.phase];
  const cols = [s.id, s.reference, s.customer, status, s.from, s.to, s.total, s.version, s.updatedAt].map(
    (x) => (typeof x === 'string' && /^[\s\u0000-\u001f]*[=+@-]/.test(x) ? '\u200b' + x : x)
  );
  const index = rows_(db.index, 1).findIndex((a) => a[0] === s.id);
  put_(db.index, index === -1 ? db.index.getLastRow() + 1 : index + 2, [cols]);
}
function execute_(db, req) {
  if (req.action === 'stage') {
    const id = uuid_(req.id),
      f = decode_(req.file);
    addFile_(db, rows_(db.files, PUR_.files.length), id, f);
    return { ok: true, id, fileId: f.id };
  }
  const history = rows_(db.versions, PUR_.versions.length),
    current = latest_(history);
  if (req.action === 'list')
    return {
      ok: true,
      items: Array.from(current.values(), (r) => JSON.parse(r[8])).sort((a, b) =>
        b.updatedAt.localeCompare(a.updatedAt)
      ),
    };
  if (req.action === 'save') return writeRecord_(db, req, history, current);
  const row = current.get(uuid_(req.id)),
    record = readRecord_(db, row);
  if (req.action === 'get') return { ok: true, record, version: Number(row[1]) };
  const fileId = uuid_(req.fileId);
  check_(
    record.documents.some((d) => d.id === fileId),
    'NOT_FOUND'
  );
  const entry = rows_(db.files, PUR_.files.length).find((f) => f[0] === req.id && f[1] === fileId);
  check_(entry, 'MISSING_FILE');
  const bytes = readFile_(db, entry);
  return { ok: true, file: { id: fileId, mimeType: entry[3], base64: Utilities.base64Encode(bytes) } };
}
function writeRecord_(db, req, history, current) {
  const r = req.record,
    docs = validate_(r);
  check_(Number.isSafeInteger(req.expectedVersion) && req.expectedVersion >= 0);
  check_(typeof req.requestId === 'string' && /^[a-zA-Z0-9_.:-]{8,100}$/.test(req.requestId));
  check_(!req.files || Array.isArray(req.files));
  const files = (req.files || []).map(decode_);
  check_(files.reduce((sum, f) => sum + f.bytes.length, 0) <= PUR_.maxBatch, 'TOO_LARGE');
  check_(new Set(files.map((f) => f.id)).size === files.length && files.every((f) => docs.has(f.id)));
  const bytes = Utilities.newBlob(JSON.stringify(r)).getBytes();
  check_(bytes.length <= PUR_.maxJson, 'TOO_LARGE');
  const fingerprint = digest_(
    stable_([req.expectedVersion, r, files.map((f) => [f.id, f.hash, f.mimeType])])
  );
  const key = 'req:' + req.requestId;
  const previous = history.find((h) => h[2] === key),
    row = current.get(r.id);
  if (previous) {
    check_(previous[0] === r.id && previous[3] === fingerprint, 'IDEMPOTENCY_CONFLICT');
    project_(db, row); // If the previous response was lost, also repair the derived list.
    return { ok: true, id: r.id, version: Number(previous[1]) };
  }
  const version = row ? Number(row[1]) : 0;
  check_(version === req.expectedVersion, 'CONFLICT', version);
  const source = digest_(r.sourceKey);
  check_(!history.some((h) => h[4] === source && h[0] !== r.id), 'DUPLICATE');
  if (row) {
    const old = readRecord_(db, row);
    check_(row[4] === source && stable_(old.s) === stable_(r.s) && old.accepted === r.accepted, 'INTEGRITY');
    for (const k of ['documents', 'reports']) {
      const prior = old[k] || [];
      check_(stable_(prior) === stable_((r[k] || []).slice(0, prior.length)), 'INTEGRITY');
    }
  }
  const catalog = rows_(db.files, PUR_.files.length);
  for (const f of files) addFile_(db, catalog, r.id, f);
  for (const d of docs.values()) {
    const asset = catalog.find((a) => a[0] === r.id && a[1] === d.id);
    check_(asset, 'MISSING_FILE');
    check_((d.kind === 'photo') === asset[3].startsWith('image/'), 'INTEGRITY');
  }
  const encoded = Utilities.base64Encode(bytes);
  let start = db.parts.getLastRow() + 1;
  const parts = [];
  for (let i = 0; i < encoded.length; i += PUR_.chunk)
    parts.push([r.id, key, parts.length, 'd:' + encoded.slice(i, i + PUR_.chunk)]);
  const previousStart = start - parts.length;
  // Reuse the tail after a lost commit marker instead of storing a second copy.
  if (
    previousStart >= 2 &&
    db.parts
      .getRange(previousStart, 1, parts.length, 4)
      .getValues()
      .every((p, i) => p[0] === r.id && p[1] === key && Number(p[2]) === i && p[3] === parts[i][3])
  )
    start = previousStart;
  else put_(db.parts, start, parts);
  SpreadsheetApp.flush();
  // This last append is the commit marker. Incomplete uploads and orphan parts never become visible jobs.
  const next = version + 1;
  const marker = [
    r.id,
    next,
    key,
    fingerprint,
    source,
    start,
    parts.length,
    digest_(encoded),
    JSON.stringify(brief_(r, next)),
  ];
  put_(db.versions, db.versions.getLastRow() + 1, [marker]);
  SpreadsheetApp.flush();
  project_(db, marker);
  return { ok: true, id: r.id, version: next };
}

function decode_(f) {
  check_(f && uuid_(f.id) && PUR_.mime.includes(f.mimeType) && typeof f.base64 === 'string');
  check_(f.base64.length <= (PUR_.maxFile * 4) / 3, 'TOO_LARGE');
  check_(f.base64.length > 0 && f.base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(f.base64));
  let bytes;
  try {
    bytes = Utilities.base64Decode(f.base64);
  } catch (_) {
    check_(false);
  }
  check_(bytes.length <= PUR_.maxFile, 'TOO_LARGE');
  const head = bytes.slice(0, 12).map((b) => b & 255);
  const magic = [
    [37, 80, 68, 70, 45],
    [255, 216, 255],
    [137, 80, 78, 71, 13, 10, 26, 10],
    [82, 73, 70, 70],
  ];
  check_(magic[PUR_.mime.indexOf(f.mimeType)].every((b, i) => head[i] === b));
  if (f.mimeType === 'image/webp') check_(String.fromCharCode.apply(null, head.slice(8)) === 'WEBP');
  return { id: f.id, mimeType: f.mimeType, bytes, hash: digest_(bytes) };
}
function folder_(db, id, create) {
  const folders = db.root.getFoldersByName('Z-' + uuid_(id));
  const folder = folders.hasNext() ? folders.next() : create ? db.root.createFolder('Z-' + id) : null;
  check_(folder && !folders.hasNext(), 'INTEGRITY');
  return private_(folder, db.root);
}
function readFile_(db, entry) {
  const folder = folder_(db, entry[0], false);
  const file = private_(DriveApp.getFileById(entry[2]), folder);
  check_(
    file.getSize() === Number(entry[4]) && file.getSize() <= PUR_.maxFile && file.getMimeType() === entry[3],
    'INTEGRITY'
  );
  const bytes = file.getBlob().getBytes();
  check_(digest_(bytes) === entry[5], 'INTEGRITY');
  return bytes;
}
function addFile_(db, catalog, id, f) {
  const old = catalog.find((row) => row[1] === f.id);
  if (old) {
    check_(old[0] === id && old[3] === f.mimeType && old[5] === f.hash, 'INTEGRITY');
    readFile_(db, old);
    return;
  }
  const folder = folder_(db, id, true);
  const ext = ['.pdf', '.jpg', '.png', '.webp'][PUR_.mime.indexOf(f.mimeType)];
  const name = f.id + ext;
  const found = folder.getFilesByName(name);
  // Recover the same file if a previous attempt ended between the Drive and Sheets writes.
  let file;
  if (found.hasNext()) {
    file = private_(found.next(), folder);
    check_(
      !found.hasNext() &&
        file.getSize() === f.bytes.length &&
        file.getMimeType() === f.mimeType &&
        digest_(file.getBlob().getBytes()) === f.hash,
      'INTEGRITY'
    );
  } else {
    file = private_(folder.createFile(Utilities.newBlob(f.bytes, f.mimeType, name)), folder);
  }
  const row = [id, f.id, file.getId(), f.mimeType, f.bytes.length, f.hash, new Date().toISOString()];
  put_(db.files, db.files.getLastRow() + 1, [row]);
  catalog.push(row);
}
