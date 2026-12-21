'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto } = require('node:crypto');
const { appHarness } = require('./app-harness.cjs');

// The real editor, offers and order UI run together. Only browser services and
// the IndexedDB boundary are replaced; test assertions exercise user actions.
async function ordersHarness({ records = [], files = [], fieldName = '', fieldId = '', hash = '', evidence = false, ...options } = {}) {
  const h = appHarness({}, options);
  const { context, dom, document, window, handlers } = h;
  const jobs = new Map(records.map(record => [record.id, structuredClone(record)]));
  const blobs = new Map(files.map(file => [file.id, file]));
  const events = [], createdUrls = new Set(), revokedUrls = new Set(), timers = new Set();
  const quoteFiles = new Map();
  let commitError = null;
  const repo = {
    all: async () => [...jobs.values()].map(record => structuredClone(record)),
    get: async id => jobs.has(id) ? structuredClone(jobs.get(id)) : undefined,
    file: async id => blobs.get(id),
    async commit(record, attachments = []) {
      if (commitError) throw commitError;
      const current = jobs.get(record.id);
      if ((current?.version || 0) !== record.version) throw Error('Zakázku mezitím změnilo jiné okno.');
      for (const file of attachments) blobs.set(file.id, file);
      jobs.set(record.id, structuredClone({ ...record, version: record.version + 1 }));
      return record.version + 1;
    },
    async markArchived(id, evidence) {
      const record = jobs.get(id);
      if (!record) throw Error('Chybí zakázka.');
      record.evidence = evidence;
      return structuredClone(evidence);
    },
  };
  Object.assign(context, {
    crypto: webcrypto, structuredClone, performance, TextEncoder,
    CustomEvent: dom.CustomEvent, Event: dom.Event,
    requestAnimationFrame: callback => setImmediate(callback),
    setTimeout(callback, delay) { const timer = setTimeout(callback, delay); timers.add(timer); return timer; },
    clearTimeout(timer) { timers.delete(timer); clearTimeout(timer); },
  });
  Object.assign(context.location, { href: 'https://local.example/' + hash, origin: 'https://local.example', pathname: '/', search: '', hash });
  context.history = {
    state: null,
    replaceState(state, title, url) { this.state = state; updateLocation(url); },
    pushState(state, title, url) { this.state = state; updateLocation(url); },
  };
  function updateLocation(value) {
    const url = new URL(value, context.location.href);
    Object.assign(context.location, { href: url.href, hash: url.hash, pathname: url.pathname, search: url.search });
  }
  window.matchMedia = () => ({ matches: true, addEventListener() {} });
  window.scrollTo = () => {};
  window.dispatchEvent = event => {
    events.push({ type: event.type, detail: event.detail });
    for (const callback of handlers[event.type] || []) callback(event);
    return true;
  };
  window.pdfMake = { createPdf: () => ({ getBlob: async () => new Blob(['%PDF-browser-platform-stub'], { type: 'application/pdf' }) }) };
  window.indexedDB = {};
  context.PURWorkspaceSync = {
    async saveQuotePdf(file) {
      const id = webcrypto.randomUUID();
      quoteFiles.set(id, file);
      return { id, name: file.name, size: file.size };
    },
    async getQuotePdf(record) {
      const file = quoteFiles.get(record.pdf?.id);
      if (!file) throw Error('PDF fixture is missing.');
      return file;
    },
  };
  context.URL = class extends URL {};
  context.URL.createObjectURL = blob => { const url = URL.createObjectURL(blob); createdUrls.add(url); return url; };
  context.URL.revokeObjectURL = url => { revokedUrls.add(url); URL.revokeObjectURL(url); };
  for (const name of ['scrollIntoView', 'setCustomValidity']) dom.HTMLElement.prototype[name] = function () {};
  dom.HTMLElement.prototype.reportValidity = function () { return true; };
  dom.HTMLElement.prototype.showModal = function () { this.open = true; this.setAttribute('open', ''); };
  dom.HTMLElement.prototype.close = function () { this.open = false; this.removeAttribute('open'); this.dispatchEvent(new dom.Event('close')); };
  if (fieldId) {
    document.documentElement.dataset.field = fieldId;
    document.documentElement.dataset.fieldName = fieldName;
  }
  if (evidence) document.documentElement.setAttribute('data-evidence', '');
  const readSource = file => fs.readFileSync(path.join(__dirname, '../..', 'js', file + '.js'), 'utf8');
  vm.runInContext(readSource('customer-contact'), context, { filename: 'customer-contact.js' });
  vm.runInContext(readSource('order-store'), context, { filename: 'order-store.js' });
  context.PUROrders.repository = () => repo;
  vm.runInContext(readSource('navigation'), context, { filename: 'navigation.js' });
  vm.runInContext(readSource('orders'), context, { filename: 'orders.js' });
  const root = document.getElementById('ordersRoot').shadowRoot;
  const by = id => root.getElementById(id);
  async function settle(predicate = () => !document.getElementById('ordersRoot').hasAttribute('aria-busy')) {
    // Give real queued timers time to fire; counting immediate turns can finish
    // before even a zero-delay timer under the parallel test runner.
    const deadline = performance.now() + 2000;
    do {
      await new Promise(resolve => setTimeout(resolve, 1));
      if (predicate()) { await new Promise(resolve => setImmediate(resolve)); return; }
    } while (performance.now() < deadline);
    throw Error('Order UI did not settle. ' + (by('problem')?.textContent || by('local')?.textContent || ''));
  }
  async function act(action) {
    const button = root.querySelector('[data-act="' + action + '"]');
    if (!button) throw Error('Missing order action: ' + action);
    button.click();
    await settle();
  }
  async function input(id, value) {
    const element = by(id);
    if (!element) throw Error('Missing order input: ' + id);
    if (element.type === 'checkbox') element.checked = Boolean(value);
    else element.value = String(value);
    element.dispatchEvent(new dom.Event('input', { bubbles: true }));
    await settle();
  }
  await settle();
  return { ...h, root, by, jobs, blobs, quoteFiles, events, repo, act, orderInput: input, settle, createdUrls, revokedUrls,
    setCommitError(value) { commitError = value; },
    dispose() { for (const url of createdUrls) URL.revokeObjectURL(url); for (const timer of timers) clearTimeout(timer); },
  };
}
module.exports = { ordersHarness };
