// Public, unauthenticated calculator. Expose only the two operations used by the form.
const GEO = '/api/mapy/v1/geocode';
const ROUTE = '/api/mapy/v1/routing/route';
const MAX_BYTES = 2048;
const secureHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
};

function reply(status, data = {}) {
  return Response.json(data, { status, headers: { ...secureHeaders, 'Cache-Control': 'no-store' } });
}

// A per-isolate burst limit, not a global usage quota. Never retain addresses.
function limiter() {
  const clients = new Map();
  return request => {
    const client = request.headers.get('CF-Connecting-IP') || 'unknown';
    const minute = Math.floor(Date.now() / 60000);
    let entry = clients.get(client);
    if (!entry || entry.minute !== minute) {
      if (clients.size >= 2048) clients.delete(clients.keys().next().value);
      entry = { minute, count: 0 };
      clients.set(client, entry);
    }
    return ++entry.count <= (client === 'unknown' ? 240 : 60);
  };
}

async function readInput(request) {
  if (!request.body || Number(request.headers.get('content-length')) > MAX_BYTES) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(MAX_BYTES);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > MAX_BYTES) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
    return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
  } catch { return null; }
}

const point = p => p && Number.isFinite(p.lon) && Math.abs(p.lon) <= 180
  && Number.isFinite(p.lat) && Math.abs(p.lat) <= 90;

// The Sites runtime can reject redirect: "error" before a request is sent.
// Use a manual redirect and reject it here, without forwarding the key.
async function mapyFetch(url, { headers, signal }) {
  const response = await fetch(url, {
    method: 'GET', redirect: 'manual', signal,
    headers: { ...headers, 'Cache-Control': 'no-store' },
  });
  if (response.status >= 300 && response.status < 400) throw new Error('Mapy redirect');
  return response;
}

async function mapy(request, url, env, maps, allow) {
  if (url.pathname !== GEO && url.pathname !== ROUTE) return reply(404);
  if (request.method !== 'POST') return reply(405);
  const from = request.headers.get('origin');
  const site = request.headers.get('sec-fetch-site');
  if (from !== url.origin || (site && site !== 'same-origin')) return reply(403);
  if (url.search || request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply(400);
  if (!allow(request)) return reply(429);
  const input = await readInput(request);
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 2) return reply(400);
  const apiKey = env.MAPY_API_KEY;
  if (!apiKey) return reply(503);
  try {
    // The existing Mapy client constructs fixed HTTPS URLs, rejects redirects,
    // handles timeouts and validates upstream replies. No request headers are forwarded.
    if (url.pathname === GEO) {
      const { query, municipalitiesOnly } = input;
      if (typeof query !== 'string' || !query.trim() || query.length > 150
        || typeof municipalitiesOnly !== 'boolean') return reply(400);
      const items = await maps.geocode(query, { apiKey, municipalitiesOnly, fetchImpl: mapyFetch });
      return reply(200, { items });
    }
    if (!point(input.start) || !point(input.end)) return reply(400);
    const trip = await maps.route(input.start, input.end, { apiKey, fetchImpl: mapyFetch });
    return reply(200, { length: trip.lengthMeters, duration: trip.durationSeconds,
      routePoints: [{ restricted: trip.restricted }] });
  } catch (error) {
    // Never return raw upstream bodies, request details, or exceptions.
    const status = { AUTHORIZATION: 403, RATE_LIMIT: 429, NO_ROUTE: 404,
      INVALID_REQUEST: 400, TIMEOUT: 504 }[error?.code] || 502;
    if (status >= 500) console.error('Mapy.com request failed', url.pathname === GEO ? 'geocode' : 'route', status,
      error?.code === 'INVALID_RESPONSE' ? 'invalid response' : 'transport');
    return reply(status);
  }
}

export function createWorker(files, maps) {
  const allow = limiter();
  return {
    async fetch(request, env) {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/api/')) return mapy(request, url, env, maps, allow);
      if (!['GET', 'HEAD'].includes(request.method)) return reply(405);
      const path = url.pathname === '/' ? '/index.html' : url.pathname;
      if (!Object.hasOwn(files, path)) return reply(404);
      const [type, content, binary] = files[path];
      const body = request.method === 'HEAD' ? null : binary
        ? Uint8Array.from(atob(content), c => c.charCodeAt(0)) : content;
      return new Response(body, { headers: {
        ...secureHeaders, 'Content-Type': type, 'Cache-Control': 'no-cache',
        ...(path === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}),
      } });
    },
  };
}
