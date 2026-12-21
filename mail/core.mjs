// Provider-neutral, deliberately disconnected mail domain. No network calls or credentials.
import { randomUUID, createHash } from 'node:crypto';

export function normalizeMessage(provider, mailbox, source) {
  if (!['gmail', 'microsoft'].includes(provider) || !mailbox || !source?.id) throw new TypeError('Invalid message identity');
  return Object.freeze({
    key: `${provider}:${mailbox}:${source.id}`,
    provider, mailbox, providerId: String(source.id),
    threadId: String(source.threadId || source.id),
    from: String(source.from || ''), to: String(source.to || ''),
    subject: String(source.subject || ''),
    receivedAt: source.receivedAt || null,
    text: String(source.text || ''),
    attachmentIds: Array.isArray(source.attachmentIds) ? source.attachmentIds.map(String) : [],
  });
}

export function createMailWorkspace() {
  const messages = new Map();
  const drafts = new Map();
  const attempts = new Map();
  return {
    importMessages(rows) {
      let added = 0;
      for (const row of rows) {
        if (!messages.has(row.key)) added++;
        messages.set(row.key, row);
      }
      return { added, total: messages.size };
    },
    listMessages() { return [...messages.values()]; },
    saveDraft(input, expectedRevision = 0) {
      const id = input.id || randomUUID();
      const previous = drafts.get(id);
      if ((previous?.revision || 0) !== expectedRevision) throw Object.assign(new Error('Draft conflict'), { code: 'CONFLICT' });
      const next = Object.freeze({ id, revision: expectedRevision + 1,
        provider: input.provider, mailbox: input.mailbox,
        to: String(input.to || ''), subject: String(input.subject || ''), text: String(input.text || ''),
        sourceMessageKey: input.sourceMessageKey || null,
        offerId: input.offerId || null, offerVersionId: input.offerVersionId || null,
        pdfId: input.pdfId || null });
      drafts.set(id, next);
      return next;
    },
    getDraft(id) { return drafts.get(id) || null; },
    prepareSend(draftId, revision) {
      const draft = drafts.get(draftId);
      if (!draft || draft.revision !== revision) throw Object.assign(new Error('Draft changed'), { code: 'CONFLICT' });
      if (!draft.to || !draft.subject || !draft.text) throw new Error('Incomplete draft');
      const existing = [...attempts.values()].find(x => x.draftId === draftId && x.revision === revision);
      if (existing) return existing;
      const snapshot = JSON.stringify(draft);
      const attempt = Object.freeze({ id: randomUUID(), draftId, revision,
        fingerprint: createHash('sha256').update(snapshot).digest('hex'),
        status: 'prepared', snapshot: draft });
      attempts.set(attempt.id, attempt);
      return attempt;
    },
    listAttempts() { return [...attempts.values()]; },
  };
}
