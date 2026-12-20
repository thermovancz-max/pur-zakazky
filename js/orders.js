// Job editor for the existing PUR calculator. The closed-over calculator state is only read at intake.
(() => {
  'use strict';
  const host = document.getElementById('ordersRoot');
  const root = host.attachShadow({ mode: 'open' });
  const demo = document.documentElement.hasAttribute('data-example');
  const evidenceEnabled = document.documentElement.hasAttribute('data-evidence') && !demo;
  const embedded = document.getElementById('orderTheme');
  root.innerHTML = `${embedded ? '<style>' + embedded.textContent + '</style>' : '<link rel="stylesheet" href="./jobs.css">'}
<header class="top"><div class="topinner">
<div class="brand"><svg width="28" height="28" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M2 10 16 3 30 10 16 17Z" fill="currentColor"/><path d="m2 16 14 7 14-7M2 22l14 7 14-7"/></svg><b>PUR</b><span>Realizace zakázky</span></div>
<div class="topend"><button class="button ghost" type="button" data-act="quote">Kalkulačka</button><button class="button ghost" type="button" data-act="list" id="listBtn">Zakázky</button></div></div></header>
<main id="stage"></main><footer class="bottom"><span id="local" role="status"></span><span>${evidenceEnabled ? 'Zkušební provoz · Používejte smyšlené údaje.' : demo ? 'Ukázka · Použijte smyšlené údaje a zkušební podpis.' : 'Místní verze · Data a soubory jsou jen v tomto prohlížeči.'}</span></footer>
<dialog id="sheet" aria-labelledby="modalHeading"><div id="modal"></div></dialog>`;
  const by = (id) => root.getElementById(id);
  const sheet = by('sheet');
  const db = PUROrders.repository(demo ? 'pur-vzor-zakazky-1' : 'pur-zakazky-1');
  let data = { cases: [] },
    rec,
    step = 1,
    inkReady = false,
    working = false,
    inkPad,
    currentPreview = '',
    incoming,
    evidencePreview;
  let chain = Promise.resolve(),
    saveError = null;
  const e = (value) =>
    String(value ?? '').replace(
      /[<>"'&]/g,
      (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
    );
  const n = (x, digits = 2) => Number(x).toLocaleString('cs-CZ', { maximumFractionDigits: digits });
  const val = (t) => (t == null || String(t).trim() === '' ? NaN : Number(String(t).replace(',', '.')));
  const cash = (x) =>
    Number(x).toLocaleString('cs-CZ', {
      minimumFractionDigits: Number.isInteger(x) ? 0 : 2,
      maximumFractionDigits: 2,
    }) + ' Kč';
  const day = (d) => (d ? d.split('-').reverse().join('. ') : '—');
  const localDate = () => {
    const t = new Date();
    return new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const join = (xs) => xs.filter((x) => x != null && String(x).trim()).join(' · ');
  const icon = (name, size = 18) => {
    const paths = {
      check: 'M5 12l4 4L19 6',
      back: 'M19 12H5m7-7-7 7 7 7',
      next: 'M5 12h14m-7-7 7 7-7 7',
      info: 'M12 11v6M12 7v.5M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
      document: 'M5 3h10l4 4v14H5zM14 3v6h5M8 13h8M8 17h6',
      box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10M8 5l9 4',
      date: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M7 3v5M17 3v5M3 11h18M7 15h2M13 15h3',
      edit: 'M4 20l5-1L21 7 17 3 5 15zM14 6l4 4M13 20h8',
      file: 'M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5',
      lock: 'M6 10h12v10H6zM8 10V7a4 4 0 0 1 8 0v3M12 14v2',
      list: 'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
      money: 'M3 6h18v13H3zM3 10h18M7 15h3',
      pen: 'M4 16l-1 5 5-1L20 8l-4-4zM14 6l4 4M10 21h11',
      people:
        'M15 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M16 4a3.5 3.5 0 0 1 0 7m2 3a5 5 0 0 1 4 5v2',
      layer: 'M3 7l9-4 9 4-9 4zM3 12l9 4 9-4M3 17l9 4 9-4',
    };
    return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name] || paths.info}"/></svg>`;
  };
  const btn = (action, text, cls = 'secondary', ic = '') =>
    `<button type="button" class="button ${cls}" data-act="${action}">${ic ? icon(ic, 17) : ''}${text}</button>`;
  const row = (k, v) => `<div class="line"><span>${e(k)}</span><b>${e(v)}</b></div>`;
  const title = (name, ic, right = '') =>
    `<div class="cardhead"><h2>${icon(ic, 19)}${e(name)}</h2>${right}</div>`;
  const card = (name, ic, body, right = '') =>
    `<section class="card">${title(name, ic, right)}<div class="pad">${body}</div></section>`;
  const note = (name, txt, warn = false) =>
    `<div class="tips${warn ? ' warn' : ''}">${icon(warn ? 'info' : 'lock', 17)}<div><b>${e(name)}</b>${e(txt)}</div></div>`;

  const stateName = (c) =>
    c.cancelled
      ? 'Zrušeno'
      : c.phase === 1
        ? 'Návrh smlouvy'
        : c.phase === 2
          ? c.form.workDate || c.form.done
            ? 'V realizaci'
            : 'Naplánováno'
          : c.phase === 3
            ? 'Čeká na předání'
            : c.form.outcome === 'refused'
              ? 'Nepřevzato'
              : c.form.outcome === 'defect'
                ? 'Převzato s výhradami'
                : 'Předáno';
  const qty = (s, x = s.qty) =>
    n(x, 3) +
    ' ' +
    (s.u === 'cyklů'
      ? { one: 'cyklus', few: 'cykly', other: 'cyklů', many: 'cyklu' }[
          new Intl.PluralRules('cs-CZ').select(Number(x))
        ]
      : s.u);
  const signedOff = () => rec.phase === 4;
  const labelFor = (k) =>
    ({ clean: 'Převzato bez výhrad', defect: 'Převzato s výhradami', refused: 'Nepřevzato' })[k] ||
    'Nevybráno';

  function status(text, bad = false) {
    by('local').className = bad ? 'bad' : '';
    by('local').innerHTML = icon(bad ? 'info' : 'check', 15) + e(text);
  }
  function report(err) {
    const message = err.message || 'Zápis se nezdařil. Ověřte úložiště v prohlížeči.';
    status(message, true);
    if (sheet.open) issue(message);
    else if (!host.hidden && by('problem')) warn(message);
    else {
      notify(message, true);
      document.getElementById('notice').scrollIntoView({ block: 'center' });
    }
  }
  const refresh = async () => {
    data.cases = (await db.all()).sort((a, b) => b.updated.localeCompare(a.updated));
  };
  const touch = (c) => {
    c.updated = new Date().toISOString();
  };
  const logEvent = (c, action) => c.events.push({ action, at: new Date().toISOString() });
  function save() {
    const target = rec;
    touch(target);
    const copy = structuredClone(target);
    status('Ukládám…');
    chain = chain
      .then(async () => {
        copy.version = target.version;
        target.version = await db.commit(copy);
        saveError = null;
        if (rec === target && evidenceEnabled && by('evidenceState'))
          by('evidenceState').textContent = evidenceState();
        status('Uloženo v prohlížeči');
      })
      .catch((err) => {
        saveError = err;
        report(err);
      });
  }
  async function flushed() {
    await chain;
    if (saveError) throw saveError;
  }
  function attachment(kind, blob, name) {
    return { id: crypto.randomUUID(), kind, blob, name, at: new Date().toISOString() };
  }
  async function commit(next, action, files = []) {
    touch(next);
    logEvent(next, action);
    next.documents.push(...files.map(({ blob, ...meta }) => meta));
    next.version = await db.commit(next, files);
    rec = next;
    data.cases = [rec, ...data.cases.filter((c) => c.id !== rec.id)];
    status('Uloženo v prohlížeči');
  }
  function openHost() {
    if (clientMode) throw Error('Nejdřív se vraťte do firmy.');
    document.body.classList.add('inOrders');
    host.hidden = false;
  }
  function showQuote() {
    close();
    document.body.classList.remove('inOrders');
    host.hidden = true;
    if (location.hash.startsWith('#zakazky'))
      history.replaceState(null, '', location.pathname + location.search);
    window.scrollTo(0, 0);
  }
  function remember(id = '') {
    const hash = '#zakazky' + (id ? '/' + encodeURIComponent(id) : '');
    if (location.hash !== hash) history.replaceState(null, '', hash);
  }
  function loadCase(c) {
    if (!c) throw Error('Zakázku nelze najít.');
    rec = c;
    step = Math.min(c.phase, 3);
    openHost();
    render();
  }
  function intake(source) {
    const s = source.s;
    const existing = data.cases.find(
      (c) => c.sourceKey === JSON.stringify([s.supplier.ico, s.no.toLowerCase()])
    );
    if (existing) {
      const same = JSON.stringify(existing.model) === JSON.stringify(source.model);
      if (!same)
        throw Error(
          'Toto číslo už patří jiné verzi nabídky. Původní zakázka zůstala zachována. Pro novou nabídku použijte jiné číslo.'
        );
      loadCase(existing);
      return;
    }
    incoming = source;
    dialog(
      demo ? 'Ukázková zakázka · přijetí nabídky' : 'Přijetí nabídky',
      `<article class="card"><div class="pad">
 <h2>${e(s.no)} · ${e(s.client.name)}</h2>${description(s)}
 ${row('Rozsah', qty(s))}${row('Cena včetně DPH', cash(s.totals.total))}
 <label class="field"><span>Datum přijetí nabídky</span><input type="date" id="acceptedOn" value="${localDate()}" max="${localDate()}"></label>
 </div></article><p class="sub">Cena i rozsah se uloží k zakázce. Návrh smlouvy připravíte v dalším kroku.</p>
 <div class="footact">${btn('close', 'Zpět')}\n${btn('accept', 'Potvrdit přijetí nabídky', 'forest', 'check')}</div>`
    );
  }
  async function pick(id) {
    await flushed();
    if (clientMode) return;
    let source;
    try {
      const archive = id && PURStorage.readArchive(storage).find((c) => c.id === id);
      if (id && !archive) throw Error('Tato nabídka už v seznamu není.');
      const value = archive ? PURStorage.normalize(archive.state, DEFAULT, { snapshot: true }) : state;
      source = PUROrders.snapshot(value, archive?.quote);
    } catch (err) {
      if (!id && err.field) {
        showQuote();
        showWorkspaceTab(err.field === 'address' ? 'calculation' : 'customer');
        const el = document.getElementById('job_' + err.field);
        el?.focus();
      }
      throw err;
    }
    await refresh();
    if (clientMode) return;
    if (host.hidden) await listCases();
    intake(source);
  }
  async function accept() {
    const date = by('acceptedOn').value;
    if (!date || date > localDate()) return issue('Doplňte platné datum přijetí nejpozději dnes.');
    if (date < incoming.input.job.date) return issue('Nabídku nelze přijmout před datem jejího vystavení.');
    const c = PUROrders.create(incoming, date);
    if (demo && c.s.no === 'N-2026-024')
      Object.assign(c.form, { from: localDate(), to: localDate(), time: '08:00' });
    const sourcePdf = { model: c.model, number: c.s.no };
    await buildPdfFile(sourcePdf, () => true);
    await commit(c, 'Přijetí nabídky ' + c.s.no, [attachment('offer', sourcePdf.file, sourcePdf.file.name)]);
    close();
    loadCase(rec);
  }
  const visit = (c) => c.visit || c.form;
  const visitText = (v) =>
    day(v.from) + (v.to !== v.from ? ' – ' + day(v.to) : '') + (v.time ? ' · ' + v.time : '');
  function jobRows() {
    const query = by('find')?.value.trim().toLocaleLowerCase('cs') || '';
    const show = by('filter')?.value || 'all';
    const rows = data.cases
      .filter((c) =>
        join([
          c.reference,
          c.s.no,
          c.form.no,
          c.s.client.name,
          c.s.client.worksite,
          visit(c).from,
          visit(c).to,
          visitText(visit(c)),
          stateName(c),
        ])
          .toLocaleLowerCase('cs')
          .includes(query)
      )
      .filter(
        (c) =>
          show === 'all' ||
          (show === 'plan' ? c.phase >= 2 && c.phase < 4 && !c.cancelled : stateName(c) === show)
      );
    if (show === 'plan')
      rows.sort((a, b) => (visit(a).from + visit(a).time).localeCompare(visit(b).from + visit(b).time));
    by('entries').innerHTML =
      rows
        .map(
          (c) => `<button type="button" data-act="open-${e(c.id)}" class="picker entry">
 <span><b>${e(c.s.client.name)}</b><small>${e(join([c.reference, c.s.client.worksite]))}</small></span>
 <span><b>${e(visit(c).from ? visitText(visit(c)) : 'Bez termínu')}</b><small>${e(join([qty(c.s), cash(c.s.totals.total)]))}</small></span>
 <span class="state${c.phase === 1 ? ' draft' : ''}">${e(stateName(c))}</span></button>`
        )
        .join('') ||
      '<p class="empty">' +
        (data.cases.length
          ? 'Výběru neodpovídá žádná zakázka.'
          : 'Z kalkulačky přeneste první přijatou nabídku. Zde pak najdete smlouvu, termín i předání.') +
        '</p>';
  }
  async function listCases() {
    await flushed();
    await refresh();
    if (clientMode) return;
    close();
    openHost();
    remember();
    by('listBtn').textContent = 'Zakázky (' + data.cases.length + ')';
    const options = [...new Set(data.cases.map(stateName))];
    by('stage').innerHTML =
      `<div class="titlebar"><h1>Zakázky a termíny</h1>${btn('take', 'Převzít nabídku', 'forest', 'next')}</div>
 <div id="problem" role="alert" class="failure" tabindex="-1" hidden></div>
 <section class="card"><div class="cardhead filters">
 <input id="find" aria-label="Hledat zakázku" type="search" placeholder="Číslo, jméno nebo místo">
 <select id="filter" aria-label="Filtr zakázek"><option value="all">Všechny zakázky</option><option value="plan">Kalendář podle termínu</option>${options.map((v) => '<option>' + e(v) + '</option>').join('')}</select>
 </div><div class="pad stack" id="entries"></div></section>${
   evidenceEnabled
     ? card(
         'Firemní evidence',
         'box',
         '<div id="evidenceEntries" class="stack"></div>',
         btn('evidence-list', 'Načíst zakázky z evidence', 'link', 'list')
       )
     : ''
 }`;
    by('find').oninput = jobRows;
    by('filter').onchange = jobRows;
    jobRows();
    window.scrollTo(0, 0);
  }

  const evidencePath = '/api/evidence';
  async function evidenceRequest(path = '', options) {
    let response;
    try {
      response = await fetch(evidencePath + path, {
        ...options,
        cache: 'no-store',
        credentials: 'same-origin',
      });
    } catch {
      throw Error('Připojení k firemní evidenci se přerušilo. Zkuste akci znovu.');
    }
    if (response.status === 401) throw Error('Přihlášení vypršelo. Znovu se přihlaste a akci zopakujte.');
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw Error(error.message || 'Firemní evidence je dočasně nedostupná.');
    }
    return response;
  }
  const evidenceJson = async (path, options) => (await evidenceRequest(path, options)).json();
  const evidenceRecordPath = (id) => '/' + encodeURIComponent(id);
  const evidenceFilePath = (id, fileId) => evidenceRecordPath(id) + '/files/' + encodeURIComponent(fileId);

  async function listEvidence() {
    const panel = by('evidenceEntries');
    status('Načítám firemní zakázky…');
    const { items } = await evidenceJson('');
    panel.innerHTML =
      items
        .map(
          (item) => `<button type="button" class="picker entry" data-act="evidence-open-${e(item.id)}">
 <span><b>${e(item.customer)}</b><small>${e(item.reference)}</small></span>
 <span><b>${e(item.from ? visitText(item) : 'Bez termínu')}</b></span>
 <span class="state">Verze ${e(item.version)}</span></button>`
        )
        .join('') || '<p class="empty">Firemní evidence zatím neobsahuje žádné zakázky.</p>';
    status('Firemní evidence načtena');
  }

  async function saveEvidence() {
    const stored = await db.get(rec.id);
    if (!stored) throw Error('Zakázku se nepodařilo načíst z prohlížeče.');
    const { evidence, ...record } = stored;
    if (evidence?.localVersion === record.version) {
      status('Tato verze už je ve firemní evidenci');
      return;
    }
    const expectedVersion = evidence?.version || 0;
    const encoded = new TextEncoder().encode(JSON.stringify({ expectedVersion, record }));
    if (encoded.length > 1024 * 1024) throw Error('Záznam zakázky překročil limit 1 MiB.');
    // The same version can safely be retried after a network interruption, including after reload.
    const requestId = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', encoded)), (v) =>
      v.toString(16).padStart(2, '0')
    ).join('');
    const known = new Set(evidence?.documents);
    for (const meta of record.documents) {
      if (known.has(meta.id)) continue;
      const file = await db.file(meta.id);
      if (!file?.blob) throw Error('V prohlížeči chybí příloha „' + meta.name + '“.');
      const type = await attachmentMime(file.blob, meta.kind === 'photo');
      if (!type) throw Error('Formát přílohy „' + meta.name + '“ se nepodařilo rozpoznat.');
      status('Ukládám přílohy do firemní evidence…');
      await evidenceRequest(evidenceFilePath(record.id, meta.id), {
        method: 'POST',
        headers: { 'Content-Type': type },
        body: file.blob,
      });
    }
    status('Ukládám zakázku do firemní evidence…');
    const result = await evidenceJson(evidenceRecordPath(record.id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record, expectedVersion, requestId }),
    });
    rec.evidence = await db.markArchived(record.id, {
      version: result.version,
      localVersion: record.version,
      documents: record.documents.map((doc) => doc.id),
    });
    by('evidenceState').textContent = evidenceState();
    status('Uloženo do firemní evidence');
  }

  function evidenceState() {
    if (!rec.evidence) return 'Změny se zatím ukládají do tohoto prohlížeče.';
    const revision = 'Verze ' + rec.evidence.version + ' ve firemní evidenci.';
    return rec.evidence.localVersion === rec.version
      ? revision
      : revision + ' Místní změny čekají na uložení.';
  }

  async function openEvidence(id) {
    status('Načítám zakázku a přílohy…');
    const { record, version } = await evidenceJson(evidenceRecordPath(id));
    const local = await db.get(id);
    const sameOffer = data.cases.some((job) => job.id !== id && job.sourceKey === record.sourceKey);
    if (sameOffer || (local && local.version !== local.evidence?.localVersion)) {
      evidencePreview = record;
      status('Dokumenty firemní verze načteny');
      return dialog(
        'Zakázka ve firemní evidenci',
        '<p><b>' +
          e(record.reference) +
          '</b> · ' +
          e(record.s.client.name) +
          '</p>' +
          (sameOffer
            ? '<p>K této nabídce je v prohlížeči už založená zakázka. '
            : '<p>Místní zakázka obsahuje změny. ') +
          'Tady můžete otevřít dokumenty z firemní verze ' +
          e(version) +
          '.</p>' +
          '<div class="docs">' +
          record.documents
            .map((doc) => btn('evidence-file-' + doc.id, e(doc.name), 'link', 'file'))
            .join('') +
          '</div>'
      );
    }
    if (local && local.evidence.version >= version) {
      status('Načtena uložená zakázka');
      return loadCase(local);
    }
    const files = [];
    const localFiles = new Set(local?.documents.map((doc) => doc.id));
    for (const meta of record.documents) {
      if (localFiles.has(meta.id) && (await db.file(meta.id))?.blob) continue;
      const response = await evidenceRequest(evidenceFilePath(id, meta.id));
      files.push({ ...meta, blob: await response.blob() });
    }
    const localVersion = local?.version || 0;
    const next = {
      ...record,
      version: localVersion,
      evidence: {
        version,
        localVersion: localVersion + 1,
        documents: record.documents.map((doc) => doc.id),
      },
    };
    next.version = await db.commit(next, files, { fromEvidence: true });
    await refresh();
    loadCase(next);
    status('Otevřeno z firemní evidence');
  }

  const payment = (s) => {
    let t = s.totals;
    return (
      row('Cena bez DPH', cash(t.price)) +
      row('DPH ' + t.vatMode, cash(t.vat)) +
      (t.advance > 0
        ? row('Sjednaná záloha ' + n(t.advancePercent) + ' %', cash(t.advance)) +
          row('Doplatek po záloze', cash(t.balance))
        : '')
    );
  };
  const field = (key, label, type = 'text', opts = {}) => {
    const f = rec.form,
      attr = `id="f-${key}" data-key="${key}" ${opts.required ? 'required' : ''} ${opts.disabled || rec.cancelled || (signedOff() && key !== 'actualCost') ? 'disabled' : ''} ${opts.placeholder ? `placeholder="${e(opts.placeholder)}"` : ''}`;
    const limit = type === 'area' ? 600 : 130;
    const inner =
      type === 'area'
        ? `<textarea ${attr} rows="2" maxlength="${limit}">${e(f[key])}</textarea>`
        : `<input ${attr} type="${type}" value="${e(f[key])}" maxlength="${limit}" ${type === 'number' ? 'inputmode="decimal" step="any" min="0"' : ''}>`;
    return `<label class="field ${opts.full ? 'fullcol' : ''}"><span>${e(label)}</span>${inner}</label>`;
  };
  const identity = (label, p) =>
    `<div class="identity"><span class="cap">${label}</span><b>${e(p.name)}</b><p>${e(join([p.address, p.ico ? 'IČO ' + p.ico : '']))}${p.contact ? '<br>' + e(p.contact.replace(/\n/g, ' · ')) : ''}</p></div>`;
  const tech = (s) =>
    s.type === 'URSA'
      ? join([
          s.material,
          'montážní vrstva ' + n(s.depth) + ' mm',
          s.finalDepth ? 'po sesednutí ' + n(s.finalDepth) + ' mm' : '',
        ])
      : join([s.title, s.material]);
  const description = (s) =>
    `<div class="scope"><span class="cap">Místo realizace</span><strong>${e(s.client.worksite)}</strong><p>${e(tech(s))}<br>${e(s.details)}</p></div>`;
  const changed = () =>
    (val(rec.form.done) > 0 && Math.abs(val(rec.form.done) - rec.s.qty) > 0.00001) ||
    (val(rec.form.depth) > 0 && Math.abs(val(rec.form.depth) - rec.s.depth) > 0.00001);
  function contractView() {
    const { s, form: f } = rec,
      locked = rec.phase > 1 || rec.cancelled;
    return [
      card(
        'Údaje z nabídky',
        'people',
        `<div class="two parties">${identity('Objednatel', { ...s.client, address: f.billing })}${identity('Zhotovitel', s.supplier)}</div>${description(s)}`,
        btn('download-offer', 'PDF nabídky', 'link', 'file')
      ) +
        card(
          'Podmínky a termín realizace',
          'date',
          `<div class="form">
 ${s.client.address ? '' : field('billing', 'Adresa objednatele', 'text', { disabled: locked, required: true, full: true })}
 ${field('no', 'Číslo smlouvy', 'text', { disabled: locked, required: true })}
 ${field('team', 'Posádka', 'text', { placeholder: 'Jméno nebo označení posádky', disabled: locked })}
 <div class="three fullcol">${field('from', 'Začátek realizace', 'date', { required: true, disabled: locked })}${field('to', 'Předpokládané dokončení', 'date', { required: true, disabled: locked })}${field('time', 'Čas příjezdu', 'time', { disabled: locked })}</div>
 ${field('extra', 'Dohodnuté podmínky', 'area', { full: true, placeholder: 'Například přístup do objektu nebo příprava podkladu', disabled: locked })}
 <div class="fullcol" id="overlap" hidden></div></div>`,
          locked ? '<small>Uložená verze</small>' : '<small>Navržený termín</small>'
        ),
      `<section class="card dark"><span class="cap">Cena nabídky ${e(s.no)} včetně DPH</span><div class="heroPrice">${cash(s.totals.total)}</div>
 ${row('Rozsah', join([qty(s), n(s.depth, 3) + ' mm']))}${row('Přijetí nabídky', day(rec.accepted))}${row('Rezervace posádky', workDays(s.plan.days))}
 ${row('Základ bez DPH', cash(s.rate) + '/' + (s.u === 'cyklů' ? 'cyklus' : s.u))}
 ${payment(s)}
 ${btn('contract', locked ? 'Zobrazit návrh smlouvy' : 'Vytvořit návrh smlouvy', 'primary', 'document')}${rec.cancelled ? '' : locked ? btn('next', 'Zpět k realizaci', 'ghost', 'next') : btn('confirm', 'Potvrdit uzavření smlouvy', 'ghost', 'check')}</section>` +
        note(
          locked ? 'Podklady byly uloženy' : 'Cena zůstane podle nabídky',
          locked
            ? 'Pozdější úpravy kalkulace tuto zakázku nezmění.'
            : 'Skutečnou spotřebu zapíšete zvlášť. Doplatek předpokládá uhrazenou zálohu.'
        ) +
        `<div class="tips">${icon('info', 17)}<div>PDF je návrh. Uzavření smlouvy potvrďte až po podpisu oběma stranami.</div></div>`,
    ];
  }
  const materialRows = (s) =>
    s.type === 'URSA'
      ? [
          ['packs', 'Načaté pytle', 'ks', s.plan.packs],
          ['rest', 'Zbytek', 'kg', null],
        ]
      : [
          ['iso', 'ISO', 'kg', s.plan.iso],
          ['poly', 'Polyol', 'kg', s.plan.poly],
          ...(s.u === 'cyklů' ? [] : [['cycles', 'Cykly', 'cyklů', s.plan.cycles]]),
        ];
  function usage() {
    const { s, form: f } = rec;
    return `<section class="card">${title('Skutečná spotřeba', 'box', '<small>Jen pro firmu</small>')}
 <div class="table"><div class="tr head"><span>Materiál</span><span>Plán</span><span>Skutečnost</span><span>Rozdíl</span></div>
 ${materialRows(s)
   .map(
     ([
       k,
       label,
       u,
       amount,
     ]) => `<div class="tr"><b>${label}</b><span>${amount == null ? '—' : n(amount, k === 'cycles' ? 0 : 2) + ' ' + u}</span>
 <input aria-label="${label} (${u})" placeholder="${u}" data-key="${k}" id="f-${k}" value="${e(f[k])}" type="number" step="${k === 'packs' ? '1' : 'any'}" min="0" inputmode="decimal" ${signedOff() || rec.cancelled ? 'disabled' : ''}><output id="out-${k}">—</output></div>`
   )
   .join('')}
 ${s.type === 'URSA' ? `<div class="tr"><b>Celkem</b><span>${n(s.plan.kg)} kg</span><b id="usedKg">—</b><output id="out-kg">—</output></div>` : ''}</div>
 <p class="coda">${s.type === 'URSA' ? 'Jeden pytel má 16,6 kg. Zadejte celkový zbytek ve všech načatých pytlích, případně 0 kg.' : s.u === 'cyklů' ? 'Počet cyklů přebíráme ze skutečného rozsahu výše.' : 'Množství složek zadávejte v kg. Cykly evidujeme samostatně.'}</p></section>`;
  }
  function workView() {
    const { s, form: f } = rec,
      disabled = signedOff() || rec.cancelled;
    return [
      card(
        'Provedené práce',
        'layer',
        `<div class="two">${field('workDate', 'Den dokončení', 'date', { required: true })}${field('by', 'Za zhotovitele', 'text', { required: true, placeholder: 'Jméno pracovníka' })}
 ${field('done', 'Provedeno (' + s.u + ')', 'number', { placeholder: 'Plán ' + n(s.qty, 3), required: true })}${field('depth', s.type === 'URSA' ? 'Montážní vrstva (mm)' : 'Skutečná tloušťka (mm)', 'number', { placeholder: 'Plán ' + n(s.depth, 3), required: true })}
 </div>`,
        disabled
          ? ''
          : demo
            ? btn('example', 'Vyplnit příklad', 'link', 'edit')
            : btn('asplanned', 'Dle smlouvy', 'link', 'check')
      ) +
        usage() +
        card(
          'Čas a fotografie',
          'date',
          field('hours', 'Hodiny posádky', 'number', { placeholder: 'Plán ' + n(s.plan.hours) + ' h' }) +
            attachmentsView()
        ) +
        card(
          'Změny proti nabídce',
          'edit',
          field('change', 'Popis změny pro zákazníka', 'area', {
            placeholder: 'Při odlišném rozsahu uveďte, co se změnilo a jak bylo dohodnuto.',
          })
        ),
      `<section class="card dark"><span class="cap">Smlouva ${e(f.no)} · plán</span><div class="heroPrice">${qty(s)}</div>
 ${row('Tloušťka', n(s.depth, 3) + ' mm')}${row('Výjezd', visitText(visit(rec)))}${f.team ? row('Posádka', f.team) : ''}${row('Cena včetně DPH', cash(s.totals.total))}
 ${payment(s)}${btn('handover', signedOff() ? 'Zobrazit předání' : 'Připravit předání', 'primary', 'next')}${!disabled ? btn('reschedule', 'Změnit termín výjezdu', 'ghost', 'date') : ''}${btn('contract', 'Zobrazit podklady smlouvy', 'ghost', 'document')}</section>
 <div id="changeBox"></div>` +
        note(
          'Spotřeba je interní údaj',
          'Odchylka materiálu sama nemění cenu. V protokolu zákazník uvidí rozsah prací a případné dohodnuté změny.'
        ),
    ];
  }
  function diff(id, v, amount, u) {
    const target = by('out-' + id);
    if (!target) return;
    const d = v - amount;
    target.className = d > 0.00001 ? 'more' : '';
    target.textContent =
      Number.isFinite(v) && amount !== null
        ? (d > 0.00001 ? '+' : '') + n(d, id === 'cycles' ? 0 : 2) + (u === 'cyklů' ? '' : ' ' + u)
        : '—';
  }
  function live() {
    if (step === 1) {
      const overlap = PUROrders.conflict(data.cases, rec);
      by('overlap').hidden = !overlap.length;
      by('overlap').innerHTML = overlap.length
        ? note(
            'Termín se překrývá',
            overlap.map((c) => c.s.client.name + ' · ' + visitText(visit(c))).join(', '),
            true
          )
        : '';
      return;
    }
    if (step !== 2) return;
    const { s, form: f } = rec;
    materialRows(s).forEach(([k, label, u, amount]) =>
      diff(k, val(f[k]), k === 'cycles' ? Math.round(amount) : amount, u)
    );
    if (s.type === 'URSA') {
      let kg = val(f.packs) * 16.6 - val(f.rest);
      if (kg < 0) kg = NaN;
      by('usedKg').textContent = Number.isFinite(kg) ? n(kg) + ' kg' : '—';
      diff('kg', kg, s.plan.kg, 'kg');
    }
    by('changeBox').hidden = !changed();
    by('changeBox').innerHTML = changed()
      ? note(
          'Rozsah se liší od nabídky',
          'Doplňte popis změny. Případnou úpravu ceny dohodněte se zákazníkem samostatně.',
          true
        )
      : '';
  }

  function deliveryView() {
    const { s, form: f } = rec,
      locked = signedOff() || rec.cancelled;
    return [
      card(
        'Co zákazník přebírá',
        'layer',
        `<div class="two parties">${identity('Objednatel', s.client)}<div class="identity"><span class="cap">Provedeno</span><b>${qty(s, f.done)} · ${n(f.depth, 3)} mm</b><p>${e(s.client.worksite)}<br>${day(f.workDate)}</p></div></div>
 <div class="scope"><strong>${e(s.title)}</strong><p>${e(s.details)}</p>${f.change ? `<p><b>Změna</b> · ${e(f.change)}</p>` : ''}</div>`,
        btn('editWork', 'Realizace', 'link', 'back')
      ) +
        card(
          'Výsledek předání',
          'pen',
          `<div role="radiogroup" aria-label="Výsledek předání" class="choices">${[
            ['clean', 'Bez výhrad'],
            ['defect', 'S výhradami'],
            ['refused', 'Nepřevzato'],
          ]
            .map(
              ([k, v]) =>
                `<label class="choice"><input name="result" type="radio" value="${k}" data-key="outcome" ${f.outcome === k ? 'checked' : ''} ${locked ? 'disabled' : ''}>${v}</label>`
            )
            .join('')}</div>
 <div class="two">${field('delivery', 'Datum předání', 'date', { required: true })}${field('person', 'Přebírající osoba', 'text', { required: true })}
 <div class="fullcol" id="remarks" ${!f.outcome || f.outcome === 'clean' ? 'hidden' : ''}>${field('remark', f.outcome === 'refused' ? 'Důvod nepřevzetí' : 'Výhrady a způsob nápravy', 'area')}${field('due', 'Dohodnutý termín nápravy', 'date')}</div></div>`
        ),
      `<section class="card dark"><span class="cap">Zakázka ${e(f.no)}</span><h2>${icon('document')}Předávací protokol</h2><p>${e(join([s.client.name, s.client.worksite]))}</p>
 ${row('Za zhotovitele', f.by)}${row('Rozsah', qty(s, f.done))}${row('Stav', labelFor(f.outcome))}
 ${locked ? btn('again', 'Stáhnout podepsané PDF', 'primary', 'file') + btn('revision', 'Nové předání', 'ghost', 'edit') : btn('sign', 'Předat zákazníkovi k podpisu', 'primary', 'pen') + btn('unsigned', 'Náhled bez podpisu', 'ghost', 'document')}</section>` +
        (locked
          ? note(
              'Protokol je uzavřený',
              'Původní podepsané PDF najdete v dokumentech zakázky. Další předání dostane nové číslo verze.'
            )
          : note(
              'Samostatná obrazovka pro zákazníka',
              'Zákazník si přečte celý protokol a podepíše jej prstem nebo myší. Interní ceny a spotřeba zůstanou skryté.'
            )),
    ];
  }
  function render(reset = true) {
    const { s, form: f } = rec;
    const [left, right] = [null, contractView, workView, deliveryView][step]();
    remember(rec.id);
    const nav = ['Nabídka PDF', 'Smlouva<span class="long"> a termín</span>', 'Realizace', 'Předání'];
    const heading = ['', 'Smlouva a termín', 'Realizace a spotřeba', 'Předání zákazníkovi'][step];
    by('listBtn').innerHTML = icon('list', 17) + ' Zakázky (' + data.cases.length + ')';
    by('stage').innerHTML =
      `<nav class="steps" aria-label="Postup zakázky">${nav.map((label, i) => `<button class="step ${step === i ? 'active' : i < rec.phase ? 'done' : 'later'}" data-act="step${i}" ${i === step ? 'aria-current="step"' : ''}><span class="num">${i < rec.phase ? icon('check', 15) : i + 1}</span><span>${label}</span></button>`).join('')}</nav>
 <div class="titlebar"><div><h1>${heading}</h1><p class="sub">${e(join([rec.reference, s.client.name, s.client.worksite]))}</p></div><span class="state ${rec.phase === 1 ? 'draft' : ''}">${stateName(rec)}</span></div>
 <div id="problem" role="alert" class="failure" tabindex="-1" hidden></div>
 <div class="grid"><div class="stack">${left}${step === 3 && signedOff() ? economy() : ''}</div><aside class="stack">${right}${documentsView()}${
   evidenceEnabled
     ? card(
         'Firemní evidence',
         'box',
         '<p id="evidenceState" class="sub">' +
           e(evidenceState()) +
           '</p>' +
           btn('evidence-save', 'Uložit do firemní evidence', 'secondary', 'check')
       )
     : ''
 }</aside></div>`;
    if (rec.cancelled)
      by('stage')
        .querySelectorAll(
          'input,textarea,button:not(.step,[data-act^="doc-"],[data-act="download-offer"],[data-act="evidence-save"])'
        )
        .forEach((el) => (el.disabled = true));
    live();
    if (signedOff()) updateResult();
    if (reset) window.scrollTo(0, 0);
  }

  function attachmentsView() {
    return signedOff() || rec.cancelled
      ? ''
      : `<label class="field upload"><span>Fotografie ze stavby</span><input id="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple></label>`;
  }
  function documentsView() {
    const docs = rec.documents.map((f) => btn('doc-' + f.id, e(f.name), 'link', 'file')).join('');
    const attach =
      rec.phase === 1 && !rec.cancelled
        ? '<label class="field upload"><span>Podepsaná smlouva (PDF)</span><input type="file" id="signedContract" accept="application/pdf"></label>'
        : '';
    return (
      card('Dokumenty', 'document', '<div class="docs">' + docs + '</div>' + attach) +
      '<details class="card history"><summary>Historie zakázky</summary><div class="pad">' +
      rec.events
        .slice()
        .reverse()
        .map((v) => row(new Date(v.at).toLocaleDateString('cs-CZ'), v.action))
        .join('') +
      '</div></details>' +
      (rec.phase < 3 && !rec.cancelled ? btn('cancel', 'Zrušit zakázku', 'link') : '')
    );
  }
  function economy() {
    const { s, form: f, estimate: est } = rec;
    return card(
      'Vyhodnocení zakázky',
      'money',
      row('Cena dle nabídky bez DPH', cash(s.totals.price)) +
        row('Plánovaný zisk', cash(est.profit)) +
        row('Plán / skutečnost', qty(s) + ' / ' + qty(s, f.done)) +
        row('Hodiny posádky', n(s.plan.hours) + ' / ' + (f.hours ? n(f.hours) : '—')) +
        field('actualCost', 'Skutečné náklady celkem včetně provize (Kč bez DPH)', 'number', {
          placeholder: 'Plán ' + cash(est.cost + est.commission),
        }) +
        '<div id="result"></div>',
      '<small>Jen pro firmu</small>'
    );
  }
  function updateResult() {
    if (!by('result')) return;
    const t = PUROrders.evaluation(rec);
    by('result').innerHTML = t
      ? row('Zisk při sjednané ceně', cash(t.profit)) +
        row('Marže při sjednané ceně', t.margin === null ? '—' : n(100 * t.margin, 1) + ' %')
      : '<p class="sub">Bez všech nákladů lze zobrazit jen plán.</p>';
  }

  function warn(msg, field) {
    const problem = by('problem');
    problem.textContent = msg;
    problem.hidden = false;
    if (field && by('f-' + field)) {
      const input = by('f-' + field);
      input.focus();
      input.setCustomValidity(msg);
      input.reportValidity();
      input.setCustomValidity('');
    } else {
      problem.focus();
      problem.scrollIntoView({ block: 'nearest' });
    }
    return false;
  }
  function valid(stage) {
    const { s, form: f } = rec;
    if (stage === 1) {
      if (!f.billing.trim()) return warn('Doplňte adresu objednatele do podkladů smlouvy.', 'billing');
      if (!f.no.trim()) return warn('Zadejte číslo smlouvy.', 'no');
      if (data.cases.some((c) => c.id !== rec.id && c.form.no.trim() === f.no.trim()))
        return warn('Číslo používá jiná zakázka. Zvolte prosím jiné číslo.', 'no');
      if (!f.from || !f.to || f.to < f.from)
        return warn('Vyplňte začátek a dokončení v časovém pořadí.', !f.from ? 'from' : 'to');
    }
    if (stage === 2) {
      if (f.hours !== '' && !(val(f.hours) >= 0)) return warn('Zkontrolujte hodiny posádky.', 'hours');
      if (!f.workDate) return warn('Doplňte skutečný den dokončení.', 'workDate');
      if (f.workDate > localDate()) return warn('Skutečné dokončení nemůže být v budoucnu.', 'workDate');
      if (!f.by.trim()) return warn('Uveďte jméno pracovníka.', 'by');
      if (!(val(f.done) > 0) || !(val(f.depth) > 0) || !Number.isFinite(val(f.done) * val(f.depth)))
        return warn(
          'Skutečné množství i tloušťka musí být vyšší než nula.',
          !(val(f.done) > 0) ? 'done' : 'depth'
        );
      for (const [k, name] of materialRows(s))
        if (!(val(f[k]) >= 0) || !Number.isFinite(val(f[k])))
          return warn('Doplňte nezápornou hodnotu pro položku ' + name + '.', k);
      if (
        s.type === 'URSA' &&
        (!Number.isInteger(val(f.packs)) || val(f.packs) <= 0 || val(f.rest) >= val(f.packs) * 16.6)
      )
        return warn('Zadejte celé načaté pytle. Zbytek musí být menší než jejich celková hmotnost.', 'packs');
      if (changed() && !f.change.trim())
        return warn('Provedený rozsah se liší od nabídky. Doplňte popis změny.', 'change');
    }
    if (stage === 3) {
      if (!f.outcome) return warn('Vyberte, zda zákazník dílo přebírá a zda má výhrady.');
      if (!f.delivery || f.delivery < f.workDate)
        return warn('Datum předání nemůže být před dokončením.', 'delivery');
      if (f.delivery > localDate()) return warn('Datum předání nemůže být v budoucnu.', 'delivery');
      if (!f.person.trim()) return warn('Uveďte jméno přebírající osoby.', 'person');
      if (f.outcome !== 'clean' && !f.remark.trim())
        return warn('Popište výhrady nebo důvod nepřevzetí.', 'remark');
      if ((f.outcome === 'defect' && !f.due) || (f.outcome !== 'clean' && f.due && f.due < f.delivery))
        return warn('Doplňte termín nápravy nejdříve ke dni předání.', 'due');
    }
    by('problem').hidden = true;
    return true;
  }
  function dialog(title, content) {
    by('modal').innerHTML =
      `<div class="modalhead"><h2 id="modalHeading">${title}</h2><button class="button ghost" type="button" aria-label="Zavřít" data-act="close">×</button></div><div class="sheetpad">${content}<p class="failure" role="alert" id="modalError" hidden></p></div>`;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  function close() {
    sheet.close();
    by('modal').innerHTML = '';
    inkPad = null;
    inkReady = false;
    currentPreview = '';
  }
  const personLine = (p) =>
    join([
      p.name,
      p.address,
      p.ico && 'IČO ' + p.ico,
      p.dic && 'DIČ ' + p.dic,
      p.contact?.replace(/\n/g, ' · '),
    ]);
  function documentInfo(kind) {
    const { s, form: f } = rec,
      t = s.totals,
      contract = kind === 'contract',
      rejected = f.outcome === 'refused';
    const heading = contract
      ? 'Smlouva o dílo'
      : rejected
        ? 'Záznam o nepřevzetí díla'
        : 'Předávací protokol';
    const dataLines = [
      ['Objednatel', personLine({ ...s.client, address: f.billing })],
      ['Zhotovitel', personLine(s.supplier)],
      ['Místo realizace', s.client.worksite],
    ];
    if (contract) {
      dataLines.push(
        ['Předmět díla', tech(s) + '\n' + s.details],
        [
          'Sjednaný rozsah',
          join([
            qty(s),
            n(s.depth, 3) + ' mm',
            'základ ' + cash(s.rate) + '/' + (s.u === 'cyklů' ? 'cyklus' : s.u) + ' bez DPH',
          ]),
        ],
        [
          'Termín realizace',
          join([day(f.from) + (f.time ? ' od ' + f.time : ''), 'dokončení do ' + day(f.to)]),
        ],
        [
          'Cena podle nabídky',
          join([cash(t.price) + ' bez DPH', 'DPH ' + t.vatMode + ' · ' + cash(t.vat)]) +
            '\nCelkem včetně DPH ' +
            cash(t.total) +
            (t.advance > 0
              ? '\nZáloha ' +
                n(t.advancePercent) +
                ' % ve výši ' +
                cash(t.advance) +
                ' · doplatek po záloze ' +
                cash(t.balance)
              : ''),
        ]
      );
      if (s.surcharge || s.adjustment)
        dataLines.push([
          'Součást ceny bez DPH',
          join([
            s.surcharge ? 'Příplatek ' + cash(s.surcharge) : '',
            s.adjustment ? 'Dorovnání ' + cash(s.adjustment) : '',
          ]),
        ]);
      if (f.extra.trim()) dataLines.push(['Dohodnuté podmínky', f.extra]);
      if (s.terms) dataLines.push(['Podmínky uvedené v nabídce', s.terms]);
    } else {
      dataLines.push(
        ['Sjednáno', join([tech(s), qty(s), s.details])],
        [
          'Provedené práce',
          join([
            qty(s, f.done),
            s.type === 'URSA' ? 'montážní vrstva ' + n(f.depth, 3) + ' mm' : n(f.depth, 3) + ' mm',
            'dokončeno ' + day(f.workDate),
            'za zhotovitele ' + f.by,
          ]),
        ]
      );
      if (f.change.trim()) dataLines.push(['Změny proti nabídce', f.change]);
      dataLines.push([
        'Předání',
        join([day(f.delivery), labelFor(f.outcome)]) +
          '\n' +
          (rejected ? 'Jednající osoba' : 'Přebírající osoba') +
          ' · ' +
          f.person,
      ]);
      if (f.outcome !== 'clean')
        dataLines.push([
          rejected ? 'Důvod nepřevzetí' : 'Výhrady a způsob nápravy',
          f.remark + (f.due ? '\nTermín nápravy ' + day(f.due) : ''),
        ]);
    }
    return {
      heading,
      ref: join([
        rec.reference,
        contract ? 'Návrh' : 'Protokol č. ' + serial(),
        'smlouva ' + f.no,
        'nabídka ' + s.no,
        s.issued,
      ]),
      lines: dataLines,
      notice: contract
        ? 'Pracovní návrh. Před podpisem doplňte schválené smluvní podmínky.'
        : demo
          ? 'Ukázkový dokument. Použijte zkušební podpis.'
          : 'Předání se vztahuje k uvedenému rozsahu a výsledku převzetí.',
    };
  }
  function preview(kind) {
    if (kind === 'contract' && rec.phase === 1 && !valid(1)) return;
    if (kind !== 'contract' && (!valid(2) || !valid(3))) return;
    currentPreview = kind;
    const d = documentInfo(kind),
      signing = kind === 'sign',
      contract = kind === 'contract';
    const paper = `<article class="paper"><div class="cap">PUR · ${contract ? 'Pracovní návrh' : 'Předání díla'}</div><h2>${e(d.heading)}</h2><p class="sub">${e(d.ref)}</p>${d.lines.map(([a, b]) => `<section><h3>${e(a)}</h3><p>${e(b)}</p></section>`).join('')}<span class="mark">${e(d.notice)}</span></article>`;
    const sign = signing
      ? `<div class="card"><div class="pad"><div class="mini"><h3>Podpis zákazníka</h3>${btn('clear', 'Smazat podpis', 'link')}</div>
 <div class="signarea"><canvas id="ink" aria-label="Plocha pro podpis"></canvas><span id="signHint">Zde se podepište prstem nebo myší</span></div>
 <p class="sub">Podepsané PDF se uloží k zakázce v tomto prohlížeči.</p>
 <label class="check" style="margin-top:12px"><input type="checkbox" id="assent">Potvrzuji uvedený výsledek předání a obsah tohoto záznamu.</label></div></div>`
      : '';
    dialog(
      signing ? 'Kontrola zákazníkem' : contract ? 'Návrh smlouvy o dílo' : 'Kontrola protokolu',
      paper +
        sign +
        `<div class="footact">${btn('close', 'Zpět', 'secondary')}${signing ? btn('finish', 'Dokončit a stáhnout PDF', 'forest', 'file') : btn('pdf', 'Stáhnout PDF', 'forest', 'file')}${contract && rec.phase === 1 ? btn('confirm', 'Potvrdit uzavření', 'primary', 'next') : ''}</div>` +
        (contract && rec.phase === 1
          ? '<p class="sub">Samotné vytvoření PDF nepotvrzuje uzavření smlouvy.</p>'
          : '')
    );
    if (signing) setupInk();
  }
  function setupInk() {
    inkReady = false;
    const canvas = by('ink'),
      css = canvas.getBoundingClientRect();
    canvas.width = Math.round(css.width * 2);
    canvas.height = Math.round(css.height * 2);
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 4.2;
    ctx.strokeStyle = '#112f42';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    let pointer = null,
      last = null,
      len = 0;
    function point(ev) {
      const r = canvas.getBoundingClientRect();
      return [
        ((ev.clientX - r.left) * canvas.width) / r.width,
        ((ev.clientY - r.top) * canvas.height) / r.height,
      ];
    }
    inkPad = {
      canvas,
      clear() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        pointer = null;
        last = null;
        inkReady = false;
        len = 0;
        by('signHint').hidden = false;
        by('assent').checked = false;
      },
    };
    canvas.onpointerdown = (ev) => {
      if (working || pointer !== null || ev.button !== 0) return;
      ev.preventDefault();
      pointer = ev.pointerId;
      canvas.setPointerCapture(pointer);
      last = point(ev);
      by('signHint').hidden = true;
    };
    canvas.onpointermove = (ev) => {
      if (pointer !== ev.pointerId || working || !last) return;
      const next = point(ev);
      ctx.beginPath();
      ctx.moveTo(...last);
      ctx.lineTo(...next);
      ctx.stroke();
      len += Math.hypot(next[0] - last[0], next[1] - last[1]);
      inkReady = len > 22;
      last = next;
    };
    canvas.onlostpointercapture =
      canvas.onpointerup =
      canvas.onpointercancel =
        (ev) => {
          if (pointer === ev.pointerId) {
            pointer = null;
            last = null;
            by('signHint').hidden = inkReady;
          }
        };
  }

  function issue(msg) {
    const p = by('modalError');
    p.hidden = false;
    p.textContent = msg;
    p.scrollIntoView({ block: 'nearest' });
  }
  function download(file) {
    const link = document.createElement('a'),
      url = URL.createObjectURL(file.blob);
    link.download = file.name;
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  }

  const serial = () => rec.documents.filter((d) => d.kind === 'protocol').length + (signedOff() ? 0 : 1);
  async function makeDocument(kind, pic = null, stamp = null) {
    const d = documentInfo(kind),
      contract = kind === 'contract',
      c = rec;
    await pdfReady();
    const green = '#173e2e',
      sub = '#506e5f';
    const signature = pic
      ? {
          unbreakable: true,
          margin: [0, 14, 0, 0],
          stack: [
            { text: 'Podpis zákazníka', bold: true, color: green, fontSize: 10 },
            { image: pic, fit: [232, 72], margin: [0, 4, 0, 2] },
            {
              text: join([
                c.form.person,
                stamp ? new Date(stamp).toLocaleString('cs-CZ') : '',
                labelFor(c.form.outcome),
              ]),
              color: sub,
              fontSize: 9,
            },
          ],
        }
      : !contract
        ? { text: 'Kopie bez podpisu zákazníka', bold: true, margin: [0, 14, 0, 0], color: sub }
        : { text: '' };
    const content = [
      {
        table: {
          widths: ['*'],
          body: [
            [
              {
                fillColor: green,
                stack: [
                  {
                    text: 'PUR    /    ' + (demo ? 'UKÁZKA' : contract ? 'NÁVRH SMLOUVY' : 'PŘEDÁNÍ DÍLA'),
                    color: '#bfea79',
                    bold: true,
                    fontSize: 9,
                    characterSpacing: 1,
                    margin: [0, 0, 0, 6],
                  },
                  { text: d.heading, fontSize: 22, color: '#ffffff', bold: true },
                  { text: d.ref, fontSize: 10, color: '#eaf4ef', margin: [0, 4, 0, 0] },
                ],
              },
            ],
          ],
        },
        layout: {
          hLineWidth: () => 0,
          vLineWidth: () => 0,
          paddingTop: () => 14,
          paddingBottom: () => 14,
          paddingLeft: () => 16,
          paddingRight: () => 16,
        },
        margin: [0, 0, 0, 8],
      },
      ...d.lines.map(([a, b]) => ({
        unbreakable: String(b).length < 700,
        margin: [0, 9, 0, 0],
        stack: [
          { text: a, color: '#2a6848', bold: true, fontSize: 10, margin: [0, 0, 0, 3] },
          { text: String(b), color: green, fontSize: 10.5, margin: [0, 0, 0, 6] },
          { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 519, y2: 0, lineWidth: 0.55, lineColor: '#cadaca' }] },
        ],
      })),
      signature,
      { text: d.notice, fontSize: 9, color: sub, margin: [0, 14, 0, 0] },
    ];
    const spec = {
      pageSize: 'A4',
      pageMargins: [38, 33, 38, 44],
      info: { title: d.heading + ' · ' + c.reference },
      defaultStyle: { font: 'Roboto', fontSize: 10, lineHeight: 1.12, color: green },
      content,
      footer: (num, count) => ({
        margin: [38, 8, 38, 10],
        columns: [
          { text: c.reference + '  /  ' + c.form.no, color: sub, fontSize: 8.5 },
          { text: num + ' / ' + count, alignment: 'right', width: 60, color: sub, fontSize: 9 },
        ],
      }),
    };

    const blob = await window.pdfMake.createPdf(spec).getBlob();
    if (!blob?.size) throw Error('Nepodařilo se vytvořit PDF.');
    const prefix = contract ? 'Navrh-smlouvy-' : pic ? 'Predani-v' + serial() + '-' : 'Protokol-bez-podpisu-';
    return attachment(
      contract ? 'draft' : 'protocol',
      blob,
      prefix + c.form.no.replace(/[^A-Za-z0-9._-]/g, '-') + '.pdf'
    );
  }
  async function pdfReady() {
    pdfScripts ??= loadPdfScripts().catch((err) => {
      pdfScripts = null;
      throw err;
    });
    await pdfScripts;
  }
  async function finish() {
    if (!inkReady || !by('assent')?.checked)
      return issue(
        !inkReady ? 'Doplňte podpis.' : 'Potvrďte obsah protokolu včetně zvoleného výsledku předání.'
      );
    const stamp = new Date().toISOString();
    const file = await makeDocument('sign', inkPad.canvas.toDataURL('image/png'), stamp);
    const next = structuredClone(rec);
    next.phase = 4;
    next.reports ??= [];
    next.reports.push({
      version: serial(),
      document: file.id,
      signedAt: stamp,
      fields: structuredClone(next.form),
      visit: structuredClone(visit(next)),
    });
    file.signedAt = stamp;
    file.signatory = next.form.person;
    file.worker = next.form.by;
    file.outcome = next.form.outcome;
    await commit(next, labelFor(next.form.outcome) + ' · protokol č. ' + serial(), [file]);
    inkReady = false;
    close();
    render();
    dialog(
      'Protokol uložen',
      card(
        labelFor(rec.form.outcome),
        'check',
        '<p>' +
          e(join([rec.s.client.name, rec.s.client.worksite])) +
          '</p><p class="sub">Podepsaný dokument je uložený v tomto prohlížeči. Vraťte zařízení pracovníkovi.</p>'
      ) +
        '<div class="footact">' +
        btn('close', 'Zpět pro pracovníka', 'forest', 'back') +
        '</div>'
    );
    sheet.classList.add('receipt');
    download(file);
  }
  async function fileFor(id) {
    const file = await db.file(id);
    if (!file?.blob) throw Error('Soubor se nepodařilo načíst.');
    download(file);
  }
  function confirmContract() {
    if (rec.phase !== 1 || !valid(1)) return;
    dialog(
      'Potvrzení uzavření smlouvy',
      `<p>Byla smlouva <b>${e(rec.form.no)}</b> se zákazníkem <b>${e(rec.s.client.name)}</b> skutečně uzavřena?</p>
 <p class="sub">Potvrzením se uloží podklady smlouvy a termín od ${day(rec.form.from)} do ${day(rec.form.to)}. Rozsah a částky zůstanou uzamčené.</p>
 <div class="footact">${btn('close', 'Zpět')}\n${btn('schedule', 'Ano, smlouva uzavřena', 'forest', 'check')}</div>`
    );
  }
  async function schedule() {
    if (rec.phase !== 1 || !valid(1)) return;
    const next = structuredClone(rec);
    next.phase = 2;
    const draft = await makeDocument('contract');
    await commit(next, 'Potvrzeno uzavření smlouvy a termín', [draft]);
    close();
    step = 2;
    render();
  }
  async function handover() {
    if (signedOff()) {
      step = 3;
      render();
      return;
    }
    if (!valid(2)) return;
    const next = structuredClone(rec);
    next.phase = 3;
    if (!next.form.delivery) next.form.delivery = next.form.workDate;
    await commit(next, 'Připraveno k předání');
    step = 3;
    render();
  }
  async function reschedule() {
    await refresh();
    const v = visit(rec);
    dialog(
      'Změnit termín výjezdu',
      `<section class="card"><div class="pad">
 <div class="three"><label class="field">Začátek<input type="date" id="start" value="${e(v.from)}"></label><label class="field">Dokončení<input type="date" id="end" value="${e(v.to)}"></label><label class="field">Příjezd<input type="time" id="arrival" value="${e(v.time)}"></label></div>
 <p class="sub">Termín v původní smlouvě zůstane beze změny.</p>
 <div id="collision"></div></div></section><div class="footact">${btn('close', 'Zpět')}${btn('move', 'Uložit nový termín', 'forest', 'date')}</div>`
    );
    const check = () => {
      const others = PUROrders.conflict(data.cases, { id: rec.id, visit: readVisit() });
      by('collision').innerHTML = others.length
        ? note(
            'Překryv výjezdů',
            others.map((c) => c.s.client.name + ' · ' + visitText(visit(c))).join(', '),
            true
          )
        : '';
    };
    by('start').oninput = by('end').oninput = check;
    check();
  }
  function readVisit() {
    return { from: by('start').value, to: by('end').value, time: by('arrival').value };
  }
  async function moveVisit() {
    const v = readVisit();
    if (!v.from || !v.to || v.to < v.from) return issue('Zkontrolujte začátek a konec výjezdu.');
    const next = structuredClone(rec);
    next.visit = v;
    await commit(next, 'Přesun výjezdu · ' + visitText(visit(rec)) + ' → ' + visitText(v));
    close();
    render(false);
  }
  async function revision() {
    if (!signedOff() || !confirm('Založit další předání? Původní podepsaný dokument zůstane v archivu.'))
      return;
    const next = structuredClone(rec);
    next.phase = 2;
    Object.assign(next.form, { outcome: '', remark: '', due: '', delivery: '', person: next.s.client.name });
    await commit(next, 'Založeno další předání');
    step = 2;
    render();
  }
  async function upload(el) {
    const batch = Array.from(el.files);
    if (!batch.length || signedOff() || rec.cancelled) return;
    const agreement = el.id === 'signedContract';
    const files = [];
    for (const file of batch) {
      if (!file.size || file.size > 12 * 1024 * 1024) throw Error('Soubor musí mít velikost do 12 MB.');
      const type = await attachmentMime(file, !agreement);
      if (!type) throw Error(agreement ? 'Vyberte soubor PDF.' : 'Vyberte fotografii JPG, PNG nebo WebP.');
      files.push(attachment(agreement ? 'contract' : 'photo', file, file.name));
    }
    await commit(structuredClone(rec), agreement ? 'Přiložena smlouva' : 'Přiloženy fotografie', files);
    render(false);
  }

  async function attachmentMime(blob, photo) {
    const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const ascii = String.fromCharCode(...bytes);
    if (!photo) return ascii.startsWith('%PDF-') ? 'application/pdf' : '';
    if ([255, 216, 255].every((v, i) => bytes[i] === v)) return 'image/jpeg';
    if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) return 'image/png';
    if (ascii.startsWith('RIFF') && ascii.slice(8) === 'WEBP') return 'image/webp';
    return '';
  }

  function applyExample() {
    const { s, form: f } = rec;
    if (
      ['by', 'workDate', 'done', 'depth', 'iso', 'poly', 'packs', 'rest', 'cycles'].some((k) => f[k]) &&
      !confirm('Nahradit údaje o realizaci ukázkovými hodnotami?')
    )
      return;
    Object.assign(f, {
      by: 'Jan Ukázkový',
      done: String(s.qty),
      depth: String(s.depth),
      workDate: f.to,
      change: '',
    });
    if (s.type === 'URSA') {
      f.packs = String(s.plan.packs);
      f.rest = '0.5';
    } else {
      f.iso = String(Math.round(s.plan.iso * 1.01 * 10) / 10);
      f.poly = String(Math.round(s.plan.poly * 1.01 * 10) / 10);
      f.cycles = String(Math.round(s.plan.cycles * 1.01));
    }
    save();
    render(false);
  }

  async function action(a) {
    if (a === 'close') {
      if (!inkReady || confirm('Zavřením se rozepsaný podpis smaže. Zavřít?')) close();
      return;
    }
    if (a === 'clear') {
      inkPad?.clear();
      return;
    }
    await flushed();
    if (a === 'list') return listCases();
    if (a === 'quote') return showQuote();
    if (a === 'step0') return fileFor(rec.documents.find((f) => f.kind === 'offer').id);
    if (a === 'take') return pick();
    if (a === 'accept') return accept();
    if (evidenceEnabled) {
      if (a === 'evidence-list') return listEvidence();
      if (a === 'evidence-save' && rec) return saveEvidence();
      if (a.startsWith('evidence-open-')) return openEvidence(a.slice('evidence-open-'.length));
      if (a.startsWith('evidence-file-')) {
        const meta = evidencePreview?.documents.find((doc) => a === 'evidence-file-' + doc.id);
        if (meta) {
          const response = await evidenceRequest(evidenceFilePath(evidencePreview.id, meta.id));
          const file = { ...meta, blob: await response.blob() };
          return download(file);
        }
      }
    }
    if (a.startsWith('open-')) {
      await refresh();
      return loadCase(data.cases.find((c) => c.id === a.slice(5)));
    }
    if (!rec) return;
    if (a.startsWith('doc-')) return fileFor(a.slice(4));
    if (a === 'download-offer') return fileFor(rec.documents.find((f) => f.kind === 'offer').id);
    if (rec.cancelled) return;
    if (a === 'step1') {
      step = 1;
      return render();
    }
    if (['step2', 'next', 'editWork', 'step3', 'handover'].includes(a)) {
      if (rec.phase < 2) return warn('Nejdřív potvrďte uzavření smlouvy a termín zakázky.');
      if (a === 'step3' || a === 'handover') {
        if (rec.phase === 2 && step !== 2) {
          step = 2;
          render();
          return warn('Doplňte skutečný rozsah a spotřebu.');
        }
        if (rec.phase === 2) return handover();
        step = 3;
      } else step = 2;
      return render();
    }
    if (a === 'again') return fileFor(rec.documents.filter((f) => f.kind === 'protocol').at(-1).id);
    if (a === 'revision') return revision();
    if (a === 'contract') return preview('contract');
    if (a === 'pdf') return download(await makeDocument(currentPreview));
    if (signedOff()) return;
    switch (a) {
      case 'confirm':
        return confirmContract();
      case 'schedule':
        return schedule();
      case 'reschedule':
        return reschedule();
      case 'move':
        return moveVisit();
      case 'asplanned':
        if ((rec.form.done || rec.form.depth) && !confirm('Převzít sjednaný rozsah a tloušťku?')) return;
        Object.assign(rec.form, { done: String(rec.s.qty), depth: String(rec.s.depth) });
        rec.phase = 2;
        save();
        render(false);
        break;
      case 'example':
        if (demo) {
          rec.phase = 2;
          applyExample();
        }
        break;
      case 'sign':
      case 'unsigned':
        if (rec.phase === 3) preview(a);
        break;
      case 'finish':
        if (currentPreview === 'sign' && rec.phase === 3) return finish();
        break;
      case 'cancel': {
        if (rec.phase > 2 || !confirm('Označit zakázku jako zrušenou? Dokumenty zůstanou v archivu.')) return;
        const next = structuredClone(rec);
        next.cancelled = true;
        await commit(next, 'Zakázka zrušena');
        step = 1;
        render();
        break;
      }
    }
  }
  async function run(fn) {
    if (working) return;
    working = true;
    host.setAttribute('aria-busy', 'true');
    try {
      await fn();
    } catch (err) {
      report(err);
    } finally {
      working = false;
      host.removeAttribute('aria-busy');
      if (!sheet.open) sheet.classList.remove('receipt');
    }
  }
  root.addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (b && !b.disabled) run(() => action(b.dataset.act));
  });
  by('stage').addEventListener('input', (ev) => {
    const el = ev.target,
      k = el.dataset.key;
    if (
      !k ||
      el.disabled ||
      !rec ||
      rec.cancelled ||
      (signedOff() && k !== 'actualCost') ||
      !Object.hasOwn(rec.form, k)
    )
      return;
    rec.form[k] = el.value;
    by('problem').hidden = true;
    if (step === 2 && rec.phase === 3) rec.phase = 2;
    const badge = by('stage').querySelector('.titlebar .state');
    if (badge) badge.textContent = stateName(rec);
    if (k === 'from' && rec.form.from && !rec.form.to) {
      const to = new Date(rec.form.from + 'T00:00:00Z');
      to.setUTCDate(to.getUTCDate() + Math.max(0, Math.ceil(rec.s.plan.days || 1) - 1));
      by('f-to').value = rec.form.to = to.toISOString().slice(0, 10);
    }
    save();
    if (k === 'outcome') {
      render(false);
      root.querySelector('input[name=result]:checked')?.focus({ preventScroll: true });
    } else {
      live();
      updateResult();
    }
  });
  by('stage').addEventListener('change', (ev) => {
    if (ev.target.type === 'file')
      run(async () => {
        await flushed();
        await upload(ev.target);
      });
  });
  sheet.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    run(() => action('close'));
  });
  document.getElementById('orderList').onclick = () => run(listCases);
  document.getElementById('takeQuote').onclick = () => run(() => pick());
  document.getElementById('savedJobs').addEventListener('click', (ev) => {
    const button = ev.target.closest('[data-contract-job]');
    if (button) run(() => pick(button.dataset.contractJob));
  });
  if (!clientMode)
    run(async () => {
      if (location.hash.startsWith('#zakazky')) {
        await refresh();
        const c = data.cases.find((c) => c.id === location.hash.split('/')[1]);
        if (c) loadCase(c);
        else await listCases();
      } else if (demo) {
        await refresh();
        if (data.cases.length) loadCase(data.cases[0]);
        else await pick();
      }
    });
})();
