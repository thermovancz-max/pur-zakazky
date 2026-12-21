// Shared settings, independent draft records and immutable offer snapshots. The active draft stays on this device.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(root, require('./storage.js'), require('node:crypto').webcrypto);
  else root.PURWorkspaceSync = factory(root, root.PURStorage, root.crypto);
})(globalThis, function (root, local, webCrypto) {
  'use strict';

  const metaKey = 'pur-kalkulacka-workspace-sync-v1';
  const lockKey = 'pur-kalkulacka-workspace-sync';
  const path = '/api/workspace';
  // The number counter joins local concurrency checks, but never the shared payload.
  const names = ['settings', 'draft', 'drafts', 'archive', 'offerNumber'];
  const singleton = new Set(['settings']);
  const isDraft = (key) => /^draft:[A-Za-z0-9_-]{1,100}$/.test(key);
  const quoteKey = (id) => 'quote:' + id;
  const isQuote = (key) => /^quote:[A-Za-z0-9_-]{1,100}$/.test(key);
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isKey = (key) => typeof key === 'string' && (singleton.has(key) || isDraft(key) || isQuote(key));
  const isVersion = (version) => Number.isSafeInteger(version) && version > 0;
  const isHash = (hash) => typeof hash === 'string' && /^(?:-|[a-f0-9]{64})$/.test(hash);
  const empty = { version: 0, hash: '-', value: null };
  const maxChanges = 250;
  const maxRequest = 8 * 1024 * 1024;
  const maxValue = 3 * 1024 * 1024;
  const maxPdf = 12 * 1024 * 1024;
  const pdfMime = 'application/pdf';
  const fileId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const quoteFilesDb = 'pur-kalkulacka-quote-pdf-v1';
  const encoder = new TextEncoder();
  const bytes = (value) => encoder.encode(value).length;

  function validPdf(pdf) {
    return (
      object(pdf) &&
      typeof pdf.id === 'string' &&
      fileId.test(pdf.id) &&
      typeof pdf.name === 'string' &&
      pdf.name.length > 0 &&
      pdf.name.length <= 180 &&
      Number.isSafeInteger(pdf.size) &&
      pdf.size >= 5 &&
      pdf.size <= maxPdf
    );
  }

  function quoteRepository(options = {}) {
    const selected = options.context || root.PURBackup?.context();
    const name = selected?.databaseName(quoteFilesDb) || quoteFilesDb;
    const driver = options.indexedDB || root.indexedDB || root.window?.indexedDB;
    const check = () => selected?.assertCurrent();
    let ready;
    function open() {
      return (ready ||= new Promise((resolve, reject) => {
        if (!driver) return reject(Error('Úložiště PDF v prohlížeči není dostupné.'));
        const request = driver.open(name, 1);
        request.onupgradeneeded = () => request.result.createObjectStore('files');
        request.onsuccess = () => {
          request.result.onversionchange = () => { request.result.close(); ready = undefined; };
          resolve(request.result);
        };
        request.onerror = () => reject(Error('Úložiště PDF v prohlížeči se nepodařilo otevřít.'));
        request.onblocked = () => reject(Error('Úložiště PDF blokuje jiné okno kalkulačky.'));
      }).catch(error => { ready = undefined; throw error; }));
    }
    async function get(id, blob) {
      check(); const database = await open(); check();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction('files', blob ? 'readwrite' : 'readonly');
        const store = transaction.objectStore('files');
        const request = blob ? store.put(blob, id) : store.get(id);
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(Error('Soubor se nepodařilo uložit nebo přečíst v prohlížeči.'));
      });
    }
    async function snapshot() {
      check(); const database = await open(); check();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction('files', 'readonly'), store = transaction.objectStore('files');
        const keys = store.getAllKeys(), values = store.getAll();
        transaction.oncomplete = () => resolve({ files: keys.result.map((id, index) => ({ id, blob: values.result[index] })) });
        transaction.onabort = () => reject(Error('Úplný seznam PDF nelze načíst.'));
      });
    }
    async function importSnapshot(snapshot) {
      if (!selected?.staging) throw Error('PDF lze hromadně obnovit pouze do nové nepoužívané kopie.');
      if (!Array.isArray(snapshot?.files) || new Set(snapshot.files.map(file => file.id)).size !== snapshot.files.length)
        throw Error('Obnova PDF obsahuje neplatný seznam souborů.');
      for (const file of snapshot.files) {
        if (!fileId.test(file.id)) throw Error('Obnova PDF obsahuje neplatné ID.');
        await verifyPdf(file.blob, file.blob?.size);
        if (file.blob.size > maxPdf) throw Error('Obnovované PDF překračuje 12 MiB.');
      }
      const database = await open();
      return new Promise((resolve, reject) => {
        const transaction = database.transaction('files', 'readwrite'), store = transaction.objectStore('files');
        transaction.oncomplete = () => resolve();
        transaction.onabort = () => reject(Error('Úplnou kopii PDF se nepodařilo uložit.'));
        try { store.clear(); for (const file of snapshot.files) store.add(file.blob, file.id); }
        catch { transaction.abort(); }
      });
    }
    async function destroy() {
      if (!selected?.staging) throw Error('Aktivní úložiště PDF nelze odstranit.');
      const database = await open(); database.close(); ready = undefined;
      return new Promise((resolve, reject) => {
        const request = driver.deleteDatabase(name);
        request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
        request.onblocked = () => reject(Error('Dočasnou kopii PDF blokuje jiné okno.'));
      });
    }
    return { name, baseName: quoteFilesDb, get, snapshot, importSnapshot, destroy };
  }
  let quoteFiles;
  async function localQuotePdf(id, blob) {
    quoteFiles ||= quoteRepository();
    return quoteFiles.get(id, blob);
  }

  async function verifyPdf(blob, size) {
    if (!blob || blob.type !== pdfMime || blob.size !== size)
      throw Error('PDF nabídky nemá očekávaný formát nebo velikost.');
    if ((await blob.slice(0, 5).text()) !== '%PDF-') throw Error('Soubor neobsahuje platný začátek PDF.');
  }

  async function saveQuotePdf(file) {
    const pdf = { id: webCrypto.randomUUID(), name: file?.name, size: file?.size };
    if (!validPdf(pdf)) throw Error('PDF nabídky chybí nebo překročilo limit 12 MiB.');
    await verifyPdf(file, pdf.size);
    await localQuotePdf(pdf.id, file);
    return pdf;
  }

  async function getQuotePdf(record) {
    if (typeof record?.id !== 'string' || !isQuote(quoteKey(record.id)) || !validPdf(record.pdf))
      throw Error('U této nabídky není uložen původní PDF soubor.');
    const { pdf } = record;
    let blob = await localQuotePdf(pdf.id).catch(() => undefined);
    if (!blob) {
      if (!root.document?.documentElement.hasAttribute('data-workspace'))
        throw Error('PDF nabídky není v tomto prohlížeči dostupné.');
      const response = await root.fetch(path + '/quotes/' + encodeURIComponent(record.id) + '/pdf', {
        credentials: 'same-origin',
        cache: 'no-store',
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok)
        throw Error(
          response.status === 401
            ? 'Přihlášení vypršelo. Znovu se přihlaste a stáhněte PDF.'
            : 'Původní PDF nabídky se z firemní evidence nepodařilo načíst.'
        );
      blob = await response.blob();
      await verifyPdf(blob, pdf.size);
      await localQuotePdf(pdf.id, blob).catch(() => {});
    } else await verifyPdf(blob, pdf.size);
    return new File([blob], pdf.name, { type: pdfMime });
  }

  function validValue(key, value) {
    if (isDraft(key)) return value === null || (local.validDraft(value) && value.id === key.slice(6));
    if (isQuote(key))
      return (
        value === null ||
        (object(value) &&
          value.id === key.slice(6) &&
          object(value.state?.job) &&
          object(value.state?.rates) &&
          object(value.quote) &&
          Number.isFinite(value.quote.price) &&
          (value.pdf === undefined || validPdf(value.pdf)) &&
          (value.savedAt === undefined || typeof value.savedAt === 'string'))
      );
    return (
      object(value) &&
      value.version === local.VERSION &&
      object(value[key === 'settings' ? 'rates' : 'job']) &&
      (key !== 'draft' || value.customerAres === undefined || object(value.customerAres))
    );
  }

  function canonical(value) {
    return JSON.stringify(value, (key, entry) =>
      object(entry)
        ? Object.fromEntries(
            Object.keys(entry)
              .sort()
              .map((name) => [name, entry[name]])
          )
        : entry
    );
  }

  async function fingerprint(value) {
    if (value === null) return '-';
    const digest = new Uint8Array(await webCrypto.subtle.digest('SHA-256', encoder.encode(canonical(value))));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  function create({
    storage,
    onStatus = () => {},
    onRestore = () => {},
    fetchImpl = root.fetch?.bind(root),
    debounceMs = 600,
    locks = root.navigator?.locks,
  }) {
    function raw() {
      storage.assertCurrent?.();
      return Object.fromEntries(names.map((name) => [name, storage.getItem(local.KEYS[name])]));
    }

    function snapshot(source) {
      const values = new Map();
      for (const key of singleton) {
        if (source[key] === null) continue;
        const value = JSON.parse(source[key]);
        if (!validValue(key, value)) throw Error('Místní nastavení nebo nabídku nelze načíst.');
        values.set(key, value);
      }
      const drafts = local.readDraftRecords({ getItem: () => source.drafts });
      for (const draft of drafts) values.set('draft:' + draft.id, draft);
      const quotes = local.readArchive({ getItem: () => source.archive }, { raw: true });
      // Resolve old series against the entire local archive, before the upload is split into batches.
      const lineage = new Map(local.readArchive({ getItem: () => source.archive }).map(record => [record.id, record]));
      for (const rawQuote of quotes) {
        const normalized = lineage.get(rawQuote.id);
        const quote = isQuote(quoteKey(rawQuote.seriesId)) && Number.isSafeInteger(rawQuote.revision) && rawQuote.revision > 0
          ? rawQuote : { ...rawQuote, seriesId: normalized.seriesId, revision: normalized.revision,
            baseQuoteId: normalized.baseQuoteId, versionId: normalized.versionId };
        const key = quoteKey(quote.id);
        if (!isQuote(key) || !validValue(key, quote) || values.has(key))
          throw Error('Seznam místních nabídek obsahuje neplatný odkaz nebo soubor PDF.');
        values.set(key, quote);
      }
      return values;
    }

    function metadata() {
      const text = storage.getItem(metaKey);
      if (text === null) return { text, data: { base: {}, seeds: {}, pending: null } };
      try {
        const data = JSON.parse(text);
        if (!object(data.base) || !object(data.seeds)) throw Error();
        const base = Object.fromEntries(
          Object.entries(data.base).filter(
            ([key, item]) => isKey(key) && isVersion(item?.version) && isHash(item?.hash)
          )
        );
        const seeds = Object.fromEntries(
          Object.entries(data.seeds).filter(([key, hash]) => (singleton.has(key) || isDraft(key)) && isHash(hash))
        );
        const pending = data.pending;
        const validPending =
          typeof pending?.id === 'string' &&
          /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(pending.id) &&
          Array.isArray(pending.items) &&
          pending.items.length > 0 &&
          pending.items.length <= maxChanges &&
          pending.items.every(
            (item) =>
              isKey(item?.key) &&
              isHash(item.hash) &&
              (item.expectedVersion === 0 || isVersion(item.expectedVersion))
          );
        return { text, data: { base, seeds, pending: validPending ? pending : null } };
      } catch {
        // Missing revision metadata only reduces automatic merges. Divergent content must still be confirmed.
        return { text, data: { base: {}, seeds: {}, pending: null } };
      }
    }

    let initial;
    try {
      initial = raw();
    } catch {}
    let started = false;
    let bootstrapReady = false;
    let paused = 0, pendingOnResume = false;
    let active;
    let timer;
    let queued = false;
    let requested;
    let conflicts = new Map();
    let quoteStates = new Map();
    let seedCandidates;
    const stagedPdfs = new Set();

    const exclusive = (work) => (locks?.request ? locks.request(lockKey, work) : work());
    const status = (message, { error = false, conflict = false, pending = false, code } = {}) => {
      onStatus({ message, error, conflict, pending, bootstrapReady, ...(code ? { code } : {}) });
    };
    const conflictsMatch = (confirmation, items) =>
      confirmation?.size === items.size &&
      Array.from(items).every(([key, item]) => confirmation.get(key) === item);
    const guard = (original, metaText) =>
      names.every((name) => storage.getItem(local.KEYS[name]) === original[name]) &&
      storage.getItem(metaKey) === metaText;

    async function request(options, target = path) {
      storage.assertCurrent?.();
      if (storage.copyId) throw Error('Obnovená kopie je místní a neodesílá data do firmy.');
      if (!fetchImpl) throw Error('Firemní evidence není dostupná.');
      let response;
      try {
        response = await fetchImpl(target, {
          ...options,
          credentials: 'same-origin',
          cache: 'no-store',
          signal: AbortSignal.timeout(60000),
        });
      } catch {
        throw Error('Spojení s firemní evidencí se přerušilo. Změny jsou v prohlížeči.');
      }
      if (response.status === 401) throw Error('Přihlášení vypršelo. Změny jsou v prohlížeči.');
      if (!response.ok) {
        const reply = await response.json().catch(() => ({}));
        // Only optimistic workspace version conflicts can be retried by reading again.
        // Number collisions and missing files require their own recovery, not another identical POST.
        if (response.status === 409 && reply?.error === 'CONFLICT' && target === path && options?.method === 'POST')
          return null;
        throw Object.assign(
          Error(
            typeof reply?.message === 'string' && reply.message.length <= 240
              ? reply.message
              : 'Firemní evidence je dočasně nedostupná. Změny jsou v prohlížeči.'
          ),
          { code: reply?.error }
        );
      }
      return response.json();
    }

    let legacySharedDraft = null;
    async function readRemote() {
      const reply = await request();
      if (!Array.isArray(reply?.items)) throw Error('Firemní evidence poslala neplatný seznam.');
      const result = new Map();
      legacySharedDraft = null;
      for (const item of reply.items) {
        if (item?.key === 'draft') {
          if (!isVersion(item.version) || item.value?.version !== local.VERSION || !object(item.value.job))
            throw Error('Původní firemní koncept nelze bezpečně převést. Místní práce zůstala zachována.');
          legacySharedDraft = item.value;
          continue;
        }
        if (!isKey(item?.key)) continue;
        if (!isVersion(item.version) || !validValue(item.key, item.value) || result.has(item.key))
          throw Error('Firemní evidence poslala neplatnou verzi údajů.');
        result.set(item.key, item);
      }
      await Promise.all(
        Array.from(result.values(), async (item) => {
          item.hash = await fingerprint(item.value);
        })
      );
      return result;
    }

    function writeLocal(original, plan, metaText, nextMeta, observedNumbers) {
      const expected = new Map(names.map((name) => [local.KEYS[name], original[name]]));
      expected.set(metaKey, metaText);
      const before = { getItem: key => expected.get(key) ?? null };
      const numbering = local.numberingSnapshot(before, undefined, { numbers: observedNumbers });
      const next = new Map();
      // Remember both observed remote numbers and sources about to be deleted.
      // Commit this with the guarded restore so quota failure cannot lose the only
      // surviving record of a number, and another tab's higher counter is retained.
      if (numbering.last > local.readOfferNumbering(before).last)
        next.set(local.KEYS.offerNumber, JSON.stringify(numbering));
      for (const [key, value] of plan) {
        if (singleton.has(key)) next.set(local.KEYS[key], JSON.stringify(value));
      }
      if (Array.from(plan.keys()).some(isDraft)) {
        const drafts = new Map(local.readDraftRecords({ getItem: () => original.drafts }).map(record => [record.id, record]));
        for (const [key, value] of plan) if (isDraft(key)) {
          if (value === null) drafts.delete(key.slice(6)); else drafts.set(value.id, value);
        }
        next.set(local.KEYS.drafts, JSON.stringify([...drafts.values()]));
        const activeId = storage.getItem(local.KEYS.activeDraft);
        const active = drafts.get(activeId);
        if (active && plan.has('draft:' + activeId)) next.set(local.KEYS.draft, JSON.stringify({
          version: local.VERSION, job: active.job, rates: active.rates, customerAres: active.customerAres, draftMeta: active.meta }));
      }
      if (Array.from(plan.keys()).some(isQuote)) {
        const archive = snapshot(original);
        for (const [key, value] of plan) if (isQuote(key)) archive.set(key, value);
        const quotes = Array.from(archive)
          .filter(([key, value]) => isQuote(key) && value !== null)
          .map(([, value]) => value)
          .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
        next.set(local.KEYS.archive, JSON.stringify(quotes));
      }
      next.set(metaKey, JSON.stringify(nextMeta));
      if (!guard(original, metaText)) return false;
      const written = [];
      try {
        for (const [key, value] of next) {
          const previous = storage.getItem(key);
          if (previous !== expected.get(key)) throw Object.assign(Error(), { concurrent: true });
          if (previous === value) continue;
          storage.setItem(key, value);
          written.push({ key, value, previous });
          expected.set(key, value);
        }
        if (Array.from(expected).some(([key, value]) => storage.getItem(key) !== value))
          throw Object.assign(Error(), { concurrent: true });
      } catch (error) {
        for (const { key, value, previous } of written.reverse()) {
          try {
            if (storage.getItem(key) !== value) continue;
            if (previous === null) storage.removeItem(key);
            else storage.setItem(key, previous);
          } catch {}
        }
        if (error.concurrent) return false;
        throw Error('V prohlížeči není místo pro bezpečné obnovení firemní evidence.');
      }
      if (plan.size) onRestore();
      return true;
    }

    async function seedBootstrap() {
      if (!seedCandidates) return;
      const candidates = seedCandidates;
      const { text, data } = metadata();
      for (const [key, value] of candidates) if (!data.seeds[key]) data.seeds[key] = await fingerprint(value);
      if (storage.getItem(metaKey) !== text) return;
      if (candidates.size) storage.setItem(metaKey, JSON.stringify(data));
      seedCandidates = null;
    }

    function batch(changes) {
      const first = [];
      let size = 100;
      for (const item of changes) {
        const { hash, ...change } = item;
        const added = bytes(JSON.stringify(change)) + 1;
        if (first.length === maxChanges || size + added > maxRequest) break;
        size += added;
        first.push(item);
      }
      return first;
    }

    function rememberedBatch(state, changes) {
      const items = changes.map(({ key, expectedVersion, hash }) => ({ key, expectedVersion, hash }));
      const previous = state.pending;
      return previous && JSON.stringify(previous.items) === JSON.stringify(items)
        ? previous
        : { id: webCrypto.randomUUID(), items };
    }

    async function synchronize(confirmation, canRetryConflict = true) {
      await seedBootstrap();
      status('Ověřuji firemní evidenci…', { pending: true, conflict: conflicts.size > 0 });
      const remote = await readRemote();
      const original = raw();
      const values = snapshot(original);
      // Preserve the formerly shared concept as a separate, explicitly selectable record.
      // Never restore its contents into the device's active calculator.
      let migratedDraft;
      if (legacySharedDraft && !remote.has('draft:legacy-shared') && !values.has('draft:legacy-shared')) {
        const rates = remote.get('settings')?.value?.rates || values.get('settings')?.rates || {};
        const date = ''; // The legacy singleton did not record its creation/update time.
        migratedDraft = { version: local.VERSION, id: 'legacy-shared', job: legacySharedDraft.job, rates,
          ...(legacySharedDraft.customerAres ? { customerAres: legacySharedDraft.customerAres } : {}),
          meta: { id: 'legacy-shared', seriesId: 'legacy-shared', baseQuoteId: null, createdAt: date, updatedAt: date, archived: false } };
        values.set('draft:legacy-shared', migratedDraft);
      }
      const { text, data: state } = metadata();
      const known = state.base;
      const localHashes = new Map();
      await Promise.all(
        Array.from(values, async ([key, value]) => localHashes.set(key, await fingerprint(value)))
      );
      for (const item of state.pending?.items || []) {
        const saved = remote.get(item.key);
        if (saved?.version === item.expectedVersion + 1 && saved.hash === item.hash)
          known[item.key] = { version: saved.version, hash: saved.hash };
      }
      const restore = new Map();
      if (migratedDraft) restore.set('draft:legacy-shared', migratedDraft);
      const changes = [];
      const nextConflicts = new Map();
      const conflictItems = new Map();
      const keys = new Set([...Object.keys(known), ...values.keys(), ...remote.keys()]);
      for (const key of [...keys].sort()) {
        const before = known[key];
        const from = remote.get(key) || empty;
        const value = values.get(key) ?? null;
        const hash = localHashes.get(key) || '-';
        const acknowledge = () => {
          if (from.version) known[key] = { version: from.version, hash: from.hash };
          delete state.seeds[key];
        };
        if (
          before &&
          (from.version < before.version || (from.version === before.version && from.hash !== before.hash))
        )
          throw Error('Firemní evidence vrátila nekonzistentní revizi. Místní údaje zůstaly zachované.');
        if (hash === from.hash) {
          acknowledge();
        } else if (!before && !from.version && hash === state.seeds[key]) {
          // Startup can populate the editable form before the first cloud read.
          // Sync it only after someone makes an actual change.
        } else if (
          from.version &&
          (hash === state.seeds[key] ||
            hash === before?.hash ||
            (hash === '-' && (!before || singleton.has(key))))
        ) {
          restore.set(key, from.value);
          acknowledge();
        } else if (!from.version || from.hash === before?.hash) {
          acknowledge();
          changes.push({ key, expectedVersion: from.version, value, hash });
        } else {
          nextConflicts.set(key, [from.version, from.hash, hash].join(':'));
          conflictItems.set(key, from);
        }
      }
      if (!guard(original, text)) {
        queued = true;
        return;
      }
      if (conflictsMatch(confirmation?.items, nextConflicts)) {
        for (const [key, item] of conflictItems) {
          if (confirmation.strategy === 'local') {
            changes.push({
              key,
              expectedVersion: item.version,
              value: values.get(key) ?? null,
              hash: localHashes.get(key) || '-',
            });
          } else {
            restore.set(key, item.value);
          }
          known[key] = { version: item.version, hash: item.hash };
          delete state.seeds[key];
        }
        nextConflicts.clear();
      }
      conflicts = nextConflicts;
      changes.sort((a, b) => a.key.localeCompare(b.key));
      const eligible = [];
      const uploads = new Map();
      let oversize = false;
      let missingPdf = false;
      for (const change of changes) {
        const { key, value } = change;
        if (bytes(JSON.stringify(value)) > maxValue) {
          oversize = true;
          continue;
        }
        const pdf = isQuote(key) ? value?.pdf : null;
        if (pdf && !stagedPdfs.has(pdf.id) && remote.get(key)?.value?.pdf?.id !== pdf.id) {
          try {
            const blob = await localQuotePdf(pdf.id);
            await verifyPdf(blob, pdf.size);
            uploads.set(key, { id: pdf.id, blob });
          } catch {
            missingPdf = true;
            continue;
          }
        }
        eligible.push(change);
      }
      const part = batch(eligible);
      const more = eligible.length > part.length;
      function finalStatus(message) {
        if (conflicts.size) {
          status('Místní a firemní údaje se liší. Místní změny zůstaly zachované.', {
            error: true,
            conflict: true,
            pending: queued || oversize || missingPdf,
          });
        } else if (oversize) {
          status('Jedna z položek překročila 3 MiB. Změny jsou v prohlížeči.', {
            error: true,
            pending: true,
          });
        } else if (missingPdf) {
          status('Místní PDF jedné z nabídek chybí nebo nejde načíst. Tato nabídka čeká na uložení.', {
            error: true,
            pending: true,
          });
        } else {
          status(message, { pending: queued });
        }
      }
      state.pending = part.length ? rememberedBatch(state, part) : null;
      const observedNumbers = Array.from(remote, ([key, item]) => isDraft(key) ? item.value?.job.number
        : isQuote(key) ? item.value?.state.job.number : undefined);
      if (legacySharedDraft) observedNumbers.push(legacySharedDraft.job.number);
      if (!writeLocal(original, restore, text, state, observedNumbers)) {
        queued = true;
        return;
      }
      // writeLocal has completed onRestore, including the first company tariff.
      // A later rejected upload must not prevent the active draft from confirming/correcting its number.
      bootstrapReady = true;
      const applied = raw();
      const dirty = new Set(changes.map(({ key }) => key));
      quoteStates = new Map(
        Array.from(keys, (key) => [
          key,
          conflicts.has(key) ? 'conflict' : dirty.has(key) ? 'pending' : known[key] ? 'saved' : 'unknown',
        ])
      );
      if (!part.length) {
        finalStatus(restore.size ? 'Načteno z firemní evidence' : 'Firemní evidence je aktuální');
        return;
      }
      const pendingText = JSON.stringify(state);
      status('Ukládám do firemní evidence…', { pending: true, conflict: conflicts.size > 0 });
      for (const { key } of part) {
        const attachment = uploads.get(key);
        if (!attachment || stagedPdfs.has(attachment.id)) continue;
        const id = encodeURIComponent(attachment.id);
        await request(
          { method: 'POST', headers: { 'Content-Type': pdfMime }, body: attachment.blob },
          '/api/evidence/' + id + '/files/' + id
        );
        stagedPdfs.add(attachment.id);
      }
      let reply;
      try {
        reply = await request({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            changes: part.map(({ hash, ...change }) => change),
            requestId: state.pending.id,
          }),
        });
      } catch (error) {
        if (error.code === 'MISSING_FILE') stagedPdfs.clear();
        throw error;
      }
      if (reply === null) {
        if (canRetryConflict) return synchronize(undefined, false);
        throw Error('Evidence se mezitím změnila. Změny jsou v prohlížeči. Zkuste akci znovu.');
      }
      if (part.some(({ key, expectedVersion }) => reply.versions?.[key] !== expectedVersion + 1))
        throw Error('Evidence nevrátila potvrzení všech uložených položek.');
      if (storage.getItem(metaKey) !== pendingText) {
        queued = true;
        return;
      }
      for (const { key, hash } of part) {
        known[key] = { hash, version: reply.versions[key] };
        quoteStates.set(key, 'saved');
      }
      for (const { key, value } of part) if (isQuote(key) && value?.pdf) stagedPdfs.delete(value.pdf.id);
      state.pending = null;
      storage.setItem(metaKey, JSON.stringify(state));
      const after = raw();
      if (more || names.some((name) => after[name] !== applied[name])) queued = true;
      finalStatus(queued ? 'Část změn se ještě ukládá…' : 'Uloženo do firemní evidence');
    }

    async function drain() {
      try {
        while (queued && !paused) {
          queued = false;
          const confirmation = requested;
          requested = undefined;
          try {
            await exclusive(() => synchronize(confirmation));
          } catch (error) {
            status(error.message || 'Firemní evidence není dostupná.', {
              error: true,
              pending: true,
              conflict: conflicts.size > 0,
              code: error.code,
            });
          }
        }
      } finally {
        active = undefined;
      }
    }

    function flush() {
      clearTimeout(timer);
      if (!started) return Promise.resolve();
      if (paused) { pendingOnResume = true; return active || Promise.resolve(); }
      queued = true;
      return (active ||= drain());
    }

    function changed() {
      if (!started) return;
      if (paused) { pendingOnResume = true; return; }
      clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
    }

    function start({ preserveInitial = false } = {}) {
      if (storage.copyId) return Promise.resolve();
      if (started) return active || Promise.resolve();
      started = true;
      try {
        if (initial && !preserveInitial) {
          const current = snapshot(raw());
          const before = snapshot(initial);
          seedCandidates = new Map(Array.from(current).filter(([key]) =>
            (singleton.has(key) || isDraft(key)) && !before.has(key)));
        }
      } catch {
        // Synchronization will show any broken local record and leave it alone.
      }
      initial = null;
      root.addEventListener?.('storage', (event) => {
        const key = storage.logicalKey ? storage.logicalKey(event.key) : event.key;
        if (event.storageArea === (storage.nativeStorage || storage) && names.some((name) => key === local.KEYS[name])) changed();
      });
      root.addEventListener?.('online', flush);
      return flush();
    }

    function resolveConflict(strategy) {
      if (!conflicts.size) return Promise.resolve();
      requested = { strategy, items: new Map(conflicts) };
      return flush();
    }

    async function pause() {
      paused++;
      if (timer || queued) pendingOnResume = true;
      clearTimeout(timer); timer = undefined;
      await active;
      let released = false;
      return () => {
        if (released) return;
        released = true; paused--;
        try { storage.assertCurrent?.(); }
        catch { started = false; queued = pendingOnResume = false; return; }
        if (!paused && (pendingOnResume || queued)) { pendingOnResume = false; changed(); }
      };
    }
    return {
      pause,
      start,
      changed,
      flush,
      useRemote: () => resolveConflict('remote'),
      useLocal: () => resolveConflict('local'),
      quoteState: (id) => quoteStates.get(quoteKey(id)) || 'unknown',
      draftState: (id) => quoteStates.get('draft:' + id) || 'unknown',
    };
  }

  return { create, saveQuotePdf, getQuotePdf, quoteRepository };
});
