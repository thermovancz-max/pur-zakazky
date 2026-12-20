# PUR kalkulačka · verze 9 a předloha PedroPur

## Původ kontrolní větve

K 20. 12. 2026 odpovídá [zveřejněná verze 9](https://pur-kalkulacka-test-petrikoll.petrikol.chatgpt.site/)
úspěšnému nasazení zdroje Sites `2c2a627e5987aa45fa4fd677ba2367045b21a002`.
Soubor `upstream.json` této verze odkazuje na
[feat/packages-1-2, e1179e8](https://github.com/petrikoll/PURkalkulacka/commit/e1179e81de5daa2088c027e54d1bbb315c64aba8).
Větev `main` byla na `ec6d4ab`. Proti `e1179e8` se v nasazení liší
`js/app.js`, `js/calculator.js`, `js/offers.js` a `sw.js`.
První commit kontrolní větve `b603e64` má všech 24 běhových souborů shodných
s adresářem `dist` verze 9. Testy a dokumentace pocházejí z GitHubu.

Obě dodané kopie `PedroPur_CHPB_Komplet.html` a `PedroPur_CHPB_Komplet (1).html`
mají stejný SHA-256 `1B840654085BB8F9A17B723CB51E5F8072E20FE2D2CCA4B75F6723449EB468EB`.

## Přehled funkcí

| Oblast | Co již uměla verze 9 | Co doplňuje kontrolní větev |
|---|---|---|
| Zadání | m² i cykly, automatická a ruční sazba, tloušťky, vrstvy, ARES, Mapy.com | Přímé zadání m³, výplň dutin s vlastním výkonem. U cyklů a objemu se plocha uvádí jako odhad. |
| Cena | Čtyři cenové strategie a ruční sazba | Přímá volba B2C, Akce, B2B a Rámcová, ruční sazba za m³, vlastní marže pro zakázku a cílová cena |
| Nabídka | Náhled, souhrnný i podrobný rozpis, tisk, sdílení PDF, 14 dní platnosti | Přímé stažení PDF, kopie pro SMS či e-mail, nastavitelná záloha z celkové ceny (výchozí 30 %) a doplatek, zakrytí interního rozhraní pod náhledem |
| Dodavatel | Jeden upravitelný profil | Přepínání PedroPur a CHPB včetně samostatných kontaktů, účtů, log a podmínek. Původní vlastní údaje zůstanou v prvním profilu. Účet CHPB předloha neobsahuje. |
| Zakázky | Automatické ukládání rozpracované nabídky a záloha JSON | Seznam uložených verzí v prohlížeči, otevření včetně původních sazeb, smazání a interní CSV |
| Materiál | ISO, polyol, sudy, spotřeba, cykly, náklady, práce a doprava | Informativní přepočet ceny na čistý m³ a ekvivalent hmotnosti v setech po 470 kg. Objednávání sudů se nemění. |
| Dispečink a ekonomika | Detail v nastavení | Dispečink se spotřebou je pod posádkou, ekonomika s rozpisem nákladů pod cenovou strategií. Zisk zakázky a marže zůstávají interní. |
| Teplo | Tepelný odpor izolace a porovnání tlouštěk | Vedle variant je graf PUR a minerální vaty při stejném odporu, odhad úspory a návratnosti. Zobrazení pro zákazníka skryje interní čísla. |

## Rozdíl na jedné zakázce

Společné zadání tvoří 120 m² šikmé střechy, S500, 250 mm, standardní podmínky,
standardní zakrytí, 40 km tam a DPH 12 %. Každý model používá svůj běžný postup
pro ořez, dokončení a standardní marži. Ve verzi 9 je vybrán rastr s ořezem,
standardní úklid a strategie B. V předloze je rezerva 8 %, úklid 0,88 a B2C Std.

| Výsledek | Zveřejněná verze 9 | HTML PedroPur |
|---|---:|---:|
| Čistý objem | 30 m³ | 30 m³ |
| Spotřeba | 120 × 0,275 × 11 × 1,08 = 392,04 kg | 120 × 0,25 × 12 × 1,08 = 388,80 kg |
| Cykly zaokrouhlené pro přehled | 3 328 při 0,117794486 kg/cyklus | 2 592 při 0,15 kg/cyklus |
| Práce v ceně | 2 dny | 1,5 dne |
| Zpáteční výjezdy | 2 | 2 |
| Zahrnuté náklady | 53 892,18 Kč | 51 469,67 Kč |
| Standardní cílová marže | 38 % | 32 % |
| Cena bez DPH | **87 000 Kč** | **75 691 Kč** po zaokrouhlení zobrazení |
| Cena včetně DPH | 97 440 Kč | 84 774 Kč po zaokrouhlení zobrazení |

Rozdíl zobrazených cen činí **11 309 Kč bez DPH**. Verze 9 zaokrouhlí
automatickou sazbu za m² nahoru na celé koruny a násobí plochou. HTML vypočte
cenu z celkových nákladů a zaokrouhlí výstup. Samotné přepnutí dodavatele
v kontrolní větvi neovlivní žádnou z uvedených hodnot.

### Práce podle normového času v kontrolní větvi

Při stejném zadání kontrolní větev účtuje práci za 120 / 102 dne.
Při sazbě 6 500 Kč za den je to 7 647,06 Kč. Stroj, OOPP a výjezdy
zůstávají na dvou dnech. Náklady činí 48 539,24 Kč a cena 78 360 Kč
bez DPH, tedy 87 763,20 Kč včetně DPH. Rozdíl proti verzi 9 vzniká
pouze započtením nezaokrouhlené pracovní doby do nákladů.

### Kontrola zakázky 100 m² při 400 mm

Pro S500, běžné podmínky, standardní zakrytí, 40 km tam a 12% DPH dává
HTML při marži 32 % cenu **91 600 Kč bez DPH**, náklady 62 288 Kč,
3 456 cyklů a 1,5 placeného dne. Norma OTZ v kalkulačce končí u 350 mm.
Pro toto porovnání byl proto ručně zadán výkon 70 m²/den z předlohy
a vlastní marže 32 %. Původní účtování celých dnů dalo 93 100 Kč bez DPH
při nákladech 63 280,05 Kč. S prací za 100 / 70 dne činí náklady
59 565,76 Kč a cena **87 600 Kč bez DPH**. Odhad přibližně 4 286 cyklů
a dvoudenní rezervace se nemění. Při 400 mm se výkon automaticky nedosazuje.

HTML používá 40 m³ × 1,08 = 43,2 m³ a 12 kg/m³. Ve verzi 9 vychází
po přesahu 25 mm nástřik 42,5 m³, s přídavkem 8 % pak 45,9 m³.
Při 11 kg/m³ to znamená 504,9 kg. Dispečink tyto hodnoty zobrazuje
bez změny cenových pravidel, spotřeby nebo kalibrace stroje.

## K rozhodnutí

1. **Parametry pěn a stroje.** Doporučuji ponechat verzi 9 do potvrzení měřením
   a ceníkem. S500, H200 a H ROOF mají ve verzi 9 spotřebu 11 / 42 / 50 kg/m³,
   v HTML 12 / 48 / 58. Polyol H200 stojí 99,32 proti 172 Kč/kg a H ROOF
   99,32 proti 180 Kč/kg. U H200 je λ 0,023 proti 0,026. Verze 9 při známých
   hustotách počítá cykly z objemu kapalin a 0,1034 l/cyklus. HTML dělí vždy
   hmotnost hodnotou 0,15 kg/cyklus. Při shodných 300 kg S500 je to přibližně
   2 547 proti 2 000 cyklům.
2. **Výkon, doprava a marže.** Doporučuji zachovat normy podle pěny a způsobu
   aplikace, samostatné sazby posádky a nastavitelný limit 100 km.
   Při dvou dnech a 120 km tam počítá verze 9 jeden výjezd a jednu noc,
   HTML dva výjezdy bez noclehu při limitu 150 km. Nad 150 km počítá HTML
   nocleh i pro jednodenní práci. Liší se také koeficienty zakrytí, úklidu,
   pytlování a marže 25 / 38 / 20 / 15 % proti 27 / 32 / 21 / 17 % v pořadí
   konkurenční, standardní, B2B a rámcová. DPH zůstává samostatnou volbou.
3. **Podpora NZÚ.** Model HTML pro U ≤ 0,16 používá 1 200 nebo 1 500 Kč/m²
   s limitem poloviny ceny a odečítá i úvěr jako dotaci. U ceny 100 000 Kč
   a 120 m² by odečetl 50 000 Kč. Tyto částky ani nárok nejsou ověřené.
   Doporučuji odečítat pouze ručně potvrzenou nevratnou podporu. Výpočet
   úspory z předlohy používá výchozí U = 1,4, roční faktor 85 a λ vaty 0,039.
   Odhad nemění prodejní cenu. Volba **Přiložit varianty a odhad úspory**
   ho zahrne do náhledu, tisku a PDF.

## Nové volby v kontrolní větvi

- **Objem (m³)** vyžaduje čistý objem a orientační plochu. Ze 30 m³ na 120 m²
  vychází 250 mm, na 100 m² vychází 300 mm. To mění normu práce.
  Kalkulačka chybějící plochu nedosazuje. Změnou tloušťky se přepočítá plocha
  při zachování účtovaného objemu. U cyklů zůstává účtovaný počet cyklů.
- **Výplň dutin / litá pěna** vyžaduje ručně zadaný výkon v m²/den. Nepřidává
  přesah pro ořez. Spotřebu ovlivňují parametry zvolené pěny a technologický
  přídavek. Před použitím ověřte, že odpovídají konkrétnímu materiálu.
- **Vlastní marže** upraví jen tuto zakázku. Rychlá tlačítka používají sazby
  uložené v kalkulačce a zachovají vybranou DPH.
- **Cílová cena** zahrnuje případný příplatek a zadává se bez DPH.
  Při 65 000 Kč za 120 m² bez příplatku vychází 541,67 Kč/m². Součin je
  65 000,40 Kč. Nabídka proto uvádí dorovnání −0,40 Kč. Toto pravidlo se
  použije pouze při výslovném výběru cílové ceny.

## Rychlá kontrola

- Na kartě **Kalkulace** zvolte **Cykly** a zadejte 2 500. Při výchozím
  nastavení verze 9 včetně 90 km je sazba 31,18 Kč/cyklus, cena 77 950 Kč
  bez DPH a plocha přibližně 90,14 m².
- Na kartě **Zákazník a nabídka** zvolte CHPB, zálohu 30 % a podrobný rozpis.
  V **Náhledu nabídky** stáhněte PDF. Z celkových 87 304 Kč vychází záloha
  26 191,20 Kč a doplatek 61 112,80 Kč. Uložte zakázku do seznamu.
- Přepněte na **Plocha (m²)**, zadejte 123,5 a ruční cenu 612,40 Kč/m².
  Výsledek je 75 631,40 Kč bez DPH a 84 707,17 Kč s DPH.
  Po znovuotevření stejné místní adresy se zachová rozepsané zadání.
  Data na zveřejněné adrese jsou oddělená.
- U **Objemu (m³)** zadejte 30 m³, 120 m² a vlastní sazbu 2 400 Kč/m³.
  Ověřte 72 000 Kč bez DPH a 80 640 Kč při 12 % DPH. Tlačítkem **Pro zákazníka**
  zobrazíte varianty a odhad úspory bez obchodních údajů.
