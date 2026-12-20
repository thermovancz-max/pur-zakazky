'use strict';
// Run npm run build, then node tests/evidence-browser.cjs with Playwright, Chromium and OpenSSL.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes, createHash } = require('node:crypto');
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

const { memoryGoogle } = require('../google-storage/memory-google.cjs');
const employee = 'realizace-a';
const localAccount = (token, id, name) => ({ id, name, digest: createHash('sha256').update(token).digest('hex') });
const control = (page, action) => page.locator('[data-act="' + action + '"]:visible').last();

async function localJobs(page) {
  return page.evaluate(() => PUROrders.repository('pur-zakazky-1').all());
}

async function download(page, action) {
  const [file] = await Promise.all([page.waitForEvent('download'), control(page, action).click()]);
  return fs.readFile(await file.path());
}

async function scheduleJob(page) {
  await page.click('#settingsBtn');
  const rate = page.locator('input[data-key="crewCost"]');
  await rate.evaluate(el => { for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true; });
  await rate.fill('7031');
  await page.keyboard.press('Escape');
  await page.fill('#job_address', 'Ukázková 1, Jeseník');
  await page.fill('#job_distance', '50');
  await page.click('#tab_customer');
  await page.fill('#job_number', 'N-2026-098');
  await page.fill('#job_customer', 'Jiří Nabídkový');
  await page.click('#saveJob');
  await page.fill('#job_number', 'N-2026-099');
  await page.fill('#job_customer', 'Adam Zkušební');
  await page.fill('#job_customerAddress', 'Ukázková 2, Jeseník');
  await page.check('#job_advance');
  await page.click('#saveJob');
  await page.evaluate(() => window.purCloud.flush());
  await page.click('#orderList');
  await control(page, 'all-jobs').click();
  await page.fill('#find', 'zkusebni');
  await page.locator('[data-act^="quote-accept-"]').click();
  await page.waitForSelector('#acceptedOn');
  await control(page, 'accept').click();
  const offer = await download(page, 'download-offer');
  assert.equal(offer.subarray(0, 5).toString(), '%PDF-');
  await control(page, 'confirm').click();
  await control(page, 'record-contract').click();
  await control(page, 'back-overview').click();
  await page.waitForSelector('#filterPhase');
  assert.equal(await page.inputValue('#find'), 'zkusebni');
  await page.selectOption('#filterPhase', 'waiting');
  await page.locator('.registerEntry').click();
  await control(page, 'reschedule').click();
  await page.fill('#start', '2027-01-12');
  await page.fill('#end', '2027-01-13');
  await page.selectOption('#workerId', employee);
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
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const sheets = memoryGoogle();
  sheets.ctx.setup();
  const connect = () => googleArchive({ endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: sheets.values.get('PUR_STORAGE_SECRET'), fetchImpl: sheets.fetchImpl });
  let archive = connect();
  const cert = await certificate();
  const server = https.createServer(cert);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'https://127.0.0.1:' + server.address().port;
  const password = randomBytes(30).toString('hex');
  const fieldCode = randomBytes(32).toString('base64url'), otherCode = randomBytes(32).toString('base64url');
  const applicators = [localAccount(fieldCode, employee, 'Eda A'), localAccount(otherCode, 'realizace-b', 'Eda B')];
  let app = preview(worker, { origin, password, archive, applicators });
  server.on('request', (req, res) => app.emit('request', req, res));
  let browser;
  try {
    browser = await chromium.launch();
    const errors = [];
    async function signIn(mobile = false, token = '') {
      const context = await browser.newContext({
        ignoreHTTPSErrors: true,
        locale: 'cs-CZ',
        viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
        acceptDownloads: true,
      });
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      page.on('pageerror', (err) => errors.push(err.message));
      await page.route('**/*', (route) =>
        new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
      );
      await page.clock.setFixedTime(new Date('2027-01-16T12:00:00Z'));
      await page.goto(origin + (token ? '/aplikator' : ''));
      assert.equal((await page.request.get(origin + '/api/evidence')).status(), 401);
      await page.fill('#password', token || password);
      await page.click('button[type=submit]');
      if (token) await page.waitForSelector('#ordersRoot:not([aria-busy]) #calendarDays');
      else {
        await page.waitForSelector('#orderList');
        await page.evaluate(() => window.purCloud.flush());
      }
      return page;
    }
    const creator = await signIn();
    const offer = await scheduleJob(creator);
    const [planned] = await localJobs(creator);
    assert.equal(planned.phase, 2);
    const plannedRevision = (await archive.get(planned.id)).version;
    assert.ok(plannedRevision >= 1);
    const items = (await archive.workspace()).items;
    assert.equal(items.find(i => i.key === 'settings').value.rates.crewCost, 7031);
    assert.equal(items.find(i => i.key === 'draft').value.job.customer, 'Adam Zkušební');
    assert.equal(items.filter(i => i.key.startsWith('quote:')).length, 2);
    archive = connect();
    app = preview(worker, { origin, password, archive, applicators });
    assert.equal((await creator.request.get(origin + '/api/evidence')).status(), 401);
    const a = await signIn();
    assert.equal(await a.evaluate(() => r.crewCost), 7031);
    await a.click('#tab_customer');
    assert.equal(await a.inputValue('#job_customer'), 'Adam Zkušební');
    assert.equal(await a.locator('#savedJobs .savedJob').count(), 2);
    await a.click('#orderList');
    await control(a, 'all-jobs').click();
    await a.waitForSelector('#ordersRoot:not([aria-busy]) #entries');
    assert.equal(await a.locator('.registerEntry').count(), 2);
    if (process.env.PUR_SHOTS) {
      await a.screenshot({path: path.join(process.env.PUR_SHOTS, 'register.png')});
      await a.setViewportSize({width:390,height:844});
      await a.screenshot({path: path.join(process.env.PUR_SHOTS, 'register-mobile.png')});
      assert.equal(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await a.setViewportSize({width:1280,height:900});
    }
    await a.selectOption('#filterPhase', 'offer');
    await a.fill('#find', 'jiri');
    assert.match(await a.locator('.registerEntry').innerText(), /Nabídkový/);
    await a.fill('#find', ''); await a.selectOption('#filterPhase', '');
    await control(a, 'list').click();
    await control(a, 'next-period').click();
    await control(a, 'previous-period').click();
    const month = await a.innerText('#periodLabel');
    await a.locator('.calendarJob').first().click();
    await a.waitForSelector('#officeContract');
    await control(a, 'back-overview').click();
    await a.waitForSelector('#calendarDays.calendarMonth');
    assert.equal(await a.innerText('#periodLabel'), month);
    assert.equal((await archive.get(planned.id)).record.visit.from, '2027-01-12');
    const other = await signIn(true, otherCode);
    assert.equal(await other.locator('.calendarJob').count(), 0);
    assert.equal((await other.request.get(origin + '/api/evidence/' + planned.id)).status(), 404);
    const field = await signIn(true, fieldCode);
    assert.equal((await field.request.get(origin + '/api/workspace')).status(), 403);
    assert.equal((await field.request.get(origin + '/js/app.js')).status(), 403);
    assert.equal(await field.locator('#orderList, #registerBtn, .calendarBooking').count(), 0);
    await field.locator('.calendarJob').first().click();
    await field.waitForSelector('#f-cycles');
    assert.equal(await field.locator('#officeContract, #f-actualCost').count(), 0);
    assert.equal(await field.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const signed = await signJob(field);
    const [local] = await field.evaluate(() => PUROrders.repository('pur-vyjezdy-realizace-a').all());
    assert.equal(local.phase, 4);
    const signedVersion = (await archive.get(local.id)).version;
    assert.ok(signedVersion > plannedRevision);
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
    assert.match(await a.locator('#evidenceState').innerText(), new RegExp('Verze ' + signedVersion));
    assert.deepEqual(await download(a, 'download-offer'), offer);
    assert.deepEqual(await download(a, 'doc-' + protocol.id), signed);
    const photo = local.documents.find(({ kind }) => kind === 'photo');
    assert.deepEqual(await download(a, 'doc-' + photo.id), Buffer.from(await (await archive.file(local.id, photo.id)).arrayBuffer()));
    assert.equal((await archive.list()).length, 1);
    assert.ok(sheets.files().length >= local.documents.length + 2);
    const b = await signIn();
    assert.deepEqual(await localJobs(b), []);
    await b.click('#tab_customer');
    assert.equal(await b.inputValue('#job_customer'), 'Adam Zkušební');
    await b.click('#orderList');
    await control(b, 'all-jobs').click();
    await b.fill('#find', 'zkusebni');
    await b.selectOption('#filterPhase', 'done');
    assert.equal(await b.locator('.registerEntry').count(), 1);
    await b.locator('.registerEntry').click();
    await b.waitForSelector('#officeContract');
    assert.ok(await b.isVisible('#f-actualCost'));
    if (process.env.PUR_SHOTS) await b.screenshot({path: path.join(process.env.PUR_SHOTS, 'closed.png')});
    assert.deepEqual(await download(b, 'latest-protocol'), signed);
    await b.goBack();
    await b.waitForSelector('#filterPhase');
    assert.equal(await b.inputValue('#find'), 'zkusebni');
    assert.equal(await b.inputValue('#filterPhase'), 'done');
    await b.locator('.registerEntry').click();
    await b.waitForSelector('#officeContract');
    await b.locator('#jobExtras > summary').click();
    assert.match(await b.locator('#evidenceState').innerText(), new RegExp('Verze ' + signedVersion));
    assert.deepEqual(await download(b, 'doc-' + protocol.id), signed);
    assert.equal((await localJobs(b))[0].id, local.id);
    assert.equal(local.s.no, undefined);
    assert.equal(local.s.totals, undefined);
    assert.equal((await localJobs(b))[0].s.no, planned.s.no);
    assert.deepEqual((await localJobs(b))[0].s.totals, planned.s.totals);
    // Saving a restored job without new documents must preserve its attachments in the shared archive.
    await a.fill('#f-actualCost', '41000');
    assert.equal((await save(a, 200)).version, signedVersion + 1);
    await b.fill('#f-actualCost', '42000');
    const conflict = await save(b, 409);
    assert.equal(conflict.error, 'CONFLICT');
    assert.match(await b.locator('#evidenceState').innerText(), /Místní změny/);
    assert.equal((await localJobs(b))[0].form.actualCost, '42000');
    assert.equal((await archive.get(local.id)).record.form.actualCost, '41000');
    assert.deepEqual(await download(b, 'doc-' + protocol.id), signed);
    await control(b, 'jobs-home').click();
    await control(b, 'all-jobs').click();
    await b.waitForSelector('#ordersRoot:not([aria-busy]) #entries');
    assert.match(await b.locator('.registerEntry').innerText(), /Místní i firemní změny/);
    await control(b, 'evidence-open-' + local.id).click();
    await b.getByRole('heading', { name: 'Zakázka ve firemní evidenci' }).waitFor();
    assert.deepEqual(await download(b, 'evidence-file-' + protocol.id), signed);
    assert.equal((await localJobs(b))[0].form.actualCost, '42000');
    assert.deepEqual(errors, []);
    console.log(
      'Server restart, Sheets settings, offers, list filters, calendar, scoped applicator access, exact signed PDF, conflict OK'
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
