'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
test('Chráněný test vyžaduje heslo také pro soubory, odmítá cizí původ a ukončí relaci', async (t) => {
  const { preview } = await import('../server.mjs');
  const password = randomBytes(30).toString('hex'),
    origin = 'https://preview.example';
  const worker = {
    fetch: () => new Response('<html lang="cs"><!-- office-logout --><button id="orderList">Zakázky</button></html>'),
  };
  assert.throws(() => preview(worker, { origin }), /PASSWORD/);
  const server = preview(worker, { password, origin });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const call = (path, form, cookie, source = origin) =>
    new Promise((resolve, reject) => {
      const req = http.request(
        {
          hostname: '127.0.0.1',
          port: server.address().port,
          path,
          method: form === undefined ? 'GET' : 'POST',
          headers: {
            Host: 'preview.example',
            Origin: source,
            'Content-Type': 'application/x-www-form-urlencoded',
            Cookie: cookie || '',
          },
        },
        (res) => {
          let text = '';
          res.setEncoding('utf8');
          res.on('data', (v) => (text += v));
          res.on('end', () => resolve({ code: res.statusCode, text, headers: res.headers }));
        }
      );
      req.on('error', reject);
      req.end(form);
    });
  const entry = await call('/');
  assert.equal(entry.headers['referrer-policy'], 'same-origin');
  const loginPage = await call('/login');
  assert.equal(loginPage.code, 303);
  assert.equal(loginPage.headers.location, '/');
  assert.equal(loginPage.headers['set-cookie'], undefined);
  assert.equal((await call('/login', 'password=invalid', '', 'null')).code, 403);
  assert.match(entry.text, /<h1>Obchodník<\/h1>/);
  assert.match(entry.text, /<label for="password">Heslo<\/label>/);
  assert.doesNotMatch(entry.text, /TESTOVACÍ VERZE|smyšlené údaje|href="\/aplikator"/);
  assert.doesNotMatch(entry.text, /orderList/);
  assert.equal((await call('/healthz')).code, 200);
  for (const path of [
    '/js/calculator.js',
    '/index.html',
    '/sw.js',
    '/jobs.css',
    '/public/pdf/pdfmake.min.js',
    '/api/mapy/v1/geocode',
  ])
    assert.equal((await call(path)).code, 401);
  const form = new URLSearchParams({ password }).toString();
  assert.equal((await call('/login', form, '', 'https://other.example')).code, 403);
  assert.equal((await call('/login', 'password=wrong')).code, 401);
  const auth = await call('/login', form);
  assert.equal(auth.code, 303);
  const header = auth.headers['set-cookie'][0];
  assert.match(header, /HttpOnly; Secure; SameSite=Strict/);
  const cookie = header.split(';')[0];
  const page = await call('/', undefined, cookie);
  assert.match(page.text, /data-protected/);
  assert.match(page.text, /Odhlásit/);
  assert.match(page.headers['cache-control'], /no-store/);
  assert.equal((await call('/js/calculator.js', undefined, cookie)).code, 200);
  assert.equal((await call('/sw.js', undefined, cookie)).code, 404);
  assert.equal((await call('/logout', '', cookie)).code, 303);
  assert.equal((await call('/js/calculator.js', undefined, cookie)).code, 401);
});
