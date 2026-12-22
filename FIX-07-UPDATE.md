# PUR Thermovan 2.4.2 — PILOT FIX 07

## Provedené změny

- Detail archivované nabídky otevírá čtyřpanelové poštovní centrum. Starší odkaz `/mail-offers` přesměruje do společného editoru; samostatný formulář pro nabídky se nepoužívá.
- Editor předvyplní příjemce, číslo nabídky v předmětu, text a firemní podpis. Přiloží pouze původní PDF z archivu a nabídne jeho náhled.
- Stav odesílání se eviduje atomicky. Již odeslané nebo nejisté nabídky nelze znovu odeslat ani smazat; smazání je blokováno také u nabídky propojené se zakázkou.
- Text původní poptávky se nepřenáší do zákaznických kontaktů ani do PDF. Archivovaná PDF zůstávají beze změny.
- Zákaznické fakturační údaje jsou viditelné v zákaznické kartě. Opravena také úplnost statického ZIPu pro Mapy.com.

## Skutečné ověření

- 87 Node testovacích souborů spuštěných postupně, v 9 skupinách po nejvýše 10 souborech; každý příkaz používal `--test-concurrency=1 --test-timeout=60000`.
- Node testy: **567/567 prošlo, 0 selhalo, 0 přeskočeno**.
- Python release testy: **2/2 prošly**.
- `npm run build`: úspěšně, PUR Worker obsahuje 38 assetů.
- Kompletní TAP výstupy a výstup Python testů jsou v [FIX-07-TEST-RESULTS.txt](./FIX-07-TEST-RESULTS.txt).

Testování proběhlo offline. Skutečné odeslání přes živý Gmail nebylo provedeno. Nebyl proveden Git push ani nasazení na Render.
