# PUR Thermovan 2.4.2 A+B+C+D – kumulativní testovací aktualizace

Překryvný ZIP vůči původnímu projektu. Obsahuje všechny předchozí změny A+B a nové C+D.

C: seznam odesílatele, data, předmětu, úryvku, příloh, hvězdičky; odlišení nepřečtených; rychlé akce archivace, koše, přečtení a hvězdičky; sbalení navigace na desktopu.
D: načítání vložené HTML MIME části, bezpečná rekonstrukce povolených elementů a stylů v neaktivní šabloně, blokování obrázků, aktivních elementů a nebezpečných odkazů, bezpečné externí odkazy, zachování příloh z A+B. HTML části uložené jako samostatné Gmail attachmentId se zatím nezískávají; použije se prostý text. Všechny obrázky v HTML jsou blokované včetně CID; přílohy lze otevřít existujícím způsobem. Test rekonstrukce používá simulovanou DOM strukturu, nikoli skutečný HTML parser. Nejde o kompletní bezpečnostní audit.

Výsledky: {'build': (0, ['PUR Worker: 38 assets, 2703837 bytes']), 'all': (1, ['ℹ tests 254', 'ℹ pass 220', 'ℹ fail 34']), 'target': (0, ['ℹ tests 16', 'ℹ pass 16', 'ℹ fail 0'])}
Syntaxe všech 9 programových/testovacích souborů úspěšná. Chromium a linkedom chybí; vizuální a prohlížečové testy nebyly provedeny. Živý Gmail nebyl testován. Předchozí omezení A+B trvají (viz dokumentace AB). Žádné skutečné zprávy nebyly odeslány.

Nasazení: záloha, rozbalení do kořene testovací větve, npm ci, npm test, npm run build. Google Apps Script, konfigurace serveru, autentizace se nemění. Před produkcí nutno vyřešit neúspěšné testy a ověřit prohlížečovou bezpečnost a regresní scénáře.
