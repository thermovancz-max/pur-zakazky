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
    const statement = ['area', 'cycles'].includes(mode) ? 'Rozsah jsem zkontroloval.\nDěkuji za úklid.' : '';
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
      if (key === 'contract') {
        await act('contract');
        await p.locator('#modalHeading', { hasText: 'Náhled smlouvy' }).waitFor();
      }
      const [download] = await Promise.all([p.waitForEvent('download'), act(key === 'contract' ? 'pdf' : key)]);
      if (key === 'contract') await act('close');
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
      assert(!/marže|Provize|Náklad/i.test(str));
      if (kind === 'job') {
        assert.equal(doc.numPages, 1);
        assert(str.includes('Zakázkovýlist'));
        assert(str.includes('Termínaposádka'));
        assert(str.includes('Skutečnárealizace'));
        assert(str.includes('Převzetízákazníkem'));
        assert(str.includes(mode === 'URSA' ? 'Načatépytle' : 'cyklů'));
        assert(!/Polyol|ISO\//i.test(str));
        assert(!str.includes('Kč'));
        assert(!str.includes('Sjednanálhůta'));
        assert(str.includes(mode === 'area' ? '07:30' : '08:00'));
      } else {
        assert(!/spotřeba|Polyol|ISO\/|INTERNÍTEST/i.test(str));
      }
      if (kind === 'contract') {
        assert(str.includes('Smlouvaodílo'));
        assert(str.includes('Kč/' + (mode === 'cycles' ? 'cyklus' : mode === 'volume' ? 'm³' : 'm²')));
        assert(str.includes('Záloha30%'));
        assert.equal(str.includes('Sjednanálhůta'), mode === 'area');
        if (mode === 'area') assert(str.includes('Do30dnůodpřipravenostistavby'));
        assert(!/07:30|08:00/.test(str));
      } else if (kind === 'signed') {
        assert.equal(images, 1);
        assert(str.includes('Podpiszákazníka'));
        assert(
          str.includes(
            mode === 'area' ? 'Převzatosvýhradami' : mode === 'URSA' ? 'Nepřevzato' : 'Převzatobezvýhrad'
          )
        );
        if (mode === 'area') assert(str.includes('Opravitokraj'));
        const label = 'Vyjádřenízákazníka';
        assert.equal(str.includes(label), Boolean(statement));
        if (statement) assert(str.includes(statement.replace(/\s+/g, '')));
      }
      fs.writeFileSync(path.join(out, mode + '-' + kind + '.pdf'), file);
      await doc.destroy();
      return file;
    }
    const fit = async (screen) => {
      for (const width of screen === 'work' ? [320, 390, 768, 1100, 1280] : [320, 390, 768, 1280]) {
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
        if (screen === 'work') {
          const [scope, work, handover] = await p.evaluate(() => {
            const doc = document.getElementById('ordersRoot').shadowRoot;
            return [...doc.querySelectorAll('.jobScope, #work, #handover')]
              .map((el) => el.getBoundingClientRect().toJSON());
          });
          assert.equal(scope.left, work.left);
          assert.equal(work.left, handover.left);
          assert.equal(scope.right, work.right);
          assert.equal(work.right, handover.right);
          assert(scope.bottom < work.top);
          assert(work.bottom < handover.top);
        }
        if (mode === 'area' && width === 390) await shot(screen + '-mobile');
      }
    };
    async function openCalendar() {
      await p.click('#orderList');
      await act('list');
    }
    async function openOffice() {
      await p.click('#orderList');
      if (!(await p.isVisible('#find'))) await act('all-jobs');
      await p.fill('#find', 'Vzorový');
      assert.equal(await p.locator('.entry').count(), 1);
      await p.locator('.entry').click();
      await p.waitForSelector('#officeContract', { state: 'attached' });
    }
    try {
      await launch();
      await p.clock.setFixedTime(new Date('2027-01-16T12:00:00Z'));
      await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
      if (!sample) {
        await p.waitForFunction(() => Boolean(navigator.serviceWorker.controller), null, { timeout: 30000 });
        if (mode === 'area') {
          await p.click('#orderList');
          await p.getByRole('heading', { name: 'Zakázky', exact: true }).waitFor();
          assert.equal(await p.locator('#orderList').getAttribute('aria-current'), 'page');
          assert.equal(await p.getByRole('navigation', { name: 'Hlavní navigace' }).getByRole('button').count(), 3);
          await p.waitForSelector('#find');
          await p.reload();
          await p.waitForSelector('#find');
          assert.equal(await p.getByRole('button', { name: 'Seznam', exact: true }).getAttribute('aria-pressed'), 'true');
          await p.click('#uxOffer');
        }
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
        await fit('quote');
      } else await p.click('#tab_customer');
      await p.click('#saveJob');
      const acceptOffer = p.locator('.offerRow [data-act^="quote-accept-"]');
      await acceptOffer.waitFor();
      assert.equal(await p.evaluate(() => PURStorage.readArchive(localStorage)[0].revision), 1);
      assert.match(await p.locator('.offerRow .revisionTag').first().innerText(), /^V01/);
      if (mode === 'area') {
        await p.click('#uxOffer');
        await p.click('#tab_calculation');
        await fill('area', 131);
        await p.click('#uxOffers');
      }
      await acceptOffer.click();
      await fit('contract-preparation');
      await p.waitForSelector('#officeContract', { state: 'attached' });
      if (mode === 'area') {
        await openCalendar();
        await p.locator('summary', { hasText: 'Bez termínu (1)' }).click();
        await p.locator('.entry').click();
      }
      if (mode === 'area') {
        await p.locator('#editContract > summary').click();
        await field('contractTerm', 'Do 30 dnů od připravenosti stavby');
      }
      const base = await data();
      assert.equal(base.phase, 1);
      assert.equal(base.s.qty, mode === 'cycles' ? 2819 : mode === 'volume' ? 30 : 120);
      assert.equal(base.s.u, mode === 'cycles' ? 'cyklů' : mode === 'volume' ? 'm³' : 'm²');
      await fit('contract');
      await shot('contract');
      await pdf('download-offer', 'quote');
      const draft = await pdf('contract', 'contract');
      assert.equal(await p.isVisible('#sheet'), false);
      assert.equal((await data()).phase, 1);
      await act('confirm');
      await act('record-contract');
      await p.waitForSelector('[data-act=reschedule]');
      const confirmed = await data();
      assert.equal(confirmed.phase, 2);
      assert.equal(confirmed.form.from, '');
      assert.equal(confirmed.visit, undefined);
      assert.equal(await p.locator('[data-act=work-view]').count(), 0);
      if (mode === 'area') {
        await openCalendar();
        await act('book-2027-01-12');
        assert.equal(await p.inputValue('#start'), '2027-01-12');
        assert.equal(await p.inputValue('#scheduleJob'), confirmed.id);
      } else {
        await act('reschedule');
        await p.fill('#start', mode === 'cycles' ? '2027-01-13' : '2027-01-12');
      }
      if (mode !== 'cycles') await p.fill('#end', '2027-01-13');
      await p.fill('#arrival', '08:00');
      await p.fill('#team', 'INTERNÍ TEST');
      await act('move');
      await p.waitForSelector('#visitPlanner', { state: 'hidden' });
      if (mode === 'cycles') assert.equal((await data()).visit.to, '2027-01-13');
      if (mode === 'area') {
        await p.locator('.calendarJob').first().click();
        await p.waitForSelector('#officeContract', { state: 'attached' });
        assert.equal(await p.getByRole('heading', { name: 'Smlouva', exact: true }).count(), 1);
        assert.equal(await p.locator('#officeContract [data-act="download-offer"]').count(), 0);
        assert.equal(await p.locator('.jobScope [data-act="download-offer"]').count(), 1);
        assert.equal(await p.getByRole('heading', { name: 'Smluvní strany', exact: true }).count(), 0);
        await act('reschedule');
        await p.waitForSelector('#visitPlanner');
        assert.equal(await p.isVisible('#calendarDays'), true);
        assert.equal(await p.isVisible('#sheet'), false);
        await act('book-2027-01-14');
        assert.equal(await p.inputValue('#start'), '2027-01-14');
        assert.equal(await p.inputValue('#end'), '2027-01-15');
        assert.equal(await p.inputValue('#team'), 'INTERNÍ TEST');
        await p.fill('#end', '2027-01-13');
        await act('move');
        await p.waitForSelector('#planningError');
        await p.fill('#end', '2027-01-15');
        await p.fill('#arrival', '07:30');
        await act('move');
        await p.waitForSelector('#visitPlanner', { state: 'hidden' });
        const afterMove = await data();
        assert.equal(afterMove.form.from, '');
        assert.equal(afterMove.form.contractTerm, 'Do 30 dnů od připravenosti stavby');
        assert.equal(afterMove.visit.from, '2027-01-14');
        await p.locator('.calendarJob').first().click();
        await pdf('doc-' + confirmed.documents.find((f) => f.kind === 'draft').id, 'contract');
        await openCalendar();
        await fit('calendar');
        await p.waitForSelector('#calendarDays.calendarMonth');
        assert.equal(await p.locator('#calendarWeekdays span').count(), 7);
        assert.equal(await p.locator('.calendarDay:not(.outsideMonth)').count(), 31);
        assert.equal(await p.locator('.calendarJob').count(), 2);
        assert.equal(await p.locator('.calendarJob').first().getByText('07:30').count(), 1);
        assert.equal(await p.locator('.calendarJob').last().getByText('Pokračování').count(), 1);
        assert.match(await p.locator('.calendarJob').first().getAttribute('title'), /INTERNÍ TEST/);
        assert.match(await p.locator('.calendarPlace').first().innerText(), /Jeseník/);
        assert.match(await p.locator('.calendarSpecs').first().innerText(), /^120\s*m² · PUR pěna$/);
        await act('next-period');
        await p.getByRole('heading', { name: 'únor 2027', exact: true }).waitFor();
        assert.equal(await p.locator('.calendarJob').count(), 0);
        await act('previous-period');
        await p.getByRole('heading', { name: 'leden 2027', exact: true }).waitFor();
        await act('calendar-today');
        await p.setViewportSize({ width: 390, height: 844 });
        await p.waitForSelector('#calendarDays:not(.calendarMonth)');
        assert.equal(await p.locator('.calendarDay').count(), 7);
        await act('calendar-month');
        await p.waitForSelector('#calendarDays.calendarMonth');
        for (const width of [320, 390]) {
          await p.setViewportSize({ width, height: 844 });
          assert.equal(await p.locator('#calendarWeekdays').isVisible(), true);
          const week = p.locator('.calendarWeek').filter({ has: p.locator('.calendarJob') });
          const dates = await week.locator('h3:visible').evaluateAll((days) => days.map((date) => {
            const { x, y } = date.getBoundingClientRect();
            return { x, y };
          }));
          assert.equal(dates.length, 7);
          assert(dates.every((date, index) => date.y === dates[0].y && (!index || date.x > dates[index - 1].x)));
          const first = await p.locator('#day-2027-01-01').boundingBox();
          const friday = await p.locator('#calendarWeekdays span').nth(4).boundingBox();
          assert(Math.abs(first.x - friday.x) < 1);
          assert.equal(await week.locator('.calendarMobileDate:visible').count(), 2);
          assert.match(await week.locator('.calendarMobileDate').first().innerText(), /14\.\s*1\./);
          assert.match(await week.locator('.calendarMobileDate').last().innerText(), /15\.\s*1\./);
          assert((await p.locator('#calendarDays').boundingBox()).height < 500);
          const overflow = await p.locator('#calendarDays').evaluate((grid) => grid.scrollWidth - grid.clientWidth);
          assert(overflow <= 1);
          if (width === 390) await shot('calendar-month-mobile');
        }
        await act('calendar-week');
        await p.waitForSelector('#calendarDays:not(.calendarMonth)');
        await p.setViewportSize({ width: 1280, height: 840 });
        await act('worker-calendar');
        await p.waitForSelector('#uxBack');
        await p.waitForSelector('#calendarDays');
        assert.equal(await p.locator('.calendarBooking').count(), 0);
        await p.locator('.calendarJob').first().click();
      } else {
        await openCalendar();
        const info = await p.locator('.calendarSpecs').first().innerText();
        assert.match(info, mode === 'cycles' ? /^2[\s\u00a0]819 cyklů · / : /m² · /);
        assert.equal(info.startsWith('≈ '), mode === 'volume');
        assert(info.endsWith(mode === 'URSA' ? 'Foukaná URSA' : 'PUR pěna'));
        if (mode !== 'volume') await act('worker-calendar');
        await p.locator('.calendarJob').first().click();
      }
      await p.waitForSelector('#f-by');
      if (mode === 'volume') {
        assert.equal(await p.locator('#officeContract').count(), 1);
        assert.equal(await p.locator('[data-act="download-offer"]').count(), 1);
        assert.equal(await p.locator('[data-act=work-view]').count(), 0);
      } else {
        assert.equal(await p.locator('[data-act=contract], [data-act=reschedule], #officeContract').count(), 0);
        assert.equal(await p.locator('[data-act="doc-' + base.documents[0].id + '"]').count(), 0);
      }
      assert.equal(await p.locator('#f-iso, #f-poly').count(), 0);
      if (mode !== 'URSA')
        assert.equal(await p.getByLabel('Skutečná spotřeba (cykly)').count(), 1);
      if (mode !== 'URSA') {
        const measure = p.getByLabel('Skutečná spotřeba (cykly)');
        await p.setViewportSize({ width: 320, height: 844 });
        assert((await measure.boundingBox()).height >= 44);
        assert.match(await p.locator('.workMeasure small').innerText(), /^Plán \d.*cyklů$/);
        assert.equal(await p.locator('.orderHeading .state').isVisible(), true);
        await p.setViewportSize({ width: 1280, height: 844 });
      }
      await pdf('job-pdf', 'job');
      if (sample) await act('example');
      else {
        await field('by', 'Jan Ukázkový');
        if (mode === 'URSA') {
          await field('packs', 37);
          await field('rest', 9000);
          await act('sign');
          await p.waitForSelector('#problem');
          await field('rest', 1.6);
          assert((await p.innerText('#usedKg')).includes('612,6'));
        } else {
          const cyclesField = mode === 'cycles' ? 'done' : 'cycles';
          await act('sign');
          await p.waitForSelector('#problem');
          await field(cyclesField, mode === 'cycles' ? 2819 : 3250);
        }
      }
      await p.locator('#workNotes > summary').click();
      if (mode === 'area') await field('workDate', '2027-01-15');
      await fit('work');
      if (mode === 'area') {
        await p.setInputFiles('#photos', 'icon-192.png');
        await p.waitForSelector('#work .photoGrid .photoPreview:has-text("icon-192.png")');
        await p.waitForSelector('#work .photoPreview img');
        await field('done', '125');
        await act('sign');
        await p.waitForSelector('#problem');
        await field('change', 'Upřesněno měřením na stavbě.');
        await p.waitForSelector('#ordersRoot:not([aria-busy])');
        await p.reload();
        await p.waitForSelector('#f-by');
        assert.equal(await p.inputValue('#f-done'), '125');
        assert.equal((await data()).s.totals.total, base.s.totals.total);
        assert.equal(await p.isChecked('#f-scopeConfirmed'), false, 'Reload must not confirm changed actual scope');
      }
      await p.check('#f-scopeConfirmed');
      await act('sign');
      await p.waitForSelector('#problem');
      const outcome = mode === 'area' ? 'defect' : mode === 'URSA' ? 'refused' : 'clean';
      await p.check('[name=result][value=' + outcome + ']');
      if (outcome !== 'clean') {
        await field('remark', 'Opravit okraj');
        await field('due', '2027-01-17');
      }
      await fit('handover');
      if (mode === 'area') await field('customerStatement', 'Rozepsáno na zakázkovém listu.');
      await act('sign');
      await fit('signature');
      const editor = p.locator('#statementAtSigning');
      if (statement) {
        if (mode === 'area') assert.equal(await editor.inputValue(), 'Rozepsáno na zakázkovém listu.');
        await editor.fill(mode === 'cycles' ? 'Rozepsané vyjádření' : statement);
        if (mode === 'area') {
          await act('close');
          assert.equal(await p.inputValue('#f-customerStatement'), statement);
          await p.reload();
          await p.waitForSelector('#f-by');
          await act('sign');
          assert.equal(await editor.inputValue(), statement);
        }
      }
      await act('finish');
      await p.waitForSelector('#modalError');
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
      if (mode === 'cycles') {
        await editor.fill(statement);
        assert.equal(await p.isChecked('#assent'), false);
        assert.match(await p.locator('#statementNotice').textContent(), /podepište ho znovu/);
        await draw();
        await p.check('#assent');
      }
      const signed = await pdf('finish', 'signed');
      await p.waitForSelector('dialog.receipt');
      await act('close');
      assert.equal((await data()).phase, 4);
      assert.equal((await data()).form.customerStatement, statement);
      assert.equal((await data()).reports[0].fields.customerStatement, statement);
      assert.equal((await data()).form.done, String(mode === 'area' ? 125 : base.s.qty));
      assert.equal((await data()).form.depth, String(base.s.depth));
      assert(!JSON.stringify(await data()).includes('data:image/'));
      await openOffice();
      assert.equal(await p.locator('#jobExtras').getAttribute('open'), null);
      assert.deepEqual(await getFile('latest-protocol'), signed);
      await field('actualCost', 45123);
      assert((await p.innerText('#result')).includes('Marže'));
      await fit('final');
      await shot('final');
      const last = p.url();
      await context.close();
      await launch(true);
      await p.goto(last, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await p.waitForSelector('[data-act=latest-protocol]');
      assert.equal(await p.locator('#f-person').count(), 0, 'Completed handover is a summary, not a disabled form');
      assert.equal(await p.locator('#completedDetails').getAttribute('open'), null);
      if (statement) assert((await p.locator('.completionSummary').textContent()).includes(statement));
      assert.deepEqual(await getFile('latest-protocol'), signed);
      await openOffice();
      await p.locator('#jobExtras > summary').click();
      assert.equal(await p.inputValue('#f-actualCost'), '45123');
      await p.locator('#completedDetails > summary').click();
      assert.deepEqual(
        await getFile('download-offer'),
        fs.readFileSync(path.join(out, mode + '-quote.pdf'))
      );
      await openCalendar();
      await fit('list');
      await p.locator('.calendarJob').first().click();
      await act('revision');
      await p.waitForSelector('#f-by');
      assert.equal((await data()).phase, 2);
      assert.equal((await data()).reports[0].fields.outcome, outcome);
      assert.equal((await data()).form.customerStatement, '');
      assert.equal((await data()).reports[0].fields.customerStatement, statement);
      await p.locator('#jobExtras > summary').click();
      assert.deepEqual(
        await getFile('doc-' + (await data()).documents.find((d) => d.kind === 'protocol').id),
        signed
      );
      if (mode === 'area') {
        await p.click('#uxOffer');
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
