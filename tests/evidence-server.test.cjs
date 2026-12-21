'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, randomUUID } = require('node:crypto');
const { request } = require('node:http');
const { once } = require('node:events');

const origin = 'https://preview.example';
const evidence = '/api/evidence';
const jobId = randomUUID();
const fileId = randomUUID();
const jobPath = evidence + '/' + jobId;
const filePath = jobPath + '/files/' + fileId;
const pdf = Buffer.from('%PDF-1.7\nSynthetic signed delivery report');
const record = { id: jobId, documents: [{ id: fileId, kind: 'protocol' }] };
const write = { record, expectedVersion: 0, requestId: randomUUID() };

async function fixture(t, archive) {
  const { preview } = await import('../server.mjs');
  const password = randomBytes(32).toString('hex');
  const worker = {
    fetch: async () => new Response('<html lang="cs"><!-- office-logout --><button id="orderList">Zakázky</button></html>'),
  };
  const server = preview(worker, { password, origin, archive });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());

  function call(path, { method = 'GET', body, type, from = origin, session, chunks } = {}) {
    return new Promise((resolve, reject) => {
      const req = request({
        host: '127.0.0.1',
        port: server.address().port,
        path,
        method,
        headers: {
          Host: 'preview.example',
          ...(from === null ? {} : { Origin: from }),
          ...(type ? { 'Content-Type': type } : {}),
          ...(session ? { Cookie: session } : {}),
          ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
        },
      }, (res) => {
        const buffers = [];
        res.on('error', reject);
        res.on('data', (data) => buffers.push(data));
        res.on('end', () => resolve({
          status: res.statusCode,
          headers: res.headers,
          body: Buffer.concat(buffers),
        }));
      });
      req.on('error', reject);
      if (chunks) for (const chunk of chunks) req.write(chunk);
      req.end(body);
    });
  }
  async function login() {
    const result = await call('/login', {
      method: 'POST',
      type: 'application/x-www-form-urlencoded',
      body: new URLSearchParams({ password }).toString(),
    });
    assert.equal(result.status, 303);
    return result.headers['set-cookie'][0].split(';')[0];
  }
  return { call, login };
}
const json = (response) => JSON.parse(response.body);

test('Evidence requires a session and advertises the UI only when configured', async (t) => {
  let called = false;
  const configured = await fixture(t, { list: async () => { called = true; return []; } });
  assert.equal((await configured.call(evidence)).status, 401);
  assert.equal((await configured.call(filePath)).status, 401);
  assert.equal((await configured.call(jobPath, { method: 'POST' })).status, 401);
  assert.equal(called, false);
  assert.doesNotMatch((await configured.call('/')).body.toString(), /data-evidence/);
  const session = await configured.login();
  assert.match((await configured.call('/', { session })).body.toString(), /data-protected data-evidence/);
  for (const from of [null, 'null', 'https://other.example']) {
    const denied = await configured.call(filePath, { from, session, method: 'POST' });
    assert.equal(denied.status, 403);
    assert.equal(json(denied).error, 'FORBIDDEN');
  }
  assert.equal(called, false);
  const disabled = await fixture(t);
  const disabledSession = await disabled.login();
  assert.doesNotMatch((await disabled.call('/', { session: disabledSession })).body.toString(), /data-evidence/);
  const result = await disabled.call(evidence, { session: disabledSession });
  assert.equal(result.status, 503);
  assert.equal(json(result).error, 'DISABLED');
});

test('Evidence adds and restores the exact PDF, validates inputs, and redacts adapter errors', async (t) => {
  let staged;
  let saves = 0;
  const archive = {
    list: async () => [{ id: jobId, version: 1 }],
    get: async (id) => {
      assert.equal(id, jobId);
      return { record, version: 1 };
    },
    file: async (id, fid) => {
      assert.equal(id, jobId);
      assert.equal(fid, fileId);
      return staged;
    },
    stage: async (id, fid, blob) => {
      assert.equal(id, jobId);
      assert.equal(fid, fileId);
      staged = blob;
      return { id, fileId: fid };
    },
    save: async (stored, options) => {
      saves++;
      assert.deepEqual(stored, record);
      assert.deepEqual(options, { expectedVersion: 0, requestId: write.requestId });
      if (!staged) throw Error('private upstream token');
      if (saves === 3) throw Object.assign(Error('private upstream token'), { code: 'CONFLICT', version: 1 });
      return { id: jobId, version: 1, requestId: options.requestId };
    },
  };
  const { call, login } = await fixture(t, archive);
  const session = await login();
  const save = (data) => call(jobPath, {
    session,
    method: 'POST',
    type: 'application/json; charset=utf-8',
    body: JSON.stringify(data),
  });
  assert.equal((await call(evidence + '/not-a-uuid', { session })).status, 400);
  assert.equal((await call(jobPath, { session, method: 'DELETE' })).status, 405);
  assert.equal((await save({ ...write, record: { ...record, id: randomUUID() } })).status, 400);
  assert.equal((await save({ ...write, record: { ...record, documents: [null] } })).status, 400);
  assert.equal((await call(filePath, { session, method: 'POST', type: 'text/html', body: 'test' })).status, 415);
  const oversize = await call(filePath, {
    session,
    method: 'POST',
    type: 'application/pdf',
    chunks: [Buffer.alloc(12 * 1024 * 1024), Buffer.alloc(1)],
  });
  assert.equal(oversize.status, 413);
  assert.equal(staged, undefined);
  const upstreamError = await save(write);
  assert.equal(upstreamError.status, 502);
  assert.equal(json(upstreamError).error, 'UNAVAILABLE');
  assert.doesNotMatch(upstreamError.body.toString(), /token|upstream/);
  assert.deepEqual(json(await call(filePath, {
    session,
    method: 'POST',
    type: 'application/pdf',
    body: pdf,
  })), { id: jobId, fileId });
  assert.deepEqual(json(await save(write)), { id: jobId, version: 1, requestId: write.requestId });
  const conflict = await save(write);
  assert.equal(conflict.status, 409);
  assert.equal(json(conflict).error, 'CONFLICT');
  assert.equal(json(conflict).version, 1);
  assert.deepEqual(json(await call(evidence, { session })), { items: [{ id: jobId, version: 1 }] });
  assert.deepEqual(json(await call(jobPath, { session })), { record, version: 1 });
  const restored = await call(filePath, { session });
  assert.equal(restored.status, 200);
  assert.equal(restored.headers['content-type'], 'application/pdf');
  assert.equal(restored.headers['content-disposition'], 'attachment');
  assert.equal(restored.headers['x-content-type-options'], 'nosniff');
  assert.match(restored.headers['cache-control'], /no-store/);
  assert.deepEqual(restored.body, pdf);
});

test('Google stage encodes a validated attachment and checks the returned identifiers', async () => {
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const endpoint = 'https://script.google.com/macros/s/testonly/exec';
  const secret = randomBytes(32).toString('hex');
  const sent = [];
  let correct = true;
  const archive = googleArchive({
    endpoint,
    secret,
    fetchImpl: async (url, opts) => {
      assert.equal(url, endpoint);
      sent.push(JSON.parse(opts.body));
      return Response.json({ ok: true, id: jobId, fileId: correct ? fileId : randomUUID() });
    },
  });
  const blob = new Blob([pdf], { type: 'application/pdf' });
  assert.deepEqual(await archive.stage(jobId, fileId, blob), { id: jobId, fileId });
  assert.deepEqual(sent[0], {
    id: jobId,
    file: { id: fileId, mimeType: 'application/pdf', base64: pdf.toString('base64') },
    action: 'stage',
    secret,
  });
  await assert.rejects(archive.stage(jobId, fileId, new Blob([pdf], { type: 'text/html' })), { code: 'INVALID' });
  assert.equal(sent.length, 1);
  correct = false;
  await assert.rejects(archive.stage(jobId, fileId, blob), { code: 'INTEGRITY' });
});
