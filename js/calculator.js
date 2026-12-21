(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.PURCalculator = factory();
  }
})(globalThis, function () {
  'use strict';

  const CAVITY = 'Výplň dutin / litá pěna';
  const SOLO_PERCENT = 60;
  // URSA PUREFLOC Universal, CZ technical sheet, page 2 (source and units in docs/URSA.md).
  // Keep the declared R and the two independent minimums, including rounding in the sheet.
  const URSA = {
    name: 'URSA PUREFLOC Universal', bagKg: 16.6, pallet: 26,
    loose: {
      sites: ['Půdní prostor', 'Vodorovný strop', 'Strop s vazníky'],
      lambda: 0.036, min: 20, max: 25,
      rows: [
        [200,198,5.5,4,24.1], [220,216,6,4.4,26.3], [240,234,6.5,4.8,28.5],
        [255,252,7,5.1,30.7], [275,270,7.5,5.5,32.9], [295,288,8,5.9,35],
        [310,306,8.5,6.2,37.2], [330,324,9,6.6,39.4], [350,342,9.5,7,41.6],
        [365,360,10,7.3,43.8], [385,378,10.5,7.7,46], [400,396,11,8,48.2],
        [420,414,11.5,8.4,50.4], [440,432,12,8.8,52.6], [455,450,12.5,9.1,54.8],
        [475,468,13,9.5,57], [495,486,13.5,9.9,59.1], [510,504,14,10.2,61.3],
      ].map(([mm, finalMm, R, minKg, packs]) => ({ mm, finalMm, R, minKg, packs })),
    },
    cavity: {
      sites: ['Šikmá střecha', 'Strop', 'Stěna'],
      lambda: 0.034, min: 30, max: 40,
      rows: [
        [60,1.8,10.8], [80,2.4,14.5], [100,2.9,18.1], [120,3.5,21.7],
        [140,4.1,25.3], [160,4.7,28.9], [180,5.3,32.5], [200,5.9,36.1],
        [220,6.5,39.8], [240,7.1,43.4], [260,7.6,47], [280,8.2,50.6],
        [300,8.8,54.2], [320,9.4,57.8], [340,10,61.4], [360,10.6,65.1],
        [380,11.2,68.7], [400,11.8,72.3],
      ].map(([mm, R, packs]) => ({ mm, finalMm: mm, R, minKg: mm * 30 / 1000, packs })),
    },
  };

  const DEFAULT = {
    job: {
      technology: 'pur',
      ursaMethod: 'loose',
      ursaArea: null,
      ursaLooseSite: URSA.loose.sites[0],
      ursaCavitySite: URSA.cavity.sites[0],
      ursaLooseMm: 255,
      ursaDepth: null,
      ursaClosed: false,
      ursaSlope: 0,
      ursaLooseDensity: URSA.loose.min,
      ursaCavityDensity: URSA.cavity.min,
      ursaManualPrice: null,
      ursaTargetPrice: null,
      ursaPaidDays: null,
      area: 120,
      quantityMode: 'area',
      cycleCount: null,
      netVolume: null,
      volumeArea: null,
      cavityPerf: null,
      thick: 250,
      foam: 'S500 – měkká',
      method: 'Rastr s ořezem',
      construction: 'Šikmá střecha mezi krokvemi',
      condition: 'Vysoký strop / lešení',
      cover: 'Minimální zakrytí',
      distance: 90,
      distanceSource: 'manual',
      route: {
        originQuery: '', destinationQuery: '', originName: '', destinationName: '',
        startLon: null, startLat: null, endLon: null, endLat: null,
        lengthMeters: null, durationSeconds: null, calculatedAt: '', restricted: false,
      },
      logisticsMode: 'auto',
      strategy: 2,
      vat: '12 %',
      manualPrice: 620,
      manualCyclePrice: null,
      manualVolumePrice: null,
      customMargin: null,
      targetPrice: null,
      supplierProfile: 'PP',
      advance: false,
      advancePercent: 30,
      heatingPrice: null,
      supportAmount: null,
      number: '',
      customer: null,
      address: null,
      contact: null,
      customerPhone: null,
      customerEmail: null,
      customerContactNote: null,
      date: '',
      detail: null,
      trips: 1,
      paidDays: null,
      laborMode: 'time',
      nights: 0,
      crew: 2,
      mealDays: 0,
      other: 0,
      thickVariant: 'Zadaná',
      layers: 1,
      first: 30,
      second: 'H200 / SF 640100',
      overlap: 25,
      extra: 8,
      finish: 'Standardní úklid',
      performance: 'Norma OTZ',
      manualPerf: null,
      hose: 62,
      surcharge: 'Ne',
      fixed: 0,
      commission: 0,
      foil: null,
      tape: null,
      bags: null,
      customerAddress: '',
      customerIco: '',
      customerDic: ''
    },
    rates: {
      ursaBagPrice: null,
      ursaMachine: null,
      ursaWage: null,
      ursaPpe: null,
      ursaLoosePerf: null,
      ursaCavityPerf: null,
      ursaSoloWage: null,
      ursaSoloPpe: null,
      ursaSoloLoosePerf: null,
      ursaSoloCavityPerf: null,
      originAddress: 'Jeseník',
      supplier: 'Petr Drochýtek',
      supplierAddress: 'Na Úbočí 551/6, 790 01 Jeseník',
      ico: '23169249',
      phone: '+420 703 426 566',
      email: 'pdrochytek@gmail.com',
      bank: '1668332173/0800',
      dic: null,
      valid: 14,
      iso: 73,
      crewCost: 6500,
      soloWage: null,
      soloPpe: null,
      machine: 1800,
      ppe: 350,
      km: 16,
      meal: 450,
      hotel: 1800,
      hotelUnit: 'Posádka',
      overnightThresholdKm: 100,
      foilCost: 3.5,
      tapeCost: 1.4,
      bagCost: 12,
      hours: 8,
      bagL: 120,
      compression: 1,
      surchargeCost: 3500,
      isoDrum: 250,
      cycleL: 0.1034,
      cycleKg: 0.11779448621553884,
      foams: [
        {
          name: 'S500 – měkká',
          code: 'SF 640221',
          kg: 11,
          lam: 0.037,
          max: null,
          ratio: 52.083333333333336,
          isoD: 1.23,
          polyD: null,
          drum: 230,
          price: 97
        },
        {
          name: 'H200 / SF 640100',
          code: 'SF 640100',
          kg: 42,
          lam: 0.023,
          max: 40,
          ratio: 51.46443514644352,
          isoD: 1.23,
          polyD: 1.16,
          drum: 220,
          price: 99.32
        },
        {
          name: 'H ROOF – střešní',
          code: 'SF 640183',
          kg: 50,
          lam: 0.027,
          max: null,
          ratio: 53.191489361702125,
          isoD: 1.23,
          polyD: null,
          drum: 220,
          price: 99.32
        }
      ],
      norms: [
        [100, 155, 200, 235, 105],
        [150, 140, 175, 210, 80],
        [200, 125, 160, 190, 62],
        [250, 102, 132, 145, 50],
        [300, 85, 105, 100, 40],
        [350, 70, 88, 88, 35]
      ],
      conditions: [
        ['Standard', 1],
        ['Vysoký strop / lešení', 0.78],
        ['Členité podkroví', 0.65],
        ['Složitá rekonstrukce', 0.55],
        ['Extrémní členitost', 0.35]
      ],
      covers: [
        ['Minimální zakrytí', 1.08, 0.25, 0.5],
        ['Standardní zakrytí', 1, 0.8, 1.6],
        ['Náročné zakrytí', 0.85, 1.5, 3],
        ['Zákazník již zakryl', 1.12, 0.05, 0.1],
        ['Zákazník nezakryl', 0.85, 1, 2]
      ],
      finishes: [
        ['Standardní úklid', 1],
        ['Složitý úklid / ořez', 0.88]
      ],
      variants: [
        ['O 40 mm méně', -40],
        ['Zadaná', 0],
        ['O 40 mm více', 40],
        ['O 80 mm více', 80]
      ],
      margins: [
        ['Akce', 25],
        ['B2C', 38],
        ['B2B', 20],
        ['Rámcová', 15]
      ],
      methods: ['Rastr s ořezem', 'K hraně bez ořezu', 'Volná plocha'],
      constructions: [
        'Šikmá střecha mezi krokvemi',
        'Šikmá střecha mezi a pod krokvemi',
        'Strop nepochozí půdy / vazníkový krov',
        'Strop pod záklopem z OSB nebo obdobných desek',
        'Dřevostavba – výplň rámových obvodových stěn',
        'Dřevostavba – souvislá izolační vrstva stěny',
        'Podlaha na terénu / pod potěrem',
        'Základy a sokly',
        'Stropy a podhledy z chladné strany',
        'Provětrávané fasády',
        'Vnější izolace střech',
        'Průmyslové a zemědělské haly / plechové konstrukce',
        'Nádrže, potrubí a technologické celky',
        'Akustická izolace příček a dutin',
        'Obytné dodávky a karavany',
        'Kontejnery, mobilheimy a modulární stavby',
        CAVITY,
      ],
      vats: ['Vyberte režim', '12 %', '21 %', 'Neplátce', 'Přenesení daňové povinnosti']
    }
  };

  const isPositive = value => Number.isFinite(value) && value > 0;
  const isNonnegative = value => Number.isFinite(value) && value >= 0;
  const isNonnegativeInteger = value => Number.isInteger(value) && value >= 0;
  const isBlank = value => value == null || value === '';

  function inputError(output, key, message) {
    output.errors.push(message);
    (output.inputErrors ??= []).push({ key, message });
  }

  function validateDistance(job, output) {
    if (!isNonnegative(job.distance)) inputError(output, 'distance', isBlank(job.distance)
      ? 'Doplňte jednosměrnou vzdálenost v poli „Km tam“.'
      : 'V poli „Km tam“ zadejte nezápornou vzdálenost v km.');
  }
  const ceil = value => Math.ceil(value - 1e-10);
  const asArray = value => Array.isArray(value) ? value : [];
  const findRow = (table, key) => typeof key === 'string' && key.length
    ? asArray(table).find(row => Array.isArray(row) && row[0] === key) : undefined;
  const fromCents = cents => cents / 100;
  const normalizeRouteQuery = value => typeof value === 'string'
    ? value.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('cs') : '';

  function hasValidSavedRoute(job, rates) {
    const route = job.route;
    if (!route || typeof route !== 'object' || Array.isArray(route)) return false;
    const origin = normalizeRouteQuery(rates.originAddress);
    const destination = normalizeRouteQuery(job.address);
    const coordinate = (value, limit) => Number.isFinite(value) && Math.abs(value) <= limit;
    return Boolean(origin && destination &&
      normalizeRouteQuery(route.originQuery) === origin &&
      normalizeRouteQuery(route.destinationQuery) === destination &&
      typeof route.originName === 'string' && route.originName.trim() &&
      typeof route.destinationName === 'string' && route.destinationName.trim() &&
      coordinate(route.startLon, 180) && coordinate(route.startLat, 90) &&
      coordinate(route.endLon, 180) && coordinate(route.endLat, 90) &&
      isNonnegative(route.lengthMeters) && isNonnegative(route.durationSeconds) &&
      // The adapter stores this exact quotient. Do not accept rounded km that
      // could move a route across the inclusive accommodation threshold.
      job.distance === route.lengthMeters / 1000 &&
      typeof route.restricted === 'boolean' &&
      typeof route.calculatedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(route.calculatedAt) &&
      Number.isFinite(Date.parse(route.calculatedAt)));
  }

  const isVariantKey = key => typeof key === 'string' && key.trim().length > 0;

  function findVariant(rates, key) {
    if (!isVariantKey(key)) return undefined;
    const matches = asArray(rates?.variants).filter(row => Array.isArray(row) && row[0] === key);
    return matches.length === 1 ? matches[0] : undefined;
  }

  function multiplyAndRound(decimal, integer, divisor = 1) {
    if (!Number.isFinite(decimal) || !Number.isInteger(integer)) return NaN;

    // Round using the decimal operands so floating-point multiplication cannot move a half-cent tie.
    const [coefficient, exponent = '0'] = String(Math.abs(decimal)).split('e');
    const [whole, fraction = ''] = coefficient.split('.');
    const scale = Number(exponent) - fraction.length;
    const digits = BigInt(whole + fraction);
    const numerator = digits * BigInt(integer) * 10n ** BigInt(Math.max(scale, 0));
    const denominator = BigInt(divisor) * 10n ** BigInt(Math.max(-scale, 0));
    const quotient = numerator / denominator;
    const roundUp = numerator % denominator * 2n >= denominator;
    const rounded = Number(roundUp ? quotient + 1n : quotient);
    return decimal < 0 && rounded !== 0 ? -rounded : rounded;
  }

  function toCents(amount) {
    return multiplyAndRound(amount, 100);
  }

  function roundMoney(amount) {
    return fromCents(toCents(amount));
  }

  function advancePayment(job, total) {
    if (job.advance !== true) return null;
    const percent = job.advancePercent === undefined ? DEFAULT.job.advancePercent : job.advancePercent;
    if (!isPositive(percent) || percent > 100 || roundMoney(percent) !== percent) {
      return { error: 'Zadejte zálohu od 0,01 do 100 % s nejvýše dvěma desetinnými místy.' };
    }
    const totalCents = toCents(total);
    if (!Number.isSafeInteger(totalCents)) return null;
    const paid = multiplyAndRound(percent, totalCents, 100);
    return { advancePercent: percent, advance: fromCents(paid), balance: fromCents(totalCents - paid) };
  }

  function priceStrategy(baseUnitPrice, quantity, surchargeCents) {
    const baseCents = multiplyAndRound(quantity, toCents(baseUnitPrice));
    return {
      baseUnitPrice,
      basePrice: fromCents(baseCents),
      surcharge: fromCents(surchargeCents),
      price: fromCents(baseCents + surchargeCents),
    };
  }

  function getPerformance(job, rates, thickness, overlap, condition, cover, finish) {
    if (job.construction === CAVITY) return job.cavityPerf;
    if (job.performance === 'Ruční výkon') return job.manualPerf;
    if (job.performance !== 'Norma OTZ' || job.layers !== 1 || ![1, 2].includes(job.crew) ||
        thickness < 100 || thickness > 350) return NaN;

    const [softFoam, , roofFoam] = asArray(rates.foams);
    const methods = asArray(rates.methods);
    const methodIndex = methods.indexOf(job.method);
    if (job.foam === roofFoam?.name || (methodIndex === 0 && overlap !== 25)) return NaN;

    const column = job.foam === softFoam?.name ? methodIndex + 1 : 4;
    const lowerIndex = Math.min(5, Math.floor((thickness - 100) / 50));
    const upperIndex = Math.min(lowerIndex + 1, 5);
    const norms = asArray(rates.norms);
    const lower = asArray(norms[lowerIndex]);
    const upper = asArray(norms[upperIndex]);
    if (![lower[column], upper[column], condition[1], cover[1], finish[1]].every(isPositive)) return NaN;

    let norm = lower[column];
    if (lowerIndex !== upperIndex) {
      if (!isPositive(lower[0]) || !isPositive(upper[0]) || upper[0] <= lower[0]) return NaN;
      norm += (thickness - lower[0]) * (upper[column] - lower[column]) / (upper[0] - lower[0]);
    }
    const edgeFactor = overlap === 0 && methodIndex !== 0 ? 1.05 : 1;
    const pair = norm * condition[1] * cover[1] * finish[1] * edgeFactor;
    return job.crew === 1 ? pair * (SOLO_PERCENT / 100) : pair;
  }

  function planWork(output, job, rates, normDays, logisticsMode, overnightThreshold) {
    output.normDays = normDays;
    output.normHours = output.normDays * rates.hours;
    output.reserve = ceil(output.normDays);
    output.days = isBlank(job.paidDays) ? output.reserve : job.paidDays;
    // A site day drives equipment and travel. Only historical offers billed a full
    // day of labor for every site day. Keep the unrounded fraction for pricing.
    const laborDays = job.laborMode === 'days' ? output.days : output.normDays;
    output.hours = laborDays * rates.hours;
    const overnight = logisticsMode === 'auto' && job.distance > overnightThreshold;
    output.logisticsMode = logisticsMode === 'auto' ? (overnight ? 'overnight' : 'commute') : 'manual';
    output.trips = logisticsMode === 'auto' ? (overnight ? 1 : output.days) : job.trips;
    output.nights = logisticsMode === 'auto' ? (overnight ? Math.max(0, output.days - 1) : 0) : job.nights;
    output.km = job.distance * 2 * output.trips;
    output.travelCost = output.km * rates.km;
    output.accommodationCost = output.nights * rates.hotel * (rates.hotelUnit === 'Osoba' ? job.crew : 1);
    return laborDays;
  }

  function calculateUrsa(job, rates) {
    const cavity = job.ursaMethod === 'cavity';
    const spec = cavity ? URSA.cavity : URSA.loose;
    const site = cavity ? job.ursaCavitySite : job.ursaLooseSite;
    const t = cavity ? job.ursaDepth : job.ursaLooseMm;
    const density = cavity ? job.ursaCavityDensity : job.ursaLooseDensity;
    const area = job.ursaArea;
    const row = spec.rows.find(entry => entry.mm === t);
    const o = {
      ursa: true, cavity, t, area, density, referenceThickness: t, lambda: spec.lambda,
      construction: site, application: cavity ? 'Plnění uzavřené dutiny' : 'Volné foukání',
      errors: [], warnings: [], layers: [], technicalValid: false,
    };
    const fail = message => o.errors.push(message);
    if (!['cavity', 'loose'].includes(job.ursaMethod) || !spec.sites.includes(site)) fail('Vyberte způsob foukání a konstrukci.');
    if (!isPositive(area)) fail('Zadejte čistou izolovanou plochu v m².');
    if (cavity && job.ursaClosed !== true) fail('Potvrďte, že je dutina uzavřená a bude vyplněna v celé hloubce.');
    if (!cavity && (!isNonnegative(job.ursaSlope) || job.ursaSlope > 10)) fail('Volné foukání je možné při sklonu 0 až 10°.');
    if (!row) fail(cavity ? 'Zadejte skutečnou hloubku dutiny od 60 do 400 mm po 20 mm. Jiný rozměr vyžaduje individuální posouzení.'
      : 'Vyberte montážní tloušťku z tabulky URSA.');
    if (!isPositive(density) || density < spec.min || density > spec.max) fail('Objemová hmotnost musí být ' + spec.min + ' až ' + spec.max + ' kg/m³.');
    if (o.errors.length) return o;

    const reference = asArray(rates.foams).find(item => item?.code === 'SF 640221');
    o.referenceLambda = reference?.lam;
    o.finalMm = row.finalMm;
    o.R = row.R;
    o.volume = area * t / 1000;
    o.kg = Math.max(area * row.minKg, o.volume * density);
    o.packMinimum = ceil(area * row.packs / 100);
    o.packCount = Math.max(1, o.packMinimum, ceil(o.kg / URSA.bagKg));
    o.deliveredKg = o.packCount * URSA.bagKg;
    if (!isPositive(o.volume) || !Number.isSafeInteger(o.packCount)) {
      fail('Zkontrolujte rozsah zadané plochy.');
      return o;
    }
    o.layers = [{ name: URSA.name, mm: t, R: o.R, vol: o.volume, kg: o.kg }];
    o.technicalValid = true;
    const solo = job.crew === 1;
    const perf = solo ? (cavity ? rates.ursaSoloCavityPerf : rates.ursaSoloLoosePerf)
      : (cavity ? rates.ursaCavityPerf : rates.ursaLoosePerf);
    const wage = solo ? rates.ursaSoloWage : rates.ursaWage;
    const ppe = solo ? rates.ursaSoloPpe : rates.ursaPpe;
    if (![1, 2].includes(job.crew)) fail('Pro URSA zvolte jednoho nebo dva pracovníky.');
    const manual = job.logisticsMode === 'manual';
    if (!['manual','auto'].includes(job.logisticsMode) || !['manual','mapy'].includes(job.distanceSource)
        || (job.distanceSource === 'mapy' && !hasValidSavedRoute(job, rates))
        || (!manual && !isNonnegative(rates.overnightThresholdKm))) {
      fail('Zkontrolujte vzdálenost, výjezdy a režim dopravy.');
    }
    validateDistance(job, o);
    if (manual && !isNonnegativeInteger(job.trips)) inputError(o, 'trips', 'Zpáteční výjezdy musí být celé nezáporné číslo.');
    if (manual && !isNonnegativeInteger(job.nights)) inputError(o, 'nights', 'Počet nocí musí být celé nezáporné číslo.');
    if (!isBlank(job.ursaPaidDays) && (!isNonnegativeInteger(job.ursaPaidDays) || job.ursaPaidDays < 1))
      inputError(o, 'ursaPaidDays', 'Dny v ceně musí být celé kladné číslo.');
    if (!isNonnegativeInteger(job.mealDays) || ![job.other, job.fixed, job.commission, rates.km, rates.meal, rates.hotel].every(isNonnegative)
        || job.commission >= 100 || !['Osoba', 'Posádka'].includes(rates.hotelUnit)
        || !['Ano', 'Ne'].includes(job.surcharge) || (job.surcharge === 'Ano' && !isNonnegative(rates.surchargeCost)) || !isPositive(rates.hours)) {
      fail('Zkontrolujte společné sazby a ostatní náklady.');
    }
    if (o.errors.length) return o;
    const missing = [];
    if (!isPositive(perf)) missing.push('výkon ' + (cavity ? 'pro dutiny' : 'pro volné foukání'));
    if (!isPositive(rates.ursaBagPrice)) missing.push('cenu pytle');
    if (!isNonnegative(wage)) missing.push('práci');
    if (!isNonnegative(rates.ursaMachine)) missing.push('stroj');
    if (!isNonnegative(ppe)) missing.push('OOPP');
    // Keep labor, logistics and the pricing strategies in sync with PUR, without using
    // foam-specific quantities, performance modifiers, round-up rules or unit inputs.
    const pricedJob = { ...job, quantityMode: 'area', paidDays: job.ursaPaidDays, laborMode: 'time',
      manualPrice: job.ursaManualPrice, targetPrice: job.ursaTargetPrice };
    if (isPositive(perf)) {
      if (!isPositive(o.volume / perf) || !Number.isSafeInteger(ceil(o.volume / perf)) || ceil(o.volume / perf) < 1) {
        fail('Zkontrolujte plochu a výkon foukání.');
        return o;
      }
      o.volumePerf = perf;
      o.perf = perf * 1000 / t;
      planWork(o, pricedJob, rates, o.volume / perf, job.logisticsMode, rates.overnightThresholdKm);
    }
    if (missing.length) {
      o.missingUrsaRates = true;
      fail('V Nastavení → Foukaná URSA doplňte ' + missing.join(', ') + ' (' + (solo ? '1 pracovník' : '2 pracovníci') + ').');
      return o;
    }
    o.hourlyWage = wage / rates.hours;
    o.costItems = [
      ['Materiál URSA', o.packCount * rates.ursaBagPrice],
      ['Posádka', o.normDays * wage],
      ['Stroj a OOPP', o.days * (rates.ursaMachine + ppe)],
      ['Doprava', o.travelCost],
      ['Stravné a ubytování', job.crew * job.mealDays * rates.meal + o.accommodationCost],
      ['Ostatní / pevná provize', job.other + job.fixed],
    ];
    if (o.costItems.some(([, amount]) => !isNonnegative(amount))) {
      fail('Zkontrolujte množství a náklady na foukání.');
      return o;
    }
    return finishPrice(o, pricedJob, rates);
  }

  function ursaVariants(job, rates) {
    const cavity = job.ursaMethod === 'cavity';
    const rows = URSA.loose.rows;
    const selected = rows.findIndex(row => row.mm === job.ursaLooseMm);
    const first = Math.max(0, Math.min(selected - 1, rows.length - 4));
    // A real cavity has one full depth. Don't suggest a cheaper partial fill.
    const choices = cavity ? [job.ursaDepth] : rows.slice(first, first + 4).map(row => row.mm);
    const variants = choices.map(mm => {
      const calculation = calculate(cavity ? job : { ...job, ursaLooseMm: mm }, rates);
      return {
        key: String(mm), label: cavity ? 'Celá dutina' : 'Montážní vrstva', thickness: mm,
        selected: cavity || mm === job.ursaLooseMm, available: !calculation.errors.length && isPositive(calculation.price),
        calculation, difference: NaN,
      };
    });
    const base = variants.find(v => v.selected && v.available);
    for (const v of variants) if (base && v.available) v.difference = fromCents(toCents(v.calculation.price) - toCents(base.calculation.price));
    return variants;
  }

  function calculate(job = {}, rates = {}) {
    job = job ?? {};
    rates = rates ?? {};
    if (job.technology === 'ursa') return calculateUrsa(job, rates);
    if (job.technology !== undefined && job.technology !== 'pur') return { errors: ['Vyberte typ izolace.'], warnings: [] };
    const output = { errors: [], warnings: [] };
    const fail = message => output.errors.push(message);
    const byCycles = job.quantityMode === 'cycles';
    const byVolume = job.quantityMode === 'volume';
    const cavity = job.construction === CAVITY;
    const reference = byVolume
      ? (isPositive(job.netVolume) && isPositive(job.volumeArea) ? job.netVolume * 1000 / job.volumeArea : NaN)
      : job.thick;
    const variantOffset = findVariant(rates, job.thickVariant)?.[1];
    const thickness = Number.isFinite(variantOffset) && Number.isFinite(reference)
      ? reference + variantOffset : NaN;
    // At fixed volume the covered area varies with thickness. Never use a stale m² input.
    let area = byCycles ? 1 : byVolume
      ? (variantOffset === 0 ? job.volumeArea : job.netVolume * 1000 / thickness) : job.area;
    const condition = findRow(rates.conditions, job.condition);
    const cover = findRow(rates.covers, job.cover);
    const finish = findRow(rates.finishes, job.finish);
    const methods = asArray(rates.methods);
    const constructions = asArray(rates.constructions);
    const overlap = !cavity && job.method === methods[0] ? job.overlap : 0;
    // Older direct callers retain their explicit trips/nights. New jobs use
    // automatic logistics, while the stored manual inputs remain untouched.
    const logisticsMode = job.logisticsMode === undefined ? 'manual' : job.logisticsMode;
    const distanceSource = job.distanceSource === undefined ? 'manual' : job.distanceSource;
    const overnightThreshold = rates.overnightThresholdKm === undefined ? 100 : rates.overnightThresholdKm;
    output.t = thickness;
    output.referenceThickness = reference;
    output.application = cavity ? 'Lití do dutin bez přesahu pro ořez' : job.method;
    output.over = overlap;

    if (job.quantityMode !== undefined && !['area', 'cycles', 'volume'].includes(job.quantityMode)) fail('Vyberte zadání v m², cyklech nebo m³.');
    if (byCycles && !isPositive(job.cycleCount)) fail('Zadejte kladný počet cyklů.');
    if (!Number.isFinite(variantOffset)) fail('Neplatná varianta tloušťky.');
    if (byVolume && !isPositive(reference)) {
      fail('Pro výpočet tloušťky zadejte čistý objem v m³ i orientační plochu v m².');
    } else if (!isPositive(area) || !isPositive(reference) ||
        (Number.isFinite(variantOffset) && !isPositive(thickness))) {
      fail(byCycles ? 'Tloušťka musí být kladná.' : 'Plocha a tloušťka musí být kladné.');
    }
    if (![1, 2].includes(job.layers) ||
        (job.layers === 2 && (!isPositive(job.first) || job.first >= thickness))) {
      fail('Neplatná tloušťka první vrstvy.');
    }
    if ((!cavity && (typeof job.method !== 'string' || !methods.includes(job.method) || !isNonnegative(job.overlap))) ||
        typeof job.construction !== 'string' || !constructions.includes(job.construction) ||
        !condition || !cover || !finish ||
        !isNonnegative(job.extra) || job.extra >= 100 || !isNonnegative(job.hose)) {
      fail('Neplatné technické zadání.');
    }
    if (!['auto', 'manual'].includes(logisticsMode)) fail('Neplatný režim dopravy.');
    if (!['manual', 'mapy'].includes(distanceSource)) {
      fail('Neplatný zdroj vzdálenosti. Zadejte kilometry ručně nebo znovu načtěte dojezd.');
    } else if (distanceSource === 'mapy' && !hasValidSavedRoute(job, rates)) {
      fail('Uložená trasa Mapy.com je neplatná nebo neodpovídá zadaným místům. Načtěte dojezd znovu.');
    }
    validateDistance(job, output);
    if (logisticsMode === 'manual' && !isNonnegativeInteger(job.trips))
      inputError(output, 'trips', 'Zpáteční výjezdy musí být celé nezáporné číslo.');
    if (logisticsMode === 'manual' && !isNonnegativeInteger(job.nights))
      inputError(output, 'nights', 'Počet nocí musí být celé nezáporné číslo.');
    if (!isNonnegativeInteger(job.crew) || job.crew < 1)
      inputError(output, 'crew', 'Počet pracovníků posádky musí být celé kladné číslo.');
    if (!isNonnegativeInteger(job.mealDays))
      inputError(output, 'mealDays', 'Dny se stravným musí být celé nezáporné číslo.');
    if (!isNonnegative(job.other)) inputError(output, 'other', 'Další náklady musí být nezáporné číslo v Kč.');
    if (!isNonnegative(job.fixed)) inputError(output, 'fixed', 'Pevná provize / režie musí být nezáporné číslo v Kč.');
    if (!isNonnegative(job.commission) || job.commission >= 100)
      inputError(output, 'commission', 'Provize z ceny musí být od 0 do méně než 100 %.');
    if (!isBlank(job.paidDays) && (!isNonnegativeInteger(job.paidDays) || job.paidDays < 1))
      inputError(output, 'paidDays', 'Dny v ceně musí být celé kladné číslo; prázdné pole znamená automatický výpočet.');
    if (!isBlank(job.foil) && !isNonnegative(job.foil))
      inputError(output, 'foil', 'Množství fólie musí být nezáporné číslo; prázdné pole znamená automatický výpočet.');
    if (!isBlank(job.tape) && !isNonnegative(job.tape))
      inputError(output, 'tape', 'Délka pásky musí být nezáporné číslo; prázdné pole znamená automatický výpočet.');
    if (!isBlank(job.bags) && !isNonnegativeInteger(job.bags))
      inputError(output, 'bags', 'Počet pytlů musí být celé nezáporné číslo; prázdné pole znamená automatický výpočet.');
    if (!['Ano', 'Ne'].includes(job.surcharge))
      inputError(output, 'surcharge', 'U příplatku za nepřipravenost vyberte Ano nebo Ne.');
    if (job.laborMode !== undefined && !['time', 'days'].includes(job.laborMode)) fail('Neplatný způsob výpočtu práce.');
    const wage = job.crew === 1 ? rates.soloWage : rates.crewCost;
    const ppe = job.crew === 1 ? rates.soloPpe : rates.ppe;
    const nonnegativeRates = [rates.iso, rates.machine, rates.km, rates.meal,
      rates.hotel, rates.foilCost, rates.tapeCost, rates.bagCost, rates.surchargeCost];
    if (job.crew !== 1) nonnegativeRates.push(wage, ppe);
    const positiveRates = [rates.hours, rates.bagL, rates.compression, rates.isoDrum];
    if (!nonnegativeRates.every(isNonnegative) || !positiveRates.every(isPositive) ||
        !['Osoba', 'Posádka'].includes(rates.hotelUnit)) {
      fail('Neplatné sazby nebo parametry.');
    }
    if (logisticsMode === 'auto' && !isNonnegative(overnightThreshold)) {
      fail('Limit vzdálenosti pro nocleh musí být nezáporné číslo.');
    }
    if (output.errors.length) return output;

    const layerSpecs = job.layers === 2
      ? [[job.foam, job.first, 0], [job.second, thickness - job.first, overlap]]
      : [[job.foam, thickness, overlap]];
    const foams = asArray(rates.foams);
    output.layers = [];
    for (const [name, mm, add] of layerSpecs) {
      const foam = typeof name === 'string' && name ? foams.find(entry => entry?.name === name) : undefined;
      if (!foam || !isPositive(foam.kg) || !isNonnegative(foam.price) || !isPositive(foam.drum)) {
        fail('Neplatné parametry pěny.');
        return output;
      }
      const hasDensities = isPositive(foam.isoD) && isPositive(foam.polyD);
      let ratio = Number.isFinite(foam.ratio) ? foam.ratio / 100 : NaN;
      if (foam.code === 'SF 640100') {
        ratio = hasDensities ? foam.isoD / (foam.isoD + foam.polyD) : NaN;
      }
      if (!isPositive(ratio) || ratio >= 1) {
        fail('Neplatný poměr ISO/polyol.');
        return output;
      }
      const vol = area * mm / 1000;
      const spray = area * (mm + add) / 1000;
      const kg = spray * foam.kg * (1 + job.extra / 100);
      const iso = kg * ratio;
      const poly = kg - iso;
      const byVol = hasDensities && isPositive(rates.cycleL);
      const cycles = byVol ? (iso / foam.isoD + poly / foam.polyD) / rates.cycleL
        : isPositive(rates.cycleKg) ? kg / rates.cycleKg : NaN;
      output.layers.push({
        name, mm, add, vol, spray, kg, iso, poly,
        cost: iso * rates.iso + poly * foam.price,
        cycles, byVol,
        passes: isPositive(foam.max) ? ceil((mm + add) / foam.max) : null,
        R: isPositive(foam.lam) ? mm / 1000 / foam.lam : NaN,
        drum: foam.drum,
      });
    }

    const sum = key => output.layers.reduce((total, layer) => total + layer[key], 0);
    if (byCycles) {
      // For fixed layer depths, material and cycles grow linearly with area.
      // Scale the existing 1 m² calculation rather than duplicating its formula.
      area = job.cycleCount / sum('cycles');
      if (!isPositive(area)) {
        fail('Z cyklů nelze určit použitelnou plochu. Zkontrolujte počet cyklů a nastavení pěny a stroje.');
        output.layers = [];
        return output;
      }
      for (const layer of output.layers) {
        for (const key of ['vol', 'spray', 'kg', 'iso', 'poly', 'cost', 'cycles']) layer[key] *= area;
      }
    }
    output.area = area;
    output.volume = byVolume ? job.netVolume : sum('vol');
    output.spray = sum('spray');
    output.kg = sum('kg');
    output.iso = sum('iso');
    output.poly = sum('poly');
    output.cycles = byCycles ? job.cycleCount : sum('cycles');
    output.R = sum('R');
    output.isoDrums = ceil(output.iso / rates.isoDrum);
    const polyolByFoam = new Map();
    for (const layer of output.layers) {
      const previous = polyolByFoam.get(layer.name);
      polyolByFoam.set(layer.name, { kg: (previous?.kg ?? 0) + layer.poly, drum: layer.drum });
    }
    output.polyDrums = Object.fromEntries(Array.from(polyolByFoam,
      ([name, { kg, drum }]) => [name, ceil(kg / drum)]));
    output.passes = output.layers.every(layer => layer.passes !== null) ? sum('passes') : NaN;
    output.cycleMethod = output.layers.every(layer => layer.byVol) ? 'Odhad z objemu kapalin'
      : output.layers.some(layer => layer.byVol) ? 'Kombinovaný odhad' : 'Odhad z hmotnosti';

    output.perf = getPerformance(job, rates, thickness, overlap, condition, cover, finish);
    if (!isPositive(output.perf)) {
      fail(cavity ? 'Pro výplň dutin zadejte vlastní denní výkon v m²/den.' : 'Zadejte ruční denní výkon v pokročilých volbách.');
      return output;
    }
    const laborDays = planWork(output, job, rates, area / output.perf, logisticsMode, overnightThreshold);
    output.cyclesDay = output.cycles / output.normDays;
    // Work and logistics are meaningful before the first solo quote is priced.
    if (job.crew === 1 && (!isNonnegative(wage) || !isNonnegative(ppe))) {
      output.missingSoloRates = true;
      const missing = !isNonnegative(wage) && !isNonnegative(ppe) ? 'sazby práce a OOPP'
        : !isNonnegative(wage) ? 'sazbu práce' : 'sazbu OOPP';
      fail('Pro výpočet ceny doplňte ' + missing + ' v Nastavení → Jeden pracovník.');
      return output;
    }
    if ((isBlank(job.foil) && !isNonnegative(cover[2])) ||
        (isBlank(job.tape) && !isNonnegative(cover[3]))) {
      fail('Neplatné množství zakrytí nebo odpadu.');
      return output;
    }
    output.foil = isBlank(job.foil) ? area * cover[2] : job.foil;
    output.tape = isBlank(job.tape) ? area * cover[3] : job.tape;
    output.bags = isBlank(job.bags)
      ? ceil(area * overlap / 1000 / (rates.bagL / 1000) / rates.compression) : job.bags;
    if (![output.foil, output.tape, output.bags].every(isNonnegative)) {
      fail('Neplatné množství zakrytí nebo odpadu.');
      return output;
    }
    output.hourlyWage = wage / rates.hours;
    output.costItems = [
      ['Suroviny', sum('cost')],
      ['Fólie, páska, pytle', output.foil * rates.foilCost + output.tape * rates.tapeCost + output.bags * rates.bagCost],
      ['Posádka', laborDays * wage],
      ['Stroj a OOPP', output.days * (rates.machine + ppe)],
      ['Doprava', output.travelCost],
      ['Stravné a ubytování', job.crew * job.mealDays * rates.meal + output.accommodationCost],
      ['Ostatní / pevná provize', job.other + job.fixed],
    ];
    return finishPrice(output, job, rates);
  }

  function finishPrice(output, job, rates) {
    const fail = message => output.errors.push(message);
    const warn = message => output.warnings.push(message);
    const byCycles = job.quantityMode === 'cycles';
    const byVolume = job.quantityMode === 'volume';
    const area = output.area;
    // Keep the full cost precision for the strategy and actual margin calculations.
    const cost = output.costItems.reduce((total, [, amount]) => total + amount, 0);
    output.cost = roundMoney(cost);
    const commissionRate = job.commission / 100;
    const surchargeCents = job.surcharge === 'Ano' ? toCents(rates.surchargeCost) : 0;
    const margins = asArray(rates.margins);
    const quoteQuantity = byCycles ? job.cycleCount : byVolume ? job.netVolume : area;
    function marginPrice(margin) {
      const valid = isNonnegative(margin) && margin / 100 + commissionRate < 1;
      const requiredRate = valid ? cost / (1 - margin / 100 - commissionRate) / quoteQuantity : NaN;
      const baseUnitPrice = byCycles || byVolume ? fromCents(Math.ceil(requiredRate * 100)) : Math.ceil(requiredRate);
      return priceStrategy(baseUnitPrice, quoteQuantity, surchargeCents);
    }
    output.strategyPrices = DEFAULT.rates.margins.map((_, index) => marginPrice(asArray(margins[index])[1]));
    const manualRate = byCycles ? job.manualCyclePrice : byVolume ? job.manualVolumePrice : job.manualPrice;
    const manualUnitPrice = isPositive(manualRate) && roundMoney(manualRate) >= 0.01 ? roundMoney(manualRate) : NaN;
    output.strategyPrices.push(priceStrategy(manualUnitPrice, quoteQuantity, surchargeCents));
    if (job.strategy === 6 || job.strategy === 7) {
      output.strategyPrices.push(marginPrice(job.customMargin));
    }
    if (job.strategy === 7) {
      // The requested net total already includes any separately itemized surcharge.
      // Reconcile the rounded rate by a visible line, keeping VAT and commission exact.
      const target = toCents(job.targetPrice);
      if (Number.isSafeInteger(target) && job.targetPrice !== fromCents(target)) {
        fail('Cílovou cenu zadejte nejvýše na dvě desetinná místa.');
        return output;
      }
      const base = target - surchargeCents;
      const unitCents = Math.round(base / quoteQuantity);
      if (!Number.isSafeInteger(target) || base <= 0 || !Number.isSafeInteger(unitCents) || unitCents < 1) {
        fail('Zadejte celkovou cenu bez DPH vyšší než příplatek a alespoň 0,01 Kč za jednotku.');
        return output;
      }
      const rate = fromCents(unitCents);
      output.strategyPrices[6] = {
        baseUnitPrice: rate, basePrice: fromCents(base), price: fromCents(target),
        surcharge: fromCents(surchargeCents),
        adjustment: fromCents(base - multiplyAndRound(quoteQuantity, unitCents)),
      };
    }
    output.prices = output.strategyPrices.map(strategy => strategy.price);
    const selected = Number.isInteger(job.strategy) ? output.strategyPrices[job.strategy - 1] : undefined;
    if (!isNonnegative(selected?.price)) {
      if (job.strategy === 6) fail('Zadejte nezápornou marži. Součet marže a provize musí být nižší než 100 %.');
      else if (job.strategy === 5) fail('Zadejte platnou ruční cenu v Kč za ' + (byCycles ? 'cyklus' : byVolume ? 'm³' : 'm²') + '.');
      else fail('Neplatná cenová varianta nebo součet marže a provize.');
      return output;
    }
    Object.assign(output, selected);
    output.perM = byCycles || byVolume || job.strategy === 7 ? output.basePrice / area : output.baseUnitPrice;
    output.effectivePerM = output.price / area;
    const priceCents = toCents(output.price);
    output.commission = fromCents(multiplyAndRound(job.commission, priceCents, 100));
    output.contribution = output.price - cost - output.commission;
    output.margin = output.price > 0 ? output.contribution / output.price : NaN;
    const vatPercent = new Map([
      ['12 %', 12], ['21 %', 21], ['Neplátce', 0], ['Přenesení daňové povinnosti', 0],
    ]).get(job.vat);
    output.vatRate = vatPercent / 100;
    const vatCents = multiplyAndRound(vatPercent, priceCents, 100);
    output.vat = fromCents(vatCents);
    output.total = fromCents(priceCents + vatCents);
    if (!Number.isFinite(output.vatRate)) warn('Vyberte režim DPH.');
    if (output.contribution < 0) warn('Cena je nižší než náklady a provize.');
    if (job.crew > 2) warn('Upravte denní sazbu celé posádky a OOPP.');
    if (output.days < output.reserve) warn('Dny v ceně jsou nižší než odhad. Zkontrolujte stroj, OOPP a dopravu.');
    if (!output.ursa && job.construction === asArray(rates.constructions)[12]) warn('Potrubí a nádrže: ověřte skutečný objem izolace.');
    return output;
  }

  function compareVariants(job, rates) {
    if (job?.technology === 'ursa') return ursaVariants(job, rates);
    const configured = asArray(rates?.variants);
    const selectedRow = findVariant(rates, job?.thickVariant);
    const variants = DEFAULT.rates.variants.map(([defaultLabel, defaultOffset], index) => {
      const row = configured[index];
      const [configuredLabel, configuredOffset] = asArray(row);
      const label = isVariantKey(configuredLabel) ? configuredLabel : defaultLabel;
      const offset = Number.isFinite(configuredOffset) ? configuredOffset : defaultOffset;
      const calculation = calculate({ ...job, thickVariant: configuredLabel }, rates);
      return {
        key: label,
        label,
        offset,
        thickness: calculation.t,
        selected: Boolean(selectedRow) && row === selectedRow,
        available: calculation.errors.length === 0 && Number.isFinite(calculation.price),
        calculation,
        difference: NaN,
      };
    });
    const selected = variants.find(variant => variant.selected && variant.available);
    if (selected) {
      const selectedCents = toCents(selected.calculation.price);
      for (const variant of variants) {
        if (variant.available) {
          variant.difference = fromCents(toCents(variant.calculation.price) - selectedCents);
        }
      }
    }
    return variants;
  }

  function insulationBars(result, estimate) {
    if (!result.ursa) return [['PUR pěna', result.t], ['Minerální vata', estimate.woolMm]];
    const bars = [[result.cavity ? 'URSA v dutině' : 'URSA po sesednutí', result.finalMm]];
    if (isPositive(result.referenceLambda)) bars.push(['PUR S500', Math.ceil(result.R * result.referenceLambda * 1000 - 1e-10)]);
    return bars;
  }

  // Optional comparison only. These assumptions never enter a price or a performance norm.
  function compareInsulation(result, heatingPrice, supportAmount) {
    if ((result.errors.length && !result.missingSoloRates && !result.technicalValid) || !isPositive(result.R) || !isPositive(result.area)) return null;
    const uAfter = 1 / (1 / 1.4 + result.R);
    const energy = (1.4 - uAfter) * result.area * 85;
    const savings = isPositive(heatingPrice) ? energy * heatingPrice : null;
    const support = isBlank(supportAmount) ? 0 : supportAmount;
    const validSupport = isNonnegative(support) && support <= result.total;
    return {
      woolMm: Math.round(result.R * 0.039 * 1000), energy, savings,
      years: savings && validSupport ? (result.total - support) / savings : null,
      invalidSupport: Number.isFinite(result.total) && !validSupport,
    };
  }

  return { DEFAULT, CAVITY, SOLO_PERCENT, URSA, calculate, compareVariants, compareInsulation, insulationBars, advancePayment, roundMoney, toCents };
});
