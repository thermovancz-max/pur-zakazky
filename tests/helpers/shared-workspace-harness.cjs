'use strict';
const { webcrypto, randomUUID } = require('node:crypto');
const { appHarness } = require('./app-harness.cjs');
const { memoryGoogle } = require('../../google-storage/memory-google.cjs');
const copy = value => JSON.parse(JSON.stringify(value));

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return { values, getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)), removeItem: key => values.delete(key) };
}

async function until(predicate, message = 'Shared workspace operation did not settle') {
  const deadline = Date.now() + 3000;
  while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 2));
  if (!predicate()) throw Error(message);
}

// The HTTP shell is simulated; allocation and commits execute the real adapter and Apps Script.
async function sharedWorkspace() {
  const db = memoryGoogle(); db.ctx.setup();
  const { googleArchive } = await import('../../integrations/google-archive.mjs');
  const archive = googleArchive({ endpoint: 'https://script.google.com/macros/s/test/exec',
    secret: db.values.get('PUR_STORAGE_SECRET'), fetchImpl: db.fetchImpl });
  const messages = {
    CONFLICT: 'V evidenci je jiná verze zakázky. Otevřete ji znovu.',
    OFFER_NUMBER_CONFLICT: 'Číslo nabídky už používá jiná nabídka ve firemní evidenci. Upravte číslo nabídky.',
    OFFER_NUMBER_MISMATCH: 'Tato nabídka už má ve firemní evidenci přidělené jiné číslo. Načtěte její přidělené číslo.',
    OFFER_NUMBER_EXHAUSTED: 'Automatická číselná řada dosáhla svého limitu. Zadejte vlastní číslo nabídky.',
    MISSING_FILE: 'V evidenci chybí příloha. Zkuste zakázku uložit znovu.',
    IDEMPOTENCY_CONFLICT: 'Obsah opakovaného uložení se změnil. Zkontrolujte firemní evidenci.',
  };
  const remote = { db, archive, traffic: [], online: true, beforeRequest: null,
    save: changes => archive.saveWorkspace({ requestId: randomUUID(), changes }),
    async fetch(url, options = {}) {
      if (!remote.online) throw Error('offline');
      const request = { url, method: options.method || 'GET' };
      if (options.headers?.['Content-Type'] === 'application/json') request.body = JSON.parse(options.body);
      remote.traffic.push(request);
      await remote.beforeRequest?.(request);
      try {
        let result;
        if (url === '/api/workspace/offer-number') result = await archive.reserveOfferNumber(request.body);
        else if (url === '/api/workspace') result = options.method === 'POST'
          ? await archive.saveWorkspace(request.body) : await archive.workspace();
        else {
          const file = /^\/api\/evidence\/([^/]+)\/files\/([^/]+)$/.exec(url);
          if (!file || options.method !== 'POST') throw Error('Unsupported request: ' + url);
          result = await archive.stage(file[1], file[2], options.body);
        }
        request.result = copy(result);
        return Response.json(result);
      } catch (error) {
        request.error = error.code;
        return Response.json({ error: error.code, message: messages[error.code] || error.message }, {
          status: messages[error.code] ? 409 : error.code === 'BUSY' ? 503 : 502,
        });
      }
    },
  };
  return remote;
}

function sharedApp(remote, initial = {}, options = {}) {
  const timers = new Set(), statuses = [];
  let syncApi;
  const app = appHarness(initial, {
    ...options, fetch: remote.fetch.bind(remote), modulesBeforeApp: ['offer-numbers', 'workspace-sync'],
    beforeScripts(environment) {
      const { context, document, window, handlers, dom } = environment;
      document.documentElement.setAttribute('data-workspace', '');
      Object.assign(context, { crypto: webcrypto, TextEncoder, AbortSignal, Event: dom.Event, CustomEvent: dom.CustomEvent,
        setTimeout(callback, ms) { const timer = setTimeout(callback, ms); timers.add(timer); return timer; },
        clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); } });
      window.dispatchEvent = event => { for (const fn of handlers[event.type] || []) fn(event); return true; };
      context.addEventListener = window.addEventListener.bind(window);
      context.dispatchEvent = window.dispatchEvent;
      Object.defineProperty(context, 'PURWorkspaceSync', { configurable: true,
        get: () => syncApi,
        set(value) { syncApi = { ...value, create(settings) { return value.create({ ...settings,
          onStatus(detail) { statuses.push(copy(detail)); settings.onStatus?.(detail); } }); } }; } });
      options.beforeScripts?.(environment);
    },
  });
  app.statuses = statuses;
  app.dispose = () => { for (const timer of timers) clearTimeout(timer); };
  return app;
}

module.exports = { sharedWorkspace, sharedApp, memoryStorage, until };
