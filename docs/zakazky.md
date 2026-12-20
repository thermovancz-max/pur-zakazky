# Zakázky v kalkulačce PUR

## Místní kontrola

V hlavní složce spusťte `python -m http.server 8797 --bind 127.0.0.1` a otevřete [kalkulačku](http://127.0.0.1:8797/). Adresu neměňte, každý port má samostatná data. Prohlížeč k výpočtu ceny nepotřebuje Node.js. V místní kopii bez klíče pro Mapy.com zadejte kilometry ručně.

1. V kalkulačce doplňte číslo nabídky, zákazníka a místo realizace. V listu **Zákazník a nabídka** zvolte **Vytvořit smlouvu**. U uložené nabídky použijte **Do smlouvy**.
2. Ověřte cenu a datum přijetí. Potvrzením se zaeviduje přijatá nabídka a její PDF. Sjednané částky zůstanou stejné i po změně sazeb v kalkulačce.
3. Doplňte termín a podmínky, projděte návrh smlouvy a uložte PDF. Text je pracovní návrh k revizi. Uzavření smlouvy potvrďte až po podpisu oběma stranami. Výjezd lze později přesunout, smluvní termín se zachová.
4. V realizaci zapište práci a skutečnou spotřebu PUR nebo URSA. Změny rozsahu uveďte samostatně. Skutečné náklady pro vyhodnocení zadávejte včetně provize bez DPH.
5. Při předání zkontrolujte výsledek, případné výhrady a termín nápravy. Zákazník může na obrazovce zkontrolovat protokol a připojit kreslený podpis. Podepsané PDF lze znovu stáhnout v dokumentech zakázky. Nové předání uchová předchozí verzi.

K zakázkám se vrátíte tlačítkem **Zakázky** v horní liště.

## Samostatná ukázka

`node scripts/standalone.cjs PUR-zakazky-ukazka.html` vytvoří přenositelný soubor s fiktivním zákazníkem. Otevřete jej v Chromu. V realizaci můžete použít **Vyplnit příklad**. Ukázka má vlastní úložiště, nepotřebuje externí knihovny ani účet. Přenesením HTML na jiné zařízení se zadaná data nepřenesou.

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

Po zapojení [úložiště Google](../google-storage/README.md) lze vybranou zakázku uložit do firemní evidence a načíst ji v jiném prohlížeči. Pro test používejte smyšlené údaje. Individuální přihlášení a role pracovníků patří do dalšího kroku.
