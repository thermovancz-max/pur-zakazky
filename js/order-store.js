// A job keeps the accepted commercial and technical values, independently of the live calculator.
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports)
    module.exports = factory(require('./calculator.js'), require('./offers.js'), require('./customer-contact.js'));
  else root.PUROrders = factory(root.PURCalculator, root.PUROffers, root.PURCustomerContact);
})(globalThis, function (calc, offers, contactTools) {
  'use strict';
  function offerVersion(record) {
    if (!record || typeof record.id !== 'string' || !Number.isSafeInteger(record.revision) || record.revision < 1) return null;
    return { archiveId: record.id, seriesId: record.seriesId || null, revision: record.revision,
      label: 'V' + String(record.revision).padStart(2, '0'), versionId: record.versionId || '', createdAt: record.savedAt || '' };
  }
  function acceptedOfferVersion(record, archive = []) {
    const saved = record?.s?.offerVersion;
    if (saved && typeof saved.archiveId === 'string' && Number.isSafeInteger(saved.revision) && saved.revision > 0)
      return structuredClone(saved);
    return offerVersion(archive.find(item => item.id === record?.archiveId));
  }
  function contractSnapshot(record) {
    const f = record.form;
    return structuredClone({ version: 1, source: record.s, accepted: String(record.accepted || ''),
      no: f.no || '', billing: f.billing || '', contractTerm: f.contractTerm || '', extra: f.extra || '',
      template: record.contractTemplate || '', bank: record.model?.bank || '' });
  }
  const stable = value => JSON.stringify(value, (key, entry) => entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.keys(entry).sort().map(name => [name, entry[name]])) : entry);
  function signedContractReview(record) {
    const document = record.documents?.findLast(file => file.kind === 'contract');
    if (!document) return null;
    const current = contractSnapshot(record);
    const reviewed = record.contractReconciliations?.findLast(item => item.documentId === document.id && stable(item.snapshot) === stable(current));
    const snapshot = reviewed?.snapshot || document.contractSnapshot;
    return { document, current, snapshot, confirmed: Boolean(snapshot && stable(snapshot) === stable(current)) };
  }
  function snapshot(state, archived, versionRecord) {
    const { job, rates } = state;
    const c = calc.calculate(job, rates);
    if (c.errors.length) throw Error(c.errors[0]);
    const version = offerVersion(versionRecord);
    const m = offers.createOffer(job, rates, c, calc.compareVariants(job, rates),
      version ? { revision: version } : {});
    for (const [field, value, label] of [
      ['number', m.number, 'číslo nabídky'],
      ['date', m.issued, 'platné datum nabídky'],
      ['customer', m.customer.name, 'zákazníka'],
      ['address', m.customer.worksite, 'místo realizace'],
      ['supplierProfile', m.supplier.ico && m.supplier.name, 'dodavatele'],
    ])
      if (!value) {
        throw Object.assign(Error('Pro smlouvu doplňte ' + label + '.'), { field });
      }
    if (
      archived &&
      ['price', 'total', 'advance', 'advancePercent', 'balance'].some(
        (k) => (archived[k] ?? null) !== (m.totals[k] ?? null)
      )
    ) {
      throw Error(
        'Uložené částky se liší od přepočtu. Zkontrolujte původní PDF a vytvořte novou verzi nabídky.'
      );
    }
    const a = m.scope;
    const s = {
      client: m.customer,
      supplier: m.supplier,
      no: m.number,
      issued: m.issued,
      title: m.subtitle,
      type: a.ursa ? 'URSA' : 'PUR',
      qty: a.cycles ?? a.volume ?? a.area,
      u: a.cycles != null ? 'cyklů' : a.volume != null ? 'm³' : 'm²',
      rate: a.baseRate,
      depth: a.thickness,
      material: a.ursa
        ? m.subtitle
        : a.layers.map((l) => l.name + ' ' + l.mm.toLocaleString('cs-CZ') + ' mm').join(' + '),
      details: [a.construction, a.detail, a.method, a.condition, a.cover, a.finish]
        .filter(Boolean)
        .join(' · '),
      finalDepth: a.finalMm,
      totals: m.totals,
      terms: m.terms,
      ...(version ? { offerVersion: version } : {}),
      adjustment: c.adjustment || 0,
      surcharge: c.surcharge || 0,
      plan: {
        hours: c.normHours,
        days: c.reserve,
        kg: c.kg,
        ...(a.ursa ? { packs: c.packCount } : { iso: c.iso, poly: c.poly, cycles: c.cycles }),
      },
    };
    return structuredClone({
      s,
      model: m,
      input: state,
      estimate: {
        cost: c.cost,
        commission: c.commission,
        profit: calc.roundMoney(c.contribution),
        margin: c.margin,
      },
    });
  }

  function create(source, accepted, id = crypto.randomUUID()) {
    const s = source.s;
    return {
      ...source,
      id,
      version: 0,
      phase: 1,
      accepted,
      events: [],
      documents: [],
      reference: 'Z-' + s.no.replace(/^N-/, '') + '-' + id.slice(0, 5).toUpperCase(),
      sourceKey: JSON.stringify([s.supplier.ico, s.no.toLowerCase()]),
      form: {
        no: 'S-' + s.no.replace(/^N-/, ''),
        billing: s.client.address,
        contractTerm: '',
        from: '',
        to: '',
        time: '',
        team: '',
        extra: '',
        workDate: '',
        hours: '',
        done: '',
        depth: '',
        scopeConfirmation: '',
        iso: '',
        poly: '',
        cycles: '',
        packs: '',
        rest: '',
        change: '',
        by: '',
        outcome: '',
        remark: '',
        customerStatement: '',
        due: '',
        person: s.client.name,
        delivery: '',
        actualCost: '',
      },
    };
  }

  function conflict(cases, record) {
    const f = record.visit || record.form;
    if (!f.from || !f.to || f.from > f.to) return [];
    return cases.filter((c) => {
      const visit = c.visit || c.form;
      return (
        c.id !== record.id &&
        c.phase < 4 &&
        !c.cancelled &&
        visit.from &&
        visit.to &&
        visit.from <= f.to &&
        visit.to >= f.from
      );
    });
  }
  function scheduleOverlaps(cases, record) {
    const visit = record.visit || record.form || {};
    const normalizeTeam = (value) => String(value || '').trim().toLocaleLowerCase('cs').replace(/\s+/g, ' ');
    const team = normalizeTeam(visit.team);
    return conflict(cases, record).map((job) => {
      const other = job.visit || job.form || {};
      const sameWorker = Boolean(visit.workerId && other.workerId && visit.workerId === other.workerId);
      const sameTeam = Boolean(team && normalizeTeam(other.team) === team);
      return { job, collision: sameWorker || sameTeam, unassigned: !(visit.workerId || team) || !(other.workerId || normalizeTeam(other.team)) };
    });
  }
  function stateStyle(record) {
    if (record.cancelled) return 'cancelled';
    if (record.phase === 1) return 'draft';
    if (record.phase < 4) return record.phase === 3 ? 'waiting' : 'active';
    return record.form?.outcome === 'refused' ? 'refused' : record.form?.outcome === 'defect' ? 'defect' : 'done';
  }
  function scopeConfirmation(form) {
    return JSON.stringify([String(form.done || ''), String(form.depth || ''), String(form.workDate || '')]);
  }
  function confirmedScope(record) {
    if (record.phase === 4) return true;
    const form = record.form;
    return Boolean(form.done && form.depth && form.workDate && form.scopeConfirmation === scopeConfirmation(form));
  }
  function contactLinks(contact, worksite) {
    const client = contact && typeof contact === 'object' ? contact : { contact };
    const parts = contactTools.customerContact({ contact: client.contact, customerPhone: client.phone,
      customerEmail: client.email, customerContactNote: client.contactNote });
    // Explicit empty structured fields never fall back to a previous combined contact.
    const dial = parts.phone.replace(/[ ()\u00a0.-]/g, '').replace(/^00/, '+');
    const phone = /^(?:\+[1-9]\d{8,14}|\d{9})$/.test(dial) ? dial : '';
    const email = /^[^@\s?&#,;<>]+@[^@\s?&#,;<>]+\.[a-z]{2,}$/i.test(parts.email) ? parts.email : '';
    const place = String(worksite ?? client.worksite ?? '').trim();
    return { phone, email, tel: phone ? 'tel:' + phone : '', map: place ? 'https://mapy.com/zakladni?q=' + encodeURIComponent(place) : '' };
  }
  function evaluation(c) {
    const raw = String(c.form.actualCost ?? '').trim();
    const cost = Number(raw.replace(',', '.'));
    if (!raw || !Number.isFinite(cost) || cost < 0) return null;
    const net = c.s.totals.price;
    const profit = calc.roundMoney(net - cost);
    return { profit, margin: net ? profit / net : null };
  }

  // Metadata and the exact binary documents commit in the same transaction.
  // Never rely on a list index or overwrite a stale tab's changes.
  function repository(name, options = {}) {
    const selected = options.context || globalThis.PURBackup?.context();
    const databaseName = selected?.databaseName(name) || name;
    const driver = options.indexedDB || globalThis.indexedDB || globalThis.window?.indexedDB;
    const check = () => selected?.assertCurrent();
    let ready;
    const db = () =>
      (ready ??= new Promise((resolve, reject) => {
        if (!driver) return reject(Error('Úložiště zakázek není dostupné.'));
        const req = driver.open(databaseName, 1);
        req.onupgradeneeded = () => {
          const table = req.result.createObjectStore('jobs', { keyPath: 'id' });
          table.createIndex('source', 'sourceKey', { unique: true });
          req.result.createObjectStore('files', { keyPath: 'id' });
        };
        req.onsuccess = () => {
          req.result.onversionchange = () => req.result.close();
          resolve(req.result);
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(Error('Zavřete ostatní okna kalkulačky a načtěte stránku znovu.'));
      }).catch((err) => {
        ready = null;
        throw err;
      }));
    async function read(table, key) {
      check();
      const conn = await db();
      check();
      return new Promise((resolve, reject) => {
        const store = conn.transaction(table).objectStore(table);
        const req = key ? store.get(key) : store.getAll();
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
    }
    async function commit(record, attachments = [], { fromEvidence = false } = {}) {
      check();
      const conn = await db();
      check();
      return new Promise((resolve, reject) => {
        const tx = conn.transaction(['jobs', 'files'], 'readwrite');
        const jobs = tx.objectStore('jobs');
        let issue;
        tx.oncomplete = () => resolve(record.version + 1);
        tx.onabort = () =>
          reject(
            issue ||
              (tx.error?.name === 'ConstraintError'
                ? Error('Číslo nabídky již má zakázku. Otevřete její uloženou verzi.')
                : Error('Uložení selhalo. Zkontrolujte volné místo v prohlížeči.'))
          );
        const req = jobs.get(record.id);
        req.onsuccess = () => {
          const current = req.result;
          if ((current?.version ?? 0) !== record.version) {
            issue = Error('Zakázku mezitím změnilo jiné okno. Zkopírujte rozepsané údaje a obnovte stránku.');
            tx.abort();
            return;
          }
          const newerEvidence =
            current?.evidence && current.evidence.version > (record.evidence?.version || 0);
          if (fromEvidence && newerEvidence) {
            issue = Error('Zakázka v evidenci mezitím dostala novější verzi. Načtěte ji znovu.');
            tx.abort();
            return;
          }
          try {
            for (const file of attachments) {
              if (!file.blob?.size) throw Error('Prázdný soubor nelze uložit.');
              tx.objectStore('files').add(file);
            }
            const next = { ...record, version: record.version + 1 };
            if (newerEvidence) next.evidence = current.evidence;
            jobs.put(next);
          } catch (err) {
            issue = err;
            tx.abort();
          }
        };
      });
    }
    async function markArchived(id, evidence) {
      check();
      const conn = await db();
      check();
      return new Promise((resolve, reject) => {
        const tx = conn.transaction('jobs', 'readwrite');
        const jobs = tx.objectStore('jobs');
        const request = jobs.get(id);
        let current;
        tx.oncomplete = () => resolve(current);
        tx.onabort = () =>
          reject(tx.error || Error('Stav firemního uložení se nepodařilo uložit v prohlížeči.'));
        request.onsuccess = () => {
          const record = request.result;
          if (!record || record.version < evidence.localVersion) return tx.abort();
          current = record.evidence;
          if (!current || current.version < evidence.version) {
            current = evidence;
            jobs.put({ ...record, evidence });
          }
        };
      });
    }
    async function backupSnapshot() {
      check();
      const conn = await db();
      check();
      return new Promise((resolve, reject) => {
        const tx = conn.transaction(['jobs', 'files'], 'readonly');
        const jobs = tx.objectStore('jobs').getAll(), files = tx.objectStore('files').getAll();
        tx.oncomplete = () => resolve({ records: jobs.result, files: files.result });
        tx.onabort = () => reject(tx.error || Error('Úplný obsah zakázek se nepodařilo načíst.'));
      });
    }
    async function importSnapshot(snapshot) {
      if (!selected?.staging) throw Error('Úplnou obnovu lze zapsat pouze do nové nepoužívané kopie.');
      if (!Array.isArray(snapshot?.records) || !Array.isArray(snapshot.files) ||
          new Set(snapshot.records.map(record => record.id)).size !== snapshot.records.length ||
          new Set(snapshot.files.map(file => file.id)).size !== snapshot.files.length ||
          snapshot.files.some(file => !file.id || !file.blob?.size)) throw Error('Neplatný obsah připravené obnovy.');
      const conn = await db();
      return new Promise((resolve, reject) => {
        const tx = conn.transaction(['jobs', 'files'], 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || Error('Úplnou kopii zakázek se nepodařilo uložit.'));
        try {
          const jobs = tx.objectStore('jobs'), files = tx.objectStore('files');
          jobs.clear(); files.clear();
          for (const record of snapshot.records) jobs.add(record);
          for (const file of snapshot.files) files.add(file);
        } catch { tx.abort(); }
      });
    }
    async function destroy() {
      if (!selected?.staging) throw Error('Aktivní úložiště zakázek nelze odstranit.');
      const conn = await db(); conn.close(); ready = undefined;
      return new Promise((resolve, reject) => {
        const request = driver.deleteDatabase(databaseName);
        request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
        request.onblocked = () => reject(Error('Dočasnou kopii blokuje jiné okno.'));
      });
    }
    return {
      name: databaseName, baseName: name, snapshot: backupSnapshot, importSnapshot, destroy,
      commit,
      markArchived,
      all: () => read('jobs'),
      get: (id) => read('jobs', id),
      file: (id) => read('files', id),
    };
  }
  // A local and a shared revision have independent counters. A new remote
  // revision can replace a clean copy only, never unsaved local edits.
  // Read-only comparison; arrays remain atomic to avoid misleading merges of payments/documents.
  function compareVersions(local, remote) {
    const out=[];
    const canonical=v=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])):x);
    const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
    function walk(a,b,path){
      if(canonical(a)===canonical(b))return;
      if(plain(a)&&plain(b)){
        for(const k of [...new Set([...Object.keys(a),...Object.keys(b)])].sort()){
          if(!path&&['version','evidence'].includes(k))continue;
          walk(Object.hasOwn(a,k)?a[k]:undefined,Object.hasOwn(b,k)?b[k]:undefined,path?path+'.'+k:k);
        }
      }else out.push({path,local:a,remote:b});
    }
    walk(local,remote,'');return out;
  }
  function syncInfo(local, remote, checked) {
    if (!local) return { text: 'Ve firemní evidenci', remote: true };
    const saved = local.evidence;
    const dirty = !saved || saved.localVersion !== local.version;
    if (remote && remote.version > (saved?.version || 0)) {
      if (dirty) return { text: 'Místní i firemní změny', conflict: true, pending: true };
      return { text: 'Novější firemní verze', remote: true };
    }
    if (!saved) return { text: 'Jen v prohlížeči', pending: true };
    if (dirty) return { text: 'Změny jen v prohlížeči', pending: true };
    if (!checked) return { text: 'Uloženo dříve · nyní neověřeno' };
    if (remote?.version !== saved.version) return { text: 'Uložení nelze ověřit', pending: true };
    return { text: 'Ve firemní evidenci' };
  }

  function registerRows(cases, summaries, archive) {
    const locals = new Map(cases.map(c => [c.id, c]));
    const shared = new Map((summaries || []).map(c => [c.id, c]));
    const sources = new Map(cases.map(c => [c.sourceKey, c]));
    const linked = new Set([...cases, ...(summaries || [])].map(c => c.archiveId).filter(Boolean));
    const rows = [];
    for (const id of new Set([...locals.keys(), ...shared.keys()])) {
      const local = locals.get(id), remote = shared.get(id);
      const sync = syncInfo(local, remote, summaries != null);
      const c = sync.remote ? null : local;
      const v = c ? (c.visit || c.form) : remote;
      const phase = c?.phase ?? remote.phase;
      const cancelled = c ? c.cancelled : remote.cancelled;
      const form = c ? c.form : { outcome: remote.outcome, workDate: remote.started };
      const from = phase >= 2 && !cancelled ? v.from : '';
      rows.push({
        id, sync, phase, cancelled, form, visit: { from, to: from && (v.to || from), time: v.time },
        customer: c ? c.s.client.name : remote.customer,
        place: c ? c.s.client.worksite : remote.place,
        reference: c ? c.reference : remote.reference,
        offer: c ? c.s.no : remote.offer || local?.s.no,
        contract: c ? form.no : remote.contract || local?.form.no,
        total: c ? c.s.totals.total : remote.total,
        commercial: c ? commercialStatus(c) : null,
        balance: c ? paymentSummary(c).balance : null,
        updated: c ? c.updated : remote.updatedAt,
      });
    }
    for (const { id, state, quote, savedAt } of archive) {
      if (linked.has(id)) continue;
      const { job, rates } = state;
      const sourceKey = JSON.stringify([offers.supplierFor(job, rates)?.ico?.trim(), job.number?.trim().toLowerCase()]);
      const accepted = sources.get(sourceKey);
      // A different revision with the same quote number must remain available.
      if (accepted && accepted.s.totals.total === quote.total && JSON.stringify(accepted.input) === JSON.stringify(state)) continue;
      rows.push({
        id, phase: 0, customer: job.customer, place: job.address, offer: job.number,
        updated: savedAt || job.date, total: quote.total, issued: job.date, supplier: quote.supplier,
        sync: { text: 'Jen v prohlížeči', pending: true },
      });
    }
    return rows.sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
  }
  const readinessKeys = {term:'Potvrzený termín',access:'Přístup na stavbu',power:'Dostupná elektřina',structure:'Připravená konstrukce',protection:'Zakrytí a ochrana prostor',customer:'Potvrzení zákazníka'};
  const paymentMethods = {bank:'Převod',cash:'Hotovost',other:'Jiný způsob'};
  function cents(value) { if(value==null||value==="")return null; const n=Number(value); return Number.isFinite(n) && n>=0 && n<=1e10 ? Math.round(n*100) : null; }
  function paymentSummary(record) {
    const total=settlement(record).gross, advance=cents(record.s?.totals?.advance ?? 0);
    const rows=Array.isArray(record.payments)?record.payments:[];
    const paid=rows.filter(x=>!x.voided).reduce((sum,x)=>sum+(Number.isSafeInteger(x.cents)&&x.cents>0?x.cents:0),0);
    return {total,advance,paid,balance:total===null?null:Math.max(0,total-paid),overpaid:total===null?0:Math.max(0,paid-total),advanceDue:advance===null?null:Math.max(0,advance-paid)};
  }
  function paymentEntry(input,id,at) {
    const amount=String(input.amount??'').trim().replace(',','.');
    const value=cents(amount), date=String(input.date||'');
    if(!/^\d+(?:\.\d{1,2})?$/.test(amount)||!value||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date||!Object.hasOwn(paymentMethods,input.method))throw Error('Zadejte kladnou částku, platné datum a způsob platby.');
    return {id,cents:value,date,method:input.method,note:String(input.note||'').slice(0,500),at};
  }
  function readinessStatus(record) {
    const r=record.readiness||{}, checks=r.checks||{};
    const missing=Object.keys(readinessKeys).filter(k=>checks[k]!==true);
    return {missing,ready:missing.length===0,checkedAt:r.checkedAt||'',note:r.note||''};
  }
  function commercialStatus(record) {
    const p=paymentSummary(record), r=readinessStatus(record);
    if(record.cancelled)return {text:'Zrušeno',style:'neutral'};
    if(record.phase===4)return p.balance===null?{text:'Předáno · cenu ověřit',style:'warn'}:p.balance>0?{text:'Čeká na doplatek',style:'warn'}:{text:'Dokončeno a uhrazeno',style:'good'};
    if(record.phase===3)return {text:'Čeká na předání',style:'neutral'};
    if(record.phase===2&&(record.form?.workDate||record.form?.done||record.form?.cycles||record.form?.packs))return {text:'Probíhá realizace',style:'neutral'};
    if(!record.accepted)return {text:'Čeká na potvrzení zákazníka',style:'neutral'};
    if(p.advanceDue>0)return {text:'Čeká na zálohu',style:'warn'};
    if(!r.ready)return {text:'Stavba není připravena',style:'bad'};
    return {text:'Připraveno k realizaci',style:'good'};
  }
  function extraEntry(input,id,at) {
    const description=String(input.description||'').trim(), raw=String(input.net??'').trim().replace(',','.');
    const net=cents(raw), vat=Number(input.vat);
    if(!description||description.length>500||!/^\d+(?:\.\d{1,2})?$/.test(raw)||!net||![0,12,21].includes(vat))throw Error('Zadejte popis, kladnou cenu a sazbu DPH.');
    return {id,description,net,vat,gross:net+Math.round(net*vat/100),at,approved:false};
  }
  function settlement(record) {
    const baseNet=cents(record.s?.totals?.price),baseGross=cents(record.s?.totals?.total);
    const approved=(record.extras||[]).filter(x=>x.approved&&!x.voided);
    const extrasNet=approved.reduce((s,x)=>s+x.net,0), extrasGross=approved.reduce((s,x)=>s+x.gross,0);
    const net=baseNet===null?null:baseNet+extrasNet,gross=baseGross===null?null:baseGross+extrasGross;
    const raw=String(record.form?.actualCost??'').trim().replace(',','.');const cost=raw?cents(raw):null;
    const profit=net===null||cost===null?null:net-cost;
    return {baseNet,baseGross,extrasNet,extrasGross,net,gross,cost,profit,margin:profit===null||!net?null:profit/net};
  }
  function managementSummary(cases,offers=[]) {
    const active=cases.filter(c=>!c.cancelled), out={jobs:active.length,completed:0,contracted:0,receivables:0,paid:0,profit:0,profitKnown:0,missingPrice:0,unready:0,scheduled:0,offers:0,converted:0};
    for(const c of active){const s=settlement(c),p=paymentSummary(c);if(s.gross===null)out.missingPrice++;else{out.contracted+=s.gross;out.receivables+=p.balance;}out.paid+=p.paid;if(c.phase===4){out.completed++;if(s.profit!==null){out.profit+=s.profit;out.profitKnown++;}}if(c.phase<3&&!readinessStatus(c).ready)out.unready++;if(c.phase>=2&&c.phase<4&&(c.visit||c.form)?.from)out.scheduled++;}
    const series=new Set(offers.map(x=>x.seriesId||x.id));const accepted=new Set(active.map(c=>c.s?.offerVersion?.seriesId||c.s?.offerVersion?.archiveId||c.archiveId).filter(Boolean));out.offers=series.size;out.converted=[...series].filter(x=>accepted.has(x)).length;return out;
  }
  return { compareVersions, extraEntry, settlement, managementSummary, readinessKeys, paymentMethods, paymentSummary, paymentEntry, readinessStatus, commercialStatus, snapshot, create, conflict, scheduleOverlaps, stateStyle, scopeConfirmation, confirmedScope, contactLinks, evaluation, repository, registerRows, syncInfo,
    acceptedOfferVersion, contractSnapshot, signedContractReview };
});
