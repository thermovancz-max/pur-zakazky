(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.PURMaps = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  // Official schemas: https://api.mapy.com/v1/docs/geocode/openapi.json and
  // https://api.mapy.com/v1/docs/routing/openapi.json (checked 2026-12-03).
  const API_ORIGIN = 'https://api.mapy.com';
  const DEFAULT_TIMEOUT_MS = 12000;
  const TYPES = ['regional.address', 'regional.street', 'regional.municipality', 'regional.municipality_part'];
  const MESSAGES = {
    KEY_REQUIRED: 'V Nastavení zadejte API klíč Mapy.com.',
    INVALID_QUERY: 'Zadejte adresu nebo město o délce nejvýše 150 znaků.',
    INVALID_POSITION: 'Vybrané místo nemá platné souřadnice. Vyhledejte je znovu.',
    INVALID_RESPONSE: 'Mapy.com vrátily neplatné údaje. Zkuste vyhledání znovu.',
    INVALID_REQUEST: 'Mapy.com nemohly zpracovat zadání. Zkontrolujte adresu a vybraná místa.',
    AUTHORIZATION: 'Mapy.com odmítly přístup. Zkontrolujte API klíč, povolené služby a doménu.',
    RATE_LIMIT: 'Mapy.com dočasně omezily požadavky. Zkuste to za chvíli.',
    NO_ROUTE: 'Mapy.com mezi vybranými místy nenašly silniční trasu.',
    NETWORK: 'Mapy.com jsou nedostupné. Zkontrolujte připojení a zkuste to znovu.',
    TIMEOUT: 'Mapy.com neodpověděly včas. Zkuste to znovu.',
    ABORTED: 'Vyhledání trasy bylo zrušeno.',
  };

  class MapyError extends Error {
    constructor(code, status) {
      super(MESSAGES[code] || MESSAGES.NETWORK);
      this.name = code === 'ABORTED' ? 'AbortError' : 'MapyError';
      this.code = code;
      if (Number.isInteger(status)) this.status = status;
    }
  }

  function position(value) {
    if (!value || !Number.isFinite(value.lon) || Math.abs(value.lon) > 180 ||
        !Number.isFinite(value.lat) || Math.abs(value.lat) > 90) {
      throw new MapyError('INVALID_POSITION');
    }
    return { lon: value.lon, lat: value.lat };
  }

  function httpError(status) {
    const code = [401, 403].includes(status) ? 'AUTHORIZATION'
      : status === 429 ? 'RATE_LIMIT'
        : status === 404 ? 'NO_ROUTE'
          : [400, 422].includes(status) ? 'INVALID_REQUEST' : 'NETWORK';
    return new MapyError(code, status);
  }

  async function request(url, options, payload) {
    const apiKey = typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
    const server = options.viaServer === true && !apiKey;
    if (!server && (!apiKey || /[\r\n]/.test(apiKey))) throw new MapyError('KEY_REQUIRED');
    const fetchImpl = options.fetchImpl || root.fetch?.bind(root);
    if (typeof fetchImpl !== 'function') throw new MapyError('NETWORK');
    const callerSignal = options.signal;
    if (callerSignal?.aborted) throw new MapyError('ABORTED');
    const controller = new AbortController();
    const timeoutMs = Number.isFinite(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs : DEFAULT_TIMEOUT_MS;
    let timedOut = false;
    let rejectAbort;
    const aborted = new Promise((resolve, reject) => {
      rejectAbort = () => reject(new MapyError(timedOut ? 'TIMEOUT' : 'ABORTED'));
      controller.signal.addEventListener('abort', rejectAbort, { once: true });
    });
    const cancel = () => controller.abort();
    callerSignal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);
    try {
      const read = async () => {
        // A shared server key must never be sent to a browser. Keep addresses out of Site URLs.
        const response = server ? await fetchImpl('./api/mapy' + url.pathname, {
          method: 'POST', mode: 'same-origin', credentials: options.serverSession ? 'same-origin' : 'omit',
          cache: 'no-store', redirect: 'error',
          referrerPolicy: 'strict-origin', headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
          body: JSON.stringify(payload), signal: controller.signal,
        }) : await fetchImpl(url.href, {
          method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error',
          // Keep the origin available for Mapy.com key referer restrictions.
          referrerPolicy: 'strict-origin',
          headers: { Accept: 'application/json', 'X-MAPY-API-KEY': apiKey },
          signal: controller.signal,
        });
        if (!response || !Number.isInteger(response.status)) throw new MapyError('INVALID_RESPONSE');
        if (!response.ok) throw httpError(response.status);
        try { return await response.json(); }
        catch { throw new MapyError('INVALID_RESPONSE'); }
      };
      return await Promise.race([read(), aborted]);
    } catch (error) {
      if (error instanceof MapyError) throw error;
      // Do not surface native fetch errors, URLs, response bodies or abort reasons:
      // they may contain credentials or arbitrary server-provided text.
      if (controller.signal.aborted || error?.name === 'AbortError') {
        throw new MapyError(timedOut ? 'TIMEOUT' : 'ABORTED');
      }
      throw new MapyError('NETWORK');
    } finally {
      clearTimeout(timer);
      callerSignal?.removeEventListener('abort', cancel);
      controller.signal.removeEventListener('abort', rejectAbort);
    }
  }

  async function geocode(query, options = {}) {
    const text = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : '';
    if (!text || text.length > 150) throw new MapyError('INVALID_QUERY');
    const allowedTypes = options.municipalitiesOnly ? ['regional.municipality'] : TYPES;
    const url = new URL('/v1/geocode', API_ORIGIN);
    url.searchParams.set('query', text);
    url.searchParams.set('lang', 'cs');
    url.searchParams.set('limit', '5');
    url.searchParams.set('locality', 'cz');
    for (const type of allowedTypes) url.searchParams.append('type', type);
    const data = await request(url, options, { query: text, municipalitiesOnly: Boolean(options.municipalitiesOnly) });
    if (!data || !Array.isArray(data.items) || data.items.length > 15 || data.detail) {
      throw new MapyError('INVALID_RESPONSE');
    }
    return data.items.map(item => {
      if (!item || typeof item.name !== 'string' || !item.name.trim() ||
          typeof item.label !== 'string' || !allowedTypes.includes(item.type) ||
          (item.location !== undefined && typeof item.location !== 'string')) {
        throw new MapyError('INVALID_RESPONSE');
      }
      const countries = Array.isArray(item.regionalStructure)
        ? item.regionalStructure.filter(part => part?.type === 'regional.country') : [];
      if (countries.some(country => typeof country.isoCode === 'string' && country.isoCode.toLowerCase() !== 'cz')) {
        throw new MapyError('INVALID_RESPONSE');
      }
      let coordinates;
      try { coordinates = position(item.position); }
      catch { throw new MapyError('INVALID_RESPONSE'); }
      return {
        name: item.name.trim(), label: item.label.trim(), type: item.type,
        location: item.location?.trim() || '', position: coordinates,
      };
    });
  }

  async function route(startPosition, endPosition, options = {}) {
    const start = position(startPosition);
    const end = position(endPosition);
    const url = new URL('/v1/routing/route', API_ORIGIN);
    url.searchParams.set('start', `${start.lon},${start.lat}`);
    url.searchParams.set('end', `${end.lon},${end.lat}`);
    url.searchParams.set('routeType', 'car_fast');
    url.searchParams.set('lang', 'cs');
    url.searchParams.set('format', 'polyline');
    const data = await request(url, options, { start, end });
    if (data && Array.isArray(data.detail) && data.detail.length) throw new MapyError('NO_ROUTE');
    if (!data || !Number.isFinite(data.length) || data.length < 0 ||
        !Number.isFinite(data.duration) || data.duration < 0 || data.detail ||
        (data.routePoints !== undefined && !Array.isArray(data.routePoints))) {
      throw new MapyError('INVALID_RESPONSE');
    }
    const points = data.routePoints || [];
    if (points.some(point => !point || (point.restricted !== undefined && typeof point.restricted !== 'boolean'))) {
      throw new MapyError('INVALID_RESPONSE');
    }
    return {
      lengthMeters: data.length, distanceKm: data.length / 1000, durationSeconds: data.duration,
      start, end, restricted: points.some(point => point.restricted === true),
    };
  }

  function findExactMunicipality(candidates, name) {
    if (!Array.isArray(candidates) || typeof name !== 'string' || !name.trim()) return null;
    const normalize = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .trim().replace(/\s+/g, ' ').toLocaleLowerCase('cs');
    const matches = candidates.filter(item => item?.type === 'regional.municipality'
      && typeof item.name === 'string' && normalize(item.name) === normalize(name));
    return matches.length === 1 ? matches[0] : null;
  }

  return { geocode, route, findExactMunicipality, MapyError };
});
