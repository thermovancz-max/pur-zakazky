(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else root.PURRouting = factory(root);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const KEY_STORAGE_KEY = 'pur-kalkulacka-mapy-key-v1';
  const LOOKUP_DELAY_MS = 650;
  const MAX_CHOICES = 5;
  const RESTRICTED_WARNING = 'Trasa zahrnuje místo s omezeným přístupem. Ověřte příjezd na stavbu.';
  const ERROR_MESSAGES = {
    KEY_REQUIRED: 'V Nastavení zadejte API klíč Mapy.com.',
    INVALID_QUERY: 'Zadejte adresu zakázky a výchozí město, každé nejvýše 150 znaků.',
    INVALID_POSITION: 'Vybrané místo nemá platné souřadnice. Vyhledejte je znovu.',
    INVALID_RESPONSE: 'Mapy.com vrátily neplatné údaje. Zkuste vyhledání znovu.',
    INVALID_REQUEST: 'Mapy.com nemohly zpracovat zadání. Zkontrolujte adresu a vybraná místa.',
    AUTHORIZATION: 'Mapy.com odmítly přístup. Zkontrolujte API klíč, povolené služby a doménu.',
    RATE_LIMIT: 'Mapy.com dočasně omezily požadavky. Zkuste to za chvíli.',
    NO_ROUTE: 'Mapy.com mezi vybranými místy nenašly silniční trasu.',
    NETWORK: 'Mapy.com jsou nedostupné. Zkontrolujte připojení a zkuste to znovu.',
    TIMEOUT: 'Mapy.com neodpověděly včas. Zkuste to znovu.',
    ABORTED: 'Vyhledání trasy bylo zrušeno.',
    NO_ORIGIN: 'Výchozí město se nepodařilo najít. Upřesněte je v Nastavení.',
    NO_DESTINATION: 'Adresa zakázky se nenašla. Upřesněte ulici, číslo domu nebo obec.',
  };

  const queryText = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  const queryFingerprint = value => queryText(value).normalize('NFC').toLocaleLowerCase('cs');
  const validNumber = value => Number.isFinite(value) && value >= 0;
  const missingDistance = value => value === null || value === undefined || value === '' || Number.isNaN(value);
  const validPosition = value => value && Number.isFinite(value.lon) && Math.abs(value.lon) <= 180
    && Number.isFinite(value.lat) && Math.abs(value.lat) <= 90;
  const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);

  function emptyRoute() {
    return {
      originQuery: '', destinationQuery: '', originName: '', destinationName: '',
      startLon: null, startLat: null, endLon: null, endLat: null,
      lengthMeters: null, durationSeconds: null, calculatedAt: '', restricted: false,
    };
  }

  function routeIsValid(job, rates) {
    const route = job.route;
    return job.distanceSource === 'mapy' && route && typeof route === 'object'
      && queryFingerprint(route.originQuery) === queryFingerprint(rates.originAddress)
      && queryFingerprint(route.destinationQuery) === queryFingerprint(job.address)
      && Boolean(queryText(route.originQuery)) && Boolean(queryText(route.destinationQuery))
      && Boolean(queryText(route.originName)) && Boolean(queryText(route.destinationName))
      && validNumber(route.lengthMeters) && validNumber(route.durationSeconds)
      && job.distance === route.lengthMeters / 1000
      && validPosition({ lon: route.startLon, lat: route.startLat })
      && validPosition({ lon: route.endLon, lat: route.endLat })
      && typeof route.restricted === 'boolean'
      && typeof route.calculatedAt === 'string'
      && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(route.calculatedAt)
      && Number.isFinite(Date.parse(route.calculatedAt));
  }

  // This prevents accidental use on a copy of the site. Mapy.com must enforce
  // the actual referer and service restrictions on the public web key.
  function sharedKeyFor(config, location) {
    if (!config || !location?.origin || config.origin !== location.origin) return '';
    const local = location.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(location.hostname);
    if (location.protocol !== 'https:' && !local) return '';
    return typeof config.apiKey === 'string' && /^[\x21-\x7e]+$/.test(config.apiKey) ? config.apiKey : '';
  }

  function createController(options) {
    const { document, getState, api, onChange, onOpenSettings } = options;
    let storage;
    let storageReadable = false;
    const server = options.mapyConfig?.server === true;
    const serverSession = server && document.documentElement?.hasAttribute('data-protected');
    const sharedKey = server ? '' : sharedKeyFor(options.mapyConfig, options.location);
    const sharedAccess = server || Boolean(sharedKey);
    let personalKey = '';
    const canRoute = () => Boolean(personalKey) || sharedAccess;
    const requestOptions = task => ({
      apiKey: task.key, viaServer: server && !task.key, serverSession, signal: task.controller.signal,
    });
    let possiblyStoredKey = false;
    let keyStatus = '';
    let generation = 0;
    let active = null;
    let feedback = null;
    let queued = null;
    let lastLookup = null;
    let originCache = null;
    const listeners = [];
    const element = id => document.getElementById(id);

    // Keep credentials outside the serializable application state and outside HTML.
    try {
      storage = options.storage === undefined ? root.localStorage : options.storage;
      if (typeof storage?.getItem !== 'function') throw new Error('unavailable');
      const saved = storage.getItem(KEY_STORAGE_KEY);
      storageReadable = true;
      possiblyStoredKey = Boolean(saved);
      if (typeof saved === 'string' && saved.trim() && !/[\r\n]/.test(saved)) personalKey = saved.trim();
      else if (saved) keyStatus = 'Uložený klíč nelze použít. Vložte nový API klíč.';
    } catch {
      keyStatus = 'Úložiště prohlížeče není dostupné. Vložený klíč bude platit jen do obnovení této stránky.';
    }

    function snapshot() {
      const { job, rates } = getState();
      return { job, originQuery: queryText(rates.originAddress), destinationQuery: queryText(job.address), key: personalKey || sharedKey, id: generation };
    }

    function matches(task) {
      const current = snapshot();
      return task && current.id === task.id && current.job === task.job && current.key === task.key
        && current.originQuery === task.originQuery && current.destinationQuery === task.destinationQuery;
    }

    function isCurrent(task) {
      return active === task && matches(task) && !task.controller.signal.aborted
        && task.job.distanceSource === 'mapy' && missingDistance(task.job.distance);
    }

    function clearCandidates() {
      const container = element('routeCandidates');
      if (container) { container.innerHTML = ''; container.hidden = true; }
    }

    function clearQueued() {
      if (queued) root.clearTimeout(queued.timer);
      queued = null;
    }

    function cancel() {
      clearQueued();
      generation += 1;
      const previous = active;
      active = null;
      feedback = null;
      lastLookup = null;
      previous?.controller.abort();
      clearCandidates();
    }

    function canAutomaticallyLoad() {
      const { job, rates } = getState();
      const address = queryText(job.address);
      const origin = queryText(rates.originAddress);
      return canRoute() && missingDistance(job.distance) && address.length >= 3
        && address.length <= 150 && origin.length > 0 && origin.length <= 150;
    }

    function flushAutomatic() {
      clearQueued();
      if (!canAutomaticallyLoad()) return Promise.resolve(null);
      if (active && isCurrent(active)) return active.promise || Promise.resolve(null);
      // Leaving the same address field after a completed failure must not spend
      // another request. A deliberate click on the reload button can retry it.
      if (lastLookup && matches(lastLookup)) return Promise.resolve(null);
      return requestRoute();
    }

    function scheduleAutomatic() {
      clearQueued();
      if (!canAutomaticallyLoad()) return;
      const pending = { ...snapshot(), timer: null };
      pending.timer = root.setTimeout(() => {
        if (queued !== pending) return;
        queued = null;
        if (matches(pending)) void flushAutomatic();
      }, LOOKUP_DELAY_MS);
      queued = pending;
    }

    function clearDistance(job) {
      job.distance = null;
      job.route = emptyRoute();
      job.distanceSource = canRoute() ? 'mapy' : 'manual';
      const input = element('job_distance');
      if (input) input.value = '';
    }

    function setFeedback(text, state = 'error') {
      feedback = { ...snapshot(), text, state };
    }

    function changed() {
      if (typeof onChange === 'function') onChange();
      render();
    }

    function displayName(candidate) {
      return candidate.location ? `${candidate.name}, ${candidate.location}` : candidate.name;
    }

    function validateCandidates(value, municipalitiesOnly) {
      if (!Array.isArray(value) || value.length > 15 || value.some(candidate => !candidate
        || !queryText(candidate.name) || typeof candidate.location !== 'string'
        || typeof candidate.label !== 'string' || !validPosition(candidate.position)
        || (municipalitiesOnly && candidate.type !== 'regional.municipality'))) {
        throw { code: 'INVALID_RESPONSE' };
      }
      return value;
    }

    function showCandidates(task) {
      const container = element('routeCandidates');
      if (!container) return;
      const role = task.origin ? 'destination' : 'origin';
      const candidates = role === 'origin' ? task.origins : task.destinations;
      const label = role === 'origin' ? 'Výchozí město' : 'Místo zakázky';
      container.innerHTML = `<div class="routeChoiceList" role="group" aria-label="${label}">
        ${candidates.slice(0, MAX_CHOICES).map((candidate, index) => `<button type="button" class="btn routeChoice" data-route-role="${role}" data-route-index="${index}">
          <span class="routeChoiceName">${escapeHtml(candidate.name)}</span>
          <span class="routeChoiceLocation">${escapeHtml(candidate.location)}${candidate.label ? ` · ${escapeHtml(candidate.label)}` : ''}</span>
        </button>`).join('')}
      </div>`;
      container.hidden = false;
    }

    function fail(task, error) {
      if (!isCurrent(task)) return null;
      active = null;
      task.controller.abort();
      clearCandidates();
      // Only fixed messages may reach the UI; errors may contain URLs or credentials.
      const code = error?.name === 'AbortError' ? 'ABORTED' : error?.code;
      const message = Object.prototype.hasOwnProperty.call(ERROR_MESSAGES, code) ? ERROR_MESSAGES[code] : ERROR_MESSAGES.NETWORK;
      const previous = task.previousResult;
      if (previous && routeIsValid({
        address: task.job.address, distance: previous.distance, distanceSource: 'mapy', route: previous.route,
      }, getState().rates)) {
        task.job.distance = previous.distance;
        task.job.distanceSource = 'mapy';
        task.job.route = previous.route;
        const input = element('job_distance');
        if (input) input.value = String(previous.distance);
        const distanceText = previous.distance.toLocaleString('cs-CZ', { maximumFractionDigits: 3 });
        const warning = `Načtení se nezdařilo; ponechána poslední uložená vzdálenost ${distanceText} km (${previous.route.originName} → ${previous.route.destinationName}). ${message}`;
        setFeedback(warning, 'warning');
        changed();
      } else {
        setFeedback(message);
        render();
      }
      return null;
    }

    async function routeSelected(task, origin, destination) {
      if (!isCurrent(task)) return null;
      task.phase = 'routing';
      clearCandidates();
      render();
      try {
        const result = await api.route(origin.position, destination.position, requestOptions(task));
        if (!isCurrent(task)) return null;
        if (!result || !validNumber(result.lengthMeters) || !validNumber(result.durationSeconds)
          || result.distanceKm !== result.lengthMeters / 1000 || typeof result.restricted !== 'boolean') {
          throw { code: 'INVALID_RESPONSE' };
        }
        task.job.distance = result.distanceKm;
        task.job.distanceSource = 'mapy';
        task.job.route = {
          originQuery: task.originQuery, destinationQuery: task.destinationQuery,
          originName: displayName(origin), destinationName: displayName(destination),
          startLon: origin.position.lon, startLat: origin.position.lat,
          endLon: destination.position.lon, endLat: destination.position.lat,
          lengthMeters: result.lengthMeters, durationSeconds: result.durationSeconds,
          calculatedAt: new Date().toISOString(), restricted: result.restricted,
        };
        active = null;
        feedback = null;
        const input = element('job_distance');
        if (input) input.value = String(result.distanceKm);
        changed();
        return result;
      } catch (error) { return fail(task, error); }
    }

    async function lookup(task) {
      try {
        const cachedOrigin = originCache && originCache.key === task.key
          && originCache.query === queryFingerprint(task.originQuery) ? originCache : null;
        const [origins, destinations] = await Promise.all([
          cachedOrigin ? Promise.resolve(cachedOrigin.candidates)
            : api.geocode(task.originQuery, { ...requestOptions(task), municipalitiesOnly: true }),
          api.geocode(task.destinationQuery, requestOptions(task)),
        ]);
        if (!isCurrent(task)) return null;
        task.origins = validateCandidates(origins, true);
        task.destinations = validateCandidates(destinations, false);
        if (!task.origins.length) throw { code: 'NO_ORIGIN' };
        originCache = { key: task.key, query: queryFingerprint(task.originQuery), candidates: task.origins,
          selected: cachedOrigin?.selected || null };
        if (!task.destinations.length) throw { code: 'NO_DESTINATION' };
        const exact = originCache.selected || api.findExactMunicipality(task.origins, task.originQuery);
        task.origin = task.origins.includes(exact) ? exact : null;
        const exactDestination = api.findExactMunicipality(task.destinations, task.destinationQuery);
        task.destination = task.destinations.includes(exactDestination) ? exactDestination
          : task.destinations.length === 1 ? task.destinations[0] : null;
        if (task.origin && task.destination) return await routeSelected(task, task.origin, task.destination);
        task.phase = 'choice';
        showCandidates(task);
        render();
        return null;
      } catch (error) { return fail(task, error); }
    }

    function requestRoute() {
      clearQueued();
      if (active && isCurrent(active)) return active.promise || Promise.resolve(null);
      cancel();
      if (!canRoute()) {
        setFeedback(ERROR_MESSAGES.KEY_REQUIRED);
        render();
        if (typeof onOpenSettings === 'function') onOpenSettings();
        const settings = element('mapySettings');
        if (settings) settings.open = true;
        element('mapyApiKey')?.focus();
        return Promise.resolve(null);
      }
      const task = { ...snapshot(), controller: new AbortController(), phase: 'geocoding', promise: null };
      if (!task.originQuery || !task.destinationQuery || task.originQuery.length > 150 || task.destinationQuery.length > 150) {
        setFeedback(ERROR_MESSAGES.INVALID_QUERY);
        render();
        return Promise.resolve(null);
      }
      // A failed refresh of the same route must not erase a verified saved distance.
      // Restoration still passes isCurrent(), so later user edits always take priority.
      task.previousResult = routeIsValid(task.job, getState().rates)
        ? { distance: task.job.distance, route: { ...task.job.route } } : null;
      active = task;
      lastLookup = task;
      clearDistance(task.job);
      changed();
      if (!isCurrent(task)) return Promise.resolve(null);
      task.promise = lookup(task);
      return task.promise;
    }

    function chooseCandidate(role, index) {
      const task = active;
      if (!task || !isCurrent(task) || task.phase !== 'choice') return Promise.resolve(null);
      const expectedRole = task.origin ? 'destination' : 'origin';
      if (role !== expectedRole || !/^[0-4]$/.test(index || '')) return Promise.resolve(null);
      const candidates = role === 'origin' ? task.origins : task.destinations;
      const selected = candidates[Number(index)];
      if (!selected) return Promise.resolve(null);
      task[role] = selected;
      if (role === 'origin' && originCache?.key === task.key
        && originCache.query === queryFingerprint(task.originQuery)) {
        originCache.selected = selected;
      }
      feedback = null;
      if (task.origin && task.destination) task.promise = routeSelected(task, task.origin, task.destination);
      else { showCandidates(task); render(); }
      return task.promise;
    }

    function saveKey() {
      const input = element('mapyApiKey');
      const value = typeof input?.value === 'string' ? input.value.trim() : '';
      if (input) input.value = '';
      if (!value || /[\r\n]/.test(value)) {
        keyStatus = 'Nejprve vložte platný API klíč Mapy.com.';
        render();
        return;
      }
      cancel();
      originCache = null;
      personalKey = value;
      try {
        if (!storageReadable || typeof storage?.setItem !== 'function') throw new Error('unavailable');
        storage.setItem(KEY_STORAGE_KEY, personalKey);
        possiblyStoredKey = true;
        keyStatus = '';
      } catch {
        keyStatus = 'Klíč se nepodařilo uložit. Použije se jen do obnovení této stránky.';
      }
      render();
      if (canAutomaticallyLoad()) void flushAutomatic();
    }

    function removeKey() {
      cancel();
      originCache = null;
      personalKey = '';
      const input = element('mapyApiKey');
      if (input) input.value = '';
      try {
        if (!storageReadable || typeof storage?.removeItem !== 'function') throw new Error('unavailable');
        storage.removeItem(KEY_STORAGE_KEY);
        possiblyStoredKey = false;
        keyStatus = sharedAccess ? '' : 'API klíč byl odstraněn.';
      } catch {
        keyStatus = possiblyStoredKey
          ? 'Klíč je odstraněn z otevřené stránky. Z úložiště se jej nepodařilo smazat; po obnovení stránky se může vrátit.'
          : 'Klíč je odstraněn z otevřené stránky. Úložiště prohlížeče není dostupné.';
      }
      render();
    }

    function handleInput(scope, key) {
      const { job } = getState();
      if (scope === 'job' && key === 'address') {
        cancel();
        clearDistance(job);
        scheduleAutomatic();
      } else if (scope === 'rates' && key === 'originAddress') {
        const wasMapy = job.distanceSource === 'mapy' || Boolean(active);
        cancel();
        originCache = null;
        if (wasMapy) { clearDistance(job); scheduleAutomatic(); }
      } else if (scope === 'job' && key === 'distance') {
        cancel();
        job.distanceSource = 'manual';
        job.route = emptyRoute();
      }
    }

    function render() {
      if (active && !isCurrent(active)) cancel();
      if (queued && (!matches(queued) || !canAutomaticallyLoad())) clearQueued();
      if (feedback && !matches(feedback)) feedback = null;
      const { job, rates } = getState();
      const origin = element('routeOriginName');
      if (origin) origin.textContent = queryText(rates.originAddress) || 'Doplňte výchozí město v Nastavení';
      const keyInput = element('mapyApiKey');
      if (keyInput) {
        keyInput.type = 'password';
        keyInput.setAttribute('autocomplete', 'off');
        keyInput.setAttribute('spellcheck', 'false');
      }
      const keyInfo = element('mapyKeyStatus');
      if (keyInfo) {
        const source = personalKey
          ? (sharedAccess ? 'Používáte vlastní klíč. Po odebrání se použije společný.' : 'Používáte vlastní klíč.')
          : (sharedAccess ? 'Používá se společný klíč Mapy.com.' : '');
        keyInfo.textContent = [source, keyStatus].filter(Boolean).join(' ') || 'API klíč zatím není vložen.';
      }
      const removeButton = element('removeMapyKey');
      if (removeButton) {
        removeButton.disabled = !personalKey && !possiblyStoredKey;
        removeButton.hidden = !personalKey && !possiblyStoredKey;
      }
      const button = element('calculateRoute');
      if (button) button.disabled = Boolean(active);

      let text;
      let state;
      let details = '';
      let warning = feedback?.text || '';
      const savedRoute = routeIsValid(job, rates);
      if (active) {
        state = active.phase === 'choice' ? 'choice' : 'pending';
        text = active.phase === 'geocoding' ? 'Načítám adresu…'
          : active.phase === 'routing' ? 'Počítám trasu…'
            : active.origin ? 'Vyberte místo zakázky.' : 'Vyberte výchozí město.';
      } else if (queued) {
        state = 'pending';
        text = 'Načítám adresu…';
      } else if (savedRoute) {
        const route = job.route;
        const minutes = Math.ceil(route.durationSeconds / 60);
        const duration = minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
        text = `Mapy.com · ${route.destinationName} · asi ${duration}`;
        details = `${route.originName} → ${route.destinationName}; ${job.distance.toLocaleString('cs-CZ', { maximumFractionDigits: 3 })} km jedním směrem, přibližně ${duration} jízdy.`;
        if (route.restricted) warning += `${warning ? ' ' : ''}${RESTRICTED_WARNING}`;
        state = warning ? 'warning' : 'ready';
      } else if (feedback) {
        text = 'Dojezd není načtený.';
        state = feedback.state;
      } else if (job.distanceSource === 'manual' && !missingDistance(job.distance)) {
        text = 'Vzdálenost zadaná ručně.';
        details = canRoute() ? 'Z Mapy.com ji můžete načíst znovu.' : 'Pro Mapy.com vložte klíč v Nastavení.';
        state = 'manual';
      } else {
        text = canRoute() ? 'Zadejte adresu zakázky.' : 'Zadejte km nebo vložte klíč Mapy.com.';
        state = 'idle';
      }
      const detailsElement = element('routeDetailsText');
      if (detailsElement) { detailsElement.textContent = details; detailsElement.hidden = !details; }
      else if (details) text += ` ${details}`;
      const warningElement = element('routeWarning');
      if (warningElement) { warningElement.textContent = warning; warningElement.hidden = !warning; }
      else if (warning) text += ` ${warning}`;
      const status = element('routeStatus');
      if (status) {
        status.textContent = text;
        status.dataset.state = state;
        status.dataset.source = job.distanceSource === 'mapy' ? 'mapy' : 'manual';
        status.setAttribute('aria-busy', queued || (active && active.phase !== 'choice') ? 'true' : 'false');
      }
      const distance = element('job_distance');
      if (distance) distance.dataset.source = job.distanceSource === 'mapy' ? 'mapy' : 'manual';
    }

    function listen(id, type, listener) {
      const target = element(id);
      if (!target) return;
      target.addEventListener(type, listener);
      listeners.push(() => target.removeEventListener(type, listener));
    }

    function attach() {
      cancel();
      for (const remove of listeners.splice(0)) remove();
      const { job, rates } = getState();
      if (job.distanceSource === 'mapy' && !routeIsValid(job, rates)) clearDistance(job);
      if (job.distanceSource !== 'mapy') job.route = emptyRoute();
      const distance = element('job_distance');
      if (distance) distance.value = missingDistance(job.distance) ? '' : String(job.distance);
      const keyInput = element('mapyApiKey');
      if (keyInput) keyInput.value = '';
      listen('calculateRoute', 'click', event => { event.preventDefault(); void requestRoute(); });
      listen('job_address', 'blur', () => { void flushAutomatic(); });
      listen('rates_originAddress', 'blur', () => { void flushAutomatic(); });
      listen('job_address', 'keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void flushAutomatic(); }
      });
      listen('saveMapyKey', 'click', event => { event.preventDefault(); saveKey(); });
      listen('removeMapyKey', 'click', event => { event.preventDefault(); removeKey(); });
      listen('mapyApiKey', 'keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); saveKey(); }
      });
      listen('routeCandidates', 'click', event => {
        const choice = event.target.closest?.('[data-route-role][data-route-index]');
        if (choice) { event.preventDefault(); void chooseCandidate(choice.dataset.routeRole, choice.dataset.routeIndex); }
      });
      render();
    }

    return { attach, handleInput, render, requestRoute };
  }

  return { createController, KEY_STORAGE_KEY };
});
