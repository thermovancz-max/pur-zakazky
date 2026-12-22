// Job editor for the existing PUR calculator. The closed-over calculator state is only read at intake.
(() => {
  'use strict';
  const host = document.getElementById('ordersRoot');
  const root = host.attachShadow({ mode: 'open' });
  const demo = document.documentElement.hasAttribute('data-example');
  const protectedView = document.documentElement.hasAttribute('data-protected');
  const fieldId = document.documentElement.dataset.field || '';
  const staff = JSON.parse(decodeURIComponent(document.documentElement.dataset.crew || '[]'));
  const clientView = () => !fieldId && clientMode;
  const applicatorDemo = document.documentElement.dataset.example === 'applicator';
  const salesDemo = document.documentElement.dataset.example === 'sales';
  const calendarDemo = applicatorDemo || salesDemo;
  const evidenceEnabled = document.documentElement.hasAttribute('data-evidence') && !demo;
  const embedded = document.getElementById('orderTheme');
  root.innerHTML = `${embedded ? '<style>' + embedded.textContent + '</style>' : '<link rel="stylesheet" href="./jobs.css">'}
<header class="top"><div class="topinner">
<div class="brand"><svg width="28" height="28" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M2 10 16 3 30 10 16 17Z" fill="currentColor"/><path d="m2 16 14 7 14-7M2 22l14 7 14-7"/></svg><b>PUR</b><span id="orderArea">Zakázky</span></div>
 <nav class="topend" aria-label="Hlavní navigace">${applicatorDemo || fieldId ? '' : '<button class="button ghost" type="button" data-act="quote">Kalkulačka</button><button class="button ghost" type="button" data-act="jobs-home" id="registerBtn">Zakázky</button>'}<button class="button ghost" type="button" data-act="list" id="listBtn">Kalendář</button>${fieldId ? '<form method="post" action="/logout"><button type="submit" class="button ghost">Odhlásit</button></form>' : ''}</nav></div></header>
<main id="stage"></main><span id="local" hidden></span>
<dialog id="sheet" aria-labelledby="modalHeading"><div id="modal"></div></dialog>`;
  const by = (id) => root.getElementById(id);
  const sheet = by('sheet');
  const wideCalendar = window.matchMedia('(min-width: 1041px)');
  const demoDatabase = applicatorDemo ? 'pur-vzor-aplikator-1' : salesDemo ? 'pur-vzor-obchod-1' : 'pur-vzor-zakazky-1';
  const backupContext = typeof PURBackup !== 'undefined' ? PURBackup.context() : null;
  const db = PUROrders.repository(fieldId ? 'pur-vyjezdy-' + fieldId : demo ? demoDatabase : 'pur-zakazky-1');
  let data = { cases: [] },
    rec,
    office = false,
    workerCalendar = Boolean(fieldId || applicatorDemo),
    calendarDate,
    calendarMode,
    showAllJobs = !workerCalendar && !calendarDemo,
    inkReady = false,
    working = false,
    uploading = false,
    inkPad,
    currentPreview = '',
    contractReview = null,
    contractClosure = null,
    mailDraft,
    evidencePreview;
  let chain = Promise.resolve(),
    saveError = null,
    localWrites = 0;
  const jobSaveStates = new Map();
  const photoUrls = new Set();
  let photoGeneration = 0;
  const calendarEvidence = new Map();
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
  const legacyTerm = (f) => join([
    f.from ? 'Zahájení ' + day(f.from) + (f.time ? ' od ' + f.time : '') : '',
    f.to ? 'dokončení do ' + day(f.to) : '',
  ]);
  const localDate = () => {
    const t = new Date();
    return new Date(t - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  };
  const dateAt = (date) => new Date(date + 'T12:00:00Z');
  const offerIssuedDate = (c = rec) => {
    const source = c.input?.job?.date;
    if (/^\d{4}-\d{2}-\d{2}$/.test(source || '')) return source;
    const printed = String(c.s.issued || '').match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
    return printed ? printed[3] + '-' + printed[2].padStart(2, '0') + '-' + printed[1].padStart(2, '0') : '';
  };
  const offsetDate = (date, offset) => {
    const time = dateAt(date);
    time.setUTCDate(time.getUTCDate() + offset);
    return time.toISOString().slice(0, 10);
  };
  const firstDayOfWeek = (date) => offsetDate(date, -((dateAt(date).getUTCDay() + 6) % 7));
  const firstDayOfMonth = (date) => date.slice(0, 7) + '-01';
  const offsetMonth = (date, offset) => {
    const time = dateAt(firstDayOfMonth(date));
    time.setUTCMonth(time.getUTCMonth() + offset);
    return time.toISOString().slice(0, 10);
  };
  const showMonth = () => (calendarMode ?? (wideCalendar.matches ? 'month' : 'week')) === 'month';
  const monthDate = new Intl.DateTimeFormat('cs-CZ', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const shortDate = new Intl.DateTimeFormat('cs-CZ', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });
  const weekday = new Intl.DateTimeFormat('cs-CZ', { weekday: 'short', timeZone: 'UTC' });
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
      phone: 'M5 3h4l2 5-3 2a14 14 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2',
      map: 'M21 3 3 10l7 3 3 8zM10 13l11-10',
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
          ? c.form.workDate || c.form.done || c.form.cycles || c.form.packs
            ? 'V realizaci'
            : isScheduled(c)
              ? 'Naplánováno'
              : 'Bez termínu'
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
  const scopeConfirmed = () => PUROrders.confirmedScope(rec);
  const statementLabel = 'Vyjádření zákazníka';
  const labelFor = (k) =>
    ({ clean: 'Převzato bez výhrad', defect: 'Převzato s výhradami', refused: 'Nepřevzato' })[k] ||
    'Nevybráno';

  function currentSaveState() {
    if (!rec) return null;
    const selectedFile = [...by('stage').querySelectorAll('input[type=file]')].some(input => input.files?.length);
    if (selectedFile && !saveError) return {
      state: uploading ? 'pending' : 'error', retry: false,
      message: uploading ? 'Ukládám přílohu…' : 'Vybraný soubor není uložený. Zkuste přiložení znovu.',
    };
    return jobSaveStates.get(rec.id) || (!evidenceEnabled
      ? { state: 'saved', message: 'Uloženo v tomto zařízení' }
      : rec.evidence?.localVersion === rec.version
        ? { state: 'saved', message: 'Uloženo ve firmě' }
        : { state: 'pending', message: 'Čeká na uložení ve firmě' });
  }
  function updateRecordStatus() {
    const target = by('recordSaveMessage'), current = currentSaveState();
    if (host.hidden || !target || !current) return;
    target.textContent = current.state === 'saved' ? '✓ Uloženo' : current.message;
    target.title = current.message;
    target.setAttribute('aria-label', current.message);
    by('recordSaveLine').dataset.state = current.state;
    by('recordRetry').textContent = current.state==='conflict'&&office?'Porovnat verze':'Zopakovat uložení';
    by('recordRetry').hidden = current.retry === false || !['error', 'conflict'].includes(current.state);
    window.dispatchEvent(new CustomEvent('pur-record-status', { detail: { ...current, context: 'job', id: rec.id } }));
  }
  function jobStatus(id, state, message) {
    jobSaveStates.set(id, { state, message });
    if (!host.hidden && rec?.id === id && by('recordSaveMessage')) {
      updateRecordStatus();
    }
  }
  function releasePhotoUrls() {
    photoGeneration++;
    for (const url of photoUrls) URL.revokeObjectURL(url);
    photoUrls.clear();
  }
  async function loadPhotoPreviews() {
    const generation = photoGeneration, jobId = rec?.id;
    const entries = [...by('stage').querySelectorAll('[data-photo-preview]')];
    await Promise.all(entries.map(async (button) => {
      try {
        const file = await db.file(button.dataset.photoPreview);
        if (generation !== photoGeneration || rec?.id !== jobId || !button.isConnected || !file?.blob) return;
        const url = URL.createObjectURL(file.blob);
        photoUrls.add(url);
        const img = document.createElement('img');
        img.src = url;
        img.alt = 'Fotografie ze stavby: ' + file.name;
        img.loading = 'lazy';
        button.prepend(img);
      } catch { /* The file button remains available when a thumbnail cannot load. */ }
    }));
  }

  function status(text, bad = false, state = bad ? 'error' : 'saved') {
    by('local').className = bad ? 'bad' : '';
    by('local').dataset.state = state;
    by('local').innerHTML = icon(bad ? 'info' : 'check', 15) + e(text);
    if (!host.hidden && (by('entries') || by('calendarDays')))
      window.dispatchEvent(new CustomEvent('pur-record-status', { detail: { message: text, state, context: 'job' } }));
  }
  function report(err) {
    const message = err.message || 'Zápis se nezdařil. Ověřte úložiště v prohlížeči.';
    status(message, true);
    if (sheet.open) issue(message);
    else if (by('planningError')) planningError(message);
    else if (!host.hidden && by('problem')) warn(message);
    else if (!fieldId) {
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
    jobStatus(target.id, 'pending', 'Ukládám změny…');
    localWrites++;
    chain = chain
      .then(async () => {
        copy.version = target.version;
        target.version = await db.commit(copy);
        saveError = null;
        if (rec === target && evidenceEnabled && by('evidenceState'))
          by('evidenceState').textContent = evidenceState();
        jobStatus(target.id, evidenceEnabled ? 'pending' : 'saved', evidenceEnabled ? 'Čeká na uložení ve firmě' : 'Uloženo v tomto zařízení');
        queueJob(target.id);
      })
      .catch((err) => {
        saveError = err;
        jobStatus(target.id, 'error', 'Změny se nepodařilo uložit v tomto zařízení. ' + (err.message || 'Zkuste uložení znovu.'));
        report(err);
      }).finally(() => { localWrites--; });
    return chain;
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
    localWrites++;
    try { next.version = await db.commit(next, files); }
    finally { localWrites--; }
    rec = next;
    data.cases = [rec, ...data.cases.filter((c) => c.id !== rec.id)];
    jobStatus(next.id, evidenceEnabled ? 'pending' : 'saved', evidenceEnabled ? 'Čeká na uložení ve firmě' : 'Uloženo v tomto zařízení');
    queueJob(next.id);
  }
  // Keep the existing editor node and its listeners inside a native workspace dialog.
  let detailWindow=null, detailBackdrop=null, detailScroll=0, detailFocus=null;
  function openDetailWindow(){
    if(detailWindow||fieldId||workerCalendar)return;
    const stage=by('stage');detailScroll=window.scrollY;detailFocus=root.activeElement?.dataset.act||'';
    detailBackdrop=document.createElement('main');detailBackdrop.className='purListBackdrop';detailBackdrop.inert=true;detailBackdrop.setAttribute('aria-hidden','true');
    for(const child of stage.children)detailBackdrop.append(child.cloneNode(true));
    for(const el of detailBackdrop.querySelectorAll('[id]'))el.removeAttribute('id');
    if(!detailBackdrop.childElementCount)detailBackdrop.textContent='Zakázky';
    stage.before(detailBackdrop);detailWindow=document.createElement('dialog');detailWindow.className='purDetailWindow';detailWindow.setAttribute('aria-labelledby','pageHeading');stage.before(detailWindow);detailWindow.append(stage);
    detailWindow.addEventListener('cancel',ev=>{ev.preventDefault();if(contractTemplatePending())return warn('Nejdříve uložte změny smluvního textu.');if(confirmAttachmentDiscard())run(()=>listCases());});
    detailWindow.showModal();
  }
  function closeDetailWindow(){
    if(!detailWindow)return null;
    const saved={scroll:detailScroll,focus:detailFocus};const stage=by('stage');detailWindow.close();detailWindow.before(stage);detailWindow.remove();detailBackdrop.remove();detailWindow=null;detailBackdrop=null;return saved;
  }
  function openHost() {
    if (clientView()) throw Error('Nejdřív se vraťte do firmy.');
    document.body.classList.add('inOrders');
    host.hidden = false;
    document.documentElement.classList.remove('purRouteLoading');
  }
  function confirmAttachmentDiscard() {
    const inputs = [...by('stage').querySelectorAll('input[type=file]')].filter(input => input.files?.length);
    if (!inputs.length) return true;
    if (!confirm('Vybrané soubory nejsou uložené. Opustit zakázku a zrušit jejich výběr?')) return false;
    inputs.forEach(input => { input.value = ''; });
    updateRecordStatus();
    return true;
  }
  function showQuote() {
    closeDetailWindow(); close(); releasePhotoUrls();
    const scroll=window.scrollY;
    document.body.classList.remove('inOrders');
    document.documentElement.classList.remove('purRouteLoading');
    setActiveArea('uxOffer');
    window.dispatchEvent(new CustomEvent('pur-editor-active'));
    openPurEditor(async()=>{ await listCases(); window.scrollTo(0,scroll); });
  }
  function remember(id = '') {
    const view = workerCalendar && !applicatorDemo ? '/aplikator' :
      id && office ? '/detail' : !id && showAllJobs ? '/seznam' : '';
    const hash = !id && offerView ? '#nabidky' : '#zakazky' + (id ? '/' + encodeURIComponent(id) : '') + view;
    const viewState = { calendarDate, calendarMode, filters, showAllJobs, workerCalendar,offerView,offerSearch,offerFilter,jobsFilter,lastJobsList };
    if (!fieldId) setActiveArea(offerView ? 'uxOffers' : !showAllJobs ? 'purCalendarNav' : 'orderList');
    const push = id && (by('entries') || by('calendarDays')) && location.hash !== hash;
    history[push ? 'pushState' : 'replaceState']({ purView: viewState }, '', hash);
  }
  function setNavigation() {
    by('orderArea').textContent = workerCalendar ? 'Aplikátor' : 'Kalkulačka zakázek';
    if (!fieldId) {
      root.querySelector('.top').hidden = true;
      if (workerCalendar && !by('uxBack')) by('stage').insertAdjacentHTML('beforebegin',
        '<div id="uxBack" class="uxBack">'+btn('ux-exit','Zpět do zakázek')+'</div>');
      if (!workerCalendar) by('uxBack')?.remove();
    }
    const register = by('registerBtn');
    if (register) {
      register.hidden = workerCalendar;
      register.setAttribute('aria-current', 'page');
    }
    by('listBtn').hidden = !workerCalendar;
    by('listBtn').setAttribute('aria-current', 'page');
  }
  function loadCase(c) {
    if (!c) throw Error('Zakázku nelze najít.');
    rec = c;
    office = !workerCalendar;
    c.form.contractTerm ??= legacyTerm(c.form);
    c.form.customerStatement ??= '';
    c.form.scopeConfirmation ??= '';
    const workerName = fieldId && (document.documentElement.dataset.fieldName || staff.find(person => person.id === fieldId)?.name);
    if (workerName && !c.form.by && c.phase < 4) c.form.by = workerName;
    if (isScheduled(c)) calendarDate ??= visit(c).from;
    openHost();
    render();
  }
  async function pick(id) {
    await flushed();
    if(clientView()||!offerView||!id) return;
    const archive=selectedVersion(id);
    const value=PURStorage.normalize(archive.state,DEFAULT,{snapshot:true});
    const missing=[['number','Číslo nabídky'],['customer','Zákazník'],['address','Místo realizace']].filter(([key])=>!String(value.job[key]||'').trim());
    if(missing.length) {
      dialog('Nejdřív doplnit novou verzi nabídky','<p>V uložené nabídce chybí: <strong>' + e(missing.map(([,label]) => label).join(', ')) + '</strong>.</p>' +
        '<p>Doplnění vytvoří koncept nové verze. Původní nabídka a její PDF zůstanou zachované. Po doplnění uložte novou verzi a z ní vytvořte smlouvu.</p>' +
        '<div class="footact">'+btn('close','Zpět')+btn('ux-complete-'+e(id),'Doplnit novou verzi','forest')+'</div>');
      return;
    }
    await beginContract(archive,value);
  }
  async function beginContract(archive, value) {
    await refresh();
    let linked = linkedOfferJob(archive);
    if (!linked && evidenceEnabled) {
      const result = await readEvidenceIndex().catch(() => null);
      if (result) summaries = result.items;
      // A newer revision can already belong to a job accepted from this series.
      linked = linkedOfferJob(archive);
    }
    if (linked) {
      close(); selectBook(false, true);
      const existing = data.cases.find(item => item.id === linked.id);
      return existing ? loadCase(existing) : openEvidence(linked.id, true);
    }
    const source = PUROrders.snapshot(value, archive.quote, archive);
    source.archiveId = archive.id;
    const c = PUROrders.create(source, localDate());
    c.contractTemplate = PURContractTemplate.defaultFor(PUROffers.supplierFor(c.input.job, PURStorage.readSettings(storage, DEFAULT)).contractTemplate);
    const sourcePdf = { model: c.model, number: c.s.no };
    if (archive.pdf) sourcePdf.file = await PURWorkspaceSync.getQuotePdf(archive);
    else await buildPdfFile(sourcePdf, () => true);
    await commit(c, 'Vytvořen návrh smlouvy ' + c.form.no + ' z nabídky ' + offerReference(c, true),
      [attachment('offer', sourcePdf.file, sourcePdf.file.name)]);
    close(); highlighted = '';
    selectBook(false, true);
    loadCase(rec);
    if (!rec.form.billing.trim()) {
      if(by('editContract')) by('editContract').open = true;
      if(by('editContract'))by('editContract').hidden=false;
      by('f-billing').focus();
    }
  }
  const visit = (c) => c.visit || c.form;
  const visitTeam = (c) => c.visit?.team ?? c.form.team;
  const visitText = (v) =>
    day(v.from) + (v.to !== v.from ? ' – ' + day(v.to) : '') + (v.time ? ' · ' + v.time : '');
  const isScheduled = (c) => c.phase >= 2 && !c.cancelled && Boolean(visit(c).from);
  const showRealization = () => !office || isScheduled(rec) || rec.phase >= 3;
  const latestProtocol = () => rec.documents.findLast((file) => file.kind === 'protocol');
  const canSchedule = (c) => c && c.phase >= 2 && c.phase < 4 && !c.cancelled;
  const jobButton = (c) =>
    `<button type="button" data-act="office-${e(c.id)}" class="picker entry">
 <span><b>${e(c.s.client.name)}</b><small>${e(join([c.reference, c.s.client.worksite]))}</small></span>
 <span><b>${e(c.phase >= 2 && visit(c).from ? visitText(visit(c)) : 'Bez termínu')}</b></span>
 <span class="state ${PUROrders.stateStyle(c)}">${e(stateName(c))}</span></button>`;
  let filters = { query: '', phase: '' }, summaries = null, savedOffers = [];
  let registerLoading = null, lastWorkspaceRefresh = -Infinity;
  const fold = (str) => String(str || '').toLocaleLowerCase('cs').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const states = {
    offer: 'Nabídka', contract: 'Návrh smlouvy', waiting: 'Bez termínu', planned: 'Naplánováno',
    active: 'V realizaci', handover: 'Čeká na předání', done: 'Předáno', defect: 'Převzato s výhradami',
    refused: 'Nepřevzato', cancelled: 'Zrušeno',
  };
  let offerView=false, lastJobsList=true, highlighted='', offerSearch='', offerFilter='latest', jobsFilter={query:'',phase:''};
  function selectBook(offers, reset=false) {
    if (offerView) offerSearch=filters.query;
    else if (!workerCalendar) { lastJobsList=showAllJobs; jobsFilter={...filters}; }
    if (!offers && reset) { lastJobsList=true; jobsFilter={query:'',phase:''}; }
    if (offers && reset) offerSearch='';
    offerView=offers;
    workerCalendar=false; showAllJobs=offers||lastJobsList;
    filters=offers ? {query:offerSearch,phase:''} : {...jobsFilter};
  }
  async function changeBook(offers, freshId='', calendar=false) {
    await flushed();
    if(clientView() || !confirmAttachmentDiscard()) return;
    if(sheet.open) close();
    if(freshId){
      await refresh();
      const linked=data.cases.find(x=>x.archiveId===freshId);
      if(linked) {
        selectBook(false,true);
        loadCase(linked);
        status('Tato nabídka už má smlouvu. Otevřeli jsme její zakázku.');
        return;
      }
    }
    if(!host.hidden && history.state?.purView && !by('entries') && !by('calendarDays')) history.pushState(null,'',location.href);
    highlighted=freshId; selectBook(offers, Boolean(freshId));
    if(calendar&&!offers)showAllJobs=false;
    await listCases();
    if (!evidenceEnabled) status(freshId?'Nabídka uložena do seznamu.':'Uloženo v prohlížeči');
  }
  const offerAmount=({state:{job},quote})=>quote.ursa ? n(quote.area,3)+' m²' :
    job.quantityMode==='cycles' ? qty({u:'cyklů',qty:job.cycleCount}) :
    job.quantityMode==='volume' ? n(job.netVolume,3)+' m³' : n(job.area,3)+' m²';
  const insul=({quote})=>(quote.ursa?'URSA':'PUR')+' · '+n(quote.thickness)+' mm';
  const revisionLabel = (record) => PURStorage.revisionLabel?.(record, savedOffers) || 'V' + String(record.revision || 1).padStart(2, '0');
  function acceptedVersion(record = rec) {
    let archive = [];
    try { archive = PURStorage.readArchive(storage); } catch { /* The frozen metadata remains usable without the archive. */ }
    return PUROrders.acceptedOfferVersion(record, archive);
  }
  function offerReference(record = rec, detailed = false) {
    const version = acceptedVersion(record);
    return join([record.s?.no || record.offer, version?.label, detailed ? version?.versionId : null]);
  }
  function offerLinkNote(record, linked) {
    if (!linked) return '';
    const version = acceptedVersion(linked);
    return linked.archiveId && linked.archiveId !== record.id
      ? 'Zakázka vychází z ' + (version?.label || 'jiné přijaté verze')
      : 'Propojeno se zakázkou' + (version ? ' · přijatá ' + version.label : '');
  }
  const seriesOf = (record) => record.seriesId || record.id;
  function linkedOfferJob(record) {
    const revisionIds = new Set(savedOffers.filter(item => seriesOf(item) === seriesOf(record)).map(item => item.id));
    const cases = [...data.cases, ...(summaries || [])];
    const direct = cases.find(item => revisionIds.has(item.archiveId));
    if (direct) return direct;
    const { job, rates } = record.state;
    const sourceKey = JSON.stringify([PUROffers.supplierFor(job, rates)?.ico?.trim(), job.number?.trim().toLowerCase()]);
    return data.cases.find(item => item.sourceKey === sourceKey);
  }
  function linkedJobButton(record, cls = 'secondary small') {
    const linked = linkedOfferJob(record);
    return linked ? btn('offer-job-' + e(linked.id), 'Zakázka ' + e(linked.reference || ''), cls, 'next') : '';
  }
  const offerAction = (action, label, cls, symbol, description) =>
    btn(action, label, cls, symbol).replace('<button ', '<button aria-label="' + e(description) + '" title="' + e(description) + '" ');
  function offerFactsHtml({ customer, number, place, badge, amount, insulation, total, date, draft = false, note = '' }) {
    const stamp = date ? new Date(String(date).includes('T') ? date : date + 'T12:00:00') : null;
    const validDate = stamp && Number.isFinite(stamp.getTime());
    const when = validDate ? stamp.toLocaleString('cs-CZ', draft
      ? { dateStyle: 'short', timeStyle: 'short' } : { dateStyle: 'short' }) : '—';
    const whenTitle = validDate ? (draft ? 'Upraveno ' : 'Vystaveno ') + stamp.toLocaleString('cs-CZ', draft
      ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'long' }) : 'Datum neuvedeno';
    const price = Number.isFinite(total) ? cash(total) : '—';
    return '<span class="who"><b>' + e(customer || (draft ? 'Nová nabídka' : 'Zákazník neuveden')) + '</b>' + note + '</span>' +
      '<span class="reference"><b>' + e(number || '—') + '</b>' + badge + '</span>' +
      '<span class="offerPlace" title="Místo realizace">' + e(place || '—') + '</span>' +
      '<span class="amount"><b>' + e(amount || '—') + '</b><small>' + e(insulation) + '</small></span>' +
      '<span class="offerPrice" title="' + (Number.isFinite(total) ? 'Cena včetně DPH' : 'Cena po doplnění kalkulace') + '"><b>' + e(price) + '</b></span>' +
      '<time class="offerDate' + (draft ? ' draftUpdated' : '') + '" datetime="' + e(validDate ? date : '') + '" title="' + e(whenTitle) + '">' + e(when) + '</time>';
  }
  function offerRow(r, record) {
    const id = e(record.id), saved = highlighted === record.id, linked = linkedOfferJob(record);
    const sync = window.purCloud?.quoteState(record.id);
    const warning = !evidenceEnabled || sync === 'saved' ? '' : '<small class="notSent">' +
      (sync === 'conflict' ? 'Rozdílné verze' : sync === 'pending' ? 'Čeká na uložení' : 'Uložení neověřeno') + '</small>';
    const collision = record.revisionConflict ? '<small class="revisionConflict" role="status" title="Souběžné verze – vyberte podklad nové verze v detailu nabídky.">Souběžné verze</small>' : '';
    const note = warning + collision + (linked ? '<small class="convertedNote" title="' + e(offerReference(linked, true)) + '">' + e(offerLinkNote(record, linked)) + '</small>' : '');
    return '<div class="offerRow quoteRow' + (saved ? ' justSaved' : '') + '" role="listitem">' +
      '<button class="offerFacts" data-act="ux-info-' + id + '" type="button" aria-label="Detail nabídky ' + e(r.offer) + ' · ' + e(revisionLabel(record)) + ' · ' + e(r.customer) + '">' +
      offerFactsHtml({ customer: r.customer, number: r.offer, place: r.place, amount: offerAmount(record), insulation: insul(record),
        total: r.total, date: r.issued, badge: '<span class="revisionTag">' + e(revisionLabel(record)) + '</span>', note }) + '</button>' +
      '<div class="offerTools">'+icon('next',16)+'</div></div>';
  }
  function draftRow(draft) {
    const { job, rates } = draft.state;
    const calculation = PURCalculator.calculate(job, rates);
    const quantity = calculation.ursa ? job.ursaArea : job.quantityMode === 'cycles' ? job.cycleCount : job.quantityMode === 'volume' ? job.netVolume : job.area;
    const unit = calculation.ursa || !['cycles', 'volume'].includes(job.quantityMode) ? 'm²' : job.quantityMode === 'cycles' ? 'cyklů' : 'm³';
    const amount = Number.isFinite(quantity) && quantity > 0 ? n(quantity, 3) + ' ' + unit : '—';
    const insulation = (calculation.ursa ? 'URSA' : 'PUR') + (Number.isFinite(calculation.t) && calculation.t > 0 ? ' · ' + n(calculation.t) + ' mm' : '');
    return '<div class="draftRow" role="listitem"><div class="offerFacts draftFacts">' +
      offerFactsHtml({ customer: job.customer, number: job.number, place: job.address, amount, insulation,
        total: calculation.errors.length ? null : calculation.total, date: draft.updatedAt, draft: true,
        badge: '<span class="state draft">Koncept</span>' }) + '</div><div class="offerTools">' +
      offerAction('draft-open-' + e(draft.id), 'Pokračovat', 'secondary small', '', 'Pokračovat v konceptu · ' + (job.customer || job.number || 'Nová nabídka')) + '</div></div>';
  }
  function selectedVersion(id) {
    const item = PURStorage.readArchive(storage).find(x => x.id === id);
    if (!item) throw Error('Tato nabídka už v seznamu není.');
    return item;
  }
  async function offerDetails(id) {
    const item = selectedVersion(id), { job } = item.state, linked = linkedOfferJob(item);
    const revisions = savedOffers.filter(record => seriesOf(record) === seriesOf(item))
      .sort((a, b) => (b.revision || 1) - (a.revision || 1) || String(b.savedAt).localeCompare(String(a.savedAt)));
    const history = '<details class="offerRevisionHistory"><summary>Historie verzí (' + revisions.length + ')</summary><div class="revisionList">' +
      revisions.map(record => '<div class="revisionEntry' + (record.id === item.id ? ' current' : '') + '"><div><strong>' + e(revisionLabel(record)) + '</strong> · ' + e(day(record.state.job.date)) + '<small>' + e(cash(record.quote.total)) + ' včetně DPH' + (record.revisionConflict ? ' · souběžná verze' : '') + '</small></div><div class="orderActions">' +
        btn('ux-info-' + e(record.id), record.id === item.id ? 'Otevřená verze' : 'Zobrazit', 'link small') + btn('ux-saved-pdf-' + e(record.id), 'PDF', 'secondary small', 'file') + '</div></div>').join('') + '</div></details>';
    dialog('Nabídka ' + e(job.number || 'bez čísla') + ' · ' + e(revisionLabel(item)), '' +
      (item.revisionConflict ? '<p class="failure">Souběžné verze mají stejné pořadí. Tato verze má identifikátor ' + e(item.id) + '. Pro novou verzi použijte vybraný podklad.</p>' : '') +
      (linked && linked.archiveId !== item.id ? '<p class="sub">Smlouva zakázky ' + e(linked.reference) + ' vychází z přijaté nabídky ' + e(offerReference(linked, true)) + '. Zobrazená verze její přijaté údaje nemění.</p>' : '') +
      '<div class="offerDetailTools">' + btn('quote-revise-' + e(id), 'Vytvořit novou verzi', 'forest', 'edit') +
      btn('ux-saved-pdf-' + e(id), 'Stáhnout PDF', 'secondary', 'file') +
      (linked ? linkedJobButton(item, 'secondary') : btn('quote-accept-' + e(id), 'Vytvořit smlouvu', 'secondary', 'document')) + '</div>' +
      (document.getElementById('purMailNav')?'<p><a class="button secondary" href="/mail-client?offerId='+encodeURIComponent(item.id)+'">Odeslat e-mailem</a></p>':'') +
      '<div id="issuedOfferPreview" class="purIssuedOfferPreview" role="status">Načítám dokument…</div>' +
      '<details><summary>Další možnosti</summary>'+btn('quote-duplicate-' + e(id), 'Duplikovat pro nového zákazníka', 'secondary')+history+
      (!linked ? '<div class="offerDanger">' + btn('ux-remove-' + e(id), 'Odstranit tuto verzi z evidence', 'link small danger') + '</div>' : '')+'</details>');
    const target=by('issuedOfferPreview');
    try {
      const file=await issuedOfferFile(item);
      if(!target?.isConnected||!sheet.open)return;
      if(casePreviewUrl)URL.revokeObjectURL(casePreviewUrl);
      casePreviewUrl=URL.createObjectURL(file);
      target.textContent='';
      const frame=document.createElement('iframe');frame.title='Nabídka PDF';frame.src=casePreviewUrl;target.append(frame);
      const link=document.createElement('a');link.href=casePreviewUrl;link.target='_blank';link.rel='noopener noreferrer';link.textContent='Otevřít PDF v samostatném okně';target.append(link);
      if(!item.pdf)target.insertAdjacentHTML('afterbegin','<p class="sub">Náhled z uložené kalkulace; původní PDF nebylo archivováno.</p>');
    }catch(err){if(target?.isConnected)target.textContent=err.message;}

  }
  function offerRegisterRows(words) {
    const filter = by('offerFilter')?.value || offerFilter;
    offerFilter = filter;
    const allRecords = savedOffers;
    const newest = new Map();
    for (const record of allRecords) newest.set(seriesOf(record), Math.max(newest.get(seriesOf(record)) || 0, record.revision || 1));
    const matches = text => words.every(word => fold(text).includes(word));
    let records = allRecords.filter(record => filter === 'all' || filter === 'converted' ? true : (record.revision || 1) === newest.get(seriesOf(record)));
    if (filter === 'converted') records = records.filter(record => linkedOfferJob(record));
    if (filter === 'drafts') records = [];
    const visible = records.filter(record => matches(join([record.state.job.customer, record.state.job.address, record.state.job.number, insul(record), revisionLabel(record), linkedOfferJob(record)?.reference])));
    const drafts = (PURStorage.listDrafts?.(storage) || []).filter(draft => !PURStorage.isIssuedDraft?.(draft, allRecords));
    const shownDrafts = ['latest', 'drafts'].includes(filter) ? drafts.filter(draft => matches(join([draft.state.job.customer, draft.state.job.address, draft.state.job.number, 'Koncept']))) : [];
    const entries = [
      ...shownDrafts.map(draft => ({ id: draft.id, updatedAt: draft.updatedAt, html: draftRow(draft) })),
      ...visible.map(record => ({ id: record.id, updatedAt: record.savedAt || record.state.job.date,
        html: offerRow({ id: record.id, customer: record.state.job.customer, place: record.state.job.address, offer: record.state.job.number, issued: record.state.job.date, total: record.quote.total }, record) })),
    ].sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || a.id.localeCompare(b.id));
    const empty = records.length || drafts.length ? 'Zadanému hledání nic neodpovídá.' : 'Zatím tu nejsou žádné nabídky. Začněte tlačítkem Nová nabídka.';
    by('entries').innerHTML = entries.map(entry => entry.html).join('') || '<p class="empty">' + empty + '</p>';
    const count = entries.length;
    by('entryCount').textContent = count + (count === 1 ? ' záznam' : count >= 2 && count <= 4 ? ' záznamy' : ' záznamů');
    if (by('offerExport')) by('offerExport').hidden = !allRecords.length;
  }
  async function issuedOfferFile(item) {
    if (item.pdf) return PURWorkspaceSync.getQuotePdf(item);
    const snapshot=PURStorage.normalize(item.state,DEFAULT,{snapshot:true});
    const calc=PURCalculator.calculate(snapshot.job,snapshot.rates);
    const model=PUROffers.createOffer(snapshot.job,snapshot.rates,calc,PURCalculator.compareVariants(snapshot.job,snapshot.rates));
    if(calc.errors.length || model.totals.total!==item.quote.total || model.totals.price!==item.quote.price) throw Error('Cena při přepočtu nesouhlasí s uloženou nabídkou.');
    const pdf={model,number:model.number};
    await buildPdfFile(pdf,()=>true);
    return pdf.file;
  }
  async function offerDownload(id) { downloadOfferPdf(await issuedOfferFile(selectedVersion(id))); }
  function jobRows() {
    if (!by('entries')) return;
    filters = { query: by('find').value, phase: by('filterPhase')?.value || '' };
    if (offerView) offerFilter = by('offerFilter')?.value || offerFilter;
    remember();
    const words = fold(filters.query).split(/\s+/).filter(Boolean);
    if (offerView) return offerRegisterRows(words);
    const rows = PUROrders.registerRows(data.cases, summaries, savedOffers).filter(r=>offerView ? !r.phase : !!r.phase);
    const indexed=new Map(savedOffers.map(item=>[item.id,item]));
    let count = 0;
    by('entries').innerHTML = rows.map((r) => {
      const offer = !r.phase;
      const name = offer ? states.offer : stateName(r);
      const sync = r.sync;
      if (filters.phase === 'pending' ? !sync.pending : filters.phase && states[filters.phase] !== name) return '';
      const when = offer ? day(r.issued) : r.visit.from ? visitText(r.visit) : '';
      const text = fold(join([r.customer, r.reference, r.place, r.offer, r.contract, r.supplier,
        r.visit?.from, r.visit?.to, when, name, sync.text,offer ? insul(indexed.get(r.id)) : '']));
      if (!words.every(word => text.includes(word))) return '';
      count++;
      if(offer)return offerRow(r,indexed.get(r.id));
      const open = sync.remote ? 'evidence-open-' : 'office-';
      const secondary = sync.conflict ? btn('evidence-open-' + e(r.id), 'Firemní verze', 'link small') : '';
      return `<div class="caseRow">
        <button type="button" class="entry registerEntry" data-act="${open}${e(r.id)}">
          <span><b>${e(r.customer || r.place || 'Bez jména')}</b><small>${e(r.place)}</small></span>
          <span><b>${e(r.reference)}</b><small>${e(r.contract)}</small></span>
          <span class="casePrice">${e(cash(r.total))}<small>včetně DPH</small>${r.balance!=null?'<small>Zbývá: '+e(cash(r.balance/100))+'</small>':''}</span>
          <span class="caseState"><span class="state ${PUROrders.stateStyle(r)}">${e(name)}</span>${r.commercial?'<small class="commercialBadge '+r.commercial.style+'">'+e(r.commercial.text)+'</small>':''}${when?'<small>'+e(when)+'</small>':''}
          ${evidenceEnabled&&sync.text!=='Ve firemní evidenci'?'<small class="'+(sync.pending?'notSent':'')+'">'+e(sync.text)+'</small>':''}</span>
          ${icon('next',16)}
        </button>${secondary}</div>`;
    }).join('') || '<p class="empty">' + (rows.length ? 'Zadanému hledání nic neodpovídá.' :
      registerLoading === by('entries') ? 'Načítám firemní evidenci…' :
      offerView ? 'Zatím tu nejsou žádné uložené nabídky.' : 'Zakázka vznikne po vytvoření smlouvy z nabídky.') + '</p>';
    by('entryCount').textContent = count + ' / ' + rows.length;
    if(by('offerExport'))by('offerExport').hidden=!rows.length;
  }
  function loadRegister({ refreshWorkspace = false } = {}) {
    const target = by('entries');
    if (window.purCloud && (refreshWorkspace || performance.now() - lastWorkspaceRefresh >= 30000)) {
      lastWorkspaceRefresh = performance.now();
      window.purCloud.flush();
    }
    let warning = '';
    try { savedOffers = PURStorage.readArchive(storage); }
    catch { savedOffers = []; warning = 'Uložené nabídky nelze načíst. Původní data zůstala zachována.'; }
    registerLoading = evidenceEnabled ? target : null;
    jobRows();
    const showWarning = (message) => {
      if (!message) return;
      by('problem').hidden = false;
      by('problem').textContent = message;
    };
    showWarning(warning);
    if (!evidenceEnabled) return;
    status('Ověřuji firemní evidenci…', false, 'pending');
    const stillVisible = () => !host.hidden && target === by('entries');
    void (async () => {
      try {
        const { items } = await readEvidenceIndex({fresh:refreshWorkspace});
        if (!stillVisible()) return;
        summaries = items;
        status('Firemní evidence načtena');
      } catch (err) {
        if (!stillVisible()) return;
        summaries = null;
        showWarning(join([warning, err.message, 'Zobrazuji místní záznamy.']));
        status('Nepodařilo se ověřit firemní verze.', true);
      } finally {
        if (registerLoading === target) registerLoading = null;
        if (stillVisible()) jobRows();
      }
    })().catch(report);
  }
  function calendarJob(c, date, monthly) {
    const v = visit(c);
    const time = date === v.from ? v.time : 'Pokračování';
    const place = c.s.client.worksite || c.s.client.name;
    const scope = c.model?.scope || c.s.areaInfo;
    const area = scope?.area || (c.s.u === 'm²' ? c.s.qty : 0);
    const areaLabel = area > 0
      ? (scope?.estimatedArea || c.s.u !== 'm²' ? '≈ ' : '') + n(area) + '\u00a0m²'
      : '';
    const amount = c.s.u === 'cyklů' ? qty(c.s) : areaLabel || qty(c.s);
    const type = c.s.type === 'URSA' ? 'Foukaná URSA' : 'PUR pěna';
    const crew = visitTeam(c);
    const dateText = shortDate.format(dateAt(date));
    const mobileDate = monthly
      ? `<time class="calendarMobileDate" datetime="${date}">${e(weekday.format(dateAt(date)) + ' ' + dateText)}</time>`
      : '';
    const arrival = time ? `<span class="calendarTime">${e(time)}</span>` : '';
    const title = join([dateText, time, place, amount, amount === areaLabel ? '' : areaLabel, type,
      scope?.construction, c.s.client.name, crew, stateName(c)]);
    return `<button type="button" class="calendarJob ${PUROrders.stateStyle(c)}${c.phase === 4 ? ' completed' : ''}" data-act="${workerCalendar ? 'open-' : 'office-'}${e(c.id)}" title="${e(title)}" aria-label="${e(title)}">
      ${mobileDate || arrival ? `<small class="calendarWhen">${mobileDate}${arrival}</small>` : ''}
      <b class="calendarPlace">${e(place)}</b>
      <small class="calendarSpecs">${e(join([amount, type]))}</small>
      ${monthly ? '' : '<small>' + e(join([c.s.client.name, crew])) + '</small>'}
      ${!monthly && c.phase === 4 ? '<small>' + e(stateName(c)) + '</small>' : ''}
    </button>`;
  }
  function calendarDates() {
    calendarDate ??= localDate();
    const monthly = showMonth();
    const monthStart = firstDayOfMonth(calendarDate);
    const monthEnd = offsetDate(offsetMonth(monthStart, 1), -1);
    const first = firstDayOfWeek(monthly ? monthStart : calendarDate);
    const last = offsetDate(monthly ? firstDayOfWeek(monthEnd) : first, 6);
    return { monthly, monthStart, monthEnd, first, last };
  }
  function renderCalendar() {
    const today = localDate();
    const { monthly, monthStart, monthEnd, first, last } = calendarDates();
    const numberOfDays = (dateAt(last) - dateAt(first)) / 86400000 + 1;
    const dates = Array.from({ length: numberOfDays }, (_, index) => offsetDate(first, index));
    const jobs = new Map(data.cases.map((job) => [job.id, job]));
    for (const [id, { record, version }] of calendarEvidence) {
      const local = jobs.get(id);
      if (!local || (local.version === local.evidence?.localVersion && version > local.evidence.version))
        jobs.set(id, record);
    }
    const scheduled = [...jobs.values()].filter(isScheduled).sort((a, b) =>
      (visit(a).time || '24:00').localeCompare(visit(b).time || '24:00') ||
      a.s.client.name.localeCompare(b.s.client.name, 'cs')
    );
    const startYear = first.slice(0, 4);
    const endYear = last.slice(0, 4);
    by('periodLabel').textContent = monthly ? monthDate.format(dateAt(monthStart)) :
      shortDate.format(dateAt(first)) + (startYear === endYear ? '' : ' ' + startYear) +
      ' – ' + shortDate.format(dateAt(last)) + ' ' + endYear;
    by('calendarMonthBtn').setAttribute('aria-pressed', String(monthly));
    by('calendarWeekBtn').setAttribute('aria-pressed', String(!monthly));
    by('previousPeriod').setAttribute('aria-label', monthly ? 'Předchozí měsíc' : 'Předchozí týden');
    by('nextPeriod').setAttribute('aria-label', monthly ? 'Další měsíc' : 'Další týden');
    const headings = by('calendarWeekdays');
    headings.hidden = !monthly;
    headings.innerHTML = monthly ? dates.slice(0, 7)
      .map((date) => '<span>' + e(weekday.format(dateAt(date))) + '</span>').join('') : '';
    const calendar = by('calendarDays');
    calendar.classList.toggle('calendarMonth', monthly);
    const days = dates.map((date) => {
      const outside = monthly && (date < monthStart || date > monthEnd);
      const entries = outside ? [] : scheduled.filter((c) => {
        const v = visit(c);
        return v.from <= date && date <= (v.to || v.from);
      });
      const dateText = shortDate.format(dateAt(date));
      const dayHeading = `<span>${weekday.format(dateAt(date))}</span><time datetime="${date}" aria-label="${dateText}">${monthly ? Number(date.slice(-2)) + '.' : dateText}</time>`;
      const book = !workerCalendar && !outside
        ? `<button type="button" class="calendarBooking" data-act="book-${date}" aria-label="Naplánovat výjezd na ${day(date)}" aria-pressed="${by('start')?.value === date}">${dayHeading}<span class="calendarPlus" aria-hidden="true">+</span></button>`
        : dayHeading;
      return `<section class="calendarDay${outside ? ' outsideMonth' : ''}" aria-labelledby="day-${date}">
        <h3 id="day-${date}" ${date === today ? 'aria-current="date"' : ''}>${book}</h3>
        <div class="calendarEvents">${entries.map((c) => calendarJob(c, date, monthly)).join('') ||
          (monthly ? '' : '<span class="calendarFree">—</span>')}</div>
      </section>`;
    });
    calendar.innerHTML = monthly ? Array.from({ length: days.length / 7 }, (_, week) =>
      `<div class="calendarWeek">${days.slice(week * 7, week * 7 + 7).join('')}</div>`
    ).join('') : days.join('');
  }
  let calendarRead = 0;
  function refreshCalendar() {
    if (!fieldId) renderCalendar();
    remember();
    if (!evidenceEnabled) return;
    const target = by('calendarDays');
    const request = ++calendarRead;
    const current = () => !host.hidden && by('calendarDays') === target && request === calendarRead;
    const update = loadCalendar(current);
    // Staff still wait for the server to confirm which assignments are visible.
    if (fieldId) return update;
    void update.catch(err => { if (current()) report(err); });
  }
  async function loadCalendar(current) {
    const { monthly, monthStart, monthEnd, first, last } = calendarDates();
    const { items } = await (fieldId ? evidenceJson('') : readEvidenceIndex({fresh:false}));
    if (!current()) return;
    if (fieldId) {
      const allowed = new Set(items.map(item => item.id));
      data.cases = data.cases.filter(c => allowed.has(c.id));
    }
    const start = monthly ? monthStart : first;
    const end = monthly ? monthEnd : last;
    const locals = new Map(data.cases.map((job) => [job.id, job]));
    const overlaps = (term) => term.from && term.from <= end && (term.to || term.from) >= start;
    const pending = items.filter((item) => {
      const local = locals.get(item.id);
      if (local && (local.version !== local.evidence?.localVersion || local.evidence.version >= item.version))
        return false;
      return (local && isScheduled(local) && overlaps(visit(local))) ||
        (!item.cancelled && item.phase >= 2 && overlaps(item));
    });
    const found = await Promise.all(pending.map(async (item) => {
      const cached = calendarEvidence.get(item.id);
      return cached?.version === item.version ? cached : evidenceJson(evidenceRecordPath(item.id));
    }));
    if (!current()) return;
    calendarEvidence.clear();
    for (const entry of found) calendarEvidence.set(entry.record.id, entry);
    renderCalendar();
    status('Firemní kalendář načten');
  }
  async function listCases() {
    await flushed();
    await refresh();
    if (clientView()) return;
    close();
    const returnContext=closeDetailWindow();
    releasePhotoUrls();
    openHost();
    remember();
    setNavigation();
    const unscheduled = data.cases.filter((c) => !c.cancelled && c.phase < 4 && !isScheduled(c));
    delete by('stage').dataset.jobRecord;
    delete by('stage').dataset.jobPhase;
    by('stage').toggleAttribute('data-offers',offerView);
    by('stage').innerHTML =
      `<div class="titlebar orderHeading"><h1 id="pageHeading" tabindex="-1">${workerCalendar?'Kalendář realizací':offerView?'Nabídky':'Zakázky'}</h1>
      ${offerView ? btn('new-offer', '+ Nová nabídka', 'forest') : ''}
      ${workerCalendar||offerView?'':`<div class="orderActions">
      <div class="calendarModes" role="group" aria-label="Zobrazení zakázek">
      <button class="button small" type="button" data-act="all-jobs" aria-pressed="${showAllJobs}">Seznam</button>
      <button class="button small" type="button" data-act="list" aria-pressed="${!showAllJobs}">Kalendář</button></div>
      ${!showAllJobs && !protectedView ? btn('worker-calendar','Náhled aplikátora','link') : ''}</div>`}</div>
      <div id="problem" role="alert" class="failure" tabindex="-1" hidden></div>
      ${!fieldId&&!workerCalendar&&!offerView&&showAllJobs?managementView():''}
      ${showAllJobs ? `<section class="card register"><div class="cardhead registerTools">
      <input id="find" aria-label="Hledat ${offerView?'nabídku':'zakázku'}" type="search" value="${e(filters.query)}" placeholder="Zákazník, číslo nebo místo">
      ${offerView ? '<select id="offerFilter" aria-label="Zobrazení nabídek"><option value="latest">Koncepty a poslední verze</option><option value="drafts">Jen koncepty</option><option value="all">Všechny vydané verze</option><option value="converted">Propojené se zakázkou</option></select>' : `<select id="filterPhase" aria-label="Stav zakázky">
      <option value="">Všechny stavy</option>${Object.entries(states).filter(([id])=>id!=='offer').map(([id,label])=>'<option value="'+id+'">'+label+'</option>').join('')}
      ${evidenceEnabled?'<option value="pending">Čeká na uložení</option>':''}</select>`}
      <span id="entryCount" role="status"></span>${evidenceEnabled?btn('refresh-register','Obnovit','secondary small'):''}
      </div><div id="entries"${offerView ? ' class="offerEntries" role="list" aria-label="Koncepty a vydané nabídky"' : ''}></div></section>
      ${offerView?'<div id="offerExport">'+btn('ux-csv','Export nabídek pro Excel','link small','file')+'</div>':''}` :
`<div class="calendarWorkspace"><section class="card calendar"><div class="calendarBar">
 <div class="orderActions"><button type="button" class="button secondary small" id="previousPeriod" data-act="previous-period">‹</button>
 <h2 id="periodLabel" aria-live="polite"></h2><button type="button" class="button secondary small" id="nextPeriod" data-act="next-period">›</button></div>
 <div class="orderActions">${btn('calendar-today', 'Dnes', 'secondary small')}
 <div class="calendarModes" role="group" aria-label="Zobrazení kalendáře">
 <button type="button" class="button small" id="calendarMonthBtn" data-act="calendar-month">Měsíc</button>
 <button type="button" class="button small" id="calendarWeekBtn" data-act="calendar-week">Týden</button></div></div>
 </div><div class="calendarWeekdays" id="calendarWeekdays"></div><div class="calendarDays" id="calendarDays"></div></section>
 ${workerCalendar ? '' : '<aside id="visitPlanner" class="card visitPlanner" aria-labelledby="planHeading" hidden></aside>'}</div>
 ${!workerCalendar && unscheduled.length ? `<details class="card history orderExtras"><summary>Bez termínu (${unscheduled.length})</summary><div class="pad stack">${unscheduled.map(jobButton).join('')}</div></details>` : ''}`}`;
    status(evidenceEnabled ? 'Ověřuji firemní evidenci…' : 'Místní přehled načten', false, evidenceEnabled ? 'pending' : 'saved');
    if (showAllJobs) {
      if(by('filterPhase')){by('filterPhase').value=filters.phase;by('filterPhase').onchange=jobRows;}
      if(by('offerFilter')){by('offerFilter').value=offerFilter;by('offerFilter').onchange=jobRows;}
      by('find').oninput=jobRows;
      loadRegister();
    } else {
      await refreshCalendar();
    }
    window.scrollTo(0,returnContext?.scroll||0);
    const previous=returnContext?.focus&&[...by('stage').querySelectorAll('[data-act]')].find(el=>el.dataset.act===returnContext.focus);
    (previous||by('pageHeading')).focus({preventScroll:true});
  }

  const evidencePath = '/api/evidence';
  async function evidenceRequest(path = '', options) {
    backupContext?.assertCurrent();
    if (backupContext?.localOnly) throw Error('Obnovená kopie je místní a neodesílá data do firmy.');
    let response;
    try {
      response = await fetch(evidencePath + path, {
        ...options,
        headers: { ...options?.headers, 'X-PUR-Context': fieldId || 'office' },
        cache: 'no-store',
        credentials: 'same-origin',
      });
    } catch {
      throw Error('Připojení k firemní evidenci se přerušilo. Zkuste akci znovu.');
    }
    if (response.status === 401) throw Error('Přihlášení vypršelo. Znovu se přihlaste a akci zopakujte.');
    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw Object.assign(Error(error.message || 'Firemní evidence je dočasně nedostupná.'), { code: error.error, status: response.status });
    }
    return response;
  }
  const evidenceJson = async (path, options) => (await evidenceRequest(path, options)).json();
  let evidenceIndexRequest, evidenceIndexCache, evidenceIndexAt=0;
  function invalidateEvidenceIndex(){ evidenceIndexCache=undefined; evidenceIndexRequest=undefined; evidenceIndexAt=0; }
  function readEvidenceIndex({fresh=true}={}) {
    if(!fresh && evidenceIndexCache && performance.now()-evidenceIndexAt<15000) return Promise.resolve(evidenceIndexCache);
    if(evidenceIndexRequest) return evidenceIndexRequest;
    const pending=evidenceJson('').then(result=>{if(evidenceIndexRequest===pending){evidenceIndexCache=result;evidenceIndexAt=performance.now();}return result;}).finally(()=>{if(evidenceIndexRequest===pending)evidenceIndexRequest=undefined;});
    return evidenceIndexRequest=pending;
  }
  async function ensureUnconverted(id) {
    if (!evidenceEnabled) return;
    const result = await readEvidenceIndex();
    if (result.items.some(item => item.archiveId === id))
      throw Error('Tato nabídka už má smlouvu. Najdete ji v Zakázkách.');
  }
  async function ensureOfferUnsent(id) {
    if (!evidenceEnabled) return;
    const response = await fetch('/api/mail/compose/offer-status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offerId: id }),
    });
    if (!response.ok) throw Error('Stav odeslání se nepodařilo ověřit. Nabídka zůstala zachována.');
    const { status } = await response.json();
    if (status !== 'draft') throw Error('Odeslanou nabídku ani nabídku s nejistým stavem odeslání nelze smazat.');
  }
  const evidenceRecordPath = (id) => '/' + encodeURIComponent(id);
  const evidenceFilePath = (id, fileId) => evidenceRecordPath(id) + '/files/' + encodeURIComponent(fileId);

  // Debounce edits, serialize uploads of the same job and keep the original
  // optimistic revision even when two devices change the job simultaneously.
  const scheduledWrites = new Map(), writes = new Map(), pendingUploads = new Map();
  const pausedWrites = new Set();
  let backupPauses = 0;
  window.purOrders = {
    get backupRepository() { return db; },
    async prepareBackup({ requireSaved = false } = {}) {
      backupContext?.assertCurrent();
      if (working) throw Error('Počkejte na dokončení právě probíhající akce zakázky.');
      backupPauses++;
      const controls = [...root.querySelectorAll('button,input,textarea,select')].filter(element => !element.disabled);
      controls.forEach(element => { element.disabled = true; });
      for (const [id, timer] of scheduledWrites) { clearTimeout(timer); pausedWrites.add(id); }
      scheduledWrites.clear();
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        controls.forEach(element => { if (element.isConnected) element.disabled = false; });
        backupPauses--;
        if (backupPauses) return;
        try { backupContext?.assertCurrent(); } catch { pausedWrites.clear(); return; }
        const pending = [...pausedWrites]; pausedWrites.clear();
        for (const id of pending) queueJob(id);
      };
      try {
        await chain;
        await Promise.allSettled([...writes.values()]);
        backupContext?.assertCurrent();
        if (requireSaved && saveError) throw saveError;
        const currentRecord = rec ? structuredClone(rec) : null, captured = JSON.stringify(currentRecord);
        return { repository: db, currentRecord, unchanged: () => JSON.stringify(rec || null) === captured, release };
      } catch (error) { release(); throw error; }
    },
    hasUnsavedLocal: () => localWrites > 0 || !!saveError || inkReady ||
      [...root.querySelectorAll('input[type=file]')].some(input => input.files?.length),
    hasPending: () => window.purOrders.hasUnsavedLocal() || writes.size > 0 || scheduledWrites.size > 0 ||
      [...jobSaveStates.values()].some(value => ['pending', 'error', 'conflict'].includes(value.state)) ||
      (evidenceEnabled && data.cases.some(job => job.evidence?.localVersion !== job.version)),
  };
  function queueJob(id, delay = 1400) {
    if (!evidenceEnabled) return;
    try { backupContext?.assertCurrent(); } catch { return; }
    if (backupPauses) { pausedWrites.add(id); return; }
    clearTimeout(scheduledWrites.get(id));
    scheduledWrites.set(id, setTimeout(() => {
      saveEvidence(id).catch(error => {
        jobStatus(id, error.code === 'CONFLICT' ? 'conflict' : 'error', 'Uloženo jen v tomto zařízení. ' + error.message);
        if (rec?.id === id && by('retryJob')) by('retryJob').hidden = false;
      });
    }, delay));
  }
  async function retryLocalJobs() {
    if (!evidenceEnabled || backupPauses) return;
    backupContext?.assertCurrent();
    const jobs = await db.all();
    for (const job of jobs) {
      if (job.evidence?.localVersion !== job.version && !writes.has(job.id) && !scheduledWrites.has(job.id)) {
        try { await saveEvidence(job.id); }
        catch (error) { jobStatus(job.id, 'error', 'Uloženo jen v tomto zařízení. ' + error.message); }
      }
    }
  }
  function saveEvidence(id = rec.id) {
    backupContext?.assertCurrent();
    if (backupPauses) { pausedWrites.add(id); return Promise.resolve(); }
    clearTimeout(scheduledWrites.get(id));
    scheduledWrites.delete(id);
    const previous = writes.get(id) || Promise.resolve();
    const next = previous.catch(() => {}).then(() => uploadJob(id)).finally(() => {
      if (writes.get(id) === next) writes.delete(id);
    });
    writes.set(id, next);
    return next;
  }
  async function uploadJob(id) {
    backupContext?.assertCurrent();
    const stored = await db.get(id);
    if (!stored) throw Error('Zakázku se nepodařilo načíst z prohlížeče.');
    const { evidence, ...latestRecord } = stored;
    const pendingUpload = pendingUploads.get(id);
    const record = pendingUpload?.record || latestRecord;
    if (evidence?.localVersion === record.version) {
      jobStatus(id, 'saved', 'Uloženo ve firmě');
      return;
    }
    const expectedVersion = pendingUpload?.expectedVersion ?? (evidence?.version || 0);
    const encoded = new TextEncoder().encode(JSON.stringify({ expectedVersion, record }));
    if (encoded.length > 5 * 1024 * 1024) throw Error('Záznam zakázky překročil limit 5 MiB.');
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
      jobStatus(id, 'pending', 'Ukládám přílohy ve firmě…');
      await evidenceRequest(evidenceFilePath(record.id, meta.id), {
        method: 'POST',
        headers: { 'Content-Type': type },
        body: file.blob,
      });
    }
    jobStatus(id, 'pending', 'Ukládám zakázku ve firmě…');
    pendingUploads.set(id, { record, expectedVersion });
    const send = () => evidenceJson(evidenceRecordPath(record.id), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ record, expectedVersion, requestId }),
    });
    let result;
    try { result = await send(); }
    catch (error) {
      if (!error.status || error.status >= 500) {
        try { result = await send(); } catch (retryError) { error = retryError; }
      }
      if (!result) {
        if (error.code !== 'CONFLICT') throw error;
        const remote = await evidenceJson(evidenceRecordPath(id));
        // A lost acknowledgement is not a conflict if the entire record matches.
        const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
        if (canonical(remote.record) !== canonical(record)) {
          throw Object.assign(Error('Firemní verze se liší. Místní změny jsou zachovány; před dalším zápisem porovnejte obě verze.'), { code: 'CONFLICT' });
        }
        result = remote;
      }
    }
    if (!Number.isSafeInteger(result.version) || result.version <= expectedVersion) throw Error('Neplatné potvrzení verze zakázky.');
    const archived = await db.markArchived(record.id, {
      version: result.version,
      localVersion: record.version,
      documents: record.documents.map((doc) => doc.id),
    });
    pendingUploads.delete(id);
    if (rec?.id === id) {
      rec.evidence = archived;
      if (by('evidenceState')) by('evidenceState').textContent = evidenceState();
      if (by('retryJob')) by('retryJob').hidden = true;
    }
    const local = data.cases.find(job => job.id === id);
    invalidateEvidenceIndex();
    if (local) local.evidence = archived;
    if (by('entries') && !host.hidden) {
      if (summaries) summaries = [...summaries.filter(c => c.id !== id), { id, version: archived.version }];
      jobRows();
    }
    const current = await db.get(id);
    const pending = current?.version > archived.localVersion;
    if (pending) queueJob(id);
    jobStatus(id, pending ? 'pending' : 'saved', pending ? 'Další změny čekají na uložení' : 'Uloženo ve firmě');
  }
  async function publishChanges() {
    if (!evidenceEnabled) return '';
    try {
      await saveEvidence();
      return '';
    } catch (error) {
      jobStatus(rec.id, 'error', 'Uloženo jen v tomto zařízení. ' + error.message);
      return error.message || 'Připojení k firemní evidenci selhalo.';
    }
  }

  function evidenceState() {
    if (!rec.evidence) return 'Změny se zatím ukládají do tohoto prohlížeče.';
    const revision = 'Verze ' + rec.evidence.version + ' ve firemní evidenci.';
    return rec.evidence.localVersion === rec.version
      ? revision
      : revision + ' Místní změny čekají na uložení.';
  }

  let comparedVersions=null;
  async function compareJobVersions(id){
    if(!office||fieldId||!evidenceEnabled)return;
    await flushed();const local=await db.get(id),remote=await evidenceJson(evidenceRecordPath(id));
    if(!local||!remote.record||remote.record.id!==id)throw Error('Obě verze se nepodařilo ověřit.');
    comparedVersions={id,local,remote};evidencePreview=remote.record;
    const differences=PUROrders.compareVersions(local,remote.record),fmt=v=>v===undefined?'—':typeof v==='string'?v:JSON.stringify(v,null,2);
    const rows=differences.slice(0,250).map(x=>'<tr><th scope="row">'+e(x.path)+'</th><td><pre>'+e(fmt(x.local))+'</pre></td><td><pre>'+e(fmt(x.remote))+'</pre></td></tr>').join('');
    dialog('Porovnání verzí zakázky','<p class="failure">Žádná verze nebyla přepsána. Před ručním sjednocením zálohujte celou aplikaci včetně souborů.</p><p>Místní revize '+e(local.version)+' · firemní revize '+e(remote.version)+' · rozdílů '+differences.length+'</p><div class="purInlineActions">'+btn('conflict-export','Stáhnout obě verze (JSON)','secondary')+btn('conflict-refresh','Obnovit porovnání','secondary')+'</div><p class="sub">JSON obsahuje údaje a seznam příloh, nikoli binární soubory. Platby, vícepráce a dokumenty se neslučují automaticky.</p><div class="purConflictTable"><table><thead><tr><th>Položka</th><th>Místní</th><th>Firemní</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+(differences.length>250?'<p>Další rozdíly jsou v exportu.</p>':'')+'<h3>Dokumenty firemní verze</h3><div class="docs">'+remote.record.documents.map(doc=>btn('evidence-file-'+doc.id,e(doc.name),'link','file')).join('')+'</div>');
    sheet.classList.add('purCompareSheet');
  }
  function exportComparedVersions(){if(!comparedVersions)return;const v=comparedVersions;download({name:'PUR-konflikt-'+v.id+'.json',blob:new Blob([JSON.stringify({...v, differences:PUROrders.compareVersions(v.local,v.remote.record)},null,2)],{type:'application/json'})});}
  async function openEvidence(id, inOffice = true) {
    status('Načítám zakázku a přílohy…', false, 'pending');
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
          record.documents.filter((doc) => inOffice || fieldDocument(doc))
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

  const field = (key, label, type = 'text', opts = {}) => {
    const f = rec.form,
      attr = `id="${opts.id || 'f-' + key}" data-key="${key}" ${opts.required ? 'required' : ''} ${opts.disabled || rec.cancelled || (signedOff() && key !== 'actualCost') ? 'disabled' : ''} ${opts.placeholder ? `placeholder="${e(opts.placeholder)}"` : ''}`;
    const value = f[key] === '' ? opts.defaultValue ?? '' : f[key];
    const limit = type === 'area' ? 600 : 130;
    const inner =
      type === 'area'
        ? `<textarea ${attr} rows="2" maxlength="${limit}">${e(value)}</textarea>`
        : `<input ${attr} type="${type}" value="${e(value)}" maxlength="${limit}" ${type === 'number' ? 'inputmode="decimal" step="any" min="0"' : ''}>`;
    return `<label class="field ${opts.full ? 'fullcol' : ''}"><span>${e(label)}</span>${inner}</label>`;
  };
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
  function agreedScope() {
    const { s, form: f } = rec;
    const links = PUROrders.contactLinks(s.client, s.client.worksite);
    const contactActions = '<div class="contactActions">' +
      (links.map ? '<a class="button secondary small" href="' + e(links.map) + '" target="_blank" rel="noopener noreferrer">' + icon('map', 16) + 'Navigovat v Mapy.com</a>' : '') +
      (links.tel ? '<a class="button secondary small" href="' + e(links.tel) + '">' + icon('phone', 16) + 'Zavolat</a>' : '') + '</div>';
    const acceptedOffer = office ? `<div class="jobOffer orderActions">
      <div><small>Přijatá nabídka ${e(offerReference())}</small><b>${e(cash(s.totals.total))} včetně DPH</b></div>
      ${rec.documents.some((file) => file.kind === 'offer') ? '<div class="orderActions">' + btn('download-offer', 'Stáhnout nabídku (PDF)', 'secondary', 'file') + btn('email-offer', 'Připravit e-mail s nabídkou', 'link') + '</div>' : ''}
    </div>` : '';
    return card('Zadání zakázky', 'layer',
      `<dl class="jobFacts">
        <div><dt>Místo realizace</dt><dd>${e(s.client.worksite)}</dd>${s.client.contact ? '<dd>' + e(s.client.contact) + '</dd>' : ''}</div>
        <div><dt>Sjednaný rozsah</dt><dd>${e(join([qty(s), s.type === 'URSA' ? tech(s) : s.material]))}</dd><dd>${e(s.details)}</dd></div>
        <div><dt>Termín výjezdu</dt><dd>${e(isScheduled(rec) ? visitText(visit(rec)) : 'Bez termínu')}</dd>${visitTeam(rec) ? '<dd>' + e(visitTeam(rec)) + '</dd>' : ''}</div>
        ${f.extra && (!office || rec.phase > 1) ? '<div class="fullcol"><dt>Podmínky na místě</dt><dd>' + e(f.extra) + '</dd></div>' : ''}
      </dl>${contactActions}${acceptedOffer}`,
      office && rec.phase >= 2 && isScheduled(rec) && !rec.cancelled && !signedOff()
        ? btn('reschedule', 'Změnit termín v kalendáři', 'secondary', 'date')
        : ''
    );
  }
  const contractFile = () => rec.documents.findLast((file) => file.kind === 'contract') ||
    (rec.phase > 1 || rec.cancelled ? rec.documents.findLast((file) => file.kind === 'draft') : null);
  const signatureNeedsReview = () => {
    const review = rec.phase === 1 && PUROrders.signedContractReview(rec);
    return Boolean(review && !review.confirmed);
  };
  function updateSignatureStatus() {
    if (by('signedContractStatus')) by('signedContractStatus').hidden = !signatureNeedsReview();
  }
  function contractFinancialRows(t) {
    const amount = value => Number.isFinite(value) ? cash(value) : 'Neuvedeno v podkladu';
    const specialVat = ['Neplátce', 'Přenesení daňové povinnosti'].includes(t.vatMode);
    const vatLabel = t.vatMode ? 'DPH ' + t.vatMode
      : Number.isFinite(t.vatRate) ? 'DPH ' + n(t.vatRate * 100) + ' %' : 'DPH · režim neuveden';
    const rows = [
      ['Cena bez DPH', amount(t.price)],
      [vatLabel, amount(t.vat)],
      [specialVat ? 'Celkem k úhradě' : 'Celkem včetně DPH', amount(t.total)],
    ];
    if (t.advance != null) rows.push(
      [Number.isFinite(t.advancePercent) ? 'Záloha ' + n(t.advancePercent) + ' %' : 'Záloha · procento neuvedeno', amount(t.advance)],
      ['Doplatek po záloze', amount(t.balance)]
    );
    else rows.push(['Záloha', 'Není sjednána'], ['Doplatek', amount(t.balance ?? t.total)]);
    return rows;
  }
  const contractBank = () => typeof rec.model?.bank === 'string' ? rec.model.bank.trim() : '';
  function contractSummary() {
    const { s, form: f } = rec;
    const party = (label, person) => '<section class="contractParty"><h3>' + e(label) + '</h3><strong>' + e(person.name) + '</strong>' +
      (person.address ? '<p>' + e(person.address) + '</p>' : '') +
      (person.ico || person.dic ? '<p>' + e(join([person.ico && 'IČO ' + person.ico, person.dic && 'DIČ ' + person.dic])) + '</p>' : '') +
      (person.contact ? '<p class="contractContact">' + e(person.contact) + '</p>' : '') + '</section>';
    const offer = rec.documents.some(file => file.kind === 'offer')
      ? btn('download-offer', e(offerReference()), 'link small', 'file') : '<strong>' + e(offerReference()) + '</strong>';
    return '<div class="contractSummary" id="contractSummary"><div class="contractParties">' +
      party('Objednatel', { ...s.client, address: f.billing, contact: PURCustomerContact.contractContact(s.client) }) + party('Zhotovitel', s.supplier) + '</div>' +
      '<div class="contractSource">Smlouva <strong>' + e(f.no) + '</strong><span> · Přijatá nabídka ' + offer + ' ze dne ' + e(day(s.issued)) + '</span></div>' +
      '<p class="contractTerm">Datum přijetí nabídky: ' + e(day(rec.accepted)) + '</p>' +
      '<h3 class="contractSectionTitle">Cena díla a platební podmínky</h3><dl class="contractTotals" aria-label="Cena a platby podle přijaté nabídky">' + contractFinancialRows(s.totals)
        .map(([label, value], index) => '<div' + (index === 2 ? ' class="contractGrandTotal"' : '') + '><dt>' + e(label) + '</dt><dd>' + e(value) + '</dd></div>').join('') + '</dl>' +
      (contractBank() ? '<p class="contractTerm"><strong>Bankovní spojení:</strong> ' + e(contractBank()) + '</p>' : '') +
      (f.contractTerm.trim() ? '<p class="contractTerm"><strong>Sjednaná lhůta:</strong> ' + e(f.contractTerm.trim()) + '</p>' : '') + '</div>';
  }
  function contractA4Body() {
    const d = documentInfo('contract');
    return `<div id="contractA4Body" class="contractA4Body"><header class="contractA4Header"><img class="contractBrandLogo" src="${e(PURContractTemplate.brandLogo)}" alt="Chytrá pěna"><small>Chytrá pěna · NÁVRH SMLOUVY</small><h2>${e(d.heading)}</h2><p>${e(d.ref)}</p></header>${d.lines.map(([label,value]) => `<section><h3>${e(label)}</h3><p>${e(value)}</p></section>`).join('')}${d.templateParagraphs.length ? '<section><h3>Smluvní ujednání</h3>'+d.templateParagraphs.map(text=>'<p>'+e(text)+'</p>').join('')+'</section>' : ''}<p class="contractA4Notice">${e(d.notice)}</p></div>`;
  }
  function refreshContractA4() {
    if (by('contractA4Body')) by('contractA4Body').outerHTML = contractA4Body();
  }
  function contractTemplatePending() {
    const input=by('contractA4Template');
    return input && input.value !== (rec.contractTemplate || '');
  }
  function contractA4Editor(fields,tools) {
    return `<section id="officeContract" class="contractA4Workspace" aria-label="Editor smlouvy A4"><div class="contractA4Toolbar contractActions">${btn('contract-a4-save','Uložit','forest','check')}${btn('contract-a4-edit','Upravit','secondary','edit')}${btn('contract-a4-pdf','PDF','secondary','document')}${btn('email-contract','Odeslat','secondary')}<span class="contractToolbarSpacer"></span><label class="contractZoom"><select id="contractA4Zoom" aria-label="Měřítko dokumentu"><option value="0.75">75 %</option><option value="1" selected>100 %</option><option value="1.25">125 %</option></select></label><details class="contractMore"><summary aria-label="Další možnosti" title="Další možnosti">⋯</summary><div class="contractMoreMenu">${btn('contract','Náhled smlouvy','forest','document')}${btn('contract-a4-docx','Export DOCX','secondary','file')}${btn('contract-a4-version','Uložit verzi PDF','secondary','file')}${tools}</div></details></div><article class="contractA4Paper">${contractA4Body()}<section class="contractA4Editable" id="editContract" hidden><h3>Upravit údaje smlouvy</h3><p class="sub">Identifikační údaje se ukládají průběžně. Smluvní text potvrďte tlačítkem Uložit.</p>${fields}<label class="field"><span>Smluvní ujednání (text vzoru)</span><textarea id="contractA4Template" rows="8" maxlength="40000">${e(rec.contractTemplate || '')}</textarea></label><div class="contractProTools"><label class="button secondary uploadBtn">Importovat DOCX nebo TXT<input id="contractA4Import" type="file" accept=".docx,.txt" aria-label="Importovat smluvní vzor"></label>${btn('contract-a4-outline','Vložit úplný vzor Chytrá pěna','secondary')}</div><p class="sub">Importuje se pouze text. Úplný vzor z roku 2020 obsahuje původní smluvní ustanovení. Před podpisem ověřte jejich aktuálnost a přílohy. Historické hodnoty z importu se automaticky nenahrazují.</p><p class="sub">Dynamická pole ve dvojitých složených závorkách zůstanou zachována. Změny textu potvrďte tlačítkem Uložit.</p><div class="orderActions">${btn('contract-a4-finish','Uložit a zavřít úpravy','forest','check')}${btn('contract-a4-cancel-text','Zrušit neuložený text','secondary')}</div></section></article><details class="contractA4Summary" hidden><summary>Souhrn údajů a ceny</summary>${contractSummary()}</details><p class="sub" id="signedContractStatus" role="status"${signatureNeedsReview()?'':' hidden'}>Údaje karty vyžadují kontrolu podle podepsaného PDF před uzavřením.</p></section>`;
  }
  function contractView() {
    const { s, form: f } = rec,
      locked = rec.phase > 1 || rec.cancelled;
    const stored = contractFile();
    const fields = `<div class="form">
 ${field('billing', 'Adresa objednatele', 'text', { required: true, full: true })}
 ${field('no', 'Číslo smlouvy', 'text', { required: true })}
 <label class="field"><span>Datum přijetí nabídky</span><input id="f-accepted" data-key="accepted" type="date" value="${e(rec.accepted)}" min="${e(offerIssuedDate())}" max="${localDate()}" required></label>
 ${field('contractTerm', 'Sjednaná lhůta (nepovinné)', 'text', {
   placeholder: 'Např. do 30 dnů od připravenosti stavby',
 })}
 ${field('extra', 'Podmínky na místě', 'area', { full: true, placeholder: 'Například přístup do objektu nebo příprava podkladu' })}
 </div>`;
    const tools = `<div class="orderActions contractActions">
      ${btn('contract', 'PDF', 'secondary', 'document')}
      ${btn('email-contract', locked ? 'Odeslat kopii' : 'Odeslat', 'secondary')}
      ${locked ? '' : '<label class="button secondary uploadBtn">' + icon('document', 17) + 'Přiložit podepsané PDF<input id="signedContract" type="file" accept="application/pdf" aria-label="Přiložit podepsané PDF"></label>' + btn('confirm', 'Potvrdit uzavření', 'forest', 'check')}
      </div>`;
    if (!locked && !stored) return contractA4Editor(fields,`<label class="button secondary uploadBtn">Přiložit podepsané PDF<input id="signedContract" type="file" accept="application/pdf" aria-label="Přiložit podepsané PDF"></label>${btn('confirm','Potvrdit uzavření bez přílohy','secondary','check')}`);
    return '<div id="officeContract">' + card('Smlouva', 'document', tools + '<details class="contractA4Summary"><summary>Údaje smlouvy</summary>'+contractSummary()+'</details>' +
      (locked ? '' : '<p class="sub contractActionHint">Uzavření potvrďte po podpisu smlouvy.</p><p class="sub" id="signedContractStatus" role="status"' + (signatureNeedsReview() ? '' : ' hidden') + '>Údaje karty vyžadují kontrolu podle podepsaného PDF před uzavřením.</p><details class="editContract" id="editContract"' + (!f.billing.trim() || !f.no.trim() || !rec.accepted ? ' open' : '') + '><summary>Údaje smlouvy a podmínky na místě</summary>' + fields + '</details>'),
      locked ? (rec.cancelled ? '' : '<small>Uzavřená</small>') : '<strong id="draftContractNo">' + e(f.no) + '</strong>') + '</div>';
  }
  const materialRows = (s) => {
    if (s.type === 'URSA') return [
          ['packs', 'Načaté pytle', 'ks', s.plan.packs],
          ['rest', 'Zbytek', 'kg', null],
    ];
    return s.u === 'cyklů' ? [] : [['cycles', 'Cykly čerpadla', 'cyklů', s.plan.cycles]];
  };
  function actualForm() {
    const { s, form: f } = rec;
    const workDate = f.workDate || localDate();
    return {
      ...f,
      workDate,
      delivery: f.delivery || workDate,
      depth: f.depth || String(s.depth),
      done: f.done || (s.u === 'cyklů' ? '' : String(s.qty)),
    };
  }
  function usage() {
    const { s, form: f } = rec;
    return `<section class="materialSection" aria-labelledby="usageHeading">
 <h3 id="usageHeading">Spotřeba materiálu</h3>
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
 ${s.type === 'URSA' ? '<p class="sub">Pytel má 16,6 kg. Zadejte součet zbytků v načatých pytlích.</p>' : ''}</section>`;
  }
  function workView() {
    const { s, form: f } = rec;
    const effective = actualForm();
    const cyclesBilled = s.u === 'cyklů';
    const planCycles = cyclesBilled ? s.qty : Math.round(s.plan.cycles);
    const photos = rec.documents.filter((file) => file.kind === 'photo');
    const confirmed = scopeConfirmed();
    const actualScope = '<div class="actualScope" id="actualScope"><div><strong>Skutečný rozsah k předání</strong>' +
      '<p id="actualScopeValue">' + e(join([qty(s, effective.done || s.qty), n(effective.depth) + ' mm', 'Dokončeno ' + day(effective.workDate)])) + '</p></div>' +
      (signedOff() ? '' : btn('edit-scope', 'Změnit rozsah', 'link small', 'edit')) +
      (!signedOff() && !rec.cancelled ? '<label class="scopeCheck"><input type="checkbox" id="f-scopeConfirmed"' + (confirmed ? ' checked' : '') + '>Potvrzuji uvedený skutečný rozsah a tloušťku.</label>' : '') + '</div>';
    return card(
        'Záznam realizace',
        'layer',
        `${actualScope}<div class="workEntry">
 ${s.type === 'PUR' ? `<div class="workMeasure">${field(cyclesBilled ? 'done' : 'cycles',
   'Skutečná spotřeba (cykly)', 'number', { required: true })}
 <small>Plán ${e(qty({ u: 'cyklů', qty: planCycles }))}</small></div>` : ''}
 ${field('by', 'Za zhotovitele', 'text', { required: true, placeholder: 'Jméno pracovníka' })}
 ${attachmentsView()}
 </div>${s.type === 'URSA' ? usage() : ''}
 ${photos.length ? '<div class="photoGrid" aria-label="Fotografie ze stavby">' + photos.map(file => '<button type="button" class="photoPreview" data-act="doc-' + e(file.id) + '" data-photo-preview="' + e(file.id) + '"><span>' + e(file.name) + '</span></button>').join('') + '</div>' : ''}
 <details id="workNotes" class="workNotes" ${f.change || f.hours ? 'open' : ''}><summary>Upravit rozsah, datum nebo čas</summary>
   <div class="two">
   ${field('workDate', 'Den dokončení', 'date', { defaultValue: effective.workDate })}
   ${cyclesBilled ? '' : field('done', 'Provedeno (' + s.u + ')', 'number', { defaultValue: effective.done })}
   ${field('depth', s.type === 'URSA' ? 'Montážní vrstva (mm)' : 'Skutečná tloušťka (mm)', 'number', { defaultValue: effective.depth })}
   ${field('hours', 'Hodiny posádky', 'number', { placeholder: 'Plán ' + n(s.plan.hours) + ' h' })}</div>
   ${field('change', 'Popis změny pro zákazníka', 'area')}
 </details><p id="changeBox" class="failure" hidden></p>`,
        office && !signedOff() ? btn('job-pdf', 'Zakázkový list PDF', 'secondary small', 'file') :
        demo && !signedOff() ? btn('example', 'Vyplnit příklad', 'link', 'edit') : ''
      );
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
    if (!by('changeBox')) return;
    const { s, form: f } = rec;
    const effective = actualForm();
    if (by('actualScopeValue')) by('actualScopeValue').textContent = join([
      s.u === 'cyklů' && !f.done ? 'Zadejte skutečné cykly' : qty(s, effective.done || s.qty),
      n(effective.depth) + ' mm', 'Dokončeno ' + day(effective.workDate),
    ]);
    if (by('f-scopeConfirmed')) by('f-scopeConfirmed').checked = scopeConfirmed();
    if (s.type === 'URSA') {
      materialRows(s).forEach(([k, , u, amount]) => diff(k, val(f[k]), amount, u));
      let kg = val(f.packs) * 16.6 - val(f.rest);
      if (kg < 0) kg = NaN;
      by('usedKg').textContent = Number.isFinite(kg) ? n(kg) + ' kg' : '—';
      diff('kg', kg, s.plan.kg, 'kg');
    }
    by('changeBox').hidden = !changed() || Boolean(f.change.trim());
    by('changeBox').textContent = 'Rozsah se liší od nabídky. Doplňte popis změny.';
  }

  function deliveryView() {
    const f = rec.form;
    const locked = signedOff();
    const protocol = locked && latestProtocol();
    const protocolButton = protocol ? btn(office ? 'latest-protocol' : 'again',
      f.outcome === 'refused' ? 'Stáhnout záznam o nepřevzetí' :
      office ? 'Stáhnout předávací protokol' : 'Stáhnout podepsané PDF', 'forest', 'file') : '';
    const statement = locked
      ? (f.customerStatement.trim()
          ? `<section class="customerStatement"><h3>${statementLabel}</h3><p>${e(f.customerStatement.trim())}</p></section>`
          : '')
      : `<div class="customerStatement">${field('customerStatement', statementLabel + ' (nepovinné)', 'area')}</div>`;
    return card(
          'Převzetí zákazníkem',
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
 <div class="two">${field('delivery', 'Datum předání', 'date', { defaultValue: actualForm().delivery })}${field('person', 'Přebírající osoba', 'text', { required: true })}
 <div class="fullcol" id="remarks" ${!f.outcome || f.outcome === 'clean' ? 'hidden' : ''}>${field('remark', f.outcome === 'refused' ? 'Důvod nepřevzetí' : 'Výhrady a způsob nápravy', 'area')}${field('due', 'Dohodnutý termín nápravy', 'date')}</div></div>
 ${statement}
 <div class="orderActions deliveryActions">${locked
        ? protocolButton + btn('revision', 'Nové předání', 'link', 'edit')
        : btn('sign', 'Předat k podpisu', 'forest', 'pen') + btn('unsigned', 'Náhled protokolu', 'link', 'document')}</div>`
    );
  }
  function nextJobAction() {
    if (rec.cancelled) return '';
    if (signedOff()) return '';
    if (office && rec.phase === 1) return btn('contract-a4-open','Vytvořit / upravit smlouvu','forest','document');
    if (office && !isScheduled(rec)) return btn('reschedule', 'Naplánovat výjezd', 'forest', 'date');
    if (rec.phase === 3) return ''; // The handover card owns the signature action.
    return btn('jump-work', 'Zapsat realizaci', 'forest', 'edit');
  }
  function completedSummary() {
    const f = rec.form, protocol = latestProtocol();
    return '<section class="card completionSummary ' + PUROrders.stateStyle(rec) + '"><div class="pad">' +
      '<h2>' + icon(f.outcome === 'clean' ? 'check' : 'info') + e(labelFor(f.outcome)) + '</h2>' +
      '<p class="completionScope">' + e(join([qty(rec.s, f.done), n(f.depth) + ' mm', day(f.delivery)])) + '</p>' +
      '<p>' + e(join([rec.s.client.worksite, 'Převzal/a ' + f.person])) + '</p>' +
      (f.remark ? '<p><strong>' + (f.outcome === 'refused' ? 'Důvod nepřevzetí: ' : 'Výhrady: ') + '</strong>' + e(f.remark) + '</p>' : '') +
      (f.due ? '<p><strong>Termín nápravy:</strong> ' + e(day(f.due)) + '</p>' : '') +
      (f.customerStatement ? '<p><strong>Vyjádření zákazníka:</strong> ' + e(f.customerStatement) + '</p>' : '') +
      '<div class="orderActions">' + (protocol ? btn('latest-protocol', f.outcome === 'refused' ? 'Stáhnout záznam o nepřevzetí' : 'Stáhnout předávací protokol', 'forest', 'file') : '') +
      btn('revision', 'Nové předání', 'link', 'edit') + '</div></div></section>';
  }
  function settlementView(){
    const s=PUROrders.settlement(rec), p=PUROrders.paymentSummary(rec), fmt=v=>v===null?'Nezadáno':cash(v/100);
    const rows=(rec.extras||[]).map(x=>'<tr><td>'+e(x.description)+'</td><td>'+e(fmt(x.net))+'</td><td>'+e(x.vat)+' %</td><td>'+e(fmt(x.gross))+'</td><td>'+(x.voided?'Stornováno':x.approved?'Schváleno '+e(x.approvedAt?.slice(0,10)||''):btn('extra-approve-'+e(x.id),'Potvrdit schválení','secondary small'))+(!x.voided?btn('extra-void-'+e(x.id),'Stornovat','secondary small'):'')+'</td></tr>').join('');
    return card('Vícepráce a vyúčtování','money','<div class="purFinanceRows">'+row('Původní cena bez DPH',fmt(s.baseNet))+row('Schválené vícepráce bez DPH',fmt(s.extrasNet))+row('Konečná cena bez DPH',fmt(s.net))+row('Skutečné náklady bez DPH',fmt(s.cost))+row('Marže',s.margin===null?'Nezadáno':n(s.margin*100,1)+' %')+'</div><h3>Vícepráce</h3><div class="paymentTable"><table><thead><tr><th>Popis</th><th>Bez DPH</th><th>DPH</th><th>Celkem</th><th>Stav</th></tr></thead><tbody>'+rows+'</tbody></table></div><details class="purEdit" id="extraEdit"><summary>+ Přidat vícepráci</summary><div class="commercialInputs"><label>Popis vícepráce<input id="extraDescription" maxlength="500"></label><label>Cena bez DPH<input id="extraNet" type="number" min="0.01" step="0.01"></label><label>DPH<select id="extraVat"><option value="21">21 %</option><option value="12">12 %</option><option value="0">0 %</option></select></label></div>'+btn('extra-add','Přidat vícepráci','secondary')+'</details><details class="purEdit" id="costEdit"><summary>Upravit skutečné náklady</summary><div class="commercialInputs"><label>Celkové skutečné náklady bez DPH<input id="settlementCost" type="number" min="0" step="0.01" value="'+e(rec.form.actualCost||'')+'"></label></div>'+btn('settlement-cost','Uložit skutečné náklady','secondary')+'</details><p class="sub">Pouze potvrzené vícepráce mění vyúčtování. Původní vydaná nabídka a smlouva zůstávají beze změny. Nejde o daňový doklad.</p>');
  }
  function managementView(){
    let offers=[];try{offers=PURStorage.readArchive(storage);}catch{}
    const t=PUROrders.managementSummary(data.cases,offers), fmt=v=>cash(v/100);
    return '<details class="card" id="managementSummary"><summary>Manažerský přehled · '+t.jobs+' zakázek · '+t.scheduled+' plánovaných</summary><div class="pad commercialInputs">'+row('Zakázky',String(t.jobs))+row('Dokončeno',String(t.completed))+row('Sjednané ceny vč. DPH',fmt(t.contracted))+row('Přijaté platby',fmt(t.paid))+row('Zbývá k úhradě',fmt(t.receivables))+row('Známý zisk dokončených zakázek',fmt(t.profit))+row('Zisk vyčíslen u',t.profitKnown+' / '+t.completed)+row('Naplánované realizace',String(t.scheduled))+row('Neúplná připravenost',String(t.unready))+row('Série nabídek převedené na zakázku',t.converted+' / '+t.offers)+'</div><p class="pad sub">Přehled je pouze z načtených záznamů tohoto zařízení, nikoli účetní obrat. Neznámé ceny: '+t.missingPrice+'. Firemní záznamy dosud neobnovené do zařízení nejsou započtené.</p></details>';
  }

  function paymentReadinessView(readinessOnly=false) {
    const p=PUROrders.paymentSummary(rec), r=PUROrders.readinessStatus(rec), state=PUROrders.commercialStatus(rec);
    const moneyC=v=>v===null?'Neznámá':cash(v/100);
    const rows=(rec.payments||[]).map(x=>'<tr><td>'+e(x.date)+'</td><td>'+e(moneyC(x.cents))+'</td><td>'+e(PUROrders.paymentMethods[x.method]||x.method)+'</td><td>'+e(x.note||'')+'</td><td>'+(x.voided?'Stornováno':btn('payment-void-'+e(x.id),'Stornovat','secondary small'))+'</td></tr>').join('');
    const checks=Object.entries(PUROrders.readinessKeys).map(([k,label])=>'<label class="readinessCheck"><input type="checkbox" id="ready-'+k+'" '+(rec.readiness?.checks?.[k]?'checked':'')+'> '+e(label)+'</label>').join('');
    if(readinessOnly)return '<section class="card"><div class="pad">'+'<h3>Kontrola připravenosti</h3><p>Splněno '+(Object.keys(PUROrders.readinessKeys).length-r.missing.length)+' z '+Object.keys(PUROrders.readinessKeys).length+'</p><div class="readinessGrid">'+checks+'</div><label>Poznámka ke kontrole<textarea id="readinessNote" maxlength="2000">'+e(r.note)+'</textarea></label><p>Poslední potvrzení: '+e(r.checkedAt?new Date(r.checkedAt).toLocaleString('cs-CZ'):'Dosud nepotvrzeno')+'</p><p>Fotografie jsou v sekci dokumentů zakázky.</p>'+btn('readiness-save','Uložit kontrolu připravenosti','secondary')+'<p class="sub">Evidence je ruční; stav nezakládá bankovní potvrzení ani automaticky neposouvá fázi zakázky.</p></div></section>';

    return '<section id="commercialPanel" class="card"><div class="pad"><h2>Evidence plateb</h2><p class="commercialBadge '+state.style+'">'+e(state.text)+'</p><h3>Platby včetně DPH</h3><div class="commercialTotals">'+row('Požadovaná záloha',moneyC(p.advance))+row('Přijato celkem',moneyC(p.paid))+row('Zbývá ze zálohy',moneyC(p.advanceDue))+(p.overpaid?row('Přeplatek',moneyC(p.overpaid)):'')+'</div><div class="paymentTable"><table><thead><tr><th>Datum</th><th>Částka</th><th>Způsob</th><th>Poznámka</th><th>Stav</th></tr></thead><tbody>'+rows+'</tbody></table></div><details class="purEdit" id="paymentEdit"><summary>+ Přidat platbu</summary><div class="commercialInputs"><label>Částka Kč<input id="paymentAmount" type="number" min="0.01" step="0.01"></label><label>Datum<input id="paymentDate" type="date" value="'+new Date().toISOString().slice(0,10)+'"></label><label>Způsob<select id="paymentMethod"><option value="bank">Převod</option><option value="cash">Hotovost</option><option value="other">Jiný způsob</option></select></label><label>Poznámka<input id="paymentNote" maxlength="500"></label></div>'+btn('payment-add','Zapsat přijatou platbu','secondary')+'</details></div></section>';
  }

  let caseMailRows=[], caseMailSource='', caseMailFile=null, casePreviewUrl='';
  function communication23(){return card('Komunikace se zákazníkem','document',
    '<div class="purInlineActions">'+btn('case-mail-load','Načíst zprávy','secondary')+btn('case-mail-new','+ Nový e-mail','forest')+'</div><p class="sub">Zprávy vyhledané podle e-mailu zákazníka; nemusí patřit pouze k této zakázce.</p><div id="caseMailRows" aria-live="polite"></div><div id="caseMailTasks"></div><p><a href="/mail-business?case='+encodeURIComponent(rec.id)+'" target="_blank" rel="noopener noreferrer">Správa obchodních úkolů</a> · <a href="/mail-inbox?case='+encodeURIComponent(rec.id)+'" target="_blank" rel="noopener noreferrer">Přiřazené zprávy</a></p>');}
  async function caseMailApi(path,data){const r=await fetch('/api/mail/'+path,{cache:'no-store',...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});if(!r.ok)throw Error('Poštovní operace se nezdařila ('+r.status+').');return r.json();}
  async function loadCaseMail(){const target=by('caseMailRows'), tasks=by('caseMailTasks'), id=rec.id, email=PUROrders.contactLinks(rec.s.client).email;
    if(!target)return;target.textContent='Načítám zprávy…';caseMailRows=[];
    try{if(!/^[A-Za-z0-9.!#$%&*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(email))throw Error('Zákazník nemá platný e-mail.');
      const q='(from:'+email+' OR to:'+email+')';const page=await caseMailApi('client?folder=ALL&q='+encodeURIComponent(q));if(rec.id!==id||!target.isConnected)return;caseMailRows=page.items||[];
      target.innerHTML=caseMailRows.map((m,i)=>'<details class="caseMailEntry"><summary>'+e(m.subject||'Bez předmětu')+' <small>'+e(m.date||'')+'</small></summary><p>'+e(m.from)+' → '+e(m.to)+'</p><pre>'+e(m.text)+'</pre><div class="purInlineActions">'+(m.attachments||[]).map((f,j)=>'<a class="button secondary small" download href="/api/mail/attachment?id='+encodeURIComponent(m.providerId)+'&amp;index='+j+'">'+e(f.name)+'</a>').join('')+btn('case-mail-reply-'+i,'Odpovědět','secondary small')+'</div></details>').join('')||'<p>Žádné zprávy.</p>';if(page.nextPageToken)target.insertAdjacentHTML('beforeend','<p class="sub">Zobrazeno prvních nejvýše 50 zpráv. Další najdete v poště.</p>');
    }catch(err){target.textContent=err.message;}
    try{const p=await caseMailApi('business/list');if(!tasks.isConnected||rec.id!==id)return;const rows=(p.items||[]).filter(m=>m.link?.caseId===id);tasks.innerHTML='<h3>Přiřazené obchodní úkoly</h3>'+rows.map(m=>row(m.subject||'Zpráva',m.link.kind+' · '+m.link.status)).join('')+(rows.length?'':'<p class="sub">Na načtené stránce nejsou přiřazené úkoly.</p>');}catch{tasks.textContent='Obchodní úkoly nejsou dostupné.';}
  }
  async function openCaseCompose(message,file){caseMailSource=message?.providerId||'';caseMailFile=file||null;const pre=message?await caseMailApi('compose/prepare',{source:caseMailSource,mode:'reply'}):{};
    dialog('Nový e-mail','<div class="stack"><label>Komu<input id="caseTo" value="'+e(pre.to||PUROrders.contactLinks(rec.s.client).email)+'"></label><label>Předmět<input id="caseSubject" maxlength="250" value="'+e(pre.subject||rec.reference)+'"></label><label>Zpráva<textarea id="caseText" rows="8">'+e(pre.text||'')+'</textarea></label>'+(file?'<p>Příloha: '+e(file.name)+'</p>':'')+'<div class="purInlineActions">'+btn('case-mail-send','Odeslat','forest')+'</div></div>');}
  async function sendCaseCompose(){const data={to:by('caseTo').value,subject:by('caseSubject').value,text:by('caseText').value,...(caseMailSource?{source:caseMailSource,mode:'reply'}:{})};if(!data.to.trim())throw Error('Vyplňte adresáta.');if(!confirm('Odeslat e-mail na '+data.to+'?'))return;
    if(caseMailFile){if(caseMailFile.blob.size>8*1024*1024)throw Error('Příloha překračuje 8 MiB.');const bytes=new Uint8Array(await caseMailFile.blob.arrayBuffer());let raw='';for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192));data.files=[{name:caseMailFile.name,data:btoa(raw)}];}
    await caseMailApi('compose/send',data);close();notify('E-mail odeslán.');if(by('caseMailRows'))await loadCaseMail();}
  async function previewStored23(id){const file=await storedFile(id),type=file.blob.type; if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(type))throw Error('Tento typ souboru lze pouze stáhnout.');
    dialog('Náhled dokumentu','<div id="caseDocPreview"></div>'+btn('doc-'+id,'Stáhnout','secondary'));casePreviewUrl=URL.createObjectURL(file.blob);const node=document.createElement(type==='application/pdf'?'a':'img');if(type==='application/pdf'){node.href=casePreviewUrl;node.target='_blank';node.rel='noopener noreferrer';node.textContent='Otevřít PDF v prohlížeči';}else{node.src=casePreviewUrl;node.alt=file.name;node.className='purDocImage';}by('caseDocPreview').append(node);}
  function financeKpis(){
    const p=PUROrders.paymentSummary(rec), t=PUROrders.settlement(rec), fmt=v=>v==null?'Nezadáno':cash(v/100);
    return '<div class="purKpis">'+[['Celkem vč. DPH',p.total],['Přijato',p.paid],['Zbývá uhradit',p.balance],['Skutečný zisk',t.profit]].map(([k,v])=>'<div><small>'+e(k)+'</small><strong>'+e(fmt(v))+'</strong></div>').join('')+'</div>';
  }
function purLifecycle(record, payment, readiness, flags={}) {
 const phase=Number(record.phase)||0, cancelled=!!record.cancelled;
 const known=v=>typeof v==='number'&&Number.isFinite(v);
 const deposit=known(payment.advance)&&payment.advance===0?'skip':known(payment.advance)&&payment.advance>0&&known(payment.advanceDue)&&payment.advanceDue===0?'done':known(payment.advance)&&payment.advance>0?'active':'unknown';
 const items=[
 ['Poptávka','Poptávka',flags.inquiry===true?'done':'unknown'],
 ['Nabídka','Nabídka',flags.accepted?'done':'active'],
 ['Smlouva','Smlouva',phase>=2?'done':phase===1?'active':'future'],
 ['Záloha','Záloha',deposit],
 ['Příprava','Příprava',flags.scheduled&&readiness.ready&&flags.assigned!==false?'done':phase>=2?'active':'future'],
 ['Realizace','Realizace',phase>=3?'done':phase===2&&flags.scheduled&&readiness.ready?'active':'future'],
 ['Předání','Předání',flags.handed?'done':phase>=3?'active':'future'],
 ['Vyúčtování','Vyúčtování',flags.handed&&known(payment.balance)&&payment.balance===0&&(!known(payment.overpaid)||payment.overpaid===0)?'done':flags.handed?'active':'future']];
 return items.map(([label,tab,status])=>({label,tab,status:cancelled&&status==='active'?'blocked':status}));
}

  function workflowNav(){
    const p=PUROrders.paymentSummary(rec),r=PUROrders.readinessStatus(rec);
    const items=purLifecycle(rec,p,r,{accepted:!!(rec.archiveId||rec.s?.offerVersion?.archiveId),scheduled:isScheduled(rec),assigned:!!(rec.visit?.workerId||visitTeam(rec)?.trim()),handed:signedOff()});
    const labels={done:'Hotovo',active:'Probíhá',future:'Čeká',skip:'Nevyžadována',unknown:'Bez ověření',blocked:'Zrušeno'};
    const steps=items.map((x,i)=>'<button type="button" class="purMilestone '+x.status+'" data-pur-tab="'+e(x.tab)+'"><span class="purMilestoneDot">'+(x.status==='done'?'✓':i+1)+'</span><strong>'+e(x.label)+'</strong><small>'+e(labels[x.status])+'</small></button>').join('');
    return '<div class="purLifecycle"><h2>Průběh zakázky</h2><div class="purMilestones">'+steps+'</div></div>';
  }
  function overview22(){
    const offer=rec.documents.find(f=>f.kind==='offer');
    return card('Přijatá nabídka','document',row('Číslo',offerReference())+row('Sjednaný rozsah',qty(rec.s))+row('Materiál',rec.s.material||rec.s.type)+row('Cena dle nabídky vč. DPH',Number.isFinite(rec.s.totals?.total)?cash(rec.s.totals.total):'Viz přijatá nabídka')+(offer?btn('doc-preview-'+offer.id,'Zobrazit nabídku','forest','document')+btn('doc-'+offer.id,'Stáhnout PDF','secondary','file'):'')+row('Datum přijetí',rec.accepted||'Neuvedeno')+(offer?btn('email-offer','Připravit e-mail s nabídkou','secondary'):'') ) ;
  }
  function render(reset = true) {
    releasePhotoUrls();
    by('stage').removeAttribute('data-offers');
    const { s } = rec;
    const expanded = reset ? [] : [...by('stage').querySelectorAll('details[id][open]')].map((el) => el.id);
    remember(rec.id);
    const scope = office?'':`<div class="jobScope">${agreedScope()}</div>`;
    const contactLinks = office ? PUROrders.contactLinks(s.client) : {};
    const contactActions = '<div class="contactActions">' +
      (contactLinks.map ? '<a class="button secondary small" href="' + e(contactLinks.map) + '" target="_blank" rel="noopener noreferrer">' + icon('map', 16) + 'Navigovat v Mapy.com</a>' : '') +
      (contactLinks.tel ? '<a class="button secondary small" href="' + e(contactLinks.tel) + '">' + icon('phone', 16) + 'Zavolat</a>' : '') + '</div>';
    const realization = !office && showRealization()
      ? `<div id="work">${workView()}</div>${signedOff() ? '' : '<div id="handover">' + deliveryView() + '</div>'}`
      : '';
    const tabPanel=(name,content)=>content?`<section class="purJobPanel" data-job-panel="${name}">${content}</section>`:``;
    const wait='<p class="card pad">Čeká na předchozí kroky zakázky.</p>';
    let layout = office
      ? tabPanel('Poptávka',card('Kontaktní údaje','document',row('Kontakt',s.client.contact)+contactActions+row('Fakturační adresa',rec.form.billing||'Neuvedena')+row('Místo realizace',s.client.worksite))+(document.getElementById('purMailNav')?communication23():''))
      + tabPanel('Nabídka',overview22())
      + tabPanel('Smlouva',contractView())
      + tabPanel('Záloha','<div id="depositLedger">'+paymentReadinessView()+'</div>')
      + tabPanel('Příprava',preparationPlan()+paymentReadinessView(true))
      + tabPanel('Realizace',showRealization()?'<div id="work">'+workView()+'</div>':wait)
      + tabPanel('Předání',signedOff()?completedSummary():showRealization()?'<div id="handover">'+deliveryView()+'</div>':wait)
      + tabPanel('Vyúčtování',financeKpis()+settlementView()+'<div id="finalLedger"></div>')
      : '<div class="stack applicatorStack">' + scope + realization + '</div>';
    if (signedOff() && !office) layout = completedSummary() + (office ? '<div class="completedEconomy">' + economy() + '</div>' : '') +
      '<details id="completedDetails" class="completedDetails"><summary>Podrobnosti zadání a realizace</summary>' + layout + '</details>';
    setNavigation();
    if(office)openDetailWindow();
    by('stage').innerHTML =
      `${btn('back-overview', detailWindow ? 'Zavřít' : showAllJobs ? 'Zpět na seznam' : 'Zpět do kalendáře', 'link backOverview', 'back')}
 <div class="titlebar orderHeading"><div class="jobIdentity"><h1 id="pageHeading" tabindex="-1">${e(s.client.name)}</h1><div class="jobMeta"><p class="sub">${office ? 'Zakázka' : 'Zakázkový list'} · ${e(rec.reference)}</p>
 <div id="recordSaveLine" class="recordSaveLine" data-state="saved"><span id="recordSaveMessage" role="status" aria-live="polite"></span><button type="button" class="button secondary small" id="recordRetry" data-act="retry-job" hidden>Zopakovat uložení</button></div></div></div>
 <div class="orderActions"><span class="state ${PUROrders.stateStyle(rec)}">${stateName(rec)}</span><span id="nextJobAction">${office?'':nextJobAction()}</span>${office?'<button type="button" class="button secondary small" data-pur-tab="Dokumenty" data-tab="Dokumenty" title="Archiv dokumentů">'+icon('file',16)+' Archiv</button>':''}
 ${!office && !signedOff() ? btn('job-pdf', 'Zakázkový list PDF', 'secondary', 'file') : ''}</div></div>
 <div id="problem" role="alert" class="failure" tabindex="-1" hidden></div>
 ${layout}
 ${office?tabPanel('Dokumenty',documentsView()):documentsView()}`;
    if (office) {
      const stage=by('stage'),panels=[...stage.querySelectorAll('.purJobPanel')];
      stage.querySelector('#problem').insertAdjacentHTML('afterend',workflowNav());
      const nav=stage.querySelector('.purLifecycle');nav.classList.add('purJobJump');nav.setAttribute('role','navigation');nav.setAttribute('aria-label','Průběh zakázky');
      const controls=[...stage.querySelectorAll('[data-pur-tab]')];
      const select=name=>{stage.dataset.jobTab=name;stage.dataset.jobRecord=rec.id;for(const p of panels)p.hidden=p.dataset.jobPanel!==name;for(const b of controls)b.setAttribute('aria-current',String(b.dataset.purTab===name));const ledger=by('commercialPanel'),slot=by(name==='Vyúčtování'?'finalLedger':'depositLedger');if(ledger&&slot){slot.append(ledger);const totals=ledger.querySelector('.commercialTotals');if(totals)totals.hidden=name==='Vyúčtování';}};
      for(const step of controls){step.dataset.tab=step.dataset.purTab;step.addEventListener('click',()=>{if(stage.dataset.jobTab!==step.dataset.tab&&contractTemplatePending())return warn('Nejdříve uložte změny smluvního textu.');select(step.dataset.tab);if(detailWindow)detailWindow.scrollTop=0;});}
      if(detailWindow){const head=document.createElement('div');head.className='purWorkspaceHead';stage.prepend(head);for(const node of [...stage.children]){if(node===head)continue;if(node.classList.contains('purJobPanel'))break;head.append(node);}}
      const p=PUROrders.paymentSummary(rec),r=PUROrders.readinessStatus(rec);
      const current=rec.cancelled?'Dokumenty':rec.phase<1?'Nabídka':rec.phase===1 && !rec.cancelled ? 'Smlouva':signedOff()?'Vyúčtování':rec.phase>=3?'Předání':p.advanceDue>0?'Záloha':!isScheduled(rec)||!r.ready||!(rec.visit?.workerId||visitTeam(rec)?.trim())?'Příprava':'Realizace';
      select(stage.dataset.jobRecord===rec.id&&stage.dataset.jobPhase===String(rec.phase)&&panels.some(p=>p.dataset.jobPanel===stage.dataset.jobTab)?stage.dataset.jobTab:current);stage.dataset.jobPhase=String(rec.phase);

    }
    for (const id of expanded) {
      if (by(id)) by(id).open = true;
    }
    if (rec.cancelled)
      by('stage')
        .querySelectorAll(
          'input,textarea,button:not([data-pur-tab],[data-act="back-overview"],[data-act^="doc-"],[data-act="download-offer"],[data-act^="email-"],[data-act="evidence-save"],[data-act="contract"])'
        )
        .forEach((el) => (el.disabled = true));
    if(by('inlinePreparation')){for(const id of ['start','end','arrival','team','workerId']){const input=by(id);if(input)input.oninput=input.onchange=updatePlanner;}updatePlanner();}
    live();
    updateRecordStatus();
    void loadPhotoPreviews();
    if (office && signedOff()) updateResult();
    if (reset) {
      if(detailWindow)detailWindow.scrollTop=0;else window.scrollTo(0, 0);
      by('pageHeading').focus({ preventScroll: true });
    }
  }
  const fieldDocument = (file) => file.kind === 'photo' || file.kind === 'protocol';
  const documentButtons = (files) => files.map((f) => btn('doc-' + f.id, e(f.name), 'link', 'file')).join('');
  function documentsView() {
    const mainContract = office ? contractFile() : null;
    const protocol = signedOff() ? latestProtocol() : null;
    const inline = showRealization();
    const docs = documentButtons(rec.documents.filter((f) => office
      ? f.kind !== 'offer' && f.id !== mainContract?.id &&
        (!inline || (f.kind !== 'photo' && f.id !== protocol?.id))
      : f.kind === 'protocol' && f.id !== protocol?.id));
    const pending = evidenceEnabled && rec.evidence?.localVersion !== rec.version;
    if (!office) return docs || pending
      ? `<details id="jobExtras" class="card history orderExtras"><summary>Přílohy realizace</summary><div class="pad docs">${docs}${pending ? btn('evidence-save', 'Uložit do firemní evidence', 'secondary', 'check') : ''}</div></details>`
      : '';
    const all=rec.documents.map(f=>'<div class="purDocRow"><strong>'+e(f.name)+'</strong><div class="purInlineActions">'+btn('doc-preview-'+f.id,'Náhled','secondary small')+btn('doc-'+f.id,'Stáhnout','secondary small')+(document.getElementById('purMailNav')?btn('doc-mail-'+f.id,'Odeslat','secondary small'):'')+'</div></div>').join('');
    return '<div id="jobExtras" class="purDocuments23"><div>'+card('Dokumenty zakázky','file',all||'<p>Žádné uložené dokumenty.</p>')+(evidenceEnabled?card('Firemní evidence','box','<p id="evidenceState" class="sub">'+e(evidenceState())+'</p>'+btn('evidence-save','Uložit do firemní evidence','secondary','check')):'')+'</div><div>'+officeDocuments()+'</div></div>';

  }

  function attachmentsView() {
    return signedOff() || rec.cancelled
      ? ''
      : `<div class="field upload"><span>Fotografie ze stavby</span><label class="button secondary photoUpload">${icon('file', 17)}Přidat fotografie<input id="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple aria-label="Přidat fotografie ze stavby"></label><small>Počet fotografií: ${rec.documents.filter(file => file.kind === 'photo').length} · JPG, PNG nebo WebP</small></div>`;
  }
  function officeDocuments() {
    return (
      '<section id="jobHistory" class="card history"><h2 class="pad">Historie zakázky</h2><div class="pad">' +
      rec.events
        .slice()
        .reverse()
        .map((v) => row(new Date(v.at).toLocaleDateString('cs-CZ'), v.action))
        .join('') +
      '</div></section>' +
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
        '<div id="result"></div>'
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
      const panel=input.closest('.purJobPanel');if(panel?.hidden) [...by('stage').querySelectorAll('[data-pur-tab]')].find(b=>b.dataset.purTab===panel.dataset.jobPanel)?.click();
      const edit=input.closest('.contractA4Editable');if(edit)edit.hidden=false;
      const details = input.closest('details');
      if (details) details.open = true;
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
  function valid(stage, f = rec.form) {
    const { s } = rec;
    if (stage === 1) {
      const accepted = String(rec.accepted || ''), parsed = new Date(accepted + 'T12:00:00Z');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(accepted) || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== accepted)
        return warn('Doplňte platné datum přijetí nabídky.', 'accepted');
      if (accepted < offerIssuedDate() || accepted > localDate())
        return warn('Datum přijetí musí být od vystavení nabídky do dneška.', 'accepted');
      if (!f.billing.trim()) return warn('Doplňte adresu objednatele do podkladů smlouvy.', 'billing');
      if (!f.no.trim()) return warn('Zadejte číslo smlouvy.', 'no');
      if (data.cases.some((c) => c.id !== rec.id && c.form.no.trim() === f.no.trim()))
        return warn('Číslo používá jiná zakázka. Zvolte prosím jiné číslo.', 'no');
    }
    if (stage === 2) {
      if (!scopeConfirmed()) return warn('Potvrďte skutečný rozsah a tloušťku v záznamu realizace.', 'scopeConfirmed');
      if (f.hours !== '' && !(val(f.hours) >= 0)) return warn('Zkontrolujte hodiny posádky.', 'hours');
      if (!f.workDate) return warn('Doplňte skutečný den dokončení.', 'workDate');
      if (f.workDate > localDate()) return warn('Skutečné dokončení nemůže být v budoucnu.', 'workDate');
      if (!f.by.trim()) return warn('Uveďte jméno pracovníka.', 'by');
      if (!(val(f.done) > 0) || !(val(f.depth) > 0) || !Number.isFinite(val(f.done) * val(f.depth)))
        return warn(
          'Skutečné množství i tloušťka musí být vyšší než nula.',
          !(val(f.done) > 0) ? 'done' : 'depth'
        );
      for (const [k, name] of materialRows(s)) {
        const amount = val(f[k]);
        if (k === 'cycles' && !(amount > 0 && Number.isFinite(amount)))
          return warn('Zadejte skutečný počet cyklů čerpadla.', k);
        if (!(amount >= 0) || !Number.isFinite(amount))
          return warn('Doplňte nezápornou hodnotu pro položku ' + name + '.', k);
      }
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
    comparedVersions=null;sheet.classList.remove('purCompareSheet');
    if(casePreviewUrl){const url=casePreviewUrl;setTimeout(()=>URL.revokeObjectURL(url),20000);casePreviewUrl='';}
    caseMailFile=null;caseMailSource='';
    sheet.close();
    by('modal').innerHTML = '';
    inkPad = null;
    inkReady = false;
    currentPreview = '';
    contractClosure = null;
    clearContractReview();
    mailDraft = null;
  }
  const personLine = (p) =>
    join([
      p.name,
      p.address,
      p.ico && 'IČO ' + p.ico,
      p.dic && 'DIČ ' + p.dic,
      p.contact?.replace(/\n/g, ' · '),
    ]);
  function jobDocumentInfo() {
    const { s, form: f } = rec;
    const blank = '________________';
    const value = (key) => f[key] || blank;
    const material = materialRows(s);
    return {
      heading: 'Zakázkový list',
      ref: join([rec.reference, s.no && 'nabídka ' + s.no]),
      lines: [
        ['Zákazník a místo realizace', join([s.client.name, s.client.worksite, s.client.contact])],
        ['Termín a posádka', join([visitText(visit(rec)), visitTeam(rec)])],
        ['Sjednaný rozsah', join([qty(s), tech(s), s.details])],
        ...(f.extra.trim() ? [['Podmínky na místě', f.extra]] : []),
        ['Skutečná realizace', 'Dne ' + (f.workDate ? day(f.workDate) : blank) + ' · Aplikátor ' + value('by') + '\n' +
          value('done') + ' ' + s.u + ' · ' + value('depth') + ' mm · ' + value('hours') + ' h posádky'],
        ...(material.length ? [[
          'Spotřeba materiálu',
          material.map(([key, label, unit]) => label + ' ' + value(key) + ' ' + unit).join(' · '),
        ]] : []),
        ['Změny nebo výhrady', f.change || (blank + blank + blank + '\n').repeat(2).trimEnd()],
        [statementLabel, f.customerStatement.trim() || blank + blank + blank],
        ['Převzetí zákazníkem', 'Bez výhrad  /  S výhradami  /  Nepřevzato\n' +
          'Dne ' + blank + ' · Jméno ' + blank + ' · Podpis ' + blank],
      ],
      notice: '',
    };
  }
  function documentInfo(kind, includeStatement = true) {
    const { s } = rec,
      t = s.totals,
      contract = kind === 'contract',
      f = contract ? rec.form : actualForm(),
      rejected = f.outcome === 'refused';
    const heading = contract
      ? 'Smlouva o dílo'
      : rejected
        ? 'Záznam o nepřevzetí díla'
        : 'Předávací protokol';
    const dataLines = [
      ['Objednatel', personLine({ ...s.client, address: f.billing, contact: PURCustomerContact.contractContact(s.client) })],
      ['Zhotovitel', personLine(s.supplier)],
      ['Místo realizace', s.client.worksite],
    ];
    let templateParagraphs = [];
    if (contract) {
      const source = PURContractTemplate.capture(rec.contractTemplate);
      if (source) {
        const scheduled = visit(rec);
        const text = PURContractTemplate.expand(source, {
          zakazka: rec.reference,
          cislo_smlouvy: f.no,
          cislo_nabidky: s.no,
          datum_nabidky: day(s.issued),
          datum_prijeti: day(rec.accepted),
          objednatel: s.client.name,
          adresa_objednatele: f.billing,
          ico_objednatele: s.client.ico,
          kontakt_objednatele: PURCustomerContact.contractContact(s.client),
          zhotovitel: s.supplier.name,
          adresa_zhotovitele: s.supplier.address,
          ico_zhotovitele: s.supplier.ico,
          kontakt_zhotovitele: s.supplier.contact,
          misto_realizace: s.client.worksite,
          predmet_dila: join([tech(s), s.details]),
          rozsah: qty(s),
          tloustka: n(s.depth, 3) + ' mm',
          lhuta: f.contractTerm,
          termin_vyjezdu: scheduled.from ? visitText(scheduled) : '',
          cena_bez_dph: cash(t.price),
          sazba_dph: t.vatMode,
          dph: cash(t.vat),
          cena_s_dph: cash(t.total),
          zaloha: cash(t.advance || 0),
          doplatek: cash(t.balance ?? t.total),
          zaloha_procent: (Number.isFinite(t.advancePercent) ? n(t.advancePercent) : t.advance == null ? '0' : t.total>0 ? n(t.advance/t.total*100,2) : '0')+' %',
          rezim_dph: ['Neplátce','Přenesení daňové povinnosti'].includes(t.vatMode) ? t.vatMode : 'vč. DPH',
          dic_zhotovitele: s.supplier.dic,
          bankovni_spojeni: contractBank(),
          email_zhotovitele: String(s.supplier.contact||'').match(/[^\s@]+@[^\s@]+\.[^\s@]+/)?.[0] || '',
          podminky: f.extra,
          podminky_nabidky: s.terms,
        });
        templateParagraphs = text.split(/\n(?:[ \t]*\n)+/).filter(Boolean);
      }
      dataLines.push(
        ['Příloha', 'Odsouhlasená nabídka ' + offerReference(rec, true) + ' ze dne ' + s.issued + '\nDatum přijetí nabídky: ' + day(rec.accepted)],
        ['Předmět díla', tech(s) + '\n' + s.details],
        [
          'Sjednaný rozsah',
          join([
            qty(s),
            n(s.depth, 3) + ' mm',
            'základ ' + cash(s.rate) + '/' + (s.u === 'cyklů' ? 'cyklus' : s.u) + ' bez DPH',
          ]),
        ],
        ...(f.contractTerm.trim() ? [['Sjednaná lhůta', f.contractTerm.trim()]] : []),
        [
          'Cena podle nabídky',
          contractFinancialRows(t).map(([label, value]) => label + ' ' + value).join('\n'),
        ]
      );
      if (contractBank()) dataLines.push(['Bankovní spojení', contractBank()]);
      if (s.surcharge || s.adjustment)
        dataLines.push([
          'Součást ceny bez DPH',
          join([
            s.surcharge ? 'Příplatek ' + cash(s.surcharge) : '',
            s.adjustment ? 'Dorovnání ' + cash(s.adjustment) : '',
          ]),
        ]);
      if (!templateParagraphs.length) {
        if (f.extra.trim()) dataLines.push(['Dohodnuté podmínky', f.extra]);
        if (s.terms) dataLines.push(['Podmínky uvedené v nabídce', s.terms]);
      }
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
      if (includeStatement && f.customerStatement.trim())
        dataLines.push([statementLabel, f.customerStatement.trim()]);
    }
    return {
      heading,
      ref: join([
        rec.reference,
        contract ? 'Návrh' : 'Protokol č. ' + serial(),
        'smlouva ' + f.no,
        s.no && 'nabídka ' + offerReference(rec, true),
        s.issued,
      ]),
      lines: dataLines,
      templateParagraphs,
      notice: contract
        ? (templateParagraphs.length
            ? 'Návrh smlouvy. Před podpisem zkontrolujte znění a údaje.'
            : 'Pracovní návrh. Před podpisem doplňte schválené smluvní podmínky.')
        : demo
          ? 'Ukázkový dokument. Použijte zkušební podpis.'
          : 'Předání se vztahuje k uvedenému rozsahu a výsledku převzetí.',
    };
  }
  function clearContractReview() {
    if (contractReview?.url) URL.revokeObjectURL(contractReview.url);
    contractReview = null;
  }
  function reviewedContract(expected = contractReview) {
    if (!expected || expected !== contractReview || currentPreview !== 'contract' || rec?.id !== expected.recordId)
      throw Error('Náhled smlouvy už nepatří k otevřené zakázce. Otevřete jej znovu.');
    const stored = contractFile();
    if (expected.storedId ? stored?.id !== expected.storedId : stored || JSON.stringify(documentInfo('contract')) !== expected.content)
      throw Error('Údaje smlouvy se od otevření náhledu změnily. Zavřete náhled a zkontrolujte aktuální znění.');
    return expected;
  }
  function contractReviewDialog(paper, purpose) {
    dialog('Náhled smlouvy', paper + '<div class="footact">' + btn('close', 'Zpět', 'secondary') +
      btn('pdf', 'Stáhnout PDF', purpose === 'email' ? 'secondary' : 'forest', 'file') +
      btn('contract-review-email', 'Připravit e-mail', purpose === 'email' ? 'forest' : 'secondary') + '</div>');
    by('modal').querySelector('[data-act="' + (purpose === 'email' ? 'contract-review-email' : 'pdf') + '"]')?.focus();
  }
  async function openContractReview(purpose = 'download') {
    const stored = contractFile(), recordId = rec.id;
    if (!stored && rec.phase === 1 && !valid(1)) return;
    clearContractReview();
    if (stored) {
      const file = await storedFile(stored.id);
      if (rec?.id !== recordId || contractFile()?.id !== stored.id)
        throw Error('Uložená smlouva se mezitím změnila. Otevřete náhled znovu.');
      const url = URL.createObjectURL(file.blob);
      contractReview = { recordId, storedId: stored.id, file, url };
      currentPreview = 'contract';
      contractReviewDialog('<p class="sub">' + e(stored.kind === 'contract' ? 'Uložená podepsaná smlouva' : 'Uložený podklad smlouvy') + ' · ' + e(file.name) + '</p>' +
        (signatureNeedsReview() ? '<p class="sub">Údaje karty vyžadují kontrolu podle tohoto PDF před potvrzením uzavření.</p>' : '') +
        '<iframe class="contractPdfPreview" src="' + e(url) + '" title="Náhled původního PDF smlouvy"></iframe><p class="sub">Pokud prohlížeč náhled nezobrazí, použijte Stáhnout PDF.</p>', purpose);
      return;
    }
    const info = structuredClone(documentInfo('contract'));
    const prepared = { recordId, info, record: structuredClone(rec), content: JSON.stringify(info) };
    contractReview = prepared;
    preview('contract', prepared, purpose);
  }
  function preview(kind, prepared = null, purpose = 'download') {
    currentPreview = kind;
    const signing = kind === 'sign',
      d = prepared?.info || documentInfo(kind, !signing);
    const statement = signing
      ? `<div class="customerStatement">${field('customerStatement', statementLabel + ' (nepovinné)', 'area', { id: 'statementAtSigning' })}<p class="sub" id="statementNotice" role="status"></p></div>`
      : '';
    const template = d.templateParagraphs.length
      ? '<section><h3>Smluvní ujednání</h3>' + d.templateParagraphs.map((text) => '<p>' + e(text) + '</p>').join('') + '</section>'
      : '';
    const paper = `<article class="paper">${kind==='contract' ? '<img class="contractBrandLogo" src="'+e(PURContractTemplate.brandLogo)+'" alt="Chytrá pěna">' : ''}<div class="cap">${kind === 'contract' ? 'Chytrá pěna · Návrh smlouvy' : 'PUR · Předání díla'}</div><h2>${e(d.heading)}</h2><p class="sub">${e(d.ref)}</p>${d.lines.map(([a, b]) => `<section><h3>${e(a)}</h3><p>${e(b)}</p></section>`).join('')}${template}${statement}<span class="mark">${e(d.notice)}</span></article>`;
    if (kind === 'contract') return contractReviewDialog(paper, purpose);
    const sign = signing
      ? `<div class="card"><div class="pad"><div class="mini"><h3>Podpis zákazníka</h3>${btn('clear', 'Smazat podpis', 'link')}</div>
 <div class="signarea"><canvas id="ink" aria-label="Plocha pro podpis"></canvas><span id="signHint">Zde se podepište prstem nebo myší</span></div>
 <p class="sub">${evidenceEnabled ? 'Podepsané PDF se uloží k zakázce ve firemní evidenci.' : 'Podepsané PDF se uloží k zakázce v tomto prohlížeči.'}</p>
 <label class="check" style="margin-top:12px"><input type="checkbox" id="assent">Potvrzuji uvedený výsledek předání a obsah tohoto záznamu.</label></div></div>`
      : '';
    dialog(
      signing ? 'Kontrola zákazníkem' : 'Kontrola protokolu',
      paper +
        sign +
        `<div class="footact">${btn('close', 'Zpět', 'secondary')}${signing ? btn('finish', 'Dokončit a stáhnout PDF', 'forest', 'file') : btn('pdf', 'Stáhnout PDF', 'forest', 'file')}</div>`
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
            if (inkReady) by('statementNotice').textContent = '';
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
  async function makeDocument(kind, pic = null, stamp = null, prepared = null) {
    const job = kind === 'job';
    const d = prepared?.info || (job ? jobDocumentInfo() : documentInfo(kind)),
      contract = kind === 'contract',
      c = prepared?.record || structuredClone(rec);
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
      : !contract && !job
        ? { text: 'Kopie bez podpisu zákazníka', bold: true, margin: [0, 14, 0, 0], color: sub }
        : { text: '' };
    const content = [
      ...(contract ? [{image:PURContractTemplate.brandLogo,fit:[519,92],margin:[0,0,0,8]}] : []),
      {
        table: {
          widths: ['*'],
          body: [
            [
              {
                fillColor: green,
                stack: [
                  {
                    text: (contract ? 'Chytrá pěna    /    ' : 'PUR    /    ') + (demo ? 'UKÁZKA' : job ? 'REALIZACE' : contract ? 'NÁVRH SMLOUVY' : 'PŘEDÁNÍ DÍLA'),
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
        margin: [0, job ? 6 : 9, 0, 0],
        stack: [
          { text: a, color: '#2a6848', bold: true, fontSize: 10, margin: [0, 0, 0, 3] },
          { text: String(b), color: green, fontSize: 10.5, margin: [0, 0, 0, 6] },
          { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 519, y2: 0, lineWidth: 0.55, lineColor: '#cadaca' }] },
        ],
      })),
      ...(d.templateParagraphs?.length
        ? [
            { text: 'Smluvní ujednání', color: green, bold: true, fontSize: 13, margin: [0, 10, 0, 6] },
            ...d.templateParagraphs.map((text) => ({ text, color: green, fontSize: 10.5, margin: [0, 0, 0, 8] })),
          ]
        : []),
      signature,
      ...(d.notice ? [{ text: d.notice, fontSize: 9, color: sub, margin: [0, 14, 0, 0] }] : []),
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
    const prefix = job ? 'Zakazkovy-list-' : contract ? 'Navrh-smlouvy-' : pic ? 'Predani-v' + serial() + '-' : 'Protokol-bez-podpisu-';
    return attachment(
      job ? 'job' : contract ? 'draft' : 'protocol',
      blob,
      prefix + c.form.no.replace(/[^A-Za-z0-9._-]/g, '-') + '.pdf'
    );
  }
  async function pdfReady() {
    if (fieldId) {
      if (!window.pdfMake) {
        for (const file of ['pdfmake.min.js', 'vfs_fonts.js']) {
          await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = '/public/pdf/' + file;
            script.onload = resolve;
            script.onerror = () => reject(Error('Nelze načíst podporu PDF. Obnovte stránku.'));
            document.head.append(script);
          });
        }
      }
      return;
    }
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
    const next = structuredClone(rec);
    const stamp = new Date().toISOString(), editor = by('statementAtSigning');
    editor.readOnly = true;
    let file;
    try {
      file = await makeDocument('sign', inkPad.canvas.toDataURL('image/png'), stamp);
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
    } finally {
      editor.readOnly = false;
    }
    inkReady = false;
    const archiveError = await publishChanges();
    close();
    render();
    const receipt = archiveError
      ? 'Protokol je uložený v tomto prohlížeči. ' + archiveError + ' Uložení můžete zopakovat na kartě zakázky.'
      : evidenceEnabled ? 'Podepsaný dokument je uložený i ve firemní evidenci.' : 'Podepsaný dokument je uložený v tomto prohlížeči.';
    dialog(
      'Protokol uložen',
      card(
        labelFor(rec.form.outcome),
        rec.form.outcome === 'clean' ? 'check' : 'info',
        '<p>' +
          e(join([rec.s.client.name, rec.s.client.worksite])) +
          '</p><p class="sub">' + e(receipt) + ' Vraťte zařízení pracovníkovi.</p>'
      ) +
        '<div class="footact">' +
        btn('close', 'Zpět pro pracovníka', 'forest', 'back') +
        '</div>'
    );
    sheet.classList.add('receipt');
    download(file);
  }
  async function storedFile(id) {
    const file = await db.file(id);
    if (!file?.blob) throw Error('Soubor se nepodařilo načíst.');
    return file;
  }
  async function fileFor(id) {
    download(await storedFile(id));
  }
  async function contractPdf(review = null) {
    if (review) {
      reviewedContract(review);
      if (review.file) return review.file;
      const file = await makeDocument('contract', null, null, review);
      reviewedContract(review);
      review.file = file;
      return file;
    }
    const stored = contractFile();
    if (stored) return storedFile(stored.id);
    if (rec.phase === 1 && !valid(1)) return null;
    return makeDocument('contract');
  }
  async function prepareEmail(kind, review = null) {
    const contract = kind === 'contract';
    if (contract && !review) return openContractReview('email');
    const source = structuredClone(rec), savedContract = contractFile();
    const offer = source.documents.find((f) => f.kind === 'offer');
    const first = contract ? await contractPdf(review) : await storedFile(offer.id);
    if (!first) return;
    const attachments = [first];
    if (contract && offer) attachments.push(await storedFile(offer.id));
    if (rec?.id !== source.id) throw Error('Otevřená zakázka se změnila. Připravte e-mail znovu.');
    if (review) reviewedContract(review);
    const title = contract ? (savedContract?.kind === 'contract' ? 'Smlouva ' :
      source.phase === 1 ? 'Návrh smlouvy ' : 'Podklad smlouvy ') + source.form.no : 'Nabídka ' + source.s.no;
    const body = 'Dobrý den,\n\nv příloze posíláme dokumenty k zakázce ' + source.reference + '.\n\nS pozdravem\n' + source.s.supplier.name;
    const email = PUROrders.contactLinks(source.s.client, source.s.client.worksite).email;
    const shareData = { title, text: body, files: attachments.map((f) => new File([f.blob], f.name, { type: 'application/pdf' })) };
    const canShare = typeof navigator.share === 'function' && navigator.canShare?.(shareData);
    clearContractReview();
    currentPreview = '';
    mailDraft = { recordId: source.id, attachments, shareData, downloaded: new Set() };
    dialog(contract ? 'Připravit e-mail se smlouvou' : 'Připravit e-mail s nabídkou',
      `<label class="field"><span>Příjemce</span><input id="mailTo" type="email" value="${e(email)}" autocomplete="email"></label>
 <div class="docs">${attachments.map((file, i) => btn('mail-attachment-' + i, e(file.name), 'link', 'file')).join('')}</div>
 <div class="footact">${canShare ? btn('mail-share', 'Sdílet přílohy', 'secondary') : ''}${btn('mail-open', 'Otevřít e-mail', 'forest')}</div>
 <p id="mailHint" class="sub" role="status">${canShare ? 'Při sdílení vyberte poštovní aplikaci.' : 'Přílohy přidejte do rozepsaného e-mailu.'} Aplikace e-mail neodesílá; odeslání potvrdíte ve své poště.</p>`);
  }
  function mailAttachment(index) {
    const file = mailDraft.attachments[index];
    if (file) {
      download(file);
      mailDraft.downloaded.add(index);
    }
  }
  function openMail() {
    if (mailDraft?.recordId !== rec?.id) throw Error('Otevřená zakázka se změnila. Připravte e-mail znovu.');
    const recipient = by('mailTo');
    if (!recipient.reportValidity()) return;
    if (!mailDraft.downloaded.has(0)) mailAttachment(0);
    const { title, text } = mailDraft.shareData;
    const link = document.createElement('a');
    link.href = 'mailto:' + encodeURIComponent(recipient.value.trim()).replace('%40', '@') +
      '?subject=' + encodeURIComponent(title) + '&body=' + encodeURIComponent(text);
    document.body.append(link);
    link.click();
    link.remove();
    by('mailHint').textContent = mailDraft.attachments.length > 1
      ? 'Přiložte smlouvu a přijatou nabídku. Nabídku stáhnete druhým odkazem výše.'
      : 'Do rozepsaného e-mailu přiložte stažené PDF.';
  }
  async function shareMail() {
    try {
      await navigator.share(mailDraft.shareData);
    } catch (error) {
      if (error?.name !== 'AbortError')
        by('mailHint').textContent = 'Sdílení se nepodařilo. Použijte Otevřít e-mail a přiložte PDF.';
    }
  }
  async function confirmContract() {
    if (rec.phase !== 1 || !valid(1)) return;
    const review = PUROrders.signedContractReview(rec);
    const closure = { recordId: rec.id, snapshot: PUROrders.contractSnapshot(rec),
      documentId: review?.document.id || null, reconcile: Boolean(review && !review.confirmed) };
    clearContractReview();
    let content = `<p>Byla smlouva <b>${e(rec.form.no)}</b> se zákazníkem <b>${e(rec.s.client.name)}</b> skutečně uzavřena?</p>`;
    if (closure.reconcile) {
      const file = await storedFile(review.document.id);
      if (rec.id !== closure.recordId || JSON.stringify(PUROrders.contractSnapshot(rec)) !== JSON.stringify(closure.snapshot))
        throw Error('Údaje smlouvy se změnily. Zkontrolujte je a potvrzení otevřete znovu.');
      const url = URL.createObjectURL(file.blob);
      contractReview = { url };
      const labels = { no: 'Číslo smlouvy', accepted: 'Datum přijetí', billing: 'Adresa objednatele',
        contractTerm: 'Sjednaná lhůta', extra: 'Podmínky na místě', template: 'Znění smlouvy', bank: 'Bankovní spojení' };
      const changes = review.snapshot ? Object.entries(labels).filter(([key]) => review.snapshot[key] !== closure.snapshot[key])
        .map(([key, label]) => row(label, (review.snapshot[key] || '—') + ' → ' + (closure.snapshot[key] || '—'))).join('') : '';
      content = '<p>Údaje karty se změnily po přiložení podpisu nebo u staršího PDF nebyly zaznamenané. Původní PDF zůstalo beze změny.</p>' + changes +
        '<iframe class="contractPdfPreview" src="' + e(url) + '" title="Podepsané PDF ke kontrole údajů"></iframe>' +
        '<p class="sub">Pokud PDF aktuálním údajům neodpovídá, vraťte se a opravte údaje nebo přiložte správné podepsané PDF. Původní soubor zůstane v historii.</p>' +
        '<label class="check"><input type="checkbox" id="contractMatchesPdf">Zkontroloval(a) jsem podepsané PDF. Aktuální údaje karty odpovídají uzavřené smlouvě.</label>';
    }
    contractClosure = closure;
    currentPreview = 'contract-closure';
    dialog(closure.reconcile ? 'Zkontrolovat podepsanou smlouvu' : 'Potvrzení uzavření smlouvy', content +
      '<div class="footact">' + btn('close', 'Zpět') + btn('record-contract', closure.reconcile ? 'Potvrdit shodu a uzavření' : 'Ano, smlouva uzavřena', 'forest', 'check') + '</div>');
    if (closure.reconcile) {
      const button = by('modal').querySelector('[data-act="record-contract"]');
      button.disabled = true;
      by('contractMatchesPdf').oninput = by('contractMatchesPdf').onchange = () => { button.disabled = !by('contractMatchesPdf').checked; };
    }
  }
  async function recordContract() {
    if (rec.phase !== 1 || !valid(1)) return;
    const closure = contractClosure;
    const unchanged = () => closure && rec.id === closure.recordId &&
      JSON.stringify(PUROrders.contractSnapshot(rec)) === JSON.stringify(closure.snapshot) &&
      (PUROrders.signedContractReview(rec)?.document.id || null) === closure.documentId;
    if (!unchanged()) throw Error('Údaje smlouvy se od otevření potvrzení změnily. Zkontrolujte je znovu.');
    if (closure.reconcile && !by('contractMatchesPdf')?.checked) return issue('Nejdřív potvrďte kontrolu podepsaného PDF a aktuálních údajů.');
    const next = structuredClone(rec);
    next.phase = 2;
    if (closure.reconcile) next.contractReconciliations = [...(next.contractReconciliations || []),
      { documentId: closure.documentId, at: new Date().toISOString(), snapshot: structuredClone(closure.snapshot) }];
    const prepared = { info: structuredClone(documentInfo('contract')), record: structuredClone(rec) };
    const draft = await makeDocument('contract', null, null, prepared);
    if (!unchanged()) throw Error('Údaje smlouvy se během přípravy změnily. Uzavření nebylo potvrzeno; zkontrolujte je znovu.');
    await commit(next, closure.reconcile ? 'Po kontrole podepsaného PDF potvrzena shoda údajů a uzavření smlouvy' : 'Potvrzeno uzavření smlouvy', [draft]);
    close();
    if (isScheduled(rec)) calendarDate = visit(rec).from;
    render();
  }
  async function handover(kind) {
    const form = actualForm();
    if (rec.phase < 2 || !valid(2, form) || !valid(3, form)) return;
    if (kind === 'sign' && rec.phase === 2) {
      const next = structuredClone(rec);
      next.phase = 3;
      next.form = form;
      await commit(next, 'Připraveno k předání');
      render(false);
    }
    preview(kind);
  }
  const visitDuration = (v) => v.from && v.to ? Math.max(0, (dateAt(v.to) - dateAt(v.from)) / 86400000) : 0;
  function visitDraft(c, start) {
    const v = visit(c);
    const duration = visitDuration(v);
    return {
      to: duration ? offsetDate(start, duration) : '',
      time: v.time,
      team: visitTeam(c),
      workerId: c.visit?.workerId || '',
    };
  }
  function visitFields(start,v){return ` <label class="field">Datum výjezdu<input type="date" id="start" required value="${e(start)}"></label>
 <label class="field">Poslední den<input type="date" id="end" value="${e(v.to)}"></label>
 <label class="field">Čas příjezdu<input type="time" id="arrival" value="${e(v.time)}"></label>
 <label class="field">Posádka<input id="team" maxlength="130" value="${e(v.team)}"></label>
 ${staff.length ? `<label class="field fullcol">Přidělit aplikátorovi<select id="workerId"><option value="">Bez přiřazení</option>${staff.map(a => '<option value="' + e(a.id) + '"' + (a.id === v.workerId ? ' selected' : '') + '>' + e(a.name) + '</option>').join('')}</select></label>` : ''}`;}
  function preparationPlan(){
    const v=visit(rec), worker=staff.find(a=>a.id===rec.visit?.workerId);
    if(!canSchedule(rec))return card('Plánování realizace','date',row('Termín',v.from?visitText(v):'Bez termínu')+row('Aplikátor',worker?.name||'Nepřiřazen')+row('Posádka',visitTeam(rec)||'Neuvedena')+(!rec.cancelled&&!signedOff()?'<p class="sub">Termín lze uložit po potvrzení smlouvy.</p>':''));
    const start=v.from||localDate(), draft=visitDraft(rec,start), payment=PUROrders.paymentSummary(rec);
    return card('Plánování realizace','date',`<div id="inlinePreparation"><input type="hidden" id="scheduleJob" value="${e(rec.id)}"><div class="two plannerFields">${visitFields(start,draft)}</div><div id="collision"></div><p id="planningError" class="failure" role="alert" hidden></p>${payment.advanceDue>0?'<p class="sub">Záloha dosud není plně uhrazena. Termín lze naplánovat předběžně.</p>':''}<p class="sub">${staff.length?'Vyberte odpovědného aplikátora; další členy uveďte do posádky.':'Evidence aplikátorů není dostupná. Posádku lze uvést ručně.'}</p>${btn('move','Uložit termín a posádku','forest','date')}</div>`);
  }
  async function planVisit(start, preferredId = '') {
    if (by('scheduleJob') && !preferredId) {
      const duration = visitDuration(readVisit());
      by('start').value = start;
      by('end').value = duration ? offsetDate(start, duration) : '';
      updatePlanner();
      return;
    }
    if (!by('calendarDays')) {
      calendarDate = start;
      showAllJobs = false;
      await listCases();
    } else await refresh();
    const choices = data.cases.filter(canSchedule).sort((a, b) =>
      Number(Boolean(visit(a).from)) - Number(Boolean(visit(b).from)) ||
      a.s.client.name.localeCompare(b.s.client.name, 'cs')
    );
    const selected = choices.find((c) => c.id === preferredId) || choices[0];
    const panel = by('visitPlanner');
    let body;
    if (selected) {
      const v = visitDraft(selected, start);
      body = `<div class="two plannerFields"><label class="field fullcol"><span>Zakázka</span><select id="scheduleJob" required>${
        choices.map((c) => `<option value="${e(c.id)}" ${c === selected ? 'selected' : ''}>${e(join([
        c.s.client.name, c.s.client.worksite, visit(c).from ? visitText(visit(c)) : 'Bez termínu',
      ]))}</option>`).join('')
    }</select></label>
 ${visitFields(start,v)}
 </div><div id="collision"></div><p id="planningError" class="failure" role="alert" hidden></p>
 <div class="orderActions plannerActions">${btn('move', 'Uložit termín', 'forest', 'date')}${btn('close-planner', 'Zavřít', 'link')}</div>`;
    } else {
      body = `<p class="sub">K naplánování je potřeba zakázka s potvrzenou smlouvou.</p>
 <div class="orderActions plannerActions">${btn('offer-editor', 'Zákazník a nabídka', 'forest', 'next')}${btn('close-planner', 'Zavřít', 'link')}</div>`;
    }
    panel.innerHTML = `<div class="cardhead"><h2 id="planHeading" tabindex="-1">${selected && isScheduled(selected) ? 'Změnit termín výjezdu' : 'Naplánovat výjezd'}</h2></div><div class="pad">${body}</div>`;
    panel.hidden = false;
    if (selected) {
      by('scheduleJob').onchange = () => {
        const job = planningJob();
        const next = visitDraft(job, by('start').value || start);
        by('end').value = next.to;
        by('arrival').value = next.time;
        by('team').value = next.team;
        if (by('workerId')) by('workerId').value = next.workerId;
        by('planHeading').textContent = isScheduled(job) ? 'Změnit termín výjezdu' : 'Naplánovat výjezd';
        updatePlanner();
      };
      by('start').oninput = by('end').oninput = by('team').oninput = updatePlanner;
      if (by('workerId')) by('workerId').onchange = updatePlanner;
      updatePlanner();
    }
    renderCalendar();
    by('planHeading').focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest' });
  }
  const planningJob = () => data.cases.find((c) => c.id === by('scheduleJob').value);
  function markPlanningDate(date) {
    if(!by('calendarDays'))return;
    by('calendarDays').querySelectorAll('.calendarBooking').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.act === 'book-' + date));
    });
  }
  function updatePlanner() {
    const v = readVisit();
    by('planningError').hidden = true;
    markPlanningDate(v.from);
    const overlaps = PUROrders.scheduleOverlaps(data.cases, { id: planningJob().id, visit: v });
    const conflicts = overlaps.filter(item => item.collision);
    const parallel = overlaps.filter(item => !item.collision);
    const describe = ({job, unassigned}) => job.s.client.name + ' · ' + visitText(visit(job)) + (unassigned ? ' · posádka není úplně přiřazena' : '');
    by('collision').innerHTML = (conflicts.length ? note('Stejná posádka nebo aplikátor už má výjezd', conflicts.map(describe).join(', '), true) : '') +
      (parallel.length ? note('Souběžné zakázky', parallel.map(describe).join(', ')) : '');
  }
  function closePlanner() {
    const date = by('start')?.value;
    by('visitPlanner').hidden = true;
    by('visitPlanner').innerHTML = '';
    markPlanningDate('');
    by('calendarDays').querySelector('[data-act="book-' + date + '"]')?.focus({ preventScroll: true });
  }
  function planningError(message) {
    const error = by('planningError');
    error.textContent = message;
    error.hidden = false;
  }
  function readVisit() {
    const from = by('start').value;
    const workerId = by('workerId')?.value ?? planningJob()?.visit?.workerId;
    return { from, to: by('end').value || from, time: by('arrival').value, team: by('team').value.trim(),
      ...(workerId ? { workerId } : {}) };
  }
  async function moveVisit() {
    const v = readVisit();
    if (!v.from || !v.to || v.to < v.from) return planningError('Zkontrolujte začátek a konec výjezdu.');
    const job = planningJob();
    const inline=Boolean(by('inlinePreparation'));
    if (!canSchedule(job)) return planningError('U této zakázky nelze termín uložit.');
    const next = structuredClone(job);
    next.visit = v;
    const previous = visit(job);
    const event = previous.from ? 'Přesun výjezdu · ' + visitText(previous) + ' → ' : 'Výjezd naplánován · ';
    await commit(next, event + visitText(v));
    const archiveError = await publishChanges();
    calendarDate = v.from;
    if(inline)render(false);else await listCases();
    if (archiveError) warn('Termín je uložený v tomto prohlížeči. ' + archiveError + ' Uložení zopakujte v kartě zakázky.');
  }
  async function revision() {
    if (!signedOff() || !confirm('Založit další předání? Původní podepsaný dokument zůstane v archivu.'))
      return;
    const next = structuredClone(rec);
    next.phase = 2;
    Object.assign(next.form, {
      outcome: '', remark: '', customerStatement: '', due: '', delivery: '', person: next.s.client.name, scopeConfirmation: '',
    });
    await commit(next, 'Založeno další předání');
    render();
  }
  async function upload(batch, agreement, selection) {
    if (!batch.length || signedOff() || rec.cancelled) return;
    if (rec.id !== selection.recordId) throw Error('Otevřená zakázka se změnila. Vyberte soubor znovu u správné zakázky.');
    uploading = true;
    updateRecordStatus();
    try {
      const files = [];
      for (const file of batch) {
        if (!file.size || file.size > 12 * 1024 * 1024) throw Error('Soubor musí mít velikost do 12 MB.');
        const type = await attachmentMime(file, !agreement);
        if (!type) throw Error(agreement ? 'Vyberte soubor PDF.' : 'Vyberte fotografii JPG, PNG nebo WebP.');
        const attached = attachment(agreement ? 'contract' : 'photo', file, file.name);
        if (agreement) attached.contractSnapshot = structuredClone(selection.snapshot);
        files.push(attached);
      }
      // Reading files may take time, so allow edits until their final transaction.
      // Lock before flushing so no later input can append an unawaited autosave.
      const controls = [...by('stage').querySelectorAll('input,textarea,select')].filter(input => !input.disabled);
      controls.forEach(input => { input.disabled = true; });
      try {
        await flushed();
        if (rec.id !== selection.recordId || signedOff() || rec.cancelled)
          throw Error('Otevřená zakázka se změnila. Vyberte soubor znovu u správné zakázky.');
        await commit(structuredClone(rec), agreement ? 'Přiložena smlouva' : 'Přiloženy fotografie', files);
        render(false);
      } finally {
        controls.forEach(input => { if (input.isConnected) input.disabled = false; });
      }
    } finally {
      uploading = false;
      updateRecordStatus();
    }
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
    const plannedEnd = visit(rec).to;
    if (
      ['by', 'workDate', 'done', 'depth', 'packs', 'rest', 'cycles'].some((k) => f[k]) &&
      !confirm('Nahradit údaje o realizaci ukázkovými hodnotami?')
    )
      return;
    Object.assign(f, {
      by: 'Jan Ukázkový',
      done: String(s.qty),
      depth: String(s.depth),
      workDate: plannedEnd && plannedEnd <= localDate() ? plannedEnd : localDate(),
      change: '',
      scopeConfirmation: '',
    });
    if (s.type === 'URSA') {
      f.packs = String(s.plan.packs);
      f.rest = '0.5';
    } else if (s.u !== 'cyklů') {
      f.cycles = String(Math.round(s.plan.cycles * 1.01));
    }
    save();
    render(false);
  }

  async function action(a) {
    if (a === 'close') {
      if(by('caseText')?.value.trim()&&!confirm('Zahodit rozepsaný e-mail?'))return;
      if (!inkReady || confirm('Zavřením se rozepsaný podpis smaže. Zavřít?')) close();
      return;
    }
    if (a === 'clear') {
      inkPad?.clear();
      return;
    }
    if(a==='conflict-export'&&office&&!fieldId)return exportComparedVersions();
    if(a==='conflict-refresh'&&comparedVersions&&office&&!fieldId)return compareJobVersions(comparedVersions.id);
    if (a === 'retry-job' && rec) {
      if(office&&!fieldId&&evidenceEnabled&&currentSaveState()?.state==='conflict')return compareJobVersions(rec.id);
      if (saveError) await save();
      await flushed();
      if (evidenceEnabled) {
        try { await saveEvidence(); }
        catch (error) { jobStatus(rec.id, error.code==='CONFLICT'?'conflict':'error', 'Uloženo jen v tomto zařízení. ' + error.message); }
      }
      return;
    }
    await flushed();
    if (a==='contract-a4-open' && office && rec?.phase===1 && !rec.cancelled) { by('stage').querySelector('[data-tab="Smlouva"]')?.click(); return; }
    if (['contract-a4-pdf','contract-a4-docx','contract-a4-version'].includes(a) && office && rec?.phase===1 && !rec.cancelled && !contractFile()) {
      if(contractTemplatePending())return warn('Nejdříve uložte změny smluvního textu.');
      if(!valid(1))return;
      const info=structuredClone(documentInfo('contract')), record=structuredClone(rec), content=JSON.stringify(info);
      if(a==='contract-a4-docx')return download({name:'Navrh-smlouvy-'+record.form.no.replace(/[^A-Za-z0-9._-]/g,'-')+'.docx',blob:PURContractTemplate.exportDocx(info)});
      const file=await makeDocument('contract',null,null,{info,record});
      if(rec?.id!==record.id || contractFile() || JSON.stringify(documentInfo('contract'))!==content)throw Error('Údaje se změnily. Otevřete smlouvu znovu.');
      if(a==='contract-a4-version'){
        const version=rec.documents.filter(x=>x.kind==='draft').length+1;
        file.name='Navrh-smlouvy-'+record.form.no.replace(/[^A-Za-z0-9._-]/g,'-')+'-V'+String(version).padStart(2,'0')+'.pdf';
        await commit(structuredClone(rec),'Uložena verze smlouvy V'+String(version).padStart(2,'0'),[file]);render(false);return;
      }
      clearContractReview();currentPreview='contract';const url=URL.createObjectURL(file.blob);
      contractReview={recordId:record.id,info,record,content,file,url};
      return contractReviewDialog('<iframe class="contractPdfPreview" src="'+e(url)+'" title="Skutečné stránky A4"></iframe><p class="sub">Toto PDF je totožné se souborem ke stažení a přípravě e-mailu.</p>','download');
    }
    if(a==='contract-a4-outline' && office && rec?.phase===1 && !rec.cancelled && !contractFile()){
      const input=by('contractA4Template');if(!input)return;
      if(input.value.trim()&&!confirm('Nahradit rozepsaný text úplným vzorem Chytrá pěna?'))return;
      input.value=PURContractTemplate.outline;input.focus();return;
    }
    if (a==='contract-a4-edit' && office && rec?.phase===1 && !rec.cancelled) { const edit=by('editContract');if(edit){edit.hidden=false;edit.scrollIntoView({block:'start'});} by('f-billing')?.focus(); return; }
    if(a==='contract-a4-cancel-text'&&office&&rec?.phase===1&&!rec.cancelled){const input=by('contractA4Template');if(input&&(!contractTemplatePending()||confirm('Zrušit neuložené změny smluvního textu? Ostatní údaje zůstávají uloženy.'))){input.value=rec.contractTemplate||'';by('editContract').hidden=true;by('officeContract').scrollIntoView({block:'start'});}return;}
    if (['contract-a4-save','contract-a4-finish'].includes(a) && office && rec?.phase===1 && !rec.cancelled && !contractFile()) {
      const input=by('contractA4Template'); if(!input)return;
      let text; try{text=PURContractTemplate.validate(input.value);}catch(error){return warn(error.message);}
      if(text !== (rec.contractTemplate||'')){const next=structuredClone(rec);next.contractTemplate=text;await commit(next,'Upraveno znění konceptu smlouvy');input.value=text;refreshContractA4();}
      await flushed(); if(evidenceEnabled) await saveEvidence(); by('problem').hidden=true; if(by('editContract'))by('editContract').hidden=true;by('officeContract')?.scrollIntoView({block:'start'}); return;
    }
    if (['contract','email-contract','confirm','record-contract','back-overview','jobs-home'].includes(a) && contractTemplatePending()) return warn('Nejdříve uložte změny smluvního textu tlačítkem Uložit koncept.');
    if(a==='extra-add'||a==='settlement-cost'||a.startsWith('extra-approve-')||a.startsWith('extra-void-')){
      if(!office||fieldId||!rec||rec.cancelled)return;
      const next=structuredClone(rec),at=new Date().toISOString();let label;
      if(a==='extra-add'){next.extras=next.extras||[];if(next.extras.length>=200)throw Error('Limit víceprací.');next.extras.push(PUROrders.extraEntry({description:by('extraDescription').value,net:by('extraNet').value,vat:by('extraVat').value},crypto.randomUUID(),at));label='Zapsána vícepráce';}
      else if(a==='settlement-cost'){const raw=by('settlementCost').value;if(raw&&!/^\d+(?:\.\d{1,2})?$/.test(raw))throw Error('Neplatné náklady.');next.form.actualCost=raw;label='Uloženy skutečné náklady';}
      else{const approve=a.startsWith('extra-approve-'),id=a.slice((approve?'extra-approve-':'extra-void-').length),x=next.extras?.find(v=>v.id===id);if(!x||x.voided||approve&&x.approved)return;if(!confirm(approve?'Potvrzujete, že zákazník vícepráci schválil?':'Stornovat vícepráci?'))return;if(approve){x.approved=true;x.approvedAt=at;label='Potvrzeno schválení vícepráce';}else{x.voided=at;label='Stornována vícepráce';}}
      await commit(next,label);render(false);return;
    }
    if (a==='payment-add'||a==='readiness-save'||a.startsWith('payment-void-')) {
      if(!office||fieldId||!rec||rec.cancelled)return;
      const next=structuredClone(rec);const at=new Date().toISOString();let label;
      if(a==='payment-add'){
        const entry=PUROrders.paymentEntry({amount:by('paymentAmount').value,date:by('paymentDate').value,method:by('paymentMethod').value,note:by('paymentNote').value},crypto.randomUUID(),at);
        next.payments=next.payments||[];if(next.payments.length>=200)throw Error('Dosažen limit evidence plateb.');next.payments.push(entry);label='Zapsána přijatá platba';
      }else if(a.startsWith('payment-void-')){
        const entry=next.payments?.find(x=>x.id===a.slice('payment-void-'.length));if(!entry||entry.voided)return;
        if(!confirm('Stornovat záznam platby? Původní záznam zůstane v historii.'))return;entry.voided=at;label='Stornován záznam platby';
      }else{
        next.readiness={checks:Object.fromEntries(Object.keys(PUROrders.readinessKeys).map(k=>[k,by('ready-'+k).checked])),note:by('readinessNote').value.slice(0,2000),checkedAt:at};label='Uložena kontrola připravenosti';
      }
      await commit(next,label);render(false);return;
    }
    if (fieldId && ['quote', 'offer-editor', 'all-jobs', 'jobs-home', 'worker-calendar'].includes(a)) return;
    if (['quote', 'offer-editor', 'ux-exit', 'jobs-home', 'back-overview', 'list', 'all-jobs', 'worker-calendar', 'reschedule'].includes(a)
        && !confirmAttachmentDiscard()) return;
    if (!fieldId && a==='ux-exit') {workerCalendar=false; return listCases();}
    if (offerView && a.startsWith('ux-info-')) return offerDetails(a.slice('ux-info-'.length));
    if (offerView && a.startsWith('ux-saved-pdf-')) return offerDownload(a.slice('ux-saved-pdf-'.length));
    if (offerView && a.startsWith('ux-complete-')) {
      const row=selectedVersion(a.slice('ux-complete-'.length));
      if (await window.purDrafts.newRevision(row)) {
        showQuote();
        showWorkspaceTab('customer');
        notify('Doplňte chybějící údaje a uložte novou verzi nabídky. Původní PDF zůstalo zachované.');
      }
      return;
    }
    if (offerView && a === 'new-offer') {
      if (await window.purDrafts.create()) showQuote();
      return;
    }
    if (offerView && a.startsWith('draft-open-')) {
      if (await window.purDrafts.open(a.slice('draft-open-'.length))) showQuote();
      return;
    }
    if (offerView && a.startsWith('offer-job-')) {
      const id = a.slice('offer-job-'.length);
      await refresh();
      selectBook(false);
      const local = data.cases.find(job => job.id === id);
      const remote = summaries?.find(job => job.id === id);
      if (remote && local?.evidence && local.evidence.localVersion === local.version && remote.version > local.evidence.version) return openEvidence(id);
      return local ? loadCase(local) : openEvidence(id);
    }
    if (offerView && a==='ux-csv') {
      const records=savedOffers;
      if(records.length)downloadOfferPdf(new File([PURStorage.archiveCsv(records)],'PUR-nabidky-'+localDate()+'.csv',{type:'text/csv;charset=utf-8'}));
      return;
    }
    if (offerView && a.startsWith('ux-remove-')) {
      const id=a.slice('ux-remove-'.length);
      if(!confirm(evidenceEnabled ? 'Smazat tuto nabídku i z firemního seznamu?' : 'Smazat tuto uloženou nabídku? Rozpracovaná kalkulace zůstane beze změny.'))return;
      await ensureUnconverted(id);
      await ensureOfferUnsent(id);
      PURStorage.removeFromArchive(storage,id);
      workspaceChanged();
      renderArchive();close();return loadRegister();
    }
    if (a === 'worker-calendar') {
      if (protectedView) return;
      workerCalendar = true;
      showAllJobs = false;
      return listCases();
    }
    if (a === 'jobs-home' || a === 'back-overview') return listCases();
    if (a === 'list' || a === 'all-jobs') {
      showAllJobs = a === 'all-jobs';
      remember();
      return listCases();
    }
    if (a === 'calendar-month' || a === 'calendar-week') {
      calendarMode = a === 'calendar-month' ? 'month' : 'week';
      return refreshCalendar();
    }
    if (a === 'calendar-today' || a === 'next-period' || a === 'previous-period') {
      const direction = a === 'next-period' ? 1 : -1;
      calendarDate = a === 'calendar-today' ? localDate() :
        showMonth() ? offsetMonth(calendarDate, direction) : offsetDate(calendarDate, direction * 7);
      return refreshCalendar();
    }
    if (a === 'quote' || a === 'offer-editor') {
      showQuote();
      if (a === 'offer-editor') showWorkspaceTab('customer');
      return;
    }
    if (!workerCalendar && a.startsWith('book-') && by('calendarDays'))
      return planVisit(a.slice('book-'.length));
    if (!workerCalendar && a === 'close-planner') return closePlanner();
    if (!workerCalendar && a === 'move' && by('scheduleJob')) return moveVisit();
    if (offerView && !workerCalendar && a.startsWith('quote-accept-')) return pick(a.slice('quote-accept-'.length));
    if (offerView && !workerCalendar && ['quote-open-', 'quote-revise-', 'quote-duplicate-'].some(prefix => a.startsWith(prefix))) {
      const prefix = ['quote-open-', 'quote-revise-', 'quote-duplicate-'].find(prefix => a.startsWith(prefix));
      const id = a.slice(prefix.length);
      const saved = PURStorage.readArchive(storage).find(row => row.id === id);
      if (!saved) throw Error('Tato nabídka už není v seznamu.');
      const opened = prefix === 'quote-duplicate-' ? await window.purDrafts.duplicate(saved) : await window.purDrafts.newRevision(saved);
      if (opened) showQuote();
      return;
    }
    if (mailDraft) {
      if (a === 'mail-open') return openMail();
      if (a === 'mail-share') return shareMail();
      if (a.startsWith('mail-attachment-')) return mailAttachment(Number(a.slice('mail-attachment-'.length)));
    }
    if (evidenceEnabled) {
      if (a === 'refresh-register' && by('entries')) {
        invalidateEvidenceIndex();
        await retryLocalJobs();
        await refresh();
        return loadRegister({ refreshWorkspace: true });
      }
      if (a === 'evidence-save' && rec) {
        await saveEvidence();
        if (!office) render(false);
        return;
      }
      if (a.startsWith('evidence-open-')) {const id=a.slice('evidence-open-'.length);const local=await db.get(id);if(office&&!fieldId&&local&&local.version!==local.evidence?.localVersion)return compareJobVersions(id);return openEvidence(id);}
      if (a.startsWith('evidence-file-')) {
        const meta = evidencePreview?.documents.find((doc) => a === 'evidence-file-' + doc.id);
        if (meta) {
          const response = await evidenceRequest(evidenceFilePath(evidencePreview.id, meta.id));
          const file = { ...meta, blob: await response.blob() };
          return download(file);
        }
      }
    }
    const officeEntry = a.startsWith('office-');
    if (officeEntry || a.startsWith('open-')) {
      await refresh();
      const id = a.slice(officeEntry ? 'office-'.length : 'open-'.length);
      const local = data.cases.find((c) => c.id === id);
      const shared = calendarEvidence.get(id);
      if (fieldId && !shared && !local) return;
      if (shared && (!local || (local.version === local.evidence?.localVersion && shared.version > local.evidence.version)))
        return openEvidence(id, officeEntry);
      return loadCase(local);
    }
    if (!rec) return;
    if (a === 'jump-work' || a === 'jump-contract' || a === 'edit-scope') {
      const target = by(a === 'jump-work' ? 'work' : a === 'jump-contract' ? 'officeContract' : 'workNotes');
      if (target) {
        const tab=target.closest('.purJobPanel');if(tab) [...by('stage').querySelectorAll('.purJobJump [data-tab]')].find(el=>el.dataset.tab===tab.dataset.jobPanel)?.click();
        const parent = target.closest('details');
        if (parent) parent.open = true;
        if (a === 'edit-scope') target.open = true;
        target.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
        (target.querySelector('input:not([disabled]),button:not([disabled]),summary') || target).focus({ preventScroll: true });
      }
      return;
    }
    if(office&&document.getElementById('purMailNav')){
      if(a==='case-mail-load')return loadCaseMail();
      if(a==='case-mail-new')return openCaseCompose();
      if(a==='case-mail-send')return sendCaseCompose();
      if(a.startsWith('case-mail-reply-')){const m=caseMailRows[Number(a.slice(16))];if(m)return openCaseCompose(m);return;}
      if(a.startsWith('doc-mail-')){const id=a.slice(9);if(rec.documents.some(f=>f.id===id))return openCaseCompose(null,await storedFile(id));return;}
    }
    if(office&&a.startsWith('doc-preview-')){const id=a.slice(12);if(rec.documents.some(f=>f.id===id))return previewStored23(id);return;}
    if (a.startsWith('doc-')) {
      const file = rec.documents.find((f) => f.id === a.slice(4));
      if (file && (office || fieldDocument(file))) return fileFor(file.id);
      return;
    }
    if (a === 'pdf') {
      if (currentPreview === 'contract') {
        const review = reviewedContract();
        const file = await contractPdf(review);
        reviewedContract(review);
        return download(file);
      }
      return download(await makeDocument(currentPreview));
    }
    if (a === 'contract-review-email' && office) return prepareEmail('contract', reviewedContract());
    if (office) {
      if (a === 'download-offer') return fileFor(rec.documents.find((f) => f.kind === 'offer').id);
      if (a === 'contract') return openContractReview();
      if(a==='email-offer'&&document.getElementById('purMailNav')){
        const quoteId=rec.archiveId||rec.s?.offerVersion?.archiveId;
        if(!quoteId){notify('Archivovanou nabídku nelze otevřít v centru pošty.');return;}
        location.assign('/mail-client?offerId='+encodeURIComponent(quoteId));return;
      }
      if (a === 'email-offer' || a === 'email-contract') return prepareEmail(a.slice('email-'.length));
      if (rec.cancelled) return;
      if (a === 'confirm') return confirmContract();
      if (a === 'record-contract') return recordContract();
      if (a === 'reschedule' && canSchedule(rec)) return planVisit(visit(rec).from || localDate(), rec.id);
      if (a === 'cancel' && rec.phase <= 2 && confirm('Označit zakázku jako zrušenou? Dokumenty zůstanou v archivu.')) {
        const next = structuredClone(rec);
        next.cancelled = true;
        await commit(next, 'Zakázka zrušena');
        render();
      }
    }
    if (rec.cancelled || !showRealization()) return;
    if ((a === 'again' || a === 'latest-protocol') && signedOff() && latestProtocol())
      return fileFor(latestProtocol().id);
    if (a === 'revision') return revision();
    if (signedOff()) return;
    switch (a) {
      case 'example':
        if (demo) {
          rec.phase = 2;
          applyExample();
        }
        break;
      case 'sign':
      case 'unsigned':
        return handover(a);
      case 'job-pdf':
        return download(await makeDocument('job'));
      case 'finish':
        if (currentPreview === 'sign' && rec.phase === 3) return finish();
        break;
    }
  }
  async function run(fn) {
    if (working) return;
    working = true;
    host.setAttribute('aria-busy', 'true');
    try {
      await fn();
    } catch (err) {
      document.documentElement.classList.remove('purRouteLoading');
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
    if (k === 'accepted' && rec?.phase === 1 && !rec.cancelled && !el.disabled) {
      rec.accepted = el.value;
      if (by('contractSummary')) by('contractSummary').outerHTML = contractSummary();
      refreshContractA4();
      updateSignatureStatus();
      by('problem').hidden = true;
      save();
      return;
    }
    if (el.id === 'f-scopeConfirmed' && rec && !signedOff() && !rec.cancelled) {
      if (!el.checked && rec.phase === 3) rec.phase = 2;
      if (el.checked) {
        if (rec.s.u !== 'cyklů') rec.form.done ||= String(rec.s.qty);
        rec.form.depth ||= String(rec.s.depth);
        const effective = actualForm();
        rec.form.workDate ||= effective.workDate;
      }
      rec.form.scopeConfirmation = el.checked ? PUROrders.scopeConfirmation(rec.form) : '';
      save();
      for (const key of ['done', 'depth', 'workDate']) if (by('f-' + key)) by('f-' + key).value = rec.form[key];
      const badge = by('stage').querySelector('.titlebar .state');
      if (badge) { badge.textContent = stateName(rec); badge.className = 'state ' + PUROrders.stateStyle(rec); }
      if (by('nextJobAction')) by('nextJobAction').innerHTML = office?'':nextJobAction();
      live();
      return;
    }
    if (
      !k ||
      el.disabled ||
      !rec ||
      rec.cancelled ||
      (signedOff() && k !== 'actualCost') ||
      !Object.hasOwn(rec.form, k)
    )
      return;
    const previous = rec.form[k];
    rec.form[k] = el.value;
    if (['done', 'depth', 'workDate'].includes(k)) rec.form.scopeConfirmation = '';
    if(k==='no'&&by('draftContractNo')) by('draftContractNo').textContent=el.value;
    if (['no', 'billing', 'contractTerm'].includes(k) && by('contractSummary'))
      by('contractSummary').outerHTML = contractSummary();
    if (['no','billing','contractTerm','extra'].includes(k)) refreshContractA4();
    updateSignatureStatus();
    by('problem').hidden = true;
    if (el.closest('#work') && rec.phase === 3) rec.phase = 2;
    if (k === 'workDate' && (!rec.form.delivery || rec.form.delivery === previous))
      by('f-delivery').value = rec.form.delivery = el.value;
    const badge = by('stage').querySelector('.titlebar .state');
    if (badge) { badge.textContent = stateName(rec); badge.className = 'state ' + PUROrders.stateStyle(rec); }
    if (by('nextJobAction')) by('nextJobAction').innerHTML = office?'':nextJobAction();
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
    const target = ev.target;
    if(target.id==='contractA4Zoom'){const paper=by('stage').querySelector('.contractA4Paper');if(paper&&['0.75','1','1.25'].includes(target.value))paper.style.zoom=target.value;return;}
    if (target.type !== 'file') return;
    if(target.id==='contractA4Import'){
      const file=target.files?.[0], id=rec?.id;target.value='';if(!file)return;
      run(async()=>{if(!office||rec?.phase!==1||rec.cancelled||contractFile())return;const text=await PURContractTemplate.readFile(file);if(rec?.id!==id||rec.phase!==1||contractFile())return;const input=by('contractA4Template');if(!input)return;if(input.value.trim()&&!confirm('Nahradit rozepsané smluvní znění importovaným textem?'))return;input.value=text;input.focus();});return;
    }
    const batch = Array.from(target.files);
    const agreement = target.id === 'signedContract';
    if (agreement && contractTemplatePending()) { target.value=''; warn('Nejdříve uložte změny smluvního textu.'); return; }
    const selection = { recordId: rec?.id, snapshot: agreement ? PUROrders.contractSnapshot(rec) : null };
    run(async () => {
      await flushed();
      await upload(batch, agreement, selection);
    });
  });
  sheet.addEventListener('input', (ev) => {
    if (working || currentPreview !== 'sign' || ev.target.id !== 'statementAtSigning') return;
    rec.form.customerStatement = ev.target.value;
    by('f-customerStatement').value = ev.target.value;
    by('modalError').hidden = true;
    if (inkReady || by('assent').checked) {
      inkPad.clear();
      by('statementNotice').textContent = 'Po změně vyjádření potvrďte obsah protokolu a podepište ho znovu.';
    }
    save();
  });
  sheet.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    run(() => action('close'));
  });
  function restoreContext(saved) {
    if (!saved) return;
    ({ calendarMode, calendarDate, showAllJobs, workerCalendar, filters } = saved);
    offerView=!!saved.offerView; offerSearch=saved.offerSearch||''; offerFilter=saved.offerFilter||'latest'; lastJobsList=saved.lastJobsList??true;
    jobsFilter=saved.jobsFilter||{query:'',phase:''};
    if (fieldId) { workerCalendar = true; showAllJobs = false; offerView = false; }
    else if (protectedView && workerCalendar) { workerCalendar = false; showAllJobs = true; }
  }
  window.addEventListener('popstate', (ev) => {
    if(clientView())return;
    const offersHash = !fieldId && location.hash === '#nabidky';
    const editorHash = !fieldId && !location.hash && !host.hidden;
    if (!ev.state?.purView && !offersHash && !editorHash) return;
    run(async () => {
      await flushed();
      if (!confirmAttachmentDiscard()) return remember(rec.id);
      if (!ev.state?.purView) return offersHash ? changeBook(true) : action('quote');
      if (inkReady && !confirm('Zavřením se rozepsaný podpis smaže. Zavřít?')) return remember(rec.id);
      close();
      restoreContext(ev.state.purView);
      const [, id] = location.hash.split('/');
      const job = id && !['aplikator', 'seznam'].includes(id) && await db.get(id);
      if (fieldId && job) {
        const { items } = await evidenceJson('');
        if (!items.some(item => item.id === job.id)) return listCases();
      }
      if (job && (!workerCalendar || isScheduled(job))) return loadCase(job);
      return listCases();
    });
  });
  let blockedEditorMessage = '';
  window.addEventListener('pur-editor-blocked', (event) => {
    if (host.hidden || !event.detail?.message) return;
    blockedEditorMessage = event.detail.error ? '' : event.detail.message;
    report(Error(event.detail.message));
  });
  window.addEventListener('pur-sync', () => {
    if (host.hidden || !by('entries') || workerCalendar) return;
    try { savedOffers = PURStorage.readArchive(storage); jobRows(); } catch { /* loadRegister reports damaged lists. */ }
    if (blockedEditorMessage && !window.purDrafts?.hasPending() && by('problem')?.textContent === blockedEditorMessage) {
      by('problem').hidden = true;
      blockedEditorMessage = '';
    }
  });
  wideCalendar.addEventListener('change', () => {
    if (!calendarMode && !host.hidden && by('calendarDays')) renderCalendar();
  });
  if (!fieldId) document.getElementById('uxOffer').onclick = () => {
    if (host.hidden) window.scrollTo({top: 0, behavior:'smooth'});
    else run(() => action('quote'));
  };
  if (!fieldId) document.getElementById('uxOffers').onclick=()=>run(()=>changeBook(true));
  if(!fieldId&&document.getElementById('purCalendarNav'))document.getElementById('purCalendarNav').onclick=()=>run(()=>changeBook(false,'',true));
  if (!fieldId) document.getElementById('orderList').onclick=()=>run(()=>changeBook(false));
  if (!fieldId && document.getElementById('uxCalendar')) document.getElementById('uxCalendar').onclick=()=>run(()=>changeBook(false,'',true));
  if (!fieldId) document.addEventListener('pur-saved-offer',ev=>run(()=>changeBook(true,ev.detail)));
  window.addEventListener('storage',ev=>{
    if(!fieldId&&[PURStorage.KEYS.archive,PURStorage.KEYS.drafts].includes(storage?.logicalKey ? storage.logicalKey(ev.key) : ev.key)&&offerView&&!host.hidden&&!sheet.open)run(()=>listCases());
  });
  window.addEventListener('pagehide', () => { releasePhotoUrls(); clearContractReview(); });
  window.addEventListener('pageshow', event => {
    if (!event.persisted || host.hidden || !by('recordSaveMessage')) return;
    releasePhotoUrls();
    root.querySelectorAll('.photoPreview img').forEach(image => image.remove());
    void loadPhotoPreviews();
  });
  if (evidenceEnabled) {
    const retry = () => retryLocalJobs().catch(report);
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) for (const id of scheduledWrites.keys()) queueJob(id, 0);
    });
    retry();
  }
  if (!clientView())
    run(async () => {
      if (calendarDemo) {
        await refresh();
        if (!data.cases.length) {
          const today = localDate();
          const sample = PUROrders.create(PUROrders.snapshot(state), today);
          sample.phase = 2;
          if (applicatorDemo) {
            sample.visit = { from: today, to: today, time: '08:00', team: 'Posádka 1' };
            await commit(sample, 'Ukázkový termín');
          } else {
            const pdf = { model: sample.model, number: sample.s.no };
            await buildPdfFile(pdf, () => true);
            await commit(sample, 'Ukázková zakázka k naplánování', [attachment('offer', pdf.file, pdf.file.name)]);
          }
        }
        const scheduled = data.cases.find(isScheduled);
        calendarDate = scheduled ? visit(scheduled).from : localDate();
      }
      if (fieldId) {
        restoreContext(history.state?.purView);
        return listCases();
      }
      if(!fieldId && location.hash==='#nabidky') {
        restoreContext(history.state?.purView);if(!offerView)selectBook(true);
        return listCases();
      }
      if (calendarDemo || location.hash.startsWith('#zakazky')) {
        if (!calendarDemo) await refresh();
        const [, id, view] = location.hash.split('/');
        restoreContext(history.state?.purView);
        offerView=false;
        workerCalendar = applicatorDemo || (!protectedView && (id === 'aplikator' || view === 'aplikator'));
        const oldPreview = protectedView && (id === 'aplikator' || view === 'aplikator');
        showAllJobs = !workerCalendar && (oldPreview || id === 'seznam' || (view === 'detail' && showAllJobs));
        const c = data.cases.find((c) => c.id === id);
        if (c && (!workerCalendar || isScheduled(c))) loadCase(c);
        else await listCases();
      } else if (demo) {
        showWorkspaceTab('customer');
      }
    });
})();
