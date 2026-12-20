'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { geocode, route, findExactMunicipality } = require('../js/maps.js');

const key = 'fixture-map-key-not-a-real-credential';
const start = { lon: 14.4372475, lat: 50.1002117 };
const end = { lon: 14.4355764, lat: 50.0991964 };
const response = (data, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => data });
// Representative response from the official GeocodeResult OpenAPI example.
const address = {
  name: 'Týnská ulička 610/7', label: 'Adresa', type: 'regional.address',
  position: { lon: 14.42212, lat: 50.08861 }, location: 'Praha 1 - Staré Město, Česko',
  regionalStructure: [{ name: 'Česko', type: 'regional.country', isoCode: 'CZ' }],
};
const city = {
  name: 'Jeseník', label: 'Město', type: 'regional.municipality',
  position: { lon: 17.2046, lat: 50.2294 }, location: 'Olomoucký kraj, Česko',
  regionalStructure: [{ name: 'Česko', type: 'regional.country', isoCode: 'CZ' }],
};

function safeError(code, options = {}) {
  return error => {
    assert.equal(error.code, code);
    assert.ok(error.message);
    assert.ok(!error.message.includes(key));
    assert.ok(!JSON.stringify(error).includes(key));
    assert.ok(!error.message.includes('https://'));
    if (options.name) assert.equal(error.name, options.name);
    return true;
  };
}

test('Mapy adapter loads as a browser global without making any requests', () => {
  let requests = 0;
  const browser = { fetch() { requests++; } };
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/maps.js'), 'utf8'), browser);
  assert.equal(typeof browser.PURMaps.geocode, 'function');
  assert.equal(typeof browser.PURMaps.route, 'function');
  assert.equal(requests, 0);
});

test('geocoding uses documented CZ filters and keeps candidates separate without exposing the key in URLs', async () => {
  let request;
  const candidates = await geocode('  Týnská   ulička  ', {
    apiKey: key,
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      return response({ items: [address, city], locality: [] });
    },
  });
  assert.equal(request.url.origin, 'https://api.mapy.com');
  assert.equal(request.url.pathname, '/v1/geocode');
  assert.equal(request.url.searchParams.get('query'), 'Týnská ulička');
  assert.equal(request.url.searchParams.get('locality'), 'cz');
  assert.equal(request.url.searchParams.get('limit'), '5');
  assert.equal(request.url.searchParams.get('lang'), 'cs');
  assert.deepEqual(request.url.searchParams.getAll('type'),
    ['regional.address', 'regional.street', 'regional.municipality', 'regional.municipality_part']);
  assert.ok(!request.url.href.includes(key));
  assert.equal(request.options.headers['X-MAPY-API-KEY'], key);
  assert.equal(request.options.credentials, 'omit');
  assert.equal(request.options.cache, 'no-store');
  assert.equal(request.options.mode, 'cors');
  assert.equal(request.options.redirect, 'error');
  assert.equal(request.options.referrerPolicy, 'strict-origin');
  assert.deepEqual(candidates.map(candidate => candidate.name), [address.name, city.name]);
  assert.deepEqual(candidates[0].position, address.position);
  assert.notEqual(candidates[0].position, address.position);
  assert.equal(candidates[0].regionalStructure, undefined);
});

test('municipality lookup remains exact and refuses ambiguous matches', async () => {
  const candidates = await geocode('Jeseník', {
    apiKey: key, municipalitiesOnly: true,
    fetchImpl: async url => {
      assert.deepEqual(new URL(url).searchParams.getAll('type'), ['regional.municipality']);
      return response({ items: [city, { ...city, name: 'Jeseník nad Odrou' }] });
    },
  });
  assert.equal(findExactMunicipality(candidates, ' jesenik '), candidates[0]);
  assert.equal(findExactMunicipality([candidates[1]], 'Jeseník'), null);
  assert.equal(findExactMunicipality([candidates[0], { ...candidates[0] }], 'Jeseník'), null);
  assert.equal(findExactMunicipality([{ ...city, type: 'regional.street' }], 'Jeseník'), null);
});

test('geocoding distinguishes no match from malformed or disallowed results', async () => {
  assert.deepEqual(await geocode('Nenalezeno', { apiKey: key, fetchImpl: async () => response({ items: [] }) }), []);
  for (const data of [null, {}, { items: null }, { items: [{ ...address, position: { lon: 181, lat: 50 } }] },
    { items: [{ ...address, name: '' }] }, { items: [{ ...address, type: 'poi' }] },
    { items: [{ ...address, regionalStructure: [{ type: 'regional.country', isoCode: 'PL' }] }] },
    { items: [{ ...address, position: { lon: '14.4', lat: 50 } }] }, { items: [address], detail: [{ msg: key }] }]) {
    await assert.rejects(geocode('Adresa', { apiKey: key, fetchImpl: async () => response(data) }), safeError('INVALID_RESPONSE'));
  }
});

test('invalid input or a missing key does not start a network request', async () => {
  let requests = 0;
  const fetchImpl = async () => { requests++; return response({ items: [] }); };
  for (const query of ['', ' ', null, 'x'.repeat(151)]) {
    await assert.rejects(geocode(query, { apiKey: key, fetchImpl }), safeError('INVALID_QUERY'));
  }
  for (const apiKey of [undefined, '', '  ', 'header\r\ninjection']) {
    await assert.rejects(geocode('Jeseník', { apiKey, fetchImpl }), safeError('KEY_REQUIRED'));
  }
  for (const invalid of [null, { lon: NaN, lat: 50 }, { lon: 14, lat: 91 }, { lon: 181, lat: 50 }, { lon: '14', lat: 50 }]) {
    await assert.rejects(route(invalid, end, { apiKey: key, fetchImpl }), safeError('INVALID_POSITION'));
  }
  assert.equal(requests, 0);
});

test('routing converts documented metre/second values and preserves exact coordinates and restricted access', async () => {
  let request;
  const origin = { ...start };
  const result = await route(origin, end, {
    apiKey: key,
    fetchImpl: async (url, options) => {
      request = { url: new URL(url), options };
      origin.lon = 0;
      // Route length/time and routePoints follow the official RoutingResponse example.
      return response({ length: 195, duration: 42, geometry: 'example-polyline',
        routePoints: [{ originalPosition: [start.lon, start.lat], mappedPosition: [14.4372292, 50.1002125], snapDistance: 1, restricted: true }] });
    },
  });
  assert.equal(request.url.pathname, '/v1/routing/route');
  assert.equal(request.url.searchParams.get('start'), '14.4372475,50.1002117');
  assert.equal(request.url.searchParams.get('end'), '14.4355764,50.0991964');
  assert.equal(request.url.searchParams.get('routeType'), 'car_fast');
  assert.equal(request.url.searchParams.get('format'), 'polyline');
  assert.equal(request.options.headers['X-MAPY-API-KEY'], key);
  assert.ok(!request.url.href.includes(key));
  assert.deepEqual(result, { lengthMeters: 195, distanceKm: 0.195, durationSeconds: 42, start, end, restricted: true });
  const boundary = await route(start, end, { apiKey: key,
    fetchImpl: async () => response({ length: 100001, duration: 7200, geometry: 'example' }) });
  assert.equal(boundary.distanceKm, 100.001);
  assert.equal(boundary.restricted, false);
});

test('routing rejects API errors even in HTTP 200 and never substitutes an air-distance estimate', async () => {
  await assert.rejects(route(start, end, { apiKey: key,
    fetchImpl: async () => response({ detail: [{ errorCode: 7, msg: key }] }) }), safeError('NO_ROUTE'));
  for (const data of [null, {}, { length: -1, duration: 1 }, { length: 1, duration: -1 },
    { length: '100001', duration: 1 }, { length: NaN, duration: 1 }, { length: 1, duration: Infinity },
    { length: 1, duration: 1, routePoints: {} }, { length: 1, duration: 1, routePoints: [{ restricted: 'true' }] }]) {
    await assert.rejects(route(start, end, { apiKey: key, fetchImpl: async () => response(data) }), safeError('INVALID_RESPONSE'));
  }
});

test('HTTP and native errors are translated without echoing keys, URLs or response text', async () => {
  for (const [status, code] of [[401, 'AUTHORIZATION'], [403, 'AUTHORIZATION'], [429, 'RATE_LIMIT'],
    [404, 'NO_ROUTE'], [422, 'INVALID_REQUEST'], [500, 'NETWORK']]) {
    await assert.rejects(geocode('Jeseník', { apiKey: key,
      fetchImpl: async () => response({ detail: key }, status) }), error => {
      assert.equal(error.status, status);
      return safeError(code)(error);
    });
  }
  await assert.rejects(geocode('Jeseník', { apiKey: key,
    fetchImpl: async () => { throw new Error('https://api.mapy.com/?apikey=' + key); } }), safeError('NETWORK'));
  await assert.rejects(geocode('Jeseník', { apiKey: key,
    fetchImpl: async () => ({ status: 200, ok: true, json: async () => { throw new Error(key); } }) }), safeError('INVALID_RESPONSE'));
});

test('caller cancellation is immediate and does not expose a caller-provided abort reason', async () => {
  const controller = new AbortController();
  let requests = 0;
  const options = { apiKey: key, signal: controller.signal, fetchImpl: async () => { requests++; return new Promise(() => {}); } };
  const pending = geocode('Jeseník', options);
  controller.abort(key);
  await assert.rejects(pending, safeError('ABORTED', { name: 'AbortError' }));
  assert.equal(requests, 1);
  await assert.rejects(geocode('Jeseník', options), safeError('ABORTED', { name: 'AbortError' }));
  assert.equal(requests, 1);
});

test('timeout covers a stalled response body and aborts the underlying request', async () => {
  let requestSignal;
  await assert.rejects(geocode('Jeseník', { apiKey: key, timeoutMs: 10,
    fetchImpl: async (url, options) => {
      requestSignal = options.signal;
      return { status: 200, ok: true, json: () => new Promise(() => {}) };
    } }), safeError('TIMEOUT'));
  assert.equal(requestSignal.aborted, true);
});
