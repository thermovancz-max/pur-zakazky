'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { parseHTML } = require('linkedom');
const repository = path.join(__dirname, '../..');

// Linkedom supplies DOM parsing and event bubbling; only browser platform services
// (storage, file sharing, printing and script loading) are controlled by this harness.
function appHarness(initialStorage = {}, options = {}) {
  const { window: dom } = parseHTML(fs.readFileSync(path.join(repository, 'index.html'), 'utf8'));
  const document = dom.document;
  const dialog = document.getElementById('uxConfirm');
  dialog.showModal = () => { dialog.open = true; };
  dialog.close = value => { dialog.open = false; dialog.returnValue = value; dialog.onclose(); };
  const descriptor = Object.getOwnPropertyDescriptor(dom.HTMLSelectElement.prototype, 'value');
  if (!descriptor.set) {
    Object.defineProperty(dom.HTMLSelectElement.prototype, 'value', {
      configurable: true,
      get: descriptor.get,
      set(value) {
        for (const option of this.options) option.toggleAttribute('selected', option.value === String(value));
      },
    });
  }
  const stored = options.stored ?? new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem: key => stored.get(key) ?? null,
    setItem: (key, value) => stored.set(key, value),
    removeItem: key => stored.delete(key),
  };
  const handlers = {};
  const printed = [];
  const downloads = [];
  const window = {
    localStorage, isSecureContext: options.secure ?? false,
    addEventListener(type, handler) { (handlers[type] ??= []).push(handler); },
    print() { for (const handler of handlers.beforeprint || []) handler(); printed.push(document.getElementById('offer').innerHTML); },
  };
  const context = vm.createContext({
    window, document, navigator: options.navigator ?? {}, location: { protocol: 'https:', search: options.search ?? '', reload: options.reload ?? (() => {}) },
    console, Intl, URL, URLSearchParams, File, Blob, AbortController, atob, btoa, setTimeout, clearTimeout,
    fetch: options.fetch ?? (async () => { throw new Error('Network disabled in app test'); }),
    confirm: options.confirm ?? (() => true),
  });
  const read = expression => vm.runInContext(expression, context);
  options.beforeScripts?.({ context, document, window, handlers, localStorage, dom });
  for (const file of ['calculator', 'customer-contact', 'storage', 'offers', 'maps', 'routing', 'contract-template', ...(options.modulesBeforeApp || []), 'app']) {
    vm.runInContext(fs.readFileSync(path.join(repository, 'js', file + '.js'), 'utf8'), context, { filename: file + '.js' });
  }
  read('pdfScripts = Promise.resolve()');
  window.makeOfferPdf = async () => new Blob(['%PDF-fake-platform-output'], { type: 'application/pdf' });
  context.captureDownload = file => downloads.push(file);
  read('downloadOfferPdf = file => captureDownload(file)');
  function input(id, value) {
    const element = document.getElementById(id);
    if (!element) throw new Error('Missing input: ' + id);
    if (id === 'job_strategy') {
      element.querySelector('[data-preset="' + value + '"]').click();
      return;
    }
    if (element.type === 'checkbox') element.checked = value;
    else element.value = value;
    element.dispatchEvent(new dom.Event('input', { bubbles: true }));
  }
  return { document, context, read, input, window, handlers, localStorage, stored, printed, downloads, dom };
}
module.exports = { appHarness };
