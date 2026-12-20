// Private Render preview. The static calculator and its local offline copy keep their own entry points.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import {
  googleArchive,
  isArchiveFileType,
  isArchiveId,
  MAX_ARCHIVE_FILE,
} from './integrations/google-archive.mjs';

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
async function bodyOf(req, limit = 2048) {
  if (Number(req.headers['content-length']) > limit) return null;
  const chunks = [];
  let length = 0;
  // Preserve the socket until we have sent the 413 for a chunked body.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const evidenceRoot = '/api/evidence';
const evidenceErrors = new Map([
  ['INVALID', [400, 'Požadavek na evidenci obsahuje neplatné údaje.']],
  ['SESSION_EXPIRED', [401, 'Přihlášení vypršelo. Znovu otevřete kalkulačku a přihlaste se.']],
  ['FORBIDDEN', [403, 'Požadavek musí pocházet z otevřené kalkulačky.']],
  ['NOT_FOUND', [404, 'Zakázka nebo příloha v evidenci nebyla nalezena.']],
  ['METHOD', [405, 'Tato operace není pro danou adresu dostupná.']],
  ['CONFLICT', [409, 'V evidenci je jiná verze zakázky. Otevřete ji znovu.']],
  ['DUPLICATE', [409, 'V evidenci už je zakázka se stejnou nabídkou.']],
  ['IDEMPOTENCY_CONFLICT', [409, 'Obsah opakovaného uložení se změnil. Zkontrolujte firemní evidenci.']],
  ['MISSING_FILE', [409, 'V evidenci chybí příloha. Zkuste zakázku uložit znovu.']],
  ['TOO_LARGE', [413, 'Zakázka nebo příloha překročila povolenou velikost.']],
  ['MEDIA_TYPE', [415, 'Tento formát evidence nepodporuje.']],
  ['INTEGRITY', [502, 'Nepodařilo se ověřit úplnost dat v evidenci.']],
  ['BUSY', [503, 'Evidence je právě zaneprázdněná. Zkuste to znovu.']],
  ['DISABLED', [503, 'Firemní evidence na tomto serveru není připojená.']],
]);
function evidenceError(send, code, version) {
  const detail = evidenceErrors.get(code);
  const [status, message] = detail || [502, 'Firemní evidence je dočasně nedostupná.'];
  return send(
    status,
    JSON.stringify({
      error: detail ? code : 'UNAVAILABLE',
      message,
      ...(code === 'CONFLICT' && Number.isSafeInteger(version) && version >= 0 ? { version } : {}),
    }),
    { 'Content-Type': 'application/json; charset=utf-8' }
  );
}

async function evidence(req, url, send, archive) {
  const parts = url.pathname.slice(evidenceRoot.length).split('/').slice(1);
  const [id, fileRoute, fileId] = parts;
  const isList = parts.length === 0;
  const isFile = parts.length === 3 && fileRoute === 'files';
  if (!isList && parts.length !== 1 && !isFile) return evidenceError(send, 'NOT_FOUND');
  if ((!isList && !isArchiveId(id)) || (isFile && !isArchiveId(fileId)))
    return evidenceError(send, 'INVALID');
  if (!archive) return evidenceError(send, 'DISABLED');
  const json = (value) => send(200, JSON.stringify(value), { 'Content-Type': 'application/json; charset=utf-8' });
  try {
    if (req.method === 'GET') {
      if (isList) return json({ items: await archive.list() });
      if (!isFile) return json(await archive.get(id));
      const blob = await archive.file(id, fileId);
      if (!blob?.size || blob.size > MAX_ARCHIVE_FILE || !isArchiveFileType(blob.type))
        return evidenceError(send, 'INTEGRITY');
      // These responses are read by fetch. Direct visits should only download the attachment.
      return send(200, Buffer.from(await blob.arrayBuffer()), {
        'Content-Type': blob.type,
        'Content-Disposition': 'attachment',
      });
    }
    if (req.method !== 'POST' || isList) return evidenceError(send, 'METHOD');
    const type = req.headers['content-type']?.split(';')[0].trim().toLowerCase();
    if (isFile) {
      if (!isArchiveFileType(type)) return evidenceError(send, 'MEDIA_TYPE');
      const body = await bodyOf(req, MAX_ARCHIVE_FILE);
      if (!body) return evidenceError(send, 'TOO_LARGE');
      if (!body.length) return evidenceError(send, 'INVALID');
      return json(await archive.stage(id, fileId, new Blob([body], { type })));
    }
    if (type !== 'application/json') return evidenceError(send, 'MEDIA_TYPE');
    const body = await bodyOf(req, 1024 * 1024 + 4096);
    if (!body) return evidenceError(send, 'TOO_LARGE');
    let data;
    try {
      data = JSON.parse(body);
    } catch {
      return evidenceError(send, 'INVALID');
    }
    const { record, expectedVersion, requestId } = data || {};
    if (
      record?.id !== id ||
      !Array.isArray(record.documents) ||
      record.documents.some((entry) => !isArchiveId(entry?.id)) ||
      !Number.isSafeInteger(expectedVersion) ||
      expectedVersion < 0 ||
      typeof requestId !== 'string' ||
      !/^[\w.:-]{8,100}$/.test(requestId)
    )
      return evidenceError(send, 'INVALID');
    return json(await archive.save(record, { expectedVersion, requestId }));
  } catch (error) {
    return evidenceError(send, error?.code, error?.version);
  }
}

export function preview(worker, { password, origin, mapKey, archive }) {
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
      const isEvidence = url.pathname === evidenceRoot || url.pathname.startsWith(evidenceRoot + '/');
      if (url.pathname === '/login' && ['GET', 'HEAD'].includes(req.method))
        return send(303, '', { Location: '/' });
      const post = req.method === 'POST';
      if (post && req.headers.origin !== origin)
        return isEvidence ? evidenceError(send, 'FORBIDDEN') : send(403);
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
      if (!sessions.has(id)) {
        if (isEvidence) return evidenceError(send, 'SESSION_EXPIRED');
        return req.method === 'GET' && url.pathname === '/' ? show() : send(401);
      }
      if (isEvidence) return await evidence(req, url, send, archive);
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
          .replace('<html lang="cs">', '<html lang="cs" data-protected' + (archive ? ' data-evidence' : '') + '>')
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
  const endpoint = process.env.PUR_STORAGE_URL;
  const secret = process.env.PUR_STORAGE_SECRET;
  const app = preview(worker, {
    password: process.env.PUR_TEST_PASSWORD,
    origin: process.env.RENDER_EXTERNAL_URL,
    mapKey: process.env.MAPY_API_KEY,
    archive: endpoint && secret ? googleArchive({ endpoint, secret }) : undefined,
  });
  app.listen(Number(process.env.PORT || 10000), '0.0.0.0');
  process.on('SIGTERM', () => app.close());
}
