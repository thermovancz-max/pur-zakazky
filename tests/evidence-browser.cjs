'use strict';
// Run npm run build, then node tests/evidence-browser.cjs with Playwright, Chromium and OpenSSL.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const { existsSync } = require('node:fs');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');

async function certificate() {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'pur-evidence-https-'));
  const gitOpenSSL = 'C:/Program Files/Git/usr/bin/openssl.exe';
  try {
    execFileSync(
      existsSync(gitOpenSSL) ? gitOpenSSL : 'openssl',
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
        'preview.key',
        '-out',
        'preview.crt',
      ],
      { cwd: temp, stdio: 'ignore' }
    );
    const [key, cert] = await Promise.all([
      fs.readFile(path.join(temp, 'preview.key')),
      fs.readFile(path.join(temp, 'preview.crt')),
    ]);
    return { key, cert };
  } finally {
    await Promise.all(
      ['preview.key', 'preview.crt'].map((name) => fs.rm(path.join(temp, name), { force: true }))
    );
    await fs.rmdir(temp);
  }
}

// The preview receives the same adapter calls it sends to Apps Script, without any real cloud credentials.
function evidenceFixture() {
  const jobs = new Map();
  const blobs = new Map();
  const commits = new Map();
  const key = (id, fileId) => id + '/' + fileId;
  const fail = (code, version) => Object.assign(Error(code), { code, version });

  return {
    jobs,
    blobs,
    async stage(id, fileId, blob) {
      const current = blobs.get(key(id, fileId));
      if (current) {
        assert.equal(current.type, blob.type);
        assert.deepEqual(await current.arrayBuffer(), await blob.arrayBuffer());
      }
      blobs.set(key(id, fileId), blob);
      return { id, fileId };
    },
    async save(record, { expectedVersion, requestId }) {
      if (commits.has(requestId)) return commits.get(requestId);
      const current = jobs.get(record.id);
      if ((current?.version || 0) !== expectedVersion) throw fail('CONFLICT', current?.version || 0);
      if (record.documents.some(({ id: fileId }) => !blobs.has(key(record.id, fileId))))
        throw fail('MISSING_FILE');
      const result = { id: record.id, version: expectedVersion + 1, requestId };
      jobs.set(record.id, { record: structuredClone(record), version: result.version });
      commits.set(requestId, result);
      return result;
    },
    async list() {
      return Array.from(jobs.values(), ({ record, version }) => ({
        id: record.id,
        reference: record.reference,
        customer: record.s.client.name,
        phase: record.phase,
        version,
        updatedAt: record.updated,
        from: (record.visit || record.form).from,
        to: (record.visit || record.form).to,
        cancelled: Boolean(record.cancelled),
        total: record.s.totals.total,
      }));
    },
    async get(id) {
      if (!jobs.has(id)) throw fail('NOT_FOUND');
      return structuredClone(jobs.get(id));
    },
    async file(id, fileId) {
      const job = jobs.get(id);
      if (!job?.record.documents.some((file) => file.id === fileId)) throw fail('NOT_FOUND');
      const blob = blobs.get(key(id, fileId));
      if (!blob) throw fail('NOT_FOUND');
      return blob;
    },
  };
}

const control = (page, action) => page.locator('[data-act="' + action + '"]:visible').last();

async function localJobs(page) {
  return page.evaluate(() => PUROrders.repository('pur-zakazky-1').all());
}

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), control(page, action).click()]);
  return fs.readFile(await file.path());
}

async function scheduleJob(page) {
  await page.fill('#job_address', 'Ukázková 1, Jeseník');
  await page.fill('#job_distance', '50');
  await page.click('#tab_customer');
  await page.fill('#job_number', 'N-2026-099');
  await page.fill('#job_customer', 'Adam Zkušební');
  await page.fill('#job_customerAddress', 'Ukázková 2, Jeseník');
  await page.check('#job_advance');
  await page.click('#takeQuote');
  await page.waitForSelector('#acceptedOn');
  await control(page, 'accept').click();
  const offer = await download(page, 'download-offer');
  assert.equal(offer.subarray(0, 5).toString(), '%PDF-');
  await control(page, 'confirm').click();
  await control(page, 'record-contract').click();
  await control(page, 'reschedule').click();
  await page.fill('#start', '2027-01-12');
  await page.fill('#end', '2027-01-13');
  await control(page, 'move').click();
  await page.waitForSelector('#ordersRoot:not([aria-busy]) #calendarDays');
  return offer;
}

async function signJob(page) {
  await page.fill('#f-by', 'Jan Zkušební');
  await page.fill('#f-cycles', '3250');
  await page.locator('#workNotes > summary').click();
  await page.setInputFiles('#photos', path.join(__dirname, '../icon-192.png'));
  await page.waitForSelector('#work .docs button:has-text("icon-192.png")');
  await page.check('[name=result][value=clean]');
  await control(page, 'sign').click();
  await page.fill('#statementAtSigning', 'Pilot: zkušební vyjádření zákazníka.');
  const ink = page.locator('#ink');
  await ink.scrollIntoViewIfNeeded();
  const rect = await ink.boundingBox();
  assert.ok(rect && rect.width > 40);
  await page.mouse.move(rect.x + 12, rect.y + rect.height / 2);
  await page.mouse.down();
  for (let x = 20; x < Math.min(rect.width - 10, 160); x += 8)
    await page.mouse.move(rect.x + x, rect.y + rect.height / 2 + Math.sin(x / 8) * 17);
  await page.mouse.up();
  await page.check('#assent');
  const bytes = await download(page, 'finish');
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
  await page.waitForSelector('dialog.receipt');
  await control(page, 'close').click();
  await control(page, 'again').waitFor();
  return bytes;
}

async function run() {
  const { preview } = await import('../server.mjs');
  const { default: worker } = await import('../dist/worker.mjs');
  const archive = evidenceFixture();
  const cert = await certificate();
  const server = https.createServer(cert);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'https://127.0.0.1:' + server.address().port;
  const password = randomBytes(30).toString('hex');
  const app = preview(worker, { origin, password, archive });
  server.on('request', (req, res) => app.emit('request', req, res));
  let browser;
  try {
    browser = await chromium.launch();
    const errors = [];
    async function signIn(mobile = false) {
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        locale: 'cs-CZ',
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
        acceptDownloads: true,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (err) => errors.push(err.message));
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
      );
      await page.clock.setFixedTime(new Date('2027-01-16T12:00:00Z'));
      await page.goto(origin);
      assert.equal((await page.request.get(origin + '/api/evidence')).status(), 401);
      await page.fill('#password', password);
      await page.click('button[type=submit]');
      await page.waitForSelector('#orderList');
      return page;
    }
    const a = await signIn();
    const offer = await scheduleJob(a);
    const [planned] = await localJobs(a);
    assert.equal(planned.phase, 2);
    assert.equal((await archive.get(planned.id)).version, 1);
    assert.equal((await archive.get(planned.id)).record.visit.from, '2027-01-12');
    const worker = await signIn(true);
    assert.deepEqual(await localJobs(worker), []);
    await worker.click('#orderList');
    await control(worker, 'worker-calendar').click();
    await worker.locator('.calendarJob').first().click();
    await worker.waitForSelector('#f-cycles');
    assert.equal(await worker.locator('#officeContract').count(), 0);
    const signed = await signJob(worker);
    const [local] = await localJobs(worker);
    assert.equal(local.phase, 4);
    assert.equal((await archive.get(local.id)).version, 2);
    assert.equal((await archive.get(local.id)).record.form.cycles, '3250');
    assert.equal((await archive.get(local.id)).record.form.customerStatement, 'Pilot: zkušební vyjádření zákazníka.');
    assert.ok(local.documents.some(({ kind }) => kind === 'photo'));
    assert.ok(local.documents.some(({ kind }) => kind === 'protocol'));
    const protocol = local.documents.find(({ kind }) => kind === 'protocol');
    await control(a, 'jobs-home').click();
    await a.locator('.calendarJob.completed').first().click();
    await a.waitForSelector('#officeContract');

    async function save(page, expectedStatus) {
      if ((await page.locator('#jobExtras').getAttribute('open')) === null)
        await page.locator('#jobExtras > summary').click();
      const [response] = await Promise.all([
        page.waitForResponse(
          (r) => r.url() === origin + '/api/evidence/' + local.id && r.request().method() === 'POST'
        ),
        control(page, 'evidence-save').click(),
      ]);
      assert.equal(response.status(), expectedStatus);
      await page.waitForSelector('#ordersRoot:not([aria-busy])');
      return await response.json();
    }

    await a.locator('#jobExtras > summary').click();
    assert.match(await a.locator('#evidenceState').innerText(), /Verze 2/);
    assert.deepEqual(await download(a, 'download-offer'), offer);
    assert.deepEqual(await download(a, 'doc-' + protocol.id), signed);
    const photo = local.documents.find(({ kind }) => kind === 'photo');
    assert.deepEqual(await download(a, 'doc-' + photo.id), Buffer.from(await (await archive.file(local.id, photo.id)).arrayBuffer()));
    assert.equal(archive.jobs.size, 1);
    assert.equal(archive.blobs.size, local.documents.length);
    const b = await signIn();
    assert.deepEqual(await localJobs(b), []);
    await b.click('#tab_customer');
    assert.equal(
      await b.inputValue('#job_customer'),
      '',
      'the first calculator draft remains in its profile'
    );
    await b.click('#orderList');
    await b.locator('#evidenceList > summary').click();
    await control(b, 'evidence-list').click();
    await control(b, 'evidence-open-' + local.id).click();
    await b.waitForSelector('#officeContract');
    await b.locator('#jobExtras > summary').click();
    assert.match(await b.locator('#evidenceState').innerText(), /Verze 2/);
    assert.deepEqual(await download(b, 'doc-' + protocol.id), signed);
    assert.equal((await localJobs(b))[0].id, local.id);
    assert.equal((await localJobs(b))[0].s.no, local.s.no);
    assert.deepEqual((await localJobs(b))[0].s.totals, local.s.totals);
    // Saving a restored job without new documents must preserve its attachments in the shared archive.
    await a.fill('#f-actualCost', '41000');
    assert.equal((await save(a, 200)).version, 3);
    await b.fill('#f-actualCost', '42000');
    const conflict = await save(b, 409);
    assert.equal(conflict.error, 'CONFLICT');
    assert.match(await b.locator('#evidenceState').innerText(), /Místní změny/);
    assert.equal((await localJobs(b))[0].form.actualCost, '42000');
    assert.equal((await archive.get(local.id)).record.form.actualCost, '41000');
    assert.deepEqual(await download(b, 'doc-' + protocol.id), signed);
    await control(b, 'jobs-home').click();
    await control(b, 'list').click();
    await b.locator('#evidenceList > summary').click();
    await control(b, 'evidence-list').click();
    await control(b, 'evidence-open-' + local.id).click();
    await b.getByRole('heading', { name: 'Zakázka ve firemní evidenci' }).waitFor();
    assert.deepEqual(await download(b, 'evidence-file-' + protocol.id), signed);
    assert.equal((await localJobs(b))[0].form.actualCost, '42000');
    assert.deepEqual(errors, []);
    console.log(
      'Two isolated Chromium profiles, shared evidence, exact signed PDF and stale-edit protection OK'
    );
  } finally {
    await browser?.close();
    server.close();
    server.closeAllConnections();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
