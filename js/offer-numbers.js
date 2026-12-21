// A number belongs to an offer series. The server is the only allocator in shared mode.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.PURNumbering = factory(root);
})(globalThis, function (root) {
  'use strict';
  // Deliberately separate from PURStorage.KEYS: a restored backup is not a server acknowledgement.
  const cacheKey = 'pur-kalkulacka-shared-numbers-v1';
  const validSeries = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
  const validNumber = value => typeof value === 'string' && !!value.trim() && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value);
  const canonical = value => String(value ?? '').trim().toUpperCase().replace(/^N0+(?=\d+$)/, 'N');
  const failure = (message, code) => Object.assign(Error(message), { code });

  function create({ storage, fetchImpl = root.fetch?.bind(root) } = {}) {
    const pending = new Map();
    function read() {
      try {
        const saved = JSON.parse(storage?.getItem(cacheKey) || 'null');
        if (saved?.version !== 1 || !saved.series || typeof saved.series !== 'object' || Array.isArray(saved.series)) return Object.create(null);
        return Object.assign(Object.create(null), Object.fromEntries(Object.entries(saved.series).filter(([id, number]) => validSeries(id) && validNumber(number))));
      } catch { return Object.create(null); }
    }
    function number(seriesId) { const cache = read(); return Object.hasOwn(cache, seriesId) && validNumber(cache[seriesId]) ? cache[seriesId] : ''; }
    function confirmed(seriesId, value) {
      const saved = number(seriesId);
      return !!saved && validNumber(value) && canonical(saved) === canonical(value);
    }
    async function reserve(seriesId, { preferredNumber, refresh = false } = {}) {
      storage?.assertCurrent?.();
      if (storage?.copyId) throw failure('Obnovená kopie používá místní číslování.', 'OFFER_NUMBER_LOCAL_COPY');
      if (!validSeries(seriesId) || (preferredNumber !== undefined && !validNumber(preferredNumber)))
        throw failure('Číslo nebo odkaz nabídky není platný.', 'BAD_REQUEST');
      const known = number(seriesId);
      if (known && !refresh) {
        if (preferredNumber && canonical(known) !== canonical(preferredNumber))
          throw failure('Tato nabídka má přidělené číslo ' + known + '. Zachovejte je i v další verzi.', 'OFFER_NUMBER_MISMATCH');
        return { seriesId, number: known };
      }
      if (pending.has(seriesId)) {
        const result = await pending.get(seriesId);
        if (preferredNumber && canonical(result.number) !== canonical(preferredNumber))
          throw failure('Tato nabídka už má přidělené jiné číslo.', 'OFFER_NUMBER_MISMATCH');
        return result;
      }
      const request = (async () => {
        let response;
        try {
          response = await fetchImpl('/api/workspace/offer-number', {
            method: 'POST', credentials: 'same-origin', cache: 'no-store',
            headers: { 'Content-Type': 'application/json', 'X-PUR-Context': 'office' },
            body: JSON.stringify({ seriesId, ...(preferredNumber !== undefined ? { preferredNumber: preferredNumber.trim() } : {}) }),
            ...(root.AbortSignal?.timeout ? { signal: root.AbortSignal.timeout(20000) } : {}),
          });
        } catch {
          throw failure('Číslo nabídky se nepodařilo potvrdit ve firmě. Koncept můžete dál upravovat; připojte se a zkuste to znovu.', 'OFFER_NUMBER_OFFLINE');
        }
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw failure(result.message || (response.status === 401
          ? 'Přihlášení vypršelo. Přihlaste se znovu před vydáním nabídky.'
          : 'Firemní číslo nabídky se nepodařilo přidělit.'), result.error || result.code || 'OFFER_NUMBER_UNAVAILABLE');
        if (result.seriesId !== seriesId || !validNumber(result.number) ||
            (preferredNumber && canonical(result.number) !== canonical(preferredNumber)))
          throw failure('Server nepotvrdil očekávané číslo nabídky. Verze nebyla vydána.', 'OFFER_NUMBER_INVALID_RESPONSE');
        const series = read();
        series[seriesId] = result.number;
        try {
          if (!storage) throw Error();
          storage.setItem(cacheKey, JSON.stringify({ version: 1, series }));
        } catch {
          throw failure('Přidělené číslo se nepodařilo uchovat v zařízení. Uvolněte místo a zkuste to znovu; server vrátí stejné číslo.', 'OFFER_NUMBER_CACHE');
        }
        return { seriesId, number: result.number };
      })();
      pending.set(seriesId, request);
      try { return await request; }
      finally { if (pending.get(seriesId) === request) pending.delete(seriesId); }
    }
    return { reserve, confirmed, number };
  }
  return { create, cacheKey, canonical };
});
