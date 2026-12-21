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
const logoFile = path.join(__dirname, '../icon-192.png');
const contractTemplate = 'Pilotní smlouva pro {{objednatel}} podle nabídky {{cislo_nabidky}}.';
const localAccount = (token, id, name) => ({
  id,
  name,
  digest: createHash('sha256').update(token).digest('hex'),
});
const control = (page, action) => page.locator('[data-act="' + action + '"]:visible').last();

async function verifyNavigationWhileLoading(page) {
  const endpoint = '**/api/evidence';
  let release, started;
  let requests = 0;
  const held = new Promise(resolve => { release = resolve; });
  const requested = new Promise(resolve => { started = resolve; });
  const handle = async route => {
    requests++;
    started();
    await held;
    await route.continue();
  };
  await page.route(endpoint, handle);
  const timeout = 2000;
  const begin = performance.now();
  try {
    await page.locator('#orderList').click();
    await page.getByRole('heading', { name: 'Zakázky', exact: true }).waitFor({ timeout });
    const timer = AbortSignal.timeout(timeout);
    await Promise.race([requested, new Promise((_, reject) => {
      timer.addEventListener('abort', () => reject(new Error('Seznam nepožádal o načtení evidence.')), { once: true });
    })]);
    await control(page, 'list').click({ timeout });
    await page.locator('#calendarDays').waitFor({ timeout });
    const period = await page.locator('#periodLabel').innerText();
    await control(page, 'next-period').click({ timeout });
    assert.notEqual(await page.locator('#periodLabel').innerText(), period);
    await control(page, 'previous-period').click({ timeout });
    assert.equal(await page.locator('#periodLabel').innerText(), period);
    await page.locator('#uxOffers').click({ timeout });
    await page.getByRole('heading', { name: 'Nabídky', exact: true }).waitFor({ timeout });
    await page.locator('#uxOffer').click({ timeout });
    await page.locator('#workspaceTabs').waitFor({ timeout });
    assert.equal(requests, 1, 'Přepínání zbytečně spustilo další čtení stejného seznamu.');
    console.log('Přepínání při čekající evidenci: ' + Math.round(performance.now() - begin) + ' ms za celý průchod.');
  } finally {
    release();
    await page.unroute(endpoint, handle);
  }
}

async function localJobs(page) {
  return page.evaluate(() => PUROrders.repository('pur-zakazky-1').all());
}

async function download(page, action) {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    (typeof action === 'string' ? control(page, action) : action).click(),
  ]);
  return fs.readFile(await file.path());
}

async function waitForSavedQuote(page, number, excludeId = '') {
  const result = await page.waitForFunction(
    ({ value, exclude }) => PURStorage.readArchive(localStorage).find((row) => row.state.job.number === value && row.id !== exclude)?.id,
    { value: number, exclude: excludeId }
  );
  return result.jsonValue();
}

async function openSharedDraft(page, draftId) {
  const ownDraftId = await page.evaluate(() => state.draftMeta.id);
  assert.notEqual(ownDraftId, draftId, 'A remote concept must not silently replace this device’s active concept');
  await page.click('#uxOffers');
  await page.selectOption('#offerFilter', 'drafts');
  await control(page, 'draft-open-' + draftId).click();
  await page.click('#tab_customer');
  assert.equal(await page.inputValue('#job_customer'), 'Adam Zkušební');
  assert.equal(await page.evaluate(() => state.draftMeta.id), draftId);
  assert.equal(await page.evaluate(id => PURStorage.listDrafts(localStorage, { includeArchived: true }).some(draft => draft.id === id), ownDraftId), true);
}

async function scheduleJob(page) {
  await page.click('#uxPerson');
  await page.click('#settingsBtn');
  const rate = page.locator('input[data-key="crewCost"]');
  await rate.evaluate((el) => {
    for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  });
  await rate.fill('7031');
  await page.setInputFiles('#logoUpload', logoFile);
  await page.waitForFunction(() => r.logo?.startsWith('data:image/png;base64,'));
  await page.locator('#contractTemplateText').evaluate((el) => {
    for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  });
  await page.fill('#contractTemplateText', contractTemplate);
  await page.click('#contractTemplateSave');
  await page.waitForFunction((template) => r.contractTemplate === template, contractTemplate);
  await page.keyboard.press('Escape');
  await page.fill('#job_address', 'Ukázková 1, Jeseník');
  await page.fill('#job_distance', '50');
  await page.click('#tab_customer');
  await page.fill('#job_customer', 'Jiří Nabídkový');
  await page.click('#saveJob');
  const first = await waitForSavedQuote(page, 'N0001');
  const firstPdf = await download(page, 'ux-saved-pdf-' + first);
  assert.equal(await page.evaluate(id => PURStorage.readArchive(localStorage).find(row => row.id === id).revision, first), 1);
  await control(page, 'ux-info-' + first).click();
  await control(page, 'quote-revise-' + first).click();
  await page.click('#tab_calculation');
  await page.fill('#job_area', '125');
  await page.click('#saveJob');
  const firstRevision = await waitForSavedQuote(page, 'N0001', first);
  assert.notEqual(firstRevision, first);
  assert.equal(await page.evaluate(id => PURStorage.readArchive(localStorage).find(row => row.id === id).revision, firstRevision), 2);
  assert.match(await page.locator('.offerRow .revisionTag').first().innerText(), /^V02/);
  const firstRevisionPdf = await download(page, 'ux-saved-pdf-' + firstRevision);
  await control(page, 'new-offer').click();
  await page.fill('#job_address', 'Ukázková 1, Jeseník');
  await page.fill('#job_distance', '50');
  await page.click('#tab_customer');
  await page.fill('#job_customer', 'Adam Zkušební');
  await page.fill('#job_customerAddress', 'Ukázková 2, Jeseník');
  await page.check('#job_advance');
  await page.click('#saveJob');
  const second = await waitForSavedQuote(page, 'N0002');
  await page.evaluate(() => window.purCloud.flush());
  await page.click('#uxOffers');
  await page.selectOption('#offerFilter', 'all');
  assert.deepEqual(await download(page, 'ux-saved-pdf-' + first), firstPdf, 'R01 PDF is unchanged after R02');
  const original = await download(page, 'ux-saved-pdf-' + second);
  assert.equal(firstPdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal(original.subarray(0, 5).toString(), '%PDF-');
  await control(page, 'quote-accept-' + second).click();
  await page.waitForSelector('#officeContract');
  await page.locator('#editContract > summary').click();
  await page.fill('#f-contractTerm', 'Do 10 dnů od potvrzení');
  const offer = await download(page, 'download-offer');
  assert.deepEqual(offer, original);
  // Use only generated test bytes as a stand-in for a signed contract scanned by the office.
  await page.waitForSelector('#ordersRoot:not([aria-busy])');
  await page.setInputFiles('#signedContract', {
    name: 'pilotni-smlouva.pdf',
    mimeType: 'application/pdf',
    buffer: firstPdf,
  });
  await page.getByRole('button', { name: 'Náhled podepsané smlouvy' }).waitFor().catch(async (error) => {
    const snapshot = await page.evaluate(async () => {
      const host = document.getElementById('ordersRoot');
      const root = host.shadowRoot;
      const status = root.querySelector('#local')?.textContent;
      const alert = root.querySelector('#problem')?.textContent;
      const input = root.querySelector('#signedContract');
      const [job] = await PUROrders.repository('pur-zakazky-1').all();
      return { busy: host.getAttribute('aria-busy'), status, alert, files: input?.files.length,
        documents: job?.documents.map(({ kind }) => kind) };
    });
    console.error('Signed contract upload state', snapshot);
    throw error;
  });
  await control(page, 'confirm').click();
  await control(page, 'record-contract').click();
  await control(page, 'back-overview').click();
  await page.waitForSelector('#filterPhase');
  await page.selectOption('#filterPhase', 'waiting');
  await page.locator('.registerEntry').click();
  await control(page, 'reschedule').click();
  await page.fill('#start', '2027-01-12');
  await page.fill('#end', '2027-01-13');
  await page.selectOption('#workerId', employee);
  await control(page, 'move').click();
  await page.waitForSelector('#ordersRoot:not([aria-busy])');
  // Reopen the accepted offer's working concept with a harmless contact update.
  // Another device must choose this concept explicitly; it must not replace its own active draft.
  await page.click('#uxOffer');
  await page.click('#tab_customer');
  await page.fill('#job_customerPhone', '+420 777 123 456');
  await page.fill('#job_customerEmail', 'zakaznik@example.invalid');
  await page.evaluate(() => window.purCloud.flush());
  const draftId = await page.evaluate(() => state.draftMeta.id);
  return { offer, first, firstRevision, second, firstPdf, firstRevisionPdf, draftId };
}

async function signJob(page) {
  await page.fill('#f-by', 'Jan Zkušební');
  await page.fill('#f-cycles', '3250');
  await page.locator('#workNotes > summary').click();
  await page.setInputFiles('#photos', logoFile);
  await page.waitForSelector('#work .photoGrid .photoPreview:has-text("icon-192.png")');
  await page.waitForSelector('#work .photoPreview img');
  await page.check('#f-scopeConfirmed');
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
  await control(page, 'latest-protocol').waitFor();
  assert.equal(await page.locator('#completedDetails').getAttribute('open'), null);
  return bytes;
}

async function run() {
  const { preview } = await import('../server.mjs');
  const { default: worker } = await import('../dist/worker.mjs');
  const { googleArchive } = await import('../integrations/google-archive.mjs');
  const sheets = memoryGoogle();
  sheets.ctx.setup();
  const uploadCalls = new Map();
  const fetchImpl = (_url, init) => {
    const request = JSON.parse(init.body);
    if (request.action === 'stage')
      uploadCalls.set(request.file.id, (uploadCalls.get(request.file.id) || 0) + 1);
    return sheets.fetchImpl(_url, init);
  };
  const connect = () =>
    googleArchive({
      endpoint: 'https://script.google.com/macros/s/test/exec',
      secret: sheets.values.get('PUR_STORAGE_SECRET'),
      fetchImpl,
    });
  let archive = connect();
  const cert = await certificate();
  const server = https.createServer(cert);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'https://127.0.0.1:' + server.address().port;
  const password = randomBytes(30).toString('hex');
  const fieldCode = randomBytes(32).toString('base64url'),
    otherCode = randomBytes(32).toString('base64url');
  const applicators = [
    localAccount(fieldCode, employee, 'Eda A'),
    localAccount(otherCode, 'realizace-b', 'Eda B'),
  ];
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
        await page.waitForFunction(() => window.purCloud);
        await page.evaluate(() => window.purCloud.flush());
      }
      return page;
    }
    const creator = await signIn();
    const { offer, first, firstRevision, second, firstPdf, firstRevisionPdf, draftId } = await scheduleJob(creator);
    const [planned] = await localJobs(creator);
    assert.equal(planned.phase, 2);
    const storedPlan = await archive.get(planned.id);
    const plannedRevision = storedPlan.version;
    assert.ok(plannedRevision >= 1);
    assert.equal(storedPlan.record.contractTemplate, contractTemplate);
    assert.equal(storedPlan.record.form.contractTerm, 'Do 10 dnů od potvrzení');
    assert.equal(storedPlan.record.visit.from, '2027-01-12');
    assert.equal(storedPlan.record.visit.to, '2027-01-13');
    const storedContract = storedPlan.record.documents.find(({ kind }) => kind === 'contract');
    assert.ok(storedContract);
    assert.deepEqual(Buffer.from(await (await archive.file(planned.id, storedContract.id)).arrayBuffer()), firstPdf);
    const items = (await archive.workspace()).items;
    assert.equal(items.find((i) => i.key === 'settings').value.rates.crewCost, 7031);
    assert.equal(items.find((i) => i.key === 'settings').value.rates.contractTemplate, contractTemplate);
    const logo = 'data:image/png;base64,' + (await fs.readFile(logoFile)).toString('base64');
    assert.equal(items.find((i) => i.key === 'settings').value.rates.logo, logo);
    assert.equal(items.find((i) => i.key === 'draft:' + draftId).value.job.customer, 'Adam Zkušební');
    assert.equal(items.filter((i) => i.key.startsWith('quote:')).length, 3);
    const offerKeys = [first, firstRevision, second];
    for (const id of offerKeys) {
      const { pdf } = items.find((item) => item.key === 'quote:' + id).value;
      assert.equal(uploadCalls.get(pdf.id), 1);
      assert.deepEqual(
        Buffer.from(await (await archive.quotePdf(id)).arrayBuffer()),
        id === first ? firstPdf : id === firstRevision ? firstRevisionPdf : offer
      );
    }
    archive = connect();
    app = preview(worker, { origin, password, archive, applicators });
    assert.equal((await creator.request.get(origin + '/api/evidence')).status(), 401);
    const a = await signIn();
    assert.equal(await a.evaluate(() => PURStorage.readSettings(localStorage, PURCalculator.DEFAULT).crewCost), 7031);
    assert.equal(await a.evaluate(() => PURStorage.readSettings(localStorage, PURCalculator.DEFAULT).logo), logo);
    assert.equal(await a.evaluate(() => PURStorage.readSettings(localStorage, PURCalculator.DEFAULT).contractTemplate), contractTemplate);
    await openSharedDraft(a, draftId);
    assert.equal(await a.evaluate(() => PURStorage.readArchive(localStorage).length), 3);
    await verifyNavigationWhileLoading(a);
    await a.click('#uxOffers');
    await a.selectOption('#offerFilter', 'all');
    assert.deepEqual(await download(a, 'ux-saved-pdf-' + first), firstPdf);
    assert.deepEqual(await download(a, 'ux-saved-pdf-' + firstRevision), firstRevisionPdf);
    assert.deepEqual(await download(a, 'ux-saved-pdf-' + second), offer);
    // An accepted offer remains searchable with its exact PDF and a link to its job.
    const restoredOffer = await a.request.get(origin + '/api/workspace/quotes/' + second + '/pdf');
    assert.equal(restoredOffer.status(), 200);
    assert.deepEqual(await restoredOffer.body(), offer);
    await a.selectOption('#offerFilter', 'latest');
    assert.equal(await a.locator('[data-act="offer-job-' + planned.id + '"]').count(), 1);
    await a.fill('#find', 'jiri');
    assert.match(await a.locator('.offerRow').innerText(), /Nabídkový/);
    await a.fill('#find', '');
    await a.click('#orderList');
    await control(a, 'all-jobs').click();
    await a.locator('.registerEntry').waitFor();
    assert.equal(await a.locator('.registerEntry').count(), 1);
    if (process.env.PUR_SHOTS) {
      await a.screenshot({ path: path.join(process.env.PUR_SHOTS, 'register.png') });
      await a.setViewportSize({ width: 390, height: 844 });
      await a.screenshot({ path: path.join(process.env.PUR_SHOTS, 'register-mobile.png') });
      assert.equal(await a.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await a.setViewportSize({ width: 1280, height: 900 });
    }
    await control(a, 'list').click();
    await control(a, 'next-period').click();
    await control(a, 'previous-period').click();
    const month = await a.innerText('#periodLabel');
    await a.locator('.calendarJob').first().click();
    await a.waitForSelector('#officeContract', { state: 'attached' });
    await control(a, 'back-overview').click();
    await a.waitForSelector('#calendarDays.calendarMonth');
    assert.equal(await a.innerText('#periodLabel'), month);
    assert.equal((await archive.get(planned.id)).record.visit.from, '2027-01-12');
    const other = await signIn(true, otherCode);
    assert.equal(await other.locator('.calendarJob').count(), 0);
    assert.equal((await other.request.get(origin + '/api/evidence/' + planned.id)).status(), 404);
    const field = await signIn(true, fieldCode);
    assert.equal((await field.request.get(origin + '/api/workspace')).status(), 403);
    assert.equal(
      (await field.request.get(origin + '/api/workspace/quotes/' + second + '/pdf')).status(),
      403
    );
    assert.equal((await field.request.get(origin + '/js/app.js')).status(), 403);
    assert.equal(await field.locator('#orderList, #registerBtn, .calendarBooking').count(), 0);
    await field.locator('.calendarJob').first().click();
    await field.waitForSelector('#f-cycles');
    assert.equal(await field.getByRole('link', { name: 'Navigovat v Mapy.com' }).count(), 1);
    assert.equal(await field.locator('#officeContract, #f-actualCost').count(), 0);
    assert.equal(await field.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    const signed = await signJob(field);
    const [local] = await field.evaluate(() => PUROrders.repository('pur-vyjezdy-realizace-a').all());
    assert.equal(local.phase, 4);
    const signedVersion = (await archive.get(local.id)).version;
    assert.ok(signedVersion > plannedRevision);
    assert.equal((await archive.get(local.id)).record.form.cycles, '3250');
    assert.equal(
      (await archive.get(local.id)).record.form.customerStatement,
      'Pilot: zkušební vyjádření zákazníka.'
    );
    assert.ok(local.documents.some(({ kind }) => kind === 'photo'));
    assert.ok(local.documents.some(({ kind }) => kind === 'protocol'));
    const protocol = local.documents.find(({ kind }) => kind === 'protocol');
    await a.click('#orderList');
    if (!(await a.locator('#calendarDays').isVisible())) await control(a, 'list').click();
    await a.locator('.calendarJob.completed').first().click();
    await a.waitForSelector('#officeContract', { state: 'attached' });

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
    await a.locator('#completedDetails > summary').click();
    assert.deepEqual(await download(a, 'download-offer'), offer);
    assert.deepEqual(await download(a, 'latest-protocol'), signed);
    await control(a, 'contract').click();
    assert.deepEqual(await download(a, 'pdf'), firstPdf);
    await control(a, 'close').click();
    const photo = local.documents.find(({ kind }) => kind === 'photo');
    assert.deepEqual(await download(a, 'doc-' + photo.id), await fs.readFile(logoFile));
    assert.deepEqual(
      Buffer.from(await (await archive.file(local.id, photo.id)).arrayBuffer()),
      await fs.readFile(logoFile)
    );
    assert.equal((await archive.list()).length, 1);
    assert.ok(sheets.files().length >= local.documents.length + 2);
    const b = await signIn();
    assert.deepEqual(await localJobs(b), []);
    await openSharedDraft(b, draftId);
    await b.click('#orderList');
    await control(b, 'all-jobs').click();
    await b.fill('#find', 'zkusebni');
    await b.selectOption('#filterPhase', 'done');
    await b.locator('.registerEntry').waitFor();
    assert.equal(await b.locator('.registerEntry').count(), 1);
    await b.locator('.registerEntry').click();
    await b.waitForSelector('#officeContract', { state: 'attached' });
    assert.ok(await b.isVisible('#f-actualCost'));
    assert.equal(await b.locator('.jobScope').count(), 1);
    assert.equal(await b.locator('[data-act=work-view]').count(), 0);
    assert.equal(await b.getByLabel('Skutečná spotřeba (cykly)', { exact: true }).count(), 1);
    assert.equal(await b.locator('#f-cycles').inputValue(), '3250');
    assert((await b.locator('.completionSummary').textContent()).includes(local.form.customerStatement));
    assert.equal(await b.locator('.completionSummary [data-act="latest-protocol"]').count(), 1);
    assert.equal(await b.locator('#f-person').count(), 0);
    assert.equal(await b.locator('#completedDetails').getAttribute('open'), null);
    assert.equal(await b.locator('[data-act="doc-' + photo.id + '"]').count(), 1);
    assert.equal(await b.locator('[data-act="doc-' + protocol.id + '"]').count(), 0);
    await b.setViewportSize({ width: 390, height: 844 });
    assert.equal(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await b.setViewportSize({ width: 1280, height: 900 });
    if (process.env.PUR_SHOTS) await b.screenshot({ path: path.join(process.env.PUR_SHOTS, 'closed.png') });
    assert.deepEqual(await download(b, 'latest-protocol'), signed);
    await b.goBack();
    await b.waitForSelector('#filterPhase');
    assert.equal(await b.inputValue('#find'), 'zkusebni');
    assert.equal(await b.inputValue('#filterPhase'), 'done');
    await b.locator('.registerEntry').click();
    await b.waitForSelector('#officeContract', { state: 'attached' });
    await b.locator('#jobExtras > summary').click();
    assert.match(await b.locator('#evidenceState').innerText(), new RegExp('Verze ' + signedVersion));
    assert.deepEqual(await download(b, 'latest-protocol'), signed);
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
    assert.deepEqual(await download(b, 'latest-protocol'), signed);
    await b.click('#orderList');
    await control(b, 'all-jobs').click();
    await b.getByText('Místní i firemní změny', { exact: true }).waitFor();
    assert.match(await b.locator('.registerEntry').innerText(), /Místní i firemní změny/);
    await control(b, 'evidence-open-' + local.id).click();
    await b.getByRole('heading', { name: 'Zakázka ve firemní evidenci' }).waitFor();
    assert.deepEqual(await download(b, 'evidence-file-' + protocol.id), signed);
    assert.equal((await localJobs(b))[0].form.actualCost, '42000');
    assert.deepEqual(errors, []);
    console.log(
      'Server restart, settings, logo, contract template, explicit shared draft selection, immutable R01/R02 PDFs, contract, dates, scope confirmation, photo, signed PDF and permissions OK'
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
