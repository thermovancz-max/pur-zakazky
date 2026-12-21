# PUR Thermovan UX 1.1.0 — závěrečná kontrola aplikace a Google Apps Scriptu

**Datum:** 21. 12. 2026
**Výsledek místního ověření:** 467/467 testů aplikace, adaptéru a Apps Scriptu; další 2/2 kontroly webového balíčku; 8/8 PDF nabídek a 3/3 PDF smluv. Bez selhání, zrušených nebo přeskočených testů v závěrečném společném běhu.

## Rozsah a závěr

Kontrola vycházela z posledního dokončeného místního sestavení a jeho zdrojů. Před zahájením oprav byla ověřena bajtová shoda všech 133 souborů tehdy předaného ZIPu s pracovním zdrojem a shoda návodu. Nově připojenou přílohu HTML se v této relaci nepodařilo zpřístupnit. Případné další úpravy provedené pouze v této příloze proto nejsou součástí tohoto závěru.

Nejdřív se odděleně kontroloval backend, ukládání a obnova dat a smluvní průchod. Následovaly reprodukce nalezených závad, opravy a společný běh nad konečným zdrojem. Kontrola odhalila sedm oblastí skutečných chyb. Jejich opravy jsou součástí přiloženého aktuálního HTML a úplného zdrojového ZIPu.

**V prozkoumaném rozsahu nezůstal potvrzený neopravený závažný nález.** Tento závěr se týká zdroje, místních testů, generovaných dokumentů a sestavení. Živý firemní účet Google, skutečné browserové úložiště a mobilní ovládání nebyly tímto během ověřené. Soubory nebyly automaticky nasazené do firemního provozu.

## Nalezené a opravené chyby

| Oblast | Doložený problém před opravou | Chování po opravě |
| --- | --- | --- |
| Webový balíček pro Mapy.com | Generátor `pripravit_mapy.py` nevložil `js/backup.js` a `js/offer-numbers.js`, přestože je HTML a offline cache potřebují. Dosavadní Python test skončil chybou. | ZIP zahrnuje oba moduly. Kontrola vytvořeného balíčku i izolace mapového klíče prochází. |
| Převod starého společného konceptu | Původní společný koncept postupně používal N0001 a N0002. Při převodu se obě čísla přiřadila jedné neměnné sérii, takže její další rezervace a ukládání trvale končily konfliktem. Kolize vznikala i s původní vydanou nabídkou téhož podkladu. | Jednorázová migrace oddělí historicky spotřebovaná čísla od aktuálního konceptu. Zachová původní řádky, historické nabídky a PDF. Doloženou vazbu na starou nabídku uzná; nejasná nebo cizí vlastnictví čísla zůstanou výslovným konfliktem. Funguje i oprava již naplněného registru. |
| Uzavřená smlouva | Backend dovolil posloupnost návrh → uzavřená smlouva → návrh a poté změnu data přijetí nabídky. Přímou změnu data přitom správně odmítal. | Návrat uzavřené smlouvy do fáze návrhu je odmítnutý. Datum přijetí se znovu neodemkne. Přechody mezi pracovními fázemi realizace a předání zůstávají možné. |
| Vadné údaje konceptu v záloze | Číslo místo časového údaje prošlo kontrolou zálohy, aktivovalo novou kopii a následně mohlo způsobit pád přehledu. Text místo příznaku archivace mohl koncept skrýt. | Přítomné časové údaje musí být text a archivace boolean. Kontrola platí při obnově, v adaptéru i v Apps Scriptu. Historické chybějící či prázdné časy zůstávají čitelné a jejich původní obsah se při čtení nepřepisuje. |
| Čítač po synchronizovaném smazání | Aplikace načetla N0002, později synchronizovala jeho smazání a při následné záloze a obnově zapomněla, že číslo bylo použité. Nová nabídka dostala znovu N0002. | Nejvyšší pozorované číslo se uchová při synchronizaci před odstraněním zdroje. Celý sled načtení → smazání → záloha → obnova → nová nabídka nyní končí N0003. Zápis čítače sdílí kontrolu souběhu a obnovu po chybě s ostatními daty. |
| Otevření smlouvy během načítání seznamu | Při kliknutí na V02 mohla opožděná odpověď skrýt už existující zakázku přijatou z V01. Aplikace založila druhou místní zakázku místo otevření původní. | Po čerstvé odpovědi se znovu zkontroluje celá série. Kliknutí na V01 i V02 otevře správné existující ID zakázky a zachová přijatou V01. |
| Ukládání podepsaného PDF a neuložená příloha | Editace během závěrečného zápisu přílohy mohla zmizet. Pozdější autosave mohl soupeřit s dokumentem. Neúspěšně uložená příloha mohla být označena jako uložená a její výběr se při interní navigaci bez upozornění zahodil. | Během čtení souboru lze psát. Před závěrečným čekáním a transakcí se pole krátce uzamknou a zápis vyčká na poslední povolenou editaci. Chyba přílohy zůstává viditelná. Odchod s neuloženým výběrem vyžaduje výslovné zahození; zrušení odchodu zachová detail, soubor i navigační stav. Běžné uložené práci žádný dialog nepřibývá. |

Každá nová regresní sada byla před odpovídající opravou spuštěna a zaznamenala očekávané selhání. Oproti výchozí sadě 436 testů přibylo 31 testů. Původní zelená sada sama o sobě tyto kombinace nezachytila.

Dále byl opraven údaj v návodu: vnitřní limit JSON zakázky je 5 MiB. Příkaz `npm test` nyní zahrnuje také testy Apps Scriptu; samostatný příkaz `npm run test:release` spouští kontrolu webového ZIPu. Cache statické PWA má nové označení `pur-orders-24-ux`.

## Ověření návazností a dokumentů

Smlouva nadále vychází z konkrétní přijaté verze nabídky. Následující V02 nepřepíše údaje smlouvy založené z V01: její cenu, DPH, zálohu, kontakty, dodavatele, podmínky ani původní soubor nabídky. Číslo nabídky, označení verze a identifikátor jsou přeneseny do smluvního souhrnu, náhledu a nových PDF.

Podepsaný soubor se uchovává jako původní soubor. Údaje z okamžiku jeho výběru se zaznamenají ještě před asynchronním čtením. Jestliže uživatel následně údaje změní, aplikace před uzavřením vyžádá porovnání a uchová výslovné potvrzení shody. Neprovádí automatické rozpoznání obsahu cizího PDF.

Samostatně byla ověřena místní a sdílená práce, skutečně neuložená místní data oproti čekání na server, zachování původních údajů při obnově, samostatné místní kopie a jejich řízené odstranění. Kontakty zůstávají oddělené; dosavadní úpravy kompaktního přehledu, verzí V01 a čísel N0001 jsou zahrnuté v testované aplikaci.

## Výsledky konečného ověření

| Kontrola | Výsledek | Rozsah důkazu |
| --- | --- | --- |
| Společná sada `npm test` | **467/467 PASS**, 11,802 s | Výpočty, DOM události, datové modely, zálohy, synchronizace, serverové cesty, adaptér a skutečný kód Apps Scriptu nad místními náhradami služeb. |
| Cílená sada Apps Scriptu a adaptéru | **36/36 PASS** | Je součástí předchozího celkového počtu. Přenosy, rezervace, konflikty, migrace, uzavření a validace metadat. |
| Nezávislá revize opravy registru | **7 vybraných testů a 4 doplňkové scénáře přerušení prošly** | Částečný zápis opravných řádků, ztracené potvrzení vazby a chyby před i po zápisu příznaku dokončení. Původní řádky zůstávají zachované, opakování neduplikuje opravu. |
| `npm run test:release` | **2/2 PASS** | Skutečně vytvořený statický ZIP, správný původ mapového klíče a úplnost odkazovaných souborů. |
| PDF nabídek | **8/8 PASS** | m², cykly, m³ a URSA; pevná V02 a pracovní náhled; jednotky, identita a stav dokumentu. |
| PDF smluv | **3/3 PASS** | Standardní zadaná DPH se zálohou, přenesení bez zálohy, neplátce se 100% zálohou. Shoda náhledu a binárního PDF, datum vystavení a přijetí, finanční souhrn, strany a podmínky. Stručné zkušební smlouvy mají jednu stránku. |
| Vizuální kontrola PDF | **Provedena u jedné vykreslené smlouvy** | Čitelné bloky, úplný finanční souhrn a data na jedné stránce. Nejde o nový browserový vizuální audit aplikace. |
| `npm run build` | **PASS** | Worker: 36 povolených souborů, 2 684 455 bajtů. |
| Samostatné HTML | **PASS** | 2 603 522 bajtů, 17 syntakticky ověřených JS bloků, 196 jedinečných statických ID, žádný externí runtime script/style odkaz, bez ukázkového zákazníka. Klíčové vložené moduly se přesně shodují s aktuálním zdrojem. |
| Kontrola whitespace | **PASS** | Se zachováním původních CRLF konců řádků. |

Strojové souhrny a protokoly jsou ve zdrojovém ZIPu v `validation/build-validation.json`, `validation/unit-tests.txt`, `validation/python-release-final.txt`, `validation/pdfs-final.txt`, `validation/contracts-final.txt`, `validation/build-final.txt` a `validation/standalone-check-final.json`. Vybrané původní reprodukce a cílené běhy jsou v `validation/final-audit/`. Starší dílčí protokoly mají pouze historický význam.

## Co tento výsledek neprokazuje

- Skutečné vykreslení a dotykové ovládání v Chromu, Safari a na telefonu. Spustitelný prohlížeč nebyl dostupný; dřívější pokus o jeho oficiální instalaci odmítla síťová brána.
- Skutečné IndexedDB transakce, kvóty, Web Locks mezi kartami, nativní dialog při zavření, sdílení a instalaci PWA. Testy řídí jejich hranice pomocí modelových poskytovatelů.
- Nasazení v cílovém Google účtu, jeho oprávnění, kvóty, propagaci nové verze ani živé Mapy.com a ARES. Testy Apps Scriptu spouštějí jeho skutečný kód, služby Google jsou nahrazené místní implementací.

Tyto hranice nelze nahradit počtem zelených testů. V prověřeném zdroji nejsou ponechané reprodukované závady popsané výše; před běžným sdíleným provozem zbývá ověřit cílové prostředí.

## Použití opravených souborů

Samostatné HTML obsahuje místní aplikaci. Sdílená instalace potřebuje celý odpovídající zdrojový balíček včetně `integrations/google-archive.mjs` a `google-storage/Code.gs`.

Při aktualizaci stávajícího pilotu nejprve dokončete uložení a zavřete staré karty, zachovejte zálohu používaných dat a aktualizujte `Code.gs` jako novou verzi stávající webové aplikace. Ponechte její adresu `/exec`, vlastnosti a identifikátory dat. Následně aktualizujte klienta a server z téhož balíčku. Po automatickém doplnění opravných záznamů registru nepoužívejte starší Apps Script, který jejich formát neumí přečíst.

Po nasazení má smysl jeden krátký průchod na cílovém zařízení: otevřít původní nabídku a její PDF, vydat další verzi, otevřít existující smlouvu ze správné přijaté verze, změnit údaj během výběru podpisu, ověřit potvrzené firemní uložení na druhém zařízení a vyzkoušet export a obnovu zálohy. Zde se do živého účtu nic nezapisovalo.

## Opakování místní kontroly

~~~sh
npm ci --ignore-scripts
npm test
npm run test:release
npm run build
node scripts/standalone.cjs --clean PUR-Thermovan-UX-1.1.0.html
~~~

Kontrola vydávacího ZIPu vyžaduje Python 3. PDF scénáře navíc vyžadují vývojově dostupný `pdfjs-dist`:

~~~sh
node tests/revision-pdf.cjs ./validation/offer-pdfs
node tests/contract-pdf.cjs ./validation/contract-pdfs
~~~
