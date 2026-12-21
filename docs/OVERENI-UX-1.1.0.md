# Ověření PUR Thermovan UX 1.1.0

Datum: 21. 12. 2026. Zdrojový základ: dodaný archiv verze `42f0f82`.

## Provedené kontroly

| Kontrola | Výsledek | Co výsledek znamená |
| --- | --- | --- |
| Všechny jednotkové, DOM a integrační testy a test Apps Scriptu | **467/467 PASS**, 0 selhání, 0 zrušených, 0 přeskočených; 11,802 s | Finální společný běh po všech navazujících opravách i odstranění mezikroku smlouvy |
| Příprava smlouvy, přijatá verze a shoda podpisu | **7/7 PASS**, zahrnuté v úplném běhu | Přímé otevření, idempotence, V01 při existenci V02, původní PDF, změna údajů před uzavřením i během načítání podpisu |
| Místní neuložené údaje a e-mail | **4 + 4 PASS**, zahrnuté v úplném běhu | Neplatný/prázdný/opravený e-mail; místní fronta, chyba zápisu, podpis a soubory; vzdálené čekání nevyvolá unload ochranu |
| Úplná záloha, odstranění kopií a příprava zakázky | **23 + 5 + 4 PASS**, zahrnuté v úplném běhu | Čítač před smazáním, vadné typy, přesné přílohy, původní i aktivní kopie, plná kvóta, částečná chyba a souběh |
| Číslování klienta a backendu, konkrétní konflikt | **PASS**, zahrnuté v úplném běhu | Reálný adapter + Apps Script nad modelovými službami; obsazené N0001 se v nevydaném konceptu opraví na N0002; historické PDF zůstává stejné |
| Backendová integrita smlouvy | **3/3 PASS**, zahrnuté v úplném běhu | Datum lze opravit ve fázi návrhu, po uzavření je neměnné; přijatý podklad a historie potvrzení se nepřepisují |
| Kompaktní editor, seznamy a jediná hlavní akce | **PASS**, zahrnuté v úplném běhu | Zachované předchozí opravy chybových hlášení, názvů, stavů uložení, plánování a předání |
| Binární PDF nabídek, dodaná pdfmake + PDF.js | **8/8 PASS** | m², cykly, m³ a URSA; pevná V02 i pracovní náhled; identita, jednotky a označení dokumentu |
| Binární PDF smluv, dodaná pdfmake + PDF.js | **3/3 PASS** | Přijatá V01 a identifikátor, odlišné datum přijetí a vystavení, strany, DPH, záloha, doplatek, bankovní spojení a sjednané údaje; stručné fixture dokumenty po jedné stránce |
| Webový ZIP pro Mapy.com | **2/2 PASS** | Generátor zahrnuje zálohy i číslování; testuje se skutečný vytvořený balíček |
| Závěrečné souběhy smlouvy a neuložených příloh | **12/12 PASS**, zahrnuté v úplném běhu | Čerstvý vzdálený index, zápis podpisu po poslední editaci, chybový stav a zrušení odchodu s neuloženým souborem |
| Sestavení serveru | **PASS** | Worker obsahuje 36 povolených souborů aplikace; 2 684 455 bajtů |
| Samostatné HTML a vložené skripty | **PASS** | 2 603 522 bajtů; 17 JS bloků syntakticky ověřeno; bez vloženého ukázkového zákazníka |
| Statické odkazy a identifikátory HTML | **PASS** | Žádné externí runtime script/style odkazy; 196 jedinečných statických ID; správné názvy záložek a odstraněný horní pruh |
| Scénáře pro skutečný prohlížeč | **Připravené, nevykonané** | Živý průchod je oddělený od zde provedených DOM testů |
| Živý browser průchod a mobilní geometrie | **Nevykonáno** | Chybí spustitelný Chromium; oficiální instalaci dříve odmítla síťová brána |
| Skutečné transakce browserového IndexedDB | **Nevykonáno** | Testy používají explicitní in-memory poskytovatele; skutečné zamykání a kvóty cílového prohlížeče vyžadují pilot |
| Skutečný účet Google, živé Mapy/ARES a produkční nasazení | **Nevykonáno** | Použity lokální testovací náhrady; do firemního provozu se nezapisovalo |

Úplný výstup finálního společného běhu je v `validation/unit-tests.txt`. Sestavení a kontrola vložených skriptů jsou v `validation/build-final.txt` a `validation/standalone-check-final.json`; záznamy binárních PDF v `validation/pdfs-final.txt` a `validation/contracts-final.txt`. Testovací runtime byl Node.js 24.24.0, DOM zajišťoval projektový Linkedom. Aplikace sama Linkedom nepotřebuje.

## Závěrečný audit aplikace i Apps Scriptu

Podrobný protokol sedmi opravených oblastí, migrace staršího společného konceptu, nových regresí a jejich mezí je v `docs/ZAVERECNA-KONTROLA-2026-12-21.md`. Aktuální autoritativní výstup je `validation/unit-tests.txt`; starší soubor `validation/unit-tests-before-final-audit.tap` zachycuje předchozí sestavení.

## Ověřené nové pracovní scénáře

### Navazující opravy z poslední kontroly

- Ze seznamu nabídek se otevře rovnou příprava smlouvy. Chybějící adresa neblokuje zobrazení návrhu; náhled a uzavření ji vyžádají s fokusem. Další otevření téže nabídky nevytvoří druhou zakázku.
- Smlouva nese přijatou V01 i po vydání jinak oceněné V02. Zachová původní cenu, DPH, zálohu, zákazníka, dodavatele, podmínky a přesné nabídnuté PDF. Historické označení se odvodí přes archiveId, pokud je dohledatelné; starý snapshot se zpětně nepřepisuje.
- Datum přijetí je upravitelné v návrhu, je uvedené v souhrnu i plném náhledu/PDF a po uzavření je neměnné.
- Podepsané PDF zachytí identitu a údaje při jeho výběru před prvním čekáním. Pozdější editace včetně změny během čtení souboru vyžádá kontrolu shody. Záznam výslovného potvrzení se připojí do historie. Změna během sestavení uzavíracího PDF zabrání dokončení zastaralého potvrzení.
- Konflikt čísla se zachová jako konkrétní chyba, nevstupuje do opakování obecného konfliktu verze. Úspěšné načtení firemních sazeb umožní opravu čísla i před prvním úspěšným uploadem celé dávky. N0001/N0002 i převzetí již rezervovaného N0007 byly prověřené skutečným adapterem a kódem skriptu.
- Dosažitelná kombinace místního čítače 1, načtené N0002 a pozdějšího firemního smazání N0002 po obnově vytvoří N0003 v obou kopiích.
- Záloha s číslem 42 místo textové sjednané lhůty se odmítne před jakýmkoliv aktivovaným obnovením. Podporované historické chybějící údaje projdou. Nová metadatová pole smlouvy se obnoví spolu s originálními soubory.
- Odstranění neaktivní kopie zahrne namespace a obě databáze. Projde při plné modelované kvótě, chrání aktivní a původní data a při selhání znepřístupní neúplnou kopii do opakovaného dokončení. Aktivace a odstranění používají stejný zámek mezi kartami.
- Neplatný zadaný e-mail zabrání vydání a zůstane uložený pro opravu; prázdný e-mail ani neurčitá starší kontaktní poznámka nejsou nově povinné údaje.
- Ochrana zavření/reloadu se uplatní pouze pro místní neuloženou práci, rozepsaný podpis a vybrané neuložené soubory. Testovaná akce načtení uložených dat má jediný browser confirmation, ne dva po sobě jdoucí dialogy.

Kontrola podepsaného PDF je výslovné potvrzení uživatele po porovnání; program automaticky nerozpoznává shodu obsahu libovolného PDF. Ochranu při odchodu zajišťuje standardní beforeunload událost, jejíž zobrazení a chování při vynuceném ukončení řídí prohlížeč. Mazání kopií vyžaduje Web Locks; bez nich se odmítne s vysvětlením.

### Dokončení zálohy a číslování

- Úplný export a obnova dvou nabídek, tří vydaných verzí, dvou zakázek a šesti skutečných binárních fixture souborů. Bajty původních PDF a fotografií zůstávají totožné; historické nabídky bez originálu PDF mají výslovnou poznámku.
- Dvě otevřitelné místní kopie pro odlišné místní a firemní údaje. Zachovaná ID, sourceKey a dokumentové vazby, samostatné sazby a neuložený editor i formulář zakázky. Původní aktivní kopie je zachovaná.
- Simulované chyby importu, zpětného čtení a zápisu aktivní kopie; odmítnutí poškozených/mizících příloh a nesouhlasících počtů. Po chybě kvóty lze obnovu znovu spustit.
- Firemní export zahrne i dosud nenačtené zakázky a přílohy; používá GET a opětovně porovná verze po stažení. Záloha neobsahuje Mapy API klíč ani potvrzení centrálních rezervací.
- Pozastavené zápisy se po přepnutí kopie neobnoví. Nezávislé DOM ověření nového načtení odstranilo příznaky firemních režimů před bootstrapem; upravovaný záznam zůstal pouze v obnovené kopii.
- Společná rezervace dvou různých sérií, opakování téže série po ztracené odpovědi, zachování historických/ručních čísel a již odstraněných záznamů, chybová odpověď bez vydání PDF, ochrana stávajících oprávnění.
- Opožděné přidělení čísla konceptu A nepřepíše B. Výchozí sazby se neodešlou místo firemních. Offline koncept se ukládá bez vymyšleného čísla; pevné vydání čeká na potvrzení.
- Změna zákazníka nebo plochy během čekání na server nezmění již zachycený obsah vydávaného PDF. Novější editace zůstane rozpracovaná.

### Dodatečné uživatelské opravy

- Automatické N0001/N0002, opakované otevření bez přečíslování, verze se stejným číslem a duplikát s novým; zachování ručních i historických čísel, čítač po odstranění, záloha a obnova, kolize před i po tvorbě PDF a čitelnost dat při poškozeném čítači. Obnova z poškozeného čítače i seznamu konceptů, import do čistého zařízení bez prázdné duplicity, první načtení firemních sazeb a ochrana souběžné editace ve druhé kartě.

- Konkrétní chyby vzdálenosti a provozních polí, správný fokus a otevření skrytého pole; prázdné km zůstávají odlišné od skutečné nuly.
- Rozdělené kontakty a jejich migrace, nezávislé editace a vymazání, převod do nabídky a zakázky, zachování historických PDF a vydaných konceptů.
- Společný kompaktní přehled konceptů a nabídek, vyhledávání a filtry, zobrazení V01/V02; zachované názvy záložek Kalkulace, Zákazník a nabídka a Varianty a úspora.
- Jediný stav uložení; opožděná odpověď jiné zakázky nepřepisuje otevřený záznam ani návrat do editoru. Globální synchronizace nemění tooltip konkrétní zakázky.
- Smluvní souhrn, jediné potvrzení uzavření, náhled před PDF i e-mailem, zachycení obsahu a odmítnutí zastaralého náhledu; původní podepsaný soubor zůstává totožný.
- Binární PDF smlouvy se shodují s náhledem v údajích stran, DPH, záloze, doplatku, místě, termínu, podmínkách a bankovním spojení; zkoušeny standardní DPH se zálohou, přenesená daňová povinnost bez zálohy a neplátce se 100% zálohou.

### Původní pracovní scénáře

- Nedokončený koncept se ukládá, ale vydání pevné verze vyžaduje minimální identitu a vysvětlí chybějící údaje.
- Nová nabídka zachová předchozího zákazníka jako samostatný koncept. Otevření jiného konceptu obnoví jeho vlastní výpočet.
- Vydání V01 a V02 zachová původní záznam, cenu a PDF. Historické sazby se změní až výslovným přepočtem; duplikát pro nového zákazníka má jinou sérii.
- Editor a přehled nabídek fungují společně: druhý rozpracovaný zákazník zůstane zachovaný při vydání verze prvního.
- Přijatá nabídka zůstane v původním seznamu dohledatelná a odkazuje na správnou zakázku. Přiložený soubor je stejné PDF jako ve vydané nabídce.
- Neúplný historický záznam před vytvořením smlouvy vyžádá novou verzi. Nová smlouva používá aktuální firemní vzor vybraného dodavatele.
- Dva kolegové mohou synchronizovat odlišné koncepty. Současná editace téhož konceptu vyvolá konflikt; aktuální výběr na zařízení se nepřepne.
- Nezávisle vzniklé kolizní V02 mají samostatná PDF a identifikátory; vybraný podklad vytvoří V03.
- Migrace zachová původní koncept; vzdálený singleton se převede na samostatný dohledatelný záznam. Odstraněné koncepty neožijí z kompatibilní mezipaměti.
- Poškozená data, nedostatek místa a zastaralé uložení zachovají místní práci a zobrazí důvod. Záloha oddělí historické sazby od firemního nastavení.
- Příchozí ceník nepřepíše rozpracovanou nabídku ani neuložené pole. Po úpravě jiného nastavení se novější ceník nevrátí na starší hodnoty.
- Dlouhá tvorba PDF blokuje přepnutí konceptu, vysvětlení je dostupné i v registru. Dokončení i chyba se projeví v aktuálním přehledu bez ztráty rozepsané práce.
- Stav uložení a opakování neúspěšného zápisu patří otevřené zakázce. Návrat do kalkulačky nenechá skrytý zápis přepsat její stav.
- Předání v m², m³ i cyklech vyžaduje skutečný potvrzený rozsah. Změna množství, tloušťky nebo data zneplatní potvrzení i po reloadu.
- Dokončené předání ukáže souhrn, výhrady a protokol před zavřenými podrobnostmi. Fungují odkazy na mapu, telefon a náhledy fotek včetně uvolnění zdrojů.
- Známé jméno přihlášeného aplikátora se předvyplní jako text a lze je změnit. Server přenáší potvrzení rozsahu a zachovává dosavadní omezený výběr údajů pro aplikátora.

## Jak ověření zopakovat

```sh
npm ci --ignore-scripts
npm test
npm run test:release
npm run build
```

PDF kontrola vyžaduje volitelný vývojový balíček `pdfjs-dist`, který používají také původní browser testy:

```sh
node tests/revision-pdf.cjs
node tests/contract-pdf.cjs ./validation/contract-pdfs
```

Samostatné HTML lze znovu vytvořit:

```sh
node scripts/standalone.cjs --clean PUR-Thermovan-UX-1.1.0.html
```

Úspěch DOM testů nepotvrzuje skutečné rozměry a přetékání na konkrétním telefonu, dotykový podpis, nativní sdílení ani dostupnost produkčních služeb. Tyto kroky patří do pilotního průchodu na cílových zařízeních před běžným sdíleným provozem.
