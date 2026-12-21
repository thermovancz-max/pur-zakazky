(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./customer-contact.js'));
  else root.PURStorage = factory(root.PURCustomerContact);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (contactTools) {
  'use strict';

  const VERSION = 1;
  const KEYS = {
    settings: 'pur-kalkulacka-settings-v1',
    draft: 'pur-kalkulacka-draft-v1', // Compatibility cache, never a shared active selection.
    drafts: 'pur-kalkulacka-drafts-v1',
    activeDraft: 'pur-kalkulacka-active-draft-v1',
    offerNumber: 'pur-kalkulacka-offer-number-v1', // Local high-water mark, never a shared reservation.
    legacyDraftBackup: 'pur-kalkulacka-legacy-draft-backup-v1',
    archive: 'pur-kalkulacka-archive-v1',
    legacy: 'pur-kalkulacka-v4-html-1',
  };
  const DEFAULT_TERMS = 'Konkrétní skladba, vhodnost podkladu a podmínky realizace se upřesní před objednáním. Platební podmínky budou uvedeny v objednávce.';
  const CHPB = {
    supplier: 'Chytrá pěna Bohemia s.r.o.',
    supplierAddress: 'Dělnická 397/39, 624 00 Brno / Provozovna Jeseník',
    ico: '04849183', dic: 'CZ04849183', phone: '', email: '', bank: '',
    valid: 14, offerTerms: DEFAULT_TERMS, logo: '', contractTemplate: '',
  };
  const supplierKeys = Object.keys(CHPB);
  const clone = value => JSON.parse(JSON.stringify(value));
  const object = value => !!value && typeof value === 'object' && !Array.isArray(value);

  const { customerContact, validEmail } = contactTools;
  const contactFields = ['customerPhone', 'customerEmail', 'customerContactNote'];
  function syncCustomerContact(job) {
    const parts = customerContact(job);
    Object.assign(job, { customerPhone: parts.phone, customerEmail: parts.email, customerContactNote: parts.note,
      contact: parts.contact });
    return { ...parts, contact: job.contact };
  }
  function quoteContent(state) {
    const job = clone(state.job), parts = customerContact(job);
    for (const key of contactFields) delete job[key];
    // Derived fields added during contact migration do not reopen an already issued concept.
    return JSON.stringify([job, [parts.phone, parts.email, parts.note], state.rates, state.customerAres]);
  }

  function defaults(original) {
    const state = clone(original);
    state.job.offerFormat = 'summary';
    state.job.includeAlternatives = false;
    state.rates.offerTerms = DEFAULT_TERMS;
    state.rates.contractTemplate = '';
    state.rates.logo = '';
    state.rates.chpb = clone(CHPB);
    return state;
  }

  // Only known keys are restored. Missing fields are migrated; deliberate nulls
  // and zeroes survive and are validated by the calculator, not silently replaced.
  function merge(template, value) {
    if (Array.isArray(template)) {
      if (!Array.isArray(value)) return clone(template);
      return template.map((item, index) => merge(item, value[index]));
    }
    if (object(template)) {
      const source = object(value) ? value : {};
      return Object.fromEntries(Object.entries(template).map(([key, item]) => [key, merge(item, source[key])]));
    }
    if (value === undefined || (value !== null && typeof value === 'object')) return template;
    return value;
  }

  function normalize(value, original, { snapshot = false } = {}) {
    if (!object(value) || !object(value.job) || !object(value.rates)) {
      throw new Error('Záloha neobsahuje nabídku a nastavení.');
    }
    const state = merge(defaults(original), value);
    // An editable draft adopts time pricing. Archived versions and backups without
    // a pricing marker must still reproduce the original quote and its variants.
    if (value.job.laborMode === undefined && snapshot) state.job.laborMode = 'days';
    // Older single-worker quotes with a manual output used the full configured rates.
    // Keep that price when reopening a draft, backup or archived offer.
    if (value.job.crew === 1 && value.rates.soloWage === undefined && value.rates.soloPpe === undefined &&
        ((value.job.performance === 'Ruční výkon' && value.job.manualPerf > 0) || value.job.cavityPerf > 0)) {
      state.rates.soloWage = state.rates.crewCost;
      state.rates.soloPpe = state.rates.ppe;
    }
    state.job.ursaClosed = value.job.ursaClosed === true;
    if (value.job.technology !== undefined && !['pur', 'ursa'].includes(value.job.technology)) state.job.technology = null;
    state.job.advance = value.job.advance === true;
    if (value.job.advancePercent !== undefined && !Number.isFinite(value.job.advancePercent)) {
      state.job.advancePercent = null;
    }
    // Strategy IDs and editable percentages stay in their original order.
    state.rates.margins.forEach((row, i) => { row[0] = original.rates.margins[i][0]; });
    if (value.job.quantityMode !== undefined && !['area', 'cycles', 'volume'].includes(value.job.quantityMode)) {
      state.job.quantityMode = null;
    }
    if (!['PP', 'CHPB'].includes(state.job.supplierProfile)) state.job.supplierProfile = null;
    // Existing offers explicitly priced their own trips and nights. Adopting
    // the new automatic rule must not silently change those stored prices.
    if (value.job.logisticsMode === undefined) {
      if (['area', 'distance', 'trips', 'nights'].some(key => Object.prototype.hasOwnProperty.call(value.job, key))) {
        state.job.logisticsMode = 'manual';
      }
    } else {
      // Keep explicitly malformed values visible to calculator validation;
      // generic merge would otherwise replace an object with the default.
      state.job.logisticsMode = clone(value.job.logisticsMode);
    }
    // Missing sources belong to older manual distances. Explicit malformed
    // sources must reach validation instead of laundering stale routes as manual.
    state.job.distanceSource = value.job.distanceSource === undefined ? 'manual' : clone(value.job.distanceSource);
    state.rates.originAddress = String(state.rates.originAddress ?? '');
    for (const key of ['originQuery', 'destinationQuery', 'originName', 'destinationName', 'calculatedAt']) {
      state.job.route[key] = String(state.job.route[key] ?? '');
    }
    // Do not turn malformed imported flags into an apparently unrestricted route.
    const restricted = object(value.job.route) ? value.job.route.restricted : undefined;
    state.job.route.restricted = restricted === undefined ? false : clone(restricted);
    // Older hand-edited backups may use a number for an identifier. Keep what
    // the text input displays and what the customer document receives identical.
    for (const key of ['number', 'date', 'customer', 'customerAddress', 'customerIco', 'customerDic', 'address', 'contact', ...contactFields, 'detail']) {
      if (state.job[key] != null) state.job[key] = String(state.job[key]);
    }
    const contacts = customerContact(value.job);
    for (const [key, valueKey] of [['customerPhone', 'phone'], ['customerEmail', 'email'], ['customerContactNote', 'note']]) {
      state.job[key] = value.job[key] === null && !contacts[valueKey] ? null : contacts[valueKey];
    }
    if (!['summary', 'detailed'].includes(state.job.offerFormat)) state.job.offerFormat = 'summary';
    state.job.includeAlternatives = state.job.includeAlternatives === true;
    for (const profile of [state.rates, state.rates.chpb]) {
      for (const key of ['supplier', 'supplierAddress', 'ico', 'dic', 'phone', 'email', 'bank']) {
        if (profile[key] != null) profile[key] = String(profile[key]);
      }
      if (typeof profile.offerTerms !== 'string') profile.offerTerms = DEFAULT_TERMS;
      if (typeof profile.contractTemplate !== 'string' || profile.contractTemplate.length > 40000) profile.contractTemplate = '';
      if (typeof profile.logo !== 'string' || (profile.logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=\r\n]+$/.test(profile.logo))) profile.logo = '';
    }
    if (object(value.customerAres) && typeof value.customerAres.ico === 'string') {
      state.customerAres = { ico: value.customerAres.ico, fields: {} };
      for (const key of ['customer', 'customerAddress', 'customerDic']) {
        if (typeof value.customerAres.fields?.[key] === 'string') state.customerAres.fields[key] = value.customerAres.fields[key];
      }
    }
    if (validMeta(value.draftMeta)) state.draftMeta = cleanMeta(value.draftMeta);
    return state;
  }

  const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
  const timestamp = () => new Date().toISOString();
  const newId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  const validMeta = value => object(value) && validId(value.id) && validId(value.seriesId) &&
    (value.baseQuoteId == null || validId(value.baseQuoteId));
  function cleanMeta(meta) {
    return { id: meta.id, seriesId: meta.seriesId, baseQuoteId: meta.baseQuoteId || null,
      createdAt: typeof meta.createdAt === 'string' ? meta.createdAt : timestamp(),
      updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : (meta.createdAt || timestamp()),
      archived: meta.archived === true };
  }
  function newMeta(options = {}) {
    const id = newId(), now = timestamp();
    return { id, seriesId: options.seriesId || id, baseQuoteId: options.baseQuoteId || null,
      createdAt: now, updatedAt: now, archived: false };
  }
  function draftRecord(state) {
    return { version: VERSION, id: state.draftMeta.id, job: clone(state.job), rates: clone(state.rates),
      ...(state.customerAres ? { customerAres: clone(state.customerAres) } : {}), meta: cleanMeta(state.draftMeta) };
  }
  function validDraft(record) {
    return object(record) && record.version === VERSION && validId(record.id) && object(record.job) &&
      object(record.rates) && validMeta(record.meta) && record.meta.id === record.id &&
      ['createdAt', 'updatedAt'].every(key => !Object.hasOwn(record.meta, key) || typeof record.meta[key] === 'string') &&
      (!Object.hasOwn(record.meta, 'archived') || typeof record.meta.archived === 'boolean') &&
      (record.customerAres === undefined || object(record.customerAres));
  }
  function readDraftRecords(storage) {
    const records = JSON.parse(storage.getItem(KEYS.drafts) ?? '[]');
    if (!Array.isArray(records) || records.some(record => !validDraft(record)) ||
        new Set(records.map(record => record.id)).size !== records.length) throw Error('Seznam rozpracovaných nabídek nelze načíst. Původní data zůstala zachována.');
    return records;
  }
  function stateOfDraft(record, original) {
    return normalize({ job: record.job, rates: record.rates, customerAres: record.customerAres, draftMeta: record.meta }, original, { snapshot: true });
  }
  function listDrafts(storage, { includeArchived = false } = {}) {
    const updated = record => record.meta.updatedAt || record.meta.createdAt || '';
    return readDraftRecords(storage).filter(record => includeArchived || !record.meta.archived)
      .sort((a, b) => updated(b).localeCompare(updated(a)) || a.id.localeCompare(b.id))
      .map(record => ({ id: record.id, ...clone(record.meta), state: {
        job: clone(record.job), rates: clone(record.rates),
        ...(record.customerAres ? { customerAres: clone(record.customerAres) } : {}), draftMeta: clone(record.meta) } }));
  }
  function readSettings(storage, original) {
    const text = storage.getItem(KEYS.settings);
    if (text === null) return defaults(original).rates;
    const record = JSON.parse(text);
    if (record?.version !== VERSION || !object(record.rates)) throw Error('Firemní sazby nelze načíst. Původní nastavení zůstalo zachováno.');
    return normalize({ job: {}, rates: record.rates }, original).rates;
  }
  function atomicWrite(storage, entries) {
    const written = [];
    try {
      for (const [key, value] of entries) {
        const previous = storage.getItem(key);
        if (previous === value) continue;
        if (value === null) storage.removeItem(key); else storage.setItem(key, value);
        written.push({ key, value, previous });
      }
    } catch (error) {
      for (const { key, value, previous } of written.reverse()) {
        try {
          if (storage.getItem(key) !== value) continue;
          if (previous === null) storage.removeItem(key); else storage.setItem(key, previous);
        } catch { /* Preserve any recoverable data when browser storage is exhausted. */ }
      }
      throw error;
    }
  }
  function compatibilityDraft(record) {
    return JSON.stringify({ version: VERSION, job: record.job, customerAres: record.customerAres,
      rates: record.rates, draftMeta: record.meta });
  }
  function numberingError(message, cause) {
    return Object.assign(Error(message), { code: 'OFFER_NUMBER_UNAVAILABLE', cause });
  }
  function validNumbering(value) {
    return object(value) && value.version === VERSION && Number.isSafeInteger(value.last) && value.last >= 0;
  }
  function readOfferNumbering(storage) {
    try {
      const text = storage.getItem(KEYS.offerNumber);
      if (text === null) return { version: VERSION, last: 0 };
      const value = JSON.parse(text);
      if (!validNumbering(value)) throw Error('Neplatný čítač.');
      return { version: VERSION, last: value.last };
    } catch (error) {
      throw numberingError('Automatické číslování nelze načíst. Původní čísla zůstala zachována; číslo nabídky můžete zadat ručně.', error);
    }
  }
  function numberValue(value) {
    const match = String(value ?? '').trim().match(/^N(\d+)$/i);
    if (!match) return 0;
    const number = Number(match[1]);
    if (!Number.isSafeInteger(number)) throw numberingError('Číselná řada překročila podporovaný rozsah. Zadejte vlastní číslo nabídky.');
    return number;
  }
  function writeOfferNumbering(storage, last) {
    try { storage.setItem(KEYS.offerNumber, JSON.stringify({ version: VERSION, last })); }
    catch (error) { throw numberingError('Automatické číslo se nepodařilo rezervovat v prohlížeči. Zkontrolujte úložiště nebo zadejte vlastní číslo nabídky.', error); }
  }
  function rememberOfferNumbers(storage, values) {
    const highest = values.reduce((last, value) => Math.max(last, numberValue(value)), 0);
    if (!highest) return;
    const current = readOfferNumbering(storage);
    if (highest > current.last) writeOfferNumbering(storage, highest);
  }
  function numberingSnapshot(storage, state, { recover = false, numbers = [] } = {}) {
    let last = 0;
    const sources = [() => ['N' + readOfferNumbering(storage).last],
      () => readDraftRecords(storage).map(record => record.job.number),
      () => readArchive(storage, { raw: true }).map(record => record.state.job.number),
      () => [state?.job?.number], () => numbers];
    for (const source of sources) {
      let values;
      try { values = source(); }
      catch (error) { if (!recover) throw error; else continue; }
      for (const value of values) {
        try { last = Math.max(last, numberValue(value)); }
        catch (error) { if (!recover) throw error; }
      }
    }
    return { version: VERSION, last };
  }
  function restoreOfferNumbering(storage, metadata, state) {
    if (!validNumbering(metadata)) throw numberingError('Záloha neobsahuje podporované údaje číslování nabídek.');
    // Only explicit recovery may replace a damaged counter. Preserve every valid
    // higher number from this device and the backup; never rewrite source records.
    const last = Math.max(metadata.last, numberingSnapshot(storage, state, { recover: true }).last);
    writeOfferNumbering(storage, last);
  }
  function ensureOfferNumber(storage, state, { recover = false } = {}) {
    if (String(state.job.number ?? '').trim()) {
      if (recover) writeOfferNumbering(storage, numberingSnapshot(storage, state, { recover: true }).last);
      else rememberOfferNumbers(storage, [state.job.number]);
      return state.job.number;
    }
    const high = numberingSnapshot(storage, state, { recover }).last;
    if (high >= Number.MAX_SAFE_INTEGER) throw numberingError('Číselná řada překročila podporovaný rozsah. Zadejte vlastní číslo nabídky.');
    const number = 'N' + String(high + 1).padStart(4, '0');
    // Reserve before exposing the number. Failed later saves may leave gaps; a used
    // number is never recycled, and unrelated offline devices have no global lock.
    if (recover) writeOfferNumbering(storage, high + 1);
    else rememberOfferNumbers(storage, [number]);
    state.job.number = number;
    return number;
  }
  function assertOfferNumberAvailable(storage, state, { seriesId } = {}) {
    const number = String(state.job.number ?? '').trim();
    if (!number) return;
    const key = value => String(value ?? '').trim().toUpperCase().replace(/^N0+(?=\d+$)/, 'N');
    const records = readArchive(storage);
    const seriesOf = meta => records.find(record => record.id === meta?.baseQuoteId)?.seriesId || meta?.seriesId;
    const ownSeries = seriesId || seriesOf(state.draftMeta);
    const collision = records.some(record => key(record.state.job.number) === key(number) && record.seriesId !== ownSeries) ||
      readDraftRecords(storage).some(record => record.id !== state.draftMeta?.id &&
        key(record.job.number) === key(number) && (!ownSeries || seriesOf(record.meta) !== ownSeries));
    if (collision) throw Object.assign(Error('Číslo nabídky ' + number + ' už používá jiná nabídka. Upravte číslo v údajích nabídky.'),
      { code: 'OFFER_NUMBER_CONFLICT', field: 'job_number' });
  }
  function load(storage, original, initialDate, { selectId, autoNumber = true } = {}) {
    const protectedRecords = new Set();
    let settingsText = null, legacyText = null, draftsText = null, records = [], state, migrated = false;
    let initialRates = defaults(original).rates;
    try { settingsText = storage.getItem(KEYS.settings); initialRates = readSettings(storage, original); }
    catch { protectedRecords.add('settings'); }
    try { draftsText = storage.getItem(KEYS.drafts); records = readDraftRecords(storage); }
    catch { protectedRecords.add('drafts'); }
    let activeId;
    try { activeId = selectId || storage.getItem(KEYS.activeDraft); legacyText = storage.getItem(KEYS.draft); }
    catch { protectedRecords.add('draft'); }
    const selected = records.find(record => record.id === activeId);
    if (selectId && !selected) throw Error('Rozpracovaná nabídka již není dostupná.');
    if (selected) state = stateOfDraft(selected, original);
    else if (draftsText === null && !protectedRecords.has('drafts')) {
      if (legacyText !== null) {
        try {
          const legacy = JSON.parse(legacyText);
          if (legacy?.version !== VERSION || !object(legacy.job)) throw Error();
          state = normalize({ job: legacy.job, rates: legacy.rates || initialRates,
            customerAres: legacy.customerAres, draftMeta: legacy.draftMeta }, original);
          migrated = true;
        } catch { protectedRecords.add('draft'); }
      } else if (settingsText === null) {
        try {
          const legacy = storage.getItem(KEYS.legacy);
          if (legacy !== null) {
            state = normalize(JSON.parse(legacy), original);
            initialRates = clone(state.rates);
            migrated = true;
          }
        } catch { protectedRecords.add('settings'); protectedRecords.add('draft'); }
      }
    }
    state ||= normalize({ job: {}, rates: initialRates }, original);
    if (!state.job.date && initialDate) state.job.date = initialDate;
    state.draftMeta = validMeta(state.draftMeta) ? cleanMeta(state.draftMeta) : newMeta();
    let numberingWarning = '', assignedNumber = false;
    if (autoNumber && !protectedRecords.size && !state.draftMeta.archived) {
      try {
        assignedNumber = !String(state.job.number ?? '').trim();
        ensureOfferNumber(storage, state);
      } catch (error) { assignedNumber = false; numberingWarning = error.message; }
    }
    let activeState = state;
    const comparable = record => record ? JSON.stringify([quoteContent(record), record.meta.id, record.meta.seriesId, record.meta.baseQuoteId]) : null;
    const baselines = new Map(records.map(record => [record.id, comparable(record)]));
    baselines.set(state.draftMeta.id, comparable(selected));
    const localSaved = new Map([[state.draftMeta.id, comparable(draftRecord(state))]]);
    let settingsSaved = JSON.stringify(initialRates);
    function recoveryWarning() {
      if (!protectedRecords.size) return '';
      const labels = { settings: 'nastavení', draft: 'původní rozpracovanou nabídku', drafts: 'seznam rozpracovaných nabídek' };
      return 'Nelze načíst ' + [...protectedRecords].map(name => labels[name]).join(' a ') +
        '. Původní data jsou chráněna. Pro uchování změn stáhněte zálohu v Nastavení. Ukládání obnovíte načtením zálohy nebo obnovením výchozích hodnot.';
    }
    function save(current, { replace = false, requireComplete = false, writeSettings = false, settingsRates, discardPristineDraft } = {}) {
      if (requireComplete && protectedRecords.size && !replace) return { ok: false, warning: recoveryWarning() };
      if ((protectedRecords.has('draft') || protectedRecords.has('drafts')) && !replace) {
        // An unreadable concept collection must never be replaced by an empty fallback.
        // Unchanged forms may still reload, and the independent healthy company settings may be saved.
        if (!validMeta(current.draftMeta)) current.draftMeta = clone(activeState.draftMeta);
        const dirty = comparable(draftRecord(current)) !== localSaved.get(current.draftMeta.id);
        let settingsBlocked = false;
        try {
          if (writeSettings) {
            if (protectedRecords.has('settings')) settingsBlocked = true;
            else {
              if (storage.getItem(KEYS.settings) !== settingsText) return { ok: false, stale: true, warning: 'Firemní sazby mezitím změnila jiná karta nebo kolega. Načtěte aktuální nastavení.' };
              const rates = settingsRates || current.rates;
              const nextSettings = JSON.stringify({ version: VERSION, rates });
              atomicWrite(storage, [[KEYS.settings, nextSettings]]);
              settingsText = nextSettings; settingsSaved = JSON.stringify(rates);
            }
          }
        } catch (error) { return { ok: false, error, warning: recoveryWarning() + ' Nastavení se nepodařilo uložit.' }; }
        return { ok: !dirty && !settingsBlocked, warning: recoveryWarning() };
      }
      try {
        const latest = replace && protectedRecords.has('drafts') ? [] : readDraftRecords(storage);
        if (!validMeta(current.draftMeta)) current.draftMeta = clone(activeState.draftMeta);
        const starter = latest.find(record => record.id === discardPristineDraft?.id);
        const unchangedStarter = replace && discardPristineDraft?.id === activeState.draftMeta.id &&
          current.draftMeta.id !== activeState.draftMeta.id && !activeState.draftMeta.baseQuoteId &&
          !activeState.draftMeta.archived && quoteContent(activeState) === discardPristineDraft.content;
        const discardStarter = unchangedStarter &&
          (!starter || (!starter.meta.baseQuoteId && !starter.meta.archived && quoteContent(starter) === discardPristineDraft.content));
        // Explicit backup restore may replace only the proven untouched first form.
        // A changed record from another tab remains byte-for-byte, never replaced
        // by this tab's still-empty copy while importing the separate backup.
        const targets = current.draftMeta.id === activeState.draftMeta.id || unchangedStarter ? [current] : [activeState, current];
        for (const target of targets) {
          const id = target.draftMeta.id;
          const existing = latest.find(record => record.id === id);
          const before = baselines.get(id);
          if (!replace && ((before !== undefined && comparable(existing) !== before) ||
              (before === undefined && existing))) {
            const dirty = targets.some(entry => comparable(draftRecord(entry)) !== localSaved.get(entry.draftMeta.id)) ||
              (writeSettings && JSON.stringify(settingsRates || current.rates) !== settingsSaved);
            return { ok: !dirty, stale: true, warning: dirty
              ? 'Tuto rozpracovanou nabídku mezitím změnila jiná karta nebo kolega. Místní změny nejsou přepsané. Uložte si zálohu nebo načtěte aktuální verzi.'
              : 'Tuto rozpracovanou nabídku mezitím změnila jiná karta nebo kolega. Načtěte uložené údaje pro zobrazení aktuální verze.' };
          }
        }
        const nowSettings = storage.getItem(KEYS.settings);
        if (writeSettings && !replace && nowSettings !== settingsText) return { ok: false, stale: true,
          warning: 'Firemní sazby mezitím změnila jiná karta nebo kolega. Načtěte aktuální nastavení a změnu zopakujte.' };
        const nextRecords = latest.filter(record => !discardStarter || record.id !== discardPristineDraft.id).map(record => clone(record));
        const updated = new Map();
        for (const target of targets) {
          const next = draftRecord(target);
          const index = nextRecords.findIndex(record => record.id === next.id);
          const previous = index < 0 ? null : nextRecords[index];
          if (previous) {
            const content = record => quoteContent(record);
            if (content(previous) !== content(next)) { next.meta.updatedAt = timestamp(); next.meta.archived = false; }
            else if (previous.meta.archived && !target.draftMeta.archived) next.meta.archived = true;
          }
          if (index < 0) nextRecords.push(next); else nextRecords[index] = next;
          updated.set(next.id, next);
        }
        const entries = [];
        if ((writeSettings || nowSettings === null) && (!protectedRecords.has('settings') || replace))
          entries.push([KEYS.settings, JSON.stringify({ version: VERSION,
            rates: writeSettings ? settingsRates || current.rates : initialRates })]);
        if (legacyText !== null && storage.getItem(KEYS.legacyDraftBackup) === null)
          entries.push([KEYS.legacyDraftBackup, legacyText]);
        entries.push([KEYS.drafts, JSON.stringify(nextRecords)]);
        const currentRecord = updated.get(current.draftMeta.id);
        entries.push([KEYS.draft, compatibilityDraft(currentRecord)], [KEYS.activeDraft, currentRecord.id]);
        // Keep the reservation even if the following draft write fails or is later removed.
        rememberOfferNumbers(storage, targets.map(target => target.job.number));
        atomicWrite(storage, entries);
        for (const target of targets) {
          const saved = updated.get(target.draftMeta.id);
          target.draftMeta = clone(saved.meta);
          baselines.set(saved.id, comparable(saved));
          localSaved.set(saved.id, comparable(saved));
        }
        activeState = current;
        if (entries.some(([key]) => key === KEYS.settings)) {
          settingsText = storage.getItem(KEYS.settings);
          settingsSaved = JSON.stringify(writeSettings ? settingsRates || current.rates : initialRates);
        }
        legacyText = storage.getItem(KEYS.draft);
        if (replace) protectedRecords.clear();
        return { ok: !(writeSettings && protectedRecords.has('settings')), warning: recoveryWarning() };
      } catch (error) {
        return { ok: false, error, warning: [recoveryWarning(),
          error.code === 'OFFER_NUMBER_UNAVAILABLE' ? error.message :
          'Změny se nepodařilo uložit v prohlížeči. Stáhněte zálohu v Nastavení, než stránku zavřete.'].filter(Boolean).join(' ') };
      }
    }
    const partial = settingsText === null && legacyText !== null;
    // Persist an existing concept's migrated number. A fresh starter is saved by
    // the editor after sync captures its initial snapshot, so untouched defaults
    // still yield to company settings instead of creating a first-sync conflict.
    if (assignedNumber && (selected || migrated)) {
      const result = save(state);
      if (!result.ok || result.warning) numberingWarning = result.warning;
    }
    return { state, migrated, warning: recoveryWarning() || numberingWarning ||
      (partial ? 'Část uložených údajů chybí. Zkontrolujte nabídku a nastavení.' : ''), save };
  }
  function openDraft(storage, id, original, initialDate, options = {}) {
    const loaded = load(storage, original, initialDate, { ...options, selectId: id });
    atomicWrite(storage, [[KEYS.draft, compatibilityDraft(draftRecord(loaded.state))], [KEYS.activeDraft, id]]);
    return loaded;
  }
  function archiveDraft(storage, id) {
    const records = readDraftRecords(storage), record = records.find(entry => entry.id === id);
    if (!record) throw Error('Rozpracovaná nabídka již není dostupná.');
    record.meta.archived = true;
    record.meta.updatedAt = timestamp();
    atomicWrite(storage, [[KEYS.drafts, JSON.stringify(records)]]);
    return clone(record);
  }
  function newOffer(state, original, date, storage) {
    const next = defaults(original);
    next.rates = clone(state.rates);
    next.job.date = date;
    next.job.offerFormat = state.job.offerFormat;
    next.job.includeAlternatives = state.job.includeAlternatives;
    next.job.supplierProfile = state.job.supplierProfile;
    next.draftMeta = newMeta();
    if (storage !== undefined) ensureOfferNumber(storage, next);
    return next;
  }
  function revisionState(record, original, storage) {
    const next = normalize(record.state, original, { snapshot: true });
    next.draftMeta = newMeta({ seriesId: record.seriesId || 'legacy-' + record.id, baseQuoteId: record.id });
    if (storage !== undefined) ensureOfferNumber(storage, next);
    return next;
  }
  function duplicateState(record, original, date, storage) {
    const next = normalize(record.state, original, { snapshot: true });
    const fresh = newOffer(next, original, date);
    for (const key of ['customer', 'customerAddress', 'customerIco', 'customerDic', 'address', 'number', 'contact', ...contactFields, 'detail', 'date',
      'distance', 'distanceSource', 'route', 'logisticsMode', 'trips', 'nights', 'mealDays']) next.job[key] = fresh.job[key] === undefined ? undefined : clone(fresh.job[key]);
    for (const key of ['customer', 'customerAddress', 'customerIco', 'customerDic', 'address', 'number', 'contact', ...contactFields, 'detail']) next.job[key] = '';
    delete next.customerAres;
    next.draftMeta = fresh.draftMeta;
    if (storage !== undefined) ensureOfferNumber(storage, next);
    return next;
  }

  function exportBackup(state, date = new Date().toISOString(), options = {}) {
    if (object(date)) { options = date; date = new Date().toISOString(); }
    const snapshot = clone(state);
    delete snapshot.companySettings;
    delete snapshot.offerNumbering;
    const backup = { application: 'PURkalkulacka', version: VERSION, exportedAt: date, state: snapshot };
    // Pending company edits belong beside the concept, never in its rate snapshot.
    if (object(options.settingsRates)) backup.companySettings = { version: VERSION, rates: clone(options.settingsRates) };
    if (options.storage) {
      try { backup.offerNumbering = numberingSnapshot(options.storage, state); }
      catch { /* A damaged counter must not prevent a backup of recoverable customer data. */ }
    }
    return JSON.stringify(backup, null, 2);
  }

  function importBackup(text, original) {
    let value;
    try { value = JSON.parse(text); }
    catch { throw new Error('Soubor není platná záloha JSON.'); }
    if (value.application !== 'PURkalkulacka' || value.version !== VERSION) throw new Error('Soubor není podporovaná záloha PUR kalkulačky.');
    const state = normalize(value.state, original, { snapshot: true });
    if (value.companySettings !== undefined) {
      if (!object(value.companySettings) || value.companySettings.version !== VERSION || !object(value.companySettings.rates))
        throw new Error('Záloha neobsahuje podporované firemní nastavení.');
      // The caller must explicitly restore these through writeSettings; ordinary saves ignore them.
      state.companySettings = normalize({ job: {}, rates: value.companySettings.rates }, original).rates;
    }
    if (value.offerNumbering !== undefined) {
      if (!validNumbering(value.offerNumbering)) throw numberingError('Záloha neobsahuje podporované údaje číslování nabídek.');
      state.offerNumbering = { version: VERSION, last: value.offerNumbering.last };
    }
    return state;
  }

  // The list is independent of autosave. Store amounts as quoted, never reprice
  // historical CSV rows using the current rates. Reject malformed lists on write.
  function readArchive(storage, { raw = false } = {}) {
    const records = JSON.parse(storage.getItem(KEYS.archive) ?? '[]');
    if (!Array.isArray(records) || records.some(record => !object(record) ||
      typeof record.id !== 'string' || !object(record.state?.job) || !object(record.state?.rates) ||
      !object(record.quote) || !Number.isFinite(record.quote.price))) throw new Error('Neplatný seznam zakázek.');
    return raw ? records : archiveMetadata(records);
  }

  function archiveMetadata(records) {
    const result = records.map(record => clone(record));
    const legacy = new Map();
    for (const record of [...result].sort((a, b) => String(a.savedAt || '').localeCompare(String(b.savedAt || '')) || a.id.localeCompare(b.id))) {
      if (validId(record.seriesId) && Number.isSafeInteger(record.revision) && record.revision > 0) continue;
      const job = record.state.job;
      const key = job.number ? JSON.stringify([record.quote.supplier, job.supplierProfile, String(job.number).trim().toLowerCase()]) : record.id;
      let group = legacy.get(key);
      if (!group) { group = { seriesId: 'legacy-' + record.id, revision: 0, last: null }; legacy.set(key, group); }
      record.seriesId = group.seriesId; record.revision = ++group.revision; record.baseQuoteId = group.last;
      record.versionId ||= record.id.replace(/-/g, '').slice(-8).toUpperCase();
      group.last = record.id;
    }
    for (const record of result) {
      record.versionId ||= record.id.replace(/-/g, '').slice(-8).toUpperCase();
      record.revisionConflict = result.some(other => other.id !== record.id && other.seriesId === record.seriesId && other.revision === record.revision);
    }
    return result;
  }
  function revisionMetadata(storage, state) {
    if (!validMeta(state.draftMeta)) state.draftMeta = newMeta();
    assertOfferNumberAvailable(storage, state);
    const records = readArchive(storage), base = records.find(record => record.id === state.draftMeta.baseQuoteId);
    const seriesId = base?.seriesId || state.draftMeta.seriesId;
    const revision = Math.max(0, ...records.filter(record => record.seriesId === seriesId).map(record => record.revision)) + 1;
    const id = newId(), versionId = id.replace(/-/g, '').slice(-8).toUpperCase();
    return { id, seriesId, revision, baseQuoteId: base?.id || null, createdAt: timestamp(),
      label: 'V' + String(revision).padStart(2, '0'), versionId };
  }
  function isIssuedDraft(draft, records = []) {
    const state = draft.state || draft;
    const baseId = state.draftMeta?.baseQuoteId || draft.baseQuoteId;
    const record = records.find(item => item.id === baseId);
    return !!record && quoteContent(state) === quoteContent(record.state);
  }
  function revisionLabel(record, records = []) {
    const revision = Number.isSafeInteger(record.revision) ? record.revision : 1;
    const collision = record.revisionConflict || records.some(other => other.id !== record.id && other.seriesId === record.seriesId && other.revision === revision);
    return 'V' + String(revision).padStart(2, '0') + (collision ? ' · ' + (record.versionId || record.id.replace(/-/g, '').slice(-8).toUpperCase()) : '');
  }

  function addToArchive(storage, state, model, calculation, { pdf, revisionMeta } = {}) {
    const records = readArchive(storage, { raw: true });
    const meta = revisionMeta || revisionMetadata(storage, state);
    const current = archiveMetadata(records);
    assertOfferNumberAvailable(storage, state, { seriesId: meta.seriesId });
    if (current.some(record => record.id !== meta.id && record.seriesId === meta.seriesId && record.revision >= meta.revision))
      throw Object.assign(Error('Mezitím vznikla další verze nabídky. Koncept zůstal uložený. Dokončení zopakujte, nová verze dostane další číslo.'), { code: 'REVISION_CONFLICT' });
    if (records.some(record => record.id === meta.id)) throw Object.assign(Error('Tato verze již byla uložena. Původní PDF zůstalo beze změny.'), { code: 'REVISION_EXISTS' });
    const quote = {
      ...(calculation.ursa ? { ursa: true, construction: model.scope.construction, application: model.scope.method } : {}),
      supplier: model.supplier.name, layers: model.scope.layers.map(layer => layer.name + ' ' + layer.mm + ' mm').join(' + '),
      area: calculation.area, volume: calculation.volume, thickness: calculation.t, unitPrice: calculation.baseUnitPrice,
      adjustment: calculation.adjustment ?? 0, surcharge: calculation.surcharge,
      price: model.totals.price, total: model.totals.total, advance: model.totals.advance ?? null,
      advancePercent: model.totals.advancePercent ?? null, balance: model.totals.balance ?? null,
      cost: calculation.cost, contribution: Math.round(calculation.contribution * 100) / 100,
    };
    const record = { id: meta.id, savedAt: meta.createdAt, state: clone(state), quote,
      seriesId: meta.seriesId, revision: meta.revision, baseQuoteId: meta.baseQuoteId || null,
      draftId: state.draftMeta?.id || null, versionId: meta.versionId };
    if (pdf) record.pdf = clone(pdf);
    records.unshift(record);
    rememberOfferNumbers(storage, [state.job.number]);
    storage.setItem(KEYS.archive, JSON.stringify(records));
    if (validMeta(state.draftMeta)) { state.draftMeta.seriesId = meta.seriesId; state.draftMeta.baseQuoteId = record.id; }
    return record;
  }

  function removeFromArchive(storage, id) {
    const records = readArchive(storage, { raw: true });
    if (!records.some(record => record.id === id)) return;
    rememberOfferNumbers(storage, records.map(record => record.state.job.number));
    const metadata = new Map(archiveMetadata(records).map(record => [record.id, record]));
    const remaining = records.filter(record => record.id !== id).map(record => {
      if (validId(record.seriesId) && Number.isSafeInteger(record.revision) && record.revision > 0) return record;
      // Resolve legacy lineage before removal so surviving revisions never change series or number.
      const { seriesId, revision, baseQuoteId, versionId } = metadata.get(record.id);
      return { ...record, seriesId, revision, baseQuoteId, versionId };
    });
    storage.setItem(KEYS.archive, JSON.stringify(remaining));
  }

  function archiveCsv(records) {
    const columns = ['Dodavatel', 'Číslo', 'Datum', 'Zákazník', 'Místo', 'Konstrukce', 'Izolace',
      'Množství', 'Jednotka', 'Kč za jednotku bez příplatku', 'Odhad plochy (m²)', 'Čistý objem (m³)',
      'Tloušťka (mm)', 'Cena bez DPH', 'Režim DPH', 'Celkem', 'Záloha', 'Náklady', 'Zisk zakázky',
      'Příplatek', 'Dorovnání na cílovou cenu', 'Záloha (%)', 'Doplatek',
      'Série nabídky', 'Verze', 'ID verze', 'Vychází z verze', 'Datum uložení'];
    const cell = value => {
      if (typeof value === 'number') return String(value).replace('.', ',');
      const text = String(value ?? '').replace(/[\r\n]+/g, ' ');
      // Quoting alone does not stop a spreadsheet from evaluating a formula.
      return '"' + (/^\s*[=+@-]/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
    };
    const rows = archiveMetadata(records).map(record => {
      const { state: { job }, quote } = record;
      const cycles = !quote.ursa && job.quantityMode === 'cycles';
      const volume = !quote.ursa && job.quantityMode === 'volume';
      return [quote.supplier, job.number, job.date, job.customer, job.address, quote.ursa ? quote.construction + ' · ' + quote.application : job.construction, quote.layers,
        cycles ? job.cycleCount : volume ? job.netVolume : quote.ursa ? quote.area : job.area, cycles ? 'cyklus' : volume ? 'm³' : 'm²', quote.unitPrice,
        cycles || volume ? Number(quote.area.toFixed(2)) : '', Number(quote.volume.toFixed(4)), quote.thickness,
        quote.price, job.vat, quote.total, quote.advance, quote.cost, quote.contribution, quote.surcharge, quote.adjustment,
        quote.advance == null ? '' : quote.advancePercent ?? job.advancePercent ?? 30,
        quote.advance == null ? '' : quote.balance ?? Math.round((quote.total - quote.advance) * 100) / 100,
        record.seriesId, revisionLabel(record, records), record.versionId, record.baseQuoteId || '', record.savedAt || ''];
    });
    return '\uFEFF' + [columns, ...rows].map(row => row.map(cell).join(';')).join('\r\n') + '\r\n';
  }

  return { VERSION, KEYS, DEFAULT_TERMS, supplierKeys, defaults, normalize, load, newOffer, exportBackup, importBackup,
    readArchive, addToArchive, removeFromArchive, archiveCsv, readDraftRecords, listDrafts, openDraft, archiveDraft,
    readSettings, revisionState, duplicateState, revisionMetadata, revisionLabel, isIssuedDraft, validDraft,
    customerContact, syncCustomerContact, validEmail, quoteContent, ensureOfferNumber, readOfferNumbering, numberingSnapshot, restoreOfferNumbering, assertOfferNumberAvailable };
});
