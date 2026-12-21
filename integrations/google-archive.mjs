// Server-only adapter. Nothing in this file is bundled into the calculator.
import { randomUUID } from 'node:crypto';
const MiB = 1024 * 1024;
export const MAX_ARCHIVE_FILE = 12 * MiB;
const MAX_WORKSPACE_CHANGES = 250;
const MAX_WORKSPACE_BYTES = 8 * MiB;
const MAX_WORKSPACE_VALUE = 3 * MiB;
const fileTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
export const isArchiveFileType = (type) => fileTypes.has(type);
const reasons = new Set([
  'CONFLICT',
  'DUPLICATE',
  'UNAUTHORIZED',
  'NOT_FOUND',
  'INVALID',
  'TOO_LARGE',
  'BUSY',
  'STORAGE_ERROR',
  'IDEMPOTENCY_CONFLICT',
  'MISSING_FILE',
  'INTEGRITY',
  'OFFER_NUMBER_CONFLICT',
  'OFFER_NUMBER_MISMATCH',
  'OFFER_NUMBER_EXHAUSTED',
]);
function failure(code, version, key) {
  const err = Object.assign(new Error('Google storage: ' + code), { code });
  if (Number.isSafeInteger(version)) err.version = version;
  if (code === 'CONFLICT' && isWorkspaceKey(key)) err.key = key;
  return err;
}
export const isArchiveId = (id) =>
  typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
export const isOfferSeriesId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
export const isOfferNumber = value => typeof value === 'string' && !!value.trim() && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
function validVersion(value) {
  return Number.isSafeInteger(value) && value >= 0;
}
export const isWorkspaceKey = (key) =>
  key === 'settings' ||
  key === 'draft' ||
    (typeof key === 'string' && /^draft:[A-Za-z0-9_-]{1,100}$/.test(key)) ||
  (typeof key === 'string' && /^quote:[A-Za-z0-9_-]{1,100}$/.test(key));
function validQuotePdf(pdf) {
  return (
    pdf &&
    isArchiveId(pdf.id) &&
    typeof pdf.name === 'string' &&
    pdf.name.length > 0 &&
    pdf.name.length <= 180 &&
    Number.isSafeInteger(pdf.size) &&
    pdf.size >= 5 &&
    pdf.size <= MAX_ARCHIVE_FILE
  );
}
function validWorkspaceValue(key, value) {
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (typeof key === 'string' && key.startsWith('draft:')) return value === null ||
    (isObject(value) && value.version === 1 && value.id === key.slice(6) && isObject(value.job) &&
      isObject(value.rates) && isObject(value.meta) && value.meta.id === value.id &&
      typeof value.meta.seriesId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value.meta.seriesId) &&
      (value.meta.baseQuoteId == null || typeof value.meta.baseQuoteId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value.meta.baseQuoteId)) &&
      ['createdAt', 'updatedAt'].every(field => !Object.prototype.hasOwnProperty.call(value.meta, field) || typeof value.meta[field] === 'string') &&
      (!Object.prototype.hasOwnProperty.call(value.meta, 'archived') || typeof value.meta.archived === 'boolean') &&
      (value.customerAres === undefined || isObject(value.customerAres)));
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
      isObject(value.state?.job) &&
      isObject(value.state?.rates) &&
      isObject(value.quote) &&
      Number.isFinite(value.quote.price) &&
      (value.pdf === undefined || validQuotePdf(value.pdf)) &&
      (value.savedAt === undefined || typeof value.savedAt === 'string'))
  );
}
export function googleArchive({ endpoint, secret, fetchImpl = globalThis.fetch }) {
  if (
    typeof endpoint !== 'string' ||
    !/^https:\/\/script\.google\.com\/macros\/s\/[a-zA-Z0-9_-]+\/exec$/.test(endpoint) ||
    typeof secret !== 'string' ||
    secret.trim().length < 32
  )
    throw failure('CONFIG');
  // Google ContentService replies with a one-use redirect. No POST body or credentials on the second hop.
  const reads = new Map();
  function call(action, payload = {}) {
    const read = ['list','workspace','get'].includes(action);
    if(!read){reads.clear();return transport(action,payload);}
    const key=JSON.stringify([action,payload]);
    if(reads.has(key))return reads.get(key).then(structuredClone);
    const pending=transport(action,payload).finally(()=>{if(reads.get(key)===pending)reads.delete(key);});
    reads.set(key,pending);return pending.then(structuredClone);
  }
  async function transport(action, payload = {}) {
    const body = JSON.stringify({ ...payload, action, secret });
    if (Buffer.byteLength(body) > 24 * MiB) throw failure('TOO_LARGE');
    let result;
    const signal = AbortSignal.timeout(60000);
    try {
      let response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
        redirect: 'manual',
        signal,
      });
      if ([302, 303].includes(response.status)) {
        const to = new URL(response.headers.get('location'));
        if (to.origin !== 'https://script.googleusercontent.com' || to.username || to.password) throw Error();
        response = await fetchImpl(to.href, { method: 'GET', redirect: 'error', signal });
      }
      if (!response.ok || !response.headers.get('content-type')?.toLowerCase().startsWith('application/json'))
        throw Error();
      result = await response.json();
    } catch {
      throw failure('TRANSPORT');
    }
    if (result?.ok !== true)
      throw failure(
        reasons.has(result?.error) ? result.error : 'STORAGE_ERROR',
        result?.version,
        result?.key
      );
    return result;
  }
  function attachmentBlob(file, fileId, pdfOnly = false) {
    if (
      !isArchiveId(file?.id) ||
      (fileId && file.id !== fileId) ||
      (pdfOnly && file.mimeType !== 'application/pdf') ||
      !isArchiveFileType(file.mimeType) ||
      typeof file.base64 !== 'string' ||
      file.base64.length > 16 * MiB
    )
      throw failure('INTEGRITY');
    const bytes = Buffer.from(file.base64, 'base64');
    if (!bytes.length || bytes.toString('base64') !== file.base64) throw failure('INTEGRITY');
    return new Blob([bytes], { type: file.mimeType });
  }
  async function file(id, fileId) {
    if (!isArchiveId(id) || !isArchiveId(fileId)) throw failure('INVALID');
    const reply = await call('file', { id, fileId });
    return attachmentBlob(reply.file, fileId);
  }
  async function quotePdf(quoteId) {
    const key = 'quote:' + quoteId;
    if (typeof quoteId !== 'string' || !isWorkspaceKey(key)) throw failure('INVALID');
    const reply = await call('workspaceQuotePdf', { key });
    return attachmentBlob(reply.file, null, true);
  }
  async function stage(id, fileId, blob) {
    if (
      !isArchiveId(id) ||
      !isArchiveId(fileId) ||
      !(blob instanceof Blob) ||
      !blob.size ||
      !isArchiveFileType(blob.type)
    )
      throw failure('INVALID');
    if (blob.size > MAX_ARCHIVE_FILE) throw failure('TOO_LARGE');
    const file = {
      id: fileId,
      mimeType: blob.type,
      base64: Buffer.from(await blob.arrayBuffer()).toString('base64'),
    };
    const staged = await call('stage', { id, file });
    if (staged.id !== id || staged.fileId !== fileId) throw failure('INTEGRITY');
    return { id, fileId };
  }
  async function save(record, { expectedVersion, requestId, attachments = [] } = {}) {
    if (
      !isArchiveId(record?.id) ||
      !validVersion(expectedVersion) ||
      typeof requestId !== 'string' ||
      !/^[\w.:-]{8,100}$/.test(requestId) ||
      !Array.isArray(record.documents) ||
      record.documents.some((entry) => !isArchiveId(entry?.id))
    )
      throw failure('INVALID');
    const list = new Set(record.documents.map((d) => d.id));
    const seen = new Set();
    for (const { id, blob } of attachments) {
      if (
        !isArchiveId(id) ||
        !list.has(id) ||
        seen.has(id) ||
        !(blob instanceof Blob) ||
        !blob.size ||
        !isArchiveFileType(blob.type)
      )
        throw failure('INVALID');
      if (blob.size > MAX_ARCHIVE_FILE) throw failure('TOO_LARGE');
      seen.add(id);
    }
    const files = [];
    const big = attachments.reduce((n, f) => n + f.blob.size, 0) > 15 * MiB;
    for (const { id, blob } of attachments) {
      if (big) await stage(record.id, id, blob);
      else
        files.push({
          id,
          mimeType: blob.type,
          base64: Buffer.from(await blob.arrayBuffer()).toString('base64'),
        });
    }
    const saved = await call('save', { expectedVersion, requestId, record, files });
    if (saved.id !== record.id || saved.version !== expectedVersion + 1) throw failure('INTEGRITY');
    return { id: saved.id, version: saved.version, requestId };
  }
  async function get(id) {
    if (!isArchiveId(id)) throw failure('INVALID');
    const { record, version } = await call('get', { id });
    if (record?.id !== id || !validVersion(version) || !version || !Array.isArray(record.documents))
      throw failure('INTEGRITY');
    return { record, version };
  }
  async function list() {
    const { items } = await call('list');
    if (!Array.isArray(items) || items.some((x) => !isArchiveId(x?.id) || !validVersion(x.version)))
      throw failure('INTEGRITY');
    return items;
  }
  async function workspace() {
    const { items } = await call('workspace');
    const keys = new Set();
    if (!Array.isArray(items)) throw failure('INTEGRITY');
    for (const item of items) {
      if (
        !isWorkspaceKey(item?.key) ||
        keys.has(item.key) ||
        !validVersion(item.version) ||
        item.version === 0 ||
        !validWorkspaceValue(item.key, item.value)
      )
        throw failure('INTEGRITY');
      keys.add(item.key);
    }
    return { items };
  }
  async function reserveOfferNumber({ seriesId, preferredNumber } = {}) {
    if (!isOfferSeriesId(seriesId) || (preferredNumber !== undefined && !isOfferNumber(preferredNumber))) throw failure('INVALID');
    const result = await call('reserveOfferNumber', { seriesId, ...(preferredNumber !== undefined ? { preferredNumber } : {}) });
    if (result.seriesId !== seriesId || !isOfferNumber(result.number)) throw failure('INTEGRITY');
    return { seriesId, number: result.number };
  }
  async function saveWorkspace({ changes, requestId } = {}) {
    if (
      !isArchiveId(requestId) ||
      !Array.isArray(changes) ||
      !changes.length ||
      changes.length > MAX_WORKSPACE_CHANGES
    )
      throw failure('INVALID');
    const keys = new Set();
    for (const item of changes) {
      if (
        !isWorkspaceKey(item?.key) ||
        keys.has(item.key) ||
        !validVersion(item.expectedVersion) ||
        item.expectedVersion >= Number.MAX_SAFE_INTEGER ||
        !validWorkspaceValue(item.key, item.value)
      )
        throw failure('INVALID');
      keys.add(item.key);
      if (Buffer.byteLength(JSON.stringify(item.value)) > MAX_WORKSPACE_VALUE) throw failure('TOO_LARGE');
    }
    if (Buffer.byteLength(JSON.stringify({ changes, requestId })) > MAX_WORKSPACE_BYTES)
      throw failure('TOO_LARGE');
    const { versions } = await call('saveWorkspace', { changes, requestId });
    if (
      !versions ||
      Object.keys(versions).length !== keys.size ||
      changes.some(
        ({ key, expectedVersion }) => !Object.hasOwn(versions, key) || versions[key] !== expectedVersion + 1
      )
    )
      throw failure('INTEGRITY');
    return { versions };
  }
  return { get, save, list, file, stage, workspace, saveWorkspace, reserveOfferNumber, quotePdf, mailList: (scope,offset) => call('mailList',{scope,offset}), mailGet: key => call('mailGet', {key}), mailSave: (key, expectedVersion, value) => call('mailSave', {key, expectedVersion, value}), mailPrepare: (draftKey, draftRevision) => call('mailPrepare', {key: 'attempt:' + draftKey.slice(6) + '-' + draftRevision, draftKey, draftRevision}), mailClaim: key => call('mailClaim', {key}), mailResolve: (key,status,providerId) => call('mailResolve', {key,status,providerId}), requestId: randomUUID };
}
