# Zakázky v kalkulačce PUR

## Místní kontrola

V hlavní složce spusťte `python -m http.server 8797 --bind 127.0.0.1` a otevřete [kalkulačku](http://127.0.0.1:8797/). Adresu neměňte, každý port má samostatná data. Prohlížeč k výpočtu ceny nepotřebuje Node.js. V místní kopii bez klíče pro Mapy.com zadejte kilometry ručně.

1. V kalkulačce doplňte číslo nabídky, zákazníka a místo realizace. V listu **Zákazník a nabídka** zvolte **Založit zakázku z otevřené nabídky** nebo **Založit zakázku** přímo u uložené nabídky. **Export pro Excel (CSV)** stáhne seznam uložených nabídek včetně interních nákladů.
2. Ověřte cenu a datum přijetí. Potvrzením se otevře karta v části **Zakázky**. Přijatou nabídku stáhnete nebo připravíte k odeslání přímo ze **Zadání zakázky**.
3. V bloku **Smlouva** doplňte podklady a stáhněte návrh PDF nebo použijte **Smlouva e-mailem**. Poštovní aplikace otevře rozepsaný e-mail. Při ručním odeslání přiložte smlouvu i přijatou nabídku. Sjednaná lhůta je volitelná a může být zadaná slovně. Uzavření potvrďte po podpisu oběma stranami.
4. V části **Zakázky** přepněte na **Kalendář**. Klikněte na den s **+**, vyberte zakázku s potvrzenou smlouvou a uložte výjezd. Panel plánování zůstává u viditelného kalendáře. Případně doplňte poslední den, čas a posádku. Tlačítko **Změnit termín v kalendáři** na kartě zakázky otevře stejný panel s předvybranou zakázkou.
5. Kliknutím na termín v pohledu aplikátora otevřete zakázkový list. Pod zadáním doplňte záznam realizace. U PUR zadejte skutečné cykly, u URSA načaté pytle a zbytek. Připojit můžete fotografie. Rozsah a tloušťka se předvyplní podle zadání a datum dokončení podle aktuálního dne. Změny a čas doplňte po rozbalení. Pod záznamem je převzetí, nepovinné vyjádření zákazníka a tlačítko **Předat k podpisu**. Vyjádření lze doplnit i na obrazovce podpisu a ukládá se do podepsaného PDF.

V části **Zakázky** se přepíná mezi **Kalendářem** a **Seznamem**. Tlačítko **Pohled aplikátora** je u kalendáře. Kliknutí na položku v tomto pohledu otevře přímo zakázkový list. Aplikátor se k termínům vrátí tlačítkem **Kalendář** v horní liště.
Na širší obrazovce se kalendář otevře po měsících, na užší po týdnech. Zobrazení lze přepnout. Karta v kalendáři uvádí místo realizace, plochu a typ izolace. Značka **≈** označuje orientační plochu u nabídek v cyklech a m³.

## Samostatná ukázka

`node scripts/standalone.cjs PUR-zakazky-ukazka.html` vytvoří přenositelný soubor. Ukázka se otevře ve formuláři **Zákazník a nabídka** s fiktivním zákazníkem. V realizaci můžete použít **Vyplnit příklad**. Ukázka má vlastní úložiště, nepotřebuje externí knihovny ani účet. Přenesením HTML na jiné zařízení se zadaná data nepřenesou.

`node scripts/standalone.cjs PUR-aplikator.html --applicator` spustí ukázku v kalendáři s jedním připraveným termínem, který otevře list aplikátora. Tato ukázka má vlastní úložiště.

`node scripts/standalone.cjs PUR-kalendar-obchodnik.html --sales-calendar` spustí ukázku v obchodním kalendáři s jednou schválenou zakázkou k naplánování. Po uložení termínu si ho ověříte v **Pohledu aplikátora** stejné ukázky.

## Uložení a omezení

Rozpracovaná kalkulace a seznam nabídek používají localStorage. Zakázky, fotografie a dokumenty jsou v IndexedDB v profilu prohlížeče. Záloha JSON kalkulačky tyto zakázky a přílohy nezahrnuje. Vymazáním dat webu o ně můžete přijít. Ukládejte si PDF také mimo prohlížeč.

Zobrazení pro zákazníka slouží k předvedení a podpisu na obsluhovaném zařízení.

## Kontrola změn

- Po `npm ci` spusťte `npm test` a `python -B -m unittest discover -s tests -p test_mapy_release.py`.
- Pro průchod aplikací navíc zajistěte Playwright s Chromium a pdfjs-dist. Po spuštění místního serveru a vytvoření ukázky spusťte `node tests/orders-browser.cjs http://127.0.0.1:8797/ PUR-zakazky-ukazka.html`. Test používá dočasné profily a zkouší také opětovné otevření bez připojení.

## Chráněný test na Renderu

Po `npm run build` ověříte přihlášení příkazem `node tests/preview-browser.cjs`. Test používá Playwright, Chromium a OpenSSL. Na místním serveru s dočasným certifikátem kontroluje skutečné odeslání formuláře přes HTTPS, otevření zakázek a ukončení relace.

Použijte Node Web Service s příkazy `npm run build` a `npm start`. V prostředí služby vygenerujte náhodnou hodnotu `PUR_TEST_PASSWORD` o délce alespoň 20 znaků. Hodnotu neukládejte do repozitáře. Server očekává adresu služby v `RENDER_EXTERNAL_URL` a poskytuje pouze soubory povolené v sestavení. Kontrolní cesta `/healthz` vrací jen `ok`. Bez nastavení `MAPY_API_KEY` se dojezd zadává ručně.

Přístup je společný pouze pro test. Relace končí po osmi hodinách, restartu služby nebo odhlášení. Na tomto webu se neinstaluje offline kopie. Odhlášení nevymaže místní zakázky ani stažené soubory. Na sdíleném zařízení používejte samostatný profil prohlížeče.

Po zapojení [úložiště Google](../google-storage/README.md) se při uložení termínu a dokončení předání zapíše zakázka do firemní evidence. Oba kalendáře při otevření načtou sdílené výjezdy pro zobrazené období. Při výpadku zůstane místní kopie a zápis lze zopakovat v přílohách zakázky. Pro test používejte smyšlené údaje. Individuální přihlášení a role pracovníků patří do dalšího kroku.
