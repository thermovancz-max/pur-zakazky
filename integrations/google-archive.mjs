// Server-only adapter. Nothing in this file is bundled into the calculator.
import { randomUUID } from 'node:crypto';
const MiB = 1024 * 1024;
export const MAX_ARCHIVE_FILE = 12 * MiB;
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
]);
function failure(code, version) {
  const err = Object.assign(new Error('Google storage: ' + code), { code });
  if (Number.isSafeInteger(version)) err.version = version;
  return err;
}
export const isArchiveId = (id) =>
  typeof id === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
function validVersion(value) {
  return Number.isSafeInteger(value) && value >= 0;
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
  async function call(action, payload = {}) {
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
      throw failure(reasons.has(result?.error) ? result.error : 'STORAGE_ERROR', result?.version);
    return result;
  }
  async function file(id, fileId) {
    if (!isArchiveId(id) || !isArchiveId(fileId)) throw failure('INVALID');
    const { file } = await call('file', { id, fileId });
    if (
      file?.id !== fileId ||
      !isArchiveFileType(file.mimeType) ||
      typeof file.base64 !== 'string' ||
      file.base64.length > 16 * MiB
    )
      throw failure('INTEGRITY');
    const bytes = Buffer.from(file.base64, 'base64');
    if (!bytes.length || bytes.toString('base64') !== file.base64) throw failure('INTEGRITY');
    return new Blob([bytes], { type: file.mimeType });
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
        files.push({ id, mimeType: blob.type, base64: Buffer.from(await blob.arrayBuffer()).toString('base64') });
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
  return { get, save, list, file, stage, requestId: randomUUID };
}
