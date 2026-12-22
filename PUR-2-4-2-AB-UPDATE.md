# PUR Thermovan 2.4.2 AB – kumulativní testovací vydání

Obsahuje předchozí změny A+B a další úpravy vůči původnímu projektu. Není produkčně certifikováno.

## Implementace
Rozšířená lokální SVG sada včetně složek a formátování; přesun archivace a koše do nabídky při úzkém panelu; indikace vybraných formátovacích příkazů; MIME multipart/related s CID obrázky PNG/JPEG/GIF na konci HTML zprávy; opětovné načtení Gmail konceptu s HTML a přílohami, obnovování povolených HTML prvků bez přímého vložení do aktivního DOM; omezená ochrana proti opakovanému vytváření konceptu pomocí identifikátoru operace v paměti serveru; zachování prostého textu skryté karty; přetažení dokumentových karet.

## Testy
build: (0, ['PUR Worker: 38 assets, 2703837 bytes'])
tests: (1, ['ℹ tests 251', 'ℹ pass 217', 'ℹ fail 34'])
mail: (0, ['ℹ tests 10', 'ℹ pass 10', 'ℹ fail 0'])
Syntaxe: [('mail/icons.mjs', 0), ('mail/client.mjs', 0), ('mail/compose-ui.mjs', 0), ('mail/documents-ui.mjs', 0), ('mail/compose.mjs', 0), ('tests/mail-professional-ab.test.cjs', 0), ('tests/mail-layout.test.cjs', 0)]
Testy Gmail používají simulované API. Žádné skutečné zprávy nebyly odeslány. Chybí linkedom a Chromium; úplné prohlížečové regresní testy, vizuální kontrola, více editorů, PDF, Office, kalkulačka a hranice nejsou ověřeny. Původní projekt obsahuje také rozdílné očekávání cookie SameSite.

## Omezení
Ikony a adaptivní nabídky nejsou kompletní v celé aplikaci. Obrázky se připojují na konec zprávy, nikoli na pozici kurzoru; bez živého ověření Gmail. Obnovení konceptu podporuje omezenou sadu HTML a příloh, ne všechny cizí MIME struktury. Ochrana duplicit je omezena na proces serveru a jednu hodinu; nepokrývá restart, více instancí ani nejednoznačné odeslání. Formátovací stav je ověřen pouze kompilací, nikoli prohlížečem.

## Nasazení
Zálohujte projekt, rozbalte do kořene testovací větve, npm ci, npm test, npm run build. Před produkcí vyřešte neúspěšné testy a proveďte regresní testy. Google Apps Script, konfigurace serveru a autentizace se nemění. Žádné zákaznické dokumenty, tokeny ani historie git nejsou součástí ZIP.
