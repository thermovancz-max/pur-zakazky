# Kontrola mobilního rozložení

Datum: 4. 12. 2026. Výchozí revize: `c71bcb608e5303a230c810cff030b829ecd3875a`.
Opravy jsou součástí release `packages-1-2-v6` ve větvi `feat/packages-1-2`.

## Rozsah a metoda

Kontrola běžící aplikace v prohlížeči Chrome, v samostatném testovacím
rámu se skutečnou šířkou a výškou CSS viewportu. Testovací rám není
součástí aplikace ani nasazených souborů. Rozměry níže nejsou simulací
konkrétního telefonu. Klasický posuvník prohlížeče v některých případech
zabíral 15 px; například při viewportu 390 px měl dokument využitelných
375 px. Měření před a po používají stejné podmínky.

Prohlédnuté části: kalkulace, zákazník a nabídka, cena a odhad práce,
neplatné zadání, nastavení dopravy a Mapy.com, náhled nabídky.

## Potvrzené nálezy a opravy

| Místo a důkaz před opravou | Dopad | Provedená oprava | Priorita | Pracnost | Přínos / náklad |
| --- | --- | --- | --- | --- | --- |
| Při 390 × 844 začínal celý cenový panel přibližně na y = 1155 px; při 320 × 640 na y = 1233 px. | Cena nebyla při zadávání na první obrazovce. | Do šířky 980 px je v horní liště aktuální cena bez DPH a odkaz „Cena a čas“. | Vysoká | Malá | Výborný |
| Úplné chybové hlášení bylo podle struktury stránky až za cenou a prací. | Neplatné zadání nebylo vysvětlené poblíž formuláře. | Jediné společné hlášení je před formulářem. Mobilní cena se při chybě změní na pomlčku a odkaz „Chyba zadání“ vede k hlášení. | Vysoká | Malá | Výborný |
| Aplikace a Zakrytí měly při 320 px šířku pouze 122,5 px; vybraný text Zakrytí byl oříznutý. | Zbytečně špatně čitelné volby. | Do 600 px obě pole využívají celý vlastní řádek; při 320 px mají 255 px. Oprava nepřidává další řádky těchto dvou polí. | Střední | Malá | Výborný |
| Hlavní pole měla výšku 38 px, Dny v ceně a Posádka 36 px, pole nastavení dopravy 34 px. | Menší plocha pro dotyk. | Do 600 px mají základní pole, ovládání práce, dopravy a běžné formulářové položky nastavení výšku 44 px a text 16 px. | Střední | Malá | Dobrý |
| Při 320 × 640 mělo rozbalené nastavení dopravy vnější scrollHeight 656 px proti clientHeight 640 px. Snímek ukazoval dva svislé posuvníky. | Dvojí posouvání okna a jeho obsahu. | Maximální výška dialogu respektuje skutečné horní a dolní odsazení. Posouvá se jen dialog. | Střední | Malá | Dobrý |
| Datum v zákaznickém formuláři mělo při 320 px jen 122,5 px a poslední číslice roku byla uříznutá. | Datum nebylo vidět celé. | Do 400 px dostanou datum i číslo nabídky celý řádek. Při 320 px má datum 255 px. | Střední | Malá | Dobrý |

## Ověření po opravě

- Bez vodorovného přetékání hlavní stránky ve všech 19 ověřených rozměrech:
  320 × 640, 360 × 800, 390 × 844, 430 × 932,
  599 × 800, 600 × 800, 601 × 800, 768 × 1024, 820 × 1180,
  979 × 800, 980 × 800, 981 × 800, 1024 × 768,
  1119 × 800, 1120 × 800, 1121 × 800, 1280 × 800,
  1440 × 900 a 844 × 390.
- Ověřené přechody rozložení kolem 600, 980 a 1120 px. Mobilní cenový
  řádek je do 980 px; nad touto hranicí zůstává původní pravý cenový panel.
- Při 390 × 844 končila přichycená hlavička na y = 122 px. Po kliknutí
  na „Cena a čas“ začínal cenový panel na y ≈ 143 px a získal focus.
  Po kliknutí na „Chyba zadání“ bylo hlášení na y = 134 px a získalo focus.
  Cíle nebyly schované pod hlavičkou.
- Změna testovacího počtu placených dnů z 2 na 3 aktualizovala horní cenu
  i úplný výsledek shodně z 84 600 Kč na 101 400 Kč. Následně byly
  obnoveny 2 dny. Při nulové ploše se cena odstranila a zobrazila se chyba;
  po obnovení platné plochy se cena vrátila.
- Nastavení při 320 × 640: dialog y = 14 px, výška 612 px, vnější
  clientHeight i scrollHeight 640 px. Běžná pole dopravy mají výšku 44 px.
  Datum v zákaznickém formuláři bylo celé čitelné.
- V nízkém zobrazení 844 × 390 není hlavička přichycená. Přechod na
  výsledek jej umístil na y ≈ 14 px. Nastavení i náhled mají výšku 362 px
  a dostupné zavírací tlačítko. Náhled byl ověřen také při 320 × 640.
- Aktualizace přes „Uložit a aktualizovat“ zachovala testovací zadání.
- `npm test`: 149 úspěšných testů, žádná chyba ani vynechaný test.
  Nové testy pokrývají shodu mobilní ceny, chybu a její odstranění,
  chování při samotném upozornění a zachování polí při přepínání záložek.
- `git diff --check` a syntaktická kontrola `js/app.js` prošly.

## Co tato kontrola nepotvrzuje

Neproběhl test na fyzickém telefonu, v iOS Safari, se softwarovou
klávesnicí ani se skutečným výřezem displeje. Nebyl ověřen browser zoom
200 %; změna šířky viewportu není test zoomu. Nebylo provedeno nové živé
volání Mapy.com s uživatelovým klíčem, nativní sdílení ani instalace PWA.
Tabulková pokročilá nastavení sazeb zůstávají hustší než základní formulář.

Úprava mění prezentaci a dostupnost výsledku. Výpočetní jádro, sazby,
logistická pravidla, API tok Mapy.com ani klíče úložiště se nemění.
