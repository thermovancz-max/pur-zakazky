# Balíčky 1 a 2: spolehlivá kalkulace a nabídky

Schválené zadání: provést balíček 1 (správná cena, konzistentní tisk/PDF,
offline provoz, nová nabídka se zachováním nastavení) a balíček 2
(porovnání tlouštěk, souhrnná/podrobná nabídka, alternativy v PDF,
vysvětlení strategií, upravitelné podmínky a firemní hlavička/logo).

## Následně schválené doplnění: přehled realizace

Uživatel schválil zobrazení realizace přímo na hlavní obrazovce samostatné
testovací verze. Přehled odděluje normový čas (`normDays` a `normHours`),
rezervaci posádky v celých dnech (`reserve`) a dny zahrnuté do ceny (`days`).
`normHours = normDays × rates.hours`; původní `hours = days × rates.hours`
zůstává zachováno a zobrazuje se jako „Hodiny podle placených dnů“.
Ruční pole pro dny v ceně je přímo u přehledu. Vymazání vrací automatiku.
Normy, sazby, cenová pravidla a obsah zákaznických dokumentů se nemění.
Změna má být součástí stejného PR a nasazená pouze do oddělené testovací
instance, bez sloučení do hlavní větve a bez změny stávající produkce.

## Global Constraints

- Statická aplikace bez povinného sestavení a bez nových runtime závislostí.
- Zachovat původní výrobní parametry, sazby a výpočet skutečné marže.
- Ruční cena je základní cena za m²; aktivní příplatek se přičítá přesně a samostatně.
- Peněžní výsledky sjednotit na haléře, základní automatickou cenu za m² nadále zaokrouhlovat nahoru na celé Kč.
- Náhled, tisk a PDF vycházejí ze stejného modelu nabídky. Ctrl+P musí pracovat s aktuální platnou nabídkou.
- Souhrnný a podrobný rozpis mají shodný součet; zákaznické dokumenty neukazují náklady, provize ani marže.
- Čtyři varianty odpovídají výchozí tloušťce −40 / +0 / +40 / +80 mm; neplatná varianta je označená a nelze ji zvolit.
- Zachovat původní uložené údaje při migraci. Nová nabídka zachová dodavatele a sazby, vymaže údaje předchozího zákazníka.
- Neimplementovat nové normy, materiály, mzdy, konstrukční profily ani historickou kalibraci (balíčky 3–4).
- Změny na samostatné větvi. Žádné sloučení do main ani nasazení.

## Task 1: Samostatné výpočetní jádro

Vytvořit `js/calculator.js` jako UMD (browser global `PURCalculator`, Node `module.exports`),
obsahující `DEFAULT`, `calculate(job, rates)`, `compareVariants(job, rates)`, `roundMoney` a `toCents`.
Výchozí data a výpočty převzít z původního `index.html`; kód čitelně formátovat.
Nevlastnit ani neupravovat `index.html`, `js/app.js` nebo soubory jiných úloh.

Opravit validaci prázdného koeficientu fólie/pásky při automatickém množství (explicitní nula je platná;
ruční množství nepotřebuje příslušný koeficient). Ošetřit neplatné a chybějící tabulky/volby bez výjimky.
Zachovat varování a podmínky výkonových norem, skladbu dvou vrstev a výpočet skutečné marže.

Cenový kontrakt:
- `baseUnitPrice`: cena bez příplatku za m², ruční vstup zaokrouhlen na 2 desetinná místa.
- Automatická baseUnitPrice = ceil(cost / (1 - margin - commission) / area), bez příplatku uvnitř zaokrouhlení.
- `basePrice` = roundMoney(baseUnitPrice * area), `surcharge` = roundMoney(zapnutý příplatek),
  `price` = basePrice + surcharge, vše v přesných peněžních částkách.
- `perM` = baseUnitPrice, `effectivePerM` = price / area, `prices` = celkové ceny pěti strategií včetně příplatku.
- `vat` = roundMoney(price * vatRate), `total` = price + vat; provize rovněž na haléře.
- `strategyPrices` obsahuje pro každou strategii objekt {baseUnitPrice, basePrice, surcharge, price},
  aby nebylo nutné zpětně dopočítávat jednotkovou cenu z celku.

`compareVariants(job, rates)` vrací pole přesně čtyř objektů:
`{key, label, offset, thickness, selected, available, calculation, difference}`.
key/label odpovídá původním `rates.variants`; výchozí posuny −40,0,40,80.
V každé variantě použít původní job.thick a příslušný thickVariant; nepozměnit vstup.
`difference` je rozdíl ceny bez DPH proti zvolené variantě (NaN, není-li platná).

Přidat Node testy `tests/calculator.test.cjs` pro původní základní scénář, nulové a prázdné koeficienty,
ruční i automatický příplatek, haléře, varianty a neplatnou tloušťku/dvě vrstvy.
Základní scénář: náklady 53796.38, základní cena/m² 724, bez DPH 86880, DPH 10425.60, celkem 97305.60.
Příplatek 3500 musí zvýšit obě cenové větve přesně o 3500.
Ruční 500.005 při 100 m² musí mít zobrazenou jednotkovou cenu 500.01 a základní částku 50001.

## Task 2: Sdílený model nabídky a PDF

Vytvořit `js/offers.js` jako UMD (global `PUROffers`) a přepsat `public/pdf/offer-pdf.js`.
Vlastnit pouze tyto soubory a `tests/offers.test.cjs`; další soubory upravuje koordinátor.

API: `createOffer(job, rates, calculation, variants)` vrací neměnný samostatný snapshot,
`renderOffer(model)` vrací bezpečné HTML pro náhled/tisk,
`buildPdfDefinition(model)` vrací definici pro pdfmake.
PDF adapter vystavuje původní `window.makeOfferPdf(model)` a vrací Promise<Blob> s reálným pdfmake.
Žádné parsování DOM nebo pozic dětí; HTML a PDF používají tentýž model.

Nová pole: job.offerFormat = 'summary' | 'detailed'; job.includeAlternatives = boolean.
rates.offerTerms = volný text obchodních podmínek; rates.logo = PNG/JPEG data URL nebo prázdný řetězec.
Zachovat dodavatele, zákazníka, IČO/DIČ, kontakty, místo, konstrukci, vrstvy, termín, platnost, banku a režim DPH.
Příplatek má samostatnou pojmenovanou položku i při souhrnné nabídce.
Souhrnná hlavní položka: area × baseUnitPrice = basePrice. Detailní rozpis rozděluje tuto stejnou
prodejní cenu poměrně podle nákladových skupin, nikdy neuvádí interní náklad/provizi/marži.
Detailní skupiny: izolace a aplikace (suroviny + posádka + stroj/OOPP), příprava a dokončení,
doprava, zázemí a ostatní sjednané práce. V detailním rozpisu použít množství 1 soubor a částku
položky; součet rozdělit v haléřích metodou největšího zbytku. Popis obsahuje příslušné technické množství.
Nulové skupiny lze vynechat. Nulové náklady znamenají jedinou základní položku.

Alternativy jsou volitelný oddíl se skutečnými mm, R izolace, cenou bez DPH, cenou s DPH,
rozdílem proti vybrané variantě a jednoznačným označením hlavní nabídky.
Neplatné varianty se nepočítají do ceny a mají srozumitelný důvod nedostupnosti.
Žádné interní výrobní odhady, náklady či marže v zákaznickém PDF.
Obchodní podmínky nesmí automaticky stanovit zálohu, splatnost nebo slevu.
HTML escapuje všechny uživatelské texty; logo povolit jen PNG/JPEG data URL.

Testy pro stejné součty summary/detail, příplatek, DPH režimy, alternativy, snapshot nezávislý
na následných úpravách vstupů a escapování textu. Ověřit vytvoření skutečného PDF s existujícím pdfmake.

## Task 3: Formulář, uložení a offline fungování

Koordinátor upravuje `index.html`, `styles.css`, `js/app.js`, `js/storage.js`, `sw.js`,
manifest/headers podle potřeby a integrační testy. Statické nasazení zachovat bez sestavování.

Převést inline skripty/styly do samostatných souborů a napojit Task 1/2.
Ukázat hlavní cenu a porovnání čtyř tlouštěk přímo na hlavní obrazovce, umožnit volbu varianty.
Přidat vysvětlení cenových strategií, formát nabídky a volitelné alternativy.
Nastavení dodavatele rozšířit o obchodní podmínky a nahrání/odebrání loga.

Verzované uložení: migrace starého klíče `pur-kalkulacka-v4-html-1`, doplnění nových defaultů,
zachování platných starých hodnot a nul. Uchovat odděleně nastavení a rozpracovanou zakázku.
Nová nabídka zachová veškeré rates a firemní nastavení a smaže identitu zákazníka,
adresu stavby, číslo a poznámku; nastaví dnešní datum a výchozí technické zadání.
Možnost zálohovat a obnovit nastavení + aktuální nabídku v JSON je součástí ochrany při resetu.
Neimplementovat serverovou databázi ani nový systém evidence zakázek.

Náhled/PDF sdílí jeden snapshot; tisk z náhledu tento snapshot. Nativní beforeprint
vytváří dokument z aktuálních vstupů; neplatné zadání vytiskne jasné chybové sdělení místo staré ceny.
Zachovat sdílení File s download fallbackem a bezpečné chování při zrušení dialogu.
Při chybě ukládání musí být stav viditelný i mimo nastavení.

SW: nová verze cache se všemi lokálními soubory; každá úspěšně načtená lokální PDF závislost
se při chybějící cache doplní. Nová verze se aktivuje po nabídnutí uživateli, bez ztráty rozepsané nabídky.
Konzistentní app shell pro online/offline, offline funguje po instalaci cache.
Testy migrace/nul/zálohy, native-print snapshot, offline cache miss a aktualizace.

## Dokončení

Provést kontrolu splnění obou balíčků, syntaxe a cílené regrese.
Výsledek commitnout na samostatnou větev a předat odkaz na připravený pull request.
Omezení ověření v reálném prohlížeči uvést, pokud nebylo možné jej provést.
