// Synchronization for the calculator's three existing storage records.
(function (root, factory) {
  if (typeof module === 'object' && module.exports)
    module.exports = factory(root, require('./storage.js'), require('node:crypto').webcrypto);
  else root.PURWorkspaceSync = factory(root, root.PURStorage, root.crypto);
})(globalThis, function (root, local, webCrypto) {
  'use strict';

  const metaKey = 'pur-kalkulacka-workspace-sync-v1';
  const lockKey = 'pur-kalkulacka-workspace-sync';
  const path = '/api/workspace';
  const names = ['settings', 'draft', 'archive'];
  const singleton = new Set(['settings', 'draft']);
  const quoteKey = (id) => 'quote:' + id;
  const isQuote = (key) => /^quote:[A-Za-z0-9_-]{1,100}$/.test(key);
  const object = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
  const isKey = (key) => typeof key === 'string' && (singleton.has(key) || isQuote(key));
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

  let quoteFiles;
  function openQuoteFiles() {
    return (quoteFiles ||= new Promise((resolve, reject) => {
      if (!root.indexedDB) return reject(Error('Úložiště PDF v prohlížeči není dostupné.'));
      const request = root.indexedDB.open(quoteFilesDb, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('files');
      request.onsuccess = () => {
        request.result.onversionchange = () => {
          request.result.close();
          quoteFiles = undefined;
        };
        resolve(request.result);
      };
      request.onerror = () => reject(Error('Úložiště PDF v prohlížeči se nepodařilo otevřít.'));
      request.onblocked = () => reject(Error('Úložiště PDF blokuje jiné okno kalkulačky.'));
    }).catch((error) => {
      quoteFiles = undefined;
      throw error;
    }));
  }

  async function localQuotePdf(id, blob) {
    const database = await openQuoteFiles();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction('files', blob ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('files');
      const request = blob ? store.put(blob, id) : store.get(id);
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(Error('Soubor se nepodařilo uložit nebo přečíst v prohlížeči.'));
    });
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
      const quotes = local.readArchive({ getItem: () => source.archive });
      for (const quote of quotes) {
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
          Object.entries(data.seeds).filter(([key, hash]) => singleton.has(key) && isHash(hash))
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
    let active;
    let timer;
    let queued = false;
    let requested;
    let conflicts = new Map();
    let quoteStates = new Map();
    let seedCandidates;
    const stagedPdfs = new Set();

    const exclusive = (work) => (locks?.request ? locks.request(lockKey, work) : work());
    const status = (message, { error = false, conflict = false, pending = false } = {}) => {
      onStatus({ message, error, conflict, pending });
    };
    const conflictsMatch = (confirmation, items) =>
      confirmation?.size === items.size &&
      Array.from(items).every(([key, item]) => confirmation.get(key) === item);
    const guard = (original, metaText) =>
      names.every((name) => storage.getItem(local.KEYS[name]) === original[name]) &&
      storage.getItem(metaKey) === metaText;

    async function request(options, target = path) {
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
      if (response.status === 409) return null;
      if (!response.ok) {
        const reply = await response.json().catch(() => ({}));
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

    async function readRemote() {
      const reply = await request();
      if (!Array.isArray(reply?.items)) throw Error('Firemní evidence poslala neplatný seznam.');
      const result = new Map();
      for (const item of reply.items) {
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

    function writeLocal(original, plan, metaText, nextMeta) {
      const next = new Map();
      for (const [key, value] of plan) {
        if (singleton.has(key)) next.set(local.KEYS[key], JSON.stringify(value));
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
      const expected = new Map(names.map((name) => [local.KEYS[name], original[name]]));
      expected.set(metaKey, metaText);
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
      if (!writeLocal(original, restore, text, state)) {
        queued = true;
        return;
      }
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
        while (queued) {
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
      queued = true;
      return (active ||= drain());
    }

    function changed() {
      if (!started) return;
      clearTimeout(timer);
      timer = setTimeout(flush, debounceMs);
    }

    function start({ preserveInitial = false } = {}) {
      if (started) return active || Promise.resolve();
      started = true;
      try {
        if (initial && !preserveInitial) {
          const current = snapshot(raw());
          seedCandidates = new Map(
            Array.from(singleton)
              .filter((key) => initial[key] === null && current.has(key))
              .map((key) => [key, current.get(key)])
          );
        }
      } catch {
        // Synchronization will show any broken local record and leave it alone.
      }
      initial = null;
      root.addEventListener?.('storage', (event) => {
        if (event.storageArea === storage && names.some((name) => event.key === local.KEYS[name])) changed();
      });
      root.addEventListener?.('online', flush);
      return flush();
    }

    function resolveConflict(strategy) {
      if (!conflicts.size) return Promise.resolve();
      requested = { strategy, items: new Map(conflicts) };
      return flush();
    }

    return {
      start,
      changed,
      flush,
      useRemote: () => resolveConflict('remote'),
      useLocal: () => resolveConflict('local'),
      quoteState: (id) => quoteStates.get(quoteKey(id)) || 'unknown',
    };
  }

  return { create, saveQuotePdf, getQuotePdf };
});
