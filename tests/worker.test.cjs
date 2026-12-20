'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { geocode, route } = require('../js/maps.js');
const origin = 'https://pur.example.com';
const geo = '/api/mapy/v1/geocode';
const routing = '/api/mapy/v1/routing/route';
const env = { MAPY_API_KEY: 'test-credential-only' };
const places = { query: 'Olomouc', municipalitiesOnly: false };
const trip = { start: {lon: 17.2, lat: 50.2}, end: {lon: 17.25, lat: 49.59} };
const point = {name: 'Olomouc', label: 'obec', type: 'regional.municipality', position: trip.end, location: 'Česko'};
const request = (path, data, headers = {}) => new Request(origin + path, {
  method: 'POST', headers: { 'content-type': 'application/json', origin, ...headers }, body: JSON.stringify(data),
});
const worker = async (api = {}) => (await import('../sites/worker.mjs')).createWorker({}, api);

test('Sites accepts only same-origin Mapy POSTs with a fixed schema and a configured secret', async () => {
  let calls = 0;
  const app = await worker({geocode: () => { calls++; return []; }, route: () => { calls++; }});
  for (const [req, status] of [
    [request(geo, places, {origin:'https://other.example.com'}), 403],
    [request(geo, places, {'sec-fetch-site':'cross-site'}), 403],
    [request(geo, places, {'content-type':'text/plain'}), 400],
    [request(geo + '?q=here', places), 400],
    [request(geo, {...places, query:'a'.repeat(2200)}), 400],
    [request(geo, {...places, query:'a'.repeat(151)}), 400],
    [request(geo, {...places, url:'https://other.example.com'}), 400],
    [request('/api/mapy/v1/other', places), 404],
    [request(routing, {...trip, end:{lat:91,lon:0}}), 400],
    [new Request(origin + geo), 405],
  ]) {
    const response = await app.fetch(req, env);
    assert.equal(response.status, status);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.doesNotMatch(await response.text(), /test-credential-only|Olomouc/);
  }
  assert.equal((await app.fetch(request(geo, places), {})).status, 503);
  assert.equal(calls, 0);
});

test('the client sends only the address or endpoints to Sites and the server alone sees its key', async () => {
  const calls = [];
  const app = await worker({
    geocode: async (q, opts) => { calls.push([q,opts.apiKey]); return [point]; },
    route: async (start,end,opts) => { calls.push([{start,end},opts.apiKey]); return {lengthMeters:109392,durationSeconds:5880,restricted:true}; },
  });
  const fetchImpl = async (path, init) => {
    assert.equal(init.method, 'POST');
    assert.equal(init.mode, 'same-origin');
    assert.equal(init.credentials, 'omit');
    assert.ok([geo, routing].includes(path.slice(1)));
    assert.doesNotMatch(JSON.stringify(init), /test-credential-only|X-MAPY-API-KEY/);
    const response = await app.fetch(request(path.slice(1), JSON.parse(init.body)), env);
    assert.doesNotMatch(await response.clone().text(), /test-credential-only/);
    return response;
  };
  assert.deepEqual(await geocode('Olomouc', {viaServer:true,fetchImpl}), [point]);
  const result = await route(trip.start,trip.end,{viaServer:true,fetchImpl});
  assert.equal(result.distanceKm,109.392);
  assert.equal(result.restricted,true);
  assert.deepEqual(calls, [['Olomouc',env.MAPY_API_KEY],[trip,env.MAPY_API_KEY]]);
});

test('Worker transport uses compatible fetch options and never passes the shared key through a redirect', async t => {
  const maps = require('../js/maps.js');
  const app = await worker(maps);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push({url, init});
    if (init.redirect !== 'manual' || init.cache || init.mode) throw new TypeError('unsupported option');
    if (calls.length === 1) return Response.json({ items: [point] });
    return new Response(null, {status:302, headers:{location:'https://other.example.com/'}});
  });
  t.mock.method(console,'error',()=>{});
  const first = await app.fetch(request(geo,places),env);
  assert.equal(first.status,200);
  assert.deepEqual((await first.json()).items,[point]);
  assert.equal((await app.fetch(request(routing,trip),env)).status,502);
  assert.equal(calls.length,2);
  assert.ok(calls.every(({url,init}) => new URL(url).origin === 'https://api.mapy.com' &&
    !url.includes(env.MAPY_API_KEY) && init.headers['X-MAPY-API-KEY'] === env.MAPY_API_KEY));
});

test('Sites strips upstream errors, limits bursts and preserves the HTTP status used for manual fallback', async t => {
  t.mock.method(Date, 'now', () => 1712345678901);
  const app = await worker({geocode: async () => {throw Object.assign(new Error(env.MAPY_API_KEY),{code:'AUTHORIZATION'});}});
  const req = ip => request(geo,places,{'CF-Connecting-IP':ip});
  for(let i=0;i<60;i++) {
    const res = await app.fetch(req('192.0.2.1'),env);
    assert.equal(res.status,403);
    assert.equal(await res.text(),'{}');
  }
  assert.equal((await app.fetch(req('192.0.2.1'),env)).status,429);
  assert.equal((await app.fetch(req('192.0.2.2'),env)).status,403);
});
