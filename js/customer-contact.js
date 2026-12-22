(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PURCustomerContact = factory();
})(globalThis, function () {
  'use strict';

  const contactText = value => value == null || typeof value === 'object' ? '' : String(value).trim();
  // Email is optional. Validate its entered form, without claiming that the mailbox exists.
  function validEmail(value) {
    const text = contactText(value);
    return !text || /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/.test(text);
  }
  function splitLegacyContact(value) {
    const text = contactText(value);
    const emails = [...text.matchAll(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi)]
      .filter(match => text[match.index - 1] !== '@' && text[match.index + match[0].length] !== '@');
    const withoutEmails = text.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, match => ' '.repeat(match.length));
    const phones = [...withoutEmails.matchAll(/(?:\+|00)?\d[\d ()\u00a0.-]{6,}\d/g)].filter(match => {
      const digits = match[0].replace(/[ ()\u00a0.-]/g, '').replace(/^00/, '+');
      const before = text[match.index - 1] || '', after = text[match.index + match[0].length] || '';
      return /^(?:\+[1-9]\d{8,14}|\d{9})$/.test(digits) && !/[\p{L}\p{N}@]/u.test(before + after);
    });
    const email = emails.length === 1 ? emails[0] : null;
    const phone = phones.length === 1 ? phones[0] : null;
    // Never choose one of several possible numbers or addresses. Keep unresolved text editable.
    const removed = [[phone, /(?:^|[\s,;|·])(?:tel(?:efon)?|mobil|phone)\.?\s*:?\s*$/i],
      [email, /(?:^|[\s,;|·])e-?mail\s*:?\s*$/i]].filter(([match]) => match).map(([match, label]) => {
      const prefix = text.slice(0, match.index).match(label);
      return { from: prefix ? prefix.index : match.index, to: match.index + match[0].length };
    });
    let note = text;
    for (const span of removed.sort((a, b) => b.from - a.from)) note = note.slice(0, span.from) + ' ' + note.slice(span.to);
    if (removed.length) {
      note = note.replace(/^[\s,;|·/().:-]+|[\s,;|·/().:-]+$/g, '')
        .replace(/([,;|·])(?:[ \t]*[,;|·])+/g, '$1').replace(/[ \t]{2,}/g, ' ').trim();
      if (/^(?:(?:kontakt|tel(?:efon)?|mobil|e-?mail|phone)\.?\s*[:/·;,| -]*)+$/i.test(note)) note = '';
    }
    return { phone: phone ? phone[0].trim() : '', email: email ? email[0] : '', note };
  }
  function customerContact(job = {}) {
    const legacy = contactText(job.contact), parsed = splitLegacyContact(legacy);
    // null means not yet entered (including older callers using DEFAULT); '' is deliberately empty.
    const phone = job.customerPhone == null ? parsed.phone : contactText(job.customerPhone);
    const email = job.customerEmail == null ? parsed.email : contactText(job.customerEmail);
    const note = job.customerContactNote == null ? parsed.note : contactText(job.customerContactNote);
    const same = phone === parsed.phone && email === parsed.email && note === parsed.note;
    return { phone, email, note, contact: same ? legacy : [phone, email, note].filter(Boolean).join('\n') };
  }
  // Imported enquiry text is historical context, not a contractual contact.
  function contractContact(person = {}) {
    const legacy = contactText(person.contact);
    const cut = legacy.search(/(?:^|\n)\s*(?:Poptávka:|Zdroj:\s*gmail:)/i);
    const clean = cut < 0 ? legacy : legacy.slice(0, cut).trim();
    const parts = splitLegacyContact(clean);
    const fields = [person.phone == null ? parts.phone : contactText(person.phone),
      person.email == null ? parts.email : contactText(person.email)];
    return fields.filter(Boolean).join('\n');
  }
  return { customerContact, validEmail, contractContact };
});
