import {customers,saveCustomer,customerDetail,savedCustomers} from './mail/customers.mjs';
import {businessMail,directory} from './mail/business.mjs';
import {businessPage,businessScript} from './mail/business-ui.mjs';
import {composeAction} from './mail/compose.mjs';
import {composePage,composeScript} from './mail/compose-ui.mjs';
import {mailboxContent,mailboxAttachment,mailbox,mailboxLabels,mailboxAction,clientPage,clientScript} from './mail/client.mjs';
import {offerComposeBootScript} from './mail/offer-compose-boot.mjs';
import {microsoftOAuth,microsoftInbox} from './mail/microsoft.mjs';
import {msPage,msScript} from './mail/microsoft-ui.mjs';
import {createInbox} from './mail/inbox.mjs';
import {inboxPage,inboxScript} from './mail/inbox-ui.mjs';
// Private Render preview. The static calculator and its local offline copy keep their own entry points.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { fieldArchive } from './integrations/field-archive.mjs';
import { createGmailOAuth, secretMatches } from './mail/oauth.mjs';
import { cloudVault } from './mail/cloud-vault.mjs';
import { mailSettingsPage, mailSettingsScript } from './mail/settings.mjs';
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
// Use the canonical workspace header, with route links instead of SPA buttons.
const workspaceHeader = readFileSync(new URL('./index.html', import.meta.url), 'utf8').split('<div id="uxTop">')[1].split('<dialog id="uxConfirm"')[0];
function mailHeader() {
  let html = '<div id="uxTop">' + workspaceHeader;
  html = html.replace(/<nav aria-label="Hlavní navigace">[\s\S]*?<\/nav>/, '<nav aria-label="Hlavní navigace"><a id="purMailNav" href="/mail-client" aria-current="page">Pošta</a><a href="/#nabidky">Nabídky</a><a href="/#zakazky/seznam">Zakázky</a><a href="/#zakazky">Kalendář</a></nav>');
  return html.replace(/<button id="settingsBtn"[^>]*>.*?<\/button>/, '<a href="/?settings=1#nabidky">Nastavení firmy</a>').replace(/<button id="uxCalendar"[^>]*>.*?<\/button>/, '').replace('<small id="accountStatus"></small>', '<small id="accountStatus">Gmail · poštovní centrum</small>').replace('<!-- office-logout -->', '<a href="/mail-settings">Nastavení Gmailu</a><a href="/mail-microsoft">Microsoft 365</a>'+logout);
}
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

function mailHubPage({inbox, microsoft}) {
  return `<!doctype html><html lang="cs"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>PUR | Pošta</title><style>body{font:16px system-ui;background:#f5f6f1;color:#173a2b;margin:0}header{background:#173a2b;color:white;padding:18px}main{max-width:900px;margin:auto;padding:20px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}.card{background:white;padding:20px;border:1px solid #d5ded5;border-radius:10px}a,button{display:inline-block;color:#173a2b;background:#c2ea81;padding:12px;border-radius:7px;border:0;font:inherit;text-decoration:none;cursor:pointer}header a{margin-right:12px}button:disabled{opacity:.5}small{display:block;margin-top:12px}</style></head><body><header><a href="/">PUR – Kalkulačka</a> Obchodní pošta</header><main><h1>Pošta</h1><p><a href="/mail-client">Gmail: Doručená a odeslaná</a></p><div class="grid"><section class="card"><h2>Příchozí zprávy</h2>${inbox?'<a href="/mail-inbox">Poptávky a odpovědi</a><p><button id="sync">Synchronizovat</button></p><label><input id="auto" type="checkbox"> Automaticky obnovovat při otevřené Poště</label><p id="status" role="status" aria-live="polite"></p>':'<p>Příjem není nakonfigurován.</p>'}</section><section class="card"><h2>Nabídky</h2><p>V evidenci nabídek otevřete uloženou verzi a zvolte Odeslat e-mailem. Zpráva se připraví v centru pošty s původním PDF.</p><a href="/#nabidky">Otevřít evidenci nabídek</a></section><section class="card"><h2>Nastavení</h2><a href="/mail-settings">Gmail</a> ${microsoft?'<a href="/mail-microsoft">Microsoft 365</a>':''}</section></div><small>Automatická synchronizace běží pouze při otevřené a viditelné stránce Pošta. Importuje pouze nastavený štítek.</small></main><script src="/mail-hub.js" defer></script></body></html>`;
}
const mailHubScript = `(() => {
const button=document.getElementById('sync'), auto=document.getElementById('auto'), status=document.getElementById('status');
if(!button)return;let busy=false;
async function sync(){if(busy)return;busy=true;button.disabled=true;status.textContent='Načítám zprávy…';try{const r=await fetch('/api/mail/inbox/sync',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});if(!r.ok)throw new Error(String(r.status));const d=await r.json();status.textContent='Synchronizace dokončena.'+(Number.isSafeInteger(d.added)?' Nové zprávy: '+d.added:'');}catch(e){status.textContent='Synchronizace selhala ('+e.message+').';if(e.message==='403'||e.message==='401')auto.checked=false;}finally{busy=false;button.disabled=false;}}
button.addEventListener('click',sync);auto.addEventListener('change',()=>{if(auto.checked&&!document.hidden)sync();});setInterval(()=>{if(auto.checked&&!document.hidden)sync();},120000);
})();`;

export function preview(worker, { password, origin, mapKey, archive, applicators = [], gmailOAuth, gmailAdminSecret, inbox, msOAuth, msInbox, msAdminSecret, gmailGeneralSend = false }) {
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
    const send = (code, content = '', headers = {}, embeddedCalculator = false) => {
      const protection = embeddedCalculator ? {...safeHeaders,'X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':safeHeaders['Content-Security-Policy'].replace("frame-ancestors 'none'","frame-ancestors 'self'")} : safeHeaders;
      res.writeHead(code, { ...headers, ...protection });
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
        return redirect(token, lifetime, account ? '/aplikator' : gmailOAuth ? '/mail-client' : '/');
      }
      if (url.pathname === '/mail-microsoft' || url.pathname === '/mail-microsoft.js' || url.pathname.startsWith('/api/mail/microsoft/')) {
        if(!msOAuth)return send(404);
        const action=url.pathname.split('/').pop();
        if(action==='callback'&&req.method==='GET') {
          const state=url.searchParams.get('state');
          const c=(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith('__Host-pur_ms='))?.slice('__Host-pur_ms='.length);
          const parts=c?.split('.')||[];const active=sessions.get(parts[1]);
          if(!secretMatches(state,parts[0])||!active||active.workerId||active.end<=now)return send(403);
          try{await msOAuth.finish({state,code:url.searchParams.get('code'),session:parts[1]});return send(303,'',{Location:'/mail-microsoft','Set-Cookie':'__Host-pur_ms=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0'});}catch{return send(400);}
        }
        if(!session||session.workerId)return send(403);
        if(req.method==='GET'&&url.pathname==='/mail-microsoft')return send(200,msPage,{'Content-Type':'text/html; charset=utf-8'});
        if(req.method==='GET'&&url.pathname==='/mail-microsoft.js')return send(200,msScript,{'Content-Type':'text/javascript; charset=utf-8'});
        try{let result;
          if(req.method==='GET'&&action==='status')result=await msOAuth.status();
          else if(req.method==='GET'&&action==='list'&&msInbox)result=await msInbox.list(Number(url.searchParams.get('offset')||0));
          else if(post&&action==='sync'&&msInbox)result=await msInbox.sync();
          else if(post&&['start','disconnect','link'].includes(action)){
            const body=await bodyOf(req,4096);if(!body)return send(413);const d=JSON.parse(body.toString());
            if(action==='link'&&msInbox)result=await msInbox.link(d.key,d.revision,d.caseId);
            else {if(!secretMatches(d.adminSecret,msAdminSecret))return send(403);
              if(action==='start'){const authorizationUrl=msOAuth.start(id),state=new URL(authorizationUrl).searchParams.get('state');return send(200,JSON.stringify({authorizationUrl}),{'Content-Type':'application/json','Set-Cookie':'__Host-pur_ms='+state+'.'+id+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600'});}
              if(action!=='disconnect')return send(405);await msOAuth.disconnect();result={connected:false};}
          }else return send(405);
          return send(200,JSON.stringify(result),{'Content-Type':'application/json'});
        }catch(e){return send(e.code==='CONFLICT'?409:400);}
      }
      if (url.pathname === '/mail-offers' && req.method === 'GET') {
        if (!session || session.workerId || !gmailOAuth) return send(403);
        const quoteId=url.searchParams.get('quoteId');
        const target=quoteId?'/mail-client?offerId='+encodeURIComponent(quoteId)+'':'/#nabidky';
        return send(303,'',{Location:target,'Cache-Control':'no-store'});
      }
      if (url.pathname === '/mail-offers.js' || url.pathname.startsWith('/api/mail/offers/')) {
        return send(404);
      }
      if (url.pathname === '/mail' || url.pathname === '/mail-tools' || url.pathname === '/mail-hub.js') {
        if (!session || session.workerId || !gmailOAuth) return send(403);
        if (req.method !== 'GET') return send(405);
        if (url.pathname === '/mail') return send(303,'',{Location:'/mail-client','Cache-Control':'no-store'});
        if (url.pathname === '/mail-hub.js') return send(200, mailHubScript, {'Content-Type':'text/javascript; charset=utf-8'});
        return send(200, mailHubPage({inbox: !!inbox, microsoft: !!msOAuth}), {'Content-Type':'text/html; charset=utf-8'});
      }
      if (['/mail-business','/mail-business.js'].includes(url.pathname)||url.pathname.startsWith('/api/mail/business/')) {
        if(!session||session.workerId||!gmailOAuth||!archive)return send(403);
        const headers={'Cache-Control':'no-store'};
        if(url.pathname==='/mail-business'||url.pathname==='/mail-business.js'){if(req.method!=='GET')return send(405);return send(200,url.pathname.endsWith('.js')?businessScript:businessPage,{...headers,'Content-Type':url.pathname.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});}
        try{const service=businessMail({archive,oauth:gmailOAuth}),action=url.pathname.split('/').pop();let data;if(req.method==='GET'&&action==='customers')data=url.searchParams.get('view')==='contacts'?await savedCustomers(archive):await customers(archive);else if(req.method==='GET'&&action==='customer')data=await customerDetail(archive,url.searchParams.get('email'));else if(post&&action==='customer'){const body=await bodyOf(req,4096);if(!body)return send(413);data=await saveCustomer(archive,JSON.parse(body.toString()));}else if(req.method==='GET'&&action==='directory')data=await directory(archive);else if(req.method==='GET'&&action==='list')data=await service.list(Number(url.searchParams.get('offset')||0));else if(post&&['capture','complete'].includes(action)){const body=await bodyOf(req,4096);if(!body)return send(413);data=await service[action](JSON.parse(body.toString()));}else return send(405);return send(200,JSON.stringify(data),{...headers,'Content-Type':'application/json'});}catch(e){return send(e.code==='CONFLICT'?409:400,'',headers);}
      }
      if(url.pathname==='/api/mail/compose/offer-status'){
        if(!session||session.workerId||!archive)return send(403);
        if(!post)return send(405);
        const headers={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8'};
        try{const body=await bodyOf(req,4096);if(!body)return send(413);const result=await composeAction({archive,action:'offer-status',data:JSON.parse(body.toString())});return send(200,JSON.stringify(result),headers);}
        catch{return send(400,JSON.stringify({error:'OFFER_STATUS_UNAVAILABLE',message:'Stav odeslání nabídky se nepodařilo ověřit.'}),headers);}
      }
      if (['/mail-compose','/mail-compose.js'].includes(url.pathname)||url.pathname.startsWith('/api/mail/compose/')) {
        if(!session||session.workerId||!gmailOAuth)return send(403);
        const headers={'Cache-Control':'no-store'};
        if(url.pathname==='/mail-compose'||url.pathname==='/mail-compose.js'){if(req.method!=='GET')return send(405);return send(200,url.pathname.endsWith('.js')?composeScript:composePage,{...headers,'Content-Type':url.pathname.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});}
        if(!post)return send(405);
        try{const body=await bodyOf(req,12*1024*1024);if(!body)return send(413);const result=await composeAction({oauth:gmailOAuth,archive,action:url.pathname.split('/').pop(),data:JSON.parse(body.toString()),allowSend:gmailGeneralSend});return send(200,JSON.stringify(result),{...headers,'Content-Type':'application/json'});}catch(e){const message=String(e?.message||'');const known={'General sending disabled':['SEND_DISABLED',403,'Odesílání je na serveru vypnuté. Správce musí povolit PUR_GMAIL_ENABLE_GENERAL_SEND.'],'Invalid recipients':['INVALID_RECIPIENTS',400,'Zkontrolujte e-mailové adresy.'],'Recipient required':['RECIPIENT_REQUIRED',400,'Zadejte příjemce.'],'Invalid message':['INVALID_MESSAGE',400,'Zkontrolujte předmět a text zprávy.'],'Modify permission missing':['MODIFY_REQUIRED',403,'Chybí oprávnění Gmailu k úpravám.']};const match=/^Gmail HTTP (401|403|400|404|429|500|502|503|504)$/.exec(message);const [code,http,detail]=Object.hasOwn(known,message)?known[message]:match?['GMAIL_HTTP_'+match[1],502,'Gmail vrátil chybu '+match[1]+'. Před opakováním zkontrolujte Odeslanou poštu.']:['COMPOSE_FAILED',400,'Operaci se nepodařilo potvrdit. Před opakováním zkontrolujte Odeslanou poštu.'];console.warn('[mail-compose] '+code);return send(http,JSON.stringify({error:code,message:detail}),{...headers,'Content-Type':'application/json'});}
      }
      if(url.pathname==='/api/mail/attachment'){
        if(!session||session.workerId||!gmailOAuth)return send(403);
        if(req.method!=='GET')return send(405);
        try{const index=url.searchParams.get('index');if(!/^\d{1,2}$/.test(index||''))return send(400);const file=await mailboxAttachment({oauth:gmailOAuth,id:url.searchParams.get('id'),index:Number(index)});return send(200,file.data,{'Cache-Control':'no-store','Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename=download; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16))});}catch{return send(400);}
      }
      if (['/mail-client','/mail-client.js','/api/mail/client','/api/mail/client/labels','/api/mail/client/action','/api/mail/client/content'].includes(url.pathname)) {
        if (!session && url.pathname==='/mail-client' && req.method==='GET') return send(303,'',{Location:'/', 'Cache-Control':'no-store'});
        if (!session || session.workerId || !gmailOAuth) return send(403);
        const headers={'Cache-Control':'no-store'};
        if(url.pathname==='/api/mail/client/action'){if(!post)return send(405);try{const body=await bodyOf(req,16384);if(!body)return send(413);const {ids,action,label}=JSON.parse(body.toString());const data=await mailboxAction({oauth:gmailOAuth,ids,action,label});return send(200,JSON.stringify(data),{...headers,'Content-Type':'application/json'});}catch(e){const denied=e.message==='Modify permission missing'||e.message==='Gmail HTTP 403';console.warn('[mail-action] '+(denied?'MODIFY_REQUIRED':'FAILED'));return send(denied?403:400,JSON.stringify({error:denied?'MODIFY_REQUIRED':'MAIL_ACTION_FAILED'}),{...headers,'Content-Type':'application/json'});}}
        if (req.method !== 'GET') return send(405);
        if(url.pathname==='/api/mail/client/content'){try{return send(200,JSON.stringify(await mailboxContent({oauth:gmailOAuth,id:url.searchParams.get('id')})),{...headers,'Content-Type':'application/json'});}catch{return send(400,'',headers);}}
        if(url.pathname==='/api/mail/client/labels'){try{return send(200,JSON.stringify(await mailboxLabels({oauth:gmailOAuth})),{...headers,'Content-Type':'application/json'});}catch{return send(400,'',headers);}}
        if(url.pathname==='/mail-client'){let cacheKey='';try{const identity=await gmailOAuth.cacheIdentity();if(identity)cacheKey=tokenDigest('mail-cache-v1:'+id+':'+identity);}catch{} return send(200,clientPage.replace(/<header>[\s\S]*?<\/header>/,mailHeader()).replace('<meta charset="utf-8">','<meta charset="utf-8"><meta name="pur-mail-cache" content="'+cacheKey+'">'),{...headers,'Content-Type':'text/html; charset=utf-8'});
        }
        if(url.pathname==='/mail-client.js') return send(200,clientScript+offerComposeBootScript,{...headers,'Content-Type':'text/javascript; charset=utf-8'});
        try { const data=await mailbox({oauth:gmailOAuth,folder:url.searchParams.get('folder'),pageToken:url.searchParams.get('pageToken'),q:url.searchParams.get('q')||''});return send(200,JSON.stringify(data),{...headers,'Content-Type':'application/json'}); } catch {return send(400,'',{...headers});}
      }
      if (url.pathname === '/mail-inbox' || url.pathname === '/mail-inbox.js' || url.pathname.startsWith('/api/mail/inbox/')) {
        if (!session || session.workerId || !inbox) return send(403);
        if (req.method === 'GET' && url.pathname === '/mail-inbox') return send(200,inboxPage,{'Content-Type':'text/html; charset=utf-8'});
        if (req.method === 'GET' && url.pathname === '/mail-inbox.js') return send(200,inboxScript,{'Content-Type':'text/javascript; charset=utf-8'});
        try {
          let result;
          if (req.method==='GET' && url.pathname.endsWith('/list')) result=await inbox.list(Number(url.searchParams.get('offset')||0));
          else if (post && url.pathname.endsWith('/sync')) result=await inbox.sync();
          else if (post && url.pathname.endsWith('/link')) {const body=await bodyOf(req,4096);if(!body)return send(413);const d=JSON.parse(body.toString());result=await inbox.link(d.key,d.revision,d.caseId);}
          else return send(405);
          return send(200,JSON.stringify(result),{'Content-Type':'application/json'});
        } catch(e){return send(e.code==='CONFLICT'?409:400);}
      }
      if (url.pathname === '/mail-settings' || url.pathname === '/mail-settings.js') {
        if (!session || session.workerId || !gmailOAuth) return send(403);
        if (req.method !== 'GET') return send(405);
        return send(200,url.pathname.endsWith('.js')?mailSettingsScript:mailSettingsPage,{'Content-Type':url.pathname.endsWith('.js')?'text/javascript; charset=utf-8':'text/html; charset=utf-8'});
      }
      // Mail OAuth is opt-in and restricted to office sessions with a separate admin secret.
      if (url.pathname.startsWith('/api/mail/google/')) {
        if (!gmailOAuth) return send(404);
        // OAuth uses a dedicated Lax state cookie; the office session remains Strict.
        // The callback still requires one-time state and its bound office session.
        if (url.pathname !== '/api/mail/google/callback' && (!session || session.workerId)) return send(403);
        if (url.pathname === '/api/mail/google/status' && req.method === 'GET') {
          return send(200, JSON.stringify(await gmailOAuth.status({includeModify:true})), { 'Content-Type': 'application/json' });
        }
        if (['/api/mail/google/start','/api/mail/google/disconnect'].includes(url.pathname) && post) {
          if (req.headers.origin !== origin || req.headers['content-type']?.split(';')[0] !== 'application/json') return send(403);
          const body = await bodyOf(req, 2048);
          if (!body) return send(413);
          let input;
          try { input = JSON.parse(body.toString('utf8')); } catch { return send(400); }
          if (!secretMatches(input?.adminSecret, gmailAdminSecret)) return send(403);
          if(url.pathname.endsWith('/disconnect')) {await gmailOAuth.disconnect();return send(200,'{"connected":false}',{'Content-Type':'application/json'});}
          const authorizationUrl=gmailOAuth.start(id);
          const state=new URL(authorizationUrl).searchParams.get('state');
          return send(200, JSON.stringify({authorizationUrl}), { 'Content-Type': 'application/json', 'Set-Cookie': '__Host-pur_oauth='+state+'.'+id+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600' });
        }
        if (url.pathname === '/api/mail/google/callback' && req.method === 'GET') {
          const state=url.searchParams.get('state');
          const callbackCookie=(req.headers.cookie||'').split(/;\s*/).find(x=>x.startsWith('__Host-pur_oauth='))?.slice('__Host-pur_oauth='.length);
          const parts=callbackCookie?.split('.')||[];const active=sessions.get(parts[1]);
          if (!secretMatches(state,parts[0]) || !active || active.workerId || active.end<=now || session?.workerId || (session && id !== parts[1])) return send(403);
          if (url.searchParams.has('error')) return send(400, 'Google access denied');
          try {
            await gmailOAuth.finish({ state: url.searchParams.get('state'), code: url.searchParams.get('code'), sessionId: parts[1] });
            return send(303, '', { Location: '/mail-settings', 'Set-Cookie':'__Host-pur_oauth=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0' });
          } catch { return send(400, 'Google authorization failed. Reconnect from office.'); }
        }
        return send(405);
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
            (archive?.workspace ? ' data-workspace' : '') + (gmailOAuth && !session.workerId ? ' data-mail-start' : '') + roster + '>')
          .replace('<nav aria-label="Hlavní navigace">', '<nav aria-label="Hlavní navigace">'+(gmailOAuth ? '<a id="purMailNav" href="/mail-client">Pošta</a>' : ''))
          .replace('<!-- office-logout -->', (msOAuth ? '<a class="btn" href="/mail-microsoft">Microsoft 365</a>' : '') + (inbox ? '<a class="btn" href="/mail-inbox">Poptávky z e-mailu</a>' : '') + (gmailOAuth ? '<a class="btn" href="/mail-settings">Nastavení e-mailu</a>' : '') + logout);
        const embeddedCalculator = url.pathname === '/' && url.searchParams.get('editor') === 'panel' && !!gmailOAuth && !!session && !session.workerId;
        return send(200, embeddedCalculator ? html.replace('data-protected','data-protected data-panel-editor') : html, output, embeddedCalculator);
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
  const archive = endpoint && secret ? googleArchive({ endpoint, secret }) : undefined;
  const gmailOAuth = process.env.PUR_GMAIL_CLIENT_ID && process.env.PUR_GMAIL_CLIENT_SECRET &&
      process.env.PUR_GMAIL_VAULT_KEY && archive && process.env.PUR_GMAIL_EXPECTED_EMAIL &&
      process.env.PUR_GMAIL_ADMIN_SECRET ? createGmailOAuth({
        clientId: process.env.PUR_GMAIL_CLIENT_ID,
        clientSecret: process.env.PUR_GMAIL_CLIENT_SECRET,
        redirectUri: `${process.env.RENDER_EXTERNAL_URL}/api/mail/google/callback`,
        expectedEmail: process.env.PUR_GMAIL_EXPECTED_EMAIL,
        enableSend: Boolean(process.env.PUR_GMAIL_PILOT_RECIPIENT),
        enableModify: process.env.PUR_GMAIL_ENABLE_MODIFY === '1',
        vault: cloudVault({ archive, key: process.env.PUR_GMAIL_VAULT_KEY }),
      }) : undefined;
  const msOAuth = archive && process.env.PUR_MS_TENANT_ID && process.env.PUR_MS_CLIENT_ID && process.env.PUR_MS_CLIENT_SECRET && process.env.PUR_MS_EXPECTED_EMAIL && process.env.PUR_MS_ADMIN_SECRET && process.env.PUR_MS_VAULT_KEY ? microsoftOAuth({tenant:process.env.PUR_MS_TENANT_ID,clientId:process.env.PUR_MS_CLIENT_ID,clientSecret:process.env.PUR_MS_CLIENT_SECRET,expectedEmail:process.env.PUR_MS_EXPECTED_EMAIL,redirectUri:process.env.RENDER_EXTERNAL_URL+'/api/mail/microsoft/callback',vault:cloudVault({archive,key:process.env.PUR_MS_VAULT_KEY,provider:'microsoft'})}) : undefined;
  const app = preview(worker, {
    password: process.env.PUR_TEST_PASSWORD,
    applicators: JSON.parse(process.env.PUR_APPLICATORS || '[]'),
    origin: process.env.RENDER_EXTERNAL_URL,
    mapKey: process.env.MAPY_API_KEY,
    archive,
    gmailAdminSecret: process.env.PUR_GMAIL_ADMIN_SECRET,
    gmailOAuth,
    msOAuth, msAdminSecret:process.env.PUR_MS_ADMIN_SECRET,
    msInbox: msOAuth && process.env.PUR_MS_FOLDER_ID ? microsoftInbox({archive,oauth:msOAuth,account:process.env.PUR_MS_EXPECTED_EMAIL,folderId:process.env.PUR_MS_FOLDER_ID}) : undefined,
    gmailGeneralSend: process.env.PUR_GMAIL_ENABLE_GENERAL_SEND === '1',
    inbox: gmailOAuth && process.env.PUR_GMAIL_LABEL_ID ? createInbox({archive,oauth:gmailOAuth,labelId:process.env.PUR_GMAIL_LABEL_ID,account:process.env.PUR_GMAIL_EXPECTED_EMAIL}) : undefined,
  });
  app.listen(Number(process.env.PORT || 10000), '0.0.0.0');
  process.on('SIGTERM', () => app.close());
}
