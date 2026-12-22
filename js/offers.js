(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./calculator.js'), require('./storage.js'));
  } else {
    root.PUROffers = factory(root.PURCalculator, root.PURStorage);
  }
})(globalThis, function (calculator, storage) {
  'use strict';
  const { toCents } = calculator;

  const number = new Intl.NumberFormat('cs-CZ', { maximumSignificantDigits: 21 });
  const currency = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK' });
  const twoDecimals = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 });
  const dateFormat = new Intl.DateTimeFormat('cs-CZ', { timeZone: 'UTC' });
  const unavailable = '—';
  const invalidLogo = 'Firemní logo je poškozené nebo není ve formátu PNG či JPEG. Nabídka je bez loga.';
  const formText = value => typeof value === 'string' ? value.trim() : '';
  const finite = value => Number.isFinite(value) ? value : null;
  const quantity = (value, unit) => value === null ? unavailable : number.format(value) + '\u00a0' + unit;
  const money = value => value === null ? unavailable : currency.format(value);
  const formatResistance = value => value === null ? unavailable : twoDecimals.format(value);
  const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
  const htmlText = value => escapeHtml(value).replace(/\r\n?|\n/g, '<br>');

  const headings = {
    scope: 'Rozsah dodávky',
    items: ['Položka', 'Množství', 'Jednotková cena', 'Celkem bez DPH'],
    price: 'Rozpis ceny',
    comparison: 'Tloušťka při stejném tepelném odporu',
    alternatives: 'Porovnání tlouštěk izolace',
    alternativeColumns: ['Varianta', 'Tloušťka', 'R izolace (m²·K/W)', 'Cena bez DPH', 'Cena s DPH', 'Rozdíl bez DPH'],
    terms: 'Obchodní a platební podmínky',
  };

  function freezeSnapshot(value) {
    if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value)) freezeSnapshot(child);
      Object.freeze(value);
    }
    return value;
  }

  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit += 1) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    return value;
  });

  function pngChecksum(bytes, start, end) {
    let crc = 0xffffffff;
    for (let index = start; index < end; index += 1) crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  function validPng(bytes, view) {
    // A PNG has a complete IHDR, at least one nonempty IDAT, and IEND after all chunk checksums.
    const bitDepths = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] };
    let hasImageData = false;
    for (let offset = 8; offset + 12 <= bytes.length;) {
      const length = view.getUint32(offset);
      const data = offset + 8;
      const end = data + length;
      if (end + 4 > bytes.length || pngChecksum(bytes, offset + 4, end) !== view.getUint32(end)) return false;
      const type = String.fromCharCode(...bytes.subarray(offset + 4, data));
      if (offset === 8) {
        if (type !== 'IHDR' || length !== 13 || !view.getUint32(data) || !view.getUint32(data + 4)) return false;
        if (!bitDepths[bytes[data + 9]]?.includes(bytes[data + 8]) ||
            bytes[data + 10] !== 0 || bytes[data + 11] !== 0 || bytes[data + 12] > 1) return false;
      } else if (type === 'IHDR') {
        return false;
      } else if (type === 'IDAT' && length > 0) {
        hasImageData = true;
      } else if (type === 'IEND') {
        return hasImageData && length === 0 && end + 4 === bytes.length;
      }
      offset = end + 4;
    }
    return false;
  }

  function validJpeg(bytes, view) {
    // Check the segment lengths before the first scan, dimensions and the final EOI marker.
    const end = bytes.length - 2;
    if (end < 2 || view.getUint16(end) !== 0xffd9) return false;
    let hasFrame = false;
    for (let offset = 2; offset + 3 < end;) {
      if (bytes[offset++] !== 0xff) return false;
      while (bytes[offset] === 0xff) offset += 1;
      if (offset + 3 > end) return false;
      const marker = bytes[offset++];
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > end) return false;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        if (length < 11 || length !== 8 + 3 * bytes[offset + 7] ||
            !view.getUint16(offset + 3) || !view.getUint16(offset + 5)) return false;
        hasFrame = true;
      }
      if (marker === 0xda) {
        return hasFrame && length >= 8 && length === 6 + 2 * bytes[offset + 2] && offset + length < end;
      }
      offset += length;
    }
    return false;
  }

  function logoDataUrl(value) {
    if (typeof value !== 'string') return '';
    const match = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=\r\n]+)$/.exec(value);
    if (!match) return '';
    const [, type, encoded] = match;
    const payload = encoded.replace(/[\r\n]/g, '');
    const signature = type === 'png' ? 'iVBORw0KGgo' : '/9j/';
    if (!payload.startsWith(signature) || payload.length % 4 !== 0 ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return '';
    const bytes = Uint8Array.from(atob(payload), character => character.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const valid = type === 'png' ? validPng(bytes, view) : validJpeg(bytes, view);
    return valid ? 'data:image/' + type + ';base64,' + payload : '';
  }

  function offerDates(value, days) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      return { issued: '', validThrough: '' };
    }
    const date = new Date(value + 'T00:00:00Z');
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
      return { issued: '', validThrough: '' };
    }
    const issued = dateFormat.format(date);
    if (!Number.isInteger(days) || days < 0) return { issued, validThrough: '' };
    date.setUTCDate(date.getUTCDate() + days);
    return { issued, validThrough: Number.isFinite(date.getTime()) ? dateFormat.format(date) : '' };
  }

  function allocateCents(cents, groups) {
    // Use a shared decimal scale so equal remainders stay equal and ties follow row order.
    const decimals = groups.map(({ weight }) => {
      const [coefficient, exponent = '0'] = String(weight).split('e');
      const [whole, fraction = ''] = coefficient.split('.');
      return { digits: BigInt(whole + fraction), scale: Number(exponent) - fraction.length };
    });
    const scale = Math.min(...decimals.map(value => value.scale));
    const weights = decimals.map(value => value.digits * 10n ** BigInt(value.scale - scale));
    const total = weights.reduce((sum, weight) => sum + weight, 0n);
    const shares = weights.map((weight, index) => {
      const numerator = BigInt(cents) * weight;
      return { index, cents: numerator / total, remainder: numerator % total };
    });
    const remaining = Number(BigInt(cents) - shares.reduce((sum, share) => sum + share.cents, 0n));
    const ordered = [...shares].sort((left, right) => {
      if (left.remainder === right.remainder) return left.index - right.index;
      return left.remainder > right.remainder ? -1 : 1;
    });
    for (const share of ordered.slice(0, remaining)) share.cents += 1n;
    return shares.map(share => Number(share.cents) / 100);
  }

  const approximate = (value, unit) => Number.isFinite(value) ? twoDecimals.format(value) + '\u00a0' + unit : unavailable;
  const estimatedArea = value => approximate(value, 'm²');
  const cycleQuantity = value => value === null ? unavailable : number.format(value) + '\u00a0' +
    (value === 1 ? 'cyklus' : value >= 2 && value <= 4 && Number.isInteger(value) ? 'cykly' : 'cyklů');

  function billedQuantity(scope) {
    if (scope.volume != null) return quantity(scope.volume, 'm³');
    return scope.estimatedArea ? cycleQuantity(scope.cycles) : quantity(scope.area, 'm²');
  }

  function offerItems(job, calculation, scope) {
    const adjustment = calculation.adjustment || 0;
    const baseItem = {
      label: scope.ursa ? 'Dodávka a foukání izolace URSA PUREFLOC Universal včetně dopravy'
        : 'Dodávka a aplikace PUR izolace včetně sjednané přípravy a dopravy',
      description: '',
      quantity: scope.volume ?? (scope.estimatedArea ? scope.cycles : scope.area),
      unit: scope.volume != null ? 'm³' : scope.estimatedArea ? 'cyklus' : 'm²',
      unitPrice: finite(calculation.baseUnitPrice),
      amount: adjustment ? (toCents(calculation.basePrice) - toCents(adjustment)) / 100 : finite(calculation.basePrice),
    };
    const items = [baseItem];
    if (job.offerFormat === 'detailed' && baseItem.amount !== null) {
      const costs = new Map(calculation.costItems);
      const nights = finite(Object.prototype.hasOwnProperty.call(calculation, 'nights')
        ? calculation.nights : job.nights);
      const groups = [
        {
          label: 'Izolace a aplikace',
          description: [billedQuantity(scope), layerText(scope.layers)].filter(Boolean).join(' · '),
          weight: costs.get(scope.ursa ? 'Materiál URSA' : 'Suroviny') + costs.get('Posádka') + costs.get('Stroj a OOPP'),
        },
        {
          label: 'Příprava a dokončení',
          description: preparationDescription(scope, calculation),
          weight: costs.get('Fólie, páska, pytle'),
        },
        {
          label: 'Doprava',
          description: quantity(finite(calculation.km), 'km celkem'),
          weight: costs.get('Doprava'),
        },
        {
          label: 'Zázemí',
          description: nights > 0 ? 'Ubytování · ' + overnightStay(nights) : 'Zázemí při realizaci',
          weight: costs.get('Stravné a ubytování'),
        },
        {
          label: 'Ostatní sjednané práce',
          description: '',
          weight: job.other,
        },
      ].filter(group => Number.isFinite(group.weight) && group.weight > 0);
      if (scope.ursa || scope.estimatedArea || job.strategy === 7) {
        // Retain the billable quantity and rate when breaking down the scope.
        baseItem.description = groups.map(({label, description}) => [label, description].filter(Boolean).join(': ')).join('\n');
      } else if (groups.length) {
        const amounts = allocateCents(toCents(baseItem.amount), groups);
        items.splice(0, 1, ...groups.map(({ label, description }, index) => ({
          label, description, quantity: 1, unit: 'soubor', unitPrice: amounts[index], amount: amounts[index],
        })));
      }
    }
    if (adjustment) {
      items.push({ label: 'Dorovnání na sjednanou cenu', description: 'Rozdíl po zaokrouhlení jednotkové ceny.',
        quantity: 1, unit: 'soubor', unitPrice: adjustment, amount: adjustment });
    }
    if (job.surcharge === 'Ano') {
      const surcharge = finite(calculation.surcharge);
      items.push({
        label: 'Příplatek za nepřipravenost',
        description: '',
        quantity: 1,
        unit: 'soubor',
        unitPrice: surcharge,
        amount: surcharge,
      });
    }
    return items;
  }

  function overnightStay(nights) {
    if (nights === 1) return quantity(nights, 'noc');
    return quantity(nights, nights < 5 ? 'noci' : 'nocí');
  }

  function preparationDescription(scope, calculation) {
    const scopeDescription = [scope.estimatedArea ? 'Odhad plochy: ' + estimatedArea(scope.area) : quantity(scope.area, 'm²'), scope.cover, scope.finish].filter(Boolean).join(' · ');
    const materials = [
      'Fólie: ' + (scope.estimatedArea ? 'cca ' + estimatedArea(finite(calculation.foil)) : quantity(finite(calculation.foil), 'm²')),
      'Páska: ' + (scope.estimatedArea ? 'cca ' + approximate(calculation.tape, 'bm') : quantity(finite(calculation.tape), 'bm')),
      'Pytle: ' + quantity(finite(calculation.bags), 'ks'),
    ];
    return scopeDescription + '\n' + materials.join(' · ');
  }

  function alternativeReason(variant) {
    const errors = variant.calculation?.errors ?? [];
    if (Number.isFinite(variant.thickness) && variant.thickness <= 0) return 'Tloušťka musí být kladná.';
    if (errors.includes('Neplatná tloušťka první vrstvy.')) return 'První vrstva musí být tenčí než celá izolace.';
    if (errors.includes('Zadejte ruční denní výkon v pokročilých volbách.')) {
      return 'Tloušťka je mimo rozsah pro zvolený způsob aplikace.';
    }
    if (errors.includes('Neplatná varianta tloušťky.')) return 'Varianta tloušťky není platně nastavená.';
    return 'Pro tuto skladbu není cena k dispozici.';
  }

  const supplierFor = (job, rates) => job.supplierProfile === 'CHPB' ? rates.chpb : rates;

  function createOffer(job, rates, calculation, variants = [], options = {}) {
    if (calculation.ursa) {
      if (calculation.errors.length || !Number.isFinite(calculation.price)) throw new RangeError('Neúplná kalkulace URSA.');
      job = { ...job, quantityMode: 'area', area: calculation.area, construction: calculation.construction,
        condition: '', cover: '', finish: '' };
    }
    const profile = supplierFor(job, rates);
    const customerContact = storage.customerContact(job);
    const publicContactNote = customerContact.note.split(/(?:^|\n)\s*(?:Poptávka:|Zdroj:\s*gmail:)/i)[0].trim();
    const publicContact = customerContact.contact.split(/(?:^|\n)\s*(?:Poptávka:|Zdroj:\s*gmail:)/i)[0].trim();
    const logo = logoDataUrl(profile.logo);
    const payment = calculator.advancePayment(job, calculation.total);
    if (payment?.error) throw new RangeError(payment.error);
    const scope = {
      ...(calculation.ursa ? { ursa: true, cavity: calculation.cavity, finalMm: calculation.finalMm,
        installedVolume: calculation.volume, density: calculation.density } : {}),
      construction: formText(job.construction),
      detail: formText(job.detail),
      layers: (calculation.layers ?? []).map(layer => ({ name: formText(layer.name), mm: finite(job.quantityMode === 'volume' ? Number(layer.mm.toFixed(3)) : layer.mm) })),
      method: formText(calculation.application ?? job.method),
      area: finite(job.quantityMode === 'cycles' || job.quantityMode === 'volume' ? calculation.area : job.area),
      ...(job.quantityMode === 'cycles' ? { estimatedArea: true, cycles: finite(job.cycleCount) } : {}),
      ...(job.quantityMode === 'volume' ? { estimatedArea: true, volume: finite(job.netVolume) } : {}),
      condition: formText(job.condition),
      resistance: finite(calculation.R),
      thickness: finite(calculation.t),
      baseRate: finite(calculation.baseUnitPrice),
      cover: formText(job.cover),
      finish: formText(job.finish),
    };
    const alternatives = job.includeAlternatives === true && !scope.cavity ? variants.map(variant => ({
      label: formText(variant.label),
      thickness: finite(scope.volume != null ? Number(variant.thickness.toFixed(3)) : variant.thickness),
      selected: variant.selected === true,
      available: variant.available === true,
      resistance: variant.available ? finite(variant.calculation.R) : null,
      price: variant.available ? finite(variant.calculation.price) : null,
      total: variant.available ? finite(variant.calculation.total) : null,
      difference: variant.available ? finite(variant.difference) : null,
      reason: variant.available ? '' : alternativeReason(variant),
      ...(scope.estimatedArea && variant.available ? {
        estimate: 'Odhad plochy: ' + estimatedArea(variant.calculation.area),
        rate: money(finite(variant.calculation.baseUnitPrice)) + (scope.volume != null ? '/m³' : '/cyklus'),
      } : {}),
    })) : [];
    return freezeSnapshot({
      title: 'Cenová nabídka',
      subtitle: calculation.ursa ? 'Foukaná izolace URSA PUREFLOC Universal'
        : job.construction === calculator.CAVITY ? 'Výplň dutin PUR pěnou' : 'Stříkaná tepelná izolace PUR',
      number: formText(job.number),
      ...(options.revision ? { revision: {
        number: Number(options.revision.revision), label: formText(options.revision.label),
        versionId: formText(options.revision.versionId), createdAt: formText(options.revision.createdAt),
      } } : options.draft ? { draft: true } : {}),
      ...offerDates(job.date, profile.valid),
      logo,
      logoWarning: profile.logo && !logo ? invalidLogo : '',
      supplier: {
        name: formText(profile.supplier),
        address: formText(profile.supplierAddress),
        ico: formText(profile.ico),
        dic: formText(profile.dic),
        contact: [job.supplierProfile === 'CHPB' ? 'Klárka' : '', formText(profile.phone), formText(profile.email)].filter(Boolean).join('\n'),
      },
      customer: {
        name: formText(job.customer),
        address: formText(job.customerAddress),
        ico: formText(job.customerIco),
        dic: formText(job.customerDic),
        phone: customerContact.phone,
        email: customerContact.email,
        contactNote: publicContactNote,
        contact: publicContact,
        worksite: formText(job.address),
      },
      scope,
      items: offerItems(job, calculation, scope),
      totals: {
        price: finite(calculation.price),
        vatMode: formText(job.vat),
        vatRate: finite(calculation.vatRate),
        vat: finite(calculation.vat),
        total: finite(calculation.total),
        ...payment,
      },
      alternatives,
      energy: job.includeAlternatives === true ? offerEnergy(job, calculation) : null,
      terms: typeof profile.offerTerms === 'string' ? profile.offerTerms : '',
      bank: formText(profile.bank) || (job.supplierProfile === 'CHPB' ? 'Dle fakturačních údajů CHPB s.r.o.' : ''),
    });
  }

  function layerText(layers) {
    return layers.map(layer => layer.name + ' · ' + quantity(layer.mm, 'mm')).join(' + ');
  }

  const field = (label, value, emphasis = false) => ({ label, value, emphasis });

  function partyLines(party) {
    const ids = [party.ico && 'IČO: ' + party.ico, party.dic && 'DIČ: ' + party.dic];
    return [
      field('', party.name, true),
      field('', party.address),
      field('', ids.filter(Boolean).join(' · ')),
      field('', party.contact?.replace(/\n/g, '  ·  ')),
      field('Místo realizace', party.worksite),
    ].filter(line => line.value);
  }

  function scopeLines(scope) {
    return [
      field('Izolace', layerText(scope.layers)),
      field('Konstrukce', [scope.construction, scope.detail].filter(Boolean).join(' – ')),
      field('Způsob aplikace', scope.method),
      ...(scope.ursa ? [
        field('Objem při foukání', approximate(scope.installedVolume, 'm³')),
        field('Objemová hmotnost', quantity(scope.density, 'kg/m³')),
      ] : []),
      field('Podmínky stavby', scope.condition),
      field('Příprava', scope.cover),
      field('Dokončení', scope.finish),
      field('Termín realizace', 'Dle dohody.'),
    ].filter(line => line.value);
  }

  function scopeNote(scope) {
    if (scope.ursa) return scope.cavity ? 'Vyplnění celé hloubky uzavřené dutiny.'
      : 'Montážní vrstva ' + quantity(scope.thickness, 'mm') + ', po sesednutí ' + quantity(scope.finalMm, 'mm') + '.';
    if (scope.volume != null) return 'Tloušťka a plocha jsou orientační. Účtuje se čistý objem.';
    if (scope.estimatedArea) return 'Účtuje se počet cyklů. Plocha je pouze orientační.';
    return scope.construction === calculator.CAVITY ? '' : 'Uvedená tloušťka platí po případném ořezu.';
  }

  function rateLine(scope) {
    const unit = scope.volume != null ? 'm³' : scope.estimatedArea ? 'cyklus' : 'm²';
    return billedQuantity(scope) + '  ·  základní cena ' + money(scope.baseRate) + '/' + unit;
  }

  function priceFacts(model) {
    const { scope } = model;
    const rows = totalRows(model.totals).slice(1);
    if (scope.estimatedArea) rows.push(['Odhad plochy:', estimatedArea(scope.area)]);
    if (scope.resistance != null) rows.push(['Tepelný odpor R', formatResistance(scope.resistance) + ' m²·K/W']);
    return rows;
  }

  // This optional customer summary uses the same assumptions as the live comparison.
  function offerEnergy(job, calculation) {
    const result = calculator.compareInsulation(calculation, job.heatingPrice, job.supportAmount);
    if (!result || !Number.isFinite(result.energy) || !Number.isFinite(result.woolMm)) return null;
    const kwh = quantity(Math.round(result.energy), 'kWh');
    const hasPrice = Number.isFinite(result.savings);
    const metrics = [{
      label: 'Odhad úspory za rok',
      value: hasPrice ? quantity(Math.round(result.savings), 'Kč') : kwh,
      detail: hasPrice ? kwh + ' při ' + quantity(job.heatingPrice, 'Kč/kWh') : 'Úspora tepla',
    }];
    if (Number.isFinite(result.years)) {
      const years = Number(result.years.toFixed(1));
      const form = new Intl.PluralRules('cs-CZ').select(years);
      metrics.push({
        label: 'Orientační návratnost',
        value: result.years > 0 && result.years < 1 / 12 ? 'Do měsíce'
          : quantity(years, ({ one: 'rok', few: 'roky', many: 'roku', other: 'let' })[form]),
        detail: job.supportAmount > 0 ? 'S dotací ' + money(job.supportAmount) : 'Bez dotace',
      });
    }
    const comparison = calculator.insulationBars(calculation, result);
    const maximum = Math.max(...comparison.map(([, mm]) => mm));
    const bars = comparison
      .map(([label, mm]) => ({ label, value: approximate(mm, 'mm'), fraction: mm / maximum }));
    return { metrics, bars, note: 'Odhad pro původní U = 1,4 W/(m²·K). Skutečná úspora závisí na konstrukci a vytápění.'
      + (job.quantityMode === 'cycles' || job.quantityMode === 'volume' ? ' Výpočet vychází z odhadu plochy.' : '') };
  }

  function totalRows(totals) {
    let tax = 'Režim DPH není vybrán.';
    if (totals.vatRate > 0) tax = 'DPH ' + totals.vatMode;
    if (totals.vatMode === 'Neplátce') tax = 'Dodavatel není plátcem DPH.';
    if (totals.vatMode === 'Přenesení daňové povinnosti') tax = 'Daň odvede zákazník – přenesení daňové povinnosti.';
    return [
      ['Cena bez DPH', money(totals.price)],
      [tax, totals.vatRate > 0 ? money(totals.vat) : ''],
      [totals.advance == null ? 'Celkem k úhradě' : 'Celková cena', money(totals.total)],
      ...(totals.advance == null ? [] : [
        ['Záloha ' + number.format(totals.advancePercent) + ' %', money(totals.advance)],
        ['Doplatek po záloze', money(totals.balance)],
      ]),
    ];
  }

  function itemValues(item) {
    if (item.unit === 'm³') return [quantity(item.quantity, 'm³'), money(item.unitPrice) + '/m³', money(item.amount)];
    return item.unit === 'cyklus'
      ? [cycleQuantity(item.quantity), money(item.unitPrice), money(item.amount)]
      : [quantity(item.quantity, item.unit), money(item.unitPrice), money(item.amount)];
  }

  function offerMessage(model) {
    const { scope, totals, supplier } = model;
    const amount = billedQuantity(scope);
    const item = model.items[0];
    const rate = item.unit === 'soubor' ? '' : ', ' + money(item.unitPrice) + '/' + item.unit + ' bez DPH';
    const extras = item.unit === 'soubor' ? '' : model.items.slice(1)
      .map(row => ', ' + row.label.toLowerCase() + ' ' + money(row.amount)).join('');
    const advance = totals.advance == null ? '' : ' Záloha ' + number.format(totals.advancePercent) +
      ' % činí ' + money(totals.advance) + ', doplatek ' + money(totals.balance) + '.';
    const details = [scope.construction, layerText(scope.layers), amount].filter(Boolean).join(', ');
    return 'Dobrý den, zasílám nabídku na zateplení (' + details + rate + extras + '). Cena bez DPH ' +
      money(totals.price) + ', celkem ' + money(totals.total) + '.' + advance + ' ' +
      [supplier.name, supplier.contact].filter(Boolean).join(', ').replace(/\n/g, ', ');
  }

  function alternativeValues(variant) {
    return [
      quantity(variant.thickness, 'mm'),
      formatResistance(variant.resistance),
      [money(variant.price), variant.rate].filter(Boolean).join('\n'),
      money(variant.total),
      variant.selected ? 'Vybráno' : variant.difference > 0 ? '+' + money(variant.difference) : money(variant.difference),
    ];
  }

  function alternativesTitle(model) {
    return headings.alternatives + ' · ' + billedQuantity(model.scope);
  }

  function alternativeLabel(variant) {
    return variant.selected ? 'Hlavní nabídka' : variant.label;
  }

  function subtitle(model) {
    return model.subtitle + (model.scope.thickness ? '  ·  ' + approximate(model.scope.thickness, 'mm') : '');
  }

  function revisionTime(value) {
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return '';
    return new Intl.DateTimeFormat('cs-CZ', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Prague' }).format(date);
  }

  function metadata(model) {
    return [
      model.number && 'Číslo: ' + model.number,
      model.draft && 'PRACOVNÍ NÁHLED · neuložená verze',
      model.revision && 'Verze: ' + [model.revision.label || ('V' + String(model.revision.number).padStart(2, '0')), model.revision.versionId].filter(Boolean).join(' · '),
      model.revision?.createdAt && 'Uloženo: ' + revisionTime(model.revision.createdAt),
      'Vystaveno: ' + (model.issued || unavailable),
      'Platnost do: ' + (model.validThrough || unavailable),
    ].filter(Boolean);
  }

  function htmlLines(lines) {
    return lines.map(({ label, value, emphasis }) => {
      const text = htmlText(value);
      return '<p>' + (label ? '<b>' + escapeHtml(label) + ':</b> ' : '') +
        (emphasis ? '<b>' + text + '</b>' : text) + '</p>';
    }).join('');
  }

  const htmlHead = labels => '<thead><tr>' + labels.map(label => '<th scope="col">' +
    escapeHtml(label) + '</th>').join('') + '</tr></thead>';
  const htmlCells = cells => cells.map(value => '<td>' + htmlText(value) + '</td>').join('');
  const htmlDescription = description => description ? '<small class="item-description">' +
    htmlText(description) + '</small>' : '';

  function htmlEnergy(energy) {
    if (!energy) return '';
    const metrics = energy.metrics.map(({ label, value, detail }) =>
      '<div>' + htmlText(label) + '<strong>' + htmlText(value) + '</strong><small>' + htmlText(detail) + '</small></div>').join('');
    const bars = energy.bars.map(({ label, value, fraction }) =>
      '<div><span>' + htmlText(label) + '<b>' + htmlText(value) + '</b></span>' +
      '<meter min="0" max="1" value="' + fraction + '" aria-label="' + escapeHtml(label + ' ' + value) + '"></meter></div>').join('');
    return '<section class="offer-energy"><div class="offer-metrics">' + metrics +
      '</div><div class="offer-bars"><b>' + headings.comparison + '</b>' + bars + '</div>' +
      '<small>' + htmlText(energy.note) + '</small></section>';
  }

  function renderOffer(model) {
    const customer = htmlLines(partyLines(model.customer));
    const items = model.items.map(item => '<tr><td>' + htmlText(item.label) +
      htmlDescription(item.description) + '</td>' + htmlCells(itemValues(item)) + '</tr>').join('');
    const totals = priceFacts(model).map(([label, value], index) =>
      '<div' + (index === 1 ? ' class="grand"' : '') + '><span>' + htmlText(label) +
        '</span><strong>' + htmlText(value) + '</strong></div>').join('');
    const alternativeRows = model.alternatives.map(variant =>
      '<tr' + (variant.selected ? ' class="alternative-selected"' : '') + '><td>' +
      htmlText(alternativeLabel(variant)) + htmlDescription(variant.reason || variant.estimate) + '</td>' +
      htmlCells(alternativeValues(variant)) + '</tr>').join('');

    return `
      <div class="printhead">
        <div><h1>${htmlText(model.title)}</h1>${htmlText(subtitle(model))}</div>
        <div class="meta">${metadata(model).map(text => '<span>' + htmlText(text) + '</span>').join('')}</div>
      </div>
      <div class="printcols">
        ${model.logo ? '<img class="offer-logo" src="' + escapeHtml(model.logo) + '" alt="Logo dodavatele">' : ''}
        <section><strong>Dodavatel</strong>${htmlLines(partyLines(model.supplier))}</section>
        ${customer ? '<section><strong>Zákazník</strong>' + customer + '</section>' : ''}
      </div>
      <div class="offer-summary">
        <section class="printtotal">
          <b>Cena bez DPH</b><strong>${htmlText(money(model.totals.price))}</strong>
          <p>${htmlText(rateLine(model.scope))}</p>${totals}
        </section>
        <section class="offer-scope"><h2>${headings.scope}</h2>${htmlLines(scopeLines(model.scope))}
          <small>${htmlText(scopeNote(model.scope))}</small>
        </section>
      </div>
      ${htmlEnergy(model.energy)}
      <section><h2>${headings.price}</h2><div class="offer-table"><table>${htmlHead(headings.items)}<tbody>${items}</tbody></table></div></section>
      ${alternativeRows ? '<section class="alternatives"><h2>' + htmlText(alternativesTitle(model)) + '</h2><div class="offer-table"><table>' +
        htmlHead(headings.alternativeColumns) + '<tbody>' + alternativeRows + '</tbody></table></div></section>' : ''}
      ${model.terms.trim() ? '<h2>' + headings.terms + '</h2><p class="offer-terms">' + escapeHtml(model.terms) + '</p>' : ''}
      ${model.bank ? '<p class="end">Bankovní spojení: ' + htmlText(model.bank) + '</p>' : ''}`;
  }

  const color = {
    ink: '#192f25', muted: '#4d6557', forest: '#143522', green: '#215838', lime: '#c2ee62',
    tint: '#f1f6f1', line: '#d8e3da', pale: '#ebf8d1', white: '#ffffff',
  };

  function pdfLines(lines) {
    return lines.map(({ label, value, emphasis }) => ({
      text: label ? [{ text: label + ': ', bold: true }, value] : value,
      bold: emphasis,
      margin: [0, 0, 0, 1.5],
    }));
  }

  function pdfSection(title, lines) {
    return { margin: [0, 8, 0, 0], stack: [{ text: title, style: 'sectionTitle' }, ...lines] };
  }

  function pdfTable(labels, rows, widths) {
    const header = labels.map((text, index) => ({ text, bold: true, color: color.green, alignment: index > 0 ? 'right' : 'left' }));
    return {
      fontSize: 8.6,
      table: { headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true, widths, body: [header, ...rows] },
      layout: {
        hLineWidth: index => index === 0 ? 0 : index === 1 ? 1 : 0.55,
        hLineColor: index => index === 1 ? color.green : color.line,
        vLineWidth: () => 0,
        fillColor: index => index === 0 ? color.tint : null,
        paddingLeft: () => 5, paddingRight: () => 5,
        paddingTop: () => 3.5, paddingBottom: () => 3.5,
      },
    };
  }

  function pdfRow(label, description, values, selected = false) {
    const stack = [{ text: label }];
    if (description) stack.push({ text: description, style: 'description' });
    const emphasis = selected ? { bold: true, fillColor: color.pale, color: color.forest } : {};
    return [{ stack, ...emphasis }, ...values.map(text => ({ text, alignment: 'right', ...emphasis }))];
  }

  // With table backgrounds both panels grow to fit the longer column.
  function pdfBand(cells, widths, padding = 11) {
    return {
      table: { widths, body: [cells] },
      layout: {
        hLineWidth: () => 0, vLineWidth: () => 0,
        paddingLeft: () => padding, paddingRight: () => padding,
        paddingTop: () => padding, paddingBottom: () => padding,
      },
    };
  }

  function pdfHeader(model) {
    const header = pdfBand([{
      fillColor: color.forest, color: color.white,
      columns: [
        { width: '*', stack: [
          { text: model.title, fontSize: 22, bold: true },
          { text: subtitle(model), fontSize: 10, bold: true, color: color.lime, margin: [0, 3, 0, 0] },
        ] },
        { width: 170, alignment: 'right', margin: [0, 2, 0, 0],
          stack: metadata(model).map(text => ({ text, margin: [0, 0, 0, 2] })) },
      ],
    }], ['*'], 11);
    const party = (label, lines) => ({ width: '*', stack: [{ text: label, style: 'caption' }, ...pdfLines(lines)] });
    const columns = [];
    if (model.logo) columns.push({ image: model.logo, fit: [75, 43], width: 75 });
    columns.push(party('Dodavatel', partyLines(model.supplier)));
    const customer = partyLines(model.customer);
    if (customer.length) columns.push(party('Zákazník', customer));
    return [header, { columns, columnGap: 16, fontSize: 8.6, margin: [4, 8, 4, 6] }];
  }

  function pdfSummary(model) {
    const facts = priceFacts(model).map(([label, value], index) => ({
      columns: [{ text: label, width: '*' }, { text: value, width: 'auto', alignment: 'right', bold: true }],
      bold: index === 1, fontSize: index === 1 ? 11 : 9, columnGap: 5, margin: [0, 3, 0, 0],
    }));
    return pdfBand([{
      fillColor: color.forest, color: color.white,
      stack: [
        { text: 'Cena bez DPH', color: color.lime, bold: true, fontSize: 10 },
        { text: money(model.totals.price), bold: true, fontSize: 23, margin: [0, 1, 0, 2] },
        { text: rateLine(model.scope), margin: [0, 0, 0, 6] },
        { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 214, y2: 0, lineWidth: 0.65, lineColor: '#537461' }] },
        ...facts,
      ],
    }, {
      fillColor: color.tint,
      stack: [
        { text: headings.scope, style: 'sectionTitle' },
        ...pdfLines(scopeLines(model.scope)),
        { text: scopeNote(model.scope), style: 'description' },
      ],
    }], [214, '*']);
  }

  function pdfEnergy(energy) {
    const columns = energy.metrics.map(({ label, value, detail }) => ({
      width: '*', stack: [
        { text: label, fontSize: 8.5, color: color.green, bold: true },
        { text: value, fontSize: 15, bold: true, color: color.forest, margin: [0, 3, 0, 3] },
        { text: detail, fontSize: 8, color: color.muted },
      ],
    }));
    const bars = [{ text: headings.comparison, bold: true, color: color.green, fontSize: 8.5 }];
    energy.bars.forEach(({ label, value, fraction }, index) => {
      bars.push({ columns: [{ text: label }, { text: value, alignment: 'right', bold: true }], fontSize: 8, margin: [0, 3, 0, 1] });
      bars.push({ canvas: [
        { type: 'rect', x: 0, y: 0, w: 194, h: 4, color: '#dce7dc' },
        { type: 'rect', x: 0, y: 0, w: 194 * fraction, h: 4, color: index ? '#84978e' : '#639509' },
      ] });
    });
    columns.push({ width: 194, stack: bars });
    return { margin: [0, 8, 0, 0], unbreakable: true, stack: [
      pdfBand([{ columns, columnGap: 12, fillColor: color.pale }], ['*'], 10),
      { text: energy.note, style: 'description', margin: [1, 3, 0, 0] },
    ] };
  }

  function buildPdfDefinition(model) {
    const content = [...pdfHeader(model), pdfSummary(model)];
    if (model.energy) content.push(pdfEnergy(model.energy));
    content.push(pdfSection(headings.price, [
      pdfTable(headings.items, model.items.map(item => pdfRow(item.label, item.description, itemValues(item))),
        ['*', 58, 76, 80]),
    ]));
    if (model.alternatives.length) {
      const rows = model.alternatives.map(variant => pdfRow(alternativeLabel(variant), variant.reason || variant.estimate,
        alternativeValues(variant), variant.selected));
      const table = pdfTable(headings.alternativeColumns, rows, ['*', 49, 77, 72, 72, 73]);
      content.push({ ...pdfSection(alternativesTitle(model), [table]), unbreakable: true });
    }
    const ending = [];
    if (model.terms.trim()) ending.push(pdfSection(headings.terms, [{ text: model.terms }]));
    if (model.bank) ending.push({ text: 'Bankovní spojení: ' + model.bank, style: 'description', margin: [0, 6, 0, 0] });
    // Keep ordinary terms and bank details together, let long custom text flow to another page.
    if (ending.length) content.push({ stack: ending, unbreakable: model.terms.length < 380 && !model.terms.includes('\n') && model.bank.length < 100 });

    return {
      info: { title: [model.title, model.number, model.revision?.label, model.revision?.versionId].filter(Boolean).join(' · ') },
      pageSize: 'A4',
      pageMargins: [32, 27, 32, 34],
      defaultStyle: { font: 'Roboto', fontSize: 9, color: color.ink, lineHeight: 1.06 },
      styles: {
        caption: { fontSize: 9, bold: true, color: color.green, margin: [0, 0, 0, 3] },
        sectionTitle: { fontSize: 11, bold: true, color: color.forest, margin: [0, 0, 0, 5] },
        description: { fontSize: 8, color: color.muted, margin: [0, 2, 0, 0] },
      },
      footer: (page, count) => ({
        margin: [32, 8, 32, 0], fontSize: 8, color: color.muted,
        columns: [
          { text: [model.supplier.name, model.title, model.number, model.revision?.label, model.revision?.versionId].filter(Boolean).join('  ·  ') },
          { text: 'Strana ' + page + ' / ' + count, width: 'auto', alignment: 'right' },
        ],
      }),
      content,
    };
  }

  return { supplierFor, createOffer, renderOffer, buildPdfDefinition, offerMessage, cycleQuantity };
});
