# PUR Thermovan — UX 1.1.0

Úprava dodané verze `42f0f82` podle schváleného UX rozboru, 21. 12. 2026.
Přehled změn, migraci a omezení ověření najdete v [00-CO-SE-ZMENILO.md](00-CO-SE-ZMENILO.md).

Kalkulačka zakázek stříkané PUR pěny a foukané izolace URSA. Výpočet, nabídka i PDF
fungují v prohlížeči. Každý koncept má vlastní ID a vlastní sazby. Místní režim
ukládá data v prohlížeči; přihlášená serverová verze s připojenou evidencí navíc
synchronizuje koncepty, firemní nastavení, uložené verze, zakázky a dokumenty. ARES a nové vyhledání trasy přes Mapy.com vyžadují připojení
k internetu.

## Foukaná izolace

V zadání zakázky přepněte na **Foukaná URSA** a doplňte firemní sazby v Kč za pytel a výkon v m³ za den. [Postup a výpočty URSA](docs/URSA.md) popisují obě aplikace i výpočet úspory.

## Kontrolní větev z verze 9

Základem je ověřený obsah nasazené verze 9 z 24 souborů aplikace.
[Porovnání s PedroPur a otevřená rozhodnutí](docs/porovnani-pedropur.md)
uvádí původ kódu, sazby, příklady a postup kontroly.

Rozbalte celý ZIP. Ve Windows ve složce s `index.html` spusťte
`python -m http.server 8780 --bind 127.0.0.1` a otevřete
[místní kalkulačku](http://127.0.0.1:8780/). Při dalším spuštění použijte
stejnou adresu, port a profil prohlížeče, aby byla dostupná uložená data.

## Spuštění a nasazení

Pro aplikaci není potřeba Node ani sestavení. Publikujte obsah repozitáře
jako statický web, včetně `js/`, `styles.css`, `workspace.css`, `client.css`, `offer.css`, ikon, `public/pdf/`
a `public/mapy/` s logem Mapy.com.
PDF loader podporuje také dřívější umístění souborů pod `pdf/`.
Service worker vyžaduje HTTPS nebo localhost.

Pro lokální spuštění lze použít:

```sh
python3 -m http.server 8000
```

Potom otevřete `http://localhost:8000`. Offline režim je dostupný po úspěšném
uložení souborů aplikace do mezipaměti. Novou verzi aplikace potvrdíte tlačítkem
**Uložit a aktualizovat**. Pokud při instalaci chyběla PDF knihovna, úspěšné
online otevření PDF ji doplní do mezipaměti.

Při vydání další verze změňte `RELEASE` v `sw.js`. Současná aplikace načítá
`offer-model-pdf.js`. Pro stále otevřené karty předchozí verze ponechte
v adresáři PDF také původní `offer-pdf.js`. Soubor `sw.js` musí být dostupný bez
dlouhodobé HTTP cache podle pravidla v `_headers`. HTML, JS a CSS se instalují
do jedné verzované cache, aby se offline nemíchaly různé verze.

## Práce s nabídkou

Na širší obrazovce je pracovní plocha rozdělená do dvou sloupců. Vlevo jsou
záložky **Kalkulace**, **Zákazník a nabídka** a **Varianty a úspora**.
Po otevření je aktivní první **Kalkulace**. Vpravo zůstává panel s cenou,
cenovou strategií, DPH a náhledem nabídky. Společný pás **Práce a posádka**
je na listech **Kalkulace** a **Varianty a úspora**. V **Kalkulaci** přímo navazuje na **Dopravu a nocleh**.
Pole **Dny v ceně** a **Posádka (os.)** jsou přímo u odhadu práce.

V **Kalkulaci** je pod posádkou **Dispečink** a pod cenovou strategií
**Ekonomika zakázky**. Oba interní přehledy se při
změně zadání přepočítají. V režimu **Pro zákazníka**, v náhledu, tisku,
PDF ani zkopírovaném textu se nezobrazují.

- **Ekonomika zakázky** ukazuje jednotkové ceny bez DPH včetně případného
  příplatku a dorovnání. Vpravo v nabídce zůstává základní sazba samostatně.
  **Zisk zakázky (marže)** je odhad z ceny bez DPH po odečtení zahrnutých nákladů a provize. Režie se započítá jen v zadané výši.
  Podrobnosti jsou v části **Rozpis nákladů**.
- **Dispečink** rozlišuje zadané a odhadnuté cykly Graco. Ukazuje také spotřebu
  ISO a polyolu, ekvivalent setů po 470 kg, dny v ceně a nocleh. V části
  **Objem a spotřeba** najdete čistý objem, přesah pro ořez, nástřik a procesní
  přídavek. Například při 120 m² a 250 mm je čistý objem 30 m³. S přesahem 25 mm
  je objem nástřiku 33 m³ a s přídavkem 8 % vychází 35,64 m³.

Na telefonu a užších obrazovkách je v hlavičce průběžně aktualizovaná
**Cena bez DPH**. Odkaz **Cena a čas** vás přesune přímo k panelu s výslednou
cenou a odhadem práce. Na listu **Zákazník a nabídka** vede odkaz **Nabídka**
přímo k ceně a náhledu. Při chybě výpočtu se místo ceny zobrazí **—** a odkaz
**Chyba zadání** vede k úplnému chybovému hlášení před formulářem.
Na telefonu mají pole **Aplikace** a **Zakrytí** každé vlastní řádek a
základní pole větší plochu pro dotyk. Záložky a výpočty fungují stejně
ve všech rozloženích.

1. V záložce **Kalkulace** zadejte plochu nebo počet cyklů a výchozí tloušťku.
   U **Objemu (m³)** vyplňte čistý objem a orientační plochu. Tloušťka se dopočítá.
   Při výplni dutin doplňte ověřený výkon v m²/den. V panelu ceny zvolte
   cenovou strategii a režim DPH.
2. Zadejte **Místo realizace**. S dostupným klíčem Mapy.com se hledání spustí
   automaticky po dopsání alespoň tří znaků. Jediné přesně odpovídající
   město se načte bez dalšího kliknutí; při nejasném cíli klikněte jednou
   na správné místo a trasa se rovnou spočítá. Vzdálenost lze také zadat
   ručně do pole **Km tam**. Tlačítko **Spočítat dojezd** umožňuje výpočet
   spustit okamžitě nebo zopakovat.
3. V panelu **Práce a posádka** zkontrolujte normový čas a dny v ceně;
   v části **Doprava a nocleh** přehled výjezdů, kilometrů a nocí.
4. V záložce **Varianty a úspora** lze změnit hlavní variantu. Čtyři
   tloušťky odpovídají výchozí tloušťce −40, +0, +40 a +80 mm. Nedostupná
   varianta uvádí důvod, například chybějící ruční výkon mimo rozsah normy.
   Vedle variant je porovnání s minerální vatou a odhad úspory. Zadejte cenu
   tepla za kWh a případnou potvrzenou dotaci. Vysvětlení najdete v lištách
   **Jak číst porovnání**, **Jak se odhad počítá** a **Jak se počítá cena a čas**.
   Tlačítko **Pro zákazníka** skryje interní údaje včetně vysvětlení marže a času posádky.
   Pokud prohlížeč umožňuje ukládání dat relace, zůstane zákaznický režim v téže kartě
   aktivní i po obnovení stránky. V části **Rozměry a typ izolace**
   lze zadat plochu a tloušťku, cykly nebo objem, vybrat pěnu a konstrukci.
   Na počítači jsou pod cenou **Aplikace a podmínky na stavbě**, na menší obrazovce
   se rozbalí u rozměrů. Zadáním nové tloušťky se zruší předchozí posun varianty.
   **Zpět do firmy** vrátí původní záložku a zachová změny v rozpracované nabídce.
   Režim slouží ke společnému zadávání na vašem zařízení. Zákazníkovi posílejte pouze nabídku.
   Přepínač **Ročně / Měsíčně** ukazuje roční odhad nebo jeho dvanáctinu.
   Skutečná spotřeba v jednotlivých měsících se liší. Přepnutí nemění návratnost ani cenu.
   Volba **Stáhnout nabídku v PDF** používá stejné údaje jako náhled.
   Pokud má vybraný dodavatel e-mail, **Připravit poptávku** otevře v poštovní
   aplikaci návrh zprávy s parametry izolace. Zprávu odešle až uživatel.
5. Na kartě **Zákazník a nabídka** vyberte dodavatele, rozpis a případné
   alternativy. Volba **Přiložit varianty a odhad úspory** do náhledu, tisku i PDF
   přidá porovnání tlouštěk, roční odhad úspory tepla a graf pro stejný tepelný odpor.
   Pokud cenu tepla nevyplníte, uvidíte úsporu v kWh. Při zadané ceně tepla
   se zobrazí také odhad v Kč. Návratnost vychází z celkové ceny po odečtení
   platné potvrzené dotace. Odhady nemění cenu zakázky.
   Po zaškrtnutí **Uvést zálohu** můžete výchozích 30 % změnit.
   Hned uvidíte částku zálohy i doplatku. Nastavení dodavatele, účtu, loga a podmínek
   platí pro zvolený profil. Sazby jsou společné a DPH vybíráte pro zakázku.
6. **Náhled nabídky** umožňuje stáhnout PDF, tisknout a kopírovat text
   pro SMS nebo e-mail. Pro **Sdílet** doplňte zákazníka a místo realizace.
7. **Uložit verzi nabídky** vytvoří neměnnou verzi včetně původních sazeb,
   označení verze V01, V02… a PDF. Nová nabídka má automatické číslo N0001, N0002…;
   nová verze si jej ponechá. Pro vydání je nutný zákazník a místo realizace;
   neúplný koncept se průběžně ukládá. **Vytvořit novou verzi** zachová ceny
   podkladu. **Přepočítat podle aktuálních sazeb** je samostatná akce
   s porovnáním částek. **Duplikovat pro nového zákazníka** založí jinou sérii
   a vyčistí zákaznickou identifikaci; přidělí nové číslo nabídky. CSV obsahuje interní částky. **Úplná záloha JSON** z Nastavení obsahuje
   všechny koncepty, nastavení, vydané nabídky, zakázky a jejich původní PDF i přílohy.
   Obnova připraví novou místní kopii a původní data zachová; obnovená kopie se sama neodesílá do firmy.

Podrobnosti se otevírají podle potřeby: **Detail trasy a ruční úpravy**
obsahuje celou trasu a výjimky dopravy; **Jak se počítá cena a čas** vysvětluje
výsledky. Upozornění na chybu nebo omezený příjezd zůstávají viditelná
i při zavřeném detailu trasy.

**Nová nabídka** uloží dosavadní koncept a založí nový s vlastním ID, prázdnou
identifikací, aktuálním datem a současnými firemními sazbami. Technické zadání
vrátí na výchozí hodnoty. Předchozí rozpracované zákazníky najdete v Nabídkách
nebo přes Rozpracované nabídky. Aktivní koncept se pamatuje na tomto zařízení;
práce kolegy na jiném konceptu jej nepřepne.

Logo (PNG/JPEG do 1 MB), dodavatel a obchodní podmínky se nastavují v Nastavení.
Úplná záloha zahrnuje i firemní záznamy dosud neotevřené na tomto zařízení.
Při rozdílech mezi místní a firemní verzí nabídne obnova dvě samostatné kopie.
V Nastavení je možné přepnout mezi původními a obnovenými daty. Chybějící příloha
nebo změna dat během exportu zálohu zastaví; starší nabídky bez uloženého originálu PDF
jsou výslovně uvedeny v souhrnu. Starý export jediného konceptu lze dál importovat.
Limity: 256 MiB JSON, 160 MiB příloh, 12 MiB jednotlivý soubor. Přihlašovací údaje
a klíč Mapy.com se nepřenášejí. Podrobnosti jsou v [00-CO-SE-ZMENILO.md](00-CO-SE-ZMENILO.md).
Serverový režim s firemní evidencí je popsaný v [docs/zakazky.md](docs/zakazky.md)
a [google-storage/README.md](google-storage/README.md). Lokální HTML se k němu
samo nepřipojuje. Adresa, port a profil prohlížeče určují přístup k místním datům.

## Odhad realizace

V panelu **Práce a posádka** je přehled realizace pro aktuálně
vybranou tloušťku:

- **Normový čas** platí pro celou posádku. Plochu vydělíme upraveným denním
  výkonem a výsledek převedeme na hodiny podle délky pracovního dne.
- **Práce posádky** stojí tolik, kolik činí nezaokrouhlený normový čas
  v hodinách krát hodinová sazba. Tu získáme dělením denní sazby délkou dne.
  Výpočet přímo používá poměr plochy a výkonu krát denní sazbu. Změna délky
  dne tedy při stejném denním výkonu a denní sazbě sama o sobě cenu nemění.
- **Rezervace posádky** zaokrouhlí normovou dobu nahoru na celé dny.
- **Dny v ceně** určují stroj a OOPP, při automatické dopravě i výjezdy
  nebo noclehy. Vymazání pole obnoví automatické použití rezervace. Při
  zadání méně dnů, než vyžaduje norma, se zobrazí upozornění.
- **Posádka (os.)** určuje počet pracovníků na zakázce.

Pro výchozích 120 m² a 250 mm S500 vychází při výkonu 85,9248 m²/den
asi 11,17 hodiny práce po 812,50 Kč/h. Náklad na práci je 9 077,71 Kč,
stroj a OOPP se počítají za dva dny. Přesné částky ukazuje **Rozpis nákladů**.

Při normě OTZ ovlivňují podmínky, zakrytí a dokončení cenu práce i uvnitř
jednoho dne. Ručně zadaný výkon a výkon při lití už mají tyto vlivy zahrnovat.
U ruční nebo cílové ceny se změna nákladů projeví v zisku a marži.
V náhledu a PDF zůstávají interní časy a náklady skryté.

Rozpracované nabídky se po aktualizaci přepočítají podle času. Starší verze
ze seznamu zakázek nebo ze zálohy JSON si ponechají původní celé dny.
V části **Práce a posádka** je můžete tlačítkem **Přepočítat podle času**
převést na nový výpočet. Původní uložená verze zůstane v seznamu beze změny.

### Jeden pracovník

Zadejte **1** do pole **Posádka (os.)**. Při použití normy OTZ se vezme 60 %
výkonu dvojice po započtení podmínek, zakrytí a dokončení. Výkon 67,626 m²/den
se tak změní na 40,5756 m²/den. Pro 120 m² a desetihodinový den vychází
29,6 hodiny a rezervace tří dnů. Ruční výkon a výkon při lití se zadávají
pro skutečnou posádku a dál se nekrátí.

V **Nastavení → Jeden pracovník** vyplňte zvlášť **Práci** a **OOPP** v Kč/den.
Přímo k nim vede tlačítko **Doplnit sazby**. Obě pole jsou na začátku prázdná.
Než sazby zadáte, kalkulačka ukazuje čas, dojezd, úsporu a porovnání variant
podle času. Cena, návratnost a PDF počkají na obě částky. Výslovná nula je
platná částka. Sazby se ukládají do prohlížeče i pro další nabídky.

Stroj se účtuje v plné denní sazbě. Uložení sazeb pro jednoho nezmění sazby
dvojice. Starší nabídky pro jednoho s vlastním výkonem si při načtení ponechají
původní sazby práce a OOPP.

## Doprava a nocleh

Výchozí místo je **Jeseník jako město**. V **Nastavení → Doprava a Mapy.com**
lze změnit výchozí město i **Limit pro nocleh (km)**, jehož výchozí hodnota
je **100 km jedním směrem**. Rozhodnutí vychází z nezaokrouhlené vzdálenosti,
nikoli z jejího zkráceného zobrazení.

Automatika používá počet **Dnů v ceně**:

| Vzdálenost jedním směrem | Zpáteční výjezdy | Počet nocí |
| --- | --- | --- |
| Do limitu včetně | Jeden výjezd každý pracovní den | 0 |
| Nad limitem | Jeden výjezd za celou zakázku | `max(0, dny − 1)` |

Každý zpáteční výjezd představuje dvojnásobek vzdálenosti jedním směrem.
Nad limitem tedy zůstává započtená cesta na zakázku a zpět a přidá se
ubytování mezi pracovními dny. Jednodenní zakázka nemá nocleh ani nad
limitem. Ubytování respektuje nastavenou sazbu za noc a volbu **Osoba**
nebo **Posádka**. Stravné se nadále řídí samostatně zadanými dny se stravným.

V části **Doprava a nocleh** je vidět režim dopravy, počet výjezdů, celkové
kilometry a noci. Rozbalení **Detail trasy a ruční úpravy** nabízí ruční
výjimku s vlastním počtem výjezdů a nocí a nastavení dnů se stravným.
Nové nabídky používají automatiku. Dříve uložené nabídky,
které režim dopravy ještě neměly, zachovají ruční výjezdy a noci, aby se
samotným otevřením nezměnila jejich cena. Tlačítko **Použít automatické
pravidlo** je převede na nový výpočet.

Výchozí příklad 120 m², 250 mm S500 a ručně zadaných 90 km tam používá
2 pracovní dny, 2 zpáteční výjezdy, celkem 360 km a žádný nocleh. Při
výchozích sazbách a strategii je cena **85 200 Kč bez DPH**, při 12% DPH
**95 424 Kč celkem**. Předvyplněných 90 km je ruční hodnota, nikoli
výsledek vyhledání v Mapy.com.

## Nastavení Mapy.com

### Web na Sites se společným klíčem

Pro zveřejněnou kalkulačku je klíč uložený jako tajná proměnná
`MAPY_API_KEY` v prostředí Sites. Bez přihlášení lze vyhledat českou adresu
a spočítat automobilovou trasu. Kalkulačka odešle na server jen zadání
potřebné pro danou operaci. Vyhledání vyžaduje internet. Místní koncepty
a archiv zůstávají v prohlížeči.

Pro obnovu vydání použijte `node sites/build.mjs . dist/server/index.js`
a stejný projekt Sites s manifestem pro Worker. Sestavení přibalí
pouze vyjmenované veřejné soubory. Hodnotu klíče načítá Worker až za běhu.
Při výměně klíče je potřeba aktualizovat tajnou proměnnou a provést nové nasazení.
Server omezuje počet požadavků v každé instanci. Anonymní požadavky dál
čerpají společnou kvótu Mapy.com.

### Samostatný statický web s veřejným klíčem

Tento postup je určen pouze pro zvláštní veřejný klíč omezený u poskytovatele.
Pro stávající projekt se sdíleným serverovým klíčem použijte postup pro Sites výše.

1. V [účtu Mapy.com](https://developer.mapy.com/account/) vyberte pro PUR
   samostatný webový klíč ve [společném projektu souvisejících aplikací](https://developer.mapy.com/cs/portal-muj-ucet/projekty-a-api-klice/).
   Spotřeba jednotlivých klíčů se v tomto projektu sčítá.
   V [zabezpečení nového klíče](https://developer.mapy.com/cs/portal-muj-ucet/zabezpeceni-api-klice/)
   povolte jen služby **Geocoding** a **Routing** a omezte **HTTP referery** na
   přesnou doménu webu. Pro testovací web je to `pur-kalkulacka-test-petrikoll.petrikol.chatgpt.site`.
   Zadejte ji bez protokolu, cesty a hvězdiček. Změny na straně Mapy.com mohou trvat asi 15 minut.
2. V rozbalených zdrojích spusťte `python pripravit_mapy.py` (Python 3 s Tk).
   Zkontrolujte doménu a vložte vyhrazený webový klíč. Uložte nový ZIP
   **mimo repozitář**. Průvodce nic nezveřejňuje, klíč vloží pouze do
   `js/mapy-config.js` ve webovém ZIPu. Zdrojová verze má prázdnou konfiguraci.
3. Pro nasazení na schválenou doménu použijte obsah webového ZIPu.
   Aplikace načte klíč sama. Při výměně klíče připravte nový balíček.
   Každý balíček dostane vlastní verzi PWA, kterou pracovníci na zařízení
   potvrdí přes **Uložit a aktualizovat**.

Klíč v balíčku je **veřejný** a je dostupný i v mezipaměti nainstalované PWA.
Omezení v účtu Mapy.com je nezbytné. Kontrola domény v kalkulačce pouze brání
nechtěnému použití na kopii webu. Pro místní test lze připravit zvláštní
balíček pro `127.0.0.1:8770` se samostatným testovacím klíčem. Běžné domény
používají HTTPS, místní `127.0.0.1` a `localhost` používají HTTP.

### Volitelný vlastní klíč

V **Nastavení → Doprava a Mapy.com** lze použít i jiný klíč vydaný správcem projektu.
Má přednost před společným a zůstává v tomto prohlížeči pod klíčem
`pur-kalkulacka-mapy-key-v1`. Tlačítko **Odebrat klíč** vrátí aplikaci
ke společnému klíči, pokud je pro tuto doménu připravený. Klíče se
nepřidávají do zakázek, zálohy JSON, CSV ani PDF. Ruční zadání kilometrů
je dostupné i bez klíče.

Geocoding převádí zadaná místa na souřadnice, Routing počítá silniční
trasu pro automobil. Automatické hledání začíná 650 ms po poslední změně
adresy, pokud má alespoň tři znaky. Enter nebo opuštění pole spustí čekající
hledání hned; probíhající požadavek se neduplikuje. Po chybě lze pokus
vědomě zopakovat tlačítkem **Spočítat dojezd**.

Jediné přesně odpovídající město se vybere automaticky i tehdy, když
výsledky obsahují také jeho části nebo ulice. Pokud je cíl nejednoznačný,
zobrazí se nejvýše pět míst a jeden klik na správné místo rovnou spustí
výpočet trasy. Jednoznačně nalezený výchozí Jeseník se znovu nepotvrzuje.
Jiná nebo nejednoznačná výchozí obec vyžaduje výslovný výběr. Celé nalezené
výchozí a cílové místo je uvedené v **Detailu trasy a ručních úpravách**.

Změna místa realizace zneplatní původní kilometry a spustí nové hledání;
změna výchozího města zneplatní původní trasu z Mapy.com. Ručně zadané km
mají přednost před opožděnou odpovědí API. Výpadek API se nenahrazuje
odhadem vzdušné vzdálenosti. Při neúspěšném opětovném načtení stejné trasy
se obnoví poslední platný výsledek a zobrazí se upozornění. Bez internetu
lze použít uložený platný výsledek pro stejná místa nebo ruční zadání
kilometrů; nové vyhledání připojení vyžaduje.

Oficiální dokumentace:
[Routing API](https://developer.mapy.com/rest-api-mapy-cz/function/routing/)
a [zabezpečení API klíče](https://developer.mapy.com/cs/portal-muj-ucet/zabezpeceni-api-klice/).

## Cenová pravidla

- Výrobní parametry, normy, procesní přídavek a nominální sazby navazují na
  původní kalkulačku. Nejsou nově převzaté ze srovnávaných Excelů.
- Automatická základní cena za m² je
  `ceil(náklady / (1 − cílová marže − procentní provize) / plocha)`.
- V cyklech vstupuje do výpočtu ceny zadaný počet cyklů a sazba za cyklus.
  Automatická sazba se zaokrouhluje nahoru na haléře. Odhad plochy z počtu
  cyklů na 1 m² slouží k výpočtu materiálu a času.
- U m³ se zachovává čistý objem i při změně varianty. Přepočítá se odhad
  plochy. Automatická sazba za m³ se zaokrouhluje nahoru na haléře.
- Ruční sazby v Kč/m², Kč/cyklus a Kč/m³ se ukládají odděleně. Základní cena
  vychází ze zobrazené sazby zaokrouhlené na haléře bez DPH a příplatku.
- Cenu vyberete jednou sadou tlačítek. **B2C** (dříve B – Standardní),
  **Akce** (dříve A – Konkurenční), **B2B** a **Rámcová** zachovávají nastavené
  marže i režim DPH. Pod **Upravit cenu** jsou **Ruční cena**, **Vlastní marže**
  a **Cílová cena**. Vlastní marže platí pouze pro právě otevřenou zakázku.
- Příplatek za nepřipravenost se přičte samostatně. Výjimkou je **Cílová cena**,
  která určuje konečnou částku bez DPH včetně příplatku. Nabídka uvádí příplatek
  i případné dorovnání po zaokrouhlení sazby na haléře zvlášť.
- Cena plochy, příplatek, procentní provize a DPH se vyjadřují v celých haléřích.
  Mezní desetinné součiny se zaokrouhlují z desetinných operandů, bez tolerance,
  která by mohla změnit částku těsně pod půlhaléřem.
- Marže vyjadřuje podíl odhadovaného zisku zakázky na konečné ceně bez DPH.
- Prázdný potřebný koeficient fólie/pásky je chyba. Výslovně zadaná nula je
  platná. Ruční množství nepotřebuje koeficient automatického množství.
- Ruční cena a ruční výkon jsou společné pro všechny porovnávané tloušťky;
  automatická cena se u jednotlivých tlouštěk znovu vypočítá z nákladů.

Podrobná nabídka v m² mimo režim cílové ceny rozděluje základní **prodejní** cenu mezi izolaci
a aplikaci, přípravu a dokončení, dopravu a případné další sjednané položky.
Poměr vychází z příslušných nákladových skupin; haléřový zbytek se rozdělí
metodou největšího zbytku. Nákladové částky, provize ani marže se zákazníkovi
neexportují. Souhrnný a podrobný rozpis proto mají stejný konečný součet.
U cyklů, m³ a cílové ceny zůstává položka s množstvím a jednotkovou cenou.
Podrobný rozpis doplňuje popis činností. Záloha se počítá z celkové ceny
včetně případné DPH. Lze zadat 0,01 až 100 % na dvě desetinná místa.
Záloha se zaokrouhlí na haléře a doplatek je rozdíl do celkové ceny.
Procento se ukládá s nabídkou. Starší nabídky se zaškrtnutou zálohou
zachovávají původních 30 %.

R v porovnání znamená tepelný odpor samotné izolace, nikoli celé konstrukce.
Placené dny z interní kalkulace nejsou slibem termínu realizace; nabídka uvádí
termín dle dohody. Přesnou skladbu a podmínky je třeba sjednat pro zakázku.

## Uložená data a migrace

Verze UX 1.1.0 převádí původní jediný koncept do seznamu samostatných konceptů.
Původní místní záznam před převodem zálohuje, původní vzdálený `draft` ponechá
a jednorázově z něj vytvoří `draft:legacy-shared`. Aktuální výběr na zařízení
se nesynchronizuje. Vydané verze a uložené PDF se při migraci nepřepočítávají.
U společného provozu je nutné aktualizovat také `google-storage/Code.gs`;
přesné pořadí a chování při souběhu popisuje [návod k vydání](00-CO-SE-ZMENILO.md).

Sdílený režim rezervuje čísla N0001, N0002… centrálně podle série nabídky.
Další verze i opakovaný požadavek po výpadku dostanou stejné číslo; smazání
jej neuvolní. Historická a ruční čísla zůstávají zachovaná, kolize jiné série
zablokuje zápis s konkrétní chybou. Rezervace používá stávající server a
soukromý sešit Google pod zámkem Apps Scriptu, bez dalších služeb.
Místní režim nadále používá svůj lokální čítač.

**Před aktualizací klienta a serveru aktualizujte také stávající implementaci
Apps Scriptu dodaným `google-storage/Code.gs` a vydejte její Novou verzi.**
Adresa `/exec` a datový sešit se zachovávají. Starší skript společnou rezervaci
nepodporuje, takže nový klient bez jeho aktualizace nemůže potvrdit číslo pro
vydání nabídky. Příprava tohoto balíčku žádné nasazení neprovádí. Podrobnosti
jsou v [návodu k soukromému úložišti](google-storage/README.md#centrální-čísla-nabídek).

Starý klíč `pur-kalkulacka-v4-html-1` se při prvním spuštění načte a doplní
o nová pole. Zadané nuly a prázdné koeficienty se nezaměňují. Původní klíč
se nemaže. Nové nastavení a zakázka mají oddělené, verzované záznamy.
Poškozený záznam nebo záznam z novější verze zůstane chráněný a zdravá část
se načte. Původní data lze výslovně nahradit obnovením zálohy nebo výchozích
hodnot v Nastavení. Pokud stejnou nabídku mezitím uložila jiná karta, stáhněte
si místní úpravy jako zálohu a použijte **Načíst uložené údaje**. Do té doby
můžete s místními údaji dál vytvářet a exportovat nabídku.

Náhled vytváří neměnný model nabídky. Tisk a PDF z náhledu používají tento
model. Nativní Ctrl+P mimo náhled vytvoří dokument z aktuálního zadání.
Je-li zadání neplatné, vytiskne se chybové sdělení namísto staré ceny.

## Navazující opravy pracovního toku

Tlačítko **Smlouva** otevře rovnou přípravu smlouvy. Návrh má upravitelné
údaje a úplný náhled na jedné kartě. Smlouva uchovává přijatou verzi nabídky
včetně označení V01 a identifikátoru; pozdější V02 tento podklad nezmění.
Po změně údajů vůči přiloženému podepsanému PDF je při uzavření nutné
výslovně porovnat kartu s originálem. Záznam této kontroly zůstává v historii.

Konfliktní firemní číslo lze vyřešit přímo v nevydaném konceptu. Obnova
zálohy zachová nejvyšší známé číslo i při preferenci firemních smazání a
odmítne vadné textové hodnoty ještě před aktivací kopie. Neaktivní obnovené
kopie lze v Nastavení odstranit; aktuální kopie a původní data jsou chráněné.
Mazání používá Web Locks a při selhání dovolí opakovat nedokončenou operaci.

Vyplněný e-mail se před vydáním základně validuje, prázdný je dál nepovinný.
Při odchodu s místními neuloženými údaji, vybraným dosud neuloženým souborem
nebo rozepsaným podpisem se uplatní upozornění prohlížeče. Vzdálená fronta
již místně uložených změn ho sama nevyvolá.

## Struktura a testy

| Soubor | Odpovědnost |
| --- | --- |
| `js/calculator.js` | Výchozí parametry, výpočet, cenové strategie, čtyři tloušťky |
| `js/storage.js` | Migrace, samostatné koncepty, neměnné verze, firemní nastavení a JSON záloha |
| `js/backup.js` | Úplný export obou zdrojů, ověření souborů a obnova oddělených místních kopií |
| `js/workspace-sync.js` | Synchronizace po ID konceptu, konflikty, neměnná PDF a místní výběr |
| `js/offer-numbers.js` | Potvrzení společného čísla série na serveru a bezpečné opakování rezervace |
| `js/orders.js` | Nabídky, smlouva, kalendář, realizace a potvrzení rozsahu, předání |
| `js/maps.js` | Klient Mapy.com Geocoding a Routing API, validace odpovědí |
| `js/routing.js` | Automatické hledání trasy, výběr místa jedním kliknutím, ruční kilometry a oddělené uložení API klíče |
| `js/offers.js` | Společný zákaznický model, HTML a definice PDF |
| `offer.css` | Vzhled nabídky v náhledu a při tisku z prohlížeče |
| `js/app.js` | Záložky, formuláře, ARES, náhled, tisk, sdílení a aktualizace |
| `sw.js` | Verzovaná offline cache |
| `public/mapy/logo.svg` | Lokální logo pro označení služby Mapy.com |
| `public/pdf/` | Lokální pdfmake, fonty a adaptéry pro současnou a předchozí verzi |

Node 20+ slouží jen pro vývojové ověření:

```sh
npm ci --ignore-scripts
npm test
```

`npm test` zahrnuje také Google Apps Script s lokální náhradou služeb Google.
Kontrolu úplnosti webového ZIPu pro Mapy.com spusťte navíc pomocí
`npm run test:release` (vyžaduje Python 3). Tato kontrola vytvoří skutečný
balíček a ověří přítomnost souborů odkazovaných aplikací.

Pro samostatný test prohlížeče spusťte místní server na portu 8769. Test
vyžaduje vývojové balíčky `playwright` a `pdfjs-dist` a Chromium.
Níže jsou závislosti pro samostatné browserové scénáře. Jejich živý běh
není součástí závěrečné kontroly z 21. 12. 2026; její skutečný rozsah je
v `docs/OVERENI-UX-1.1.0.md`.

```sh
npm install --no-save --package-lock=false playwright@1.62.1 pdfjs-dist@5.6.205
npx playwright install chromium
node tests/browser.cjs http://127.0.0.1:8769/
```

Test používá dočasné profily. Kontroluje všechny tři režimy po restartu bez sítě,
text stažených a vytištěných PDF, CSV, zobrazení pro zákazníka, cílovou cenu
i znovuotevření uložené verze.
Umístění kontrolních souborů vypíše při spuštění.

Testy pokrývají výpočty, zaokrouhlení a varianty, migraci a zachování dat,
model nabídky a PDF, DOM události formuláře a tisk/sdílení, dopravu a noclehy
na hranici limitu i instalaci a obnovu offline cache. Mapy klient, ovládání
trasy a logo jsou součástí společné cache aplikace; service worker
nepřebírá ani neukládá požadavky na API Mapy.com. Linkedom je pouze
vývojová závislost; aplikace jej nenačítá.

Automatické testy integrace Mapy.com používají odpovědi podle oficiální
dokumentace a testovací fixtures, nikoli skutečný uživatelský klíč.
Pokrývají časování automatického hledání, ochranu proti duplicitním
požadavkům, výběr města a kandidátů, odmítnutý klíč, chyby API, opožděné
odpovědi i zachování uložené trasy při neúspěšném opakování. Po nastavení
vlastního klíče ověřte konkrétní trasu z Jeseníku do místa realizace
a správně nalezené adresy.

DOM testy nenahrazují ověření nativního sdílení a instalace PWA na konkrétním
telefonu. Před produkčním nasazením ověřte Náhled → Tisk/Sdílet, offline
otevření a aktualizaci na cílových zařízeních.
