// Complete, read-only exports and staged local restores. No backup can publish company data.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root, require('./storage.js'));
  else root.PURBackup = factory(root, root.PURStorage);
})(globalThis, function (root, local) {
  'use strict';
  const MiB = 1024 * 1024;
  const limits = Object.freeze({ text: 256 * MiB, binary: 160 * MiB, file: 12 * MiB, records: 20000 });
  const pointerKey = 'pur-kalkulacka-backup-active-v1';
  const copiesKey = 'pur-kalkulacka-backup-copies-v1';
  const prefix = 'pur-backup-copy:';
  const savedKeys = [...Object.values(local.KEYS)];
  const supportedTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);
  const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
  const validPdfId = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const clone = value => JSON.parse(JSON.stringify(value));
  const canonical = value => JSON.stringify(value, (key, entry) => object(entry)
    ? Object.fromEntries(Object.keys(entry).sort().map(name => [name, entry[name]])) : entry);
  const plans = new WeakMap();
  const defaultStorage = () => root.window?.localStorage || root.localStorage;
  const fail = message => { throw Error(message); };
  function readPointer(nativeStorage) {
    const text = nativeStorage?.getItem(pointerKey);
    if (text == null) return { id: null, localOnly: false, label: 'Původní data' };
    let value;
    try { value = JSON.parse(text); } catch { fail('Nelze načíst aktivní obnovenou kopii. Původní data zůstala zachovaná.'); }
    if (!object(value) || !validId(value.id) || value.localOnly !== true || typeof value.label !== 'string')
      fail('Údaj o aktivní obnovené kopii je poškozený. Původní data zůstala zachovaná.');
    return value;
  }
  function context(nativeStorage = defaultStorage(), options = {}) {
    if (!nativeStorage) fail('Úložiště v tomto prohlížeči není dostupné.');
    const current = readPointer(nativeStorage);
    const selected = Object.hasOwn(options, 'id') ? { id: options.id, localOnly: Boolean(options.id), label: options.label || '' } : current;
    if (selected.id !== null && !validId(selected.id)) fail('Neplatná identita obnovené kopie.');
    const id = selected.id;
    return { ...selected, staging: options.staging === true, nativeStorage,
      key: key => id ? prefix + id + ':' + key : key,
      databaseName: name => id ? name + '-backup-' + id : name,
      assertCurrent() {
        if (options.staging === true) return;
        if (readPointer(nativeStorage).id !== id) fail('V jiném okně byla otevřena jiná kopie dat. Obnovte tuto stránku; původní data zůstala zachovaná.');
        if (id && nativeStorage.getItem(prefix + id + ':ready') !== '1')
          fail('Tato obnovená kopie není připravená k použití nebo se odstraňuje. Otevřete jinou úplnou kopii.');
      },
    };
  }
  function storage(nativeStorage = defaultStorage(), options = {}) {
    const selected = context(nativeStorage, options);
    return { nativeStorage, copyId: selected.id,
      getItem: key => nativeStorage.getItem(selected.key(key)),
      setItem(key, value) { selected.assertCurrent(); nativeStorage.setItem(selected.key(key), String(value)); },
      removeItem(key) { selected.assertCurrent(); nativeStorage.removeItem(selected.key(key)); },
      logicalKey(key) {
        if (key === null) return null;
        if (!selected.id) return key?.startsWith(prefix) ? undefined : key;
        const start = prefix + selected.id + ':';
        return key?.startsWith(start) ? key.slice(start.length) : undefined;
      },
      assertCurrent: selected.assertCurrent,
    };
  }
  const isLocalCopy = nativeStorage => context(nativeStorage).localOnly;
  function listCopies(nativeStorage = defaultStorage()) {
    let copies;
    try { copies = JSON.parse(nativeStorage.getItem(copiesKey) || '[]'); }
    catch { fail('Seznam obnovených kopií nelze načíst. Aktivní data zůstala zachovaná.'); }
    if (!Array.isArray(copies) || copies.some(item => !object(item) || (item.id !== null && !validId(item.id)) || typeof item.label !== 'string' || (item.deletionPending != null && typeof item.deletionPending !== 'boolean')) ||
      new Set(copies.map(item => item.id)).size !== copies.length) fail('Seznam obnovených kopií je poškozený.');
    // A missing/non-ready marker also covers an interrupted final cleanup.
    // Derive the UI state without growing localStorage when its quota is full.
    return copies.map(item => item.id && (item.deletionPending || nativeStorage.getItem(prefix + item.id + ':ready') !== '1')
      ? { ...item, deletionPending: true } : item);
  }
  const copyLock = (action, locks = root.navigator?.locks) => typeof locks?.request === 'function'
    ? locks.request('pur-backup-switch', async () => action()) : Promise.resolve().then(action);
  async function activate(id, { nativeStorage = defaultStorage(), locks = root.navigator?.locks } = {}) {
    return copyLock(() => {
      const current = context(nativeStorage);
      const entry = listCopies(nativeStorage).find(item => item.id === id);
      if (!entry) fail('Vybraná kopie není v seznamu připravených dat.');
      if (entry.deletionPending || (id && nativeStorage.getItem(prefix + id + ':ready') !== '1'))
        fail('Vybraná kopie není úplně připravená nebo se odstraňuje. Aktivní data se nezměnila.');
      if (readPointer(nativeStorage).id !== current.id) fail('V jiném okně byla otevřena jiná kopie dat. Obnovte tuto stránku.');
      if (id === null) nativeStorage.removeItem(pointerKey);
      else nativeStorage.setItem(pointerKey, JSON.stringify(entry));
      return entry;
    }, locks);
  }
  function copyKeys(nativeStorage, id) {
    if (!Number.isSafeInteger(nativeStorage.length) || typeof nativeStorage.key !== 'function')
      fail('Prohlížeč neumožňuje bezpečně vypsat data obnovené kopie. Nic se neodstranilo.');
    const start = prefix + id + ':', keys = [];
    for (let index = 0; index < nativeStorage.length; index++) {
      const key = nativeStorage.key(index);
      if (typeof key === 'string' && key.startsWith(start)) keys.push(key);
    }
    return keys;
  }
  async function removeCopy(id, { nativeStorage = defaultStorage(), createOrders, createQuotes, locks = root.navigator?.locks } = {}) {
    if (!validId(id)) fail('Původní data nelze odstranit. Vyberte neaktivní obnovenou kopii.');
    if (typeof locks?.request !== 'function') fail('Tento prohlížeč nepodporuje bezpečné odstranění kopie při práci ve více oknech. Nic se neodstranilo.');
    if (typeof createOrders !== 'function' || typeof createQuotes !== 'function') fail('Úložiště pro odstranění kopie nejsou připravená.');
    const requestedFrom = context(nativeStorage);
    return copyLock(async () => {
      requestedFrom.assertCurrent();
      if (readPointer(nativeStorage).id === id) fail('Právě otevřenou kopii nelze odstranit. Nejdřív otevřete jinou kopii.');
      const entries = listCopies(nativeStorage), entry = entries.find(item => item.id === id);
      if (!entry || entry.localOnly !== true) fail('Odstranit lze pouze uloženou obnovenou kopii. Původní data zůstala zachovaná.');
      // Enumeration and provider checks happen before the copy becomes unavailable.
      copyKeys(nativeStorage, id);
      const selected = context(nativeStorage, { id, staging: true });
      const orders = createOrders(selected), quotes = createQuotes(selected);
      if (typeof orders?.destroy !== 'function' || typeof quotes?.destroy !== 'function') fail('Úložiště neumí bezpečně odstranit obnovenou kopii.');
      let pending = Boolean(entry.deletionPending);
      try {
        // Reserve deletion by replacing the existing one-character marker.
        // Unlike adding a registry flag, this also works with a completely full
        // localStorage. listCopies exposes deletionPending from this marker.
        const readyKey = prefix + id + ':ready';
        if (nativeStorage.getItem(readyKey) === '1') nativeStorage.setItem(readyKey, '0');
        pending = true;
        // Activation, import commit and other removals share this cross-tab lock.
        // A failed deletion remains unavailable and can only be retried, never opened.
        requestedFrom.assertCurrent();
        await orders.destroy();
        requestedFrom.assertCurrent();
        await quotes.destroy();
        requestedFrom.assertCurrent();
        for (const key of copyKeys(nativeStorage, id)) nativeStorage.removeItem(key);
        if (copyKeys(nativeStorage, id).length) fail('Některá místní data kopie se nepodařilo odstranit.');
        const currentEntries = listCopies(nativeStorage);
        if (!currentEntries.find(item => item.id === id)?.deletionPending) fail('Seznam kopií se změnil. Zkontrolujte jej a odstranění opakujte.');
        nativeStorage.setItem(copiesKey, JSON.stringify(currentEntries.filter(item => item.id !== id)));
        return { id, removed: true };
      } catch (error) {
        const message = pending
          ? 'Odstranění kopie není dokončené. Tuto kopii nelze otevřít; zavřete její ostatní okna a zvolte Opakovat odstranění. '
          : 'Kopii se nepodařilo odstranit. Její data zůstala zachovaná. ';
        throw Object.assign(Error(message + (error.message || 'Zkontrolujte úložiště prohlížeče.')),
          { code: pending ? 'BACKUP_REMOVE_INCOMPLETE' : 'BACKUP_REMOVE_FAILED', deletionPending: pending });
      }
    }, locks);
  }
  const memory = entries => ({ getItem: key => entries[key] ?? null });
  function rawSnapshot(store) {
    if (!store) fail('Místní úložiště není dostupné; úplnou zálohu nelze vytvořit.');
    return Object.fromEntries(savedKeys.map(key => [key, store.getItem(key)]));
  }
  function parseJson(text, label) {
    try { return JSON.parse(text); } catch { fail(label + ' nejsou platná data JSON. Úplná záloha nebyla potvrzena.'); }
  }
  function validateState(state, label) {
    if (!object(state) || !object(state.job) || !object(state.rates)) fail(label + ' neobsahuje údaje kalkulace a sazeb.');
  }
  function unique(items, key, label) {
    if (!Array.isArray(items) || items.length > limits.records) fail(label + ' má nepodporovaný počet záznamů.');
    const seen = new Set();
    for (const item of items) {
      const id = item?.[key];
      if (!validId(id) || seen.has(id)) fail(label + ' obsahuje neplatné nebo duplicitní ID.');
      seen.add(id);
    }
  }
  function validateQuote(record) {
    if (!object(record) || !validId(record.id) || !object(record.quote) || !Number.isFinite(record.quote.price)) fail('Archiv nabídky není úplný nebo má neplatnou identitu.');
    validateState(record.state, 'Archivovaná nabídka ' + record.id);
    if (record.pdf !== undefined && (!object(record.pdf) || !validPdfId(record.pdf.id) || typeof record.pdf.name !== 'string' || !record.pdf.name ||
      !Number.isSafeInteger(record.pdf.size) || record.pdf.size < 5 || record.pdf.size > limits.file)) fail('Nabídka ' + record.id + ' má neplatný odkaz na PDF.');
    for (const key of ['seriesId', 'baseQuoteId', 'versionId'])
      if (record[key] != null && !validId(record[key])) fail('Nabídka ' + record.id + ' má neplatnou vazbu verze.');
    if (record.revision !== undefined && (!Number.isSafeInteger(record.revision) || record.revision < 1)) fail('Nabídka má neplatné číslo verze.');
  }
  function textFields(value, keys, label, required = []) {
    for (const key of keys.split(' ')) {
      if (typeof value[key] !== 'string' && (value[key] != null || required.includes(key)))
        fail(label + ': pole ' + key + ' musí být text.');
    }
  }
  function numberFields(value, keys, label) {
    for (const key of keys.split(' ')) if (value[key] != null && !Number.isFinite(value[key]))
      fail(label + ': pole ' + key + ' musí obsahovat platné číslo.');
  }
  function validateForm(form, label, required = false) {
    if (!object(form)) fail(label + ' nejsou platné údaje formuláře.');
    textFields(form, 'no billing contractTerm from to time team extra workDate scopeConfirmation change by outcome remark customerStatement due person delivery',
      label, required ? ['no', 'billing', 'extra', 'change', 'by', 'remark', 'person'] : []);
    // Historical numeric inputs can contain numbers; the UI explicitly reads
    // these through String()/Number(). Text fields above are never coerced.
    for (const key of ['hours', 'done', 'depth', 'iso', 'poly', 'cycles', 'packs', 'rest', 'actualCost'])
      if (form[key] != null && typeof form[key] !== 'string' && !Number.isFinite(form[key]))
        fail(label + ': pole ' + key + ' musí být text nebo číslo.');
  }
  function validateVisit(visit, label) {
    if (!object(visit)) fail(label + ' nemá platný termín výjezdu.');
    textFields(visit, 'from to time team workerId', label);
  }
  function validateAcceptedSource(source, label) {
    if (!object(source) || !object(source.client) || !object(source.supplier) || !object(source.plan) ||
      !object(source.totals) || !Number.isFinite(source.totals.total)) fail(label + ' neobsahuje úplné podklady přijaté nabídky.');
    textFields(source, 'no issued title type u material details terms', label, ['no']);
    textFields(source.client, 'name address ico dic contact phone email contactNote worksite', label + ' – objednatel', ['name', 'worksite']);
    textFields(source.supplier, 'name address ico dic contact phone email', label + ' – zhotovitel', ['name']);
    numberFields(source, 'qty rate depth finalDepth adjustment surcharge', label);
    numberFields(source.totals, 'price vatRate vat total advance advancePercent balance', label + ' – cena');
    textFields(source.totals, 'vatMode', label + ' – cena');
    numberFields(source.plan, 'hours days kg packs iso poly cycles', label + ' – plán');
    if (source.offerVersion != null) {
      if (!object(source.offerVersion)) fail(label + ' má neplatnou identitu verze nabídky.');
      textFields(source.offerVersion, 'archiveId seriesId label versionId createdAt', label + ' – verze nabídky', ['archiveId']);
      for (const key of ['archiveId', 'seriesId', 'versionId']) if ((key === 'archiveId' || source.offerVersion[key]) && !validId(source.offerVersion[key]))
        fail(label + ' má neplatný odkaz na verzi nabídky.');
      if (source.offerVersion.revision != null && (!Number.isSafeInteger(source.offerVersion.revision) || source.offerVersion.revision < 1))
        fail(label + ' má neplatné číslo verze nabídky.');
    }
  }
  function validateContractSnapshot(snapshot, label) {
    if (!object(snapshot) || snapshot.version !== 1) fail(label + ' má nepodporované podklady smlouvy.');
    validateAcceptedSource(snapshot.source, label + ' – podklad smlouvy');
    const keys = 'accepted no billing contractTerm extra template bank';
    textFields(snapshot, keys, label + ' – podklad smlouvy', keys.split(' '));
  }
  function validateJob(record) {
    const label = 'Zakázka ' + (record?.id || '');
    if (!object(record) || !validId(record.id) || !object(record.s) || !object(record.s.client) || !object(record.s.supplier) ||
      !object(record.s.totals) || !Number.isFinite(record.s.totals.total) || !object(record.form) ||
      !Number.isSafeInteger(record.version) || record.version < 0 || ![1, 2, 3, 4].includes(record.phase) ||
      typeof record.sourceKey !== 'string' || !record.sourceKey || typeof record.reference !== 'string' ||
      typeof record.updated !== 'string' || !Array.isArray(record.events) || !Array.isArray(record.documents)) fail(label + ' nemá platný úplný záznam.');
    validateForm(record.form, label, true);
    textFields(record, 'accepted updated reference sourceKey contractTemplate', label);
    validateAcceptedSource(record.s, label + ' – přijatá nabídka');
    if (record.cancelled != null && typeof record.cancelled !== 'boolean') fail(label + ' má neplatný stav zrušení.');
    if (record.visit != null) validateVisit(record.visit, label);
    if (record.input != null) validateState(record.input, label + ' – kalkulace');
    if (record.estimate != null) {
      if (!object(record.estimate)) fail(label + ' má neplatný přehled nákladů.');
      numberFields(record.estimate, 'cost commission profit margin', label + ' – náklady');
    }
    if (record.model != null) {
      if (!object(record.model)) fail(label + ' má neplatné podklady dokumentu.');
      textFields(record.model, 'title subtitle number issued validThrough logo logoWarning terms bank', label + ' – dokument');
      for (const key of ['supplier', 'customer', 'scope', 'totals', 'energy'])
        if (record.model[key] != null && !object(record.model[key])) fail(label + ' má neplatné podklady dokumentu: ' + key + '.');
      for (const key of ['items', 'alternatives'])
        if (record.model[key] != null && (!Array.isArray(record.model[key]) || record.model[key].some(item => !object(item))))
          fail(label + ' má neplatné položky dokumentu: ' + key + '.');
      if (record.model.scope?.layers != null && (!Array.isArray(record.model.scope.layers) || record.model.scope.layers.some(layer => !object(layer))))
        fail(label + ' má neplatné vrstvy izolace.');
    }
    if (record.evidence != null) {
      if (!object(record.evidence)) fail(label + ' má neplatný stav firemní evidence.');
      for (const key of ['version', 'localVersion']) if (record.evidence[key] != null &&
        (!Number.isSafeInteger(record.evidence[key]) || record.evidence[key] < 0)) fail(label + ' má neplatnou verzi firemní evidence.');
      if (record.evidence.documents != null && (!Array.isArray(record.evidence.documents) || record.evidence.documents.some(id => !validId(id))))
        fail(label + ' má neplatné odkazy firemní evidence.');
    }
    if (record.events.length > limits.records || record.events.some(event => !object(event) || typeof event.at !== 'string' || typeof event.action !== 'string'))
      fail(label + ' má neplatnou historii událostí.');
    if (record.archiveId != null && !validId(record.archiveId)) fail('Zakázka má neplatný odkaz na nabídku.');
    unique(record.documents, 'id', 'Přílohy zakázky ' + record.id);
    for (const file of record.documents) {
      if (typeof file.name !== 'string' || !file.name || !['offer', 'contract', 'draft', 'job', 'protocol', 'photo'].includes(file.kind))
        fail(label + ' má neplatný popis přílohy.');
      textFields(file, 'at signedAt signatory worker outcome', label + ' – příloha');
      if (file.contractSnapshot != null) {
        if (file.kind !== 'contract') fail(label + ' má smluvní podklady u jiné přílohy.');
        validateContractSnapshot(file.contractSnapshot, label);
      }
    }
    if (record.contractReconciliations != null) {
      if (!Array.isArray(record.contractReconciliations) || record.contractReconciliations.length > limits.records)
        fail(label + ' má neplatnou historii potvrzení smlouvy.');
      for (const entry of record.contractReconciliations) {
        if (!object(entry) || typeof entry.at !== 'string' || !Number.isFinite(Date.parse(entry.at)) ||
          !record.documents.some(file => file.id === entry.documentId && file.kind === 'contract'))
          fail(label + ' má neplatné potvrzení původní smlouvy.');
        validateContractSnapshot(entry.snapshot, label);
      }
    }
    if (record.reports != null) {
      if (!Array.isArray(record.reports) || record.reports.length > limits.records ||
        record.reports.some(report => !object(report) || !record.documents.some(file => file.id === report.document && file.kind === 'protocol')))
        fail(label + ' odkazuje na chybějící předávací protokol.');
      for (const report of record.reports) {
        textFields(report, 'signedAt', label + ' – předání');
        if (report.version != null && (!Number.isSafeInteger(report.version) || report.version < 1)) fail(label + ' má neplatnou verzi protokolu.');
        if (report.fields != null) validateForm(report.fields, label + ' – podepsané předání');
        if (report.visit != null) validateVisit(report.visit, label + ' – podepsané předání');
      }
    }
  }
  function validateStorage(raw) {
    if (!object(raw) || Object.entries(raw).some(([key, value]) => !savedKeys.includes(key) || (value !== null && typeof value !== 'string')))
      fail('Záloha má neplatné nebo nepodporované klíče místních dat.');
    const store = memory(raw);
    if (raw[local.KEYS.settings] != null) {
      const settings = parseJson(raw[local.KEYS.settings], 'Firemní sazby');
      if (settings?.version !== local.VERSION || !object(settings.rates)) fail('Firemní sazby jsou poškozené.');
    }
    const drafts = local.readDraftRecords(store), archive = local.readArchive(store, { raw: true });
    unique(drafts, 'id', 'Koncepty'); unique(archive, 'id', 'Verze nabídek');
    archive.forEach(validateQuote);
    if (raw[local.KEYS.activeDraft] && !drafts.some(record => record.id === raw[local.KEYS.activeDraft])) fail('Aktivní koncept chybí v seznamu rozpracovaných nabídek.');
    for (const key of [local.KEYS.draft, local.KEYS.legacy, local.KEYS.legacyDraftBackup])
      if (raw[key] != null) parseJson(raw[key], 'Historická data kalkulace');
    if (raw[local.KEYS.offerNumber] != null) local.readOfferNumbering(store);
  }
  function localWorkspace(part) {
    validateStorage(part.storage);
    const values = new Map(), raw = part.storage;
    if (raw[local.KEYS.settings] != null) values.set('settings', parseJson(raw[local.KEYS.settings], 'Firemní sazby'));
    for (const record of local.readDraftRecords(memory(raw))) values.set('draft:' + record.id, clone(record));
    for (const record of local.readArchive(memory(raw), { raw: true })) values.set('quote:' + record.id, clone(record));
    if (part.editor != null) {
      validateState(part.editor.state, 'Rozpracovaný formulář');
      const state = part.editor.state, meta = state.draftMeta;
      const draft = { version: local.VERSION, id: meta?.id, job: clone(state.job), rates: clone(state.rates), meta: clone(meta || {}),
        ...(state.customerAres ? { customerAres: clone(state.customerAres) } : {}) };
      if (!local.validDraft(draft)) fail('Rozpracovaný formulář nemá platnou identitu konceptu.');
      values.set('draft:' + draft.id, draft);
      if (!object(part.editor.settingsRates)) fail('Rozpracované firemní sazby chybějí.');
      values.set('settings', { version: local.VERSION, rates: clone(part.editor.settingsRates) });
    }
    return values;
  }
  function companyWorkspace(part, fallbackSettings) {
    if (!part) return new Map();
    if (!Array.isArray(part.workspace) || part.workspace.length > limits.records) fail('Firemní snapshot obsahuje nepodporovaný počet záznamů.');
    const values = new Map();
    for (const item of part.workspace) {
      if (!object(item) || typeof item.key !== 'string' || !/^(?:settings|draft|(?:draft|quote):[A-Za-z0-9_-]{1,100})$/.test(item.key) ||
        values.has(item.key) || !Number.isSafeInteger(item.version) || item.version < 1) fail('Firemní snapshot má neplatnou identitu nebo verzi.');
      if (item.value !== null) {
        if (item.key === 'settings') {
          if (item.value?.version !== local.VERSION || !object(item.value.rates)) fail('Firemní snapshot obsahuje poškozené sazby.');
        } else if (item.key === 'draft') {
          if (item.value?.version !== local.VERSION || !object(item.value.job)) fail('Historický firemní koncept je poškozený.');
        } else if (item.key.startsWith('draft:')) {
          if (!local.validDraft(item.value) || item.value.id !== item.key.slice(6)) fail('Firemní koncept má neplatnou identitu.');
        } else { validateQuote(item.value); if (item.value.id !== item.key.slice(6)) fail('Firemní verze nabídky má neplatnou identitu.'); }
      }
      values.set(item.key, clone(item.value));
    }
    if (values.has('draft')) {
      const old = values.get('draft'); values.delete('draft');
      if (old && !values.has('draft:legacy-shared')) values.set('draft:legacy-shared', {
        version: local.VERSION, id: 'legacy-shared', job: old.job,
        rates: old.rates || values.get('settings')?.rates || fallbackSettings?.rates || {},
        ...(old.customerAres ? { customerAres: old.customerAres } : {}),
        meta: { id: 'legacy-shared', seriesId: 'legacy-shared', baseQuoteId: null, archived: false,
          createdAt: '1970-01-01T00:00:00.000Z', updatedAt: '1970-01-01T00:00:00.000Z' },
      });
    }
    return values;
  }
  async function checkBlob(blob) {
    if (!(blob instanceof Blob) || !supportedTypes.has(blob.type) || !blob.size || blob.size > limits.file)
      fail('Příloha nemá podporovaný typ nebo překračuje 12 MiB.');
    const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    const ascii = new TextDecoder().decode(bytes);
    const valid = blob.type === 'application/pdf' ? ascii.startsWith('%PDF-') :
      blob.type === 'image/png' ? bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v) :
      blob.type === 'image/jpeg' ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 :
      ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP';
    if (!valid) fail('Obsah přílohy neodpovídá uvedenému typu souboru.');
  }
  function encode(bytes) {
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return root.btoa(binary);
  }
  function decode(value, size) {
    if (typeof value !== 'string' || value.length !== 4 * Math.ceil(size / 3) || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value))
      fail('Binární obsah přílohy je poškozený nebo neodpovídá velikosti.');
    let binary;
    try { binary = root.atob(value); } catch { fail('Binární obsah přílohy nelze přečíst.'); }
    if (binary.length !== size) fail('Velikost přílohy neodpovídá záloze.');
    return Uint8Array.from(binary, char => char.charCodeAt(0));
  }
  function recordsOf(part, company = false) {
    const records = company ? part.records.map(entry => {
      if (!object(entry) || !Number.isSafeInteger(entry.version) || entry.version < 1) fail('Firemní zakázka má neplatnou verzi.');
      return clone(entry.record);
    }) : part.records.map(clone);
    if (!company && part.currentRecord) {
      validateJob(part.currentRecord);
      const at = records.findIndex(record => record.id === part.currentRecord.id);
      if (at < 0) records.push(clone(part.currentRecord)); else records[at] = clone(part.currentRecord);
    }
    unique(records, 'id', 'Zakázky');
    const sources = new Set();
    for (const record of records) {
      validateJob(record);
      if (sources.has(record.sourceKey)) fail('Dvě zakázky používají stejnou přijatou nabídku. Záloha by nešla bezpečně obnovit.');
      sources.add(record.sourceKey);
    }
    return records;
  }
  function validatePart(part, blobs, company = false) {
    if (!object(part) || !Array.isArray(part.records)) fail('Záloha neobsahuje úplný seznam zakázek.');
    const records = recordsOf(part, company);
    unique(part.quoteFiles, 'id', 'PDF nabídek'); unique(part.jobFiles, 'id', 'Přílohy zakázek');
    if (part.quoteFiles.some(file => !validPdfId(file.id))) fail('PDF nabídky má nepodporované ID souboru.');
    for (const file of [...part.quoteFiles, ...part.jobFiles]) {
      if (!object(file) || !validId(file.blobId) || !blobs.has(file.blobId)) fail('Záloha odkazuje na chybějící binární přílohu.');
    }
    const jobs = new Map(part.jobFiles.map(file => [file.id, file]));
    for (const record of records) for (const meta of record.documents) {
      const file = jobs.get(meta.id), blob = file && blobs.get(file.blobId);
      if (!blob) fail('Chybí příloha „' + meta.name + '“ zakázky ' + record.reference + '. Úplnou obnovu nelze potvrdit.');
      if (meta.kind === 'photo' ? !blob.type.startsWith('image/') : blob.type !== 'application/pdf') fail('Typ přílohy „' + meta.name + '“ neodpovídá zakázce.');
    }
    return records;
  }
  function checkQuoteFiles(values, files, blobs) {
    const index = new Map(files.map(file => [file.id, file]));
    for (const [key, record] of values) if (key.startsWith('quote:') && record?.pdf) {
      const file = index.get(record.pdf.id), blob = file && blobs.get(file.blobId);
      if (!blob || blob.type !== 'application/pdf' || blob.size !== record.pdf.size)
        fail('Chybí původní PDF „' + record.pdf.name + '“ nabídky ' + (record.state.job.number || record.id) + ' nebo nesouhlasí jeho velikost.');
    }
  }
  function jobContent(record) {
    const value = { ...record }; delete value.evidence;
    return canonical(value);
  }
  function differing(first, second, render = canonical) {
    return [...first].filter(([key, value]) => second.has(key) && render(value) !== render(second.get(key))).map(([key]) => key);
  }
  function mergeMap(first, second) {
    return new Map([...second, ...first]);
  }
  function summaryFor(values, records, files, blobs) {
    const archive = [...values].filter(([key, value]) => key.startsWith('quote:') && value).map(([, value]) => value);
    const ids = new Set(files.map(file => file.blobId));
    const missingPdf = archive.filter(record => !record.pdf).length;
    return { drafts: [...values].filter(([key, value]) => key.startsWith('draft:') && value).length,
      quotes: archive.length, jobs: records.length, files: ids.size,
      bytes: [...ids].reduce((sum, id) => sum + blobs.get(id).size, 0),
      notes: missingPdf ? [missingPdf + ' historických nabídek nemá uložené původní PDF; záloha obsahuje jejich dochovaná data.'] : [] };
  }
  function restoredNumbering(value, workspaces, records) {
    const raw = value.local.storage;
    let last = local.readOfferNumbering(memory(raw)).last;
    const remember = number => {
      const match = String(number ?? '').trim().match(/^N(\d+)$/i);
      if (!match) return;
      const parsed = Number(match[1]);
      if (!Number.isSafeInteger(parsed)) fail('Číselná řada v záloze překračuje podporovaný rozsah.');
      last = Math.max(last, parsed);
    };
    // Collect before editor/source preference and tombstones remove any known
    // number. A restored local copy must never recycle a previously issued number.
    for (const record of local.readDraftRecords(memory(raw))) remember(record.job.number);
    for (const record of local.readArchive(memory(raw), { raw: true })) remember(record.state.job.number);
    for (const key of [local.KEYS.draft, local.KEYS.legacy, local.KEYS.legacyDraftBackup]) if (raw[key] != null) {
      const old = parseJson(raw[key], 'Historická data kalkulace');
      remember(old?.job?.number); remember(old?.state?.job?.number);
    }
    remember(value.local.editor?.state.job.number);
    for (const workspace of workspaces) for (const [key, record] of workspace) {
      if (key.startsWith('draft:')) remember(record?.job.number);
      else if (key.startsWith('quote:')) remember(record?.state.job.number);
    }
    for (const record of records) {
      remember(record.s.no); remember(record.input?.job.number); remember(record.model?.number);
    }
    return { version: local.VERSION, last };
  }
  function prepareCopies(value, blobs) {
    const left = localWorkspace(value.local), right = companyWorkspace(value.company, left.get('settings'));
    const localRecords = validatePart(value.local, blobs), companyRecords = value.company ? validatePart(value.company, blobs, true) : [];
    const numbering = restoredNumbering(value, [left, right], [...localRecords, ...companyRecords]);
    checkQuoteFiles(left, value.local.quoteFiles, blobs);
    if (value.company) checkQuoteFiles(right, value.company.quoteFiles, blobs);
    const localJobs = new Map(localRecords.map(record => [record.id, record])), remoteJobs = new Map(companyRecords.map(record => [record.id, record]));
    const conflictKeys = [
      ...differing(left, right).map(key => 'workspace:' + key),
      ...differing(localJobs, remoteJobs, jobContent).map(key => 'job:' + key),
    ];
    for (const job of localRecords) if (companyRecords.some(other => other.sourceKey === job.sourceKey && other.id !== job.id)) conflictKeys.push('source:' + job.sourceKey);
    const localQuoteFiles = new Map(value.local.quoteFiles.map(file => [file.id, file]));
    const remoteQuoteFiles = new Map((value.company?.quoteFiles || []).map(file => [file.id, file]));
    const localJobFiles = new Map(value.local.jobFiles.map(file => [file.id, file]));
    const remoteJobFiles = new Map((value.company?.jobFiles || []).map(file => [file.id, file]));
    conflictKeys.push(...differing(localQuoteFiles, remoteQuoteFiles, file => file.blobId).map(id => 'quoteFile:' + id),
      ...differing(localJobFiles, remoteJobFiles, file => file.blobId).map(id => 'jobFile:' + id));
    const make = source => {
      const preferLocal = source === 'local';
      const values = mergeMap(preferLocal ? left : right, preferLocal ? right : left);
      const records = [], ids = new Set(), sources = new Set();
      for (const record of [...(preferLocal ? localRecords : companyRecords), ...(preferLocal ? companyRecords : localRecords)]) {
        if (ids.has(record.id) || sources.has(record.sourceKey)) continue;
        ids.add(record.id); sources.add(record.sourceKey); records.push(record);
      }
      const quoteFiles = [...mergeMap(preferLocal ? localQuoteFiles : remoteQuoteFiles, preferLocal ? remoteQuoteFiles : localQuoteFiles).values()];
      const jobFiles = [...mergeMap(preferLocal ? localJobFiles : remoteJobFiles, preferLocal ? remoteJobFiles : localJobFiles).values()];
      checkQuoteFiles(values, quoteFiles, blobs);
      validatePart({ records, quoteFiles, jobFiles }, blobs);
      const raw = { ...value.local.storage, [local.KEYS.offerNumber]: JSON.stringify(numbering) };
      const drafts = [...values].filter(([key, record]) => key.startsWith('draft:') && record).map(([, record]) => record);
      const archive = [...values].filter(([key, record]) => key.startsWith('quote:') && record).map(([, record]) => record);
      raw[local.KEYS.settings] = values.get('settings') ? JSON.stringify(values.get('settings')) : null;
      raw[local.KEYS.drafts] = JSON.stringify(drafts);
      raw[local.KEYS.archive] = JSON.stringify(archive);
      const chosenId = value.local.editor?.state.draftMeta?.id || raw[local.KEYS.activeDraft];
      const active = drafts.find(record => record.id === chosenId) || drafts.find(record => !record.meta.archived) || drafts[0];
      raw[local.KEYS.activeDraft] = active?.id || null;
      raw[local.KEYS.draft] = active ? JSON.stringify({ version: local.VERSION, job: active.job, rates: active.rates,
        draftMeta: active.meta, ...(active.customerAres ? { customerAres: active.customerAres } : {}) }) : null;
      validateStorage(raw);
      return { source, label: preferLocal ? 'Místní stav ze zálohy' : 'Firemní stav ze zálohy', raw, records, quoteFiles, jobFiles,
        summary: summaryFor(values, records, [...quoteFiles, ...jobFiles], blobs) };
    };
    const copies = [make('local')];
    if (conflictKeys.length) copies.push(make('company'));
    const allValues = new Map([...right, ...left]);
    const allJobs = new Map([...remoteJobs, ...localJobs]);
    const summary = summaryFor(allValues, [...allJobs.values()], [...value.local.quoteFiles, ...value.local.jobFiles,
      ...(value.company?.quoteFiles || []), ...(value.company?.jobFiles || [])], blobs);
    summary.conflicts = new Set(conflictKeys).size;
    return { copies, summary };
  }
  function manifest(value) {
    return { localRecords: value.local.records.length, localQuotes: JSON.parse(value.local.storage[local.KEYS.archive] || '[]').length,
      localDrafts: JSON.parse(value.local.storage[local.KEYS.drafts] || '[]').length,
      localQuoteFiles: value.local.quoteFiles.length, localJobFiles: value.local.jobFiles.length,
      companyRecords: value.company?.records.length || 0, companyItems: value.company?.workspace.length || 0,
      companyQuoteFiles: value.company?.quoteFiles.length || 0, companyJobFiles: value.company?.jobFiles.length || 0,
      blobs: value.blobs.length, binaryBytes: value.blobs.reduce((sum, blob) => sum + blob.size, 0) };
  }
  async function inspect(input, original) {
    let value;
    if (typeof input === 'string') {
      if (input.length > limits.text) fail('Záloha překračuje limit 256 MiB.');
      value = parseJson(input, 'Soubor zálohy');
    } else if (input instanceof Blob) {
      if (input.size > limits.text) fail('Záloha překračuje limit 256 MiB.');
      value = parseJson(await input.text(), 'Soubor zálohy');
    } else value = clone(input);
    if (value?.application !== 'PURkalkulacka') fail('Soubor není záloha PUR kalkulačky.');
    if (value.format === undefined) {
      const state = local.importBackup(JSON.stringify(value), original);
      return { kind: 'legacy', state };
    }
    if (value.format !== 'complete' || value.version !== 1 || typeof value.exportedAt !== 'string' || !Number.isFinite(Date.parse(value.exportedAt)) ||
      !object(value.local) || (value.company !== null && !object(value.company))) fail('Soubor má nepodporovaný formát úplné zálohy.');
    unique(value.blobs, 'id', 'Binární přílohy');
    const blobs = new Map(); let bytes = 0;
    for (const entry of value.blobs) {
      if (!Number.isSafeInteger(entry.size) || entry.size <= 0 || entry.size > limits.file || !supportedTypes.has(entry.type)) fail('Záloha obsahuje neplatný popis binární přílohy.');
      bytes += entry.size;
      if (bytes > limits.binary) fail('Binární obsah zálohy překračuje 160 MiB.');
      const blob = new Blob([decode(entry.base64, entry.size)], { type: entry.type });
      await checkBlob(blob); blobs.set(entry.id, blob);
    }
    const prepared = prepareCopies(value, blobs);
    if (!object(value.counts) || canonical(value.counts) !== canonical(manifest(value))) fail('Počty nebo velikosti záznamů neodpovídají obsahu zálohy.');
    const used = new Set([...value.local.quoteFiles, ...value.local.jobFiles, ...(value.company?.quoteFiles || []), ...(value.company?.jobFiles || [])].map(file => file.blobId));
    if (used.size !== blobs.size) fail('Záloha obsahuje binární soubor bez odpovídajícího záznamu.');
    const result = { kind: 'complete', exportedAt: value.exportedAt, summary: clone(prepared.summary),
      copies: prepared.copies.map(copy => ({ source: copy.source, label: copy.label, summary: clone(copy.summary) })) };
    plans.set(result, { value, blobs, ...prepared });
    return result;
  }
  function descriptors(snapshot) {
    const files = snapshot.files.map(({ blob, ...meta }) => ({ ...meta, size: blob?.size, type: blob?.type })).sort((a, b) => a.id.localeCompare(b.id));
    return canonical({ records: snapshot.records?.slice().sort((a, b) => a.id.localeCompare(b.id)), files });
  }
  async function exportComplete({ storage: store, state, settingsRates, orders, currentRecord = null, quotes, remote: companyProvider = null, unchanged = () => true,
    date = new Date().toISOString() } = {}) {
    if (!orders?.snapshot || !quotes?.snapshot) fail('Úložiště zakázek nebo PDF není připravené pro úplnou zálohu.');
    const raw = rawSnapshot(store);
    validateStorage(raw); validateState(state, 'Rozpracovaná kalkulace');
    const localJobs = await orders.snapshot(), localQuotes = await quotes.snapshot();
    const company = companyProvider ? await companyProvider.snapshot() : null;
    const blobs = []; let total = 0;
    const add = async blob => {
      await checkBlob(blob);
      const base64 = encode(new Uint8Array(await blob.arrayBuffer()));
      const existing = blobs.find(entry => entry.type === blob.type && entry.size === blob.size && entry.base64 === base64);
      if (existing) return existing.id;
      total += blob.size;
      if (total > limits.binary) fail('Přílohy překračují limit úplné zálohy 160 MiB. Soubor nebyl vytvořen; žádná příloha nebyla vynechána.');
      const id = 'blob-' + String(blobs.length + 1).padStart(6, '0');
      blobs.push({ id, type: blob.type, size: blob.size, base64 });
      return id;
    };
    const files = async input => {
      if (!Array.isArray(input)) fail('Úložiště nevrátilo úplný seznam příloh.');
      const result = [];
      for (const { blob, ...meta } of input) result.push({ ...clone(meta), blobId: await add(blob) });
      return result;
    };
    const value = { application: 'PURkalkulacka', format: 'complete', version: 1, exportedAt: date,
      local: { storage: raw, editor: { state: clone(state), settingsRates: clone(settingsRates) },
        records: clone(localJobs.records), currentRecord: currentRecord ? clone(currentRecord) : null,
        quoteFiles: await files(localQuotes.files), jobFiles: await files(localJobs.files) },
      company: company ? { workspace: clone(company.workspace), records: clone(company.records),
        quoteFiles: await files(company.quoteFiles), jobFiles: await files(company.jobFiles) } : null,
      blobs,
    };
    // Cloud records may be cached without their binary files. Copy available original
    // bytes into the export only; the local database and the server are never written.
    if (value.company) for (const name of ['quoteFiles', 'jobFiles']) {
      const ids = new Set(value.local[name].map(file => file.id));
      for (const file of value.company[name]) if (!ids.has(file.id)) { value.local[name].push(clone(file)); ids.add(file.id); }
    }
    value.counts = manifest(value);
    const plan = await inspect(value);
    const [afterJobs, afterQuotes] = await Promise.all([orders.snapshot(), quotes.snapshot()]);
    store.assertCurrent?.();
    if (!unchanged() || canonical(rawSnapshot(store)) !== canonical(raw) || descriptors(afterJobs) !== descriptors(localJobs) || descriptors(afterQuotes) !== descriptors(localQuotes))
      fail('Místní data se během přípravy změnila. Záloha nebyla potvrzena; spusťte ji znovu po dokončení úprav.');
    const text = JSON.stringify(value);
    const file = new File([text], 'PUR-uplna-zaloha-' + date.slice(0, 10) + '.json', { type: 'application/json' });
    if (file.size > limits.text) fail('Úplná záloha překračuje 256 MiB. Soubor nebyl vytvořen; žádná data nebyla vynechána.');
    return { file, summary: plan.summary };
  }
  async function parallel(items, action) {
    const result = new Array(items.length); let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
      for (;;) { const index = cursor++; if (index >= items.length) return; result[index] = await action(items[index]); }
    }));
    return result;
  }
  function remote({ fetch: fetchImpl = root.fetch?.bind(root), workspace = false, evidence = false } = {}) {
    if (!workspace && !evidence) return null;
    async function read(path, binary = false) {
      if (typeof fetchImpl !== 'function') fail('Firemní data nelze načíst. Úplná záloha nebyla vytvořena.');
      let response;
      try { response = await fetchImpl(path, { method: 'GET', credentials: 'same-origin', cache: 'no-store',
        headers: { 'X-PUR-Context': 'office' }, signal: AbortSignal.timeout(60000) }); }
      catch { fail('Připojení k firemním datům se přerušilo. Úplná záloha nebyla vytvořena.'); }
      if (!response.ok) fail(response.status === 401 ? 'Přihlášení vypršelo. Pro úplnou zálohu se znovu přihlaste.' : 'Firemní data nebo přílohy nelze načíst. Úplná záloha nebyla vytvořena.');
      return binary ? response.blob() : response.json();
    }
    const indexOf = items => canonical(items.map(item => ({ id: item.id, version: item.version })).sort((a, b) => a.id.localeCompare(b.id)));
    return { async snapshot() {
      const workspaceItems = workspace ? (await read('/api/workspace')).items : [];
      const index = evidence ? (await read('/api/evidence')).items : [];
      companyWorkspace({ workspace: workspaceItems });
      unique(index, 'id', 'Firemní seznam zakázek');
      if (index.some(item => !Number.isSafeInteger(item.version) || item.version < 1)) fail('Firemní seznam nemá platné verze zakázek.');
      const records = await parallel(index, async item => {
        const found = await read('/api/evidence/' + encodeURIComponent(item.id));
        if (found.record?.id !== item.id || found.version !== item.version) fail('Firemní zakázka se během exportu změnila. Spusťte zálohu znovu.');
        validateJob(found.record); return found;
      });
      const quoteFiles = [];
      for (const item of workspaceItems) if (item.key.startsWith('quote:') && item.value?.pdf) {
        const meta = item.value.pdf;
        const blob = await read('/api/workspace/quotes/' + encodeURIComponent(item.value.id) + '/pdf', true);
        if (blob.size !== meta.size || blob.type !== 'application/pdf') fail('Velikost firemního PDF nabídky neodpovídá záznamu.');
        quoteFiles.push({ id: meta.id, blob });
      }
      const jobFiles = (await parallel(records, async ({ record }) => Promise.all(record.documents.map(async meta => ({ ...meta,
        blob: await read('/api/evidence/' + encodeURIComponent(record.id) + '/files/' + encodeURIComponent(meta.id), true),
      }))))).flat();
      const deduplicate = async files => {
        const result = new Map();
        for (const file of files) {
          const old = result.get(file.id);
          if (old && !(await sameBlob(old.blob, file.blob))) fail('Stejné ID přílohy odkazuje na rozdílné firemní soubory.');
          if (!old) result.set(file.id, file);
        }
        return [...result.values()];
      };
      if (workspace && canonical((await read('/api/workspace')).items) !== canonical(workspaceItems))
        fail('Firemní nabídky se během přípravy změnily. Spusťte zálohu znovu.');
      if (evidence && indexOf((await read('/api/evidence')).items) !== indexOf(index))
        fail('Firemní evidence se během přípravy změnila. Spusťte zálohu znovu.');
      return { workspace: workspaceItems, records, quoteFiles: await deduplicate(quoteFiles), jobFiles: await deduplicate(jobFiles) };
    } };
  }
  async function sameBlob(first, second) {
    if (!first || !second || first.type !== second.type || first.size !== second.size) return false;
    const a = new Uint8Array(await first.arrayBuffer()), b = new Uint8Array(await second.arrayBuffer());
    return a.every((value, index) => value === b[index]);
  }
  async function verifyStage(provider, expected) {
    const found = await provider.snapshot();
    if (descriptors(found) !== descriptors(expected)) fail('Kontrola nově zapsané kopie nesouhlasí s úplnou zálohou. Dosavadní data zůstala zachovaná.');
    const files = new Map(found.files.map(file => [file.id, file]));
    for (const file of expected.files) if (!(await sameBlob(file.blob, files.get(file.id)?.blob))) fail('Kontrola obnovené přílohy selhala. Dosavadní data zůstala zachovaná.');
  }
  async function importComplete(plan, { source, nativeStorage = defaultStorage(), createOrders, createQuotes, locks = root.navigator?.locks } = {}) {
    const prepared = plans.get(plan);
    if (!prepared) fail('Úplná záloha musí být nejdřív načtená a celá ověřená.');
    if (!prepared.copies.some(copy => copy.source === source)) fail('Vyberte, kterou ověřenou kopii zálohy chcete otevřít.');
    if (typeof createOrders !== 'function' || typeof createQuotes !== 'function') fail('Úložiště pro obnovu nejsou připravená.');
    const previous = context(nativeStorage), previousRegistry = nativeStorage.getItem(copiesKey);
    const copiesBefore = listCopies(nativeStorage), staged = [];
    let committed = false, writtenRegistry;
    try {
      for (const copy of prepared.copies) {
        const id = root.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
        const stage = context(nativeStorage, { id, staging: true });
        const orders = createOrders(stage), quotes = createQuotes(stage);
        const item = { id, source: copy.source, label: copy.label + ' · ' + plan.exportedAt.slice(0, 10),
          localOnly: true, createdAt: new Date().toISOString(), exportedAt: plan.exportedAt, summary: clone(copy.summary) };
        staged.push({ stage, orders, quotes, item });
        const hydrate = files => files.map(({ blobId, ...meta }) => ({ ...meta, blob: prepared.blobs.get(blobId) }));
        const jobs = { records: clone(copy.records), files: hydrate(copy.jobFiles) };
        const pdfs = { files: hydrate(copy.quoteFiles) };
        await orders.importSnapshot(jobs);
        await quotes.importSnapshot(pdfs);
        await verifyStage(orders, jobs); await verifyStage(quotes, pdfs);
        for (const [key, value] of Object.entries(copy.raw)) if (value !== null) nativeStorage.setItem(stage.key(key), value);
        if (canonical(rawSnapshot(storage(nativeStorage, { id, staging: true }))) !== canonical(Object.fromEntries(savedKeys.map(key => [key, copy.raw[key] ?? null]))))
          fail('Ověření obnovených formulářů selhalo. Dosavadní data zůstala zachovaná.');
        nativeStorage.setItem(prefix + id + ':ready', '1');
      }
      const commit = () => {
        previous.assertCurrent();
        if (nativeStorage.getItem(copiesKey) !== previousRegistry) fail('Seznam kopií změnilo jiné okno. Obnovu spusťte znovu.');
        const entries = [...copiesBefore];
        if (!entries.some(entry => entry.id === previous.id)) entries.push({ id: previous.id, localOnly: previous.localOnly, label: previous.label || 'Původní data' });
        entries.push(...staged.map(entry => entry.item));
        writtenRegistry = JSON.stringify(entries);
        nativeStorage.setItem(copiesKey, writtenRegistry);
        previous.assertCurrent();
        const selected = staged.find(entry => entry.item.source === source).item;
        nativeStorage.setItem(pointerKey, JSON.stringify(selected));
        committed = true;
        return { id: selected.id, summary: clone(selected.summary), copies: staged.map(entry => clone(entry.item)) };
      };
      return await copyLock(commit, locks);
    } catch (error) {
      if (!committed) {
        for (const { stage, orders, quotes } of staged) {
          for (const key of [...savedKeys, 'ready']) { try { nativeStorage.removeItem(stage.key(key)); } catch {} }
          await Promise.allSettled([orders.destroy?.(), quotes.destroy?.()]);
        }
        if (writtenRegistry && nativeStorage.getItem(copiesKey) === writtenRegistry) {
          try { if (previousRegistry === null) nativeStorage.removeItem(copiesKey); else nativeStorage.setItem(copiesKey, previousRegistry); } catch {}
        }
      }
      throw Error('Obnova se neaktivovala. Dosavadní data zůstala zachovaná. ' + (error.message || 'Zkontrolujte volné místo v prohlížeči.'));
    }
  }
  return { limits, context, storage, isLocalCopy, listCopies, activate, removeCopy, remote, inspect, export: exportComplete, import: importComplete };
});
