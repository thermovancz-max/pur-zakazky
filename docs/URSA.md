# Foukaná izolace URSA PUREFLOC Universal

## První nabídka

1. Na kartě **Kalkulace** přepněte v záhlaví zadání na **Foukaná URSA**.
2. Vyberte volné foukání nebo uzavřenou dutinu. Zadejte čistou izolovanou plochu bez nosných prvků. Při prvním přepnutí z m² zkontrolujte převzatou plochu. Cykly ani zadání v m³ se nepřevádějí.
3. Zkontrolujte montážní tloušťku nebo skutečnou hloubku, konstrukci a objemovou hmotnost. Výchozí hodnoty 20 a 30 kg/m³ jsou dolní meze výrobce. Nastavte skutečnou návrhovou hodnotu. Volné foukání vyžaduje sklon nejvýše 10°. U dutiny potvrďte její uzavření a vyplnění v celé hloubce.
4. V části **Práce a posádka** zvolte jednoho nebo dva pracovníky. Přes **Doplnit sazby URSA** zadejte nákupní cenu celého pytle 16,6 kg bez DPH, denní cenu stroje, práci a OOPP vybrané posádky a její výkon v m³/den pro danou metodu. U práce, stroje a OOPP lze výslovně zadat nulu. Prázdné pole znamená chybějící sazbu.
5. Ověřte společné údaje pro dopravu a nocleh, délku pracovního dne, ostatní náklady, provizi, cenovou strategii a DPH. Na kartě **Varianty a úspora** doplňte cenu tepla za kWh a případnou potvrzenou dotaci. V nabídce lze přiložit i odhad úspory.

Sazby a rozpracované nabídky zůstávají v konkrétním prohlížeči. Pro přenos použijte zálohu JSON v nastavení. Bez sazeb uvidíte technické údaje a odhad úspory. Cenová nabídka, návratnost a PDF vyžadují kompletní kalkulaci.

## Výpočet

[Technický list URSA PUREFLOC Universal](https://www.ursa.com/siteassets/ursa/purefloc/documents/tds/cz-rep/ursa_cz_purefloc_technicky-list.pdf?v=4aa76c) uvádí dvě tabulky. Kód v `js/calculator.js` používá přesné řádky pro montážní vrstvu 200 až 510 mm a pro hloubku dutiny 60 až 400 mm po 20 mm. U volného foukání používá deklarovaný odpor po sesednutí. Další srážka by sesednutí započítala dvakrát. Mimo tabulku se odpor ani cena neodhadují.

- Objem v m³ je čistá plocha krát montážní vrstva nebo hloubka dutiny v metrech.
- Potřebnou hmotnost určí vyšší z návrhové hmotnosti a minimální plošné hmotnosti. U volného foukání je rozsah 20 až 25 kg/m³, u dutiny 30 až 40 kg/m³.
- Počet pytlů je vyšší z počtu podle hmotnosti a tabulkového minima přepočteného na skutečnou plochu. Výsledek se zaokrouhlí nahoru na celé pytle. U 120 m² a 295 mm vychází tabulkově 42 pytlů, ale 708 kg vyžaduje 43 pytlů po 16,6 kg. Zaokrouhlení na celé palety se do ceny nepromítá.
- Práce se počítá z podílu objemu a výkonu posádky za den. Dny pro stroj a OOPP se zaokrouhlují nahoru. Pole **Dny v ceně** dovoluje počet dní pro stroj, OOPP a automatickou logistiku upravit. Výkon pro jednu osobu má vlastní sazbu. Normy stříkání se pro foukání nepoužívají.
- Pro stejnou konstrukci se orientační nový součinitel prostupu počítá jako `1 / (1 / 1,4 + R)`. Roční úspora v kWh je `(1,4 − U po úpravě) × plocha × 85`. Prostá návratnost dělí cenu s DPH po odečtení potvrzené dotace roční úsporou v Kč. Srovnání s PUR S500 je tepelné a vychází z nastavené vodivosti. Skutečná úspora záleží na původní konstrukci, tepelných mostech a vytápění.

## Kontrola

Po instalaci závislostí spusťte `npm test`. Pro kontrolu v Chromium s dostupnými moduly Playwright a pdfjs-dist spusťte web podle README a poté `node tests/browser-ursa.cjs http://127.0.0.1:8780/ ./out-ursa`. Tento test používá samostatný profil a čistě zkušební sazby.
