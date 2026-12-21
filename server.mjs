// Private Render preview. The static calculator and its local offline copy keep their own entry points.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { fieldArchive } from './integrations/field-archive.mjs';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import {
  googleArchive,
  isArchiveFileType,
  isArchiveId,
  isOfferSeriesId,
  isOfferNumber,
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
  ['OFFER_NUMBER_CONFLICT', [409, 'Číslo nabídky už používá jiná nabídka ve firemní evidenci. Upravte číslo nabídky.']],
  ['OFFER_NUMBER_MISMATCH', [409, 'Tato nabídka už má ve firemní evidenci přidělené jiné číslo. Načtěte její přidělené číslo.']],
  ['OFFER_NUMBER_EXHAUSTED', [409, 'Automatická číselná řada dosáhla svého limitu. Zadejte vlastní číslo nabídky.']],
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
    const body = await bodyOf(req, 5 * 1024 * 1024 + 4096);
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

async function reserveOfferNumber(req, send, archive) {
  if (req.method !== 'POST') return evidenceError(send, 'METHOD');
  if (!archive?.reserveOfferNumber) return evidenceError(send, 'DISABLED');
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json')
    return evidenceError(send, 'MEDIA_TYPE');
  const body = await bodyOf(req, 2048);
  if (!body) return evidenceError(send, 'TOO_LARGE');
  let data;
  try { data = JSON.parse(body); } catch { return evidenceError(send, 'INVALID'); }
  if (!isOfferSeriesId(data?.seriesId) || (data.preferredNumber !== undefined && !isOfferNumber(data.preferredNumber)))
    return evidenceError(send, 'INVALID');
  try {
    const result = await archive.reserveOfferNumber({ seriesId: data.seriesId,
      ...(data.preferredNumber !== undefined ? { preferredNumber: data.preferredNumber } : {}) });
    if (result?.seriesId !== data.seriesId || !isOfferNumber(result?.number)) return evidenceError(send, 'INTEGRITY');
    return send(200, JSON.stringify({ seriesId: result.seriesId, number: result.number }),
      { 'Content-Type': 'application/json; charset=utf-8' });
  } catch (error) { return evidenceError(send, error?.code); }
}

async function workspace(req, send, archive) {
  if (!archive?.workspace || !archive?.saveWorkspace) return evidenceError(send, 'DISABLED');
  const json = (value) => send(200, JSON.stringify(value), { 'Content-Type': 'application/json; charset=utf-8' });
  try {
    if (req.method === 'GET') return json(await archive.workspace());
    if (req.method !== 'POST') return evidenceError(send, 'METHOD');
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') return evidenceError(send, 'MEDIA_TYPE');
    const body = await bodyOf(req, 8 * 1024 * 1024);
    if (!body) return evidenceError(send, 'TOO_LARGE');
    let data;
    try { data = JSON.parse(body); } catch { return evidenceError(send, 'INVALID'); }
    if (!Array.isArray(data?.changes)) return evidenceError(send, 'INVALID');
    return json(await archive.saveWorkspace({ changes: data.changes, requestId: data.requestId }));
  } catch (error) {
    return evidenceError(send, error?.code, error?.version);
  }
}

// A field login uses a separate, randomly generated personal token. Only
// digests are configured. Never grant a role from a URL or a browser flag.
const tokenDigest = (token) => createHash('sha256').update(token).digest('hex');
function fieldPage(id, name) {
  const fieldName = String(name || '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  return `<!doctype html><html lang="cs" data-protected data-evidence data-field="${id}" data-field-name="${fieldName}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PUR · Moje výjezdy</title><style>body{margin:0;background:#f8f6f0}</style></head>
<body><div id="ordersRoot"></div>
<script src="/js/customer-contact.js"></script><script src="/js/order-store.js"></script><script src="/js/orders.js"></script></body></html>`;
}

function loginForm(fieldEntry, fieldEnabled) {
  const field = fieldEntry ? '<h1>Aplikátor</h1>' : '<a href="/aplikator">Aplikátor</a>';
  const office = fieldEntry ? '<a href="/">Obchodník</a>' : '<h1>Obchodník</h1>';
  return login
    .replace('<!--role-->', fieldEntry ? 'Aplikátor' : 'Obchodník')
    .replace('<!--role-choice-->', fieldEnabled ? '<nav aria-label="Typ přístupu">' + field + office + '</nav>' : office)
    .replace('<!--action-->', fieldEntry ? '/aplikator' : '/login');
}

export function preview(worker, { password, origin, mapKey, archive, applicators = [] }) {
  if (!password || password.trim().length < 20) throw Error('Nastavte PUR_TEST_PASSWORD (alespoň 20 znaků).');
  if (!origin || new URL(origin).protocol !== 'https:' || new URL(origin).origin !== origin) {
    throw Error('Chybí HTTPS adresa služby.');
  }
  if (!Array.isArray(applicators) || (applicators.length && !archive) ||
      applicators.some(a => !/^[a-zA-Z0-9_-]{1,60}$/.test(a?.id || '') ||
        typeof a.name !== 'string' || !a.name.trim() || a.name.length > 100 ||
        !/^[a-f0-9]{64}$/.test(a.digest) || a.digest === tokenDigest(password)) ||
      ['id', 'digest'].some(k => new Set(applicators.map(a => a[k])).size !== applicators.length))
    throw Error('Neplatné nastavení účtů aplikátorů.');
  const sessions = new Map();
  const expected = Buffer.from(password);
  const fieldEnabled = applicators.length > 0;
  const officeLogin = loginForm(false, fieldEnabled);
  const fieldLogin = fieldEnabled ? loginForm(true, true) : '';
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
      const quoteFile = /^\/api\/workspace\/quotes\/([A-Za-z0-9_-]{1,100})\/pdf$/.exec(url.pathname);
      const isOfferNumberRoute = url.pathname === '/api/workspace/offer-number';
      const isWorkspace = url.pathname === '/api/workspace' || !!quoteFile || isOfferNumberRoute;
      const isEvidence = isWorkspace || url.pathname === evidenceRoot || url.pathname.startsWith(evidenceRoot + '/');
      const fieldEntry = url.pathname === '/aplikator' && fieldEnabled;
      if (url.pathname === '/login' && ['GET', 'HEAD'].includes(req.method))
        return send(303, '', { Location: '/' });
      const post = req.method === 'POST';
      if (post && req.headers.origin !== origin)
        return isEvidence ? evidenceError(send, 'FORBIDDEN') : send(403);
      const now = Date.now();
      for (const [id, { end }] of sessions) if (now >= end) sessions.delete(id);
      const id = (req.headers.cookie || '')
        .split(/;\s*/)
        .find((s) => s.startsWith(cookie + '='))
        ?.slice(cookie.length + 1);
      const session = sessions.get(id);
      const redirect = (value, age, destination = '/') =>
        send(303, '', {
          Location: destination,
          'Set-Cookie': cookie + '=' + value + '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + age,
        });
      const show = (msg = '', status = 200) => {
        const form = fieldEntry ? fieldLogin : officeLogin;
        return send(status, form.replace('<!--message-->', msg), { 'Content-Type': 'text/html; charset=utf-8' });
      };
      if (post && url.pathname === '/logout') {
        sessions.delete(id);
        return redirect('', 0, session?.workerId ? '/aplikator' : '/');
      }
      if (post && (req.url === '/login' || fieldEntry)) {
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
        const digest = tokenDigest(given);
        const account = applicators.find(a => timingSafeEqual(Buffer.from(a.digest), Buffer.from(digest)));
        if (!account && (fieldEntry || given.length !== expected.length || !timingSafeEqual(given, expected)))
          return show('Heslo nesouhlasí.', 401);
        const token = randomBytes(32).toString('hex');
        sessions.delete(id);
        if (sessions.size >= 128) sessions.delete(sessions.keys().next().value);
        sessions.set(token, { end: now + lifetime * 1000, workerId: account?.id });
        return redirect(token, lifetime, account ? '/aplikator' : '/');
      }
      if (!session) {
        if (isEvidence) return evidenceError(send, 'SESSION_EXPIRED');
        return req.method === 'GET' && (url.pathname === '/' || fieldEntry) ? show() : send(401);
      }
      if (isEvidence && req.headers['x-pur-context'] &&
          req.headers['x-pur-context'] !== (session.workerId || 'office')) return evidenceError(send, 'SESSION_EXPIRED');
      if (session.workerId) {
        if (isWorkspace) return evidenceError(send, 'FORBIDDEN');
        if (isEvidence) return await evidence(req, url, send, fieldArchive(archive, session.workerId));
        if (req.method !== 'GET') return send(403);
        if (url.pathname === '/') return send(303, '', { Location: '/aplikator' });
        if (fieldEntry) return send(200, fieldPage(session.workerId, applicators.find(person => person.id === session.workerId)?.name), { 'Content-Type': 'text/html; charset=utf-8' });
        if (!['/jobs.css', '/js/orders.js', '/js/order-store.js', '/js/customer-contact.js',
          '/public/pdf/pdfmake.min.js', '/public/pdf/vfs_fonts.js'].includes(url.pathname)) return send(403);
      }
      if (quoteFile) {
        if (req.method !== 'GET') return evidenceError(send, 'METHOD');
        if (!archive?.quotePdf) return evidenceError(send, 'DISABLED');
        try {
          const pdf = await archive.quotePdf(quoteFile[1]);
          if (!pdf?.size || pdf.size > MAX_ARCHIVE_FILE || pdf.type !== 'application/pdf')
            return evidenceError(send, 'INTEGRITY');
          return send(200, Buffer.from(await pdf.arrayBuffer()), {
            'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment',
          });
        } catch (error) {
          return evidenceError(send, error?.code);
        }
      }
      if (isOfferNumberRoute) return await reserveOfferNumber(req, send, archive);
      if (isWorkspace) return await workspace(req, send, archive);
      if (isEvidence) return await evidence(req, url, send, archive);
      if (fieldEntry && req.method === 'GET') return show();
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
        const roster = applicators.length ? ' data-crew="' +
          encodeURIComponent(JSON.stringify(applicators.map(({ id, name }) => ({ id, name })))) + '"' : '';
        const html = (await result.text())
          .replace('<html lang="cs">', '<html lang="cs" data-protected' + (archive ? ' data-evidence' : '') +
            (archive?.workspace ? ' data-workspace' : '') + roster + '>')
          .replace('<!-- office-logout -->', logout);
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
    applicators: JSON.parse(process.env.PUR_APPLICATORS || '[]'),
    origin: process.env.RENDER_EXTERNAL_URL,
    mapKey: process.env.MAPY_API_KEY,
    archive: endpoint && secret ? googleArchive({ endpoint, secret }) : undefined,
  });
  app.listen(Number(process.env.PORT || 10000), '0.0.0.0');
  process.on('SIGTERM', () => app.close());
}
