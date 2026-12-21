'use strict';
// A real HTTPS form submission must retain its browser-supplied Origin.
// npm run build followed by node tests/preview-browser.cjs (Playwright, Chromium and OpenSSL).
const { chromium } = require('playwright');
const { createHash, randomBytes } = require('node:crypto');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { execFileSync } = require('node:child_process');
const https = require('node:https');
const assert = require('node:assert/strict');
const { once } = require('node:events');
(async () => {
  const { preview } = await import('../server.mjs');
  const { default: worker } = await import('../dist/worker.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pur-local-https-'));
  const openssl = 'C:/Program Files/Git/usr/bin/openssl.exe';
  let tls;
  try {
    execFileSync(
      fs.existsSync(openssl) ? openssl : 'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-sha256',
        '-nodes',
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
        '-keyout',
        'test.key',
        '-out',
        'test.crt',
      ],
      { cwd: tmp, stdio: 'ignore' }
    );
    tls = {
      key: fs.readFileSync(path.join(tmp, 'test.key')),
      cert: fs.readFileSync(path.join(tmp, 'test.crt')),
    };
  } finally {
    for (const name of ['test.key', 'test.crt']) fs.rmSync(path.join(tmp, name), { force: true });
    fs.rmdirSync(tmp);
  }
  const server = https.createServer(tls);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'https://127.0.0.1:' + server.address().port;
  const password = randomBytes(30).toString('hex');
  const fieldPassword = randomBytes(32).toString('base64url');
  const app = preview(worker, {
    origin,
    password,
    archive: { list: async () => [] },
    applicators: [{
      id: 'preview-applicator',
      name: 'Ukázkový aplikátor',
      digest: createHash('sha256').update(fieldPassword).digest('hex'),
    }],
  });
  const postOrigins = [];
  server.on('request', (req, res) => {
    if (req.method === 'POST') postOrigins.push(req.headers.origin);
    app.emit('request', req, res);
  });
  let browser;
  try {
    browser = await chromium.launch();
    const p = await browser.newPage({ ignoreHTTPSErrors: true, locale: 'cs-CZ' });
    p.setDefaultTimeout(15000);
    await p.route('**/*', (route) =>
      new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
    );
    await p.goto(origin + '/login');
    assert.equal(p.url(), origin + '/');
    await p.getByRole('heading', { name: 'Obchodník', exact: true }).waitFor();
    async function submit(value, code) {
      await p.fill('#password', value);
      const [resp] = await Promise.all([
        p.waitForResponse((r) => r.url() === origin + '/login'),
        p.click('button[type=submit]'),
      ]);
      console.log(
        'login',
        resp.status(),
        'origin',
        postOrigins.at(-1) === origin ? 'same-origin' : String(postOrigins.at(-1))
      );
      assert.equal(resp.status(), code);
      assert.equal(postOrigins.at(-1), origin);
    }
    await submit('test-invalid', 401);
    await p.getByText('Heslo nesouhlasí.').waitFor();
    await submit(password, 303);
    await p.waitForSelector('#orderList');
    await p.click('#orderList');
    await p.waitForSelector('#stage h1');
    await p.locator('[data-act="list"]:visible').click();
    await p.locator('#calendarDays').waitFor();
    assert.equal(await p.getByRole('button', { name: 'Náhled aplikátora' }).count(), 0);
    assert.equal(await p.getByText(/Zkušební provoz|Používejte smyšlené údaje/).count(), 0);
    await p.goto(origin + '/?legacy=1#zakazky/aplikator');
    await p.locator('#entries').waitFor();
    assert.equal(new URL(p.url()).hash, '#zakazky/seznam');
    await p.click('#uxOffer');
    assert.equal(await p.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length), 0);
    await p.click('#uxPerson');
    await p.getByRole('button', { name: 'Odhlásit', exact: true }).click();
    await p.waitForSelector('#password');
    assert.equal(postOrigins.at(-1), origin);
    assert.equal((await p.request.get(origin + '/js/calculator.js')).status(), 401);
    await p.setViewportSize({ width: 360, height: 740 });
    await p.getByRole('link', { name: 'Aplikátor', exact: true }).click();
    assert.equal(p.url(), origin + '/aplikator');
    await p.getByRole('heading', { name: 'Aplikátor', exact: true }).waitFor();
    assert.equal(await p.getByLabel('Heslo', { exact: true }).count(), 1);
    assert.equal(await p.getByText('THERMOVAN · TESTOVACÍ VERZE').count(), 0);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await p.getByRole('link', { name: 'Obchodník', exact: true }).click();
    assert.equal(p.url(), origin + '/');
    await p.getByRole('link', { name: 'Aplikátor', exact: true }).click();
    await p.getByLabel('Heslo', { exact: true }).fill(fieldPassword);
    await p.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
    await p.getByRole('heading', { name: 'Kalendář realizací' }).waitFor();
    assert.equal(await p.getByText(/Zkušební provoz|Používejte smyšlené údaje/).count(), 0);
    assert.equal((await p.request.get(origin + '/api/workspace')).status(), 403);
    assert.equal(postOrigins.at(-1), origin);
    console.log('HTTPS login, role switch, mobile layout, calendar and protected assets OK');
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
