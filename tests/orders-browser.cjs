'use strict';
// node tests/orders-browser.cjs http://127.0.0.1:8797/ /path/to/standalone.html /temp/result
const { chromium } = require('playwright');
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const origin = process.argv[2] || 'http://127.0.0.1:8797/';
assert.ok(['127.0.0.1', 'localhost'].includes(new URL(origin).hostname));
const out = process.argv[4] || fs.mkdtempSync(path.join(os.tmpdir(), 'pur-orders-'));
fs.mkdirSync(out, { recursive: true });
(async () => {
  const lib = await import(pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.mjs')).href);
  for (const mode of ['area', 'cycles', 'volume', 'URSA', ...(process.argv[3] ? ['demo'] : [])]) {
    if (process.env.ORDER_MODES && !process.env.ORDER_MODES.split(',').includes(mode)) continue;
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'pur-flow-'));
    const sample = mode === 'demo';
    let p, context;
    const errors = [];
    const url = sample ? pathToFileURL(path.resolve(process.argv[3])).href : origin;
    async function launch(offline = false) {
      context = await chromium.launchPersistentContext(profile, {
        locale: 'cs-CZ',
        viewport: { width: 1280, height: 855 },
        offline,
        acceptDownloads: true,
      });
      p = context.pages()[0];
      p.setDefaultTimeout(16000);
      p.on('dialog', (d) => d.accept());
      p.on('pageerror', (err) => errors.push(err.message));
      p.on('request', (req) => {
        if (/^https?:/.test(req.url()) && new URL(req.url()).origin !== new URL(origin).origin)
          errors.push('external request');
      });
    }
    const act = (a) =>
      p
        .locator('[data-act="' + a + '"]:visible')
        .last()
        .click();
    const field = (k, v) => p.fill('#f-' + k, String(v));
    const fill = (k, v) => p.fill('#job_' + k, String(v));
    const shot = (name) =>
      p.screenshot({ path: path.join(out, mode + '-' + name + '.png'), animations: 'disabled' });
    const data = () =>
      p.evaluate(async () => {
        const db = PUROrders.repository(
          document.documentElement.hasAttribute('data-example') ? 'pur-vzor-zakazky-1' : 'pur-zakazky-1'
        );
        const all = await db.all();
        if (all.length !== 1) throw Error('wrong count ' + all.length);
        return all[0];
      });
    async function getFile(key) {
      const [download] = await Promise.all([p.waitForEvent('download'), act(key)]);
      return fs.readFileSync(await download.path());
    }
    async function pdf(key, kind) {
      const file = await getFile(key);
      const doc = await lib.getDocument({ data: new Uint8Array(file), useSystemFonts: true }).promise;
      let str = '',
        images = 0;
      for (let i = 1; i <= doc.numPages; i++) {
        const pg = await doc.getPage(i);
        str += (await pg.getTextContent()).items.map((t) => t.str).join('');
        const ops = await pg.getOperatorList();
        images += ops.fnArray.filter(
          (x) => x === lib.OPS.paintImageXObject || x === lib.OPS.paintInlineImageXObject
        ).length;
      }
      str = str.replace(/\s+/g, '');
      assert(str.includes('AdamVzorový'));
      assert(!/marže|Provize|spotřeba|Náklad|Polyol|ISO\/|INTERNÍTEST/i.test(str));
      if (kind === 'contract') {
        assert(str.includes('Smlouvaodílo'));
        assert(str.includes('Kč/' + (mode === 'cycles' ? 'cyklus' : mode === 'volume' ? 'm³' : 'm²')));
        assert(str.includes('Záloha30%'));
      } else if (kind === 'signed') {
        assert.equal(images, 1);
        assert(str.includes('Podpiszákazníka'));
        assert(
          str.includes(
            mode === 'area' ? 'Převzatosvýhradami' : mode === 'URSA' ? 'Nepřevzato' : 'Převzatobezvýhrad'
          )
        );
        if (mode === 'area') assert(str.includes('Opravitokraj'));
      }
      fs.writeFileSync(path.join(out, mode + '-' + kind + '.pdf'), file);
      await doc.destroy();
      return file;
    }
    const fit = async (screen) => {
      for (const width of [320, 390, 768, 1280]) {
        await p.setViewportSize({ width, height: 840 });
        const dims = await p.evaluate(() => {
          const s = document.getElementById('ordersRoot').shadowRoot;
          const el = s.querySelector('dialog[open]') || s.getElementById('stage');
          return [document.documentElement.scrollWidth - innerWidth, el.scrollWidth - el.clientWidth];
        });
        assert(
          dims.every((x) => x <= 1),
          mode + ' ' + screen + ' ' + width + ' ' + dims
        );
        if (mode === 'area' && width === 390) await shot(screen + '-mobile');
      }
    };
    try {
      await launch();
      await p.clock.setFixedTime(new Date('2027-01-16T12:00:00Z'));
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (!sample) {
        await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
        if (mode === 'URSA') {
          await p.click('[data-technology=ursa]');
          await p.click('#editUrsaRates');
          for (const [k, v] of Object.entries({
            ursaBagPrice: 990,
            ursaMachine: 450,
            ursaWage: 4500,
            ursaPpe: 250,
            ursaLoosePerf: 35,
          }))
            await p.fill('#rates_' + k, String(v));
          await p.click('#closeSettings');
          await fill('ursaArea', 120);
        } else if (mode !== 'area') {
          await p.selectOption('#job_quantityMode', mode);
          if (mode === 'cycles') await fill('cycleCount', 2819);
          else {
            await fill('netVolume', 30);
            await fill('volumeArea', 120);
          }
        }
        await fill('address', 'Lipová 151, Jeseník');
        await fill('distance', 50);
        await p.click('#tab_customer');
        await fill('number', 'N-2026-025');
        await fill('customer', 'Adam Vzorový');
        await fill('customerAddress', 'Jesenní 2, Jeseník');
        await p.check('#job_advance');
        await p.click('#saveJob');
        await fit('quote');
        if (mode === 'area') {
          await p.click('#tab_calculation');
          await fill('area', 131);
          await p.click('#tab_customer');
          await p.click('[data-contract-job]');
        } else await p.click('#takeQuote');
      }
      await p.waitForSelector('#acceptedOn');
      await fit('intake');
      await act('accept');
      await p.waitForSelector('#f-from');
      await field('from', '2027-01-12');
      await field('to', '2027-01-13');
      const base = await data();
      assert.equal(base.phase, 1);
      assert.equal(base.s.qty, mode === 'cycles' ? 2819 : mode === 'volume' ? 30 : 120);
      assert.equal(base.s.u, mode === 'cycles' ? 'cyklů' : mode === 'volume' ? 'm³' : 'm²');
      await field('team', 'INTERNÍ TEST');
      await fit('contract');
      await shot('contract');
      await pdf('download-offer', 'quote');
      await field('to', '2027-01-11');
      await act('contract');
      assert(await p.isVisible('#problem'));
      await field('to', '2027-01-13');
      await act('contract');
      await fit('terms');
      const draft = await pdf('pdf', 'contract');
      assert.equal((await data()).phase, 1);
      await act('confirm');
      await act('schedule');
      await p.waitForSelector('#f-done');
      if (mode === 'area') {
        await act('reschedule');
        await p.fill('#start', '2027-01-14');
        await p.fill('#end', '2027-01-13');
        await act('move');
        assert(await p.isVisible('#modalError'));
        await p.fill('#end', '2027-01-15');
        await act('move');
        await p.waitForSelector('#sheet', { state: 'hidden' });
        const afterMove = await data();
        assert.equal(afterMove.form.from, '2027-01-12');
        assert.equal(afterMove.visit.from, '2027-01-14');
      }
      if (sample) await act('example');
      else {
        await act('asplanned');
        await field('by', 'Jan Ukázkový');
        await field('workDate', mode === 'area' ? '2027-01-15' : '2027-01-13');
        if (mode === 'URSA') {
          await field('packs', 37);
          await field('rest', 9000);
          await act('handover');
          assert(await p.isVisible('#problem'));
          await field('rest', 1.6);
          assert((await p.innerText('#usedKg')).includes('612,6'));
        } else {
          await field('iso', 201);
          await field('poly', 188);
          if (mode !== 'cycles') await field('cycles', 3250);
        }
      }
      await field('hours', '10');
      await fit('work');
      if (mode === 'area') {
        await p.setInputFiles('#photos', 'icon-192.png');
        await p.waitForSelector('.docs button:has-text("icon-192.png")');
        await field('done', '125');
        await act('handover');
        assert(await p.isVisible('#problem'));
        await field('change', 'Upřesněno měřením na stavbě.');
        await p.waitForSelector('#ordersRoot:not([aria-busy])');
        await p.reload();
        await p.waitForSelector('#f-done');
        assert.equal(await p.inputValue('#f-done'), '125');
        assert.equal((await data()).s.totals.total, base.s.totals.total);
      }
      await act('handover');
      await act('sign');
      assert(await p.isVisible('#problem'));
      const outcome = mode === 'area' ? 'defect' : mode === 'URSA' ? 'refused' : 'clean';
      await p.check('[name=result][value=' + outcome + ']');
      if (outcome !== 'clean') {
        await field('remark', 'Opravit okraj');
        await field('due', '2027-01-17');
      }
      await fit('handover');
      await act('sign');
      await fit('signature');
      await act('finish');
      assert(await p.isVisible('#modalError'));
      if (mode === 'cycles') await p.setViewportSize({ width: 390, height: 844 });
      const draw = async () => {
        await p.locator('#ink').scrollIntoViewIfNeeded();
        const c = await p.locator('#ink').boundingBox();
        await p.mouse.move(c.x + 12, c.y + 73);
        await p.mouse.down();
        for (let x = 15; x < 210; x += 9) await p.mouse.move(c.x + x, c.y + 70 + Math.sin(x / 11) * 26);
        await p.mouse.up();
      };
      await draw();
      await act('clear');
      await draw();
      await p.check('#assent');
      const signed = await pdf('finish', 'signed');
      await p.waitForSelector('dialog.receipt');
      await act('close');
      assert.equal((await data()).phase, 4);
      assert(!JSON.stringify(await data()).includes('data:image/'));
      await field('actualCost', 45123);
      assert((await p.innerText('#result')).includes('Marže'));
      await fit('final');
      await shot('final');
      const last = p.url();
      await context.close();
      await launch(true);
      await p.goto(last, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await p.waitForSelector('[data-act=again]');
      assert(await p.isDisabled('#f-person'));
      assert.equal(await p.inputValue('#f-actualCost'), '45123');
      assert.deepEqual(await getFile('again'), signed);
      assert.deepEqual(
        await getFile('doc-' + base.documents[0].id),
        fs.readFileSync(path.join(out, mode + '-quote.pdf'))
      );
      await act('list');
      await fit('list');
      await p.fill('#find', 'Vzorový');
      assert.equal(await p.locator('.entry').count(), 1);
      await p.locator('.entry').click();
      await act('revision');
      await p.waitForSelector('#f-by');
      assert.equal((await data()).phase, 2);
      assert.equal((await data()).reports[0].fields.outcome, outcome);
      assert.deepEqual(
        await getFile('doc-' + (await data()).documents.find((d) => d.kind === 'protocol').id),
        signed
      );
      if (mode === 'area') {
        await act('quote');
        assert.equal(await p.inputValue('#job_area'), '131');
      }
      assert.deepEqual(errors, []);
      console.log(
        mode,
        'OK',
        base.s.qty,
        base.s.u,
        draft.length,
        signed.length,
        'offline restart & exact copy'
      );
    } catch (err) {
      await shot('failed').catch(() => {});
      console.error(
        errors,
        await p
          .locator('#ordersRoot')
          .evaluate((el) => el.shadowRoot?.textContent.slice(-430))
          .catch(() => '')
      );
      throw err;
    } finally {
      await context?.close();
    }
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
