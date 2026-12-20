# Soukromé úložiště zakázek PUR

`Code.gs` je samostatný serverový skript. Místní testy používají náhradu služeb Google v paměti. Spuštění kalkulačky, sestavení serveru ani testy samy nic na Google Disku nevytvoří.

## Nastavení v účtu Thermovan

1. Ve správném soukromém účtu Google vytvořte samostatný projekt [Apps Script](https://script.google.com/). Vložte pouze soubor `Code.gs` a ponechte běh V8. Přístup k projektu ponechte správci.
2. V nastavení projektu přidejte do **Script Properties** proměnnou `PUR_STORAGE_SECRET`. Použijte samostatně vygenerovanou náhodnou hodnotu s alespoň 32 znaky. Heslo pro testovací kalkulačku zůstává oddělené. Tajemství patří jen do nastavení skriptu a serveru.
3. V editoru ručně spusťte `setup` a zkontrolujte požadované oprávnění k Disku a Tabulkám. Skript vytvoří soukromou složku **PUR — zakázky** a v ní sešit **PUR — evidence zakázek**. Identifikátory uloží do vlastností skriptu. Další spuštění naváže na stejnou složku a sešit.
4. Až bude připravený přístup pracovníků a zkušební nasazení, nasaďte jako webovou aplikaci spuštěnou pod vlastníkem. Pro tento serverový adaptér potřebuje Render možnost POST bez interaktivního přihlašování ke Googlu. Skript kontroluje tajemství v těle každého požadavku před přístupem k datům. Samotný koncový bod je tedy síťově dostupný a může čerpat kvótu při nevyžádaných požadavcích. Sešit, skript a složky nesdílejte s veřejností ani s jednotlivými pracovníky.
5. Na Renderu nastavte proměnné prostředí `PUR_STORAGE_URL` (adresa nasazení končící `/exec`) a `PUR_STORAGE_SECRET` (stejná hodnota jako v Apps Scriptu). Testovací služba zpřístupní tlačítka Firemní evidence po přihlášení. Dokud jsou účty pracovníků a jejich role ve vývoji, používejte jen smyšlené údaje.

## Použití v kalkulačce

- U otevřené zakázky použijte **Uložit do firemní evidence**. Nabídka, údaje zakázky a přílohy se uloží společně. Rozpracovanou kalkulaci a další úpravy po tomto uložení má prohlížeč vlastní.
- Uložení termínu a dokončení předání automaticky zapíše zakázku do firemní evidence. Kalendář při otevření načte výjezdy pro zobrazené období. Při výpadku lze zápis zopakovat z místní karty zakázky.
- V jiném prohlížeči otevřete **Zakázky** a zvolte **Načíst zakázky z evidence**. Kliknutím na řádek se načte zakázka včetně původních souborů.
- Jestliže v prohlížeči existují místní změny, můžete si zobrazit dokumenty z firemní verze a místní zakázka zůstane zachovaná. Při souběžné úpravě server starší zápis odmítne.

## Co skript uchovává

- **Zakázky** je přehled pro vlastníka. Zobrazuje poslední stav, termín, cenu a revizi. První sloupec identifikuje zakázku stabilním UUID. Zákaznické hodnoty začínající operátorem dostanou neviditelnou předponu proti spuštění vzorce.
- **Verze** obsahuje potvrzené revize. **Data** obsahují jejich úplný JSON v blocích Base64 po 32 000 znacích. Každá verze má kontrolní součet. Zápis zakázky probíhá až při výslovném zavolání serverového adaptéru. Technické listy ručně neupravujte, nepřesouvejte a neřaďte.
- **Soubory** přiřazují každému dokumentu UUID a odkaz na objekt v soukromé podsložce zakázky. PDF a fotografie se vracejí v původních bajtech. Původní jména, podpisy a vazby zůstávají v zakázce. Opakované předání přidává další protokol. Příloha bez potvrzené vazby na zakázku nejde přes rozhraní stáhnout.

## Zápis a obnova

`list` vrátí přehled, `get` úplný záznam a cloudovou verzi a `file` jeden dokument. Pro obnovu nejdřív načtěte celý záznam i všechny položky `record.documents` a až pak vše společně uložte do místní databáze. Pro přenos používejte `save` se stabilním `requestId` a očekávanou cloudovou verzí (na začátku 0). Lokální `record.version` je samostatná. Při ztrátě odpovědi opakujte naprosto stejný požadavek včetně příloh a identifikátoru. Při `CONFLICT` načtěte obě verze k porovnání. Automatický přepis je zablokovaný.

Limity adaptéru jsou 1 MiB pro JSON záznamu, 12 MiB pro přílohu, 15 MiB pro přílohy v jednom zápisu a 24 MiB pro tělo POST. Větší sadu lze přenést po souborech akcí `stage` a poté propojit při `save`. Souborů je nejvýše 250 na zakázku. Náklady a sazby obsahuje úplný JSON, který je dostupný jen serverové vrstvě. Pro pracovníka s omezenými oprávněními musí server vracet zúžený výběr.

Zápisy chrání zámek skriptu. Po výpadku před potvrzením mohou na Disku zůstat nenapojené soubory nebo v sešitu nevyužité bloky dat. Při opakování skript znovu použije stejné soubory. Úložiště zatím nemá automatické čištění, nezávislou zálohu ani stránkování. Je určené pro pilotní provoz.

## Místní ověření

Z kořene repozitáře spusťte `node --test google-storage/storage.test.cjs`. Testuje se skutečný klient i kód skriptu s lokální náhradou služeb Google. Před nasazením ještě ověřte v cílovém účtu zkušební zápis, stažení PDF po změně prohlížeče, uzavření přístupu neoprávněnému uživateli a obnovu ze zálohy.
