# Tools

Offline helper scripts. None of this runs in the browser or ships to users —
it only generates assets that get committed.

## World tile pyramid + globe (the fast path)

`make-tiles.mjs` bakes the hand-drawn world into a Web-Mercator raster
pyramid (512 px WebP tiles, z0–7) packed as a single `tiles/world.pmtiles`
archive. Each region is warped as ONE rubber sheet: a fixed grid over the
region canvas, deformed by a Moving Least Squares field shared by every
country, so the jigsaw the maps were drawn as stays glued (no cracks or
overlaps between neighbours) and geometry is identical at every zoom level
(deeper tiles are just sharper — shapes never morph).

Every country pins the warp with five control points ON its artwork's
opaque mass (centroid + principal axes — never the empty quad corners, which
overlap neighbours and used to fold the field around interlocking shapes
like Peru/Ecuador/Chile). `--geo 0..1` blends the pin targets between the
region's least-squares affine (0 = the hand-drawn composition exactly) and
the moment-transport affine onto the true projected polygon (1 = right
place, size and tilt). Default 1. Isolated island nations drawn far larger
than life (Pacific/Caribbean micro-states, Maldiverna …) are detected
automatically and always keep the composition placement ("badges").

The sheets render per pixel (inverse-bilinear per warp cell — exact
coverage, so no hairline mesh seams). The shape-locked countries
(Ryssland/Kanada/USA, drawn clipped to their true Natural Earth polygons)
render FIRST and the region sheets composite on top, so every neighbour's
drawn contour stays complete; where a neighbour's art falls short of the
locked true border, the gap fills with the locked country's colour-extended
underlay instead (white southern Russia runs seamlessly to China's edge).

`--borders FILE` exports the visible country boundaries (per-pixel
ownership cracks at z6, chained + simplified) as GeoJSON lines; adding
`--regions FILE` also chains them into closed per-country polygons — each
country's actually painted area, with a stable feature id — which is what
makes the countries clickable in the map app. Rebuild both whenever the
tiles change:

```bash
node make-tiles.mjs --outline 0 --borders assets/art-borders.json \
                    --regions assets/art-regions.json \
                    --markers assets/art-markers.json
python3 postprocess-art-data.py   # OBS: alltid efteråt!
```

⚠️ Alla TRE filerna måste genereras i samma körning. Ländernas `gid` är
löpnummer över regionerna, så bara att ta bort ett land ur en
region-config förskjuter numren för alla länder efter det. Regenererar
man art-regions utan art-markers pekar klickprickarna på fel länder
(det hände på riktigt när Papua Nya Guinea togs bort ur Asien: 88 länder
fick fel prick).

`--borders`/`--regions` kör BARA ownership-passet på z6 och skriver inga
rutor — själva tilebakningen är en separat körning. Rutorna tar ~20–40 min
och den native-rastraren kan segfaulta när cachen fylls, så bakningen körs
med `--save DIR` (återupptagbar: redan skrivna rutor hoppas över) och
upprepas tills den går igenom, innan arkivet packas:

```bash
until node --max-old-space-size=12288 make-tiles.mjs --maxzoom 7 \
        --outline 0 --save tiles-build; do echo "kraschade — kör igen"; done
node make-tiles.mjs --maxzoom 7 --outline 0 --save tiles-build --assemble
```

Sökvägen till `--save` tolkas från REPOROTEN (inte från tools/).
Efter en ny bakning måste cachenycklarna bytas, annars serveras de gamla
rutorna för evigt: `TILE_URL`-versionen i glob-spel.js **och**
`TILE_CACHE`-namnet i sw.js.

`postprocess-art-data.py` måste köras efter varje omgenerering av
art-datafilerna: den bryter ut Malaysias havsritade ansikte till
dekor-features (annars syns ögonen/spröten som pappersformer när landet
är täckt) och sätter `smal`-egenskapen (tjockleken) i art-markers.json
som ger avlånga länder som Kuba sin klickprick. Idempotent — säkert att
köra flera gånger (en redan gjord dekordelning slås ihop och räknas om).

`dekor-fran-farg.py` gör samma sak för de bilder där geometrin inte
räcker. Ecuador är en trädgårdsslang som sprutar vatten snett ut i Stilla
havet: strålen korsar landets egen ritade kust, och den handritade kartan
ligger ~1° öster om den verkliga geografin, så "utanför kustlinjen"
träffar helt fel. Skriptet läser i stället FÄRGERNA i de bakade rutorna
(`tiles-build/`) inuti landets artpolygon — blått och vitt är vatten,
grönt och rött är slang — och skriver dekorytan till
`tools/data/dekor-masker.json`, som postprocess-skriptet klipper med.
Körs bara om när kartan bakats om (masken är i geokoordinater):

```bash
python3 tools/dekor-fran-farg.py     # kräver tiles-build/ från bakningen
python3 tools/postprocess-art-data.py
```

USA:s delstater (`--dataset usa`) har ett eget efterbearbetningssteg som
körs efter delstatsexporten och efter `postprocess-art-data.py`, eftersom
det läser världens målade USA-yta (`nordamerika/usa` i art-regions.json):

```bash
node make-tiles.mjs --dataset usa --outline 0 --out tiles/usa.pmtiles
node make-tiles.mjs --dataset usa --outline 0 --borders assets/usa-borders.json \
                    --regions assets/usa-regions.json \
                    --markers assets/usa-markers.json
python3 postprocess-usa-data.py   # OBS: alltid efteråt! (~6 min)
node make-usa-utstickare.mjs      # pennan ur arkivet, efter båda ovan
```

En delstat kan ha en egen bild bara för globen: `glob` i
`assets/usa/config.json` (fil + placering på duken) pekar på
`countries/<stat>-glob.webp`, och bakningen läser `<stat>-glob.svg` bredvid.
Platta kartan (klassiska spelet och Originalkartan) behåller den vanliga
bilden, eftersom regionkartans konturlinjer (overlay.webp) följer den.
Varpen förankras fortfarande i den vanliga bildens massa: globbilden ritas
mot mallen (`--guides`), som räknades med just den varpen, och med ankare i
den nya bildens massa gled staten ~10 PSD-px bort från linjen. New
York har en sådan: Jonas omritning mot mallen, källan i full PSD-upplösning
ligger i `psd/omritade/new_york-glob.png` (läge i USA.psd: x 4675, y 728).
New Mexico har också en: USA.psd-lagret med flaggans gröna fält förlängt
40 dukpixlar (60 PSD-px) nedåt förbi den riktiga gränsen (bootheel), gjord med
`tools/new-mexico-glob.py` (`psd/omritade/new_mexico-glob.png`).
Hawaii har Jonas omritning mot ömallen (`NN-hawaii-oarna.png`): hajen kvar
som havsdekor men öarna (och huvudet = Big Island) följer de riktiga öarna,
källan i `psd/omritade/hawaii-glob.png` (läge i USA.psd: x 1491, y 3285;
utskuren så att hörnet hamnar på hela dukpixlar).
Alaska har Jonas omritning mot mallen
(`psd/delstatsmallar/01-alaska-avvikelse-170px.png`), källan i
`psd/omritade/alaska-glob.png` (läge i USA.psd: x 111, y 2793).
SVG:n görs med `node tools/vectorize.mjs <mapp med PNG:n> --force` och
kopieras in; webp:en är PNG:n nerskalad 2/3 (4000/6000), kvalitet 85.
En hårdkantad teckning (Hawaii, Alaska) tappar ögon, tänder och askprickar
i vektoriseringen i PSD-upplösning och får trappsteg om den bara förstoras.
Den förstoras därför först tre gånger med mjuka kanter men utan
mellanfärger och vektoriseras med `VEC_MEDIAN=1`:
`python3 tools/mjuka-kanter.py in.png ut.png 3` för Hawaii och
`... 3 --sudda 0.5` för Alaska, där teckningens enkla kantutjämning annars
blev en grå kontur runt allt svart i stor zoom. Skriptet gör också
halvgenomskinliga pixlar inne i teckningen opaka; som hål i SVG:n fylldes
de med ljusgrå och vita fläckar i bakningen (se skriptets kommentar).
Vektoriseringen tappar ibland detaljer; då lagas SVG:n direkt (Arizona:
konturerna runt Z, Z och O spårade ur USA.psd och lagda överst; Colorado:
det gröna strecket enfärgat ända ut, som de andra strecken).

Där teckningen inte når fram till statens riktiga kant fyller bakningen
(`usaSnapPass` i make-tiles) med delstatens underlägg: bilden med
närmaste färg utdragen och den yttre konturen bortrensad. Underlägget ritas
1024 px brett oavsett delstatens storlek, så rensningsdjupet räknas i
dukpixlar (`SNAP_RIM_DUK`, minst `SNAP_RIMDJUP` steg); bortom 16 steg går
det bara genom svart bläck, så mörka fyllfärger (Rhode Islands grå) står
kvar. Små ljusa fält (under `SNAP_MIN_FLACK` dukpx², som Maines
dregeldroppar) färgar inte utfyllnaden, utom när en delstat bara har små
ljusa fält. Underlägget hämtas på pixelns dukposition genom varpnätet (förut
bbox-linjärt, vilket gav fel färger: Kaliforniens solstolsrött vid kusten,
grönt i New Mexicos flaggstång). Fyllnaden når högst ~1,25° från
teckningen (underläggets läckor in i Mexiko ska inte fyllas) utom i
Alaska (`FRI_FYLL`), där teckningen inte täcker Sewardhalvön.

Delstaternas täcke klipps till världens USA-yta inom det verkliga USA,
utan de stora sjöarna (`tools/data/stora_sjoarna.geojson`, samma fil som
`--guides` drar bort ur mallarna). Världskartan har sjöarna som land, med
USA och Kanada som möts mitt i sjön, men delstaterna slutar vid den
riktiga stranden som på den platta kartan. Sjöarna blir en egen feature
(`sjo: 1`, gid 1997) som spelet målar i havsfärg ovanpå Kanadas gröna
(klick och hover där räknas som hav), och Kanadas stränder får linje.
Bitar som klippet skiljer från resten av delstaten och som ligger på en
grannstats riktiga mark (`tools/data/us_states.geojson`) går till
grannen. Bitar som ingen delstat når (Kodiak, Aleuterna) går till närmaste
delstat; sömhål mellan delstater delas längs delstatslinjen där den går
genom hålet, annars går hålet till delstaten på samma sida om linjen.
Konst målad i havet (North Carolinas fartstreck, Alaskas svans i Berings
hav) döljs alltid under havsmasken — bilden ska hålla sig innanför
konturen; bara Hawaii (konsten är större än öarna, `VISAD_DEKOR`) har
dekor-features med samma id som delstaten. Hawaiis mall
(`psd/delstatsmallar/36-hawaii-oarna.png`, ritad av `--guides` efter
kantstaternas) är de riktiga öarna i `tools/data/us_states.geojson` (utan
Midway) inversvarpade genom Hawaiis varpnät till USA.psd-pixlar. Konst som medvetet sticker ut över grannlandet
(Pennsylvanias penna) fredas från bakningens klipp (`FREDAD_KONST` i
make-tiles, `UTSTICKARE` i postprocess-skriptet) och blir en egen bild
(assets/usa/utstickare/, assets/usa-utstickare.json) som spelet lägger
ovanpå grannens gröna när delstaten är avslöjad; ute i sjön släcker
make-usa-utstickare.mjs delstatens gröna konst bredvid pennan
(`properties.sjo`), så bara pennan syns över vattnet. Avslöjade delstater får
en jämntjock svart kant runt om, lika bred på jordytan som teckningens
konturlinje (`KANT_PX` dukpixlar på USA-kartan gånger delstatens skala,
så Alaska — ritad i mindre skala — får bredare kant): `kant: 1` (samma
id som delstaten) har hela bredden mot havet och grannländerna och halva
bredden mot varje grannstat, och `kant: 2` (egna id från `INRE_KANT_ID`,
`gid` + `granne`) är andra halvan mot en grannstat, som spelet tänder när
grannens bild inte syns. Kanten blir då lika tjock oavsett i vilken
ordning delstaterna avslöjas. Öar och avskurna uddar i de stora sjöarna
(Isle Royale, Keweenaws spets) får smalare kant (`SMAL_KANT` gånger den
största inskrivna cirkelns radie), annars blev de helt svarta. Världens USA-yta i Mexiko och
de smala glipor där världens USA-yta och grannländerna inte möts blir en
grön remsa (gid 1999), och en havsmask (gid 1998, utom de stora sjöarna som
sjölagret målar) döljer konstrester runt
kusten. usa-borders.json får en yttre kontur (`yttre: 1`) ur samma
geometri som täcket, och världens linjer längs USA-kanten i
art-borders.json flyttas till en egen feature (`usakant: 1`) som spelet
släcker i delstatsregionen. ⚠️ Delstatsdelen görs bara på rå
make-tiles-data: är usa-regions.json redan efterbearbetad hoppar skriptet
över den. Har världskartan bakats om sedan dess avbryter skriptet (havs-
masken bär en summa av världens USA-yta och grannländerna runt den) — kör
då `--dataset usa`-exporten igen först. Skriptet skriver också om
usa-markers.json: Hawaiis omfång mäts på öarna i stället för på havs-
konsten, så öarna får en klickprick i översiktsvyerna. Bumpa `V` i
glob-spel.js och glob.html efteråt, och `USA_TILE_URL`-versionen när
usa.pmtiles bakats om (arkivet hämtas bara i skivor, så `TILE_CACHE` i
sw.js behöver inte bytas för det).

### Engelska USA-kartan (allusstates)

Jonas engelska PSD har 12 omritade delstater (Nevada, Kansas, North och
South Dakota, Arizona, Pennsylvania, Delaware, Massachusetts, Michigan med
fisk, Minnesota med läsk, Arkansas med såg, Mississippi); de andra 38 är
samma som de svenska. Spelet lägger `assets/usa/config.en.json` ovanpå
`config.json` (per delstat via `filename`), så den har bara det som skiljer.

```bash
python3 -I tools/engelska-lager.py "<engelska PSD:n>"   # ⇒ psd/engelska/*.png, lagen.json
python3 -I tools/engelska-konst.py --blak <tmp>          # ⇒ countries/<f>-en.webp, overlay-en.webp, config.en.json
```

`engelska-lager.py` skalar lagren till USA.psd:s rutnät (utskurna på jämna
3 px), plockar bort lösa prickar långt från det svenska lagret och skriver
Michigans tre lager var för sig (`michigan-delar/{bak,vante,fram}.png`:
fiskens bakre halva, vanten, fiskens främre halva) och främre halvans alfa
(`michigan-fisk-front.png`).
Kansas händer är bara konturer i lagret (PSD:ns vita bakgrund lyser igenom,
de svenska vantarna var vitmålade); hålen målas vita (`VITA_HAL`), annars
fyllde globbakningen dem med grannarnas underlägg.
`engelska-konst.py` gör spelbilderna, deras placering i config.en.json och
`overlay-en.webp`: originalkartans konturer lagda på `map.webp`:s ram (den
svenska overlay.webp sträcks fel, se skriptet) och utsuddade under
fiskhuvudet och -stjärten. SVG:erna (`countries/<f>-en.svg`) vektoriseras
ur `psd/engelska/*.png` med `node tools/vectorize.mjs <mapp> --force`,
utom Michigans, som `python3 -I tools/fisk-glob.py` gör (se fisken nedan);
Delaware och Massachusetts först förstorade med `mjuka-kanter.py ... 3` och
`VEC_MEDIAN=1` (tänderna och detaljerna försvann annars). Arizona får sitt
bläck runt ZONE A/B och pilarna som egna svarta banor sist i SVG:n:
vektorisera `<tmp>/arizona-blak.png` med `VEC_MEDIAN=1
VEC_FILTER_SPECKLE=2` och lägg dess `<path>` före `</svg>`.

Globen bakas med `--lang en` i make-tiles, postprocess-usa-data.py och
make-usa-utstickare.mjs. Utan flaggan gör verktygen exakt som förut (den
svenska bakningen och exporten blir byte för byte desamma). Från `tools/`:

```bash
python3 -I fisk-glob.py              # ⇒ countries/michigan-en.svg, psd/engelska/michigan-{glob,fisk}.png
node make-fisk-geojson.mjs           # ⇒ data/usa-en-fisk.geojson (~7 s)
rm -r ../tmp-usa-en                  # --save återupptar: gamla rutor står annars kvar
until node --max-old-space-size=12288 make-tiles.mjs --dataset usa --lang en \
        --outline 0 --save tmp-usa-en; do echo "kraschade — kör igen"; done
node make-tiles.mjs --dataset usa --lang en --save tmp-usa-en --assemble
                                     # ⇒ tiles/usa-en.pmtiles (~5,5 min)
node make-tiles.mjs --dataset usa --lang en --outline 0 \
                    --borders assets/usa-en-borders.json \
                    --regions assets/usa-en-regions.json \
                    --markers assets/usa-en-markers.json   # alla tre i SAMMA körning
python3 postprocess-usa-data.py --lang en   # exakt en gång på råexporten (~6 min)
node make-usa-utstickare.mjs --lang en      # ⇒ utstickare/{pennsylvania,michigan}-en.webp
```

Sökvägarna tolkas från reporoten, som för den svenska. Utan `--out` blir
arkivet `tiles/<dataset>[-<lang>].pmtiles` (`--dataset usa` skrev förut
över world.pmtiles). `--lang en` läser `config.en.json`: en delstat med
egen bild (`file`) bakas med `<f>-en.svg` och överläggets placering, men
varpen förankras i den SVENSKA `countries/<f>.svg` med den SVENSKA
placeringen (samma `ankare` som globbilderna). Då blir varpnätet bit för
bit det svenska (make-fisk-geojson.mjs kontrollerar det och skriver ut
skillnaden, som ska vara 0) och gid:arna samma; bara klickytorna, gränserna
och sömmarna kring de 12 delstaterna ändras. Saknas en engelsk SVG avbryts
bakningen (annars föll delstaten tyst bort och alla senare gid:ar flyttades).

⚠️ Varje ändring av en svensk bild eller placering i `config.json` kräver
att BÅDA språken bakas om (och make-fisk-geojson.mjs körs igen): de svenska
bilderna är den engelska varpens ankare, och varpen är gemensam för hela
regionen, så även en delstat som inte är omritad flyttar grannarna. Samma
sak när världskartan bakats om (`w_summa`): exportera båda språken igen
före efterbearbetningen. Bumpa `usa-en.pmtiles?v=` i glob-spel.js vid
varje engelsk bakning, och `V` för json-filerna och utstickarbilderna.

Michigans fisk simmar ut över Michigan- och Huronsjön och in i Kanadas
halva. Den visas som Michigans utstickare, som Pennsylvanias penna (dekor
i sjöarna går inte: sjölagret ligger ovanpå konsten). I teckningen simmar
fisken genom vanten (bakre halvan under vanten), men vanten är större än
nedre halvön, så ute i sjön åt sjön upp fisken under hakan och vid
stjärten. Jonas: fisken ska synas även där den inte är en del av
landskapet. `fisk-glob.py` lägger därför globens bild (`michigan-glob.png`,
vektoriserad till `countries/michigan-en.svg`) med fiskens bakre halva
ovanpå vanten överallt utom på nedre halvön (Michigans största yta i
`assets/usa-en-regions.json` genom varpnätet, krympt 2 PSD-px så att
fisken täcker kustbandet), och skriver det som syns av fisken till
`michigan-fisk.png`. Mark som teckningen inte når, och där närmaste färg
är fiskens (övre halvön väster om huvudet), får vantens röda
under teckningen: bakningen fyllde den annars med en platt ljusblå fläck. Spelbilden och kortet (`michigan-en.webp`) är
teckningen som den är. make-fisk-geojson.mjs
spårar `psd/engelska/michigan-fisk.png` (snittad med SVG:ns alfa, krympt
1 PSD-px) och lägger konturen på jorden genom Michigans varpnät (`make-tiles
--varpnat`). make-tiles `--lang en` fredar konsten innanför polygonen från
snäpp-passets klipp och kantätning (`FREDAD_KONST_EN`; `fredad()` tar en
polygon eller en ruta), postprocess-skriptet gör polygonen till utstickaren
i maskläge (ingen pennsvepning och ingen `sjo`-del, som annars släckte den
blå fisken) och make-usa-utstickare.mjs klipper ut den ur usa-en.pmtiles,
med en tunn innerkontur längs kanten (`MASK_KONTUR`): där fisken går in
under vanten vid nedre halvöns strand slutar bilden annars i ett snitt utan
bläck. Fisken är dekor: ett klick på den ute i
sjön räknas som hav.

### Den engelska sajten på Firebase (allusstates)

Samma repo och samma Firebase-projekt (geography-fa6a4), två Hosting-sajter:
målet `sv` är sajten `geography-fa6a4` (den svenska) och målet `en` sajten
`allusstates` (allusstates.com), se `.firebaserc` och `firebase.json`.

- **Startsidan** `allusstates.html` genereras ur `glob.html` av
  `node tools/make-sajt-html.mjs` (`--check` ger felkod 1 om den är
  inaktuell). Bara huvudet byts, blocket mellan `<!-- huvud:start -->` och
  `<!-- huvud:slut -->`, mot `tools/sajter/allusstates-head.html` (engelsk
  titel, beskrivning och og-taggar med delningsbilden `assets/usa/dela-en.jpg`,
  `manifest.en.webmanifest`). `<html>` får `data-sajt="allusstates"`, så
  sprak.js väljer den engelska sajten oavsett värdnamn, och `sprak-en.js`
  laddas efter sprak.js. Filen är inte incheckad; båda arbetsflödena kör
  skriptet före deploy.
- **Målet `en`** serverar `/` som allusstates.html, skickar `/glob.html` till
  `/` (301), laddar inte upp de svenska sidorna (glob.html, lärarsidan,
  klassisk.html med flera).
- **Lanserad 17 december 2026:** `firebase-hosting-merge.yml` har inget mål,
  så en merge till main publicerar båda sajterna, och målet `en` har inte
  längre `X-Robots-Tag: noindex`. Förhandsvisningarna
  (`firebase-hosting-pull-request.yml`) har inte heller något mål och får en
  adress per sajt: `geography-fa6a4--pr…` (svenska, `?lang=en` för
  engelska) och `allusstates--pr…` (engelska direkt).
- Domänen allusstates.com ligger hos Loopia (A 199.36.158.100 och TXT
  `hosting-site=allusstates`, www som CNAME till allusstates.web.app).
  Kopplad i Firebase 18 december 2026. Firebase CDN hade då kvar ett
  cachat "Site Not Found" (404) för `/` från tiden innan domänen var
  kopplad, medan `/?något` och `/allusstates.html` fungerade. En ny
  publicering (merge till main) tömmer CDN:en för sajten.
- `/` har `Cache-Control: no-cache` på båda sajterna (v124): utan det fick
  `/` Firebase standard `max-age=3600`, och den som nyss varit inne fick
  den gamla startsidan i upp till en timme efter en publicering.
- Testa lokalt: `firebase emulators:start --only hosting` serverar `sv` och
  `en` på var sin port (emulatorn bryr sig inte om `ignore`).

### Släppt på svenska sajten (SLAPPT i sprak.js)

Det som är färdigt i koden men inte släppt på jonasgeografi.se än slås på
på ett enda ställe: `SLAPPT` överst i `sprak.js` (`huvudstader` är `true`
sedan v118, 12 december 2026, `usa` sedan v123, 17 december 2026; `flaggblixt` är fortfarande `false`). Avslaget syns det inte alls för
besökarna, och sparade val från förr faller tillbaka till Länder och
startsidan. Engelska sajten påverkas inte. Förhandsvisningar och lokala
servrar visar sajten som den är släppt: lägg till `?visa=allt` i adressen
för att se allt (sparas i webbläsaren tills `?visa=normal`).
`test/regress.mjs` kör med `?visa=allt`-läget påslaget, utom i sina egna
tester av brytarna (v115).

### Flaggalleriet (flaggor.html)

`flaggor.html` är alla världens flaggor med Jonas minnesbilder, att vända
och öva på (bara svenska sajten: målet `en` i firebase.json laddar inte upp
sidan eller datan). Spelet länkar dit från quizpanelen med Flaggor, quizens
slutsida och Utforska + Flaggor (`flaggtavla.js`, som engelska sajten inte
laddar). Sidan läser två filer:

- `assets/flaggalleri.json` — världsdelarna och varje lands flagga,
  genererad ur spelets egna källor (regionernas `config.json`, `FLAGG_ISO`
  och `WORLD_SLUGS` i glob-spel.js):

  ```bash
  node tools/make-flaggalleri.mjs           # skriver filen
  node tools/make-flaggalleri.mjs --check   # felkod 1 om den är inaktuell
  ```

  Kör skriptet när ett land, en världsdel eller en flaggkod ändras;
  `test/regress.mjs` kör `--check`.
- `assets/flaggbilder.json` — minnesbilderna och texterna, samma fil som
  spelet läser. En ny eller ändrad text syns direkt, utan att något
  genereras om.

Sidan har egna `?v=` (datan och kakor.js) som bumpas med `V` i glob-spel.js.

### Kungalängden (kungalangden.html)

`kungalangden.html` är minnespromenaden från Jonas film "Lär dig HELA
KUNGALÄNGDEN på 10 minuter!": fem rum, ett per århundrade, med en bild till
var och en av de 23 regenterna, och lägena Utforska, Bildquiz och Rätt
ordning. Bara svenska sajten (målet `en` i firebase.json laddar inte upp
filerna). Startsidans knapp är `#kung-knapp` i glob.html, och kortadressen
jonasgeografi.se/kungar ligger under `redirects` i firebase.json.

- `kungar-data.js` har namnen, årtalen, minnesreglerna och platserna. Samma
  texter står i en lista längst ner på sidan (för sökmotorer), så kör efter
  en ändring:

  ```bash
  node tools/make-kungar.mjs --bara-listan
  ```

- Bilderna i `assets/kungar/` ritas av `node tools/make-kungar.mjs` ur
  SVG:erna i `tools/kungar/`. Karl och katten Gustav är sajtens egna figurer.
  Byt en bild mot en egen: lägg en webp med samma namn och samma proportioner
  i mappen, höj `BILD_V` i kungar-data.js och kör `--bara-listan`. Kör inte
  hela verktyget sedan, det ritar över bilden.
- `topplista.js` är spelets topplista utan Firebase-biblioteket (samma
  databas, listor och regler). Ändras `getHighscores` i glob-spel.js ska det
  ändras där också. Rundor från förhandsvisningar och lokala servrar hamnar på
  egna listor (`test-`).

Filerna har egna `?v=` som bumpas med `V` i glob-spel.js. `test/kungar.mjs`
testar alltihop (ingår i `test/regress.mjs`, eller körs för sig).

Debugging: `--window z:x0:y0[:x1:y1]` renders only that tile range
(combine with `--save DIR` and inspect the webp files directly).

`make-globe-demo.mjs` builds `globe-demo.html` — the whole app in one file:
MapLibre GL globe AND the flat "väggkarta" (Robinson/rektangulär/Miller/
Equal Earth, warped per pixel from a z3 mosaic) with the vector border
overlay, plus click-to-toggle: every country switches between its artwork
and a solid green fill (`assets/art-regions.json`), in both views.

```bash
cd tools && npm install
node make-tiles.mjs --maxzoom 7 --outline 0   # ⇒ tiles/world.pmtiles (~10–20 min)
node make-globe-demo.mjs               # ⇒ globe-demo.html
```

Needs `tools/data/ne_50m_countries.geojson` and
`tools/data/ne_50m_map_units.geojson` (committed; originally from the
Natural Earth GitHub mirror).

## Map demo (illustrations on real geography)

`tools/make-map-demo.mjs` builds a self-contained `map-demo.html` that places
the country illustrations on real borders (Natural Earth, matched by Swedish
name `NAME_SV`) with a projection switcher — flat Mercator, Equal Earth, and a
draggable 3D globe. d3 is inlined so the page works offline.

```bash
# needs a Natural Earth countries GeoJSON (110m is enough), e.g.:
curl -o /tmp/world.geojson \
  https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
cd tools && npm install            # also installs the d3 packages
node make-map-demo.mjs /tmp/world.geojson
```

## Vectorize country images → SVG

Converts the hand-drawn country images (`assets/**/countries/*.webp|png|jpg`)
into clean, scalable SVG written next to each source file. The original raster
files are left untouched, so the app keeps working until you switch it over.

### Why

- **Smaller over the wire.** SVG is text; Firebase Hosting serves it
  gzip/brotli-compressed — typically ~3× smaller than the already-binary webp.
- **Infinitely scalable.** Zoom in as far as you like with no blur.
- **Projection-ready.** Vector paths can be clipped to real country polygons
  and reprojected onto a flat map or a 3D globe.

### One-time setup

```bash
# from the repo root
pip install -r tools/requirements.txt      # Pillow (image preprocessing)
cd tools && npm install                     # VTracer + SVGO
```

### Run

```bash
# from the repo root
node tools/vectorize.mjs                    # scans ./assets, skips up-to-date SVGs
node tools/vectorize.mjs assets/europa      # limit to one region
node tools/vectorize.mjs assets --force     # rebuild everything
```

### Tuning (env vars)

| Var                  | Default | Meaning                                             |
|----------------------|---------|-----------------------------------------------------|
| `VEC_COLORS`         | 0       | Palette quantization (0 = off; >0 shrinks files but can drop small-region colours) |
| `VEC_MEDIAN`         | 3       | Median-filter size for denoising (1 = off)          |
| `VEC_ALPHA`          | 128     | Alpha cut-off for crisp edges (0–255)               |
| `VEC_COLOR_PRECISION`| 8       | VTracer colour precision (higher = more faithful colours) |
| `VEC_FILTER_SPECKLE` | 6       | VTracer speckle removal                             |

> **Tip:** for maximum fidelity, run the pipeline on your original
> high-resolution scans rather than the downscaled webp in the repo, then
> drop the resulting SVGs in place.

## Förberedd data: Sveriges landskap och huvudstäder

- `data/svenska_landskap.geojson` — alla 25 landskap (CC0, från
  [perliedman/svenska-landskap](https://github.com/perliedman/svenska-landskap))
  plus Vänern och Vättern (Natural Earth 10m lakes, public domain).
  `name`/`filename` matchar `assets/sverige/config.json`, `typ` är
  `landskap` eller `sjo`. Tänkt som geometrikälla för en kommande
  `--dataset sverige`, på samma sätt som `us_states.geojson` för USA.
- `../assets/huvudstader.json` — huvudstaden för vart och ett av spelets 202
  länder (svenska namn, koordinater ur Natural Earth populated places).
  `association` är tom och fylls i med Jonas minnesregler; `not` förklarar
  länder med flera eller omstridda huvudstäder.
- Huvudstädernas plats på kartan: `node tools/huvudstad-platser.mjs`
  (`--torrt` listar bara). Kartbilderna är tecknade, så en del riktiga
  punkter hamnar på fel bild (Valletta på Siciliens, Rom på Vatikanens
  emblem) eller ute i havet. Skriptet ger dem en plats på det egna landets
  bild, `"karta": [lon, lat]` (emblemländer får emblemets mitt); `lat`/`lon`
  är kvar som den riktiga punkten. Kör om när `art-regions.json` ändras.
  Sökningen väljer närmaste punkt utan att bry sig om vilken ö den ligger
  på, så länder där det blir fel läggs för hand i `FOR_HAND` (Jakarta på
  Java, inte Sumatra). Långa flyttar som ingen har kollat ger en VARNING.
