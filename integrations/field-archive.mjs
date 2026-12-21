import { createHash } from 'node:crypto';
import { isArchiveFileType, isArchiveId } from './google-archive.mjs';

const fieldLimits = {
  by: 130, workDate: 10, done: 40, depth: 40, hours: 40, cycles: 40,
  packs: 40, rest: 40, change: 600, delivery: 10, person: 130,
  outcome: 20, remark: 600, due: 10, customerStatement: 600, scopeConfirmation: 130,
};
const workFields = Object.keys(fieldLimits);
const workFiles = new Set(['photo', 'protocol']);
const scheduleKeys = ['from', 'to', 'time', 'team'];
const phases = [2, 3, 4];
const has = (obj, key) => Object.hasOwn(obj, key);
const pick = (obj, keys) => Object.fromEntries(keys.map((key) => [key, obj?.[key]]));
function reject(code, version) {
  throw Object.assign(Error(code), { code, version });
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
function stamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value))
    return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}
const hash = (data) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const number = (value) => typeof value === 'string' && value.trim() ? Number(value.replace(',', '.')) : NaN;
const positive = (value) => Number.isFinite(value) && value > 0;
const nonnegative = (value) => Number.isFinite(value) && value >= 0;
const matchesMime = (kind, type) => isArchiveFileType(type) && (kind === 'photo' ? type.startsWith('image/') : type === 'application/pdf');
const publicDocument = (entry) => pick(entry, ['id', 'kind', 'name', 'at', 'signedAt', 'signatory', 'worker', 'outcome']);
const publicReport = (entry) => pick(entry, ['version', 'document', 'signedAt']);

function project(record) {
  const { s, form, visit } = record;
  return {
    ...pick(record, ['id', 'reference', 'phase', 'version', 'updated']),
    sourceKey: 'field:' + record.id,
    cancelled: false,
    visit: pick(visit, scheduleKeys),
    s: {
      ...pick(s, ['type', 'title', 'qty', 'u', 'depth', 'material', 'details', 'finalDepth']),
      client: pick(s.client, ['name', 'worksite', 'phone', 'email', 'contactNote', 'contact']),
      supplier: pick(s.supplier, ['name', 'address', 'ico', 'dic', 'contact']),
      plan: pick(s.plan, ['cycles', 'hours', 'packs', 'kg']),
      areaInfo: pick(record.model?.scope, ['area', 'estimatedArea', 'construction']),
    },
    form: {
      ...Object.fromEntries(workFields.map((key) => [key, form[key] ?? ''])),
      no: form.no,
      extra: form.extra ?? '',
    },
    documents: record.documents.filter((entry) => workFiles.has(entry.kind)).map(publicDocument),
    reports: (record.reports || []).map(publicReport),
    events: [],
  };
}

function completed(form, scope) {
  if (
    !date(form.workDate) || !date(form.delivery) || form.delivery < form.workDate ||
    !form.by?.trim() || !form.person?.trim() || !positive(number(form.done)) || !positive(number(form.depth)) ||
    (form.hours && !nonnegative(number(form.hours))) ||
    !['clean', 'defect', 'refused'].includes(form.outcome) ||
    (form.outcome !== 'clean' && !form.remark?.trim()) ||
    (form.outcome === 'defect' && !form.due) ||
    (form.due && (!date(form.due) || form.due < form.delivery))
  ) return false;
  if ((Math.abs(number(form.done) - scope.qty) > 0.00001 || Math.abs(number(form.depth) - scope.depth) > 0.00001) && !form.change?.trim())
    return false;
  if (scope.type === 'URSA') {
    const packs = number(form.packs), rest = number(form.rest);
    return Number.isInteger(packs) && packs > 0 && nonnegative(rest) && rest < packs * 16.6;
  }
  return scope.u === 'cyklů' || positive(number(form.cycles));
}

function additions(current, draft, form) {
  if (!Array.isArray(draft.documents) || !Array.isArray(draft.reports ?? [])) reject('INVALID');
  const visible = current.documents.filter((entry) => workFiles.has(entry.kind));
  const existing = new Set(current.documents.map((entry) => entry.id));
  if (!visible.every((entry, index) => entry.id === draft.documents[index]?.id)) reject('INVALID');
  const files = draft.documents.slice(visible.length).map((entry) => {
    if (
      !isArchiveId(entry?.id) || existing.has(entry.id) || !workFiles.has(entry.kind) ||
      typeof entry.name !== 'string' || !entry.name.trim() || entry.name.length > 512 || !stamp(entry.at)
    ) reject('INVALID');
    existing.add(entry.id);
    return pick(entry, ['id', 'kind', 'name', 'at']);
  });
  if (existing.size > 250) reject('TOO_LARGE');
  const previous = current.reports || [];
  const reports = draft.reports || [];
  if (!previous.every((entry, index) => entry.document === reports[index]?.document)) reject('INVALID');
  const protocols = files.filter((entry) => entry.kind === 'protocol');
  if (draft.phase !== 4) {
    if (protocols.length || reports.length !== previous.length) reject('INVALID');
    return { files, reports: previous };
  }
  const [protocol] = protocols;
  const report = reports.at(-1);
  const serial = current.documents.filter((entry) => entry.kind === 'protocol').length + 1;
  if (
    protocols.length !== 1 || reports.length !== previous.length + 1 ||
    report?.document !== protocol.id || report.version !== serial ||
    !stamp(report.signedAt) || !completed(form, current.s)
  ) reject('INVALID');
  Object.assign(protocol, {
    signedAt: report.signedAt,
    outcome: form.outcome,
    signatory: form.person,
    worker: form.by,
  });
  return {
    files,
    reports: [...previous, {
      version: serial,
      document: protocol.id,
      signedAt: report.signedAt,
      fields: { ...pick(form, workFields), no: form.no },
      visit: pick(current.visit, scheduleKeys),
    }],
  };
}

export function fieldArchive(archive, workerId) {
  if (!archive || typeof workerId !== 'string' || !workerId.trim()) throw Error('Missing applicator identity');

  async function authorized(id) {
    if (!isArchiveId(id)) reject('INVALID');
    const result = await archive.get(id);
    const record = result.record;
    if (record?.visit?.workerId !== workerId || !phases.includes(record.phase) || record.cancelled || !date(record.visit.from))
      reject('NOT_FOUND');
    return result;
  }

  return {
    async list() {
      return (await archive.list())
        .filter((job) => job.workerId === workerId && phases.includes(job.phase) && !job.cancelled && date(job.from))
        .map((job) => pick(job, ['id', 'reference', 'customer', 'place', 'outcome', 'started', 'time', 'phase', 'version', 'updatedAt', 'from', 'to']));
    },
    async get(id) {
      const { record, version } = await authorized(id);
      return { record: project(record), version };
    },
    async file(id, fileId) {
      if (!isArchiveId(fileId)) reject('INVALID');
      const { record } = await authorized(id);
      const entry = record.documents.find((doc) => doc.id === fileId);
      if (!entry || !workFiles.has(entry.kind)) reject('NOT_FOUND');
      const blob = await archive.file(id, fileId);
      if (!matchesMime(entry.kind, blob?.type)) reject('INTEGRITY');
      return blob;
    },
    async stage(id, fileId, blob) {
      if (!isArchiveId(fileId) || !isArchiveFileType(blob?.type)) reject('INVALID');
      const { record } = await authorized(id);
      const existing = record.documents.find((doc) => doc.id === fileId);
      if (existing && (!workFiles.has(existing.kind) || !matchesMime(existing.kind, blob.type)))
        reject('NOT_FOUND');
      return archive.stage(id, fileId, blob);
    },
    async save(draft, { expectedVersion, requestId } = {}) {
      const { record, version } = await authorized(draft?.id);
      if (!Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          typeof requestId !== 'string' || !/^[\w.:-]{8,100}$/.test(requestId)) reject('INVALID');
      const key = 'field-' + hash([workerId, record.id, expectedVersion, requestId]);
      const digest = hash(draft);
      if (record.fieldWrite?.key === key) {
        if (record.fieldWrite.digest !== digest) reject('IDEMPOTENCY_CONFLICT');
        return { id: record.id, version: expectedVersion + 1, requestId };
      }
      if (version !== expectedVersion) reject('CONFLICT', version);
      if (!phases.includes(draft.phase) || !draft.form || !stamp(draft.updated)) reject('INVALID');
      // Replacing a signed report is permitted only once a new signed report is ready.
      if (record.phase === 4 && draft.phase !== 4) reject('INVALID');
      const form = { ...record.form };
      for (const field of workFields) {
        if (!has(draft.form, field)) continue;
        const value = draft.form[field];
        if (typeof value !== 'string' || value.length > fieldLimits[field]) reject('INVALID');
        form[field] = value;
      }
      const changes = additions(record, draft, form);
      const merged = {
        ...record,
        updated: draft.updated,
        version: record.version + 1,
        phase: draft.phase,
        form,
        documents: [...record.documents, ...changes.files],
        reports: changes.reports,
        events: [...record.events, {
          at: draft.updated,
          action: draft.phase === 4 ? 'Aplikátor odevzdal podepsaný protokol' : 'Aplikátor uložil realizaci',
        }],
        fieldWrite: { key, digest },
      };
      const result = await archive.save(merged, { expectedVersion, requestId: key });
      return { ...result, requestId };
    },
  };
}
