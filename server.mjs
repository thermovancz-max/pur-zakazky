// Private Render preview. The static calculator and its local offline copy keep their own entry points.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';

const lifetime = 8 * 60 * 60;
const cookie = '__Host-pur_preview';
const login = readFileSync(new URL('./preview/login.html', import.meta.url), 'utf8');
const logout =
  '<form method="post" action="/logout" style="margin:0"><button class="btn" type="submit">Odhlásit</button></form>';
const safeHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  // Chromium sends Origin: null for a POST form under no-referrer.
  'Referrer-Policy': 'same-origin',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'; script-src 'self'; worker-src 'none'",
};
async function bodyOf(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 2048) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function preview(worker, { password, origin, mapKey }) {
  if (!password || password.trim().length < 20) throw Error('Nastavte PUR_TEST_PASSWORD (alespoň 20 znaků).');
  if (!origin || new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin) {
    throw Error('Chybí HTTPS adresa služby.');
  }
  const sessions = new Map();
  const expected = Buffer.from(password);
  let attempts = 0,
    reset = 0;
  return createServer(async (req, res) => {
    const send = (code, content = '', headers = {}) => {
      res.writeHead(code, { ...headers, ...safeHeaders });
      res.end(content);
    };
    try {
      if (req.url === '/healthz' && ['GET', 'HEAD'].includes(req.method)) return send(200, 'ok');
      const url = new URL(req.url, origin);
      if (url.origin !== origin || req.headers.host !== url.host) return send(403);
      if (url.pathname === '/login' && ['GET', 'HEAD'].includes(req.method))
        return send(303, '', { Location: '/' });
      const post = req.method === 'POST';
      if (post && req.headers.origin !== origin) return send(403);
      const now = Date.now();
      for (const [id, end] of sessions) if (now >= end) sessions.delete(id);
      const id = (req.headers.cookie || '')
        .split(/;\s*/)
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1);
      const redirect = (value, age) =>
        send(303, '', {
          Location: '/',
          'Set-Cookie': cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + age,
        });
      const show = (msg = '', status = 200) =>
        send(status, login.replace('<!--message-->', msg), { 'Content-Type': 'text/html; charset=utf-8' });
      if (post && url.pathname === '/logout') {
        sessions.delete(id);
        return redirect('', 0);
      }
      if (post && req.url === '/login') {
        if (now >= reset) {
          attempts = 0;
          reset = now + 60000;
        }
        if (++attempts > 20) return show('Příliš mnoho pokusů. Zkuste to za minutu.', 429);
        if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded')
          return send(415);
        const body = await bodyOf(req);
        if (!body) return send(413);
        const given = Buffer.from(new URLSearchParams(body.toString()).get('password') || '');
        if (given.length !== expected.length || !timingSafeEqual(given, expected))
          return show('Heslo nesouhlasí.', 401);
        const token = randomBytes(32).toString('hex');
        sessions.delete(id);
        if (sessions.size >= 128) sessions.delete(sessions.keys().next().value);
        sessions.set(token, now + lifetime * 1000);
        return redirect(token, lifetime);
      }
      if (!sessions.has(id)) return req.method === 'GET' && url.pathname === '/' ? show() : send(401);
      if (url.pathname === '/sw.js') return send(404);
      if (!['GET', 'HEAD', 'POST'].includes(req.method)) return send(405);
      const payload = post ? await bodyOf(req) : undefined;
      if (payload === null) return send(413);
      const headers = {};
      for (const key of ['content-type', 'origin', 'sec-fetch-site'])
        if (req.headers[key]) headers[key] = req.headers[key];
      const result = await worker.fetch(new Request(url, { method: req.method, headers, body: payload }), {
        MAPY_API_KEY: mapKey,
      });
      const output = Object.fromEntries(result.headers);
      if (req.method === 'HEAD') return send(result.status, '', output);
      if (result.ok && (url.pathname === '/' || url.pathname === '/index.html')) {
        const html = (await result.text())
          .replace('<html lang="cs">', '<html lang="cs" data-protected>')
          .replace('<button id="orderList"', logout + '<button id="orderList"');
        return send(200, html, output);
      }
      if (!mapKey && url.pathname === '/js/mapy-config.js')
        return send(200, 'globalThis.PUR_MAPY_CONFIG = null;', output);
      send(result.status, Buffer.from(await result.arrayBuffer()), output);
    } catch {
      if (!res.headersSent) send(500);
      else res.destroy();
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: worker } = await import('./dist/worker.mjs');
  const app = preview(worker, {
    password: process.env.PUR_TEST_PASSWORD,
    origin: process.env.RENDER_EXTERNAL_URL,
    mapKey: process.env.MAPY_API_KEY,
  });
  app.listen(Number(process.env.PORT || 10000), '0.0.0.0');
  process.on('SIGTERM', () => app.close());
}
