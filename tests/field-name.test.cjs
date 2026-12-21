'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes, createHash } = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
const { parseHTML } = require('linkedom');

test('authenticated applicator page supplies the configured display name as text', async t => {
  const { preview } = await import('../server.mjs');
  const password = randomBytes(30).toString('hex');
  const fieldToken = randomBytes(30).toString('hex');
  const name = 'Petr "Karel" Novák & syn';
  const origin = 'https://preview.example';
  const server = preview({ fetch: () => new Response('asset') }, {
    password, origin, archive: {},
    applicators: [{ id: 'worker-1', name, digest: createHash('sha256').update(fieldToken).digest('hex') }],
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  function call(body, cookie) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1', port: server.address().port, path: '/aplikator',
        method: body === undefined ? 'GET' : 'POST',
        headers: { Host: 'preview.example', Origin: origin, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookie || '' },
      }, response => {
        let text = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { text += chunk; });
        response.on('end', () => resolve({ status: response.statusCode, text, headers: response.headers }));
      });
      req.on('error', reject);
      req.end(body);
    });
  }
  const login = await call(new URLSearchParams({ password: fieldToken }).toString());
  assert.equal(login.status, 303);
  const page = await call(undefined, login.headers['set-cookie'][0].split(';')[0]);
  assert.equal(page.status, 200);
  const { document } = parseHTML(page.text);
  assert.equal(document.documentElement.dataset.field, 'worker-1');
  assert.equal(document.documentElement.dataset.fieldName, name);
  assert.equal(document.documentElement.attributes.length, 5);
  assert.match(page.text, /&quot;Karel&quot;.*&amp; syn/);
});
