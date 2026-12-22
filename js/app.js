'use strict';
const { DEFAULT, calculate, compareVariants } = PURCalculator;
const $ = id => document.getElementById(id);
const copy = value => JSON.parse(JSON.stringify(value));
const today = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const nf = (value, digits = 0) => Number.isFinite(value)
  ? new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: digits }).format(value) : '—';
const money = (value, digits = 2) => Number.isFinite(value) ? nf(value, digits) + ' Kč' : '—';
const pct = value => Number.isFinite(value) ? nf(value * 100, 1) + ' %' : '—';
const unit = (value, suffix, digits = 0) => Number.isFinite(value) ? nf(value, digits) + ' ' + suffix : '—';
const workDays = (value, digits = 0) => {
  if (!Number.isFinite(value)) return '—';
  const form = new Intl.PluralRules('cs-CZ', { maximumFractionDigits: digits }).select(value);
  return nf(value, digits) + ' ' + ({ one: 'den', few: 'dny', many: 'dne', other: 'dnů' })[form];
};
const preciseNumber = new Intl.NumberFormat('cs-CZ', { maximumSignificantDigits: 21 });
const thickness = value => Number.isFinite(value) ? preciseNumber.format(value) + ' mm' : '—';
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const pos = value => Number.isFinite(value) && value > 0;
const nonneg = value => Number.isFinite(value) && value >= 0;
let storage, backupNativeStorage;
try {
  backupNativeStorage = window.localStorage;
  storage = globalThis.PURBackup ? PURBackup.storage(backupNativeStorage) : backupNativeStorage;
  if (globalThis.PURBackup?.isLocalCopy(backupNativeStorage)) {
    document.documentElement.removeAttribute('data-workspace');
    document.documentElement.removeAttribute('data-evidence');
  }
} catch { storage = null; }
const firstStartup = (() => {
  try { return !!storage && ['activeDraft', 'drafts', 'draft', 'legacy'].every(name => storage.getItem(PURStorage.KEYS[name]) === null); }
  catch { return false; }
})();
const sharedNumbering = document.documentElement.hasAttribute('data-workspace');
const offerNumbers = sharedNumbering && globalThis.PURNumbering ? PURNumbering.create({ storage }) : null;
const numberRequests = new Map(), numberErrors = new Map(), numberErrorCodes = new Map();
let numberingReady = false;
const loadOptions = extra => ({ autoNumber: !sharedNumbering, ...extra });
let loaded = PURStorage.load(storage, DEFAULT, today(), loadOptions());
let cloudReady = false;
function workspaceChanged(result) {
  if (!cloudReady || (result && (!result.ok || result.stale || result.warning))) return;
  setEditorStatus('Čeká na odeslání do firemní evidence', 'pending');
  window.purCloud.changed();
}
let state = loaded.state;
let j = state.job;
let r = state.rates;
let startupDraft = firstStartup && !loaded.migrated && !loaded.warning
  ? { id: state.draftMeta.id, content: quoteContent(state) } : null;
let pristineStartupDraft = startupDraft ? { ...startupDraft } : null;
const supplier = () => PUROffers.supplierFor(j, r);
function companyRatesOr(fallback) {
  try { return PURStorage.readSettings(storage, DEFAULT); }
  catch { return copy(fallback); }
}
let settingsRates = companyRatesOr(r);
let companySettingsPending = false;
let localSavePending = false;
const settingsSupplier = () => PUROffers.supplierFor(j, settingsRates);
const ratesForField = key => PURStorage.supplierKeys.includes(key) ? settingsSupplier() : settingsRates;
let editorStatus = { message: 'Koncept uložen v zařízení', state: 'saved' };
let lastJobStatus = null;
function writeSaveStatus(element, message, kind) {
  if (!element) return;
  element.textContent = kind === 'saved' ? '✓ Uloženo' : message;
  element.title = message;
  element.dataset.state = kind;
  element.dataset.fullMessage = message;
  element.setAttribute('aria-label', message);
}
function setNavigationStatus({ message, state: kind = 'saved', context, id = '' }, hidden) {
  const top = $('cloudStatus');
  // The model remains available to the account menu and logout guard even when
  // the current editor or job already presents its own status beside the title.
  top.hidden = hidden;
  writeSaveStatus(top, message, kind);
  top.dataset.context = context;
  top.dataset.recordId = id;
  top.classList.toggle('syncError', kind === 'error' || kind === 'conflict');
  $('uxPerson').classList.toggle('hasWarning', ['error', 'conflict'].includes(kind));
  $('accountStatus').textContent = message;
}
function setEditorStatus(message, kind = 'saved') {
  editorStatus = { message, state: kind };
  writeSaveStatus($('editorSaveState'), message, kind);
  if (!document.body.classList.contains('inOrders'))
    setNavigationStatus({ ...editorStatus, context: 'editor', id: state.draftMeta?.id || '' }, true);
}
function showRecordStatus(detail) {
  lastJobStatus = detail;
  if (!document.body.classList.contains('inOrders')) return;
  const isRecord = Boolean(detail.id);
  setNavigationStatus({ ...detail, message: detail.message || '', context: isRecord ? 'job' : 'register' }, isRecord);
}
window.addEventListener('pur-record-status', event => showRecordStatus(event.detail || {}));
window.addEventListener('pur-editor-active', () => setEditorStatus(editorStatus.message, editorStatus.state));

let refreshContractTemplate;
let previewModel = null;
let previewPrintMissing = [];
let activeWorkspaceTab = 'calculation';
let clientMode = false;
let monthlySavings = false;
let previousTab = 'calculation';
const pricingNames = [...DEFAULT.rates.margins.map(row => row[0]), 'Ruční cena', 'Vlastní marže', 'Cílová cena'];
const routing = PURRouting.createController({
  document, getState: () => state, storage, api: PURMaps,
  mapyConfig: globalThis.PUR_MAPY_CONFIG, location,
  onChange: () => { render(); save(); },
  onOpenSettings: () => { openSettings(); $('mapySettings').open = true; $('mapyApiKey').focus(); },
});

function notify(message, error = false) {
  $('notice').hidden = !message;
  $('notice').textContent = message;
  $('notice').className = 'alert' + (error ? ' error' : '');
}

function showStorageStatus(result) {
  localSavePending = result.ok === false;
  $('saveStatus').textContent = result.warning
    ? (result.ok ? 'Zkontrolujte uložená data' : 'Změny nejsou uložené') : 'Uloženo v prohlížeči';
  $('storageWarning').hidden = !result.warning;
  $('storageMessage').textContent = result.warning;
  $('reloadStored').hidden = !result.stale;
  setEditorStatus(result.warning || (cloudReady ? 'Čeká na odeslání do firemní evidence' : 'Koncept uložen v zařízení'),
    result.warning ? 'error' : cloudReady ? 'pending' : 'saved');
}

function setActiveArea(id) {
  for (const key of ['uxOffer', 'uxOffers', 'orderList', 'purCalendarNav'])
    $(key).setAttribute('aria-current', key === id ? 'page' : 'false');
}

function openPurEditor(onReturn) {
  if(document.getElementById('purEditorDialog')) return;
  const dialog=document.createElement('dialog'); dialog.id='purEditorDialog';
  dialog.setAttribute('aria-label','Kalkulace nabídky');
  const bar=document.createElement('div'); bar.className='purEditorBar';
  const title=document.createElement('strong'); title.textContent='Kalkulace nabídky';
  const button=document.createElement('button'); button.type='button'; button.textContent='Zavřít ×';
  bar.append(title,button); dialog.append(bar);
  const moved=[];
  for(const id of ['workspaceHeader','workspace','settingsOverlay','previewOverlay']) {
    const node=document.getElementById(id); if(!node) continue;
    const marker=document.createComment(id); node.before(marker); moved.push([node,marker]); dialog.append(node);
  }
  document.body.append(dialog);
  const finish=()=>{if(!readyForDraftChange() || !save())return; if(clientMode)setClientMode(false); dialog.close(); for(const [node,marker] of moved)marker.replaceWith(node); dialog.remove(); onReturn();};
  button.onclick=finish; dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
  dialog.showModal();
}

function save(options) {
  if (clientMode) return true;
  const result = loaded.save(state, options);
  if (companySettingsPending && !result.warning)
    result.warning = 'Změny firemních sazeb nejsou uložené. Stáhněte zálohu v Nastavení nebo dokončete uložení sazeb.';
  showStorageStatus(result);
  workspaceChanged(result);
  renderEditorContext();
  return result.ok && !companySettingsPending;
}

function readyForDraftChange() {
  if (!$('saveJob').hasAttribute('aria-busy')) return true;
  const message = 'Právě se dokončuje verze nabídky a její PDF. S otevřením jiné nabídky nebo obnovením stránky počkejte na dokončení.';
  notify(message);
  if (typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('pur-editor-blocked', { detail: { message } }));
  return false;
}

// The editor keeps one working draft separate from immutable customer versions.
function quoteContent(value) {
  return PURStorage.quoteContent(value);
}
function editorRevision() {
  try {
    const records = PURStorage.readArchive(storage);
    const base = records.find(record => record.id === state.draftMeta?.baseQuoteId);
    const series = state.draftMeta?.seriesId;
    const next = Math.max(0, ...records.filter(record => record.seriesId === series).map(record => Number(record.revision) || 1)) + 1;
    return { base, records, next, label: 'V' + String(next).padStart(2, '0') };
  } catch { return { records: [], next: 1, label: 'V01' }; }
}
function renderEditorContext() {
  if (!$('editorCustomer')) return;
  const { base, records, label } = editorRevision();
  const unchanged = base && quoteContent(base.state) === quoteContent(state);
  $('editorCustomer').textContent = String(j.customer || '').trim() || 'Nová nabídka';
  $('editorReference').textContent = [String(j.number || '').trim() || 'Bez čísla nabídky',
    String(j.address || '').trim() || 'Místo realizace doplníte před uložením verze'].join(' · ');
  $('editorStage').textContent = unchanged
    ? 'Koncept odpovídá uložené verzi ' + (PURStorage.revisionLabel?.(base, records) || 'V01')
    : base ? 'Rozpracovaná nová verze ' + label : 'Rozpracovaný koncept · ' + label;
  $('saveJobLabel').textContent = base ? 'Uložit novou verzi' : 'Uložit verzi nabídky';
  $('uxSaveMobile').setAttribute('aria-label', $('saveJobLabel').textContent);
  $('rateSnapshotNote').textContent = base ? 'Zachované sazby původní nabídky. Přepočet je volitelný.' : 'Sazby uložené v tomto konceptu.';
  $('repriceCurrent').disabled = clientMode || $('saveJob').hasAttribute('aria-busy');
  if ($('settingsScopeNotice')) $('settingsScopeNotice').textContent = base
    ? 'Upravujete současné firemní sazby pro nové nabídky. Tento koncept ponechá sazby původní nabídky; změnu převezmete tlačítkem Přepočítat aktuálními sazbami.'
    : 'Upravujete firemní sazby pro nové nabídky. Změny se použijí i v tomto novém konceptu. Uložené verze zůstanou beze změny.';
}
function fixedOfferIssues(calculation) {
  const result = [];
  const add = (message, field, tab = 'customer', kind = '') => result.push({ message, field, tab, kind });
  for (const [key, message] of [['number', 'Doplňte číslo nabídky'], ['customer', 'Doplňte zákazníka'], ['address', 'Doplňte místo realizace']])
    if (!(key === 'number' && sharedNumbering) && !String(j[key] || '').trim()) add(message, key === 'address' ? 'customerWorksite' : 'job_' + key);
  if (sharedNumbering) {
    const series = state.draftMeta?.seriesId, error = numberErrors.get(series);
    if (numberRequests.has(series)) add('Přiděluji číslo nabídky…', 'job_number', 'customer', 'numberPending');
    else if (error && ['OFFER_NUMBER_CONFLICT', 'OFFER_NUMBER_MISMATCH'].includes(numberErrorCodes.get(series)) && draftNumberCanChange())
      add(numberErrorCodes.get(series) === 'OFFER_NUMBER_CONFLICT' ? 'Číslo je obsazené. Přidělit nové číslo' : 'Převzít firemní číslo této nabídky', 'job_number', 'customer', 'numberResolve');
    else if (error || !offerNumbers?.confirmed(series, j.number))
      add(error || (j.number ? 'Potvrdit číslo nabídky ve firmě' : 'Přidělit firemní číslo nabídky'), 'job_number', 'customer', 'numberRetry');
  }
  if (String(j.number || '').trim()) {
    try { PURStorage.assertOfferNumberAvailable(storage, state); }
    catch (error) { add(error.message, 'job_number'); }
  }
  if (!validDate(j.date)) add('Doplňte platné datum nabídky', 'job_date');
  if (!PURStorage.validEmail(PURStorage.customerContact(j).email)) add('Opravit e-mail zákazníka', 'job_customerEmail');
  if (PURCalculator.advancePayment(j, calculation.total)?.error) add('Opravte procento zálohy', 'job_advancePercent');
  if (!Number.isFinite(calculation.vatRate) && !calculation.errors.length) add('Vyberte režim DPH', 'job_vat', 'calculation');
  const profile = supplier();
  if (!j.supplierProfile || !Number.isInteger(profile.valid) || profile.valid < 0 || !String(profile.supplier || '').trim() || !String(profile.ico || '').trim())
    add('Doplňte dodavatele a platnost nabídky', 'rates_supplier', 'settings');
  for (const error of calculation.errors) {
    const inputIssue = calculation.inputErrors?.find(issue => issue.message === error);
    if (inputIssue) {
      add(error, 'job_' + inputIssue.key, 'calculation', 'calculation');
      continue;
    }
    let target = isUrsa() ? 'job_ursaArea' : quoteMode() === 'volume' ? 'job_netVolume' : quoteMode() === 'cycles' ? 'job_cycleCount' : 'job_area';
    let tab = 'calculation';
    if (/Nastavení.*Jeden pracovník/.test(error)) { target = !nonneg(settingsRates.soloWage) ? 'rates_soloWage' : 'rates_soloPpe'; tab = 'settings'; }
    else if (/Nastavení.*URSA/.test(error)) { target = 'rates_ursaBagPrice'; tab = 'settings'; }
    else if (/sazby|parametry pěny|poměr ISO|Limit vzdálenosti/.test(error)) { target = /Limit vzdálenosti/.test(error) ? 'rates_overnightThresholdKm' : 'rates_iso'; tab = 'settings'; }
    else if (/vzdálenost|dojezd|dopravy|trasa Mapy/.test(error)) target = 'job_distance';
    else if (/pracovník|posádka/i.test(error)) target = 'job_crew';
    else if (/Dny v ceně/.test(error)) target = isUrsa() ? 'job_ursaPaidDays' : 'job_paidDays';
    else if (/uzavřená/.test(error)) target = 'job_ursaClosed';
    else if (/sklonu/.test(error)) target = 'job_ursaSlope';
    else if (/hloubku dutiny/.test(error)) target = 'job_ursaDepth';
    else if (/Objemová hmotnost/.test(error)) target = j.ursaMethod === 'cavity' ? 'job_ursaCavityDensity' : 'job_ursaLooseDensity';
    else if (/první vrstvy/.test(error)) target = 'job_first';
    else if (/denní výkon/.test(error)) target = j.construction === PURCalculator.CAVITY ? 'job_cavityPerf' : 'job_manualPerf';
    else if (/cenu|marži|cenová varianta/.test(error)) target = j.strategy === 7 ? (isUrsa() ? 'job_ursaTargetPrice' : 'job_targetPrice')
      : j.strategy === 6 ? 'job_customMargin' : j.strategy === 5 ? (isUrsa() ? 'job_ursaManualPrice' : quoteMode() === 'cycles' ? 'job_manualCyclePrice' : quoteMode() === 'volume' ? 'job_manualVolumePrice' : 'job_manualPrice') : 'job_strategy';
    else if (/cykl/.test(error)) target = 'job_cycleCount';
    else if (/tloušť/.test(error)) target = !isUrsa() && quoteMode() === 'area' && !pos(j.area) ? 'job_area' : isUrsa() ? 'job_ursaLooseMm' : 'job_thick';
    add(error, target, tab, 'calculation');
  }
  return result;
}
function draftNumberCanChange() {
  if (state.draftMeta?.baseQuoteId) return false;
  try { return !PURStorage.readArchive(storage).some(record => record.seriesId === state.draftMeta?.seriesId); }
  catch { return false; }
}
async function ensureSharedNumber({ retry = false, reassign = false } = {}) {
  if (!sharedNumbering || !offerNumbers || !numberingReady || clientMode) return;
  const seriesId = state.draftMeta?.seriesId, draftId = state.draftMeta?.id;
  const beforeNumber = String(j.number || '').trim();
  if (reassign && (!draftNumberCanChange() || !['OFFER_NUMBER_CONFLICT', 'OFFER_NUMBER_MISMATCH'].includes(numberErrorCodes.get(seriesId)))) return;
  if (reassign && !save()) return;
  if (numberRequests.has(seriesId)) return numberRequests.get(seriesId);
  if (!retry && !reassign && (numberErrors.has(seriesId) || offerNumbers.confirmed(seriesId, beforeNumber))) return;
  numberErrors.delete(seriesId); numberErrorCodes.delete(seriesId);
  const operation = (async () => {
    try {
      const result = await offerNumbers.reserve(seriesId, { ...(beforeNumber && !reassign ? { preferredNumber: beforeNumber } : {}), refresh: retry || reassign });
      // A late reply for another concept must never touch the currently open form.
      if (state.draftMeta?.id !== draftId || state.draftMeta?.seriesId !== seriesId || String(j.number || '').trim() !== beforeNumber) return;
      if (reassign && !draftNumberCanChange()) throw Error('Mezitím vznikla vydaná verze nabídky. Její číslo zůstává zachované; zkontrolujte nabídku ve firemní evidenci.');
      if (!beforeNumber || reassign) {
        const before = quoteContent(state);
        j.number = result.number;
        if ($('job_number')) $('job_number').value = j.number;
        if (startupDraft?.id === draftId && startupDraft.content === before) startupDraft.content = quoteContent(state);
        if (pristineStartupDraft?.id === draftId && pristineStartupDraft.content === before) pristineStartupDraft.content = quoteContent(state);
        save();
      }
    } catch (error) {
      if (state.draftMeta?.id === draftId && String(j.number || '').trim() === beforeNumber) {
        numberErrors.set(seriesId, error.message || 'Firemní číslo nabídky se nepodařilo přidělit.');
        numberErrorCodes.set(seriesId, error.code || '');
      }
    } finally {
      numberRequests.delete(seriesId);
      if (state.draftMeta?.id === draftId) render();
    }
  })();
  numberRequests.set(seriesId, operation);
  render();
  return operation;
}
function renderOfferNumber() {
  const control = $('job_number');
  if (!control || !sharedNumbering) return;
  control.readOnly = !!offerNumbers?.confirmed(state.draftMeta?.seriesId, j.number);
  control.placeholder = 'Přidělí firemní evidence';
  control.title = control.readOnly ? 'Firemní číslo zůstává stejné ve všech verzích nabídky.' : 'Číslo přidělí firemní evidence po připojení.';
}
function renderInputErrors(calculation) {
  for (const control of document.querySelectorAll('[data-calculation-invalid]')) {
    control.removeAttribute('data-calculation-invalid');
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-errormessage');
  }
  for (const issue of calculation.inputErrors || []) {
    const control = $('job_' + issue.key);
    if (!control) continue;
    control.setAttribute('data-calculation-invalid', '');
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-errormessage', 'alert');
  }
}
function focusEditorField(id, tab) {
  if (tab === 'settings') openSettings();
  else showWorkspaceTab(tab || 'customer');
  const control = $(id);
  if (!control) return;
  for (let parent = control.parentElement; parent; parent = parent.parentElement)
    if (parent.tagName === 'DETAILS') parent.open = true;
  if (control.id === 'job_strategy') control.querySelector('button')?.focus();
  else control.focus();
  control.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
}
function renderSaveRequirements(issues) {
  const busy = $('saveJob').hasAttribute('aria-busy');
  const seen = new Set();
  const buttons = issues.filter(issue => {
    const key = issue.kind === 'calculation' ? issue.field : issue.message;
    if (seen.has(key)) return false; seen.add(key); return true;
  }).map(issue => {
    const label = document.querySelector('label[for="' + issue.field + '"]')?.textContent.trim();
    const text = issue.kind === 'calculation' ? (label ? 'Opravit zadání: ' + label : 'Zkontrolovat kalkulaci') : issue.message;
    return `<button type="button" class="requirementLink" data-focus-field="${esc(issue.field)}" data-focus-tab="${esc(issue.tab)}"${issue.kind === 'numberRetry' ? ' data-offer-number-retry' : ''}${issue.kind === 'numberResolve' ? ' data-offer-number-resolve' : ''}${issue.kind === 'numberPending' ? ' disabled' : ''}>${esc(text)}</button>`;
  }).join('');
  $('saveRequirements').innerHTML = busy ? '<p>Vytvářím pevnou verzi a PDF…</p>' : issues.length
    ? '<p>Před uložením verze:</p><div class="requirementLinks">' + buttons + '</div>'
    : '<p>Koncept se ukládá průběžně. Uložená verze a její PDF zůstanou neměnné.</p>';
  $('saveJob').setAttribute('aria-describedby', 'saveRequirements');
  $('uxSaveMobile').setAttribute('aria-describedby', 'saveRequirements');
}
document.addEventListener('click', event => {
  const button = event.target.closest?.('[data-focus-field]');
  if (button) {
    focusEditorField(button.dataset.focusField, button.dataset.focusTab);
    if (button.hasAttribute('data-offer-number-resolve')) void ensureSharedNumber({ retry: true, reassign: true });
    if (button.hasAttribute('data-offer-number-retry')) {
      if (numberingReady) void ensureSharedNumber({ retry: true });
      else window.purCloud?.flush().then(() => ensureSharedNumber({ retry: true }));
    }
  }
});
function saveCompanySettings(changedKey) {
  const pinned = !!state.draftMeta?.baseQuoteId;
  if (!pinned) {
    state.rates = r = copy(settingsRates);
    if (changedKey) routing.handleInput('rates', changedKey);
  }
  const result = loaded.save(state, { writeSettings: true, settingsRates });
  companySettingsPending = !result.ok || result.stale;
  showStorageStatus(result);
  if (!result.ok || result.stale || result.warning) {
    visibility();
    render();
    return false;
  }
  workspaceChanged(result);
  visibility();
  render();
  return true;
}
function showEditorDialog(id) {
  const dialog = $(id);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}
function closeEditorDialog(id) {
  const dialog = $(id);
  if (typeof dialog.close === 'function') dialog.close();
  else dialog.removeAttribute('open');
}
function showDrafts() {
  if (clientMode || !save()) return;
  const drafts = PURStorage.listDrafts(storage);
  $('draftList').innerHTML = drafts.length ? drafts.map(draft => {
    const job = draft.state.job;
    const when = new Date(draft.updatedAt).toLocaleString('cs-CZ', { dateStyle: 'short', timeStyle: 'short' });
    return `<button type="button" class="draftEntry" data-draft-id="${esc(draft.id)}"><strong>${esc(job.customer || 'Nová nabídka')}</strong><span>${esc([job.number || 'Bez čísla', job.address].filter(Boolean).join(' · '))}</span><small>${esc(when)}${draft.id === state.draftMeta?.id ? ' · právě otevřený' : ''}</small></button>`;
  }).join('') : '<p>Nemáte žádné rozpracované nabídky.</p>';
  showEditorDialog('draftDialog');
}
let repriceRequest = null;
function previewReprice() {
  if (clientMode || !readyForDraftChange() || !save()) return false;
  let rates;
  try { rates = PURStorage.readSettings(storage, DEFAULT); }
  catch (error) { notify(error.message, true); return false; }
  const before = calculate(j, r), after = calculate(j, rates);
  repriceRequest = { draftId: state.draftMeta?.id, content: quoteContent(state), rates, settings: JSON.stringify(rates) };
  $('repriceComparison').innerHTML = '<div><dt>Nynější cena bez DPH</dt><dd>' + esc(money(before.price)) + '</dd></div>'
    + '<div><dt>Po přepočtu bez DPH</dt><dd>' + esc(after.errors.length ? 'Nelze vypočítat' : money(after.price)) + '</dd></div>'
    + '<div><dt>Rozdíl</dt><dd>' + esc(after.errors.length ? '—' : money(after.price - before.price)) + '</dd></div>';
  $('repriceWarning').textContent = after.errors.length ? after.errors.join(' · ')
    : j.strategy >= 5 ? 'Vlastní cena nebo marže zůstane podle vašeho zadání. Náklady a výsledná marže se přepočítají.'
    : 'Převzetí nových sazeb změní pouze tento koncept.';
  $('applyReprice').disabled = !!after.errors.length;
  showEditorDialog('repriceDialog');
  return true;
}
function applyCurrentRates() {
  if (!repriceRequest) return false;
  let latestRates;
  try { latestRates = PURStorage.readSettings(storage, DEFAULT); }
  catch (error) { $('repriceWarning').textContent = error.message; $('applyReprice').disabled = true; return false; }
  if (repriceRequest.draftId !== state.draftMeta?.id || repriceRequest.content !== quoteContent(state) ||
      repriceRequest.settings !== JSON.stringify(latestRates)) {
    closeEditorDialog('repriceDialog');
    notify('Zadání nebo firemní sazby se mezitím změnily. Zkontrolujte nové porovnání.', true);
    return previewReprice();
  }
  const next = copy(state);
  next.rates = copy(repriceRequest.rates);
  if (!replaceState(next, { requireComplete: true })) return false;
  repriceRequest = null;
  closeEditorDialog('repriceDialog');
  notify('Aktuální sazby převzaty do konceptu. Uložené verze zůstaly beze změny.');
  return true;
}

function metric(label,value,sub='',cls=''){return `<div class="metric ${cls}"><span>${esc(label)}</span><strong>${esc(value)}</strong>${sub?`<small>${esc(sub)}</small>`:''}</div>`}function kv(label,value,cls=''){return `<div class="${cls}"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`}function kpi(label,value){return `<div class="kpi"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`}
const areaLabel = o => (quoteMode() !== 'area' && pos(o.area) ? 'cca ' : '') + unit(o.area ?? (quoteMode() === 'area' ? (isUrsa() ? j.ursaArea : j.area) : NaN), 'm²', 2);
const priceUnit = () => quoteMode() === 'cycles' ? 'cyklus' : quoteMode() === 'volume' ? 'm³' : 'm²';
const displayThickness = value => quoteMode() === 'volume' ? unit(value, 'mm', 3) : thickness(value);
const volumeLabel = value => pos(value) ? preciseNumber.format(value) + ' m³' : 'Objem nezadán';
const quoteQuantityLabel = o => quoteMode() === 'cycles'
  ? (pos(j.cycleCount) ? PUROffers.cycleQuantity(j.cycleCount) : 'Počet cyklů nezadán')
  : quoteMode() === 'volume' ? volumeLabel(j.netVolume) : areaLabel(o);
function render() {
  const o = calculate(j, r);
  renderOfferNumber();
  renderInputErrors(o);
  const payment = PURCalculator.advancePayment(j, o.total);
  $('job_advancePercent').setAttribute('aria-invalid', String(Boolean(payment?.error)));
  $('advanceSummary').textContent = payment?.error || (payment
    ? `Záloha ${money(payment.advance)} · Doplatek ${money(payment.balance)}` : '');
  $('job_volumeArea_help').textContent = pos(o.referenceThickness)
    ? 'Výchozí tloušťka ' + displayThickness(o.referenceThickness) : 'Z objemu a plochy určíme tloušťku.';
  const missingDimensions = dimensionHint();
  const missingDetails = missingPrintDetails(o, Boolean(missingDimensions) || o.ursa && o.errors.length > 0);
  const canCompleteDimensions = o.ursa || (missingDimensions && (j.crew !== 1 || (nonneg(r.soloWage) && nonneg(r.soloPpe))));
  $('clientMode').disabled = !clientMode && Boolean(missingDetails.length || (o.errors.length && !canCompleteDimensions));
  const clientHint = clientMode && o.errors.length ? missingDimensions || clientCalculationHint(o) : '';
  $('clientInputHint').hidden = !clientHint || Boolean(o.technicalValid);
  $('clientInputHint').textContent = clientHint;
  $('cycleArea').textContent = pos(o.area) ? 'Odhad plochy: ' + areaLabel(o) : '';
  $('jobTitle').textContent = 'Výsledky kalkulace';
  $('jobSpec').textContent = o.ursa ? URSA.name : `${quoteQuantityLabel(o)} · ${displayThickness(o.t)} · ${j.layers === 2 ? j.foam + ' + ' + j.second : j.foam}`;
  $('jobMethod').textContent = o.application;
  const messages = [...o.errors, ...o.warnings];
  if (payment?.error) messages.push('Zákazník a nabídka · ' + payment.error);
  $('alert').hidden = !messages.length;
  $('alert').className = 'alert' + ((o.errors.length && !o.missingUrsaRates) || payment?.error ? ' error' : '');
  $('alert').textContent = messages.join('  ·  ');
  $('printBtn').disabled = !!o.errors.length || !!payment?.error || (clientMode && !!missingDetails.length);
  clientPdfRequest = null;
  $('clientPdf').disabled = $('printBtn').disabled || !clientMode;
  $('clientPdfStatus').textContent = '';
  renderClientContact(o);
  $('uxMobileClient').disabled = $('uxClient').disabled = $('clientMode').disabled;
  const fixedIssues = fixedOfferIssues(o);
  $('uxSaveMobile').disabled = $('saveJob').disabled = clientMode || $('saveJob').hasAttribute('aria-busy') || !!fixedIssues.length;
  renderSaveRequirements(fixedIssues);
  const emailControl = $('job_customerEmail'), emailError = $('customerEmailError');
  const invalidEmail = fixedIssues.some(issue => issue.field === 'job_customerEmail');
  if (emailControl) {
    if (invalidEmail) {
      emailControl.setAttribute('aria-invalid', 'true');
      emailControl.setAttribute('aria-errormessage', 'customerEmailError');
    } else {
      emailControl.removeAttribute('aria-invalid');
      emailControl.removeAttribute('aria-errormessage');
    }
    emailControl.setCustomValidity?.(invalidEmail ? 'Zadejte e-mail ve tvaru jmeno@firma.cz.' : '');
  }
  if (emailError) emailError.hidden = !invalidEmail;
  $('hero').innerHTML = metric('Cena bez DPH', money(o.price), '', 'main')
    + metric('Základní cena / ' + priceUnit(), money(o.baseUnitPrice), 'bez DPH a příplatku')
    + metric('Cena celkem', money(o.total), j.vat)
    + metric('Zisk zakázky (marže)', money(o.contribution), pct(o.margin), o.contribution < 0 ? 'bad' : '');
  $('material').innerHTML = o.ursa ? '' : kv('Čistý objem', unit(o.volume, 'm³', 2)) + kv('Objem nástřiku', unit(o.spray, 'm³', 2))
    + kv('Přepočet ceny bez DPH na čistý m³', money(o.price / o.volume))
    + kv('Ekvivalent setů po 470 kg', nf(o.kg / 470, 2))
    + kv('Spotřeba celkem', unit(o.kg, 'kg', 1), 'total') + kv('ISO', unit(o.iso, 'kg', 1)) + kv('Polyol', unit(o.poly, 'kg', 1))
    + kv('Sudy ISO', unit(o.isoDrums, 'ks'))
    + Object.entries(o.polyDrums || {}).map(([key, value]) => kv('Sudy ' + key.split(' ')[0], unit(value, 'ks'))).join('')
    + kv('Nástřiky (min.)', unit(o.passes, '×')) + kv('Tepelný odpor izolace', unit(o.R, 'm²K/W', 2));
  $('work').innerHTML = kpi('Denní výkon', unit(o.perf, 'm²/den', 1)) + kpi('Dny zahrnuté do ceny', workDays(o.days))
    + kpi('Normová doba', workDays(o.normDays, 2)) + kpi('Pracovníci', nf(j.crew));
  $('workExtra').innerHTML = o.ursa ? '' : kv('Doprava', unit(o.km, 'km')) + kv('Práce v ceně', unit(o.hours, 'h', 2))
    + kv('Fólie / páska', `${unit(o.foil, 'm²', 1)} / ${unit(o.tape, 'bm', 1)}`) + kv('Pytle odpadu', unit(o.bags, 'ks'));
  renderRealization(o);
  renderLogistics(o);
  routing.render();
  const costRows = (o.costItems || []).map(([name, amount]) => {
    const label = name === 'Posádka' ? 'Práce posádky · ' + unit(o.hours, 'h', 2)
      : name === 'Stroj a OOPP' ? name + ' · ' + workDays(o.days) : name;
    return kv(label, money(amount));
  }).join('');
  $('costs').innerHTML = costRows
    + kv('Zahrnuté náklady', money(o.cost), 'total') + kv('Provize z ceny', money(o.commission)) + kv('Zisk zakázky', money(o.contribution), 'total');
  renderCompanyOverview(o, costRows);
  $('cycles').innerHTML = kpi('Celkem', nf(o.cycles)) + kpi('Normový den', nf(o.cyclesDay));
  $('cycleMethod').textContent = o.cycleMethod || '';
  $('strategies').innerHTML = pricingNames.map((name, i) =>
    i > 4 && j.strategy !== i + 1 ? '' :
    `<div class="strategy ${j.strategy === i + 1 ? 'active' : ''}"><span>${esc(name)}</span><strong>${money(o.prices?.[i])}</strong><small>${money(o.strategyPrices?.[i]?.baseUnitPrice)}/${priceUnit()}${o.surcharge ? ' + příplatek' : ''}</small></div>`
  ).join('');
  $('marginSummary').textContent = j.strategy >= 5 && !o.errors.length
    ? 'Zisk zakázky ' + money(o.contribution) + ' · marže ' + pct(o.margin) : '';
  for (const button of $('job_strategy').querySelectorAll('button')) {
    const key = Number(button.dataset.preset);
    button.setAttribute('aria-pressed', String(j.strategy === key));
    if (key <= 4) button.querySelector('span').textContent = nf(r.margins[key - 1][1], 2) + ' %';
  }
  renderComparison(o);
  renderUrsaFacts(o);
  renderEnergy(o);
  renderMobileSummary(o);
  renderEditorContext();
  return o;
}

function renderUrsaOverview(o, days) {
  const valid = o.technicalValid;
  const packs = valid ? nf(o.packCount) + ' × 16,6 kg' : '—';
  const pallets = valid ? Math.floor(o.packCount / URSA.pallet) : 0;
  const rest = valid ? o.packCount % URSA.pallet : 0;
  $('dispatchRows').innerHTML = kv('Objem při foukání', unit(o.volume, 'm³', 3))
    + kv('Spotřeba izolace', unit(o.kg, 'kg', 2))
    + kv('K expedici', unit(o.deliveredKg, 'kg', 2))
    + kv('Dny v ceně / nocleh', days)
    + kv('Celé pytle', packs, 'headline');
  $('materialBreakdown').innerHTML = kv('Objemová hmotnost', unit(o.density, 'kg/m³', 2))
    + kv('Minimum dle tabulky', unit(o.packMinimum, 'ks'))
    + kv('Plné palety XS / volné pytle', valid ? nf(pallets) + ' / ' + nf(rest) : '—')
    + kv('Výkon posádky', unit(o.volumePerf, 'm³/den', 2))
    + kv('Normová doba', workDays(o.normDays, 2));
  $('dispatchNote').textContent = 'Počítáme vyšší z minimálního počtu pytlů URSA a počtu potřebného na zadanou hmotnost. Paleta XS obsahuje 26 pytlů.';
}

function renderUrsaFacts(o) {
  if (!o.ursa) return;
  const valid = o.technicalValid;
  const depth = o.cavity ? 'Celá dutina' : 'Po sesednutí ' + displayThickness(o.finalMm);
  const rating = 'R = ' + nf(o.R, 2) + ' m²·K/W';
  $('ursaSpec').textContent = valid ? [URSA.name, depth, rating].join(' · ') : URSA.name;
  $('editUrsaRates').textContent = o.missingUrsaRates ? 'Doplnit sazby URSA' : 'Sazby URSA';
  if (!clientMode || !valid) return;
  $('priceSummary').insertAdjacentHTML('beforeend', '<dl class="quoteBreakdown ursaFacts">'
    + '<div><dt>' + (o.cavity ? 'Hloubka dutiny' : 'Po sesednutí') + '</dt><dd>' + displayThickness(o.finalMm) + '</dd></div>'
    + '<div><dt>Tepelný odpor R</dt><dd>' + unit(o.R, 'm²·K/W', 2) + '</dd></div>'
    + '<div><dt>Objem izolace</dt><dd>' + unit(o.volume, 'm³', 2) + '</dd></div>'
    + '<div><dt>Spotřeba izolace</dt><dd>' + unit(o.kg, 'kg', 1) + '</dd></div></dl>');
}

function renderCompanyOverview(o, costRows) {
  const cycles = quoteMode() === 'cycles';
  const volume = quoteMode() === 'volume';
  const price = o.errors.length ? NaN : o.price;
  const label = o.surcharge || o.adjustment ? 'Celkem za ' : 'Cena za ';
  const perArea = kv(volume ? 'Orientačně za m²' : label + 'm²', money(o.effectivePerM));
  const perVolume = kv(cycles ? 'Orientačně za m³' : label + 'čistý m³', money(price / o.volume));
  const perCycle = kv(label + 'cyklus', money(price / o.cycles));
  const result = Number.isFinite(price) ? money(o.contribution) + ' · ' + pct(o.margin) : '—';
  $('economyRows').innerHTML = (cycles ? perCycle + perVolume : volume ? perVolume + perArea : perArea + perVolume)
    + kv('Interní náklady', money(o.cost))
    + kv('Provize z ceny', money(o.commission))
    + kv('Zisk zakázky (marže)', result, o.contribution < 0 ? 'headline loss' : 'headline');
  $('costBreakdown').innerHTML = costRows || kv('Náklady', '—');
  $('unitPriceNote').textContent = 'Přepočet na jednotku zahrnuje i případný příplatek a dorovnání ceny.'
    + (cycles ? ' Účtuje se počet cyklů. Objem je orientační.' : '');

  const inputsKnown = pos(o.kg);
  const quantity = inputsKnown ? nf(o.iso, 1) + ' / ' + unit(o.poly, 'kg', 1) : '—';
  const days = Number.isFinite(o.days) ? workDays(o.days) + ' / ' + nightCount(o.nights) : '—';
  $('dispatchMachine').textContent = o.ursa ? 'URSA' : 'Graco E-30i';
  if (o.ursa) return renderUrsaOverview(o, days);
  const cycleCount = cycles ? (pos(j.cycleCount) ? preciseNumber.format(j.cycleCount) : '—') : nf(o.cycles);
  $('dispatchRows').innerHTML = kv('Objem s přídavkem', unit(o.spray * (1 + j.extra / 100), 'm³', 2))
    + kv('ISO / polyol', quantity)
    + kv('Sety po 470 kg', nf(o.kg / 470, 2))
    + kv('Dny v ceně / nocleh', days)
    + kv(cycles ? 'Zadané cykly Graco' : 'Odhad cyklů Graco', cycleCount, 'headline');
  $('materialBreakdown').innerHTML = kv('Čistý objem', unit(o.volume, 'm³', 2))
    + kv('Přesah pro ořez', unit(o.over, 'mm', 2))
    + kv('Objem nástřiku', unit(o.spray, 'm³', 2))
    + kv('Procesní přídavek', unit(j.extra, '%', 2))
    + kv('Spotřeba celkem', unit(o.kg, 'kg', 2))
    + kv('Normová doba', workDays(o.normDays, 2))
    + kv('Cykly za normový den', nf(o.cyclesDay));
  let method = '';
  if (cycles) method = 'Počet cyklů je zadaný. Plocha a objem jsou orientační.';
  else if (pos(o.cycles)) {
    const rate = o.layers.every(layer => layer.byVol) ? unit(r.cycleL, 'l/cyklus', 6)
      : o.layers.every(layer => !layer.byVol) ? unit(r.cycleKg, 'kg/cyklus', 9) : '';
    method = o.cycleMethod + (rate ? ' při ' + rate : '') + '.';
  }
  $('dispatchNote').textContent = (method ? method + ' ' : '') +
    'Procesní přídavek se počítá z objemu nástřiku včetně přesahu pro ořez. Počet setů vychází z celkové hmotnosti.';
}

function renderClientContact(o) {
  const profile = supplier();
  const email = String(profile.email || '').trim();
  const phone = String(profile.phone || '').trim();
  const hasEmail = /^[^@\s?&#,;]+@[^@\s?&#,;]+\.[a-z]{2,}$/i.test(email);
  const hasPhone = /^\+?[\d ()-]+$/.test(phone) && phone.replace(/\D/g, '').length >= 6;
  $('clientContact').hidden = !clientMode || !(hasEmail || hasPhone);
  if ($('clientContact').hidden) return;
  $('contactName').textContent = profile.supplier;
  $('contactPhone').hidden = !hasPhone;
  $('contactPhone').textContent = hasPhone ? phone : '';
  $('contactPhone').href = hasPhone ? 'tel:' + phone.replace(/[^\d+]/g, '') : '';
  $('contactEmail').hidden = !hasEmail;
  // Only public job specifications belong in the draft. The user sends it in their mail app.
  const spec = o.errors.length && !o.technicalValid ? '' : '\n' + [o.construction || j.construction, quoteQuantityLabel(o),
    (o.layers ?? []).map(layer => layer.name).join(' + '), displayThickness(o.t)].join(' · ');
  const insulation = o.ursa ? 'foukanou izolací URSA' : 'PUR pěnou';
  const message = 'Dobrý den,\n\nmám zájem o zateplení ' + insulation + '.' + spec +
    '\n\nProsím o upřesnění ceny a možného termínu realizace.\n\nDěkuji.';
  $('contactEmail').href = hasEmail ? 'mailto:' + email + '?subject=' + encodeURIComponent(o.ursa ? 'Poptávka foukané izolace URSA' : 'Poptávka izolace PUR pěnou')
    + '&body=' + encodeURIComponent(message) : '';
}

function renderEnergy(o) {
  const estimate = clientMode && o.errors.length && !o.technicalValid ? null : PURCalculator.compareInsulation(o, j.heatingPrice, j.supportAmount);
  $('energyThickness').textContent = estimate ? (o.ursa ? 'URSA ' : 'PUR ') + displayThickness(o.t) : '';
  $('energyMethod').textContent = o.ursa
    ? 'Používáme deklarovaný tepelný odpor URSA pro celou dutinu nebo vrstvu po sesednutí. Výchozí U je 1,4 W/(m²·K), roční přepočet 85 kWh na W/K. Srovnání s PUR S500 je pouze tepelné.'
    : initialEnergyMethod;
  $('woolChart').innerHTML = '';
  if (!estimate) {
    $('energyResults').textContent = 'Pro odhad je třeba platná kalkulace a tepelná vodivost všech vrstev.';
    return;
  }
  const bars = PURCalculator.insulationBars(o, estimate);
  const maximum = Math.max(...bars.map(([, mm]) => mm));
  const bar = (label, mm) => `<div class="thicknessBar"><span>${label}</span><strong>${displayThickness(mm)}</strong>` +
    `<div aria-hidden="true"><i style="width:${100 * mm / maximum}%"></i></div></div>`;
  $('woolChart').innerHTML = '<div class="chartTitle">Tloušťka při stejném tepelném odporu</div>' +
    bars.map(([label, mm]) => bar(label, mm)).join('');
  if (clientMode) {
    const divisor = monthlySavings ? 12 : 1;
    const period = monthlySavings ? 'měsíc' : 'rok';
    const energy = unit(estimate.energy / divisor, 'kWh');
    const hasPrice = Number.isFinite(estimate.savings);
    const years = estimate.years;
    const months = Number.isFinite(years) ? Math.round(years * 12) : null;
    const yearLabel = new Intl.PluralRules('cs-CZ').select(Number(years?.toFixed(1)));
    const monthLabel = new Intl.PluralRules('cs-CZ').select(months);
    const payback = years > 0 && years < 1 / 12 ? 'Do měsíce'
      : Number.isFinite(years) ? unit(years, ({ one: 'rok', few: 'roky', many: 'roku', other: 'let' })[yearLabel], 1) : '—';
    const note = estimate.invalidSupport ? 'Zkontrolujte výši dotace.'
      : months > 0 && years >= 1 / 12 ? '≈ ' + unit(months, ({ one: 'měsíc', few: 'měsíce', other: 'měsíců' })[monthLabel])
      : !hasPrice ? 'Zadejte cenu tepla' : '';
    $('energyResults').innerHTML = metric(monthlySavings ? 'Průměr za měsíc' : 'Úspora za rok',
      hasPrice ? money(estimate.savings / divisor, 0) : energy, hasPrice ? energy + ' za ' + period : 'Úspora energie')
      + metric('Návratnost', payback, note);
    return;
  }
  $('energyResults').innerHTML = metric('Úspora za rok', money(estimate.savings, 0),
    pos(j.heatingPrice) ? unit(estimate.energy, 'kWh') + ' za rok' : unit(estimate.energy, 'kWh') + ' · zadejte cenu tepla')
    + metric('Návratnost (roky)', nf(estimate.years, 1),
      o.missingSoloRates || o.missingUrsaRates ? 'Po doplnění sazeb' : estimate.invalidSupport ? 'Dotace musí být mezi nulou a celkovou cenou.' : '');
}

function setSavingsPeriod(monthly) {
  monthlySavings = monthly;
  $('yearly').setAttribute('aria-pressed', String(!monthly));
  $('monthly').setAttribute('aria-pressed', String(monthly));
  renderEnergy(calculate(j, r));
}
$('yearly').onclick = () => setSavingsPeriod(false);
$('monthly').onclick = () => setSavingsPeriod(true);

function dimensionHint() {
  if (isUrsa()) return pos(j.ursaArea) ? '' : 'Zadejte čistou izolovanou plochu v m².';
  if (j.quantityMode === 'volume') {
    return pos(j.netVolume) && pos(j.volumeArea) ? '' : 'Zadejte čistý objem a orientační plochu. Tloušťku dopočítáme.';
  }
  if (j.quantityMode === 'area' && !pos(j.area)) return 'Zadejte plochu v m².';
  if (j.quantityMode === 'cycles' && !pos(j.cycleCount)) return 'Zadejte počet cyklů.';
  return pos(j.thick) ? '' : 'Zadejte tloušťku izolace v mm.';
}

function clientCalculationHint(o) {
  if (o.ursa) return o.technicalValid ? 'Pro tuto skladbu připravíme cenu na vyžádání.' : o.errors[0];
  if (j.construction === PURCalculator.CAVITY && !pos(j.cavityPerf)) {
    return 'Výplň dutin vyžaduje individuální posouzení. Zvolte jinou konstrukci nebo požádejte o nacenění.';
  }
  if (j.performance === 'Norma OTZ' && j.construction !== PURCalculator.CAVITY && (o.t < 100 || o.t > 350)) {
    return 'Pro tuto tloušťku je potřeba individuální nabídka. Pro automatický výpočet vyberte 100 až 350 mm.';
  }
  return 'Pro tuto kombinaci není automatická cena dostupná. Upravte zadání nebo požádejte o individuální nabídku.';
}

function renderMobileSummary(o) {
  const valid = !o.errors.length;
  $('mobilePrice').textContent = valid ? money(o.price) : '—';
  $('mobileQuote').dataset.state = valid ? 'ready' : 'error';
  if (o.missingUrsaRates) {
    $('mobileSummaryLink').setAttribute('href', clientMode ? '#resultSummary' : '#editUrsaRates');
    updateMobileLinkLabel();
    return;
  }
  const missingRates = !clientMode && o.missingSoloRates;
  $('mobileSummaryLink').setAttribute('href', clientMode && o.technicalValid ? '#resultSummary' : missingRates ? '#editSoloRates' : valid ? '#resultSummary' : clientMode ? '#clientInputHint' : '#alert');
  updateMobileLinkLabel();
}

function updateMobileLinkLabel() {
  const link = $('mobileSummaryLink');
  const target = link.getAttribute('href');
  link.textContent = target === '#editSoloRates' || target === '#editUrsaRates' ? 'Doplnit sazby'
    : target !== '#resultSummary' ? 'Chyba zadání'
    : $('workSummary').hidden ? 'Nabídka' : 'Cena a čas';
}

function renderRealization(o) {
  const valid = !o.errors.length || o.missingSoloRates || (o.missingUrsaRates && pos(o.normDays));
  const value = key => valid ? o[key] : NaN;
  $('realizationMetrics').innerHTML = metric('Normový čas', unit(value('normHours'), 'h', 1),
    valid ? `${workDays(o.normDays, 2)} při ${nf(r.hours, 2)} h/den` : 'Doplňte platné zadání')
    + metric('Rezervace posádky', workDays(value('reserve')),
      valid ? 'Výkon ' + (o.ursa ? unit(o.volumePerf, 'm³/den', 2) : unit(o.perf, 'm²/den', 1)) : '');
  $(o.ursa ? 'job_ursaPaidDays' : 'job_paidDays').placeholder = valid ? `Auto: ${nf(o.reserve)}` : 'Auto';
  const legacy = !o.ursa && j.laborMode === 'days';
  $('legacyLabor').hidden = !legacy;
  const dailyItems = legacy ? 'Včetně práce' : o.logisticsMode === 'manual' ? 'Stroj a OOPP'
    : o.logisticsMode === 'overnight' ? 'Stroj, OOPP a nocleh' : 'Stroj, OOPP a cesty';
  $(o.ursa ? 'job_ursaPaidDays_help' : 'job_paidDays_help').textContent = valid ? dailyItems : 'Prázdné pole = automaticky';
  if (!clientMode) {
    const rate = nonneg(o.hourlyWage) ? ' (' + money(o.hourlyWage) + '/h)' : '';
    $('laborExplanation').textContent = legacy ? 'Práce se počítá za celé dny podle pole „Dny v ceně“.'
      : 'Práci počítáme podle nezaokrouhleného normového času. Hodinová sazba' + rate
        + ' je denní sazba posádky dělená délkou pracovního dne.';
  }
  $('soloSummary').hidden = o.ursa || j.crew !== 1;
  if (o.ursa || j.crew !== 1) return;
  const manual = j.construction === PURCalculator.CAVITY || j.performance === 'Ruční výkon';
  $('soloPerformance').textContent = manual ? 'Ruční výkon' : PURCalculator.SOLO_PERCENT + ' % výkonu dvojice';
  $('editSoloRates').textContent = nonneg(r.soloWage) && nonneg(r.soloPpe) ? 'Sazby pro jednoho' : 'Doplnit sazby';
}

const nightCount = nights => nights === 0 ? 'bez noclehu'
  : unit(nights, nights === 1 ? 'noc' : nights < 5 ? 'noci' : 'nocí');

function renderLogistics(o) {
  const valid = !o.errors.length || o.missingSoloRates || (o.missingUrsaRates && pos(o.normDays));
  const mode = o.logisticsMode === 'manual' ? 'Ruční doprava'
    : o.logisticsMode === 'commute' ? 'Denní dojezd' : o.nights > 0 ? 'S noclehem' : 'Jednodenní dojezd';
  const nights = o.nights === 0 ? 'Bez noclehu' : nightCount(o.nights);
  const item = (label, value, detail = '') => `<div class="logisticsMetric"><span>${esc(label)}</span><strong>${esc(value)}</strong>${detail ? `<small>${esc(detail)}</small>` : ''}</div>`;
  $('logisticsSummary').innerHTML = valid
    ? item('Režim', mode) + item('Zpáteční cesty', nf(o.trips) + '×', unit(o.km, 'km celkem', 3)) + item('Nocleh', nights)
    : item('Režim', '—') + item('Zpáteční cesty', '—') + item('Nocleh', '—');
  $('logisticsSummary').dataset.mode = valid ? o.logisticsMode : 'pending';
  $('enableAutoLogistics').hidden = j.logisticsMode !== 'manual';
}

function strategyDescription() {
  if (j.strategy === 7) return 'Zadaná cena zahrnuje i případný příplatek. Rozdíl po zaokrouhlení jednotkové ceny se uvádí zvlášť.';
  if (j.strategy === 6) return 'Vlastní marže platí pouze pro tuto zakázku. Provize se počítá z prodejní ceny.';
  if (j.strategy === 5) return 'Ruční cena za ' + priceUnit() + ' se použije jako základ. Příplatek se přičte zvlášť; kalkulačka dál hlídá náklady a výslednou marži.';
  const descriptions = [
    'Akce používá marži pro cenově citlivou zakázku.',
    'B2C používá marži pro běžnou nabídku zákazníkovi.',
    'B2B používá marži pro obchodní spolupráci.',
    'Rámcová sazba vychází z marže pro rámcovou spolupráci.',
  ];
  return (descriptions[j.strategy - 1] || '') + ` Cílová marže: ${nf(r.margins[j.strategy - 1]?.[1], 2)} %. Provize je zahrnutá ve výpočtu.`;
}

const selectable = variant => variant?.available || variant?.calculation.technicalValid || (!clientMode && variant?.calculation.missingSoloRates);

function renderComparison(o) {
  const caption = clientMode && o.ursa ? URSA.name : clientMode ? (o.layers ?? []).map(layer => layer.name).join(' + ') : pricingNames[j.strategy - 1] || '';
  const heading = clientMode
    ? `<h1>Vaše nabídka <span>${displayThickness(o.t)}</span></h1><span>${quoteQuantityLabel(o)} · ${esc(caption)}</span><span>${esc(o.construction || j.construction)}</span>`
    : `<h2>${o.ursa ? 'URSA' : 'Nabídka'} · ${displayThickness(o.t)}</h2><span>${quoteQuantityLabel(o)} · ${esc(caption)}</span>`;
  const totalLabel = clientMode && o.vatRate > 0 ? 'Celkem s DPH' : 'Celkem';
  $('priceSummary').innerHTML = `<div class="quoteHeading">${heading}</div>`
    + `<div class="quotePrice"><span>Cena bez DPH</span><strong>${money(o.price)}</strong></div>`
    + `<dl class="quoteBreakdown"><div><dt>Základní cena / ${priceUnit()}</dt><dd>${money(o.baseUnitPrice)}</dd></div>`
    + (o.adjustment ? `<div><dt>Dorovnání ceny</dt><dd>${money(o.adjustment)}</dd></div>` : '')
    + (o.surcharge > 0 ? `<div><dt>Příplatek</dt><dd>${money(o.surcharge)}</dd></div>` : '')
    + `<div class="quoteTotal"><dt>${totalLabel} <small>${esc(j.vat)}</small></dt><dd>${money(o.total)}</dd></div></dl>`;
  if (o.ursa && o.errors.length) {
    $('priceSummary').innerHTML = '<div class="quoteHeading">' + heading + '</div><div class="quotePending">'
      + (o.technicalValid ? (clientMode ? 'Cena na vyžádání' : o.missingUrsaRates ? 'Doplňte sazby URSA' : 'Zkontrolujte zadání') : 'Doplňte rozměry a typ izolace') + '</div>';
  }
  if (!clientMode) $('strategyExplanation').textContent = strategyDescription();
  $('comparisonBasis').textContent = !clientMode && o.missingSoloRates ? 'Odhad práce' : 'Ceny bez DPH';
  $('comparisonNote').textContent = 'R je tepelný odpor izolace v m²·K/W. ' +
    (!clientMode && o.missingSoloRates ? 'Ceny se zobrazí po doplnění sazeb.' : 'Rozdíl ceny je proti vybrané variantě.')
    + (j.quantityMode === 'cycles' ? ' Počet cyklů zůstává stejný, plocha je orientační.' : '')
    + (j.quantityMode === 'volume' ? ' Čistý objem zůstává stejný, plocha je orientační.' : '')
    + (!clientMode && j.strategy >= 5 && j.strategy !== 6 ? ' Zadaná cena platí pro všechny varianty.' : '');
  if (o.ursa) {
    $('comparisonBasis').textContent = o.errors.length ? (clientMode ? '' : 'Spotřeba') : 'Ceny bez DPH';
    $('comparisonNote').textContent = (o.cavity ? 'Dutina se vyplňuje v celé hloubce. Hloubku změňte v zadání.' :
      'Vybíráte montážní tloušťku. Tepelný odpor R odpovídá vrstvě po sesednutí.') + ' R je v m²·K/W.';
  }
  $('comparisonLabel').textContent = o.ursa && o.cavity ? 'Výplň dutiny'
    : clientMode ? (o.ursa && o.errors.length ? 'Tloušťky a spotřeba' : 'Tloušťky a ceny') : 'Tloušťky izolace';
  if (o.ursa && !o.technicalValid) {
    $('comparisonBasis').textContent = '';
    $('variantCards').innerHTML = '<div class="ursaInvalid">Pro výpočet spotřeby zkontrolujte rozměry a způsob foukání.</div>';
    return;
  }
  if (o.ursa && o.cavity) {
    $('comparisonBasis').textContent = 'URSA PUREFLOC';
    $('variantCards').innerHTML = '<div class="cavitySpec">'
      + '<div class="cavityDepth"><span>' + esc(o.construction) + '</span><strong>' + displayThickness(o.t) + '</strong></div>'
      + kv('Čistá plocha', unit(o.area, 'm²', 2))
      + kv('Potřebný objem', unit(o.volume, 'm³', 3))
      + kv('Objemová hmotnost', unit(o.density, 'kg/m³', 2))
      + kv('Spotřeba na m²', unit(o.kg / o.area, 'kg/m²', 2))
      + kv('Hmotnost izolace', unit(o.kg, 'kg', 2))
      + kv('Celé pytle', nf(o.packCount) + ' × 16,6 kg')
      + kv('Tepelný odpor R', unit(o.R, 'm²·K/W', 2), 'cavityRating') + '</div>';
    return;
  }
  const variants = compareVariants(j, r);
  if (!o.ursa) for (const option of $('job_thickVariant').options) {
    option.disabled = !variants.some(variant => variant.key === option.value && selectable(variant));
  }
  $('variantCards').innerHTML = variants.map(variant => {
    const calculation = variant.calculation;
    const difference = !variant.selected && Number.isFinite(variant.difference)
      ? (variant.difference > 0 ? '+' : '') + money(variant.difference) : '';
    const label = displayThickness(variant.thickness);
    const enabled = selectable(variant);
    const action = !enabled ? 'Nelze' : variant.selected ? 'Vybráno' : 'Zvolit';
    const technical = calculation.technicalValid && !variant.available;
    const amount = technical ? unit(calculation.kg, 'kg', 1) : calculation.missingSoloRates ? unit(calculation.normHours, 'h', 1) : money(calculation.price);
    const detail = technical ? nf(calculation.packCount) + ' × 16,6 kg' : calculation.missingSoloRates ? workDays(calculation.reserve) : money(calculation.total)
      + (clientMode && calculation.vatRate > 0 ? ' s DPH' : ' celkem');
    const extra = o.ursa && !o.cavity ? '<small>Po sesednutí ' + displayThickness(calculation.finalMm) + '</small>'
      : quoteMode() === 'area' ? '' : '<small>' + areaLabel(calculation) + '</small>';
    return `<article class="variantCard ${variant.selected ? 'selected' : ''} ${enabled ? '' : 'unavailable'}">`
      + `<div class="variantHeading"><h3>${label}</h3>${enabled ? '<small>R = ' + nf(calculation.R, 2) + '</small>' + extra : ''}</div>`
      + (enabled
        ? `<div class="variantAmount"><strong class="variantPrice">${amount}</strong><small>${detail}</small></div>`
        : `<span class="variantReason">${clientMode ? 'Nedostupná varianta' : esc(calculation.errors.join(' '))}</span>`)
      + `<div class="variantAction"><button class="btn ${variant.selected ? 'primary' : ''}" type="button" data-variant="${esc(variant.key)}" ${!enabled || variant.selected ? 'disabled' : ''}>${action}<span class="actionThickness"> ${label}</span></button>`
      + (difference ? `<small class="variantDifference">${esc(difference)}</small>` : '') + '</div></article>';
  }).join('');
}

const choice = rows => rows.map(row => Array.isArray(row) ? row[0] : row);
const field = (key, label, type = 'number', options = {}) => ({ key, label, type, ...options });
const num = (key, label, options) => field(key, label, 'number', options);
const txt = (key, label, options) => field(key, label, 'text', options);
const sel = (key, label, options, extra) => field(key, label, 'select', { options, ...extra });

function formField(f, scope = 'job') {
  const value = (scope === 'job' ? j : ratesForField(f.key))[f.key];
  const id = scope + '_' + f.key;
  const attributes = `id="${id}" data-scope="${scope}" data-key="${f.key}"${f.note ? ` aria-describedby="${id}_help"` : ''}${f.autocomplete ? ` autocomplete="${esc(f.autocomplete)}"` : ''}`;
  let control;
  if (f.type === 'select') {
    const knownValue = f.options.some(item => String(Array.isArray(item) ? item[0] : item) === String(value));
    control = `<select ${attributes} ${f.numeric ? 'data-num="1"' : ''}>${knownValue ? '' : '<option value="" disabled selected>Vyberte hodnotu</option>'}${f.options.map(item => {
      const [v, label] = Array.isArray(item) ? item : [item, item];
      return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('')}</select>`;
  } else if (f.type === 'textarea') {
    control = `<textarea ${attributes} rows="4">${esc(value)}</textarea>`;
  } else if (f.type === 'checkbox') {
    control = `<input ${attributes} type="checkbox" ${value ? 'checked' : ''}>`;
  } else {
    control = `<input ${attributes} type="${f.type}" ${f.type === 'number' ? `step="${f.step ?? 'any'}" min="${f.min ?? 0}"${f.max !== undefined ? ` max="${f.max}"` : ''} inputmode="decimal"` : ''} ${f.required ? 'required' : ''} value="${esc(value)}" placeholder="${esc(f.placeholder || '')}">`;
  }
  return `<div class="field ${f.wide ? 'span' + f.wide : ''} ${f.type === 'checkbox' ? 'checkfield' : ''}" id="wrap_${id}"><label for="${id}">${esc(f.label)}</label>${control}${f.note ? `<small id="${id}_help" class="fieldHelp">${esc(f.note)}</small>` : ''}</div>`;
}

function section(name, fields, collapse = false, scope = 'job', className = '') {
  const body = `<div class="fields">${fields.map(f => formField(f, scope)).join('')}</div>`;
  return collapse
    ? `<details class="section ${esc(className)}"><summary>${esc(name)}</summary>${body}</details>`
    : `<section class="section ${esc(className)}"><h3>${esc(name)}</h3>${body}</section>`;
}

function table(name, headers, rows, keys, options = {}) {
  return `<details class="section"><summary>${esc(name)}</summary><div class="settingsTable"><table><thead><tr>${headers.map(header => `<th>${esc(header)}</th>`).join('')}</tr></thead><tbody>${rows.map((row, i) => `<tr>${keys.map((key, column) => {
    if (options.readonly?.includes(key)) return `<td>${esc(row[key])}</td>`;
    return `<td><input aria-label="${esc(headers[column] + ' ' + (row.name || row[0]))}" type="number" step="any" min="0" data-scope="table" data-table="${options.table}" data-row="${i}" data-col="${key}" value="${esc(row[key])}" ${options.table === 'foams' && i === 1 && key === 'ratio' ? 'readonly' : ''}></td>`;
  }).join('')}</tr>`).join('')}</tbody></table></div></details>`;
}

const { URSA } = PURCalculator;
const isUrsa = () => j.technology === 'ursa';
const quoteMode = () => isUrsa() ? 'area' : j.quantityMode;
const techSwitch = $('technology');
const purInputs = ['quantityMode', 'area', 'cycleCount', 'netVolume', 'volumeArea', 'thick', 'foam',
  'method', 'construction', 'cavityPerf', 'condition', 'cover', 'finish'];
const ursaInputs = [
  sel('ursaMethod', 'Způsob foukání', [['loose', 'Volné foukání'], ['cavity', 'Uzavřená dutina']]),
  sel('ursaLooseSite', 'Konstrukce', URSA.loose.sites),
  sel('ursaCavitySite', 'Konstrukce', URSA.cavity.sites),
  num('ursaArea', 'Čistá plocha (m²)', { required: true, placeholder: 'Bez dřevěných prvků' }),
  sel('ursaLooseMm', 'Montážní vrstva (mm)', URSA.loose.rows.map(row => [row.mm, row.mm + ' → ' + row.finalMm + ' po sesednutí']), { numeric: true }),
  num('ursaDepth', 'Hloubka dutiny (mm)', { required: true, min: 60, max: 400, step: 20, placeholder: '60–400, po 20 mm' }),
  num('ursaLooseDensity', 'Hustota (20–25 kg/m³)', { min: 20, max: 25 }),
  num('ursaCavityDensity', 'Hustota (30–40 kg/m³)', { min: 30, max: 40 }),
  num('ursaSlope', 'Sklon (0–10°)', { max: 10 }),
  field('ursaClosed', 'Uzavřená dutina v celé hloubce', 'checkbox'),
];
const initialEnergyMethod = $('energyMethod').textContent;

function setupTechnology() {
  $('jobForm').querySelector('h3').append(techSwitch);
  $('job_ursaDepth').setAttribute('list', 'ursaDepths');
  $('jobForm').querySelector('.fields').insertAdjacentHTML('beforeend', `
    <datalist id="ursaDepths">${URSA.cavity.rows.map(row => '<option value="' + row.mm + '"></option>').join('')}</datalist>
    <div id="ursaInfo"><span id="ursaSpec"></span><button type="button" class="btn" id="editUrsaRates">Sazby URSA</button></div>`);
  $('editUrsaRates').onclick = () => {
    openSettings();
    const single = j.crew === 1;
    const perf = (single ? 'ursaSolo' : 'ursa') + (j.ursaMethod === 'cavity' ? 'CavityPerf' : 'LoosePerf');
    const order = ['ursaBagPrice', 'ursaMachine', single ? 'ursaSoloWage' : 'ursaWage', single ? 'ursaSoloPpe' : 'ursaPpe', perf];
    const target = order.find(key => !(key === 'ursaBagPrice' || key === perf ? pos(r[key]) : nonneg(r[key]))) || 'ursaBagPrice';
    const input = $('rates_' + target);
    input.closest('details').open = true;
    input.scrollIntoView?.({ block: 'center' });
    input.focus();
  };
}

techSwitch.addEventListener('click', event => {
  const button = event.target.closest('button[data-technology]');
  if (!button || button.dataset.technology === j.technology) return;
  j.technology = button.dataset.technology;
  // Never interpret Graco cycles or a sprayed volume as an area of blown insulation.
  if (isUrsa() && j.ursaArea == null && j.quantityMode === 'area' && pos(j.area)) {
    j.ursaArea = j.area;
    $('job_ursaArea').value = j.ursaArea;
  }
  visibility();
  render();
  save();
});

function buildForm() {
  if (!$('uxMore')) $('routeSection').insertAdjacentHTML('beforebegin',
    '<details id="uxMore" class="section"><summary>Další volby této nabídky</summary><div id="uxOptions"></div></details>');
  if ($('internalCalculation')) $('settings').append($('internalCalculation'));
  $('uxOptions').replaceChildren();
  const foams = r.foams.map(foam => foam.name);
  $('paidDaysControl').innerHTML = formField(num('paidDays', 'Dny v ceně', {
    step: 1, min: 1, placeholder: 'Automaticky',
    note: 'Prázdné pole = automaticky',
  })) + formField(num('ursaPaidDays', 'Dny v ceně', { step: 1, min: 1, placeholder: 'Automaticky', note: 'Stroj, OOPP a doprava' }));
  $('crewControl').innerHTML = formField(num('crew', 'Posádka (os.)', { step: 1, min: 1 }));
  $('routeAddressControl').innerHTML = formField(txt('address', 'Místo realizace', { placeholder: 'Obec nebo adresa zakázky' }));
  $('routeDistanceControl').innerHTML = formField(num('distance', 'Km tam', { placeholder: 'Načíst / zadat' }));
  $('mapyRateFields').innerHTML = [
    txt('originAddress', 'Výchozí město'),
    num('overnightThresholdKm', 'Limit pro nocleh (km)', { note: 'Do limitu včetně každodenní dojezd. Nad limitem nocleh mezi pracovními dny.' }),
  ].map(item => formField(item, 'rates')).join('');
  $('mapyAllowedHost').textContent = location.host || 'doménu této aplikace';
  $('jobForm').innerHTML = section('Zadání zakázky', [
    sel('quantityMode', 'Zadat podle', [['area', 'Plocha (m²)'], ['cycles', 'Cykly'], ['volume', 'Objem (m³)']]),
    num('area', 'Plocha (m²)', { required: true }),
    num('cycleCount', 'Počet cyklů', { required: true, note: 'Odhad plochy' }),
    num('netVolume', 'Čistý objem (m³)', { required: true, placeholder: 'Bez rezervy' }),
    num('volumeArea', 'Orientační plocha (m²)', { required: true, note: 'Pro určení tloušťky' }),
    num('thick', 'Výchozí tloušťka (mm)', { required: true }),
    sel('foam', 'Pěna', foams), sel('method', 'Aplikace', r.methods),
    num('cavityPerf', 'Výkon při lití (m²/den)', { required: true, note: 'Bez přesahu pro ořez. Ověřte vhodnost pěny a přídavek.' }),
    sel('construction', 'Konstrukce', r.constructions, { wide: 2 }),
    sel('condition', 'Podmínky stavby', choice(r.conditions)),
    sel('cover', 'Zakrytí', choice(r.covers)), sel('finish', 'Dokončení', choice(r.finishes)),
    ...ursaInputs,
  ], false, 'job', 'technicalSection');
  setupTechnology();
  $('job_cycleCount_help').id = 'cycleArea';
  $('cycleArea').setAttribute('aria-live', 'polite');
  $('job_cycleCount').setAttribute('aria-describedby', 'cycleArea');
  $('vatControl').innerHTML = formField(sel('vat', 'DPH', r.vats));
  const strategyButton = key => `<button type="button" data-preset="${key}">${pricingNames[key - 1]}${key <= 4 ? '<span></span>' : ''}</button>`;
  $('presetStrategies').innerHTML = [2, 1, 3, 4].map(strategyButton).join('');
  $('advancedStrategies').innerHTML = [5, 6, 7].map(strategyButton).join('');
  $('adjustPrice').open = j.strategy >= 5;
  $('priceInputs').innerHTML = [
    num('ursaManualPrice', 'Cena URSA (Kč/m²)', { wide: 2, step: 0.01, min: 0.01, note: 'Bez DPH a příplatku.' }),
    num('ursaTargetPrice', 'Cena URSA bez DPH (Kč)', { wide: 2, step: 0.01, min: 0.01, note: 'Včetně případného příplatku.' }),
    num('manualPrice', 'Základní cena (Kč/m²)', { wide: 2, step: 0.01, min: 0.01, note: 'Bez DPH a bez případného příplatku.' }),
    num('manualCyclePrice', 'Základní cena (Kč/cyklus)', { wide: 2, step: 0.01, min: 0.01, note: 'Bez DPH a bez případného příplatku.' }),
    num('manualVolumePrice', 'Základní cena (Kč/m³)', { wide: 2, step: 0.01, min: 0.01, note: 'Za čistý objem bez DPH a příplatku.' }),
    num('customMargin', 'Cílová marže (%)', { wide: 2, max: 99.99, note: 'Jen pro tuto zakázku.' }),
    num('targetPrice', 'Celková cena bez DPH (Kč)', { wide: 2, step: 0.01, min: 0.01, note: 'Včetně případného příplatku. Rozdíl ze zaokrouhlení se dorovná.' }),
  ].map(item => formField(item)).join('');
  $('customerForm').innerHTML = section('Zákazník a místo realizace', [
    txt('customer', 'Jméno / název firmy', { wide: 2, placeholder: 'Jméno zákazníka nebo název společnosti' }),
    field('customerPhone', 'Telefon', 'tel', { autocomplete: 'tel', placeholder: '+420 …' }),
    field('customerEmail', 'E-mail', 'email', { autocomplete: 'email', placeholder: 'jmeno@firma.cz' }),
    ...(j.customerContactNote ? [field('customerContactNote', 'Další údaje ke kontaktu', 'textarea', { wide: 2 })] : []),
  ], false, 'job', 'customerSection')
    + section('Fakturační údaje', [
      txt('customerIco', 'IČO', { placeholder: 'U firem a podnikatelů', note: 'Doplní prázdné údaje firmy z ARES.' }),
      txt('customerDic', 'DIČ', { placeholder: 'Pokud má zákazník přidělené DIČ' }),
      txt('customerAddress', 'Fakturační adresa', { wide: 2, placeholder: 'Ulice a číslo, PSČ a obec' }),
    ], false, 'job', 'customerBusiness')
    + section('Označení nabídky', [txt('number', 'Číslo nabídky', { placeholder: 'Např. N0001' }),
      field('date', 'Datum nabídky', 'date', { required: true }),
      txt('detail', 'Upřesnění konstrukce', { wide: 2 }),
    ], false, 'job', 'offerIdentity');
  $('job_customerEmail').insertAdjacentHTML('afterend', '<small id="customerEmailError" class="fieldHelp fieldError" hidden>Zadejte e-mail ve tvaru jmeno@firma.cz.</small>');
  $('customerForm').querySelector('.customerSection .fields').insertAdjacentHTML('beforeend',
    `<div class="field span2"><label for="customerWorksite">Místo realizace</label><input id="customerWorksite" data-scope="job" data-key="address" type="text" value="${esc(j.address)}" placeholder="Obec nebo adresa zakázky"><small class="fieldHelp">Stejné místo se použije pro výpočet dopravy.</small></div>`);

  $('logisticsControls').innerHTML = section('Ruční úpravy dopravy', [
    sel('logisticsMode', 'Výpočet dopravy', [['auto', 'Automaticky podle vzdálenosti'], ['manual', 'Ruční výjimka']]),
    num('trips', 'Zpáteční výjezdy', { step: 1 }),
    num('nights', 'Noci', { step: 1 }), num('mealDays', 'Dny se stravným', { step: 1 }),
  ], false, 'job', 'logisticsSection');
  $('offerOptions').innerHTML = section('Podoba nabídky', [
    sel('supplierProfile', 'Dodavatel', [['PP', 'PedroPur'], ['CHPB', 'CHPB (Klárka)']]),
    sel('offerFormat', 'Rozpis ceny', [['summary', 'Souhrnný'], ['detailed', 'Podrobný']]),
    field('advance', 'Uvést zálohu', 'checkbox'),
    field('includeAlternatives', 'Přiložit varianty a odhad úspory', 'checkbox'),
  ]);
  $('wrap_job_advance').insertAdjacentHTML('beforeend', `
    <div id="wrap_job_advancePercent">
      <input id="job_advancePercent" data-scope="job" data-key="advancePercent" type="number" inputmode="decimal"
        min="0.01" max="100" step="0.01" required value="${esc(j.advancePercent)}"
        aria-label="Výše zálohy v procentech" aria-describedby="advanceSummary">
      <span>%</span>
    </div>
    <small id="advanceSummary" class="fieldHelp" aria-live="polite"></small>`);
  $('energyFields').innerHTML = [
    num('heatingPrice', 'Cena tepla (Kč/kWh)', { placeholder: 'Vlastní cena', min: 0.01 }),
    num('supportAmount', 'Potvrzená dotace (Kč)', { placeholder: 'Bez dotace' }),
  ].map(item => formField(item)).join('');
  $('job_heatingPrice').setAttribute('list', 'heatingExamples');
  $('energyFields').insertAdjacentHTML('beforeend', `<datalist id="heatingExamples">
    <option value="4.8">Elektrokotel / přímotop</option><option value="3.6">Dálkové teplo</option>
    <option value="2.8">Zemní plyn</option><option value="1.9">Dřevo / pelety / uhlí</option>
    <option value="2.1">Tepelné čerpadlo</option></datalist>`);
  $('form').innerHTML = section('Dodavatel a nabídka · ' + (j.supplierProfile === 'CHPB' ? 'CHPB' : 'PedroPur'), [
    txt('supplier', 'Dodavatel'), txt('supplierAddress', 'Adresa', { wide: 2 }), txt('ico', 'IČO'),
    txt('dic', 'DIČ'), txt('phone', 'Telefon'), txt('email', 'E-mail'), txt('bank', 'Bankovní účet'),
    num('valid', 'Platnost nabídky (dny)', { step: 1 }),
    field('offerTerms', 'Obchodní a platební podmínky', 'textarea', { wide: 3 }),
  ], true, 'rates') + PURContractTemplate.settingsMarkup()
    + `<details class="section"><summary>Logo v hlavičce nabídky</summary><div class="logoSettings"><label for="logoUpload">Logo PNG nebo JPEG (do 1 MB)</label><input id="logoUpload" type="file" accept="image/png,image/jpeg"><div id="logoPreview"></div><button id="removeLogo" class="btn" type="button">Odebrat logo</button><small id="logoStatus" role="status"></small></div></details>`
    + section('Foukaná URSA · sazby a výkon', [
      num('ursaBagPrice', 'Pytel 16,6 kg (Kč bez DPH)', { min: 0.01, step: 0.01, note: 'Počítají se celé pytle.' }),
      num('ursaMachine', 'Foukací stroj (Kč/den)', { note: 'Stroj a OOPP po dnech, práce podle času.' }),
      num('ursaWage', 'Práce dvojice (Kč/den)'),
      num('ursaPpe', 'OOPP dvojice (Kč/den)'),
      num('ursaLoosePerf', 'Volně · dvojice (m³/den)'),
      num('ursaCavityPerf', 'Dutiny · dvojice (m³/den)'),
      num('ursaSoloWage', 'Práce jednotlivce (Kč/den)'),
      num('ursaSoloPpe', 'OOPP jednotlivce (Kč/den)'),
      num('ursaSoloLoosePerf', 'Volně · jeden (m³/den)'),
      num('ursaSoloCavityPerf', 'Dutiny · jeden (m³/den)'),
    ], true, 'rates', 'ursaRates')
    + section('Pokročilé volby PUR', [
      sel('thickVariant', 'Vybraná varianta tloušťky', choice(r.variants)),
      sel('layers', 'Počet materiálových vrstev', [[1, '1'], [2, '2']], { numeric: true }),
      num('first', 'První vrstva (mm)'), sel('second', 'Druhá pěna', foams),
      num('overlap', 'Přesah pro ořez (mm)'), num('extra', 'Procesní přídavek (%)', { max: 99.99 }),
      sel('performance', 'Určení výkonu', ['Norma OTZ', 'Ruční výkon']),
      num('manualPerf', 'Ruční výkon (m²/den)', { note: 'Zadejte výkon včetně podmínek stavby, zakrytí a úklidu.' }),
      num('hose', 'Délka hadice (m)', { note: 'Evidenční údaj; cenu ani výkon nemění.' }),
    ], true, 'job', 'purAdvanced') + section('Ostatní ruční náklady', [
      num('other', 'Další náklady (Kč)'), sel('surcharge', 'Příplatek za nepřipravenost', ['Ne', 'Ano']),
      num('fixed', 'Pevná provize / režie (Kč)'), num('commission', 'Provize z ceny (%)', { max: 99.99 }),
      num('foil', 'Fólie (m²)', { placeholder: 'Automaticky' }), num('tape', 'Páska (bm)', { placeholder: 'Automaticky' }),
      num('bags', 'Pytle (ks)', { step: 1, placeholder: 'Automaticky' }),
    ], true) + section('Sazby a technické parametry', [
      num('iso', 'ISO (Kč/kg)'), num('crewCost', 'Posádka (Kč/den)'), num('machine', 'Technologie (Kč/den)'),
      num('ppe', 'OOPP (Kč/den)'), num('km', 'Doprava (Kč/km)'), num('meal', 'Stravné (Kč/os./den)'),
      num('hotel', 'Ubytování (Kč/noc)'), sel('hotelUnit', 'Ubytování za', ['Osoba', 'Posádka']),
      num('foilCost', 'Fólie (Kč/m²)'), num('tapeCost', 'Páska (Kč/bm)'), num('bagCost', 'Pytel (Kč/ks)'),
      num('hours', 'Pracovní den (h)', { note: 'Přepočet dnů na hodiny; denní sazbu nemění.' }),
      num('bagL', 'Objem pytle (l)'), num('compression', 'Stlačení odpadu (×)'), num('surchargeCost', 'Příplatek (Kč)'),
      num('isoDrum', 'Sud ISO (kg)'), num('cycleL', 'Objem / cyklus (l)'), num('cycleKg', 'Odhad kg / cyklus'),
    ], true, 'rates')
    + section('Jeden pracovník', [
      num('soloWage', 'Práce (Kč/den)', { step: 0.01, note: `Výkon jednoho je ${PURCalculator.SOLO_PERCENT} % normy dvojice. Ručně zadaný výkon platí přímo.` }),
      num('soloPpe', 'OOPP (Kč/den)', { step: 0.01, note: 'Ochranné pomůcky pro jednoho. Stroj se počítá v plné denní sazbě.' }),
    ], true, 'rates', 'soloRates')
    + table('Parametry pěn', ['Pěna', 'Kód', 'Kč/kg polyol', 'kg/m³', 'λ', 'Max. mm', 'ISO %', 'ISO kg/l', 'Polyol kg/l', 'Sud kg'], settingsRates.foams, ['name', 'code', 'price', 'kg', 'lam', 'max', 'ratio', 'isoD', 'polyD', 'drum'], { table: 'foams', readonly: ['name', 'code'] })
    + table('Výkonové normy (m²/den)', ['mm', 'S500 rastr', 'S500 přesno', 'S500 volná', 'H200'], settingsRates.norms, [0, 1, 2, 3, 4], { table: 'norms', readonly: [0] })
    + table('Koeficienty podmínek', ['Podmínky', 'Koeficient'], settingsRates.conditions, [0, 1], { table: 'conditions', readonly: [0] })
    + table('Zakrytí', ['Zakrytí', 'Výkon', 'Fólie m²/m²', 'Páska bm/m²'], settingsRates.covers, [0, 1, 2, 3], { table: 'covers', readonly: [0] })
    + table('Koeficienty dokončení', ['Dokončení', 'Koeficient'], settingsRates.finishes, [0, 1], { table: 'finishes', readonly: [0] })
    + table('Cílové marže', ['Strategie', 'Marže (%)'], settingsRates.margins, [0, 1], { table: 'margins', readonly: [0] });
  $('uxOptions').append($('job_layers').closest('details'), $('job_other').closest('details'), $('internalCalculation'));
  prepareCustomerLookup();
  $('logoUpload').addEventListener('change', uploadLogo);
  $('removeLogo').onclick = () => { settingsSupplier().logo = ''; updateLogo(); saveCompanySettings(); };
  refreshContractTemplate = PURContractTemplate.bind($('contractTemplateSettings'), () => settingsSupplier().contractTemplate, value => {
    const profile = settingsSupplier();
    const previous = profile.contractTemplate;
    profile.contractTemplate = value;
    if (saveCompanySettings()) return true;
    profile.contractTemplate = previous;
    return false;
  });
  updateLogo();
  visibility();
  routing.attach();
}

function visibility() {
  const blown = isUrsa();
  const closed = j.ursaMethod === 'cavity';
  document.body.classList.toggle('ursaMode', blown);
  for (const button of techSwitch.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.technology === j.technology));
  }
  $('clientMore').hidden = blown;
  $('wrap_job_includeAlternatives').querySelector('label').textContent =
    blown && closed ? 'Přiložit odhad úspory' : 'Přiložit varianty a odhad úspory';
  $('ursaInfo').hidden = !blown;
  $('wrap_job_paidDays').hidden = blown;
  $('job_paidDays').disabled = blown;
  $('internalCalculation').hidden = blown;
  for (const { key } of ursaInputs) {
    const hide = !blown || (closed ? ['ursaLooseSite', 'ursaLooseMm', 'ursaLooseDensity', 'ursaSlope']
      : ['ursaCavitySite', 'ursaDepth', 'ursaCavityDensity', 'ursaClosed']).includes(key);
    $('wrap_job_' + key).hidden = hide;
    $('job_' + key).disabled = hide;
  }
  const cavity = j.construction === PURCalculator.CAVITY;
  for (const [key, hidden] of [
    ['quantityMode', false], ['foam', false], ['construction', false], ['condition', false], ['cover', false], ['finish', false],
    ['ursaPaidDays', !blown], ['ursaManualPrice', !blown || j.strategy !== 5], ['ursaTargetPrice', !blown || j.strategy !== 7],
    ['foil', blown], ['tape', blown], ['bags', blown],
    ['area', j.quantityMode !== 'area'], ['cycleCount', j.quantityMode !== 'cycles'],
    ['netVolume', j.quantityMode !== 'volume'], ['volumeArea', j.quantityMode !== 'volume'], ['thick', j.quantityMode === 'volume'],
    ['method', cavity], ['cavityPerf', !cavity], ['performance', cavity],
    ['first', j.layers !== 2], ['second', j.layers !== 2], ['overlap', cavity || j.method !== r.methods[0]],
    ['manualPerf', cavity || j.performance !== 'Ruční výkon'], ['manualPrice', j.strategy !== 5 || j.quantityMode !== 'area'],
    ['manualCyclePrice', j.strategy !== 5 || j.quantityMode !== 'cycles'],
    ['manualVolumePrice', j.strategy !== 5 || j.quantityMode !== 'volume'],
    ['customMargin', j.strategy !== 6], ['targetPrice', j.strategy !== 7],
    ['advancePercent', !j.advance],
    ['trips', j.logisticsMode !== 'manual'], ['nights', j.logisticsMode !== 'manual'],
  ]) {
    const element = $('wrap_job_' + key);
    if (element) {
      const hide = hidden || (blown && (purInputs.includes(key) || ['manualPrice', 'manualCyclePrice', 'manualVolumePrice', 'targetPrice'].includes(key)));
      element.hidden = hide;
      $('job_' + key).disabled = hide;
    }
  }
}

function updateLogo() {
  const { logo } = settingsSupplier();
  $('logoPreview').innerHTML = logo ? `<img src="${esc(logo)}" alt="Logo dodavatele">` : '<span>Logo není nastavené.</span>';
  $('removeLogo').disabled = !logo;
}

async function uploadLogo(event) {
  const file = event.target.files?.[0];
  if (!file) return;
  const status = $('logoStatus');
  if (!['image/png', 'image/jpeg'].includes(file.type) || file.size > 1024 * 1024) {
    status.textContent = 'Vyberte PNG nebo JPEG o velikosti nejvýše 1 MB.';
    event.target.value = '';
    return;
  }
  const currentRates = settingsSupplier();
  try {
    const data = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
    await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = resolve;
      image.onerror = reject;
      image.src = data;
    });
    if (settingsSupplier() !== currentRates) return;
    currentRates.logo = data;
    updateLogo();
    status.textContent = 'Firemní logo je připravené.';
    saveCompanySettings();
  } catch { status.textContent = 'Obrázek se nepodařilo načíst. Vyberte jiný PNG nebo JPEG.'; }
  event.target.value = '';
}

const aresFields = ['customer', 'customerAddress', 'customerDic'];
const aresEndpoint = 'https://ares.gov.cz/ekonomicke-subjekty-v-be/rest/ekonomicke-subjekty/';
let customerLookupTimer;
let customerLookupRequest;

function lookupStatus(message, retry = false) {
  $('customerLookupStatus').textContent = message;
  $('retryCustomerLookup').hidden = !retry;
}

function stopCustomerLookup() {
  clearTimeout(customerLookupTimer);
  const request = customerLookupRequest;
  customerLookupRequest = null;
  request?.abort();
}

function prepareCustomerLookup() {
  stopCustomerLookup();
  const input = $('job_customerIco');
  input.inputMode = 'numeric';
  input.setAttribute('aria-describedby', ['job_customerIco_help', 'customerLookupStatus'].join(' '));
  $('wrap_job_customerIco').insertAdjacentHTML('beforeend',
    '<small id="customerLookupStatus" role="status"></small><button class="btn" type="button" id="retryCustomerLookup" hidden>Zkusit znovu</button>');
  $('retryCustomerLookup').onclick = () => {
    input.focus();
    scheduleCustomerLookup(0);
  };
  input.addEventListener('blur', () => {
    const ico = input.value.replace(/\s/g, '');
    if (ico && !/^\d{8}$/.test(ico)) lookupStatus('Zadejte osm číslic.');
  });
}

function updateCustomerField(key, value) {
  j[key] = value;
  $('job_' + key).value = value;
}

function scheduleCustomerLookup(delay = 300) {
  stopCustomerLookup();
  const ico = String(j.customerIco ?? '').replace(/\s/g, '');
  const previous = state.customerAres;
  if (previous && previous.ico !== ico) {
    // Drop values from the previous company while retaining manual edits.
    for (const key of aresFields) {
      const autoValue = previous.fields?.[key];
      if (autoValue && j[key] === autoValue) updateCustomerField(key, '');
    }
    delete state.customerAres;
  }
  lookupStatus('');
  if (!/^\d{8}$/.test(ico)) return;
  if (j.customerIco !== ico) updateCustomerField('customerIco', ico);
  if (state.customerAres?.ico === ico) {
    lookupStatus('Firma nalezena v ARES.');
    return;
  }
  lookupStatus('Vyhledávám v ARES…');
  customerLookupTimer = setTimeout(() => loadAresCustomer(ico), delay);
}

async function loadAresCustomer(ico) {
  const request = new AbortController();
  customerLookupRequest = request;
  const timeout = setTimeout(() => request.abort(), 8000);
  const isCurrent = () => customerLookupRequest === request && j.customerIco === ico;

  try {
    const response = await fetch(aresEndpoint + ico, {
      signal:request.signal, credentials:'omit', referrerPolicy:'no-referrer'
    });
    if (!isCurrent()) return;
    if (response.status === 404) {
      lookupStatus('ARES toto IČO nenašel. Údaje zadejte ručně.');
      return;
    }
    if (!response.ok) throw new Error('ARES lookup failed');
    const subject = await response.json();
    if (!isCurrent()) return;
    const name = subject?.obchodniJmeno;
    if (subject?.ico !== ico || typeof name !== 'string' || !name.trim()) {
      throw new Error('Invalid ARES response');
    }

    const values = {
      customer:name,
      customerAddress:subject.sidlo?.textovaAdresa,
      customerDic:subject.dic,
    };
    const fields = {};
    for (const key of aresFields) {
      const value = typeof values[key] === 'string' ? values[key].trim() : '';
      if (!value || String(j[key] ?? '').trim()) continue;
      updateCustomerField(key, value);
      fields[key] = value;
    }
    state.customerAres = {ico,fields};
    lookupStatus(Object.keys(fields).length ? 'Doplněno z ARES.' : 'Firma nalezena v ARES.');
    render();
    save();
  } catch {
    if (isCurrent()) lookupStatus('ARES je nedostupný. Údaje můžete zadat ručně.', true);
  } finally {
    clearTimeout(timeout);
    if (customerLookupRequest === request) customerLookupRequest = null;
  }
}

document.addEventListener('input', event => {
  const element = event.target;
  const d = element.dataset;
  if (!d.scope) return;
  startupDraft = null;
  if (d.scope === 'job' && d.key === 'number') {
    if (sharedNumbering && offerNumbers?.confirmed(state.draftMeta?.seriesId, j.number)) { element.value = j.number; return; }
    numberErrors.delete(state.draftMeta?.seriesId); numberErrorCodes.delete(state.draftMeta?.seriesId);
  }
  const value = element.type === 'checkbox' ? element.checked
    : element.type === 'number' || d.num ? (element.value === '' ? null : Number(element.value)) : element.value;
  if (d.scope === 'job' && d.key === 'thickVariant'
      && !compareVariants(j, r).some(variant => variant.key === value && selectable(variant))) {
    element.value = j.thickVariant;
    return;
  }
  if (d.scope === 'table') {
    settingsRates[d.table][+d.row][d.col] = value;
    if (d.table === 'foams' && +d.row === 1 && ['isoD', 'polyD'].includes(d.col)) {
      const foam = settingsRates.foams[1];
      foam.ratio = pos(foam.isoD) && pos(foam.polyD) ? 100 * foam.isoD / (foam.isoD + foam.polyD) : null;
      document.querySelector('[data-table="foams"][data-row="1"][data-col="ratio"]').value = foam.ratio ?? '';
    }
  } else {
    if (d.scope === 'job' && d.key === 'logisticsMode' && value === 'manual' && j.logisticsMode === 'auto') {
      const current = calculate(j, r);
      if (!current.errors.length || (current.missingUrsaRates && pos(current.normDays))) {
        j.trips = current.trips;
        j.nights = current.nights;
        $('job_trips').value = j.trips;
        $('job_nights').value = j.nights;
      }
    }
    (d.scope === 'job' ? j : ratesForField(d.key))[d.key] = value;
    if (d.scope === 'job' && ['customerPhone', 'customerEmail', 'customerContactNote'].includes(d.key))
      PURStorage.syncCustomerContact(j);
    // A freshly typed thickness is the requested value, even after selecting an alternative.
    if (clientMode && d.scope === 'job' && ['thick', 'netVolume', 'volumeArea', 'quantityMode'].includes(d.key)) {
      const base = r.variants.find(row => row[1] === 0);
      if (base) {
        j.thickVariant = base[0];
        $('job_thickVariant').value = base[0];
      }
    }
    if (d.key === 'ursaCavitySite') {
      j.ursaClosed = false;
      $('job_ursaClosed').checked = false;
    }
    if (d.key === 'supplierProfile') refreshSupplierFields();
    if (d.scope === 'job') routing.handleInput(d.scope, d.key);
  }
  if (d.scope === 'job' && d.key === 'customerIco') scheduleCustomerLookup();
  if (d.scope === 'job' && d.key === 'address') {
    if ($('job_address') !== element) $('job_address').value = j.address;
    if ($('customerWorksite') !== element) $('customerWorksite').value = j.address;
  }
  if (d.scope === 'rates' || d.scope === 'table') {
    saveCompanySettings(d.key);
  } else {
    visibility();
    render();
    save();
  }
});

function refreshSupplierFields() {
  const profile = settingsSupplier();
  for (const key of PURStorage.supplierKeys) {
    const control = $('rates_' + key);
    if (control) control.value = profile[key] ?? '';
  }
  $('form').querySelector('summary').textContent = 'Dodavatel a nabídka · ' + (j.supplierProfile === 'CHPB' ? 'CHPB' : 'PedroPur');
  $('logoStatus').textContent = '';
  updateLogo();
  refreshContractTemplate?.();
}

const tabNames = Array.from($('workspaceTabs').querySelectorAll('[data-workspace-tab]'), tab => tab.dataset.workspaceTab);
function showWorkspaceTab(name, focus = false) {
  if (!tabNames.includes(name) || (clientMode && name !== 'comparison')) return;
  activeWorkspaceTab = name;
  $('workSummary').hidden = clientMode || name === 'customer';
  updateMobileLinkLabel();
  $('economySection').hidden = name !== 'calculation';
  $('dispatchSection').hidden = name !== 'calculation';
  $('marginSummary').hidden = name === 'calculation' || clientMode;
  for (const key of tabNames) {
    const selected = key === name;
    $('tab_' + key).setAttribute('aria-selected', String(selected));
    $('tab_' + key).tabIndex = selected ? 0 : -1;
    $(key + 'Panel').hidden = !selected;
  }
  if (focus) $('tab_' + name).focus();
}

const wideClient = window.matchMedia?.('(min-width: 1041px)');
function placeClientOptions() {
  const more = $('clientMore');
  const side = clientMode && wideClient?.matches;
  if (side) $('priceSummary').after(more);
  else $('clientInputHint').before(more);
  more.open = Boolean(side);
}
wideClient?.addEventListener('change', () => { if (clientMode) placeClientOptions(); });

// Keep the internal pricing and work explanation out of the customer document.
const workHelp = $('workHelp');
// Reuse the live inputs and restore their original order on returning to the company view.
let companyFields;
function switchClientEntry() {
  const fields = $('jobForm').querySelector('.fields');
  if (clientMode) {
    $('clientEntry').querySelector('.sectionTitle').append(techSwitch);
    workHelp.open = false;
    workHelp.remove();
    companyFields = Array.from(fields.children);
    for (const key of ['quantityMode', 'area', 'cycleCount', 'netVolume', 'volumeArea', 'thick', 'foam', 'construction']) {
      $('clientMeasures').append($('wrap_job_' + key));
    }
    for (const { key } of ursaInputs) $('clientMeasures').append($('wrap_job_' + key));
    $('clientMeasures').append($('ursaDepths'), $('ursaInfo'));
    for (const key of ['method', 'condition', 'cover', 'finish']) {
      $('clientConditions').append($('wrap_job_' + key));
    }
  } else {
    $('jobForm').querySelector('h3').append(techSwitch);
    $('realizationSummary').append(workHelp);
    fields.append(...companyFields);
    companyFields = null;
  }
  placeClientOptions();
  $('clientEntry').hidden = !clientMode;
}

// A reload while presenting must not switch this tab back to company prices.
const clientTabKey = 'pur-client-from:' + location.pathname;
let presentationBase = null, restoredDuringPresentation = null;
function setClientMode(enabled, fromTab = activeWorkspaceTab) {
  if (enabled) {
    stopCustomerLookup();
    previousTab = fromTab;
    presentationBase = copy(state);
  }
  clientMode = enabled;
  document.body.classList.toggle('clientMode', clientMode);
  $('comparisonLabel').textContent = clientMode ? 'Tloušťky a ceny' : 'Tloušťky izolace';
  $('energyLabel').textContent = clientMode ? 'Úspora a návratnost' : 'Úspora tepla';
  $('clientMode').textContent = clientMode ? 'Zpět k nabídce' : 'Ukázat zákazníkovi';
  $('clientMode').setAttribute('aria-pressed', String(clientMode));
  switchClientEntry();
  showWorkspaceTab(clientMode ? 'comparison' : previousTab);
}

function finishPresentation(keep) {
  if (!clientMode) return;
  const remote = restoredDuringPresentation;
  if (keep && remote && JSON.stringify(remote.state) !== JSON.stringify(presentationBase)) {
    if (!confirm('Během prezentace se změnilo firemní zadání. Převzít předvedenou variantu s aktuálními firemními sazbami?')) return;
  }
  const next = copy(remote?.state ?? presentationBase);
  if (keep) {
    // Only copy fields changed on the customer screen, never the global rates.
    for (const key of Object.keys(j))
      if (JSON.stringify(j[key]) !== JSON.stringify(presentationBase.job[key])) next.job[key] = copy(j[key]);
  }
  setClientMode(false);
  try { window.sessionStorage?.removeItem(clientTabKey); } catch {}
  if (remote) loaded = remote;
  restoredDuringPresentation = presentationBase = null;
  if (remote || JSON.stringify(next) !== JSON.stringify(state)) displayState(next);
  else render();
  showWorkspaceTab(previousTab);
  if (keep) save();
  $('tab_' + previousTab).focus({preventScroll:true});
  window.scrollTo?.(0, 0);
}

$('clientMode').onclick = () => {
  if (!clientMode) {
    setClientMode(true);
    try { window.sessionStorage?.setItem(clientTabKey, previousTab); } catch {}
    render();
    window.scrollTo?.(0, 0);
    $('clientMode').focus({preventScroll:true});
    return;
  }
  if (JSON.stringify(j) === JSON.stringify(presentationBase.job)) return finishPresentation(false);
  const describe = ({job, rates}) => {
    const result = calculate(job, rates);
    const qty = !result.ursa && job.quantityMode === 'cycles' ? PUROffers.cycleQuantity(job.cycleCount) :
      !result.ursa && job.quantityMode === 'volume' ? volumeLabel(job.netVolume) : unit(result.area, 'm²', 2);
    return [qty, thickness(result.t), result.errors.length ? 'zkontrolujte zadání' : money(result.total) + ' s DPH'].join(' · ');
  };
  $('uxDiff').textContent = 'Původní nabídka\n' + describe(presentationBase) + '\n\nVyzkoušená varianta\n' + describe(state);
  const dialog = $('uxConfirm');
  dialog.returnValue = 'cancel';
  dialog.showModal();
};
$('uxConfirm').onclose = () => {
  const action = $('uxConfirm').returnValue;
  if (action === 'apply' || action === 'discard') finishPresentation(action === 'apply');
};

$('useNormTime').onclick = () => {
  j.laborMode = 'time';
  render();
  save();
  $(isUrsa() ? 'job_ursaPaidDays' : 'job_paidDays').focus();
};

let returnToSoloRates = false;
$('editSoloRates').onclick = () => {
  openSettings();
  returnToSoloRates = true;
  const field = $(nonneg(r.soloWage) && !nonneg(r.soloPpe) ? 'rates_soloPpe' : 'rates_soloWage');
  field.closest('details').open = true;
  field.scrollIntoView?.({ block: 'center' });
  field.focus();
};
$('mobileSummaryLink').addEventListener('click', event => {
  if ($('mobileSummaryLink').getAttribute('href') === '#editUrsaRates') {
    event.preventDefault();
    showWorkspaceTab('calculation');
    $('editUrsaRates').click();
    return;
  }
  if ($('mobileSummaryLink').getAttribute('href') !== '#editSoloRates') return;
  event.preventDefault();
  $('editSoloRates').click();
});

$('job_strategy').addEventListener('click', event => {
  const button = event.target.closest('button[data-preset]');
  if (!button || clientMode) return;
  j.strategy = Number(button.dataset.preset);
  visibility();
  render();
  save();
});

$('workspaceTabs').addEventListener('click', event => {
  const button = event.target.closest('button[data-workspace-tab]');
  if (button) showWorkspaceTab(button.dataset.workspaceTab);
});
$('workspaceTabs').addEventListener('keydown', event => {
  const button = event.target.closest('button[data-workspace-tab]');
  if (!button || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
  event.preventDefault();
  const current = tabNames.indexOf(button.dataset.workspaceTab);
  const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabNames.length - 1
    : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabNames.length) % tabNames.length;
  showWorkspaceTab(tabNames[index], true);
});

function setModal(overlay, open) {
  $(overlay).hidden = !open;
  const anyModal = !$('settingsOverlay').hidden || !$('previewOverlay').hidden;
  document.body.classList.toggle('settings-open', anyModal);
  $('uxTop').inert = anyModal;
  $('ordersRoot').inert = anyModal;
  $('workspaceHeader').inert = anyModal;
  $('workspace').inert = anyModal;
}

function filterSettings() {
  const query = $('settingsSearch').value.trim().toLocaleLowerCase('cs').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  let count=0;
  const body=$('settings').querySelector('.dialogBody');
  for(const group of body.querySelectorAll('details.section')) {
    if(group.parentElement.closest('details.section')) continue;
    const text=group.textContent.toLocaleLowerCase('cs').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    const match=!query||text.includes(query);
    group.classList.toggle('purSettingsFiltered',!match);
    if(match)count++;
  }
  $('settingsSearchStatus').hidden=!query;
  $('settingsSearchStatus').textContent=count?'Odpovídající sekce: '+count:'Žádná odpovídající sekce';
}
$('settingsSearch').addEventListener('input',filterSettings);
function openSettings() {
  if (clientMode) return;
  $('settingsSearch').value='';filterSettings();
  setModal('settingsOverlay', true);
  $('settingsBtn').setAttribute('aria-expanded', 'true');
  $('closeSettings').focus();
  renderEditorContext();
}

function closeSettings() {
  setModal('settingsOverlay', false);
  $('settingsBtn').setAttribute('aria-expanded', 'false');
  save();
  const soloTrigger = $('workSummary').hidden ? 'mobileSummaryLink' : 'editSoloRates';
  $(returnToSoloRates && j.crew === 1 ? soloTrigger : 'uxPerson').focus();
  returnToSoloRates = false;
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00');
  return Number.isFinite(date.getTime()) && date.getFullYear() === Number(value.slice(0, 4))
    && date.getMonth() + 1 === Number(value.slice(5, 7)) && date.getDate() === Number(value.slice(8, 10));
}

function missingPrintDetails(calculation, awaitingDimensions = false) {
  const missing = [];
  if (PURCalculator.advancePayment(j, calculation.total)?.error) missing.push('platné procento zálohy');
  if (!validDate(j.date)) missing.push('platné datum nabídky');
  // An incomplete quantity stops calculation before the VAT rate can be resolved.
  if (awaitingDimensions ? !DEFAULT.rates.vats.slice(1).includes(j.vat) : !Number.isFinite(calculation.vatRate)) {
    missing.push('režim DPH');
  }
  const profile = supplier();
  if (!j.supplierProfile || !Number.isInteger(profile.valid) || profile.valid < 0 || !String(profile.supplier ?? '').trim() || !String(profile.ico ?? '').trim()) {
    missing.push('údaje dodavatele a platnost nabídky');
  }
  return missing;
}

function currentOffer(calculation = calculate(j, r), revisionMeta = null) {
  return PUROffers.createOffer(j, r, calculation, compareVariants(j, r),
    revisionMeta ? { revision: revisionMeta } : { draft: true });
}

function openPreview() {
  const calculation = calculate(j, r);
  if (calculation.errors.length || PURCalculator.advancePayment(j, calculation.total)?.error) return;
  previewPrintMissing = missingPrintDetails(calculation);
  previewModel = currentOffer(calculation);
  $('previewContent').innerHTML = PUROffers.renderOffer(previewModel);
  $('offer').innerHTML = $('previewContent').innerHTML;
  const shareMissing = [];
  if (!String(j.customer ?? '').trim()) shareMissing.push('zákazníka');
  if (!String(j.address ?? '').trim()) shareMissing.push('místo realizace');
  const notices = [];
  if (previewModel.logoWarning) notices.push(previewModel.logoWarning);
  if (previewPrintMissing.length) notices.push('Pro tisk a sdílení doplňte ' + previewPrintMissing.join(', ') + '.');
  if (shareMissing.length) notices.push('Pro sdílení doplňte ' + shareMissing.join(' a ') + '.');
  $('previewMissing').hidden = !notices.length;
  $('previewMissing').textContent = notices.join(' ');
  $('doPrint').disabled = !!previewPrintMissing.length;
  $('copyMessage').disabled = !!previewPrintMissing.length;
  $('messageFallback').hidden = true;
  $('messageFallback').value = '';
  $('getPdf').disabled = true;
  $('shareOfferBtn').disabled = true;
  $('shareOfferBtn').removeAttribute('aria-busy');
  $('shareStatus').textContent = '';
  previewPdf = null;
  setModal('previewOverlay', true);
  $('previewDialog').scrollTop = 0;
  $('closePreview').focus();
  if (!previewPrintMissing.length) {
    previewPdf = { number: j.number, model: previewModel, canShare: !shareMissing.length };
    void prepareOfferPdf(previewPdf);
  }
}

async function copyOfferMessage() {
  const model = previewModel;
  if (!model || previewPrintMissing.length) return;
  const message = PUROffers.offerMessage(model);
  try {
    await navigator.clipboard.writeText(message);
    if (model === previewModel) $('shareStatus').textContent = 'Text pro SMS nebo e-mail byl zkopírován.';
  } catch {
    if (model !== previewModel) return;
    const fallback = $('messageFallback');
    fallback.value = message;
    fallback.hidden = false;
    fallback.select();
    $('shareStatus').textContent = 'Prohlížeč nepovolil kopírování. Zkopírujte označený text ručně.';
  }
}

function closePreview() {
  previewPdf = null;
  previewModel = null;
  setModal('previewOverlay', false);
  $('printBtn').focus();
}

function preparePrint() {
  let errors;
  let model;
  if (previewModel && !$('previewOverlay').hidden) {
    model = previewModel;
    errors = previewPrintMissing.map(item => 'Doplňte ' + item + '.');
  } else {
    const calculation = calculate(j, r);
    errors = [...calculation.errors, ...missingPrintDetails(calculation).map(item => 'Doplňte ' + item + '.')];
    if (!errors.length) model = currentOffer(calculation);
  }
  if (clientMode && errors.length) errors = [$('clientInputHint').textContent || 'Zkontrolujte zadání nabídky.'];
  $('offer').innerHTML = errors.length
    ? `<div class="printhead"><h1>Nabídku nelze vytisknout</h1></div><p>Opravte zadání a spusťte tisk znovu.</p><ul>${errors.map(error => `<li>${esc(error)}</li>`).join('')}</ul>`
    : PUROffers.renderOffer(model);
  return !errors.length;
}

function displayState(next) {
  stopCustomerLookup();
  settingsRates = companyRatesOr(next.rates);
  state = next;
  j = state.job;
  r = state.rates;
  buildForm();
  render();
  void ensureSharedNumber();
}

function replaceState(next, options) {
  if (!readyForDraftChange()) return false;
  try { if (!sharedNumbering) PURStorage.ensureOfferNumber(storage, next, { recover: options?.replace === true }); }
  catch (error) { notify(error.message, true); return false; }
  const result = loaded.save(next, options);
  showStorageStatus(result);
  if (!result.ok || result.stale || result.warning) return false;
  if (options?.writeSettings) companySettingsPending = false;
  displayState(next);
  workspaceChanged(result);
  return true;
}

function renderArchive(message = '') {
  try {
    const records = PURStorage.readArchive(storage);
    $('exportJobs').disabled = !records.length;
    $('archiveHeading').textContent = 'Uložené nabídky (' + records.length + ')';
    $('savedJobs').innerHTML = records.map(({ id, state: { job }, quote }) => {
      const amount = quote.ursa ? 'URSA · ' + unit(quote.area, 'm²', 3)
        : job.quantityMode === 'cycles' ? PUROffers.cycleQuantity(job.cycleCount)
        : job.quantityMode === 'volume' ? volumeLabel(job.netVolume) : unit(job.area, 'm²', 3);
      const title = [job.number, job.customer, job.address].filter(Boolean).join(' · ') || 'Bez názvu';
      return `<div class="savedJob"><div><strong>${esc(title)}</strong>
        <small>${esc([job.date, quote.supplier, amount, money(quote.price) + ' bez DPH'].join(' · '))}</small></div>
        <div class="archiveButtons"><button class="btn" type="button" data-contract-job="${esc(id)}">Založit zakázku</button>
        <button class="btn" type="button" data-load-job="${esc(id)}">Otevřít</button>${document.getElementById('purMailNav')?`<a class="btn" href="/mail-client?offerId=${encodeURIComponent(id)}">Odeslat e-mailem</a>`:''}
        <button class="btn" type="button" data-remove-job="${esc(id)}">Smazat</button></div></div>`;
    }).join('');
    $('archiveStatus').textContent = message;
  } catch {
    $('exportJobs').disabled = true;
    $('savedJobs').textContent = '';
    $('archiveStatus').textContent = 'Seznam zakázek nelze načíst. Původní data zůstala zachována.';
  }
}

$('saveJob').onclick = async () => {
  if (clientMode || $('saveJob').hasAttribute('aria-busy')) return;
  const calculation = calculate(j, r);
  const issues = fixedOfferIssues(calculation);
  if (issues.length) {
    renderSaveRequirements(issues);
    focusEditorField(issues[0].field, issues[0].tab);
    return;
  }
  if (!save()) return;
  const snapshot = copy(state);
  const button = $('saveJob');
  button.setAttribute('aria-busy', 'true');
  $('uxSaveMobile').disabled = button.disabled = true;
  renderSaveRequirements([]);
  try {
    if (sharedNumbering) {
      if (!offerNumbers) throw Error('Firemní číslování není dostupné. Znovu načtěte aplikaci.');
      try {
        await offerNumbers.reserve(snapshot.draftMeta.seriesId, { preferredNumber: snapshot.job.number, refresh: true });
        numberErrors.delete(snapshot.draftMeta.seriesId); numberErrorCodes.delete(snapshot.draftMeta.seriesId);
      } catch (error) { numberErrors.set(snapshot.draftMeta.seriesId, error.message); numberErrorCodes.set(snapshot.draftMeta.seriesId, error.code || ''); throw error; }
    }
    let record = PURStorage.readArchive(storage).find(row =>
      row.pdf && row.seriesId === snapshot.draftMeta?.seriesId && quoteContent(row.state) === quoteContent(snapshot));
    if (!record) {
      const revisionMeta = PURStorage.revisionMetadata(storage, snapshot);
      const request = { model: PUROffers.createOffer(snapshot.job, snapshot.rates, calculation,
        compareVariants(snapshot.job, snapshot.rates), { revision: revisionMeta }), number: snapshot.job.number };
      let pdf;
      if (window.indexedDB || cloudReady) {
        await buildPdfFile(request, () => true);
        pdf = await PURWorkspaceSync.saveQuotePdf(request.file);
      }
      record = PURStorage.addToArchive(storage, snapshot, request.model, calculation, { pdf, revisionMeta });
    }
    if (state.draftMeta?.id === snapshot.draftMeta?.id) {
      state.draftMeta = { ...state.draftMeta, baseQuoteId: record.id, seriesId: record.seriesId };
      if (save() && quoteContent(state) === quoteContent(snapshot)) {
        PURStorage.archiveDraft(storage, state.draftMeta.id);
        state.draftMeta.archived = true;
      }
    }
    workspaceChanged();
    renderArchive(cloudReady ? 'Verze nabídky je uložena v zařízení. Čekám na potvrzení z evidence.' : 'Verze nabídky uložena.');
    if(panelEditor){try{const file=await PURWorkspaceSync.getQuotePdf(record);if(file)parent.postMessage({type:'pur-calculator-pdf',file,name:file.name||('nabidka-'+snapshot.job.number+'.pdf')},location.origin);}catch{notify('PDF je uloženo v nabídce, ale náhled se nepodařilo předat.',true);}}
    if (!panelEditor && !clientMode && $('ordersRoot').hidden && state.draftMeta?.id === snapshot.draftMeta?.id
        && quoteContent(state) === quoteContent(snapshot) && typeof CustomEvent === 'function')
      document.dispatchEvent(new CustomEvent('pur-saved-offer', { detail: record.id }));
  } catch (error) {
    const message = 'Verzi nabídky se nepodařilo uložit. ' + (error.name === 'QuotaExceededError' ?
      'Zkontrolujte místo v prohlížeči.' : error.message);
    $('archiveStatus').textContent = message;
    notify(message, true);
    if (!$('ordersRoot').hidden && typeof CustomEvent === 'function')
      window.dispatchEvent(new CustomEvent('pur-editor-blocked', { detail: { message, error: true } }));
    if (error.code === 'OFFER_NUMBER_CONFLICT') focusEditorField('job_number', 'customer');
    $('notice').scrollIntoView?.({ block: 'center' });
  } finally {
    button.removeAttribute('aria-busy');
    render();
    if (typeof Event === 'function') window.dispatchEvent(new Event('pur-sync'));
  }
};

async function verifyOfferMayBeDeleted(id) {
  if (!document.documentElement.hasAttribute('data-evidence')) return;
  const response = await fetch('/api/evidence/', { cache: 'no-store' });
  if (!response.ok) throw Error('Existující zakázku se nepodařilo ověřit. Nabídka zůstala zachována.');
  const evidence = await response.json();
  if (evidence.items.some(item => item.archiveId === id))
    throw Error('Tuto nabídku nelze smazat, protože je propojena s existující zakázkou.');
  const statusResponse = await fetch('/api/mail/compose/offer-status', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offerId: id }),
  });
  if (!statusResponse.ok) throw Error('Stav odeslání se nepodařilo ověřit. Nabídka zůstala zachována.');
  const { status } = await statusResponse.json();
  if (status !== 'draft') throw Error('Odeslanou nabídku ani nabídku s nejistým stavem odeslání nelze smazat.');
}

$('savedJobs').addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const { loadJob, removeJob } = button.dataset;
  if (!loadJob && !removeJob) return;
  try {
    const record = PURStorage.readArchive(storage).find(row => row.id === (loadJob || removeJob));
    if (!record) return renderArchive('Záznam již v seznamu není.');
    if (removeJob) {
      await verifyOfferMayBeDeleted(removeJob);
      if (!confirm(cloudReady ? 'Smazat uloženou verzi i z firemní evidence? Rozpracovaná nabídka zůstane.' :
        'Smazat tuto uloženou verzi? Rozpracovaná nabídka zůstane beze změny.')) return;
      PURStorage.removeFromArchive(storage, removeJob);
      workspaceChanged();
      return renderArchive('Verze smazána.');
    }
    openSavedQuote(record);
  } catch (error) {
    renderArchive(error.message || 'Změnu se nepodařilo provést. Zkontrolujte uložená data.');
  }
});

function openSavedQuote(record) {
  if (clientMode || !readyForDraftChange() || !save()) return false;
  const next = PURStorage.revisionState(record, DEFAULT);
  if (!replaceState(next, { requireComplete: true })) return false;
  showWorkspaceTab('calculation');
  notify('Otevřen koncept nové verze. Původní sazby a cena jsou zachované; přepočet je samostatná volba.');
  return true;
}
function duplicateQuote(record) {
  if (clientMode || !readyForDraftChange() || !save()) return false;
  if (!replaceState(PURStorage.duplicateState(record, DEFAULT, today()), { requireComplete: true })) return false;
  showWorkspaceTab('customer');
  notify(sharedNumbering ? 'Nové číslo přidělí firemní evidence. Doplňte zákazníka a místo realizace.' : 'Nová nabídka má nové číslo. Technické zadání zůstalo; doplňte zákazníka a místo realizace.');
  $('job_customer').focus();
  return true;
}
function openWorkingDraft(id) {
  if (clientMode || !readyForDraftChange() || !save()) return false;
  if (state.draftMeta?.id === id) return true;
  try {
    const next = PURStorage.openDraft(storage, id, DEFAULT, today(), loadOptions());
    loaded = next;
    displayState(next.state);
    showStorageStatus({ ok: true, warning: next.warning });
    showWorkspaceTab('calculation');
    notify(next.warning || 'Pokračujete v uloženém konceptu. Předchozí koncept zůstal zachovaný.', !!next.warning);
    return true;
  } catch (error) { notify(error.message || 'Koncept se nepodařilo otevřít.', true); return false; }
}
window.purDrafts = {
  open: async id => openWorkingDraft(id),
  newRevision: async record => openSavedQuote(record),
  duplicate: async record => duplicateQuote(record),
  create: async () => startNewOffer(),
  hasPending: () => companySettingsPending || ['pending', 'error', 'conflict'].includes(editorStatus.state),
  hasUnsavedLocal: () => localSavePending || companySettingsPending || $('saveJob').hasAttribute('aria-busy'),
};
// Remote uploads can finish later from persisted local data. Only work that
// would be lost with this page needs the browser's close/reload confirmation.
window.addEventListener('beforeunload', event => {
  if (!window.purDrafts.hasUnsavedLocal() && !window.purOrders?.hasUnsavedLocal?.()) return;
  event.preventDefault();
  event.returnValue = '';
});
window.PUREditor = { openDraft: window.purDrafts.open, revise: window.purDrafts.newRevision,
  duplicate: window.purDrafts.duplicate, newOffer: window.purDrafts.create };

$('exportJobs').onclick = () => {
  try {
    const records = PURStorage.readArchive(storage);
    if (!records.length) return renderArchive();
    const csv = PURStorage.archiveCsv(records);
    downloadOfferPdf(new File([csv], 'PUR-zakazky-' + today() + '.csv', { type: 'text/csv;charset=utf-8' }));
  } catch {
    $('archiveStatus').textContent = 'Export seznamu do CSV se nezdařil.';
  }
};
window.addEventListener('storage', event => {
  const key = storage?.logicalKey ? storage.logicalKey(event.key) : event.key;
  if (key === PURStorage.KEYS.archive || key === null) renderArchive();
});

function startNewOffer() {
  if (clientMode || !readyForDraftChange() || !save()) return false;
  const next = PURStorage.newOffer(state, DEFAULT, today());
  try { next.rates = PURStorage.readSettings(storage, DEFAULT); }
  catch (error) { notify(error.message, true); return false; }
  if (!replaceState(next)) return false;
  notify('Nová nabídka je připravená. Předchozí koncept najdete v Rozpracovaných nabídkách.');
  showWorkspaceTab('calculation');
  $('job_area').focus();
  return true;
}

// The original concept-only format remains available for targeted recovery and imports.
function exportBackup() {
  const blob = new Blob([PURStorage.exportBackup(state, { settingsRates, storage })], { type: 'application/json' });
  downloadOfferPdf(new File([blob], 'PUR-koncept-' + today() + '.json', { type: blob.type }));
}
let backupBusy = false;
const backupSummary = summary => summary.drafts + ' konceptů, ' + summary.quotes + ' verzí nabídek, ' +
  summary.jobs + ' zakázek a ' + summary.files + ' souborů' +
  (summary.notes?.length ? '. ' + summary.notes.join(' ') : '');
async function withBackupLock(task, { requireSaved = false } = {}) {
  if (backupBusy) throw Error('Právě probíhá práce se zálohou. Počkejte na dokončení.');
  if (!globalThis.PURBackup || !window.purOrders?.prepareBackup)
    throw Error('Úplná záloha ještě není připravená. Obnovte aplikaci a zkuste akci znovu.');
  backupBusy = true;
  const controls = [...document.querySelectorAll('button,input,textarea,select')].filter(el => !el.disabled);
  controls.forEach(el => { el.disabled = true; });
  let prepared, resumeCloud;
  try {
    resumeCloud = await window.purCloud?.pause?.();
    prepared = await window.purOrders.prepareBackup({ requireSaved });
    if (requireSaved) {
      const saved = loaded.save(state, { writeSettings: companySettingsPending, settingsRates });
      if (!saved.ok || saved.stale || saved.warning)
        throw Error(saved.warning || 'Rozpracované údaje se nepodařilo uložit. Před obnovou je nejdřív zachovejte jako zálohu.');
      companySettingsPending = localSavePending = false;
    }
    return await task(prepared);
  } finally {
    prepared?.release?.();
    resumeCloud?.();
    controls.forEach(el => { if (el.isConnected) el.disabled = false; });
    backupBusy = false;
    render();
  }
}
async function exportFullBackup() {
  if (!readyForDraftChange()) return;
  $('backupStatus').textContent = 'Připravuji úplnou zálohu včetně souborů…';
  try {
    await withBackupLock(async prepared => {
      const captured = JSON.stringify([state, settingsRates]);
      const result = await PURBackup.export({ storage, state: copy(state), settingsRates: copy(settingsRates),
        orders: prepared.repository, currentRecord: prepared.currentRecord,
        quotes: PURWorkspaceSync.quoteRepository(),
        remote: PURBackup.remote({ fetch: globalThis.fetch.bind(globalThis),
          workspace: document.documentElement.hasAttribute('data-workspace'),
          evidence: document.documentElement.hasAttribute('data-evidence') }),
        unchanged: () => JSON.stringify([state, settingsRates]) === captured && prepared.unchanged?.() !== false,
      });
      downloadOfferPdf(result.file);
      $('backupStatus').textContent = 'Úplná záloha vytvořena: ' + backupSummary(result.summary) + '.';
    });
    renderBackupCopies();
  } catch (error) {
    $('backupStatus').textContent = 'Úplná záloha nebyla vytvořena. ' + (error.message || 'Zkuste akci znovu.');
    renderBackupCopies(true);
  }
}
function chooseBackupCopy(plan) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'backupDialog';
    dialog.setAttribute('aria-labelledby', 'backupRestoreHeading');
    const choices = plan.copies;
    dialog.innerHTML = '<div class="pad"><h2 id="backupRestoreHeading">Obnovit úplnou zálohu</h2>' +
      '<p>' + esc(backupSummary(plan.summary)) + '.</p>' +
      '<p>Vznikne samostatná lokální kopie. Dosavadní data zůstanou dostupná v Nastavení. Obnovená kopie se automaticky neodesílá do firmy.</p>' +
      (choices.length > 1 ? '<p>Místní a firemní podklady se liší v ' + plan.summary.conflicts + ' záznamech. Obě kopie zůstanou dostupné. Vyberte, kterou otevřít:</p>' +
        choices.map(choice => '<label class="backupChoice"><input type="radio" name="backupSource" value="' + esc(choice.source) + '"> ' + esc(choice.label) + ' · ' + esc(backupSummary(choice.summary)) + '</label>').join('') : '') +
      '<div class="actions"><button type="button" class="btn" data-backup-cancel>Zrušit</button><button type="button" class="btn primary" data-backup-confirm' + (choices.length > 1 ? ' disabled' : '') + '>Obnovit lokální kopii</button></div></div>';
    const done = value => { dialog.remove(); resolve(value); };
    dialog.querySelector('[data-backup-cancel]').onclick = () => done(null);
    const confirmButton = dialog.querySelector('[data-backup-confirm]');
    dialog.addEventListener('change', () => { confirmButton.disabled = !dialog.querySelector('input:checked'); });
    confirmButton.onclick = () => done(choices.length === 1 ? choices[0].source : dialog.querySelector('input:checked')?.value || null);
    dialog.addEventListener('cancel', event => { event.preventDefault(); done(null); });
    document.body.append(dialog);
    dialog.showModal();
    dialog.querySelector(choices.length > 1 ? 'input' : '[data-backup-confirm]').focus();
  });
}
function renderBackupCopies(recovery = false) {
  const target = $('backupCopies');
  if (!target || !globalThis.PURBackup || !backupNativeStorage) return;
  try {
    const current = PURBackup.context(backupNativeStorage), copies = PURBackup.listCopies(backupNativeStorage);
    target.innerHTML = (current.localOnly ? '<p><strong>Obnovená lokální kopie</strong> · ' + esc(current.label) + '. Firemní data se z této kopie nemění.</p>' : '') +
      copies.filter(entry => entry.id !== current.id).map(entry => '<div class="backupCopy"><span class="backupCopyName">' + esc(entry.label) +
        (entry.deletionPending ? '<small>Odstranění nedokončeno</small>' : '') + '</span><div class="backupCopyActions">' +
        (!entry.deletionPending ? '<button type="button" class="btn" data-backup-copy="' + esc(entry.id || '') + '" aria-label="Otevřít ' + esc(entry.label) + '">Otevřít</button>' : '') +
        (entry.id && entry.localOnly === true ? '<button type="button" class="btn" data-backup-remove="' + esc(entry.id) + '" aria-label="Odstranit ' + esc(entry.label) + '">' + (entry.deletionPending ? 'Opakovat odstranění' : 'Odstranit') + '</button>' : '') + '</div></div>').join('') +
      (recovery ? '<p>Pro samostatnou záchranu rozpracovaného formuláře lze stáhnout jen aktuální koncept; další nabídky, zakázky a přílohy v tomto souboru nejsou.</p><button type="button" class="btn" data-backup-current>Stáhnout jen aktuální koncept</button>' : '');
    target.querySelector('[data-backup-current]')?.addEventListener('click', exportBackup);
    target.querySelectorAll('[data-backup-copy]').forEach(button => { button.onclick = async () => {
      const entry = copies.find(item => (item.id || '') === button.dataset.backupCopy);
      if (!entry || !readyForDraftChange() || !confirm('Otevřít ' + entry.label + '? Současná kopie zůstane zachovaná.')) return;
      try {
        await withBackupLock(async () => {
          await PURBackup.activate(button.dataset.backupCopy || null, { nativeStorage: backupNativeStorage });
          location.reload();
        }, { requireSaved: true });
      } catch (error) { $('backupStatus').textContent = error.message || 'Kopii se nepodařilo otevřít.'; }
    }; });
    target.querySelectorAll('[data-backup-remove]').forEach(button => { button.onclick = async () => {
      const entry = copies.find(item => item.id === button.dataset.backupRemove);
      if (!entry || !readyForDraftChange() || !confirm('Odstranit obnovenou kopii „' + entry.label + '“ včetně jejích nabídek, zakázek a příloh? Právě otevřená kopie a původní data zůstanou zachované.')) return;
      try {
        $('backupStatus').textContent = 'Odstraňuji vybranou obnovenou kopii…';
        await withBackupLock(async prepared => {
          await PURBackup.removeCopy(entry.id, { nativeStorage: backupNativeStorage,
            createOrders: context => PUROrders.repository(prepared.repository.baseName, { context }),
            createQuotes: context => PURWorkspaceSync.quoteRepository({ context }),
          });
        });
        // Freeing an inactive copy can make room for a previously failed local save.
        if (companySettingsPending) saveCompanySettings();
        else if (localSavePending) save();
        $('backupStatus').textContent = 'Obnovená kopie „' + entry.label + '“ byla odstraněna.';
      } catch (error) { $('backupStatus').textContent = error.message || 'Kopii se nepodařilo odstranit.'; }
      renderBackupCopies(recovery);
    }; });
  } catch (error) { $('backupStatus').textContent = error.message; }
}
async function restoreBackup(event) {
  if (!readyForDraftChange()) { event.target.value = ''; return; }
  const file = event.target.files?.[0];
  if (!file) return;
  try {
    if (file.size > (globalThis.PURBackup?.limits.text || 5 * 1024 * 1024)) throw new Error('Záloha je příliš velká.');
    const plan = globalThis.PURBackup ? await PURBackup.inspect(file, DEFAULT) :
      { kind: 'legacy', state: PURStorage.importBackup(await file.text(), DEFAULT) };
    if (plan.kind === 'complete') {
      const source = await chooseBackupCopy(plan);
      if (!source) return;
      $('backupStatus').textContent = 'Ověřuji a ukládám obnovenou kopii…';
      await withBackupLock(async prepared => {
        const result = await PURBackup.import(plan, { source, nativeStorage: backupNativeStorage,
          createOrders: context => PUROrders.repository(prepared.repository.baseName, { context }),
          createQuotes: context => PURWorkspaceSync.quoteRepository({ context }),
        });
        $('backupStatus').textContent = 'Obnovená kopie je připravená: ' + backupSummary(result.summary) + '.';
        location.reload();
      }, { requireSaved: true });
      return;
    }
    const restored = plan.state;
    if (!confirm('Nahradit aktuální nabídku a nastavení daty ze zálohy?')) return;
    const restoredSettings = restored.companySettings || restored.rates;
    if (restored.offerNumbering) PURStorage.restoreOfferNumbering(storage, restored.offerNumbering, restored);
    delete restored.companySettings;
    delete restored.offerNumbering;
    const discardPristineDraft = pristineStartupDraft && state.draftMeta?.id === pristineStartupDraft.id &&
      quoteContent(state) === pristineStartupDraft.content ? pristineStartupDraft : undefined;
    if (!replaceState(restored, { replace: true, writeSettings: true, settingsRates: restoredSettings, discardPristineDraft })) {
      $('backupStatus').textContent = 'Záloha byla načtena do formuláře, ale uložení selhalo. Soubor zálohy si ponechte.';
      return;
    }
    startupDraft = pristineStartupDraft = null;
    closeSettings();
    notify('Nabídka a nastavení byly obnoveny ze zálohy.');
  } catch (error) {
    $('backupStatus').textContent = error.message || 'Zálohu se nepodařilo načíst.';
  } finally { event.target.value = ''; }
}

let previewPdf;
let clientPdfRequest;
let pdfScripts;

function loadPdfScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(new Error('Could not load ' + src));
    };
    document.head.append(script);
  });
}

async function loadPdfScripts() {
  if (document.getElementById('orderTheme') && typeof window.makeOfferPdf === 'function' && window.pdfMake) return;
  for (const directory of ['./public/pdf/', './pdf/']) {
    try {
      await loadPdfScript(directory + 'pdfmake.min.js');
      await loadPdfScript(directory + 'vfs_fonts.js');
      await loadPdfScript(directory + 'offer-model-pdf.js');
      if (typeof window.makeOfferPdf !== 'function') throw new Error('PDF adapter missing');
      return;
    } catch {
      // The repository root and the deployed site use different publish roots.
    }
  }
  throw new Error('Could not load PDF generator');
}

async function buildPdfFile(preview, current) {
  pdfScripts ??= loadPdfScripts().catch(error => {
    pdfScripts = null;
    throw error;
  });
  await pdfScripts;
  if (!current()) return;

  let warning = '';
  const blob = await window.makeOfferPdf(preview.model, message => { warning = String(message); });
  if (!current()) return;
  const number = String(preview.number ?? '').trim().replace(/[\\/:*?"<>|\s]+/g, '-').slice(0, 60);
  const version = preview.model.revision ? '-' + [preview.model.revision.label, preview.model.revision.versionId]
    .filter(Boolean).join('-').replace(/[^a-zA-Z0-9-]/g, '') : preview.model.draft ? '-pracovni-nahled' : '';
  const filename = (preview.model.scope.ursa ? 'cenova-nabidka-URSA' : 'cenova-nabidka-PUR') + (number ? '-' + number : '') + version + '.pdf';
  preview.file = new File([blob], filename, {type:'application/pdf'});
  preview.warning = warning;
}

async function prepareOfferPdf(preview) {
  const button = $('shareOfferBtn');
  const status = $('shareStatus');
  button.disabled = true;
  $('getPdf').disabled = true;
  button.setAttribute('aria-busy', 'true');
  status.textContent = 'Připravuji PDF…';

  try {
    await buildPdfFile(preview, () => previewPdf === preview);
    if (previewPdf === preview) status.textContent = preview.warning || '';
  } catch {
    if (previewPdf === preview) status.textContent = 'PDF se nepodařilo připravit. Zkuste to znovu.';
  } finally {
    if (previewPdf === preview) {
      button.disabled = !preview.canShare;
      $('getPdf').disabled = false;
      button.removeAttribute('aria-busy');
    }
  }
}

function downloadOfferPdf(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function sharePreview() {
  const preview = previewPdf;
  if (!preview || preview.sharing || $('shareOfferBtn').disabled) return;
  const status = $('shareStatus');
  if (!preview.file) {
    await prepareOfferPdf(preview);
    if (previewPdf === preview && preview.file) status.textContent = 'PDF je připravené. Stiskněte Sdílet.';
    return;
  }

  preview.sharing = true;
  status.textContent = preview.warning || '';
  const data = {files:[preview.file]};
  try {
    try {
      if (typeof navigator.share === 'function' && navigator.canShare?.(data)) {
        await navigator.share(data);
        return;
      }
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }

    if (previewPdf !== preview) return;
    downloadOfferPdf(preview.file);
    status.textContent = ['PDF se stahuje.', preview.warning].filter(Boolean).join(' ');
  } finally {
    preview.sharing = false;
  }
}
$('settingsBtn').setAttribute('aria-controls', 'settings');
$('settingsBtn').setAttribute('aria-expanded', 'false');
$('settingsBtn').onclick = openSettings;
$('closeSettings').onclick = closeSettings;
$('settingsOverlay').addEventListener('click', event => { if (event.target === $('settingsOverlay')) closeSettings(); });
$('reloadStored').onclick = () => {
  if (!readyForDraftChange()) return;
  save();
  // Failed local saves use the single beforeunload confirmation shared with browser reload.
  location.reload();
};
$('newOfferBtn').onclick = startNewOffer;
$('openDraftsBtn').onclick = showDrafts;
$('closeDrafts').onclick = () => { closeEditorDialog('draftDialog'); $('openDraftsBtn').focus(); };
$('draftList').onclick = async event => {
  const button = event.target.closest('[data-draft-id]');
  if (button && await window.purDrafts.open(button.dataset.draftId)) {
    closeEditorDialog('draftDialog');
    $('tab_calculation').focus();
  }
};
$('repriceCurrent').onclick = previewReprice;
$('cancelReprice').onclick = () => { repriceRequest = null; closeEditorDialog('repriceDialog'); $('repriceCurrent').focus(); };
$('applyReprice').onclick = applyCurrentRates;
$('enableAutoLogistics').onclick = () => {
  j.logisticsMode = 'auto';
  $('job_logisticsMode').value = 'auto';
  visibility(); render(); save();
};
$('exportBackup').onclick = exportFullBackup;
renderBackupCopies();
$('importBackup').addEventListener('change', restoreBackup);
$('reset').onclick = () => {
  if (!readyForDraftChange()) return;
  if (!confirm('Obnovit všechny výchozí hodnoty včetně dodavatele, sazeb a zákazníka? Před obnovením si můžete stáhnout zálohu JSON.')) return;
  const next = PURStorage.defaults(DEFAULT);
  next.job.date = today();
  replaceState(next, { replace: true, writeSettings: true, settingsRates: next.rates });
};
$('variantCards').addEventListener('click', event => {
  const button = event.target.closest('button[data-variant]');
  if (!button || button.disabled) return;
  const variant = compareVariants(j, r).find(item => item.key === button.dataset.variant);
  if (!selectable(variant)) return;
  if (isUrsa()) {
    if (j.ursaMethod !== 'loose') return;
    j.ursaLooseMm = variant.thickness;
    $('job_ursaLooseMm').value = String(variant.thickness);
  } else {
    j.thickVariant = variant.key;
    $('job_thickVariant').value = variant.key;
  }
  render();
  save();
  // Re-rendering replaces the clicked control; keep focus in the comparison.
  const selectedCard = $('variantCards').querySelector('.selected');
  selectedCard.tabIndex = -1;
  selectedCard.focus();
});
$('shareOfferBtn').onclick = sharePreview;
$('copyMessage').onclick = copyOfferMessage;
$('getPdf').onclick = async () => {
  const preview = previewPdf;
  if (!preview) return;
  if (!preview.file) await prepareOfferPdf(preview);
  if (preview === previewPdf && preview.file) downloadOfferPdf(preview.file);
};
$('clientPdf').onclick = async () => {
  if (!clientMode || $('clientPdf').disabled) return;
  const calculation = calculate(j, r);
  if (calculation.errors.length || missingPrintDetails(calculation).length) return;
  const request = { number: j.number, model: currentOffer(calculation) };
  clientPdfRequest = request;
  const current = () => clientPdfRequest === request;
  const status = $('clientPdfStatus');
  $('clientPdf').disabled = true;
  status.textContent = 'Připravuji PDF…';
  try {
    await buildPdfFile(request, current);
    if (!current()) return;
    downloadOfferPdf(request.file);
    status.textContent = request.warning || '';
  } catch {
    if (current()) status.textContent = 'Stažení se nezdařilo. Zkuste tisk z náhledu nabídky.';
  } finally {
    if (current()) {
      clientPdfRequest = null;
      $('clientPdf').disabled = false;
    }
  }
};
$('printBtn').onclick = openPreview;
$('closePreview').onclick = closePreview;
$('previewOverlay').addEventListener('click', event => { if (event.target === $('previewOverlay')) closePreview(); });
$('doPrint').onclick = () => { if (preparePrint()) window.print(); };
window.addEventListener('beforeprint', preparePrint);

document.addEventListener('keydown', event => {
  const dialog = !$('previewOverlay').hidden ? $('previewDialog') : !$('settingsOverlay').hidden ? $('settings') : null;
  if (!dialog) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    if (!$('previewOverlay').hidden) closePreview(); else closeSettings();
  } else if (event.key === 'Tab') {
    const controls = [...dialog.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex="0"]')]
      .filter(element => element.getClientRects().length);
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }
});

function connectWorkspace() {
  if ($('storageWarning').hidden && !companySettingsPending)
    setEditorStatus('Načítám firemní evidenci…', 'pending');
  let last = {};
  const cloud = window.purCloud = PURWorkspaceSync.create({
    storage,
    onStatus(detail) {
      last = detail;
      const { message, error, conflict, pending } = detail;
      // A completed background sync cannot confirm local inputs that failed to save.
      if ($('storageWarning').hidden && !companySettingsPending) {
        setEditorStatus(message || (conflict ? 'Místní a firemní údaje se liší' : error ? 'Uložení do firemní evidence se nezdařilo' : pending ? 'Ukládám do firemní evidence…' : 'Koncept uložen ve firemní evidenci'),
          conflict ? 'conflict' : error ? 'error' : pending ? 'pending' : 'saved');
      }
      $('cloudWarning').hidden = !error;
      $('cloudMessage').textContent = message;
      $('cloudRetry').hidden = !!conflict;
      $('cloudRead').hidden = $('cloudWrite').hidden = !conflict;
      if ($('storageWarning').hidden) $('saveStatus').textContent = message;
      if (!pending && !error && $('archiveStatus').textContent.includes('Čekám na potvrzení'))
        $('archiveStatus').textContent = 'Nabídka uložena ve firemní evidenci.';
      window.dispatchEvent(new Event('pur-sync'));
      if ((!numberingReady && detail.bootstrapReady) || (!pending && !error && !conflict)) {
        // The successful read applies company rates before number allocation.
        // A conflicting upload is recoverable without waiting for that upload to succeed.
        numberingReady = true;
        Promise.resolve().then(() => ensureSharedNumber());
      }
    },
    onRestore() {
      if (localSavePending || companySettingsPending) {
        showStorageStatus({ ok: false, stale: true, warning: 'Místní neuložené změny zůstávají v této kartě. Před načtením aktuálních údajů stáhněte zálohu v Nastavení.' });
        renderArchive();
        return;
      }
      let current;
      try { current = PURStorage.load(storage, DEFAULT, today(), loadOptions({ selectId: state.draftMeta?.id })); }
      catch { current = PURStorage.load(storage, DEFAULT, today(), loadOptions()); }
      if (current.warning) return showStorageStatus({ ok: false, warning: current.warning });
      // Only a completely untouched first draft may adopt the first company tariff.
      // Once the user starts work, every draft keeps its own rate snapshot.
      if (startupDraft && !companySettingsPending && current.state.draftMeta?.id === startupDraft.id
          && quoteContent(state) === startupDraft.content && quoteContent(current.state) === startupDraft.content) {
        const latestRates = PURStorage.readSettings(storage, DEFAULT);
        if (JSON.stringify(latestRates) !== JSON.stringify(current.state.rates)) {
          current.state.rates = latestRates;
          const result = current.save(current.state);
          if (!result.ok || result.stale || result.warning) return showStorageStatus(result);
          workspaceChanged(result);
        }
        if (pristineStartupDraft?.id === startupDraft.id) pristineStartupDraft.content = quoteContent(current.state);
      }
      startupDraft = null;
      if (clientMode) {
        restoredDuringPresentation = current;
        return;
      }
      loaded = current;
      const refreshedSettings = companyRatesOr(current.state.rates);
      if (JSON.stringify(current.state) !== JSON.stringify(state)
          || (!companySettingsPending && JSON.stringify(refreshedSettings) !== JSON.stringify(settingsRates))) displayState(current.state);
      renderArchive();
    },
  });
  $('cloudRetry').onclick = () => cloud.flush();
  $('cloudRead').onclick = () => {
    if (!readyForDraftChange()) return;
    if (confirm('Převzít firemní verzi u rozdílných údajů? Přepíšete místní změny v konfliktu. Pro jistotu můžete nejdřív stáhnout zálohu v Nastavení.')) cloud.useRemote();
  };
  $('cloudWrite').onclick = () => {
    if (!readyForDraftChange()) return;
    if (confirm('Nahradit rozdílné firemní údaje místní verzí pro všechny obchodníky?')) cloud.useLocal();
  };
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden || last.pending || editorStatus.state === 'pending') cloud.flush();
  });
  return cloud;
}
const cloudSync = document.documentElement.hasAttribute('data-workspace') ? connectWorkspace() : null;
const panelEditor = document.documentElement.hasAttribute('data-panel-editor') && window.parent !== window;
let panelIntakeReady = false;
buildForm();
renderArchive();
if (!clientMode && document.documentElement.hasAttribute('data-protected')) {
  try {
    const raw=sessionStorage.getItem('pur-mail-intake');
    if(raw){sessionStorage.removeItem('pur-mail-intake');const m=JSON.parse(raw);
      if(confirm('Založit nový koncept z e-mailové poptávky? Původní koncept zůstane uložen.')){
        if(startNewOffer()){
          const next=copy(state);if(m.customer)next.job.customer=String(m.customer).slice(0,300);if(m.phone)next.job.customerPhone=String(m.phone).slice(0,300);if(m.place)next.job.address=String(m.place).slice(0,300);next.job.customerContactNote='';const from=String(m.from||'');const address=from.match(/<([^<>]+)>/)?.[1]||from;
          if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address))next.job.customerEmail=address.slice(0,254);
          if(!replaceState(next))throw Error('Koncept nelze uložit.');showWorkspaceTab('customer');panelIntakeReady=true;
          if((typeof location.search === 'string' && location.search.includes('editor=mail'))) openPurEditor(()=>location.assign('/mail-client?return=1'));
        }
      }
    }
  }catch(error){notify('Přenos poptávky se nezdařil.',true);}
}
if(panelEditor){
  window.addEventListener('message',async event=>{if(event.origin!==location.origin||event.source!==parent||event.data?.type!=='pur-calculator-close')return;let ok=false;try{ok=readyForDraftChange()&&save();if(ok&&cloudSync)await cloudSync.flush();}catch{ok=false;}parent.postMessage({type:'pur-calculator-close-result',ok},location.origin);});
  parent.postMessage({type:'pur-calculator-ready',ok:panelIntakeReady},location.origin);
}
if((typeof location.search === 'string' && location.search.includes('editor=mail')) && !document.getElementById('purEditorDialog')) location.replace('/mail-client?return=1');
// Default mail routing is performed before first paint by route-start.js.
let clientFrom;
try { clientFrom = window.sessionStorage?.getItem(clientTabKey); } catch { /* Storage is optional. */ }
if (!panelEditor && tabNames.includes(clientFrom)) setClientMode(true, clientFrom);
render();
if (loaded.warning) showStorageStatus({ ok: true, warning: loaded.warning });
else save();
if (cloudSync) {
  cloudReady = true;
  cloudSync.start({ preserveInitial: loaded.migrated }).then(() => ensureSharedNumber());
  window.addEventListener('online', () => {
    cloudSync.flush().then(() => ensureSharedNumber({ retry: true }));
  });
}

if ('serviceWorker' in navigator && window.isSecureContext && location.protocol !== 'file:' && !document.documentElement.hasAttribute('data-protected')) {
  let updateRequested = false;
  let reloading = false;
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    if (updateRequested && !reloading && !$('saveJob').hasAttribute('aria-busy') && save()) {
      reloading = true;
      location.reload();
    } else if (!reloading && navigator.serviceWorker.controller) {
      // Another tab may have accepted the update. Preserve this tab until its
      // user saves and reloads rather than silently discarding its current UI.
      $('updateNotice').hidden = false;
      $('updateApp').onclick = () => { if (readyForDraftChange() && save()) location.reload(); };
    }
  });
  window.addEventListener('load', async () => {
    try {
      const registration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
      const showUpdate = () => {
        if (!registration.waiting || !navigator.serviceWorker.controller) return;
        $('updateNotice').hidden = false;
        $('updateApp').onclick = () => {
          if (!readyForDraftChange() || !save()) return;
          updateRequested = true;
          if (registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
          else location.reload();
        };
      };
      showUpdate();
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing;
        worker?.addEventListener('statechange', () => { if (worker.state === 'installed') showUpdate(); });
      });
      // Recheck when an installed app returns after being open in the background.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void registration.update().catch(() => {});
      });
    } catch { notify('Offline režim zatím není připravený. Při dalším připojení stránku znovu načtěte.'); }
  });
}
