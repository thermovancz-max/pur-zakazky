# Zakázky v kalkulačce PUR

## Místní kontrola

V hlavní složce spusťte `python -m http.server 8797 --bind 127.0.0.1` a otevřete [kalkulačku](http://127.0.0.1:8797/). Adresu neměňte, každý port má samostatná data. Prohlížeč k výpočtu ceny nepotřebuje Node.js. V místní kopii bez klíče pro Mapy.com zadejte kilometry ručně.

1. V kalkulačce doplňte zákazníka a místo realizace. Číslo nabídky se přidělí automaticky. Uložte pevnou verzi a v části **Nabídky** použijte **Smlouva** u vybrané přijaté verze. **Export nabídek pro Excel** stáhne seznam včetně interních nákladů.
2. Otevře se přímo návrh smlouvy na kartě zakázky. Zkontrolujte přijatou verzi nabídky, cenu, DPH, zálohu, číslo smlouvy a datum přijetí. Adresu objednatele a případnou sjednanou lhůtu doplňte na stejné kartě. Přijatou nabídku stáhnete nebo připravíte k odeslání přímo ze **Zadání zakázky**.
3. V bloku **Smlouva** otevřete **Náhled smlouvy** a z něj stáhněte PDF; akce **Připravit e-mail se smlouvou** nejprve zobrazí stejný náhled. Při ručním odeslání přiložte smlouvu i přijatou nabídku. Uzavření potvrďte po podpisu oběma stranami. Pokud po přiložení podepsaného PDF změníte údaje, závěrečné potvrzení vyžádá porovnání s původním dokumentem.
4. V části **Zakázky** přepněte na **Kalendář**. Klikněte na den s **+**, vyberte zakázku s potvrzenou smlouvou a uložte výjezd. Panel plánování zůstává u viditelného kalendáře. Případně doplňte poslední den, čas a posádku. Tlačítko **Změnit termín v kalendáři** na kartě zakázky otevře stejný panel s předvybranou zakázkou.
5. Kliknutím na termín v pohledu aplikátora otevřete zakázkový list. Pod zadáním doplňte záznam realizace. U PUR zadejte skutečné cykly, u URSA načaté pytle a zbytek. Připojit můžete fotografie. Rozsah a tloušťka se předvyplní podle zadání a datum dokončení podle aktuálního dne. Změny a čas doplňte po rozbalení. Pod záznamem je převzetí, nepovinné vyjádření zákazníka a tlačítko **Předat k podpisu**. Vyjádření lze doplnit i na obrazovce podpisu a ukládá se do podepsaného PDF.

**Seznam** propojuje uložené nabídky, místní zakázky a firemní zakázky. Hledejte podle jména, adresy či čísla i bez diakritiky a vyberte stav. Přijatá verze zůstává dohledatelná v Nabídkách a odkazuje na svou zakázku. U novější verze je vidět, z které starší přijaté verze smlouva vychází. Z detailu se vrátíte ke stejnému filtru nebo měsíci. Na jedné kartě zakázky je zadání, smlouva, záznam realizace a převzetí. Po předání tam stáhnete poslední protokol a doplníte skutečné náklady.

V části **Zakázky** se přepíná mezi **Kalendářem** a **Seznamem**. Při místním spuštění lze u kalendáře otevřít **Náhled aplikátora**. Na chráněném serveru má aplikátor vlastní vstup `/aplikator`. Kliknutím na termín otevře zakázkový list. Tlačítko **Kalendář** ho vrátí k termínům.
Na širší obrazovce se kalendář otevře po měsících, na užší po týdnech. Zobrazení lze přepnout. Karta v kalendáři uvádí místo realizace, plochu a typ izolace. Značka **≈** označuje orientační plochu u nabídek v cyklech a m³.

## Samostatná ukázka

`node scripts/standalone.cjs PUR-zakazky-ukazka.html` vytvoří přenositelný soubor. Ukázka se otevře ve formuláři **Zákazník a nabídka** s fiktivním zákazníkem. V realizaci můžete použít **Vyplnit příklad**. Ukázka má vlastní úložiště, nepotřebuje externí knihovny ani účet. Přenesením HTML na jiné zařízení se zadaná data nepřenesou.

`node scripts/standalone.cjs PUR-aplikator.html --applicator` spustí ukázku v kalendáři s jedním připraveným termínem, který otevře list aplikátora. Tato ukázka má vlastní úložiště.

`node scripts/standalone.cjs PUR-kalendar-obchodnik.html --sales-calendar` spustí ukázku v obchodním kalendáři s jednou schválenou zakázkou k naplánování. Po uložení termínu si ho ověříte v **Pohledu aplikátora** stejné ukázky.

## Uložení a omezení

Rozpracovaná kalkulace a seznam nabídek používají localStorage. Zakázky, fotografie a dokumenty jsou v IndexedDB v profilu prohlížeče. Úplná záloha v Nastavení zahrnuje také zakázky a dochované přílohy; starší záloha samotného konceptu je nezahrnuje. Obnova úplné zálohy vytváří samostatnou místní kopii a zachová původní data. Vymazáním dat webu o ně můžete přijít. Ukládejte si PDF také mimo prohlížeč.

Zobrazení pro zákazníka slouží k předvedení a podpisu na obsluhovaném zařízení.

## Kontrola změn

- Po `npm ci` spusťte `npm test` a `python -B -m unittest discover -s tests -p test_mapy_release.py`.
- Pro průchod aplikací navíc zajistěte Playwright s Chromium a pdfjs-dist. Po spuštění místního serveru a vytvoření ukázky spusťte `node tests/orders-browser.cjs http://127.0.0.1:8797/ PUR-zakazky-ukazka.html`. Test používá dočasné profily a zkouší také opětovné otevření bez připojení.

## Chráněný test na Renderu

Po `npm run build` ověříte přihlášení příkazem `node tests/preview-browser.cjs`. Test používá Playwright, Chromium a OpenSSL. Na místním serveru s dočasným certifikátem kontroluje skutečné odeslání formuláře přes HTTPS, otevření zakázek a ukončení relace.

Použijte Node Web Service s příkazy `npm run build` a `npm start`. V prostředí služby vygenerujte náhodnou hodnotu `PUR_TEST_PASSWORD` o délce alespoň 20 znaků. Hodnotu neukládejte do repozitáře. Server očekává adresu služby v `RENDER_EXTERNAL_URL` a poskytuje pouze soubory povolené v sestavení. Kontrolní cesta `/healthz` vrací jen `ok`. Bez nastavení `MAPY_API_KEY` se dojezd zadává ručně.

Přístup je společný pouze pro test. Relace končí po osmi hodinách, restartu služby nebo odhlášení. Na tomto webu se neinstaluje offline kopie. Odhlášení nevymaže místní zakázky ani stažené soubory. Na sdíleném zařízení používejte samostatný profil prohlížeče.

Po zapojení [úložiště Google](../google-storage/README.md) se synchronizují nastavení, rozpracovaná kalkulace, uložené nabídky a zakázky. Obchodní přístup má jeden společný rozpracovaný formulář. Samostatnou nabídku uchovejte tlačítkem **Uložit nabídku**. Změny se zapisují po krátké prodlevě. Před zavřením zkontrolujte potvrzení o uložení do evidence. Při výpadku zůstane místní kopie pro opakování. Pokud se stejný formulář změní na dvou zařízeních, vyberte po kontrole místní nebo firemní verzi. Konfliktní zakázka zůstává ochráněná před přepsáním a lze stáhnout obě sady dokumentů. Restart služby ukončí relace, uložená data zůstanou v Google Sheets a přílohy v soukromé složce na Google Disku. Používejte smyšlené údaje.

### Osobní vstup aplikátora

Pro osobní přístup aplikátora může správce v soukromém terminálu spustit `node scripts/applicator.mjs "Jméno pracovníka"`. Pracovníkovi bezpečně předá osobní kód. Do proměnné prostředí `PUR_APPLICATORS` vloží JSON pole vygenerovaných záznamů s ID, jménem a otiskem. Kódy nesdílejte s dalšími osobami. Při výměně kódu zachovejte ID, při odebrání přístupu odstraňte odpovídající záznam a restartujte službu. Obchodní heslo pracovníkům nedávejte.

Po aktivaci vyberte při plánování v poli **Přidělit aplikátorovi** příslušnou osobu. Samotné jméno posádky přístup neuděluje. Po přihlášení na `/aplikator` uvidí pracovník svůj kalendář a z termínu otevře zakázkový list. Server kontroluje přidělení i přístup k dokumentům. Záznam realizace, fotky a protokol se ukládají do téže zakázky. Osobní kódy jsou volitelný způsob ověření v pilotu. Na sdíleném zařízení oddělte profily prohlížeče, protože odhlášení nemaže místní pracovní data. Jednotlivé účty Google zatím nejsou připojené.

Po sestavení spusťte `node tests/evidence-browser.cjs`. Testuje obnovení po vytvoření nové instance serveru, samostatné pracovníky a uložení protokolu přes skutečný kód Apps Scriptu s místní náhradou služeb Google.
