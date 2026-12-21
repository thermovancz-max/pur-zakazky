# E-mail integrace: první bezpečný vývojový krok

Tato větev obsahuje **izolovaný základ**, nikoliv zapojený inbox ani skutečné odesílání. Nic se nemění v existující kalkulačce, serverových routách nebo PDF generování.

## Přidáno
- `mail/core.mjs`: jednotná identita zpráv, import bez duplicit, verzované koncepty, příprava neměnného odesílacího záměru se zachováním přesného `pdfId`.
- `mail/gmail.mjs`: sestavení autorizační URL a čtení stránek z explicitně vybraného Gmail štítku; žádné přístupové údaje v repozitáři.
- `tests/mail-core.test.cjs`: automatické testy hranic.

## Zásadní omezení
- Workspace je zatím **pouze v paměti**. `prepareSend()` nesmí být připojeno k produkčnímu odesílání: neexistuje transakční úložiště ani bezpečné převzetí pokusu více procesy.
- OAuth callback, výměna autorizačního kódu, šifrované uložení tokenů a autorizace uživatelů **zatím nejsou implementovány**.
- Gmail reader vrací surové API objekty. Zobrazení HTML, příloh, přiřazování zákazníků ani PDF odesílání zatím nejsou zapojeny.
- Štítek PUR Test omezuje **dotazy aplikace**, nikoliv rozsah OAuth oprávnění. Gmail readonly je Googlem klasifikováno jako restricted scope. Před živým připojením je nutné vyhodnotit pravidla ověření aplikace a zabezpečení dat.
- Před produkcí ověřit aktuální GitHub větev: tento balíček vychází z uživatelem dodaného archivu `pur-zakazky-codex-pur-prihlaseni`.

## Další implementace
1. Trvalé transakční úložiště pro koncepty, pokusy, zprávy a kurzory synchronizace.
2. Serverové OAuth přihlášení s CSRF state, callbackem, token vaultem a omezením kancelářských rolí.
3. Gmail štítek PUR Test, bezpečný import, přílohy a synchronizace.
4. Přesná vazba na uložené PDF nabídky, odeslání s dohledáním výsledku a bez automatického opakování při nejistotě.
5. Microsoft Graph adaptér se stejným rozhraním.

Testy: `node --test tests/mail-core.test.cjs`.

Zdroje: https://developers.google.com/workspace/gmail/api/auth/scopes a https://developers.google.com/identity/protocols/oauth2/web-server

## Balíček 2: zabezpečené připojení Gmailu

Nové `mail/oauth.mjs` a úprava `server.mjs` přidávají **volitelný serverový OAuth** (Authorization Code + PKCE S256 + náhodný jednorázový `state`, platnost 10 minut), ověření identity Gmailu a šifrované uložení refresh tokenu (AES-256-GCM). Access token se trvale neukládá. Všechny mail endpointy jsou vypnuté, dokud nejsou vyplněny proměnné níže.

Pro testovací nasazení nastavte v soukromém prostředí serveru:

- `PUR_GMAIL_CLIENT_ID`: OAuth Client ID aplikace Google Cloud, typ **Web application**.
- `PUR_GMAIL_CLIENT_SECRET`: tajný klíč OAuth klienta.
- `PUR_GMAIL_ADMIN_SECRET`: samostatné silné tajemství pro zahájení připojení (nesmí být stejné jako společné kancelářské heslo).
- `PUR_GMAIL_VAULT_KEY`: 64 hexadecimálních znaků, tedy náhodný 32bajtový klíč; zálohujte odděleně.
- `PUR_GMAIL_VAULT_FILE`: absolutní cesta k souboru na **trvalém privátním disku**, mimo veřejný web i Git; například `/var/lib/pur-private/gmail-token.json` (jen pokud má hosting trvalý disk).
- `RENDER_EXTERNAL_URL`: existující veřejná HTTPS origin adresa serveru bez koncového lomítka.

V Google Cloud povolte Gmail API, nakonfigurujte OAuth consent screen a jako **Authorized redirect URI** zaregistrujte přesně `https://VAS-SERVER/api/mail/google/callback`. U osobního Gmailu použijte režim testování a přidejte vlastní účet jako testovacího uživatele. Ověřte platná pravidla Googlu pro restricted scope `gmail.readonly` a možné expirace testovacích refresh tokenů.

### Serverové cesty (zatím bez tlačítka v UI)

- `GET /api/mail/google/status`: pouze kancelářská session, vrací `{"connected":false}` nebo `{"connected":true}`, nikdy token ani adresu.
- `POST /api/mail/google/start`: pouze kancelářská session, hlavičky `Origin` rovné veřejné HTTPS adrese a `Content-Type: application/json`, tělo `{"adminSecret":"..."}`. Vrátí jednorázovou `authorizationUrl`, kterou otevřete ve stejném prohlížeči.
- `GET /api/mail/google/callback`: návrat od Googlu, jednorázový stav; bez office cookie, protože původní přihlašovací cookie je záměrně `SameSite=Strict`.

Z bezpečnostních důvodů **nezadávejte admin secret do konzole sdíleného počítače ani jej neposílejte do chatu**. Před zpřístupněním reálným uživatelům vytvořte bezpečné administrátorské UI a individuální účty; současné společné kancelářské heslo nedokládá individuální identitu. Připojení Gmailu zatím **nepovoluje čtení přes UI ani odesílání**, pouze uloží oprávnění pro další etapu. Připojení v produkci vyžaduje ověření trvalého disku a Google Cloud konfigurace.

`node --test tests/mail-*.test.cjs` ověřuje jednorázovost state, PKCE, šifrování, odmítnutí neúplného souhlasu a předchozí doménové testy.

## Balicek 3: Google Sheets MailLedger

Samostatny list MailLedger je vytvoren pri prvnim autorizovanem pozadavku. Podporuje revize konceptu, zaznamy zprav, vazby, synchronizacni kurzory a nemenny snapshot pokusu. Operace mailPrepare, mailClaim a mailResolve bezi pod existujicim script lockem. Nejisty nebo rozpracovany pokus neni znovu automaticky prevzat. Stav sent smi budoucim serverovym adapterem nastavit pouze pro overeny vysledek poskytovatele. Zatim neni pripojen zadny transport ani klientsky endpoint. Limit JSON zaznamu je 40000 znaku; binarni prilohy patri do Drive, ne do listu. Jedna tabulka je zamerne jednoducha pilotni evidence, nikoli obecna transakcni databaze. Rucni zasahy do listu nejsou podporovany.

Test: node --test google-storage/mail.test.cjs google-storage/storage.test.cjs tests/mail-*.test.cjs (16/16 offline). Zive kvoty, soubeh Apps Script a obnova po vypadku vyzaduji pilot. OAuth vault stale vyzaduje trvaly disk; presun sifrovaneho tokenu do privatniho Google uloziste je dalsi krok pred nasazenim bez disku.

## Balicek 4: technicky zaklad pro pilot bez trvaleho disku Renderu

Nyni pouziva produkcni vstup `server.mjs` cloudVault, AES-256-GCM ciphertext v privatnim MailLedger, klic zustava v prostredi serveru. PUR_GMAIL_VAULT_FILE se jiz nenastavuje. Novy povinny parametr PUR_GMAIL_EXPECTED_EMAIL je presna adresa vlastni testovaci schranky. Ostatni promennne z balicku 2 zustavaji. V Google Apps Script nasadte novou verzi Code.gs z tohoto balicku, jinak nove akce nebudou dostupne. Pripojeni je standardne vypnute, dokud nejsou nastavene vsechny promennne. Stranka /mail-settings je dostupna kancelari po prihlaseni, zmeny vyzaduji admin secret. Callback kontroluje jednorazovy stav i oddelenou SameSite=Lax cookie. Odpojeni vola Google revoke a pote zapise prazdny trezor. Obnoveni access tokenu je serverove. Import a odesilani nejsou zatim aktivni. Pred ostrym pouzitim je nutne provest zivy OAuth pilot a overit soubeh a bezpecnost na hostingu; neni to hotovy produkcni system. Soukromy Gmail doporucujeme nahradit samostatnym testovacim uctem pro izolaci dat.

## Bod 2: pilot obchodni posty

Nove /mail-inbox a serverovy adapter mail/inbox.mjs: rucni davkovy import z explicitniho PUR_GMAIL_LABEL_ID (ID vlastniho stitku PUR Test, nikoli jeho nazev), deduplikace podle schranky a ID, ulozeny kurzor, strankovany seznam 25 zprav, text bez vykonavani HTML, seznam nazvu priloh, rucni vazba na identifikator obchodniho pripadu s kontrolou revize. Pristup jen kancelarska session; osobni testovaci schranka by nemela byt sdilena s dalsimi uzivateli kancelare. Klic neni automaticky parovan podle adresy odesilatele. Podklad lze zkopirovat do kalkulace, automaticke zalozeni konceptu a kontrolovany vyber existujici nabidky jsou jeste otevrene. Prilohy se zatim nestahuji, pouze jejich metadata. Import je rucni, ne push ani delta; stary kurzor po expiraci vyzaduje spravcovsky zasah. Neni nasazeno ani overeno proti zivemu Gmailu. Pro pilot je nutne nasadit aktualizovany Code.gs a nastavit label ID v serverovem prostredi. Testy: 20/20 cilene offline.

## Bod 3: Nabidky a PDF (pilot)
- Serverova stranka /mail-offers a ulozene koncepty s revizemi, vyber nabidky z cloud workspace, odkaz na archivovane PDF, editace predmetu a textu.
- Odesilani je vypnute, dokud neni nastavena PUR_GMAIL_PILOT_RECIPIENT (vlastni povolena testovaci adresa). Po nastaveni znovu pripojte Gmail a schvalte gmail.send. Rozhrani nastaveni z predchozi verze muze stale uvadet pouze cteni; jde o omezeni pilotu.
- PDF je nacitano pouze z archivu a jeho SHA-256 se pri odeslani porovnava s konceptem. Limit 8 MiB. MIME obsahuje originalni bajty. Neexistujici nebo zmenene PDF se neodesle.
- Jedno prevzeti pokusu pro konkretni ID konceptu a revizi. Pri nejistote se stejny pokus znovu neodesila; odeslani jine revize nebo noveho konceptu je samostatna operace. Stav sent znamena uspech Gmail API, nikoli potvrzene doruceni. Automaticke dohledani nejisteho vysledku, vazba na reply thread, seznam historie a integrace tlacitka do kazdeho radku nabidky jeste chybi. Archivace nabidky muze znemoznit pozdejsi nahled PDF; neni vytvarena dalsi kopie.
- Pilot pouzivejte pouze s fiktivnimi zakaznickymi udaji a samostatnym testovacim uctem, nikoli s produkcni nabidkou na cizi adresu. Nasazeni a skutecny test Gmailu nebyly provedeny. 22/22 cilenych offline testu.

## Bod 4: Microsoft 365 – pilot příjmu

Přidán samostatný adaptér Microsoft Graph v1.0, OAuth PKCE s tenantem a očekávaným účtem, šifrovaný oddělený trezor, ruční delta import vybrané složky a stránka /mail-microsoft. Gmail zůstává zachován. Import uchovává nové zprávy; aktualizace a odstranění zpráv zatím nepromítá. Přílohy pouze indikuje. Odpojení odstraňuje místní token, nikoliv souhlas v Entra ani historická data. Přístup do kanceláře je dosud společný, pilot jen s odděleným testovacím účtem. Odesílání, odpovědi a živý pilot Microsoft 365 nejsou implementovány/ověřeny.

Konfigurace je volitelná: PUR_MS_TENANT_ID, PUR_MS_CLIENT_ID, PUR_MS_CLIENT_SECRET, PUR_MS_EXPECTED_EMAIL, PUR_MS_ADMIN_SECRET, PUR_MS_VAULT_KEY (samostatný 32bajtový hex klíč), PUR_MS_FOLDER_ID (skutečné ID obchodní složky). Registrace jednosti tenantové webové aplikace v Entra, redirect URI = RENDER_EXTERNAL_URL + /api/mail/microsoft/callback, delegovaná oprávnění User.Read, Mail.Read a offline_access. Přístup schvaluje oprávněný vlastník účtu nebo správce podle pravidel organizace. Nepoužívat cizí schránku bez souhlasu. Bez konfigurace je modul vypnutý. Zdroje: https://learn.microsoft.com/en-us/graph/api/resources/mail-api-overview?view=graph-rest-1.0 a https://learn.microsoft.com/en-us/graph/outlook-immutable-id .

25/25 cílených offline testů prošlo; nejedná se o kompletní regresní sadu ani živý test.
