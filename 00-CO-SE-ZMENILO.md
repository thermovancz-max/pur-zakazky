# PUR Thermovan — UX 1.1.0

**Základ:** dodaný archiv `PUR-Thermovan-42f0f82.zip`.
**Datum úpravy:** 21. 12. 2026.
**Rozsah:** všechny tři balíčky schváleného návrhu — srozumitelné ukládání a ovládání, samostatné koncepty a verze, práce se zakázkou v terénu.

Balíček obsahuje celou upravenou aplikaci, klientské zdroje, server, Google Apps Script, testy a postup přechodu. Samostatné HTML je místní klient bez vložených ukázkových zákazníků. Sdílený web se aktualizuje nasazením zdrojového balíčku a serverové části evidence.

## Závěrečná kontrola aplikace a Apps Scriptu

Poslední kontrola našla a opravila sedm oblastí: neúplný webový ZIP, převod starého společného konceptu s více použitými čísly, návrat uzavřené smlouvy do návrhu, typy metadat konceptu, čítač po synchronizovaném smazání, otevírání již existující smlouvy během načítání a souběh podepsaného PDF s editací. Neuložená příloha se také nezahodí při interní navigaci bez výslovného rozhodnutí.

Finální společný běh prošel **467/467**, navíc **2/2** kontroly webového balíčku a **11/11** scénářů skutečně vytvořených PDF. Podrobný protokol je v `docs/ZAVERECNA-KONTROLA-2026-12-21.md`. Živé služby a nativní prohlížeč tímto během ověřené nejsou.

## Dokončení navazujících oprav

Toto sestavení zahrnuje všech pět závad z následné kontroly, tři menší úpravy a odstranění nadbytečného mezikroku při otevření smlouvy.

| Oblast | Nové chování |
| --- | --- |
| Příprava smlouvy | **Smlouva** otevře přímo kartu návrhu. Úvodní opakovaný dialog je odstraněný. Na stejné obrazovce se upravuje číslo, datum přijetí nabídky, adresa objednatele a sjednaná lhůta a otevírá náhled. Opakované otevření téže nabídky nevytvoří druhou zakázku. |
| Podklad smlouvy | Smlouva navazuje na konkrétní přijatou verzi nabídky. Souhrn, náhled a nové PDF uvádějí například **N0001 · V01**. Vydání V02 nezmění původní částky, zákazníka, podmínky ani podklad již připravené smlouvy. |
| Podepsané PDF | Pokud se po přiložení podpisu změní údaje smlouvy, uzavření vyžádá kontrolu shody karty s přiloženým originálem. Potvrzení této kontroly se uchová v historii. Aplikace sama neověřuje obsah libovolného cizího PDF. |
| Kolize firemního čísla | Konkrétní konflikt čísla se nezaměňuje za obecný souběžný zápis. U dosud nevydaného konceptu lze přímo přidělit nové číslo nebo převzít číslo již přidělené této sérii. Historické vydané verze a jejich PDF se nepřečíslují. |
| Čítač po obnově | Obě varianty obnovené kopie zachovají nejvyšší známé číslo ze všech zachycených podkladů, včetně nabídky později odstraněné ve firmě. Volba firemní varianty při obnově nevrátí čítač zpět. |
| Vadná záloha | Neplatné typy údajů, například číslo místo textu sjednané lhůty, se odmítnou před aktivací kopie. Chybějící nepovinná pole starších podporovaných záznamů se nadále doplní běžnou migrací. |
| Neuložená práce | Při zavření nebo obnovení stránky se použije upozornění prohlížeče, pokud by zanikly místní neuložené údaje nebo probíhá jejich nezbytný zápis. Samotné čekání na odeslání již uložených dat do firmy toto upozornění nevyvolá. |
| E-mail zákazníka | Prázdný e-mail zůstává nepovinný. Vyplněná adresa se kontroluje před vydáním verze; konkrétní chyba je u pole a odkaz u uložení na ně přejde. Text se při chybě neztrácí. |
| Staré obnovené kopie | V Nastavení lze po potvrzení odstranit neaktivní obnovenou kopii včetně jejích příloh. Původní ani aktuálně otevřená data tuto akci nemají. Nedokončené odstranění lze zopakovat. |

Při změně data přijetí nabídky v návrhu se zachovává přijatá verze a její hodnoty. Po uzavření smlouvy je datum již neměnné. Úprava pouze místního HTML neaktualizuje případnou firemní instalaci; pro sdílený režim je součástí tohoto balíčku také odpovídající změna serverového skriptu.

## Opravy podle připomínek z 21. 12. 2026

- **Úspornější hlavička:** odstraněný horní pruh „Před uložením verze doplňte údaje zákazníka a nabídky“ i jeho tlačítko. Konkrétní chybějící údaje a odkazy k jejich opravě zůstávají u uložení nabídky, dostupné i na mobilu.
- **Chybějící vzdálenost:** plocha 35 m² a tloušťka 250 mm jsou platné. Pokud chybí doprava, kalkulačka výslovně vyžádá jednosměrnou vzdálenost v poli **Km tam** a odkaz vede právě tam. Nezaměňuje prázdné pole za 0 km. Konkrétní pole označí také u neplatných provozních hodnot. Celé vysvětlení chyby je zobrazené jednou; u uložení zůstává krátký odkaz „Opravit zadání“ s názvem pole.
- **Zákazník:** samostatný telefon a e-mail. IČO, DIČ a fakturační adresa jsou viditelné bez rozbalování. Místo realizace zůstává samostatné. Tyto kontaktní a firemní údaje nejsou nově povinné pro soukromé osoby. Starší společný kontakt se převádí opatrně; nerozpoznaný text se zachová v dalších údajích ke kontaktu.
- **Přehled nabídek:** koncepty a vydané nabídky používají společné kompaktní řádky. Vyhledávání, filtr a počet záznamů sdílejí jednu lištu. Na mobilu se údaje mohou zalomit, aby zůstaly čitelné a ovladatelné.
- **Automatická čísla:** nová nabídka dostane **N0001, N0002, N0003…**. Další verze téže nabídky si číslo ponechá; kopie pro jiného zákazníka dostane nové. Již zadaná ruční čísla zůstávají zachovaná. Číslo se doplní i staršímu nečíslovanému konceptu při jeho otevření.
- **Označení verzí:** používá se **V01, V02, V03…**. Již vydaná PDF se neupravují; historie zůstává zachovaná.
- **Smlouva:** před akcemi je přehled smluvních stran a finančních údajů včetně režimu a částky DPH, procenta i částky zálohy, doplatku a bankovního spojení. Náhled celého znění předchází vytvoření PDF a přípravě e-mailu. Náhled a nové PDF používají stejný zachycený obsah. Existující podepsaný soubor se nenahrazuje nově vypočteným dokumentem. Potvrzení uzavření smlouvy má jedno místo.
- **Plánování výjezdu:** zakázka bez termínu má jediné tlačítko **Naplánovat výjezd** v hlavičce. Duplicitní **Naplánovat v kalendáři** v kartě Zadání zakázky je odstraněné. U již naplánované zakázky zůstává samostatná možnost **Změnit termín v kalendáři**.
- **Předání:** tlačítko **Předat k podpisu** je pouze v kartě předání. Ani po návratu z podpisového náhledu se neopakuje v hlavičce.
- **Úplná záloha:** v Nastavení je jeden export všech konceptů, nastavení, vydaných nabídek, zakázek a dochovaných původních PDF i příloh. Obnova nejdřív ověří obsah a otevře samostatnou místní kopii; dosavadní data zůstanou dostupná.
- **Sdílená čísla:** společná evidence přiděluje číslo každé nové nabídce centrálně. Další verze používají stejné číslo. Bez připojení lze pokračovat v konceptu, vydání pevné verze vyžaduje potvrzení čísla serverem.
- **Stav uložení:** běžné uložení má jeden stručný ukazatel u právě otevřeného konceptu nebo zakázky. Úspěch se neopakuje v horní liště a patičce. Čekání, konkrétní chyba a možnost opakování zůstávají spojené se správným záznamem.


U souboru otevřeného přímo z disku nebo v náhledu chatu závisí dostupnost místních konceptů na úložišti konkrétního prohlížeče a náhledu. Přesun do jiného prohlížeče nebo jiného úložiště vyžaduje export a import zálohy. Dosavadní klíče úložiště zůstávají stejné a aktualizace nemaže uložené záznamy.

## 1. Každodenní práce s nabídkou

| Co chcete udělat | Ovládání a výsledek |
| --- | --- |
| Rozepsat dalšího zákazníka | **+ Nová nabídka** založí koncept s vlastním číslem N0001, N0002… Dosavadní koncept zůstane uložený. |
| Vrátit se k rozpracované práci | **Nabídky → Koncepty**, případně **Rozpracované nabídky** v editoru. |
| Vytvořit pevnou nabídku | **Uložit verzi nabídky** vytvoří V01 a její samostatné PDF. Další vydání v téže sérii má V02, V03… |
| Opravit existující nabídku | V detailu **Vytvořit novou verzi**. Zachová se zákazník, číslo a původní sazby; stará verze se nepřepíše. |
| Použít dnešní ceník | **Přepočítat podle aktuálních sazeb** ukáže původní a novou cenu a vyžádá převzetí změny. |
| Založit podobnou nabídku jinému zákazníkovi | **Duplikovat pro nového zákazníka** založí novou sérii a vyčistí zákazníka, kontakt a místo. Přidělí nové číslo nabídky; technický základ zůstane. |
| Dohledat původní PDF | Detail nabídky → historie verzí. Standardní přehled ukazuje poslední verze. |
| Najít přijatou nabídku | Zůstává v Nabídkách, lze ji vyhledat podle původního čísla a otevřít související zakázku. |

Neúplná kalkulace se dál průběžně ukládá. **Zákazník a místo realizace jsou povinné až při vydání pevné verze. Číslo se doplní automaticky; ručně smazané nebo kolidující číslo je nutné před vydáním opravit.** Chybějící údaje jsou vypsané u akce a vedou na příslušné pole. Existující kontroly data, sazeb, DPH, dodavatele a zálohy zůstávají součástí ověření.

Pracovní export z editoru obsahuje označení **PRACOVNÍ NÁHLED**. Nové pevné PDF obsahuje číslo verze a jednoznačný identifikátor; ten je také v názvu souboru. Původní uložená PDF se nepřepočítávají ani nepřepisují.

Pokud starší uložené nabídce chybí identifikace, vytvoření smlouvy nejprve nabídne nový koncept verze. Teprve doplněná a vydaná verze se svým novým PDF může sloužit jako podklad smlouvy. Při vzniku nové smlouvy se použije aktuální firemní vzor příslušného dodavatele, zatímco cena a přijatá nabídka vycházejí z vydaného podkladu.

## 2. Přehlednější editor

Hlavní navigace zůstává **Kalkulačka · Nabídky · Zakázky**. Vnitřní záložky se jmenují **Kalkulace · Zákazník a nabídka · Varianty a úspora**; Kalkulace je první. Kontext u editoru a ceny ukazuje, komu nabídka patří, její číslo, stav a verzi.

Zákaznický formulář začíná jménem, samostatným telefonem a e-mailem a místem realizace. IČO, DIČ a fakturační adresa jsou viditelné přímo; existující ARES zůstává dostupný. Ruční cena, vlastní marže a cílová cena jsou pod **Upravit cenu**. Zelená identita je zachovaná, stavové prvky mají konkrétní text a samostatný význam barev. Ovladače a klávesnicový focus jsou upravené pro lepší čitelnost a dotykové ovládání.

## 3. Zakázka a práce v terénu

Stav uložení patří právě otevřené zakázce a je stručně vedle jejího označení. Zobrazí probíhající zápis, místní uložení, čekání na firemní evidenci nebo chybu s možností opakování. Doběhnutí skrytého záznamu nepřepíše stav jiného editoru.

| Fáze | Hlavní další krok |
| --- | --- |
| Návrh smlouvy | Zkontrolovat souhrn a náhled; po skutečném uzavření smlouvy je jednou potvrdit |
| Smlouva bez termínu | Naplánovat výjezd |
| Naplánovaná zakázka | Zapsat realizaci |
| Realizace k předání | Předat k podpisu |
| Dokončené předání | Souhrn výsledku a předávací protokol nahoře |

Skutečný rozsah je viditelný a musí být výslovně potvrzen. U m² a m³ lze převzít sjednaný rozsah, ale převzetí se nepotvrdí samo. U cyklů se dál povinně zadává skutečný počet. Změna množství, tloušťky nebo dne realizace zruší předchozí potvrzení; tento stav vydrží i obnovení stránky. Historické dokončené záznamy zůstávají čitelné.

Dokončená karta zobrazuje souhrn, protokol, datum a případné výhrady. Zadání a realizace zůstávají pod rozbalovacími podrobnostmi. Obchodnímu uživateli je dál dostupná ekonomika. Výsledek bez výhrad je zelený, s výhradami jantarový, nepřevzetí červené a zrušení šedé; vždy je uveden také text.

U adresy je odkaz do Mapy.com, u rozpoznatelného telefonu volání. Fotografie mají české tlačítko, počet a náhledy. Jméno aplikátora se předvyplní pouze z jeho známého přihlášeného účtu a lze je změnit na jiného předávajícího pracovníka. Kalendář rozlišuje souběh více týmů od kolize téže posádky nebo aplikátora. E-mailové akce připravují zprávu a přílohy; skutečné odeslání proběhne v poštovní aplikaci.

## 4. Koncepty, sazby a souběžná práce

Každý koncept má samostatný synchronizovaný záznam `draft:<id>`. Výběr otevřeného konceptu zůstává na konkrétním zařízení. Příchozí práce kolegy na jiném zákazníkovi tento výběr nezmění. Současné změny stejného konceptu se nadále řeší jako konflikt; místní práce se tiše nepřepíše.

**Místní HTML:** číselná řada N0001… vychází z dat daného prohlížeče a místního čítače. Smazání nabídky čítač nevrací zpět. Obnova jej může pouze zvýšit. Dvě samostatná HTML na různých zařízeních nemají společnou evidenci.

**Sdílený serverový režim:** nová série dostane číslo z firemní evidence přes `POST /api/workspace/offer-number`. Apps Script rezervaci zapíše pod zámkem do trvalého listu **Nabídky — čísla**. Opakování požadavku téže série vrací stejné číslo, včetně opakování po ztracené odpovědi. Existující ruční a historická čísla zůstávají zachovaná; při prvním použití se zahrne i historie odstraněných nabídek. Nová verze má stejné číslo, kopie pro jiného zákazníka dostane nové. Rozpracované nebo zrušené koncepty mohou v řadě zanechat mezery.

Při prvním načtení se nejdřív převezmou firemní sazby a teprve poté se rezervuje číslo. Koncept zůstává upravitelný a uložitelný i bez připojení. **Před vytvořením pevného PDF klient znovu ověří číslo na serveru.** Při kolizi nebo nedostupnosti nabídku nevydá a vysvětlí důvod. Vydávaný dokument používá zachycené údaje z okamžiku uložení; pozdější editace formuláře zůstane v konceptu. Server kontroluje vlastnictví čísla také při zápisu konceptu a nabídky.

Sazby uložené v konceptu a firemní ceník jsou oddělené. Otevření historické verze nenahradí současné firemní nastavení. Příchozí aktualizace samotného ceníku obnoví jeho formulář, ale nepřecení již rozpracované nabídky. Jen úplně nedotčený startovací koncept může při prvním připojení převzít firemní sazby místo výchozích hodnot.

Při souběžném vydání verze ve stejném prohlížeči se dokončení se zastaralým číslem odmítne a koncept zůstane zachovaný. Pokud dvě zařízení nezávisle vydají například V02 před vzájemnou synchronizací, **obě PDF zůstanou uložená**. Seznam ukáže souběžné verze s odlišným identifikátorem. V detailu se vybere požadovaný podklad a další vydání vytvoří V03. Aplikace sama neurčuje, která z obou nabídek byla zákazníkem přijata.

Během sestavení PDF se nedá přepnout do jiného konceptu, importovat jiný obsah nebo spustit aplikační obnovení. Rozhraní vysvětlí, na co čeká. Pokud se mezitím změní vstup ve stejném konceptu, jeho novější obsah zůstane rozpracovaný a dokončení jej nepřesune do seznamu.

## 5. Převod dosavadních dat

Při prvním otevření na stávající adrese se původní místní koncept převede do nového seznamu. Jeho původní hodnota se uloží také do samostatné migrační zálohy. Existující prázdný seznam nového formátu se nepovažuje za chybějící data, aby se dříve odstraněný koncept znovu neobjevil.

Původní vzdálený záznam `draft` zůstane zachovaný. Nový klient z něj jednorázově vytvoří samostatný koncept `draft:legacy-shared`; nepřepne na něj lokálně otevřenou práci. Archivované koncepty zůstávají archivované, odstraněné se neobnovují z kompatibilní mezipaměti a poškozený místní seznam se automaticky nepřepisuje daty z cloudu.

Starší nabídky bez verzovacích metadat se v přehledu seskupují podle dodavatele a čísla nabídky a řadí podle uložení. Bez čísla zůstávají samostatné. Jde o zpřehlednění původních záznamů; jejich existující PDF se zpětně neoznačuje ani nemění. Odstranění staré první verze nepřečísluje zbývající historii a nerozbije návaznost na novější verze.

### Úplná záloha a obnova

V **Nastavení → Záloha a obnova → Stáhnout úplnou zálohu** vznikne jeden JSON soubor obsahující:

- všechny rozpracované koncepty, aktuální formulář i jeho případné neuložené změny;
- současné firemní nastavení a samostatné historické sazby jednotlivých nabídek;
- vydané verze nabídek včetně původních PDF, čísel a vazeb;
- všechny dostupné zakázky, smlouvy, předávací protokoly, fotografie a další přílohy;
- místní čítač a výběr otevřeného konceptu.

Ve sdíleném režimu export načte také firemní nabídky, zakázky a soubory, které na zařízení ještě nebyly otevřené. Pokud se firemní data během čtení změní, vyžádá nové spuštění exportu. Místní i firemní podklady zůstanou zachycené odděleně. Export nepřepisuje server ani místní data. Přihlašovací údaje, klíč Mapy.com a potvrzení serverových rezervací nejsou součástí souboru.

Obnova nejdřív ověří strukturu, počty, vazby a všechny odkazované soubory. Ukáže počet konceptů, nabídek, zakázek a příloh. Odlišné místní a firemní verze se uloží jako dvě otevřitelné kopie; uživatel vybere, kterou otevře. ID, čísla, vazby a původní PDF zůstanou zachovaná. Nová kopie se aktivuje až po úplném zápisu a opětovném přečtení. Chyba nebo nedostatek místa ponechá původní data aktivní.

**Obnovená kopie je místní a sama se neodesílá do firmy.** V témže oddílu Nastavení lze přepnout na původní data nebo druhou obnovenou kopii. Před přepnutím se uloží rozpracovaná práce a stránka se znovu načte. Karty s dříve otevřenou kopií dostanou ochranu proti dalšímu zápisu.

Chybějící odkazované PDF nebo příloha export i obnovu zastaví. Historická nabídka, ke které původní aplikace PDF vůbec neuložila, se zachová jako dochovaný datový záznam a souhrn na absenci PDF výslovně upozorní. Aplikace nevyrábí náhradní „originál“ z nových sazeb.

Limity jednoho souboru zálohy: 256 MiB JSON, nejvýše 160 MiB binárních příloh a 12 MiB na soubor. Při překročení limitu se žádný obsah tiše nevynechává. Je třeba ponechat také volné místo na původní i nově obnovenou kopii.

Staré zálohy obsahující pouze aktuální koncept jsou dál podporované. Pokud úplný export nemůže proběhnout, aplikace nabídne výslovně označenou **záchranu pouze aktuálního konceptu**. CSV slouží pro tabulkový přehled; není zálohou pro úplnou obnovu evidence.

### Odstranění nepotřebné obnovené kopie

V seznamu kopií v Nastavení má neaktivní obnovená kopie akce **Otevřít** a **Odstranit**. Odstranění vyžaduje potvrzení konkrétního názvu a smaže její místní záznamy i obě úložiště souborů. Původní data a otevřená kopie jsou chráněné. Pokud zápis nebo odstranění souborů selže, zůstane řádek **Odstranění nedokončeno** s možností **Opakovat odstranění**; neúplná kopie nejde otevřít.

Mazání a přepínání kopií používají společný zámek mezi kartami prohlížeče. Pokud prohlížeč tuto funkci nepodporuje, odstranění se odmítne s konkrétním vysvětlením. Tato podmínka se týká mazání, nikoliv běžného otevření aplikace nebo exportu zálohy.

Upozornění při zavření stránky je doplňková ochrana: jeho zobrazení řídí prohlížeč. Vynucené ukončení aplikace nebo systému na telefonu jím nelze zaručeně zachytit; běžné průběžné ukládání a úplné zálohy zůstávají důležité.

## 6. Nasazení sdílené verze

1. Ve staré verzi dokončete uložení na všech zařízeních a zavřete staré karty. Před aktualizací zachovejte kopii používaného firemního sešitu a složky dokumentů. Místní data prohlížeče nemažte.
2. Ve stávajícím projektu Apps Script nahraďte `Code.gs` a aktualizujte jeho aktivní nasazení jako novou verzi. Zachovejte adresu `/exec`, vlastnosti skriptu, sešit i složku.
3. Nahraďte celý klient a server z tohoto balíčku. Ve službě spusťte `npm ci --ignore-scripts`, `npm run build` a obvyklé `npm start`. Dosavadní proměnné prostředí a účty zůstávají použitelné.
4. Otevřete novou verzi na dosavadní doméně. U statické PWA potvrďte **Uložit a aktualizovat**; nová cache má označení `pur-orders-24-ux`. Serverové přihlášené prostředí se načítá bez této offline cache.
5. Zkontrolujte původní koncept, archivní PDF, nový koncept a potvrzené uložení do firemní evidence. Teprve potom vraťte běžnou práci kolegů.

**Samotná výměna HTML nestačí pro nový sdílený datový model.** Aktualizovat se musí i Apps Script a serverový adaptér. Staré a nové klienty nepoužívejte k souběžnému zapisování: starý klient nadále zná pouze původní společný koncept.

Pro místní běh slouží příkaz v `JAK-ZACIT.txt`. Použití jiné domény, portu nebo profilu prohlížeče vytvoří jiné místní úložiště. Samostatné HTML se k běžící firemní evidenci samo nepřipojuje.

## 7. Ověření a praktické meze

Souhrn konkrétních běhů je v `docs/OVERENI-UX-1.1.0.md`; úplný výstup testů je přiložený v `validation/unit-tests.txt`. Finální společný běh prošel **467/467** bez selhání, zrušení nebo přeskočení. Samostatně prošlo 8 kontrol binárních PDF nabídek a 3 kontroly binárních PDF smluv.

Základní opakovatelné ověření:

```sh
npm ci --ignore-scripts
npm test
npm run test:release
npm run build
```

Kontrola webového balíčku `npm run test:release` vyžaduje Python 3. S dodatečnou vývojovou závislostí PDF.js lze spustit `node tests/revision-pdf.cjs` a `node tests/contract-pdf.cjs ./validation/contract-pdfs`. Test používá dodanou pdfmake a ověřuje text skutečně vytvořených PDF v m², cyklech, m³ i URSA. Syntetické sazby a zákazníci patří pouze do testů.

Ověřené jsou výpočty a dokumentové modely, migrace, souběh, chyby uložení, obnovení, DOM události a návaznost editoru, registru, smlouvy a předání. Test Apps Scriptu běží nad lokální náhradou Google služeb. **Do skutečného firemního účtu nic nebylo zapsáno a tento balíček nebyl automaticky zveřejněn.**

Grafický Chromium nebyl v prostředí dostupný a jeho oficiální stažení odmítla síťová brána. Proto nelze tento výsledek vydávat za nový vizuální audit na skutečném telefonu ani za živý průchod ostrou aplikací. Browser scénáře jsou přizpůsobené novému chování, jejich vykonání je samostatný krok pilotu. Mobilní podpis, nativní sdílení, instalaci PWA a živé služby je potřeba ověřit na používaných zařízeních.

Při pilotu mají největší smysl čtyři úkoly: vydat nabídku; změnit ji na další verzi; současně pracovat na jiném zákazníkovi ze druhého zařízení; předat zakázku s výhradou při výpadku připojení a následném návratu sítě. U každého zkontrolujte původní dokument, skutečný stav uložení a návaznost na správnou zakázku.
