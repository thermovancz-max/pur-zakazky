# HTML IMAGE FIX – částečná aktualizace
Změny: mail/client.mjs, mail/safe-mail.mjs, server.mjs, tests/mail-image-fix.test.cjs.
Nový autentizovaný GET /api/mail/client/content načítá HTML a CID rastrové obrázky konkrétní zprávy při otevření. Podporuje vnořené části a attachmentId. Kontrola signatur a okrajových struktur PNG/JPEG/GIF/WebP není úplným dekódováním obrázku. SVG a externí obrázky zůstávají blokované. Odstraněny plošné okraje tabulek, doplněny colspan/rowspan a omezené CSS. Existující dokumentové funkce nezměněny.
Nedokončeno: externí obrázky a souhlas, důvěryhodní odesílatelé, detekce pixelů, náhledy příloh, úplná validace rasterů, optimalizace opakovaných požadavků, ověření oddělení účtů a prohlížečové testy. Nejde o plně ověřené produkční vydání.
Nasazení: zálohujte projekt, překryjte soubory z archivu, npm ci, npm test, npm run build, poté restartujte Node server v testovacím prostředí. Konfigurace beze změny. Nepoužívat v produkci před ověřením bezpečnosti a regresí.
Výsledky: HTML-IMAGE-FIX-TESTS.log. SHA256SUMS.txt obsahuje součty distribuovaných souborů.

## Sjednocení karet a ovládání
Odstraněno tlačítko Složky (ruční posuvná hranice zachována), duplicitní + Otevřít nahrazeno skrytým vstupem ovládaným existujícím + v dokumentových kartách. Oba pruhy mají výšku 36 px, karty 28 px, skryté posuvníky a posun kolečkem. Aktivní karta se posouvá do viditelné oblasti. Změněny také mail/documents-ui.mjs, tests/mail-professional-cd.test.cjs a přidán tests/mail-image-tabs.test.cjs. Vizuální ověření v prohlížeči neprovedeno.
