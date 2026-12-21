# Soukromé úložiště zakázek PUR

`Code.gs` je samostatný serverový skript. Místní testy používají náhradu služeb Google v paměti. Spuštění kalkulačky, sestavení serveru ani testy samy nic na Google Disku nevytvoří.

## Nastavení v účtu Thermovan

1. Ve správném soukromém účtu Google vytvořte samostatný projekt [Apps Script](https://script.google.com/). Vložte pouze soubor `Code.gs` a ponechte běh V8. Přístup k projektu ponechte správci.
2. V nastavení projektu přidejte do **Script Properties** proměnnou `PUR_STORAGE_SECRET`. Použijte samostatně vygenerovanou náhodnou hodnotu s alespoň 32 znaky. Heslo pro testovací kalkulačku zůstává oddělené. Tajemství patří jen do nastavení skriptu a serveru.
3. V editoru ručně spusťte `setup` a zkontrolujte požadované oprávnění k Disku a Tabulkám. Skript vytvoří soukromou složku **PUR — zakázky** a v ní sešit **PUR — evidence zakázek**. Identifikátory uloží do vlastností skriptu. Další spuštění naváže na stejnou složku a sešit.
4. Až bude připravený přístup pracovníků a zkušební nasazení, nasaďte jako webovou aplikaci spuštěnou pod vlastníkem. Pro tento serverový adaptér potřebuje Render možnost POST bez interaktivního přihlašování ke Googlu. Skript kontroluje tajemství v těle každého požadavku před přístupem k datům. Samotný koncový bod je tedy síťově dostupný a může čerpat kvótu při nevyžádaných požadavcích. Sešit, skript a složky nesdílejte s veřejností ani s jednotlivými pracovníky.
5. Na Renderu nastavte proměnné prostředí `PUR_STORAGE_URL` (adresa nasazení končící `/exec`) a `PUR_STORAGE_SECRET` (stejná hodnota jako v Apps Scriptu). Testovací služba zpřístupní tlačítka Firemní evidence po přihlášení. Dokud jsou účty pracovníků a jejich role ve vývoji, používejte jen smyšlené údaje.

Při aktualizaci existujícího pilotu uložte nový `Code.gs` a ve správě implementací zvolte úpravu aktivní webové aplikace a **Nová verze**. Zachová se adresa `/exec` a vlastnosti skriptu. Listy pro údaje kalkulačky vzniknou při prvním ověřeném volání z Renderu.

## Přechod na UX 1.1.0

Nejprve dokončete uložení a zavřete staré klienty. Aktualizujte a znovu nasaďte
`Code.gs` pod stávající adresou `/exec`, potom sestavte a nasaďte celý klient
a server. Neměňte identifikátor sešitu, složky ani doménu aplikace. Nový backend
přijímá záznamy `draft:<id>` a rezervace společných čísel nabídek. Nový server
a klient vyžadují i aktuální `Code.gs`; samotná výměna serveru starou implementaci
Apps Scriptu neaktualizuje. Bez této změny nelze potvrdit firemní číslo a vydat
novou verzi nabídky. Podrobný postup je v [00-CO-SE-ZMENILO.md](../00-CO-SE-ZMENILO.md).

## Použití v kalkulačce

- Obchodní přístup automaticky ukládá nastavení, samostatné koncepty, vydané revize nabídek a zakázky. Další zařízení načte společný seznam a nastavení; vybere svůj lokálně otevřený koncept. Cizí koncept lze výslovně otevřít v Nabídkách. Při souběžných úpravách stejného konceptu je nutné zvolit, kterou verzi zachovat. Nepřenášejí se hesla, klíče, cookies ani místní technické předvolby prohlížeče.
- **Zakázky → Seznam** zobrazuje stav jednotlivých údajů. Při výpadku se pokus o zápis zopakuje po připojení nebo při opětovném otevření. Uložení lze vyvolat i ručně na kartě zakázky. Na poslední změny vyčkejte do potvrzení zápisu.
- PDF a fotky zůstávají jako původní soubory v soukromé složce. Tabulka uchovává vazby. Rozhraní pro osobní kódy pracovníků je popsané v [návodu k zakázkám](../docs/zakazky.md).

## Co skript uchovává

- **Zakázky** je přehled pro vlastníka. Zobrazuje poslední stav, termín, cenu a revizi. První sloupec identifikuje zakázku stabilním UUID. Zákaznické hodnoty začínající operátorem dostanou neviditelnou předponu proti spuštění vzorce.
- **Verze** obsahuje potvrzené revize. **Data** obsahují jejich úplný JSON v blocích Base64 po 32 000 znacích. Každá verze má kontrolní součet. Technické listy ručně neupravujte, nepřesouvejte a neřaďte.
- **Soubory** přiřazují každému dokumentu UUID a odkaz na objekt v soukromé podsložce zakázky. PDF a fotografie se vracejí v původních bajtech. Původní jména, podpisy a vazby zůstávají v zakázce. Opakované předání přidává další protokol. Příloha bez potvrzené vazby na zakázku nejde přes rozhraní stáhnout.
- **Nabídky — čísla** uchovává trvalé rezervace čísel podle série nabídky a vazby starých verzí. Vznikne ve stávajícím sešitu při první operaci číslování nebo zápisu workspace po aktualizaci. Řádky se při smazání konceptu či nabídky nemažou.
- **Kalkulačka — verze** uchovává potvrzení společných zápisů nastavení, rozpracované kalkulace a uložených nabídek. **Kalkulačka — data** uchovává jejich JSON po blocích s kontrolním součtem. Větší hodnoty se komprimují, pokud to šetří místo.

## Zápis a obnova

`list` vrátí přehled, `get` úplný záznam a cloudovou verzi a `file` jeden dokument. Pro obnovu nejdřív načtěte celý záznam i všechny položky `record.documents` a až pak vše společně uložte do místní databáze. Pro přenos používejte `save` se stabilním `requestId` a očekávanou cloudovou verzí (na začátku 0). Lokální `record.version` je samostatná. Při ztrátě odpovědi opakujte naprosto stejný požadavek včetně příloh a identifikátoru. Při `CONFLICT` načtěte obě verze k porovnání. Automatický přepis je zablokovaný.

Limity adaptéru jsou 5 MiB pro JSON záznamu, 12 MiB pro přílohu, 15 MiB pro přílohy v jednom zápisu a 24 MiB pro tělo POST. Větší sadu lze přenést po souborech akcí `stage` a poté propojit při `save`. Souborů je nejvýše 250 na zakázku. Náklady a sazby obsahuje úplný JSON, který je dostupný jen serverové vrstvě. U pracovníků s osobním kódem posílá server omezený výběr bez finančních údajů.

Zápisy chrání zámek skriptu. Po výpadku před potvrzením mohou na Disku zůstat nenapojené soubory nebo v sešitu nevyužité bloky dat. Při opakování skript znovu použije stejné soubory. Úložiště zatím nemá automatické čištění, automatické serverové zálohování ani stránkování. Klient umožňuje ruční úplný export dat a příloh. Je určené pro pilotní provoz.

`workspace` vrátí aktuální revize položek `settings`, `draft:<id>` a `quote:<id>`. Původní `draft` zůstává podporovaný pro převod: nový klient jej jednorázově zkopíruje do `draft:legacy-shared`, původní hodnotu nepřepisuje. Aktivní koncept se ukládá pouze na zařízení. Po přechodu nepoužívejte současně staré a nové klienty; starý klient nadále zapisuje jen původní singleton. Archivovaná nabídka s hodnotou `null` uchovává informaci o smazání, aby ji starší lokální kopie neobnovila. `saveWorkspace` zapíše dávku změn společně, pokud souhlasí všechny očekávané verze. Po výpadku stejně identifikovaný a obsahově totožný požadavek vrátí původní uložené verze. Dávka má nejvýše 250 položek a 8 MiB v JSON. Jedna hodnota má limit 3 MiB včetně log.

## Centrální čísla nabídek

Přihlášený obchodní klient používá `POST /api/workspace/offer-number` s JSON
`{ "seriesId": "id-serie", "preferredNumber": "volitelne-rucni-cislo" }`.
Odpověď je `{ "seriesId": "id-serie", "number": "N0001" }`. Bez preferovaného
čísla server přidělí další N0001, N0002…; další verze téže série i opakování
po ztrátě odpovědi dostanou její původní číslo. Nové služby, účty ani proměnné
prostředí nejsou potřeba: operace používá existující server, soukromý sešit
a `ScriptLock` Apps Scriptu.

Při prvním použití se rezervace doplní z celé potvrzené historie workspace,
včetně smazaných záznamů. Existující ruční čísla a historické snapshoty/PDF
se nepřepisují. Stejné číslo jiné série vrátí `OFFER_NUMBER_CONFLICT`; změna
již rezervovaného čísla série vrátí `OFFER_NUMBER_MISMATCH` (HTTP 409).
Kontrola platí také pro `saveWorkspace`, včetně zápisu vydané nabídky po
přípravě PDF. Rezervace zůstane spotřebovaná i po smazání nebo neúspěšném
navazujícím zápisu. Mezery v číselné řadě jsou proto možné.

Starý společný koncept `draft` mohl během používání vystřídat více čísel.
Při přechodu se všechna jeho historická čísla zachovají jako spotřebovaná,
ale migrovaný koncept `draft:legacy-shared` si ponechá jen své aktuální číslo.
Oprava se provede automaticky i u již založeného registru: doplní opravné
řádky, původní rezervace nemaže ani nepřepisuje. Přerušená oprava se bezpečně
zopakuje. Pokud už migrovaná série obsahuje vydanou nabídku, její číslo má
přednost před pozdější změnou starého konceptu. Vazbu na původní vydanou
nabídku skript uzná pouze při jednoznačné shodě uloženého podkladu; nejasná
kolize zůstane výslovným konfliktem. Historické záznamy a PDF se nemění.

Aktualizace této funkce vyžaduje uložit dodaný `Code.gs` a vydat **Novou verzi**
stávající webové aplikace v Apps Scriptu se zachováním adresy `/exec`,
vlastností skriptu a dat. Teprve poté aktualizujte klienta a server.
Samotná příprava souborů ani místní testy žádné nasazení neprovádějí.
Jakmile registr obsahuje opravné řádky migrace, ponechte verzi skriptu,
která je umí číst; starší implementace číslování tento formát nepodporuje.

## Údaje smlouvy a přijatá verze nabídky

Podklad `record.s` zůstává po prvním uložení neměnný a zahrnuje u nových smluv také přijatou verzi nabídky. V návrhu (fáze 1) lze opravit datum přijetí `record.accepted`. Od uzavření smlouvy (fáze 2 a dále) je datum neměnné a záznam se nemůže vrátit do fáze návrhu. Opravy realizace mezi fázemi 2 a 3 zůstávají možné. Původní dokumenty, předávací protokoly a již zapsaná potvrzení shody podepsaného PDF (`contractReconciliations`) nelze zpětně přepsat; další potvrzení se připojují do historie.

Klient rozlišuje konflikt verze `CONFLICT` od `OFFER_NUMBER_CONFLICT` a `OFFER_NUMBER_MISMATCH`. Konflikt čísla se řeší cíleně v konceptu. Úspěšné načtení firemních sazeb umožní toto řešení i tehdy, když navazující společný zápis kvůli kolizi ještě neprošel.

## Místní ověření

Z kořene repozitáře spusťte `node --test google-storage/storage.test.cjs tests/central-offer-numbering.test.cjs`. Testuje se skutečný klient i kód skriptu s lokální náhradou služeb Google. Před nasazením ještě ověřte v cílovém účtu zkušební zápis, stažení PDF po změně prohlížeče, uzavření přístupu neoprávněnému uživateli a obnovu ze zálohy.
