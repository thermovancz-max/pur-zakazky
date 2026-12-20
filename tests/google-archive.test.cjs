'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const orders = require('../js/order-store.js');
const calc = require('../js/calculator.js');
const storage = require('../js/storage.js');
const endpoint = 'https://script.google.com/macros/s/testonly/exec';
const secret = randomBytes(32).toString('hex');
test('Přenos zakázky zachová cykly, verzi a PDF. Klíč neputuje za přesměrováním.', async () => {
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const input = storage.defaults(calc.DEFAULT);
  Object.assign(input.job, {
    number: 'TEST-03',
    customer: 'Adam Vzorový',
    address: 'Jeseník',
    date: '2026-12-20',
    quantityMode: 'cycles',
    cycleCount: 2819,
  });
  const record = orders.create(orders.snapshot(input), '2026-12-20');
  record.version = 12;
  const fid = randomUUID();
  const pdf = new Blob(['%PDF-1.7\nTEST'], { type: 'application/pdf' });
  record.documents.push({ id: fid, kind: 'offer', name: 'test.pdf' });
  let redirected, copy, file;
  const storageAPI = googleArchive({
    endpoint,
    secret,
    fetchImpl: async (url, opts) => {
      if (url === endpoint) {
        assert.equal(opts.redirect, 'manual');
        assert.equal(opts.method, 'POST');
        const b = JSON.parse(opts.body);
        assert.equal(b.secret, secret);
        if (b.action === 'save') {
          if (b.expectedVersion !== 0) return Response.json({ ok: false, error: 'CONFLICT', version: 1 });
          copy = b.record;
          file = b.files[0];
          redirected = { ok: true, id: copy.id, version: 1 };
        } else if (b.action === 'get') redirected = { ok: true, record: copy, version: 1 };
        else if (b.action === 'list') redirected = { ok: true, items: [{ id: copy.id, version: 1 }] };
        else if (b.action === 'file') redirected = { ok: true, file };
        return Response.redirect('https://script.googleusercontent.com/macros/echo?test=1', 302);
      }
      assert.equal(url, 'https://script.googleusercontent.com/macros/echo?test=1');
      assert.equal(opts.body, undefined);
      assert.equal(opts.method, 'GET');
      assert.equal(opts.redirect, 'error');
      return Response.json(redirected);
    },
  });
  const requestId = storageAPI.requestId();
  assert.equal(
    (await storageAPI.save(record, { expectedVersion: 0, requestId, attachments: [{ id: fid, blob: pdf }] }))
      .version,
    1
  );
  const result = await storageAPI.get(record.id);
  assert.equal(result.record.version, 12);
  assert.equal(result.record.s.qty, 2819);
  assert.equal(result.record.s.u, 'cyklů');
  assert.equal(result.version, 1);
  assert.equal((await storageAPI.list())[0].id, record.id);
  assert.equal(await (await storageAPI.file(record.id, fid)).text(), await pdf.text());
  await assert.rejects(storageAPI.save(record, { expectedVersion: 2, requestId: storageAPI.requestId() }), {
    code: 'CONFLICT',
    version: 1,
  });
});
test('Přemosťovací služba odmítá jiné cíle a nezobrazuje vzdálené odpovědi v chybě', async () => {
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  assert.throws(() => googleArchive({ endpoint: endpoint + '?secret=hidden', secret }), { code: 'CONFIG' });
  for (const result of [
    Response.redirect('https://accounts.google.com/', 302),
    Response.redirect('https://script.googleusercontent.com.invalid/', 302),
    new Response('private error'),
  ]) {
    let count = 0;
    const client = googleArchive({
      endpoint,
      secret,
      fetchImpl: async () => {
        count++;
        return result;
      },
    });
    await assert.rejects(client.list(), { code: 'TRANSPORT', message: 'Google storage: TRANSPORT' });
    assert.equal(count, 1);
  }
});
