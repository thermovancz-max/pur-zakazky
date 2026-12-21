# Oddělený pilot PUR

Pouze fiktivní zákazníci a samostatný testovací Gmail. Nikdy nekopírovat produkční tajemství, data ani URL úložiště. Microsoft 365 ponechat vypnutý.

## GitHub / Render
Větev pilot-email-2026 založit z aktuální testovací větve; rozbalit tento ZIP, přenést obsah kořenové složky a před commitem zkontrolovat rozdíly. Archiv vychází ze starší dodané větve, nikoli z živého aktuálního GitHubu; neslučovat do produkce. GitHub Actions workflow pur-pilot.yml spouští kompletní sadu.
V Renderu vytvořit NOVOU Web Service, Node, Free pokud dostupné, branch pilot-email-2026, build `npm ci && npm run build`, start `npm start`, health `/healthz`, NODE_VERSION=24. PUR_TEST_PASSWORD alespoň 20 znaků, nové silné heslo. Render nastavuje RENDER_EXTERNAL_URL. Nejdřív ověřit kalkulačku bez mailu.

## Izolované Google úložiště
Nový projekt Apps Script pod testovacím účtem. Kód google-storage/Code.gs; nová Script Property PUR_STORAGE_SECRET (náhodná hodnota minimálně 32 znaků). Spustit setup v editoru a schválit Disk/Sheets. Nové nasazení Web app, execute as Me, access Anyone (neinteraktivní server), soukromé soubory nesdílet. API ověřuje tajemství v každém POST; URL sama není autorizace. Do NOVÉ Render služby vložit PUR_STORAGE_URL (/exec) a stejný PUR_STORAGE_SECRET, nikoli do GitHubu.

## Gmail
V Google Cloud testovací projekt, povolit Gmail API, OAuth audience External / Testing, přidat testovací účet. Web application OAuth client, autorizovaný redirect URI přesně https://SKUTECNA-ADRESA.onrender.com/api/mail/google/callback. Nastavit pouze v Render Environment: PUR_GMAIL_CLIENT_ID, PUR_GMAIL_CLIENT_SECRET, PUR_GMAIL_EXPECTED_EMAIL, PUR_GMAIL_ADMIN_SECRET (samostatné silné heslo), PUR_GMAIL_VAULT_KEY (64 hex znaků), PUR_GMAIL_LABEL_ID (ID vlastního Gmail štítku, začíná Label_, nikoli název), PUR_GMAIL_PILOT_RECIPIENT (vlastní testovací příjemce). Label ID lze zjistit autorizovaným Gmail API labels.list; nepoužívat osobní schránku se skutečnými daty. V režimu Testing může být nutné znovu udělit souhlas. Neodesílat tajemství do chatu. Otevřít Nastavení e-mailu, připojit účet a schválit oprávnění. Import a odesílání se aktivují pouze při příslušné konfiguraci.

## Přejímka
1. Přihlášení a odmítnutí nepřihlášeného vstupu. Kalkulace PUR, URSA, archiv nabídky a PDF.
2. Odeslat fiktivní poptávku do testovací schránky, přidat štítek PUR Test, importovat dvakrát a zkontrolovat jednu zprávu.
3. Ručně vytvořit kalkulaci z podkladu, uložit nabídku s původním PDF, doplnit vazbu na případ. Automatické založení zatím chybí.
4. Odeslat uložené PDF na vlastní povolenou adresu, zkontrolovat přílohu v poště. Opakovat kliknutí na stejné revizi; nevznikne další pokus. Při nejistotě neposílat další revizi ani nový koncept.
5. Odpovědět, přidat štítek odpovědi a importovat. Automatická vazba odpovědi na konverzaci zatím chybí.
6. Restart Renderu, ověřit uložené zprávy a koncept. Mobilní průchod. Vše zaznamenat, před produkcí opravit chyby.

## Lokální výsledky
Build prošel. Širší sada před opravami: 100 prošlo, 14 testovacích souborů se nespustilo kvůli chybějícímu linkedom (instalaci blokuje síť). Po opravách přihlášení, kontroly účtu a oprávnění a přidání HTTP testu 29/29 cílených testů prošlo. Živá pošta nebyla připojena, GitHub ani Render nebyly změněny.
