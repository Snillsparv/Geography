// ══════════════════════════════════════════════════════════════════════
// Jonas geografi på JORDGLOBEN — samma spelmekanik som originalsidan
// (Utforska + Klassiskt Quiz + Världstest), men kartan är MapLibre-globen
// med de förbakade kartrutorna, och länderna är klickytorna ur
// assets/art-regions.json. I regionläge är resten av världen grön;
// regionens länder är täckta ("konturkarta") och avslöjar sin bild när
// man hittar dem. Platt karta (Robinson) finns som alternativ vy.
//
// Det som är färdigt men inte släppt på svenska sajten än (Flaggblixt;
// Huvudstäderna släpptes i v118, USA:s delstater i v123) slås på på ETT
// ställe: SLAPPT överst i sprak.js. Koden frågar SPRAK.slappt('…') / SPRAK.tillat('usa');
// ?visa=allt i adressen visar allt ändå.
// ══════════════════════════════════════════════════════════════════════

const GRON = '#2e9e44';        // resten av världen i regionläge
const TACK = '#f2ead8';        // "papper" över oupptäckta länder
const GUL = '#ffdc32';         // ledtrådsblink / cirkelhover
const LJUSGRON = '#5fca77';    // hover på grönt land — lyser upp, helt opakt
const HOVERGUL = '#ffe9a8';    // hover på täckt land — ljust och OPAKT (bilden avslöjas först vid klick)
const ROD = '#e05252';         // felklick
// kvitto i bildquizet: hur många försök landet tog. Landformen målas HELT
// i kvittofärgen — bilden är redan avklarad och färgen är facit.
// index = antal försök (1 = rätt direkt), 4 täcker även fler försök
const SVAR_FARG = [null, '#1f7a3c', '#ffdc32', '#ff8c2e', '#e05252'];
// 1 när landets bild är dold (täckt, grönt eller kvittofärgat), annars 0:
// havsfärgen över konst ute i havet (havs-badges, dekordelar) följer den
const DOLD_KONST = ['case', ['any', ['boolean', ['feature-state', 'gron'], false],
                                    ['boolean', ['feature-state', 'tackt'], false],
                                    ['>=', ['coalesce', ['feature-state', 'svar'], 0], 1]], 1, 0];

const WORLD_SLUGS = ['europa', 'afrika', 'asien', 'nordamerika', 'sydamerika', 'oceanien', 'vastindien'];
const KAMERA = {
  world: { center: [10, 25], zoom: 1.4 },
  europa: { center: [15, 54], zoom: 2.6 },
  afrika: { center: [17, 1], zoom: 2.1 },
  asien: { center: [88, 40], zoom: 1.9 },
  nordamerika: { center: [-95, 45], zoom: 1.9 },
  usa: { center: [-98, 40], zoom: 2.5 },
  sydamerika: { center: [-60, -22], zoom: 2.2 },
  oceanien: { center: [150, -22], zoom: 2.2 },
  vastindien: { center: [-71, 18], zoom: 3.4 },
};

// ── DOM ──
const mapPanel = document.getElementById('map-panel');
const cursorLabel = document.getElementById('cursor-label');
const headerHint = document.getElementById('header-hint');
const infoDefault = document.getElementById('info-default');
const infoCard = document.getElementById('info-card');
const infoName = document.getElementById('info-name');
const infoShape = document.getElementById('info-shape');
const infoDesc = document.getElementById('info-desc');
const exploredCountEl = document.getElementById('explored-count');
const seterraTargetName = document.getElementById('seterra-target-name');
const seterraScoreEl = document.getElementById('seterra-score');
const seterraTimeEl = document.getElementById('seterra-time');
const seterraCorrectEl = document.getElementById('seterra-correct');
const seterraWrongEl = document.getElementById('seterra-wrong');
const seterraBar = document.getElementById('seterra-bar');
const seterraProgressLabel = document.getElementById('seterra-progress-label');
const seterraFeedback = document.getElementById('seterra-feedback');
const seterraDone = document.getElementById('seterra-done');
const seterraGame = document.getElementById('seterra-game');
const seterraHintBtn = document.getElementById('seterra-hint-btn');
const seterraHintBox = document.getElementById('seterra-hint');

// ── Speltillstånd ──
let regionsGj = null;             // art-regions.json (alla klickytor)
let featureByFilename = new Map();// filnamn → feature
let featureByGid = new Map();     // gid → feature (för prickklick m.m.)
let COUNTRIES = [];               // aktiva (spelbara) länder i vald region/test
let aktivByGid = new Map();       // gid → country
let IMAGE_ASSOCIATIONS = {};
let HS_KEY = '';
let HS_BAS = '';               // grundnyckel; bildquizet får egen rekordlista
let bildlage = false;          // bildquiz: konsten synlig, hittade länder blir gröna
// Länder/Huvudstäder/Flaggor-växeln i quizen (bara svenska sajten).
// villFraga är spelarens val ('land' | 'huvudstad' | 'flagga') och sparas;
// huvudstadslage och flagglage är vad rundan som pågår frågar efter (högst
// ett av dem). De sätts i startSeterra, så en runda byter aldrig läge
// halvvägs, och bara där varje land har en huvudstad / en riktig flagga
// (inte usa). Ett sparat 'huvudstad' från förr blir Länder så länge
// huvudstäderna inte är släppta (sprak.js SLAPPT); valet i localStorage
// står kvar.
let villFraga = (() => {
  try {
    const v = localStorage.getItem('quiz-fraga');
    return v === 'flagga' || (v === 'huvudstad' && SPRAK.slappt('huvudstader')) ? v : 'land';
  } catch (e) { return 'land'; }
})();
let huvudstadslage = false;
// Flaggor (som på Seterra): kartytan blir en tavla med rundans riktiga
// flaggor, panelen säger landets NAMN och man klickar på rätt flagga (även
// i Bildquiz). Ledtråden är Jonas minnesbild för flaggan (assets/flaggbilder).
// Tavlan finns i flaggtavla.js. utforskaFlaggor: Utforska med Flaggor
// (Utforskas egen växel, villUtforska nedan) — samma tavla i
// bokstavsordning, ett klick öppnar landets kort.
let flagglage = false;
let utforskaFlaggor = false;
// tavlan täcker kartan: setLand sparar bara tillståndet (inga omritningar
// under tavlan) och flaggtavla.js lägger på allt när kartan syns igen
let kartaTackt = false;
// Bildquiz + Huvudstäder spelas som på Seterra: vita cirklar där rundans
// huvudstäder ligger, och man klickar på STADEN (Klassiskt Quiz frågar
// fortfarande efter landet). Landbilderna är avslagna från start men går
// att slå på (stadBilder); en runda där de varit på räknas inte till
// topplistan. stadRunda: rundans städer (i Öva på felaktiga bara de missade).
let stadslage = false;
let stadBilder = false;
let rundanMedBilder = false;
let stadRunda = new Set();     // gid
// Utforskas växel (svenska sajten): vad man upptäcker. Eget sparat val
// ('utforska-fraga'), skilt från quizens växel (villFraga):
//   'land'       länderna på globen
//   'huvudstad'  städerna i GeoGuessr-stil: en vit cirkel per huvudstad; ett
//                klick upptäcker staden (en vit namnruta bredvid cirkeln,
//                lagret stad-etikett) och visar kortet (utforskStadLage).
//                Landbilderna följer en egen knapp (utforskBilder nedan)
//   'flagga'     flaggtavlan i bokstavsordning (utforskaFlaggor, flaggtavla.js)
// Går valet inte här (usa, en region utan huvudstäder eller flaggor) visar
// Utforska länderna, och valet ligger kvar till nästa region (utforskVal).
// Ett sparat 'huvudstad' blir Länder innan huvudstäderna är släppta (som
// villFraga).
let villUtforska = (() => {
  try {
    const v = localStorage.getItem('utforska-fraga');
    return v === 'flagga' || (v === 'huvudstad' && SPRAK.slappt('huvudstader')) ? v : 'land';
  } catch (e) { return 'land'; }
})();
// Landbilderna i Utforska + Huvudstäder: avslagna från start (länderna står
// täckta) och påslagna med en egen knapp — då syns ALLA länders bilder.
// Bilderna följer knappen, inte upptäckterna (sattUtforskBilder).
let utforskBilder = false;
let aktivSlug = '';            // aktuell region (slug eller 'world')
let aktivRegionNamn = '';
// SPRAK.hsPrefix: den engelska sidan har egna topplistor ('en-', och
// 'test-en-' på förhandsvisningar); tomt på svenska. Huvudstadsrundorna
// får egna listor med prefixet 'huvudstad-' ('huvudstad-stad-' när man
// klickar på städerna): tidsgolven (rimligMinTid och database.rules.json)
// är förankrade i slutet av nyckeln och gäller lika. stadslage följer
// alltid med här, så att läget och listan aldrig kan glida isär.
// Flaggrundorna har prefixet 'flagga-' (och 'flagga-bild-' i Bildquiz).
function uppdateraHsKey() {
  stadslage = huvudstadslage && bildlage && COUNTRIES.every(c => stadPunkt.has(c.gid));
  HS_KEY = SPRAK.hsPrefix
    + (flagglage ? 'flagga-' : huvudstadslage ? (stadslage ? 'huvudstad-stad-' : 'huvudstad-') : '')
    + (bildlage && !stadslage ? 'bild-' : '') + HS_BAS;
}
let ASSET_BASE = '';
let currentMode = 'explore';
let isWorldTest = false;
let aktivUtmaning = null;      // { id, data, namn } — pågående kompisutmaning
let map = null;
const revealed = new Set();       // gid — ligger avtäckta just nu
// utforskade räknar allt man HAR tittat på under passet. Räknaren i
// utforskarläget svarar på "har jag gått igenom alla?", inte "hur många
// ligger framme?" — så den får aldrig gå bakåt när man klickar bort ett
// land igen. Nollas när man går in i utforskarläget, inte när kartan töms.
const utforskade = new Set();     // gid
let activeCountry = null;
let exploreTooltipTimer = null;

let seterraQueue = [];
let seterraTarget = null;
let seterraCorrect = 0, seterraWrong = 0, seterraTotal = 0;
let seterraSvit = 0;   // rätta svar i rad — konfetti vid var femte
let seterraStartTime = 0, seterraTimerInterval = null;
let seterraLocked = false, seterraTargetMisses = 0, seterraElapsed = 0;
let seterraTidExakt = 0;       // rundans tid med tiondels sekund — topplistorna
let seterraMissedCountries = new Set();
let seterraIsRetry = false;
let currentHintHtml = '';

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
function escHtml(s) {
  const d = document.createElement('div');
  d.textContent = s;
  return d.innerHTML;
}
// minnesreglerna i huvudstader.json markerar kursiv *så här*
const minnesHtml = s => escHtml(s || '').replace(/\*([^*]+)\*/g, '<em>$1</em>');

// ══════════════════════════════════════════════════
// Landtillstånd: gid → {gron, tackt, hover, fel, tips}
// Speglas till MapLibre feature-state och plattkartan.
// ══════════════════════════════════════════════════
const tillstand = new Map();
function setLand(gid, patch) {
  const t = tillstand.get(gid) || {};
  Object.assign(t, patch);
  tillstand.set(gid, t);
  if (kartaTackt) return;
  if (map) {
    try {
      // delstaterna (gid ≥ USA_GID) bor i sin egen källfamilj
      const pre = gid >= USA_GID ? 'usa-' : '';
      map.setFeatureState({ source: pre + 'regioner', id: gid }, t);
      map.setFeatureState({ source: pre + 'markorer', id: gid }, t);
      map.setFeatureState({ source: pre + 'borders', id: gid }, t);
    } catch (e) { /* källan inte laddad än — tillståndet ligger i tillstand-mappen */ }
    if (gid >= USA_GID && usaUtstickare.length) visaUtstickare(gid);
    if (gid >= USA_GID && usaInreKant.size) visaInreKant(gid);
  }
  flatDirty();
  huvudstadDirty();
  origApplyState(gid, t);
}
function landState(gid) { return tillstand.get(gid) || {}; }

function revealCountry(gid) {
  revealed.add(gid);
  utforskade.add(gid);
  setLand(gid, { tackt: false, hover: false, fel: false, tips: false });
}
function coverCountry(gid) {
  revealed.delete(gid);
  // quizens markeringar nollas också — gron hängde annars kvar från
  // bildquizet in i nästa läge, så det såg ut som att gamla rundan
  // fortsatte fast en ny börjat
  setLand(gid, { tackt: true, svar: 0, gron: false });
}
function flashWrong(gid) {
  if (revealed.has(gid)) return;
  setLand(gid, { fel: true, hover: false });
  setTimeout(() => setLand(gid, { fel: false }), 1200);
}
// pekskärmar får en förlåtande tryckyta runt de små prickarna — musen en
// mindre (tunna öar som Kuba är svåra att pricka exakt även med pekare)
const TRYCKMARGINAL = matchMedia('(pointer: coarse)').matches ? 10 : 4;
// Ett tryck som försökte rotera globen är aldrig ett svar. Två fall slank
// förbi förut och gav råkade fel: att nudda en glob som fortfarande glider
// (då stannar den bara — men klicket räknades), och små glid på pekskärm
// som är för korta för att bli en dragning men för långa för att vara ett
// tryck. Väggkartan och originalkartan låser redan likadant (oDrag.moved).
// Tröskeln är densamma som maplibres KLICKTOL: har fingret vandrat så långt
// att globen kan ha börjat snurra, så var avsikten att snurra.
const KLICKTOL = 10;
let globTryck = null;   // { x, y, drog } för pågående tryck på globen

function blinkHint(gid) {
  if (revealed.has(gid)) return;
  let n = 0;
  const iv = setInterval(() => {
    setLand(gid, { tips: n % 2 === 0 });
    if (++n >= 6) { clearInterval(iv); setLand(gid, { tips: false }); }
  }, 260);
}
// ── Städernas cirklar (Bildquiz + Huvudstäder) ──
// Tillståndet {svar, fel, tips, hover} ligger som feature-state på källan
// 'huvudstader' (feature-id = landets gid). Det nollas när en runda börjar.
function setStad(gid, patch) {
  if (!map) return;
  try { map.setFeatureState({ source: 'huvudstader', id: gid }, patch); } catch (e) { /* stilen laddar */ }
}
function nollaStader() {
  if (!map) return;
  try { map.removeFeatureState({ source: 'huvudstader' }); } catch (e) { /* stilen laddar */ }
}
function flashStad(gid) {
  setStad(gid, { fel: true, hover: false });
  setTimeout(() => setStad(gid, { fel: false }), 1200);
}
function blinkStad(gid) {
  let n = 0;
  const iv = setInterval(() => {
    setStad(gid, { tips: n % 2 === 0 && !revealed.has(gid) });
    if (++n >= 6) { clearInterval(iv); setStad(gid, { tips: false }); }
  }, 260);
}
// cirkelns radie i skärmpixlar per zoom (lagret och träffytan delar dem).
// Pekskärmar får lite större cirklar: de ska gå att träffa med fingret.
const STAD_SKALA = matchMedia('(pointer: coarse)').matches ? 1.25 : 1;
const STAD_STOPP = [[1.4, 4.5], [3, 5.5], [6, 7], [9.5, 9]];
function stadRadiePx(z) {
  const s = STAD_STOPP;
  if (z <= s[0][0]) return s[0][1] * STAD_SKALA;
  for (let i = 1; i < s.length; i++) {
    if (z <= s[i][0]) {
      const t = (z - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
      return (s[i - 1][1] + t * (s[i][1] - s[i - 1][1])) * STAD_SKALA;
    }
  }
  return s[s.length - 1][1] * STAD_SKALA;
}
// cirklarna syns och tar emot klick bara i en quizrunda i stadsläget
function stadKlickLage() {
  return stadslage && currentMode !== 'explore' && !document.body.classList.contains('startlage');
}
// Utforska: städerna går att upptäcka där varje land i regionen har en
// huvudstad med plats på kartan (svenska sajten, inte usa)
function utforskStaderKan() {
  // aktivSlug är null från startsidan tills nästa region har laddat färdigt:
  // då är COUNTRIES fortfarande den förra regionens, och dess städer ska
  // inte ritas på jordgloben bakom 'Hela världen'-rutan
  return !!aktivSlug && HUVUDSTAD.size > 0 && COUNTRIES.length > 0
    && COUNTRIES.every(c => huvudstadFor(c) && stadPunkt.has(c.gid));
}
function utforskStadLage() {
  return currentMode === 'explore' && villUtforska === 'huvudstad'
    && !document.body.classList.contains('startlage') && utforskStaderKan();
}
// det Utforska visar här: valet om det går, annars länderna
function utforskVal() {
  if (villUtforska === 'huvudstad' && utforskStaderKan()) return 'huvudstad';
  if (villUtforska === 'flagga' && flaggaKanSpelas()) return 'flagga';
  return 'land';
}
// Utforska + Huvudstäder: landbilderna följer knappen — alla eller inga.
// Anropas efter allt som täcker länderna (resetOverlays, en ny region).
// Länder och Flaggor rörs aldrig: där följer bilderna upptäckterna.
function sattUtforskBilder() {
  if (!utforskStadLage()) return;
  for (const c of COUNTRIES) setLand(c.gid, { tackt: !utforskBilder, hover: false });
}
// skärmavstånd från pt till stadens cirkel, eller Infinity på globens baksida
function stadAvstand(gid, pt) {
  const p = stadPunkt.get(gid);
  if (!p) return Infinity;
  const ll = new maplibregl.LngLat(p.lng, p.lat);
  if (map.transform.isLocationOccluded && map.transform.isLocationOccluded(ll)) return Infinity;
  const s = map.project(ll);
  return Math.hypot(s.x - pt.x, s.y - pt.y);
}
// Utforska: närmaste stad inom tryckytan, upptäckt eller inte (ett klick på
// en upptäckt stad döljer den igen, som med länderna). Upptäckta och
// oupptäckta städer är likadana vita cirklar, så den närmaste gäller. Bara
// när två cirklar ligger så tätt att de inte går att skilja åt (städerna
// själva högst STAD_SAMMA_PX isär på skärmen: Rom och Vatikanstaten,
// Kinshasa och Brazzaville) vinner den som inte är upptäckt än — annars
// gick den aldrig att hitta utan att zooma in. Det avgörs på städernas
// eget avstånd, inte klickets: ligger de längre isär (Beirut och Damaskus,
// 5 px) döljer ett klick inuti den upptäckta cirkeln den, även en bit
// från mitten, och upptäcker inte grannen.
function stadVidUtforska(pt) {
  const nara = stadRadiePx(map.getZoom()) + 2 + TRYCKMARGINAL;
  let oppen = null, oppenD = Infinity, klar = null, klarD = Infinity;
  for (const c of COUNTRIES) {
    const d = stadAvstand(c.gid, pt);
    if (d > nara) continue;
    if (revealed.has(c.gid)) { if (d < klarD) { klarD = d; klar = c.gid; } }
    else if (d < oppenD) { oppenD = d; oppen = c.gid; }
  }
  if (oppen === null) return klar;
  if (klar === null) return oppen;
  const a = stadPunkt.get(oppen), b = stadPunkt.get(klar);
  const pa = map.project([a.lng, a.lat]), pb = map.project([b.lng, b.lat]);
  if (Math.hypot(pa.x - pb.x, pa.y - pb.y) <= STAD_SAMMA_PX) return oppen;
  return oppenD <= klarD ? oppen : klar;
}
// Två städer som ligger "ovanpå varandra" utzoomat (Rom och Vatikanstaten
// 2 km isär, Kinshasa och Brazzaville 9 km) går inte att skilja åt förrän
// man zoomar in. Ligger frågans stad högst så här många pixlar längre bort
// än den närmaste räknas klicket som frågans — man pekade ju rätt.
const STAD_SAMMA_PX = 3;
// Närmaste obesvarade stad inom tryckytan, eller null. En egen träffräkning
// i stället för queryRenderedFeatures: maplibre hittar annars cirklar på
// globens BAKSIDA (skymning kollas inte för cirklar), och en stad som
// ligger ovanpå en annan ska avgöras till frågans förmån (se ovan).
// En besvarad (färgad) cirkel är också något man pekar PÅ: ligger klicket
// inuti en sådan, och inte inuti någon obesvarad (de ritas ovanpå), så
// gäller det den — och räknas inte som ett klick på grannstaden intill.
function stadVid(pt) {
  const ritad = stadRadiePx(map.getZoom()) + 2;   // cirkeln med kantlinje
  const nara = ritad + TRYCKMARGINAL;
  const malGid = seterraTarget ? seterraTarget.gid : null;
  let bast = null, bastD = Infinity, malD = Infinity, iKlar = false, iOppen = false;
  for (const gid of stadRunda) {
    const d = stadAvstand(gid, pt);
    if (d === Infinity) continue;
    if (revealed.has(gid)) { if (d <= ritad) iKlar = true; continue; }
    if (d <= ritad) iOppen = true;
    if (d > nara) continue;
    if (d < bastD) { bastD = d; bast = gid; }
    if (gid === malGid) malD = d;
  }
  if (iKlar && !iOppen) return null;
  if (bast !== null && malD - bastD <= STAD_SAMMA_PX) return malGid;
  return bast;
}
// dubbelklick på en stad man just hittat: andra klicket ska inte bli ett
// svar på nästa fråga (Rom och Vatikanstaten ligger ovanpå varandra)
let stadSparr = 0;
// ✨-knappens blinkning (se längre ner). Stoppas när man byter läge eller
// Länder/Huvudstäder mitt i en blinkning: annars kan länder fastna gula.
let blinkKvarTimer = null, blinkKvarGids = [];
function stoppaBlinkKvar() {
  if (blinkKvarTimer === null) return;
  clearInterval(blinkKvarTimer);
  blinkKvarTimer = null;
  for (const gid of blinkKvarGids) { setLand(gid, { tips: false }); setStad(gid, { tips: false }); }
  blinkKvarGids = [];
}
function resetOverlays() {
  for (const c of COUNTRIES) coverCountry(c.gid);
  revealed.clear();
  flatDirty();
}

// ══════════════════════════════════
// Dataladdning
// ══════════════════════════════════
// ?v=N på alla resurser som ändras vid deploy: mobilwebbläsare och CDN:er
// cachar hårt, och en gammal glob-spel.js mot nya datafiler gav trasiga
// halvlägen (döda flikar/klick). V bumpas i EN konstant här och i
// glob.html:s skriptreferens — aldrig fler handbumpade URL:er.
const V = '128';
// På *.githack.com (förhandslänkar) klarar proxyn varken stora filer eller
// range-requests pålitligt — datafilerna hämtas då direkt från GitHubs
// råfilsserver (206 + CORS verifierat). /ägare/repo/gren läses ur sidans URL.
const RAW_BAS = (() => {
  if (!/\.githack\.com$/.test(location.hostname)) return '';
  const p = location.pathname.split('/');   // ['', ägare, repo, …gren, 'glob.html']
  return p.length >= 4 ? 'https://raw.githubusercontent.com/' + p.slice(1, -1).join('/') + '/' : '';
})();
const dataUrl = f => RAW_BAS + f;
async function fetchJson(path) {
  const r = await fetch(dataUrl(path));
  if (!r.ok) throw new Error(path + ' → HTTP ' + r.status);
  return r.json();
}
// v3: arkivet bakades om (Kaspiska havets gula flisor bort, Iran fick
// pupiller). Både URL:en OCH service workerns cachenamn måste bytas —
// annars serverar den gamla rutor för evigt.
const TILE_URL = dataUrl('tiles/world.pmtiles?v=3');
// USA:s delstater: eget litet arkiv (≈5 MB) som bara strömmas när man går
// in i delstatsregionen — världskartan och världstestet påverkas inte alls
// Den engelska sidan har 12 omritade delstater och därmed eget arkiv och
// egna klickytor/gränser/utstickare (usa-en-*, make-tiles --lang en), med
// samma geometri och gid:ar som de svenska. Bumpa usa-en-versionen när
// usa-en.pmtiles bakas om (tiles/** cachas i ett år).
const USA_FILER = {
  sv: { data: 'usa', tiles: 'tiles/usa.pmtiles?v=10' },
  en: { data: 'usa-en', tiles: 'tiles/usa-en.pmtiles?v=2' },
}[SPRAK.lang];
const USA_TILE_URL = dataUrl(USA_FILER.tiles);
const USA_GID = 1000;   // delstaternas id-bas (världens länder ligger under)
// världens USA-yta läcker in i Mexiko där Mexikos konst inte når ut —
// i delstatsregionen målas de remsorna gröna (postprocess-usa-data.py)
const USA_REMSA_GID = 1999;
// havsmasken runt USA: döljer delstatskonst som hamnat utanför kusten
const USA_MASK_GID = 1998;
let usaLaddad = null;   // promise: klickytor/markörer/gränser + kartlager
// delstatskonst som medvetet sticker ut över grannlandet (Pennsylvanias
// penna in i Ontario): egen bild ovanpå grannens gröna, synlig bara när
// delstaten är avslöjad. [{ gid, lager }]
let usaUtstickare = [];
// kantbandens andra halva mot en grannstat (kant: 2): gid → de bitar där
// delstaten är den ena eller andra parten, {id, gid, granne}
let usaInreKant = new Map();
let pmArchive = null;   // hela arkivet i minnet (fylls i bakgrunden)
let pmStream = null;    // strömmande instans tills nedladdningen är klar
let protocol = null;    // maplibre-pmtiles-protokollet (sätts i initMap)
function pmSource() {
  if (pmArchive) return pmArchive;
  if (!pmStream) pmStream = new pmtiles.PMTiles(TILE_URL);
  return pmStream;
}
// Hela arkivet (≈45 MB) hämtas i BAKGRUNDEN: spelet startar direkt med
// range requests (bara de rutor som syns laddas — en handfull för en
// region) och växlar till minnesversionen när nedladdningen är klar, så
// att globen sedan snurrar utan att rutor laddar i kanterna.
// Hela 45 MB-arkivet förladdas först när besökaren visar ENGAGEMANG —
// varje nyfiken förbiflygare ska inte kosta full bandbredd. Återbesökare
// har arkivet gratis i service workerns cache och förladdar direkt.
let forladdningStartad = false;
function startaForladdning() {
  // en sida som bara har en region (engelska USA) strömmar världens rutor
  if (forladdningStartad || SPRAK.startRegion) return;
  forladdningStartad = true;
  const ansl = navigator.connection || {};
  const sparsam = !!ansl.saveData || /(^|-)2g$/.test(ansl.effectiveType || '');
  if (sparsam) return;   // datasnåla lägen strömmar alltid på begäran
  preloadTiles(p => {
    const procent = document.getElementById('ladd-procent');
    const text = p < 1 ? `Målar jordgloben … ${Math.round(p * 100)} %` : '';
    if (procent && !document.getElementById('ladd-skarm').classList.contains('klar')) {
      procent.textContent = text || 'Nästan klart …';
    }
    const el = document.querySelector('.start-hint');
    if (el && document.body.classList.contains('startlage')) {
      el.textContent = text || 'Snurra på jordgloben — och klicka på en världsdel för att börja träna!';
    }
  });
}

async function preloadTiles(onProgress) {
  try {
    const resp = await fetch(TILE_URL);
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const total = +resp.headers.get('Content-Length') || 0;
    const reader = resp.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total && onProgress) onProgress(got / total);
    }
    const buf = new Uint8Array(got);
    let o = 0;
    for (const c of chunks) { buf.set(c, o); o += c.length; }
    pmArchive = new pmtiles.PMTiles({
      getKey: () => TILE_URL,
      getBytes: async (offset, length) => ({ data: buf.buffer.slice(offset, offset + length) }),
    });
    if (protocol) protocol.add(pmArchive);   // efterföljande rutor tas ur minnet
  } catch (e) {
    console.warn('Bakgrundsladdningen misslyckades – fortsätter strömma.', e);
  }
}

async function loadRegions() {
  regionsGj = await fetchJson('assets/art-regions.json?v=' + V);
  for (const f of regionsGj.features) {
    // dekordelar (Malaysias ögon/spröt i havet) delar id med sitt land men
    // huvudfeaturen ska äga uppslagen
    if (f.properties.dekor) continue;
    featureByFilename.set(f.properties.key.split('/')[1], f);
    featureByGid.set(f.id, f);
  }
}

// ── Startsidan: klick på en världsdel på globen öppnar dess träningsläge ──
// nyckelns prefix (europa/ukraina → europa) pekar ut världsdelen; bara
// riktiga regioner räknas (Grönland/Antarktis m.fl. har inga spellägen)
function startRegionSlug(gid) {
  const f = featureByGid.get(gid);
  const slug = f && f.properties.key.split('/')[0];
  return slug && KAMERA[slug] && slug !== 'world' ? slug : null;
}
const regionGidsCache = new Map();
function regionGids(slug) {
  if (!regionGidsCache.has(slug)) {
    regionGidsCache.set(slug, regionsGj.features
      .filter(f => !f.properties.dekor && f.properties.key.split('/')[0] === slug)
      .map(f => f.id));
  }
  return regionGidsCache.get(slug);
}
// hover-glansen på hela världsdelen sätts DIREKT i kartans feature-state
// (inte via setLand): den är flyktig och ska inte fastna i speltillståndet
let startHoverSlug = null;
function sattStartHover(slug, pa) {
  if (!slug || !map) return;
  for (const gid of regionGids(slug)) {
    try { map.setFeatureState({ source: 'regioner', id: gid }, { hover: pa }); } catch (e) {}
  }
}
function slappStartHover() {
  sattStartHover(startHoverSlug, false);
  startHoverSlug = null;
}

// Markörerna: badge-ländernas RIKTIGA former + alla länders mittpunkter.
// De överritade småstaternas bilder har inte landets form — när ett sådant
// land är täckt döljs bilden med havsfärg och man ser i stället den riktiga
// formen och en klickbar prick (ring för utspridda ö-nationer).
let markersGj = { type: 'FeatureCollection', features: [] };
let markerPts = [];             // {gid, lng, lat, omfang, spridd, _vis}
async function loadMarkers() {
  try {
    markersGj = await fetchJson('assets/art-markers.json?v=' + V);
    markerPts = markersGj.features
      .filter(f => f.geometry.type === 'Point')
      .map(f => ({ gid: f.id, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1],
                   omfang: f.properties.omfang, smal: f.properties.smal,
                   badge: f.properties.badge ? 1 : 0, tackradie: f.properties.tackradie,
                   spridd: f.properties.spridd ? 1 : 0, _vis: null }));
  } catch (e) { console.warn('kunde inte läsa art-markers.json', e); }
}

// ── Huvudstäderna (bara svenska sajten) ──
// assets/huvudstader.json: svenskt landnamn → huvudstad, plats och Jonas
// minnesregel ur kursen "Skaffa ett superminne!". Visas på landets kort och
// som en prick med namn när landet är avtäckt i utforska-läget. Saknas
// filen syns bara ingen huvudstad — spelet fungerar som förut. Samma sak
// innan huvudstäderna är släppta (sprak.js SLAPPT): filen hämtas inte, och
// allt som bygger på HUVUDSTAD (växlarnas knapp, kortets huvudstadsruta,
// städernas prickar, ▶-filmen, rundturens steg) håller sig borta.
// v121 (Jonas): där huvudstäderna tipsas om, och i Utforskas tips när man
// går in på Huvudstäder, finns länken "Se en video om hur det funkar." till
// hans huvudstadsvideo (Sydamerika), som spelas i sidans videoruta.
const HUVUDSTAD_VIDEO = { text: 'Se en video om hur det funkar.', id: 'XXEq3nzAEWc' };
// Jonas film där man lär sig alla USA:s delstater: en på svenska och en på
// engelska (allusstates). Länkas i Utforskas ruta i USA (uppdateraOrdval),
// på startknappen och med ▶ i spelvyn (regionVideo läser startknappen).
const USA_VIDEO = {
  id: SPRAK.lang === 'sv' ? 'upoY8oEWyGY' : '06CC0BhTVQI',
  text: SPRAK.t('Se videon där du lär dig alla delstater!'),
};
// v124 (Jonas): den som kommer in i USA första gången (allusstates.com,
// jonasgeografi.se/usa, en länk eller startknappen) ser filmen först, med
// "Till spelet ▸" under och (v125) rubriken "Se en video om delstaterna"
// ovanför, så att man förstår vad det är medan filmen laddar. En gång per enhet: nyckeln sätts när filmen visas,
// också när man själv har spelat den med ▶ (oppnaVideo).
const USA_VIDEO_SEDD = 'usa-video-sedd';
const HUVUDSTAD = new Map();    // svenskt landnamn → {huvudstad, association, not, lat, lon}
const huvudstadGj = { type: 'FeatureCollection', features: [] };
let huvudstadPts = [];          // {gid, lng, lat, namn} för väggkartan
const stadPunkt = new Map();    // gid → {lng, lat}: stadsklickens träffräkning
async function loadHuvudstader() {
  if (SPRAK.lang !== 'sv' || !SPRAK.slappt('huvudstader')) return;
  try {
    const d = await fetchJson('assets/huvudstader.json?v=' + V);
    // landets gid ur markörerna (samma namn som regionernas namn)
    const gidAv = new Map(markersGj.features.filter(f => f.geometry.type === 'Point')
      .map(f => [f.properties.namn, f.id]));
    for (const h of d.huvudstader) {
      HUVUDSTAD.set(h.land, h);
      const gid = gidAv.get(h.land);
      if (gid === undefined) continue;
      // kartan är tecknad: där den riktiga punkten hamnar på fel bild
      // (Valletta på Siciliens, kuststäder ute i havet) har filen en
      // plats PÅ landets bild (tools/huvudstad-platser.mjs)
      const [lng, lat] = h.karta || [h.lon, h.lat];
      huvudstadGj.features.push({ type: 'Feature', id: gid, properties: { gid, namn: h.huvudstad },
        geometry: { type: 'Point', coordinates: [lng, lat] } });
      huvudstadPts.push({ gid, lng, lat, namn: h.huvudstad });
      stadPunkt.set(gid, { lng, lat });
    }
  } catch (e) { console.warn('kunde inte läsa huvudstader.json', e); }
}
// Innan huvudstäderna är släppta finns deras knappar och rutor inte ens i
// sidan: växlarna blir Länder | Flaggor (allt nedan tål att de saknas)
if (!SPRAK.slappt('huvudstader')) {
  for (const sel of ['#fraga-val [data-fraga="huvudstad"]', '#utforska-val [data-utforska="huvudstad"]',
    '#utforsk-bild-rad', '#stad-bilder-btn', '#info-hs']) document.querySelector(sel)?.remove();
}
function huvudstadFor(c) {
  if (!c || c.gid >= USA_GID) return null;
  return HUVUDSTAD.get(c.namnSv || c.flaggNamn) || null;
}
// Huvudstadsläget går bara att spela där VARJE land i rundan har en
// huvudstad (annars skulle frågan visa landets namn), aldrig i en
// kompisutmaning (länken bär inget läge) och bara på svenska sajten
// (HUVUDSTAD är tom på engelska). Texterna är vanlig svenska, inte
// SPRAK.t: de syns aldrig på engelska.
function huvudstadKanSpelas() {
  return HUVUDSTAD.size > 0 && !aktivUtmaning && COUNTRIES.length > 0
    && COUNTRIES.every(c => huvudstadFor(c));
}
// Flaggläget: samma villkor, och varje land i rundan måste ha en riktig
// flagga (assets/flaggor, en svg per kod i FLAGG_ISO). Delstaterna har inga.
function flaggaKanSpelas() {
  // aktivSlug: på väg ut till startsidan (eller världsvalet) ligger förra
  // regionens länder kvar i COUNTRIES — ingen tavla och ingen växel då
  return SPRAK.lang === 'sv' && !aktivUtmaning && !!aktivSlug && COUNTRIES.length > 0
    && COUNTRIES.every(c => flaggKod(c));
}
// Läget för rundan (Länder/Huvudstäder/Flaggor) och växelns knappar. En
// knapp vars läge inte går att spela här göms; går inget av dem göms hela
// växeln (USA, engelska sajten, kompisutmaningar). Utforska har en egen
// växel (#utforska-val, uppdateraUtforskStader); här sätts bara om dess
// val Flaggor visar flaggtavlan.
function uppdateraHuvudstadslage() {
  const quiz = currentMode !== 'explore';
  const kanHs = quiz && huvudstadKanSpelas();
  const kanFlagga = quiz && flaggaKanSpelas();
  huvudstadslage = kanHs && villFraga === 'huvudstad';
  flagglage = kanFlagga && villFraga === 'flagga';
  utforskaFlaggor = !quiz && utforskVal() === 'flagga';
  if (flagglage || utforskaFlaggor) { laddaFlaggbilder(); forladdaFlaggor(); }
  uppdateraHsKey();
  const vx = document.getElementById('fraga-val');
  if (vx) {
    vx.style.display = kanHs || kanFlagga ? '' : 'none';
    const aktiv = fragaLage();
    let synliga = 0;
    vx.querySelectorAll('.fraga-btn').forEach(b => {
      const f = b.dataset.fraga;
      const dold = (f === 'huvudstad' && !kanHs) || (f === 'flagga' && !kanFlagga);
      b.style.display = dold ? 'none' : '';
      if (!dold) synliga++;
      const pa = f === aktiv;
      b.classList.toggle('active', pa);
      b.setAttribute('aria-pressed', pa ? 'true' : 'false');
    });
    // tre knappar: rubrikraden blir lite tätare (glob.html .tre-val) —
    // bara då, så att två knappar och engelska sajten ser ut som förut
    vx.closest('.info-header')?.classList.toggle('tre-val', !!(kanHs || kanFlagga) && synliga === 3);
  }
  uppdateraStadBildKnapp();
  uppdateraQuizTexter();
  window.flaggtavla?.uppdatera();      // tavlan eller globen
  window.flaggblixt?.uppdatera();      // Flaggblixtens knappar (och stäng den vid lägesbyte)
  uppdateraSpelVideo();
}
// vad rundan som pågår frågar efter
const fragaLage = () => huvudstadslage ? 'huvudstad' : flagglage ? 'flagga' : 'land';
// "Visa landbilder" i stadsläget: syns bara där, och visar sitt läge
function uppdateraStadBildKnapp() {
  const k = document.getElementById('stad-bilder-btn');
  if (!k) return;
  k.style.display = stadslage && currentMode !== 'explore' ? '' : 'none';
  k.classList.toggle('pa', stadBilder);
  const txt = k.querySelector('span');
  if (txt) txt.textContent = stadBilder ? 'Dölj landbilder' : 'Visa landbilder';
}
const flera = hs => hs.huvudstad.includes(' / ');      // Bolivia, Sydafrika
// det quizet frågar efter: landets namn, eller huvudstaden
function promptNamn(c) {
  const hs = huvudstadslage ? huvudstadFor(c) : null;
  return hs ? hs.huvudstad : c.name;
}
const ordFragor = () => huvudstadslage ? 'huvudstäder' : flagglage ? 'flaggor' : ordLander();
// huvudstadsrutan i quizets feedback (samma utseende som på landets kort).
// Vid rätt svar står huvudstaden redan i rubriken, så där räcker regeln.
function huvudstadRuta(hs, medRubrik) {
  if (!hs || !(medRubrik || hs.association || hs.not)) return '';
  return '<div class="hs-box">' +
    (medRubrik ? `<div class="hs-rubrik">🏛️ ${flera(hs) ? 'Huvudstäder' : 'Huvudstad'}: <strong>${escHtml(hs.huvudstad)}</strong></div>` : '') +
    (hs.association ? `<div class="hs-regel">${minnesHtml(hs.association)}</div>` : '') +
    (hs.not ? `<div class="hs-not">${escHtml(hs.not)}</div>` : '') + '</div>';
}
// quizets fasta texter för läget (rubriken ovanför frågan, tipset i
// sidhuvudet). Länder-texterna är exakt de som switchMode/uppdateraOrdval
// skriver, så länderquizet ser ut som förut.
function uppdateraQuizTexter() {
  if (currentMode === 'explore') return;
  const ho = document.getElementById('hitta-ord');
  if (flagglage) {
    if (ho) ho.textContent = 'Klicka på flaggan för:';
    // (tipset i sidhuvudet har fast bredd på datorn, glob.html .header-hint:
    // det här ska rymmas på en rad som Huvudstädernas längsta)
    headerHint.textContent = bildlage ? 'Klicka på rätt flagga – den blir Jonas minnesbild!'
                                      : 'Klicka på rätt flagga!';
    return;
  }
  if (huvudstadslage) {
    if (ho) ho.textContent = stadslage ? 'Klicka på huvudstaden:' : 'Hitta landet med huvudstaden:';
    headerHint.textContent = stadslage ? 'Klicka på den vita cirkeln där huvudstaden ligger!'
      : bildlage ? 'Bilderna hjälper dig — klicka på landet med huvudstaden!'
      : 'Klicka på landet som har huvudstaden!';
    return;
  }
  if (ho) ho.textContent = aktivSlug === 'usa' ? SPRAK.t('Hitta denna delstat:') : SPRAK.t('Hitta detta land:');
  headerHint.textContent = bildlage
    ? SPRAK.t('Bilderna hjälper dig — klicka på rätt {delstat}!',
        { delstat: aktivSlug === 'usa' ? SPRAK.t('delstat') : SPRAK.t('land') })
    : SPRAK.t('Klicka där du tror {landet} är!', { landet: ordLandet() });
}
// Huvudstädernas prickar och namn syns bara på avtäckta länder i
// utforska-läget (i quizen skulle namnen skymma länder man letar efter).
// Filtret byts högst en gång per bildruta: ett dolt namn med opacitet 0
// skulle annars ändå ta plats och knuffa bort grannarnas namn.
function synligaHuvudstader() {
  if (currentMode !== 'explore' || document.body.classList.contains('startlage')) return [];
  if (utforskStadLage()) return [];   // städerna har sina namnrutor (stad-etikett)
  return [...revealed].filter(g => g < USA_GID && aktivByGid.has(g));
}
let hsDirtyFlag = false;
function huvudstadDirty() {
  if (!huvudstadGj.features.length) return;
  flatDirty();
  if (hsDirtyFlag || !map) return;
  hsDirtyFlag = true;
  requestAnimationFrame(() => {
    hsDirtyFlag = false;
    if (!map.getLayer('huvudstad-prick')) return;
    const f = ['in', ['get', 'gid'], ['literal', synligaHuvudstader()]];
    map.setFilter('huvudstad-prick', f);
    map.setFilter('huvudstad-namn', f);
    // stadsläget: de obesvarade städerna överst, de besvarade under dem.
    // Småländernas cirklar (prickar) göms under tiden — de ser ut som
    // städernas och skulle bara förvirra. Med synligheten, inte filtret:
    // laddaUsa kopierar prickarnas filter och färger till usa-prickar.
    // Utforska: alla städer är vita cirklar, upptäckta som oupptäckta; en
    // upptäckt stad får en vit namnruta bredvid (stad-etikett). Ringen
    // runt cirkeln man pekar på (stad-ring) tänds av hover-tillståndet.
    const quiz = stadKlickLage(), utf = !quiz && utforskStadLage();
    const runda = quiz ? [...stadRunda] : utf ? COUNTRIES.map(c => c.gid) : [];
    const lista = gids => ['in', ['get', 'gid'], ['literal', gids]];
    if (map.getLayer('stad-mal')) {
      map.setFilter('stad-mal', lista(utf ? runda : runda.filter(g => !revealed.has(g))));
      map.setFilter('stad-klar', lista(quiz ? runda.filter(g => revealed.has(g)) : []));
      map.setFilter('stad-ring', lista(runda));
      map.setFilter('stad-etikett', lista(utf ? runda.filter(g => revealed.has(g)) : []));
      map.setFilter('stad-hinder', lista(utf ? runda : []));
    }
    map.setLayoutProperty('prickar', 'visibility', runda.length ? 'none' : 'visible');
  });
}

// ── USA:s delstater: laddas först när regionen öppnas ──
// Klickytor, prickar och gränser läggs som en egen källfamilj (usa-*) med
// KOPIOR av världslagren — identiskt utseende, men de kan tändas/släckas
// utan att röra världen. Delstatskonsten (usa.pmtiles) ritas ovanpå
// världsarkivets USA-bild när lagren är tända.
function laddaUsa() {
  if (usaLaddad) return usaLaddad;
  // cachas BARA vid framgång (som loadRegionConfig) — en nätblipp får inte
  // göra delstatsregionen obrukbar för resten av sessionen
  const forsok = (async () => {
    const [reg, mark, grans, utst] = await Promise.all([
      fetchJson(`assets/${USA_FILER.data}-regions.json?v=` + V),
      fetchJson(`assets/${USA_FILER.data}-markers.json?v=` + V),
      fetchJson(`assets/${USA_FILER.data}-borders.json?v=` + V),
      fetchJson(`assets/${USA_FILER.data}-utstickare.json?v=` + V).catch(() => []),
    ]);
    usaInreKant = new Map();
    for (const f of reg.features) {
      if (f.properties.kant === 2) {
        const bit = { id: f.id, gid: f.properties.gid, granne: f.properties.granne };
        for (const g of [bit.gid, bit.granne]) {
          if (!usaInreKant.has(g)) usaInreKant.set(g, []);
          usaInreKant.get(g).push(bit);
        }
      }
      // dekordelar (konst målad i havet) och kantbanden delar id med sin
      // delstat (eller har egna) men huvudfeaturen ska äga uppslagen;
      // remsorna är ingen delstat alls
      if (f.properties.dekor || f.properties.remsa || f.properties.mask ||
          f.properties.kant || f.properties.sjo) continue;
      featureByFilename.set(f.properties.key.split('/')[1], f);
      featureByGid.set(f.id, f);
    }
    map.addSource('usa-art', {
      type: 'raster', url: 'pmtiles://' + USA_TILE_URL, tileSize: 256 });
    map.addSource('usa-regioner', { type: 'geojson', data: reg });
    map.addSource('usa-markorer', { type: 'geojson', data: mark });
    map.addSource('usa-borders', { type: 'geojson', data: grans });
    // klona världslagren: samma paint-uttryck, ny källa, dolda tills regionen
    // öppnas. Ordningen (understa först) ger samma stapling som världens.
    const klona = (fran, till, kalla, fore) => {
      const l = JSON.parse(JSON.stringify(
        map.getStyle().layers.find(x => x.id === fran)));
      l.id = till; l.source = kalla;
      l.layout = Object.assign(l.layout || {}, { visibility: 'none' });
      map.addLayer(l, fore);
    };
    // delstatskonsten läggs under världens täcke (grannarnas gröna yta
    // döljer konst som spiller över gränsen), delstatstäcket ovanpå det.
    // Täcket är klippt till världens målade USA-yta och usa-borders har en
    // yttre kontur ur samma geometri; världens linjer längs USA-kanten
    // (usakant) släcks i regionen, så varje kant får exakt en linje
    klona('art', 'usa-art', 'usa-art', 'cover');
    // havsfärg över konstrester utanför kusten (direkt ovanpå konsten)
    map.addLayer({ id: 'usa-mask', type: 'fill', source: 'usa-regioner',
      filter: ['==', ['get', 'mask'], 1], layout: { visibility: 'none' },
      paint: { 'fill-color': '#123050', 'fill-antialias': false } }, 'cover');
    klona('cover', 'usa-cover', 'usa-regioner', 'borders');
    map.setFilter('usa-cover', ['all', ['!', ['has', 'kant']], ['!', ['has', 'sjo']]]);
    // de stora sjöarna: världskartan har dem som land (USA och Kanada möts
    // mitt i sjön), men delstaterna slutar vid den riktiga stranden som på
    // den platta kartan. Sjön målas i havsfärg ovanpå världens täcke
    // (Kanadas gröna halva) och under delstaternas täcke
    map.addLayer({ id: 'usa-sjo', type: 'fill', source: 'usa-regioner',
      filter: ['==', ['get', 'sjo'], 1], layout: { visibility: 'none' },
      paint: { 'fill-color': '#123050', 'fill-antialias': false } }, 'usa-cover');
    // jämntjock kant runt avslöjade delstater: teckningens egen kontur
    // klipptes bort eller åts upp där konsten inte nådde exakt fram till
    // kusten och gränsen, och mot en grannstat ägs gränsen ofta av grannens
    // bild. Ett band med samma tjocklek (geografiskt, som teckningens
    // linjer) ligger därför innanför delstatens kant och syns när bilden
    // syns. kant: 1 har delstatens id (feature-state följer med): hela
    // bredden mot havet, halva mot grannstaterna — två avslöjade grannar
    // ger en hel bredd tillsammans. kant: 2 är andra halvan mot EN granne,
    // med eget id; visaInreKant tänder den när delstatens bild syns men
    // grannens inte gör det. Under felblink och tips (rött/gult täcke) göms
    // bandet, och vid hover får det samma vita slöja (0,25) som bilden
    map.addLayer({ id: 'usa-kant', type: 'fill', source: 'usa-regioner',
      filter: ['has', 'kant'], layout: { visibility: 'none' },
      paint: {
        'fill-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#474747', '#0a0a0a'],
        'fill-opacity': ['case',
          ['==', ['get', 'kant'], 2], ['case', ['boolean', ['feature-state', 'vis'], false], 1, 0],
          ['any', ['boolean', ['feature-state', 'fel'], false],
                  ['boolean', ['feature-state', 'tips'], false]], 0,
          ['-', 1, DOLD_KONST]],
      } }, 'borders');
    klona('borders', 'usa-granser', 'usa-borders');
    klona('prickar', 'usa-prickar', 'usa-markorer');
    usaUtstickare = [];
    for (const u of utst) {
      const lager = 'usa-utst-' + u.gid;
      map.addSource(lager, { type: 'image', url: dataUrl(u.bild + '?v=' + V), coordinates: u['hörn'] });
      // byts direkt som delstatens bild (feature-state animeras aldrig)
      const direkt = { duration: 0, delay: 0 };
      map.addLayer({ id: lager, type: 'raster', source: lager, layout: { visibility: 'none' },
        paint: { 'raster-opacity': 0, 'raster-fade-duration': 0, 'raster-resampling': 'linear',
                 'raster-opacity-transition': direkt,
                 'raster-brightness-min-transition': direkt } },
        'usa-prickar');
      usaUtstickare.push({ gid: u.gid, lager });
    }
    // tillstånd satta innan lagren fanns (t.ex. återbesök) läggs på igen
    for (const [gid, t] of tillstand) {
      if (gid < USA_GID) continue;
      try {
        map.setFeatureState({ source: 'usa-regioner', id: gid }, t);
        map.setFeatureState({ source: 'usa-markorer', id: gid }, t);
        map.setFeatureState({ source: 'usa-borders', id: gid }, t);
      } catch (e) {}
    }
    for (const u of usaUtstickare) visaUtstickare(u.gid);
    for (const gid of usaInreKant.keys()) visaInreKant(gid);
  })();
  usaLaddad = forsok;
  forsok.catch(() => { usaLaddad = null; });
  return forsok;
}
// utstickarbilden syns exakt när delstatens bild syns (DOLD_KONST = 0) och
// följer täcket ovanpå den: borta under felblink och tips (rött/gult täcke),
// samma vita slöja vid hover (brightness-min 0,25 = vitt med 0,25 opacitet)
function visaUtstickare(gid) {
  const u = usaUtstickare.find(x => x.gid === gid);
  if (!u || !map || !map.getLayer(u.lager)) return;
  const t = landState(gid);
  const dold = t.gron || t.tackt || (t.svar || 0) >= 1 || t.fel || t.tips;
  map.setPaintProperty(u.lager, 'raster-opacity', dold ? 0 : 1);
  map.setPaintProperty(u.lager, 'raster-brightness-min', !dold && t.hover ? 0.25 : 0);
}
// syns delstatens bild? (samma villkor som DOLD_KONST, plus felblink och
// tips, när täcket är rött/gult)
function konstSyns(gid) {
  const t = landState(gid);
  return !(t.gron || t.tackt || (t.svar || 0) >= 1 || t.fel || t.tips);
}
// andra halvan av kanten mot en grannstat syns när delstatens bild syns men
// grannens inte gör det (täckt, grön, kvittofärgad): då blir kanten lika
// tjock som mot havet. Syns båda bilderna räcker de två första halvorna
function visaInreKant(gid) {
  const bitar = usaInreKant.get(gid);
  if (!bitar || !map) return;
  for (const b of bitar) {
    try {
      map.setFeatureState({ source: 'usa-regioner', id: b.id }, {
        vis: konstSyns(b.gid) && !konstSyns(b.granne),
        hover: !!landState(b.gid).hover,
      });
    } catch (e) { /* källan inte laddad än */ }
  }
}
function visaUsaLager(pa) {
  for (const id of ['usa-art', 'usa-mask', 'usa-sjo', 'usa-cover', 'usa-kant', 'usa-granser', 'usa-prickar',
                    ...usaUtstickare.map(u => u.lager)]) {
    // lagren finns inte förrän laddaUsa körts (MapLibre loggar ett fel i
    // stället för att kasta, så kolla först)
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', pa ? 'visible' : 'none');
  }
  // världens USA-kontur ersätts av delstaternas egen yttre kontur
  try { map.setFilter('borders', pa ? ['!=', ['get', 'usakant'], 1] : null); }
  catch (e) {}
}
// klick och hover frågar delstatslagren FÖRST när regionen är aktiv —
// de ligger överst och äger då USA-ytan
function spelLager() {
  return aktivSlug === 'usa'
    ? ['usa-prickar', 'usa-cover', 'usa-sjo', 'prickar', 'former', 'cover']
    : ['prickar', 'former', 'cover'];
}
// i delstatsregionen är världens USA-yta bara kuliss (konst under delstats-
// lagren) — träffar på den räknas som hav, aldrig som svar eller hover.
// Detsamma gäller dekordelar (konst målad i havet) så länge konsten är dold:
// då är de havsfärgade och ett klick där är ett klick i havet.
// De stora sjöarna (usa-sjo) är också hav: världskartan har Kanada under
// sjöns kanadensiska halva, men allt som ligger under sjön i ritordningen
// (träffarna kommer överst först) är dolt och räknas inte
function spelTraffar(hits) {
  const usa = aktivSlug === 'usa';
  const uv = usa ? featureByFilename.get('usa') : null;
  if (usa) {
    const sjo = hits.findIndex(h => h.properties && h.properties.sjo);
    if (sjo >= 0) hits = hits.slice(0, sjo);
  }
  return hits.filter(h => {
    if (usa && (h.id === USA_REMSA_GID || h.id === USA_MASK_GID || (uv && h.id === uv.id))) return false;
    if (h.properties && h.properties.dekor) {
      const t = landState(h.id);
      if (t.tackt || t.gron || (t.svar || 0) >= 1) return false;
    }
    return true;
  });
}

// Cirkeln har FAST storlek på kartan (geografiskt förankrad — den zoomar
// med kartan i stället för att krympa relativt den), med en minsta
// skärmstorlek så den alltid syns och går att trycka på utzoomat.
// ALLA cirklar har samma absoluta storlek på kartan — de zoomar med
// exakt som geografin, ingen minsta skärmstorlek som blåser upp dem
// utzoomat. Helt opaka: inget land ska skymta igenom.
const CIRKEL_GRAD = 0.6;   // radie i grader
// pricken finns bara på länder som är för små för att ses vid aktuell zoom
// (under så här många skärmpixlar) — större länder klarar sig utan. Spridda
// ö-nationer har alltid sin cirkel: atollerna syns aldrig hur man än zoomar.
const PRICK_SYNS_PX = 18;
// avlånga länder (Kuba! Gambia!) är "stora" på längden men bara några pixlar
// tjocka och går inte att träffa ändå — smal (tjockleken ur artgeometrin,
// yta/längsta axel) ger dem prick tills de är tjocka nog att tryckas på,
// så länge de inte redan dominerar vyn på längden
// 5,2 px: precis så tunt att fingret/pekaren inte kan träffa landmassan
// (Gambia 1, Syrien 2, Kuba 3, Israel 5) — Slovenien, Filippinerna,
// Malawi och Turkmenistan ligger strax över och klarar sig utan cirkel
const PRICK_SMAL_PX = 5.2;
const PRICK_SMAL_MAX = 120;
// pricken får aldrig krympa till en ohittbar fläck — det var precis så
// Jamaica "tappade sin pil" på översiktszoomarna — och aldrig växa till
// en jättefläck som slukar kartan när man zoomar in maximalt
const PRICK_MIN_RADIE = 5;
const PRICK_MAX_RADIE = 22;
// Vatikanstaten och San Marino är ritade som stora emblem MITT I Italien:
// de kan inte döljas med havsfärg, så deras cirkel görs i stället precis
// så stor att den sväljer hela konstblobben (tackradie, i grader). Då är
// det en CIRKEL man ser medan landet är dolt — inte konstverkets silhuett.
function prickRadiePx(zoomPx, m) {
  // zoomPx = kartpixlar per grad vid aktuell zoom/skala
  if (m && m.tackradie) return Math.max(PRICK_MIN_RADIE, m.tackradie * zoomPx);
  return Math.min(PRICK_MAX_RADIE, Math.max(PRICK_MIN_RADIE, CIRKEL_GRAD * zoomPx));
}
function prickSyns(m, zoomPx) {
  // emblemländer (konsten har inte landets form) och utspridda ö-nationer
  // behåller ALLTID sin cirkel — den är det enda som visar var landet
  // egentligen ligger, hur långt in man än zoomar
  if (m.spridd || m.badge) return true;
  if (m.omfang * zoomPx < PRICK_SYNS_PX) return true;
  return (m.smal || m.omfang) * zoomPx < PRICK_SMAL_PX &&
         m.omfang * zoomPx < PRICK_SMAL_MAX;
}
// GL-lagrets radie/kontur: ett stopp per zoomsteg där landet antingen får
// sin fasta kartradie (om det fortfarande är litet på skärmen) eller 0 —
// interpolationen mellan stoppen gör att pricken krymper bort mjukt
function prickStops(vardeFn) {
  const stops = [];
  for (let z = 0; z <= 10; z++) {
    const pxDeg = 512 * Math.pow(2, z) / 360;
    stops.push(z, ['case', ['boolean', ['feature-state', 'tackt'], false],
      ['case', ['any', ['==', ['get', 'spridd'], 1], ['==', ['get', 'badge'], 1]],
        vardeFn(true, pxDeg),
        ['case', ['any',
          ['<', ['get', 'omfang'], PRICK_SYNS_PX / pxDeg],
          ['all',
            ['<', ['coalesce', ['get', 'smal'], ['get', 'omfang']], PRICK_SMAL_PX / pxDeg],
            ['<', ['get', 'omfang'], PRICK_SMAL_MAX / pxDeg]]],
          vardeFn(false, pxDeg), 0]],
      0]);
  }
  return stops;
}


// ══════════════════════
// Flaggor: landnamn → emoji (ISO-koder; England/Skottland/Wales har egna
// emojiflaggor, Nordirland saknar och får GB)
// ══════════════════════
const FLAGG_ISO = { Afghanistan:'AF', Albanien:'AL', Algeriet:'DZ', Andorra:'AD', Angola:'AO',
  'Antigua & Barbuda':'AG', Argentina:'AR', Armenien:'AM', Australien:'AU', Azerbajdzjan:'AZ',
  Bahamas:'BS', Bahrain:'BH', Bangladesh:'BD', Barbados:'BB', Belgien:'BE', Belize:'BZ',
  Benin:'BJ', Bhutan:'BT', Bolivia:'BO', 'Bosnien-Hercegovina':'BA', Botswana:'BW',
  Brasilien:'BR', Brunei:'BN', Bulgarien:'BG', 'Burkina Faso':'BF', Burma:'MM', Burundi:'BI',
  'Centralafrikanska Republiken':'CF', Chile:'CL', Colombia:'CO', 'Costa Rica':'CR',
  Cypern:'CY', Danmark:'DK', 'Demokratiska Republiken Kongo':'CD', Djibouti:'DJ',
  Dominica:'DM', 'Dominikanska Republiken':'DO', Ecuador:'EC', Egypten:'EG',
  Ekvatorialguinea:'GQ', 'El Salvador':'SV', Elfenbenskusten:'CI', England:'gbeng',
  Eritrea:'ER', Estland:'EE', Eswatini:'SZ', Etiopien:'ET', Fiji:'FJ', Filippinerna:'PH',
  Finland:'FI', Frankrike:'FR', 'Franska Guyana':'GF', 'Förenade Arabemiraten':'AE',
  Gabon:'GA', Gambia:'GM', Georgien:'GE', Ghana:'GH', Grekland:'GR', Grenada:'GD',
  Guatemala:'GT', Guinea:'GN', 'Guinea-Bissau':'GW', Guyana:'GY', Haiti:'HT', Honduras:'HN',
  Indien:'IN', Indonesien:'ID', Irak:'IQ', Iran:'IR', Irland:'IE', Island:'IS', Israel:'IL',
  Italien:'IT', Jamaica:'JM', Japan:'JP', Jemen:'YE', Jordanien:'JO', Kambodja:'KH',
  Kamerun:'CM', Kanada:'CA', 'Kap Verde':'CV', Kazakstan:'KZ', Kenya:'KE', Kina:'CN',
  Kirgizistan:'KG', Kiribati:'KI', Komorerna:'KM', 'Kongo-Brazzaville':'CG', Kosovo:'XK',
  Kroatien:'HR', Kuba:'CU', Kuwait:'KW', Laos:'LA', Lesotho:'LS', Lettland:'LV',
  Libanon:'LB', Liberia:'LR', Libyen:'LY', Liechtenstein:'LI', Litauen:'LT', Luxembourg:'LU',
  Madagaskar:'MG', Makedonien:'MK', Nordmakedonien:'MK', Malawi:'MW', Malaysia:'MY', Maldiverna:'MV', Mali:'ML',
  Malta:'MT', Marocko:'MA', 'Marshallöarna':'MH', Mauretanien:'MR', Mauritius:'MU',
  Mexiko:'MX', Mikronesien:'FM', Mocambique:'MZ', Moldavien:'MD', Monaco:'MC',
  Mongoliet:'MN', Montenegro:'ME', Namibia:'NA', Nauru:'NR', 'Nederländerna':'NL',
  Nepal:'NP', Nicaragua:'NI', Niger:'NE', Nigeria:'NG', Nordirland:'GB', Nordkorea:'KP',
  Norge:'NO', 'Nya Zeeland':'NZ', Oman:'OM', Pakistan:'PK', Palau:'PW', Palestina:'PS',
  Panama:'PA', 'Papua Nya Guinea':'PG', Paraguay:'PY', Peru:'PE', Polen:'PL', Portugal:'PT',
  Qatar:'QA', 'Rumänien':'RO', Rwanda:'RW', Ryssland:'RU', 'Saint Kitts & Nevis':'KN',
  'Saint Lucia':'LC', 'Saint Vincent & Grenadinerna':'VC', Samoa:'WS', 'San Marino':'SM',
  'Sao Tome & Principe':'ST', Saudiarabien:'SA', Schweiz:'CH', Senegal:'SN', Serbien:'RS',
  Seychellerna:'SC', 'Sierra Leone':'SL', Singapore:'SG', Skottland:'gbsct', Slovakien:'SK',
  Slovenien:'SI', 'Solomonöarna':'SB', Somalia:'SO', Spanien:'ES', 'Sri Lanka':'LK',
  Sudan:'SD', Surinam:'SR', Sverige:'SE', Sydafrika:'ZA', Sydkorea:'KR', Sydsudan:'SS',
  Syrien:'SY', Tadzjikistan:'TJ', Taiwan:'TW', Tanzania:'TZ', Tchad:'TD', Thailand:'TH',
  Tjeckien:'CZ', Togo:'TG', Tonga:'TO', 'Trinidad & Tobago':'TT', Tunisien:'TN',
  Turkiet:'TR', Turkmenistan:'TM', Tuvalu:'TV', Tyskland:'DE', USA:'US', Uganda:'UG',
  Ukraina:'UA', Ungern:'HU', Uruguay:'UY', Uzbekistan:'UZ', Vanuatu:'VU',
  Vatikanstaten:'VA', Venezuela:'VE', Vietnam:'VN', Vitryssland:'BY', Belarus:'BY', 'Västsahara':'EH',
  Wales:'gbwls', Zambia:'ZM', Zimbabwe:'ZW', 'Österrike':'AT', 'Östtimor':'TL' };
function flagga(namn) {
  const kod = FLAGG_ISO[namn];
  if (!kod) return '';
  if (kod.length === 2) {
    return String.fromCodePoint(...[...kod].map(c => 0x1F1E6 + c.charCodeAt(0) - 65));
  }
  // subnationella flaggor (gbeng/gbsct/gbwls): svart flagga + tag-tecken
  return '\u{1F3F4}' + [...kod].map(c => String.fromCodePoint(0xE0000 + c.charCodeAt(0))) .join('') + '\u{E007F}';
}
// ── Riktiga flaggor och Jonas flaggbilder (bara svenska sajten) ──
// assets/flaggor/<kod>.svg: en riktig flagga per kod i FLAGG_ISO (källor i
// assets/flaggor/LICENSE). Flaggtavlan (flaggtavla.js) visar dem, och landets
// kort i utforska-läget och quizets svar visar dem. Delstaterna har inga.
// Flaggorna har ingen ?v: en flagga ändras nästan aldrig, och med ?v laddade
// varje ny version ner alla igen (service workern cachar per URL och rensar
// aldrig). Ändras en flagga får filen ett nytt namn.
function flaggKod(c) {
  if (!c || c.gid >= USA_GID) return null;
  return FLAGG_ISO[c.namnSv || c.flaggNamn] || null;
}
function flaggSrc(c) {
  const kod = flaggKod(c);
  return kod ? `assets/flaggor/${kod.toLowerCase()}.svg` : '';
}
// länder vars flaggor ser likadana ut (bara nyansen skiljer); de ligger i
// olika världsdelar, så det gäller bara världsquizet
const FLAGG_TVILLINGAR = [['ID', 'MC'], ['TD', 'RO']];
function flaggTvilling(a, b) {
  const ka = flaggKod(a), kb = flaggKod(b);
  return !!ka && !!kb && ka !== kb && FLAGG_TVILLINGAR.some(p => p.includes(ka) && p.includes(kb));
}
// flaggor som inte är 3:2 (platsen hålls med aspect-ratio medan de laddar):
// Schweiz och Vatikanstaten är kvadratiska, Nepal är en dubbelvimpel
const FLAGG_FORM = { ch: 'kvadrat', va: 'kvadrat', np: 'vimpel' };
// alt-texten säger inte landet: namnet står alltid intill
function flaggImg(c, klass) {
  const src = flaggSrc(c);
  const form = FLAGG_FORM[(flaggKod(c) || '').toLowerCase()];
  return src ? `<img class="${klass}${form ? ' ' + form : ''}" src="${src}" alt="Flagga" draggable="false">` : '';
}
// Rundans flaggor hämtas när rundan börjar (som landbilderna i
// preloadCountryImages): tavlan ska stå komplett direkt, och service
// workern får dem till offlineläget. Små SVG:er (ett par kB styck).
// Objekten sparas så att de inte städas bort.
const flaggForladdade = new Map();     // src → Image
function forladdaFlaggor() {
  for (const c of COUNTRIES) {
    const src = flaggSrc(c);
    if (!src || flaggForladdade.has(src)) continue;
    const i = new Image();
    i.decoding = 'async';
    i.src = src;
    flaggForladdade.set(src, i);
  }
}
// assets/flaggbilder.json: svenskt landnamn → Jonas minnesbild för flaggan
// (en tecknad bild där flaggans delar är scenen) och hans korta text. Den
// hämtas först när den behövs (flaggläget eller ett lands kort), och
// bilderna först när de visas. Fälten utöver bild och text:
//   h       bildens innehållshash (blir ?h=, så en URL bara byts när bilden gör det)
//   not     en rad till under texten
//   dolj, ledtrad  från v98, då frågan var flaggan och ledtråden inte fick
//           säga landet. Nu är frågan landets namn: de läses inte längre.
// En minnesbild som tecknas senare (för ett land som saknar en) läggs bara
// till i filen — tavlan, ledtråden och korten tar med den av sig själva.
const FLAGGBILD = new Map();     // svenskt landnamn → {bild, text, h, not}
let flaggbilderLofte = null;
function laddaFlaggbilder() {
  if (SPRAK.lang !== 'sv') return Promise.resolve();
  if (!flaggbilderLofte) {
    flaggbilderLofte = fetchJson('assets/flaggbilder.json?v=' + V).then(d => {
      for (const b of d.bilder) FLAGGBILD.set(b.land, b);
      flaggbilderLaddade();
    }).catch(e => {
      console.warn('kunde inte läsa flaggbilder.json', e);
      flaggbilderLofte = null;           // nästa behov försöker igen
    });
  }
  return flaggbilderLofte;
}
function flaggbildFor(c) {
  if (!c || c.gid >= USA_GID) return null;
  return FLAGGBILD.get(c.namnSv || c.flaggNamn) || null;
}
// URL:en till Jonas minnesbild (?h= byts bara när bilden gör det)
const flaggbildSrc = fb => fb.bild + (fb.h ? '?h=' + fb.h : '');
// Minnesbilden med Jonas hela text (och noten) under.
// ledtrad: quizets ledtråd och fel svar — utan minnesbild (ett land som
//   saknar en, eller innan filen hunnit laddas) blir det inget: i
//   ledtråden vore den riktiga flaggan ju själva svaret.
// annars (rätt svar, landets kort): utan minnesbild visas den riktiga
//   flaggan stor i stället.
function flaggMinneHtml(c, ledtrad) {
  const fb = flaggbildFor(c);
  if (!fb) return ledtrad ? '' : `<div class="flagg-minne utan-bild">${flaggImg(c, 'flagg-riktig')}</div>`;
  const text = escHtml(fb.text || '');
  const not = fb.not ? `<div class="flagg-not">${escHtml(fb.not)}</div>` : '';
  return '<div class="flagg-minne">' +
    `<img class="flagg-minnesbild" src="${escHtml(flaggbildSrc(fb))}" alt="Jonas minnesbild för flaggan" draggable="false">` +
    (text ? `<div class="flagg-minnestext">${text}</div>` : '') + not + '</div>';
}
// En minnesbild som inte går att hämta (offline innan den visats en gång)
// göms i stället för att synas som en trasig bild; texten står kvar.
// (error bubblar inte — fångas på vägen ner)
document.addEventListener('error', e => {
  const img = e.target;
  if (img instanceof HTMLImageElement && img.classList.contains('flagg-minnesbild')) {
    img.style.display = 'none';
  }
}, true);
// när flaggbilderna kommit: fyll i det som redan visas med reservflaggan
function flaggbilderLaddade() {
  if (flagglage && seterraTarget) {
    setHint(flaggMinneHtml(seterraTarget, true), 'flagga', seterraHintBox.style.display !== 'none');
  }
  if (activeCountry !== null && infoCard.classList.contains('active')) {
    const c = aktivByGid.get(activeCountry);
    if (c) visaFlaggRuta(c);
  }
}


// ══════════════════════
// Ljud: små syntplingar (inga filer behövs) + global mute-knapp
// ══════════════════════
let ljudAv = localStorage.getItem('ljud-av') === '1';
let audioCtx = null;
function spela(typ) {
  if (ljudAv) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const t = audioCtx.currentTime;
    if (typ === 'klick') {
      // mjukt "tick" när länder tänds/släcks i Utforska: en kort dämpad
      // brusstöt genom bandpass — som ett lätt knäpp, inte en pling
      const n = Math.round(audioCtx.sampleRate * 0.04);
      const buf = audioCtx.createBuffer(1, n, audioCtx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (n * 0.18));
      const src = audioCtx.createBufferSource();
      src.buffer = buf;
      const bp = audioCtx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2400; bp.Q.value = 1.4;
      const g = audioCtx.createGain();
      g.gain.value = 0.25;
      src.connect(bp); bp.connect(g); g.connect(audioCtx.destination);
      src.start(t);
      return;
    }
    const toner = typ === 'ratt' ? [[523.25, 0, .09], [659.25, .08, .09], [783.99, .16, .18]]
      : typ === 'fel' ? [[196, 0, .16], [155.56, .1, .22]]
      : [[523.25, 0, .12], [659.25, .1, .12], [783.99, .2, .12], [1046.5, .3, .34]];
    for (const [fr, st, len] of toner) {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = typ === 'fel' ? 'triangle' : 'sine';
      o.frequency.value = fr;
      g.gain.setValueAtTime(0.0001, t + st);
      g.gain.exponentialRampToValueAtTime(typ === 'fel' ? .2 : .16, t + st + .015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + st + len);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(t + st); o.stop(t + st + len + .05);
    }
  } catch (e) { /* ljud är aldrig kritiskt */ }
}
const ljudKnapp = document.getElementById('ljud-knapp');
function visaLjudlage() { if (ljudKnapp) ljudKnapp.textContent = ljudAv ? '🔇' : '🔊'; }
if (ljudKnapp) ljudKnapp.addEventListener('click', () => {
  ljudAv = !ljudAv;
  localStorage.setItem('ljud-av', ljudAv ? '1' : '0');
  visaLjudlage();
});
visaLjudlage();

const configCache = {};
// Andra språk: config.<lang>.json läggs ovanpå regionens svenska config.
// Överst name/overlay, per land (via filename) namn, texter och för de
// omritade delstaterna egen bild (file) och placering. namnSv behåller det
// svenska namnet: delarnas länderlistor och flaggorna slås upp på det.
function slaIhopConfig(raw, ov) {
  const ut = { ...raw };
  for (const k of ['name', 'overlay']) if (ov[k] != null) ut[k] = ov[k];
  const per = new Map((ov.countries || []).map(c => [c.filename, c]));
  ut.countries = raw.countries.map(c => {
    const filename = c.filename || c.file.replace('countries/', '').replace('.webp', '');
    return { ...c, ...(per.get(filename) || {}), filename, namnSv: c.name };
  });
  return ut;
}
async function loadRegionConfig(slug) {
  if (configCache[slug]) return configCache[slug];
  let raw = await fetchJson(`assets/${slug}/config.json?v=` + V);
  // översättningen måste komma med: ett nätfel kastas (och cachas inte),
  // annars fick resten av besöket den svenska configen
  if (SPRAK.lang !== 'sv' && SPRAK.tillat(slug)) {
    raw = slaIhopConfig(raw, await fetchJson(`assets/${slug}/config.${SPRAK.lang}.json?v=` + V));
  }
  configCache[slug] = raw;
  return raw;
}

// Spelbara länder för en region: config-länder som har en klickyta
function buildCountries(slug, raw) {
  const out = [];
  for (const c of raw.countries) {
    const filename = c.filename || c.file.replace('countries/', '').replace('.webp', '');
    const f = featureByFilename.get(filename);
    if (!f) { console.warn('ingen klickyta:', slug, filename); continue; }
    const namnSv = c.namnSv || c.name;
    out.push({
      name: c.name, namnSv, flaggNamn: namnSv, filename, slug, gid: f.id,
      desc: c.desc || '', assoc: c.imageAssociation || '',
      // andra språk: bilden ur configen (omritade delstater har egen fil)
      bild: SPRAK.lang === 'sv' ? null : `assets/${slug}/${c.file}?v=` + V,
    });
  }
  return out;
}

// ══════════════════════════════════
// MapLibre-globen
// ══════════════════════════════════
// lagerdefinitionen för städernas cirklar (två lager med samma utseende)
// Som på GeoGuessr: cirkeln man pekar på behåller sin färg men får en
// tjockare svart kant och en ljus ring runt sig (stadRingLager).
const STAD_ZOOM = fn => ['interpolate', ['linear'], ['zoom'],
  ...STAD_STOPP.flatMap(([z, r]) => [z, fn(r * STAD_SKALA, z)])];
const pekad = (ja, nej) => ['case', ['boolean', ['feature-state', 'hover'], false], ja, nej];
function stadLager(id) {
  return { id, type: 'circle', source: 'huvudstader',
    filter: ['in', ['get', 'gid'], ['literal', []]],
    paint: {
      'circle-radius': STAD_ZOOM(r => ['case',
        ['boolean', ['feature-state', 'tips'], false], r * 1.5, r]),
      'circle-color': ['case',
        ['boolean', ['feature-state', 'fel'], false], ROD,
        ['boolean', ['feature-state', 'tips'], false], GUL,
        ['match', ['coalesce', ['feature-state', 'svar'], 0],
          1, SVAR_FARG[1], 2, SVAR_FARG[2], 3, SVAR_FARG[3], 4, SVAR_FARG[4], '#ffffff']],
      'circle-stroke-color': '#0a0a0a',
      'circle-stroke-width': STAD_ZOOM((r, z) => {
        const kant = z <= 1.4 ? 1.5 : z <= 6 ? 1.5 + (z - 1.4) / 4.6 * 0.5 : 2 + (z - 6) / 3.5 * 0.5;
        return pekad(kant * 2, kant);
      }),
    } };
}
// ringen runt städernas cirkel man pekar på (under cirklarna; alla
// rundans städer finns i filtret, men ringen syns bara vid hover). På
// GeoGuessr är den ljusare än det gröna landet; här är länderna krämvita,
// så ringen är i stället mörk och genomskinlig.
function stadRingLager() {
  return { id: 'stad-ring', type: 'circle', source: 'huvudstader',
    filter: ['in', ['get', 'gid'], ['literal', []]],
    paint: {
      'circle-radius': STAD_ZOOM(r => r * 2 + 3),
      'circle-opacity': 0,
      'circle-stroke-color': '#16261c',
      'circle-stroke-width': STAD_ZOOM(r => Math.max(2.5, r * 0.5)),
      'circle-stroke-opacity': pekad(0.35, 0),
    } };
}
// Osynliga hinder på varje stad i Utforska + Huvudstäder: namnrutorna
// placeras aldrig över en cirkel (de hamnade annars bredvid fel stad, som
// Montevideos ruta mellan Buenos Aires och Santiago). Ryms ingen ruta
// väntar den tills man zoomat in; namnet syns ändå i rutan vid pekaren och
// på kortet. Ligger ÖVER stad-etikett: maplibre placerar de översta
// symbollagren först.
const HINDER_BILD = 'stad-hinder', HINDER_PX = 20;
function stadHinderLager() {
  return { id: 'stad-hinder', type: 'symbol', source: 'huvudstader',
    filter: ['in', ['get', 'gid'], ['literal', []]],
    layout: {
      'icon-image': HINDER_BILD,
      // cirkelns diameter med kanten, i bildens storlek
      'icon-size': STAD_ZOOM(r => 2 * (r + 3) / HINDER_PX),
      'icon-padding': 0,
      'icon-allow-overlap': true,
      'icon-ignore-placement': false,
    },
    paint: { 'icon-opacity': 0 } };
}
function laggTillHinderBild() {
  if (!map || map.hasImage(HINDER_BILD)) return;
  map.addImage(HINDER_BILD, { width: HINDER_PX, height: HINDER_PX,
    data: new Uint8Array(HINDER_PX * HINDER_PX * 4) });
}
// Utforska + Huvudstäder: en upptäckt stads vita namnruta bredvid cirkeln
// (som på GeoGuessr). Rutan är en töjbar bild (laggTillEtikettBild) som
// maplibre sträcker runt texten. Under cirklarna: en ruta får aldrig dölja
// en grannstads cirkel (Montevideo bredvid Buenos Aires). Krockar två rutor
// väljer maplibre en annan sida eller ett hörn, eller väntar tills man
// zoomat in.
function stadEtikettLager() {
  return { id: 'stad-etikett', type: 'symbol', source: 'huvudstader',
    filter: ['in', ['get', 'gid'], ['literal', []]],
    layout: {
      'text-field': ['get', 'namn'],
      'text-font': ['Segoe UI Semibold'],
      'text-size': ['interpolate', ['linear'], ['zoom'], 1.4, 13, 5, 15, 8, 17],
      // höger, vänster, under, över och de fyra hörnen, i em. Så långt ut att
      // rutan (texten plus 8/4 px luft och 1 px marginal) aldrig krockar med
      // stadens egen cirkel (stad-hinder, ±(r + 3) px) vid någon zoom, även
      // med pekskärmens större cirklar — annars väljs den sidan aldrig
      'text-variable-anchor-offset': [
        'left', [1.7, 0], 'right', [-1.7, 0], 'top', [0, 1.4], 'bottom', [0, -1.6],
        'top-left', [1.5, 1.35], 'bottom-left', [1.5, -1.5],
        'top-right', [-1.5, 1.35], 'bottom-right', [-1.5, -1.5]],
      'icon-padding': 1,
      'text-justify': 'auto',
      'text-max-width': 12,
      'text-padding': 1,
      'icon-image': ETIKETT_BILD,
      'icon-text-fit': 'both',
      'icon-text-fit-padding': [4, 8, 4, 8],
    },
    paint: {
      'text-color': '#16261c',
      'icon-opacity': 0.9,
    } };
}
// den vita rundade rutan bakom namnet: töjbar i mitten, hörnen ligger kvar
const ETIKETT_BILD = 'etikett-vit';
function laggTillEtikettBild() {
  if (!map || map.hasImage(ETIKETT_BILD)) return;
  const pr = 2, sida = 24, horn = 6, px = sida * pr, h = horn * pr;
  const duk = document.createElement('canvas');
  duk.width = px; duk.height = px;
  const g = duk.getContext('2d');
  g.fillStyle = '#ffffff';
  // en (enhets)pixel in från kanten: hela kantlinjen hamnar på duken
  const a = 1, z = px - 1;
  g.beginPath();
  g.moveTo(h, a); g.lineTo(px - h, a); g.arcTo(z, a, z, h, h - a);
  g.lineTo(z, px - h); g.arcTo(z, z, px - h, z, h - a);
  g.lineTo(h, z); g.arcTo(a, z, a, px - h, h - a);
  g.lineTo(a, h); g.arcTo(a, a, h, a, h - a);
  g.closePath(); g.fill();
  // tunn mörk kant: rutan ska synas mot de täckta ländernas krämvita
  g.strokeStyle = 'rgba(22, 38, 28, 0.35)'; g.lineWidth = 2;
  g.stroke();
  map.addImage(ETIKETT_BILD, g.getImageData(0, 0, px, px), {
    pixelRatio: pr, stretchX: [[h, px - h]], stretchY: [[h, px - h]], content: [0, 0, px, px] });
}
function initMap() {
  protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  if (pmArchive) protocol.add(pmArchive);

  map = new maplibregl.Map({
    container: 'spel-map',
    center: KAMERA.world.center,
    zoom: KAMERA.world.zoom,
    maxZoom: 9.5,
    clickTolerance: KLICKTOL,
    doubleClickZoom: false,
    attributionControl: { compact: true },
    style: {
      version: 8,
      projection: { type: 'globe' },
      sources: {
        art: {
          type: 'raster',
          url: 'pmtiles://' + TILE_URL,
          // rutorna är 512 px men deklareras som 256: MapLibre hämtar då
          // en zoomnivå djupare rutor för samma vy — konsten blir skarp
          // redan utzoomat i stället för suddig fram till nästa nivå
          tileSize: 256,
          attribution: SPRAK.t('Illustrationer © Jonas · Gränser: Natural Earth'),
        },
        borders: { type: 'geojson', data: dataUrl('assets/art-borders.json?v=' + V) },
        jorden: { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: {
          type: 'Polygon', coordinates: [[[-180, -89.9], [-180, 89.9], [180, 89.9],
                                          [180, -89.9], [-180, -89.9]]] } } },
        regioner: { type: 'geojson', data: regionsGj },
        markorer: { type: 'geojson', data: markersGj },
        huvudstader: { type: 'geojson', data: huvudstadGj },
      },
      layers: [
        // rymden bakom sfären; själva havet är en VEKTORSFÄR som syns
        // omedelbart — utan den är globen osynlig tills konst-tilesen
        // strömmat in (kan ta många sekunder på förhandslänkar/mobil)
        { id: 'bg', type: 'background', paint: { 'background-color': '#02060d' } },
        { id: 'hav', type: 'fill', source: 'jorden',
          paint: { 'fill-color': '#123050' } },
        { id: 'art', type: 'raster', source: 'art', paint: { 'raster-resampling': 'linear' } },
        // bildens antialiasing-frans (alfa < 128) ligger strax UTANFÖR
        // klickytan — en kantlinje i havsfärg sväljer den så inga
        // konturrester av den dolda bilden skymtar på havet. Linjen ligger
        // UNDER täcket: där dekorn möter landets egen yta (Kubas riktiga
        // form, Ecuadors kust) vinner täcket, och linjens yttre halva tar
        // ändå fransen ute i havet
        { id: 'cover-kant', type: 'line', source: 'regioner',
          filter: ['any',
            ['all', ['==', ['get', 'badge'], 1], ['==', ['get', 'hav'], 1]],
            ['==', ['get', 'dekor'], 1]],
          paint: {
            'line-color': '#123050',
            // bredare i stor zoom: bläckfransen runt dekorn (Kubas cigarr)
            // förstoras med kartan
            'line-width': ['interpolate', ['linear'], ['zoom'], 6, 3, 9.5, 6],
            'line-opacity': ['case',
              // dekordelarna förblir hav vid felblink/tips/hover — fransen
              // ska fortsätta döljas
              ['==', ['get', 'dekor'], 1], DOLD_KONST,
              ['any',
                ['boolean', ['feature-state', 'fel'], false],
                ['boolean', ['feature-state', 'tips'], false],
                ['boolean', ['feature-state', 'hover'], false]], 0,
              DOLD_KONST],
          },
          layout: { 'line-join': 'round' } },
        // täcket: badge-öar (bilden ligger i havet men har inte landets
        // form) döljs med HAVSFÄRG när de är täckta/gröna — den riktiga
        // formen och pricken nedanför visar var landet faktiskt finns.
        // Samma sak för dekordelar (Malaysias ögon och spröt är ritade i
        // havet): täckta ska de försvinna i havet, inte bli pappersformer.
        { id: 'cover', type: 'fill', source: 'regioner',
          paint: {
            // hover: landet LYSER UPP helt opakt (ljusgrönt/ljusgult) —
            // bilden under täcket får aldrig skymta, den visas först vid
            // klick. Havs-badges hålls havsfärgade även vid hover (deras
            // cirkel lyser i stället).
            'fill-color': ['case',
              // dekordelar blinkar aldrig rött/gult: medan konsten är dold
              // är de hav, och felklick/tips ska inte rita fram dem som
              // ränder ute i havet (North Carolinas fartstreck, Alaskas svans)
              ['==', ['get', 'dekor'], 1], '#123050',
              ['boolean', ['feature-state', 'fel'], false], ROD,
              ['boolean', ['feature-state', 'tips'], false], GUL,
              ['all', ['==', ['get', 'badge'], 1], ['==', ['get', 'hav'], 1]], '#123050',
              ['boolean', ['feature-state', 'hover'], false],
                ['case', ['boolean', ['feature-state', 'gron'], false], LJUSGRON,
                         ['boolean', ['feature-state', 'tackt'], false], HOVERGUL,
                         '#ffffff'],
              ['boolean', ['feature-state', 'gron'], false], GRON,
              // kvittotonen över besvarade länder i bildquizet
              ['==', ['coalesce', ['feature-state', 'svar'], 0], 1], SVAR_FARG[1],
              ['==', ['coalesce', ['feature-state', 'svar'], 0], 2], SVAR_FARG[2],
              ['==', ['coalesce', ['feature-state', 'svar'], 0], 3], SVAR_FARG[3],
              ['>=', ['coalesce', ['feature-state', 'svar'], 0], 4], SVAR_FARG[4],
              TACK],
            'fill-opacity': ['case',
              // havs-badges/dekordelar döljs i havet även när landet fått
              // sin kvittofärg — bara den riktiga formen ska bära färgen
              // (dekor även under felblink/tips, se fill-color)
              ['==', ['get', 'dekor'], 1], DOLD_KONST,
              ['boolean', ['feature-state', 'fel'], false], 0.92,
              ['boolean', ['feature-state', 'tips'], false], 0.92,
              ['all', ['==', ['get', 'badge'], 1], ['==', ['get', 'hav'], 1]], DOLD_KONST,
              ['boolean', ['feature-state', 'hover'], false],
                ['case', ['any', ['boolean', ['feature-state', 'gron'], false],
                                 ['boolean', ['feature-state', 'tackt'], false]], 1, 0.25],
              ['boolean', ['feature-state', 'gron'], false], 1,
              ['boolean', ['feature-state', 'tackt'], false], 1,
              ['>=', ['coalesce', ['feature-state', 'svar'], 0], 1], 1,
              0],
          } },
        // badge-ländernas RIKTIGA Natural Earth-form: medan landet är
        // täckt syns BARA cirkeln — formen visas först när landet
        // avslöjats (och som grön geografi i den gröna omvärlden)
        { id: 'former', type: 'fill', source: 'markorer',
          filter: ['==', ['get', 'form'], 1],
          paint: {
            'fill-color': ['case',
              ['boolean', ['feature-state', 'gron'], false], '#45b45e',
              // badge-öarnas riktiga form bär kvittofärgen helt opakt —
              // formen är för liten för en genomskinlig ton
              ['==', ['coalesce', ['feature-state', 'svar'], 0], 1], SVAR_FARG[1],
              ['==', ['coalesce', ['feature-state', 'svar'], 0], 2], SVAR_FARG[2],
              ['==', ['coalesce', ['feature-state', 'svar'], 0], 3], SVAR_FARG[3],
              ['>=', ['coalesce', ['feature-state', 'svar'], 0], 4], SVAR_FARG[4],
              TACK],
            'fill-opacity': ['case',
              ['boolean', ['feature-state', 'gron'], false], 1,
              ['boolean', ['feature-state', 'tackt'], false], 0,
              1],
            'fill-outline-color': '#0a0a0a',
          } },
        { id: 'borders', type: 'line', source: 'borders',
          paint: { 'line-color': '#0a0a0a', 'line-width': 1.5,
            // badge-blobbarnas och dekordelarnas konturer (egna features,
            // id = gid) släcks när landet är täckt/grönt/kvittofärgat —
            // bilden de ramar in är ju dold då
            'line-opacity': ['case',
              // riktiga kustlinjen för länder med förskjuten konst (Kuba):
              // syns bara medan bilden är dold, som täckets riktiga form
              ['==', ['get', 'sann'], 1], ['*', 0.9, DOLD_KONST],
              ['all',
                ['any', ['==', ['get', 'badge'], 1], ['==', ['get', 'dekor'], 1]],
                ['any', ['boolean', ['feature-state', 'tackt'], false],
                        ['boolean', ['feature-state', 'gron'], false],
                        ['>=', ['coalesce', ['feature-state', 'svar'], 0], 1]]],
              0, 0.9] },
          layout: { 'line-join': 'round', 'line-cap': 'round' } },
        // huvudstäderna: svart prick med papperskant (de klickbara
        // småländerna är tvärtom, papper med svart kant) och namnet intill.
        // Filtret sätts av huvudstadDirty(); från början syns ingen. Under
        // prickarna: ett täckt grannland (Vatikanstaten mitt i Rom) ska inte
        // få en huvudstad mitt i sin klickcirkel. USA-lagren klonas ovanpå
        // allt i laddaUsa, i samma ordning som förut.
        { id: 'huvudstad-prick', type: 'circle', source: 'huvudstader',
          filter: ['in', ['get', 'gid'], ['literal', []]],
          paint: {
            'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.4, 2.2, 3, 3, 6, 4.5, 9.5, 6],
            'circle-color': '#0a0a0a',
            'circle-stroke-color': TACK,
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 1.4, 1, 6, 1.8],
          } },
        { id: 'huvudstad-namn', type: 'symbol', source: 'huvudstader', minzoom: 2,
          filter: ['in', ['get', 'gid'], ['literal', []]],
          layout: {
            'text-field': ['get', 'namn'],
            'text-font': ['Segoe UI Semibold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 2, 12, 5, 14, 8, 17],
            'text-variable-anchor': ['top', 'bottom', 'left', 'right'],
            'text-radial-offset': 0.55,
            'text-max-width': 9,
            'text-padding': 1,
          },
          paint: {
            'text-color': '#0a0a0a',
            'text-halo-color': TACK,
            'text-halo-width': 1.8,
          } },
        // klickbar cirkel på täckta småländer. ABSOLUT storlek på kartan
        // (zoomar med geografin, ingen minsta skärmstorlek) och helt opak —
        // ritas ovanpå gränslinjerna så att inget land skymtar igenom.
        { id: 'prickar', type: 'circle', source: 'markorer',
          filter: ['==', ['geometry-type'], 'Point'],
          paint: {
            'circle-radius': ['interpolate', ['exponential', 2], ['zoom'],
              ...prickStops((spridd, pxDeg) => ['min',
                ['case', ['has', 'tackradie'], 1e6, PRICK_MAX_RADIE],
                ['max', PRICK_MIN_RADIE,
                  ['*', ['coalesce', ['get', 'tackradie'], CIRKEL_GRAD], pxDeg]]])],
            'circle-color': ['case',
              ['boolean', ['feature-state', 'fel'], false], ROD,
              ['any', ['boolean', ['feature-state', 'tips'], false],
                      ['boolean', ['feature-state', 'hover'], false]], GUL,
              TACK],
            'circle-opacity': 1,
            'circle-stroke-color': '#0a0a0a',
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'],
              ...prickStops(spridd => spridd ? 2.5 : 1.5)],
          } },
        // Bildquiz + Huvudstäder (som på Seterra): en vit cirkel där varje
        // huvudstad i rundan ligger. De besvarade får kvittofärgen (antal
        // försök, som länderna i bildquizet) och ligger i ett eget lager
        // UNDER de obesvarade: en vit cirkel ska aldrig gömmas av en klar
        // granne (Rom och Vatikanstaten ligger 2 km isär). Filtren sätts av
        // huvudstadDirty(); träffarna räknas i stadVid(), inte av maplibre.
        stadEtikettLager(),
        stadRingLager(),
        stadLager('stad-klar'),
        stadLager('stad-mal'),
        stadHinderLager(),
      ],
    },
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), 'top-right');
  // städernas namnrutor (stad-etikett) ritas på en bild som görs här
  map.on('styleimagemissing', e => {
    if (e.id === ETIKETT_BILD) laggTillEtikettBild();
    if (e.id === HINDER_BILD) laggTillHinderBild();
  });

  let hoverGid = null;
  let stadHover = null;
  map.on('mousemove', e => {
    if ((currentMode === 'seterra' || currentMode === 'bildquiz') && seterraTarget && !seterraLocked) {
      cursorLabel.style.left = e.originalEvent.clientX + 'px';
      cursorLabel.style.top = e.originalEvent.clientY + 'px';
    } else if (cursorLabel.classList.contains('explore-tooltip') && cursorLabel.style.display === 'block') {
      // landnamnsrutan i Utforska följer med musen tills den tonar bort
      cursorLabel.style.left = e.originalEvent.clientX + 'px';
      cursorLabel.style.top = e.originalEvent.clientY + 'px';
    }
    // stadsläget: städerna är det enda man kan peka på — länderna lyser
    // inte upp (då såg det ut som att man skulle klicka på landet)
    const iStad = stadKlickLage(), iUtf = !iStad && utforskStadLage();
    if (iStad || iUtf || stadHover !== null) {
      const g = iStad ? (seterraTarget ? stadVid(e.point) : null) : iUtf ? stadVidUtforska(e.point) : null;
      if (g !== stadHover) {
        if (stadHover !== null) setStad(stadHover, { hover: false });
        if (g !== null) setStad(g, { hover: true });
        stadHover = g;
      }
      if (iStad || iUtf) {
        if (hoverGid !== null) { setLand(hoverGid, { hover: false }); hoverGid = null; }
        map.getCanvas().style.cursor = g !== null ? 'pointer' : '';
        return;
      }
    }
    const hits = spelTraffar(map.queryRenderedFeatures(e.point, { layers: spelLager() }));
    const gid = hits.length ? hits[0].id : null;
    if (document.body.classList.contains('startlage')) {
      // startsidan: hela världsdelen skimrar när man pekar på den
      const slug = gid !== null ? startRegionSlug(gid) : null;
      if (slug !== startHoverSlug) {
        sattStartHover(startHoverSlug, false);
        sattStartHover(slug, true);
        startHoverSlug = slug;
      }
      map.getCanvas().style.cursor = slug ? 'pointer' : '';
      return;
    }
    const c = gid !== null ? aktivByGid.get(gid) : null;
    const newHover = c && !revealed.has(gid) ? gid : null;
    if (newHover !== hoverGid) {
      if (hoverGid !== null) setLand(hoverGid, { hover: false });
      if (newHover !== null && !landState(newHover).fel) setLand(newHover, { hover: true });
      hoverGid = newHover;
    }
    map.getCanvas().style.cursor = gid !== null ? 'pointer' : '';
  });
  // trycket följs från början till slut: så fort globen snurrat under fingret
  // (eller trycket satts ner på en glob som fortfarande gled) är det ingen
  // fråga om ett svar — låset sitter kvar även om fingret återvänder
  map.getCanvas().addEventListener('pointerdown', e => {
    // glider globen redan? då fångar trycket in den i stället för att svara.
    // startsidans egen snurr räknas inte — den stannar direkt vid beröring
    const glider = snurrId === null && map.isMoving();
    globTryck = { x: e.clientX, y: e.clientY, drog: glider };
  }, { passive: true });
  map.getCanvas().addEventListener('pointermove', e => {
    if (!globTryck || globTryck.drog) return;
    if (Math.hypot(e.clientX - globTryck.x, e.clientY - globTryck.y) > KLICKTOL)
      globTryck.drog = true;
  }, { passive: true });
  map.on('click', e => {
    if (globTryck && globTryck.drog) return;   // rotation eller fångst, inget svar
    // stadsläget: bara städerna är svar. Ett klick på ett land eller i
    // havet bredvid räknas inte alls (som på Seterra)
    if (stadKlickLage()) {
      if (performance.now() < stadSparr) return;
      const g = seterraTarget ? stadVid(e.point) : null;
      if (g !== null) handleMapClick(g, e.originalEvent);
      return;
    }
    // Utforska + Huvudstäder: klick på en stad upptäcker den (eller döljer
    // den igen); klick på land eller hav bredvid gör ingenting
    if (utforskStadLage()) {
      const g = stadVidUtforska(e.point);
      if (g !== null) handleMapClick(g, e.originalEvent);
      return;
    }
    let hits = spelTraffar(map.queryRenderedFeatures(e.point, { layers: spelLager() }));
    if (!hits.length && TRYCKMARGINAL) {
      // pekskärm: fingret missar lätt de små prickarna (Västindien!) —
      // fånga träffar strax intill, men bara när exakta träffen är tom
      hits = spelTraffar(map.queryRenderedFeatures(
        [[e.point.x - TRYCKMARGINAL, e.point.y - TRYCKMARGINAL],
         [e.point.x + TRYCKMARGINAL, e.point.y + TRYCKMARGINAL]],
        { layers: spelLager() }));
      if (hits.length > 1) {
        // närmsta pricken vinner — i prickgyttret (Västindien utzoomat)
        // fick annars den överst ritade alla närliggande tryck. Gäller BARA
        // träffar i prickLAGRET: polygonträffar behåller ritordningen
        // (sorteringen är stabil), annars vinner grannen vars mittpunkt
        // råkar ligga närmast i stället för landet man faktiskt nuddade
        const avst = f => {
          if (!f.layer || (f.layer.id !== 'prickar' && f.layer.id !== 'usa-prickar')) return Infinity;
          // punktens läge tas ur featurens egen geometri — funkar för både
          // världens och delstaternas prickar (markerPts har bara världens)
          const g = f.geometry && f.geometry.type === 'Point' ? f.geometry.coordinates : null;
          const m = g ? { lng: g[0], lat: g[1] } : markerPts.find(m2 => m2.gid === f.id);
          if (!m) return Infinity;
          const p = map.project([m.lng, m.lat]);
          return Math.hypot(p.x - e.point.x, p.y - e.point.y);
        };
        hits.sort((a, b) => avst(a) - avst(b));
      }
    }
    if (!hits.length) return;
    // startsidan: klick på en världsdel flyger dit och öppnar träningsläget
    if (document.body.classList.contains('startlage')) {
      const slug = startRegionSlug(hits[0].id);
      if (slug) gaTillRegion(slug);
      return;
    }
    handleMapClick(hits[0].id, e.originalEvent);
  });
  // snurren på startsidan släpper vid beröring men återupptas efteråt —
  // åt det håll användaren själv drog globen
  for (const ev of ['pointerdown', 'touchstart', 'wheel']) {
    map.getCanvas().addEventListener(ev, () => {
      if (ev === 'pointerdown' || ev === 'touchstart') pekarNere = true;
      stoppaSnurr();
      planeraSnurrAter();
      startaForladdning();   // den som rör globen är engagerad → hämta arkivet
    }, { passive: true });
  }
  for (const ev of ['pointerup', 'pointercancel', 'touchend', 'touchcancel']) {
    map.getCanvas().addEventListener(ev, () => {
      pekarNere = false;
      planeraSnurrAter();
    }, { passive: true });
  }
  let senasteLng = null;
  map.on('move', e => {
    // globen svarade på användarens eget drag: låsningen ovan behöver ingen
    // pixeltröskel att gissa på — rörde den sig alls var det en rotation
    if (e.originalEvent && globTryck) globTryck.drog = true;
    // bara användarens egna drag räknas (programstyrda flygningar saknar
    // originalEvent) — riktningen avgör åt vilket håll snurren återupptas
    if (!e.originalEvent || !document.body.classList.contains('startlage')) {
      senasteLng = null;
      return;
    }
    const lng = map.getCenter().lng;
    if (senasteLng != null) {
      let d = lng - senasteLng;
      if (d > 180) d -= 360;
      if (d < -180) d += 360;
      if (Math.abs(d) > 0.01) snurrRikt = d > 0 ? 1 : -1;
    }
    senasteLng = lng;
  });
  map.on('moveend', () => {
    if (document.body.classList.contains('startlage') && snurrId === null) planeraSnurrAter();
  });
  // tillstånd satta innan stilen laddat klart (snabbstart/trög proxy)
  // försvinner i setLands try-fångst — lägg på dem igen när stilen är klar
  map.on('load', () => {
    for (const [gid, t] of tillstand) {
      try {
        map.setFeatureState({ source: 'regioner', id: gid }, t);
        map.setFeatureState({ source: 'markorer', id: gid }, t);
        map.setFeatureState({ source: 'borders', id: gid }, t);
      } catch (e) { /* källa saknas ännu — hämtas när den laddat */ }
    }
    huvudstadDirty();
  });
}

function handleMapClick(gid, ev) {
  const c = aktivByGid.get(gid);
  if (currentMode === 'explore') {
    if (c) exploreClick(c, ev);
    return;
  }
  // quiz: klick på land utanför spelet räknas också (man ser vad det var)
  if (c) seterraClick(c);
  else {
    const f = regionsGj.features.find(f2 => f2.id === gid);
    if (f) seterraClick({ name: SPRAK.landnamn(f.properties.key, f.properties.namn), flaggNamn: f.properties.namn,
                      filename: null, gid, desc: '', assoc: '', frammande: true });
  }
}

// ══════════════════════════════════
// Väggkartan (Robinson) — zoombar
// ══════════════════════════════════
const D2R = Math.PI / 180;
const MAXLAT = 85.051128779807 * D2R;
const RX = [1.0000,0.9986,0.9954,0.9900,0.9822,0.9730,0.9600,0.9427,0.9216,0.8962,0.8679,0.8350,0.7986,0.7597,0.7186,0.6732,0.6213,0.5722,0.5322];
const RY = [0.0000,0.0620,0.1240,0.1860,0.2480,0.3100,0.3720,0.4340,0.4958,0.5571,0.6176,0.6769,0.7346,0.7903,0.8435,0.8936,0.9394,0.9761,1.0000];
const lerpTab = (tab, t) => {
  const i = Math.min(17, Math.floor(t)), f = t - i;
  return tab[i] + (tab[i + 1] - tab[i]) * f;
};
const robinson = {
  forward(l, p) {
    const t = Math.abs(p) / D2R / 5;
    return [0.8487 * lerpTab(RX, t) * l, 1.3523 * lerpTab(RY, t) * Math.sign(p)];
  },
  inverse(x, y) {
    const Yv = Math.abs(y) / 1.3523;
    if (Yv > 1) return null;
    let lo = 0, hi = 18;
    while (hi - lo > 1e-6) {
      const mid = (lo + hi) / 2;
      if (lerpTab(RY, mid) < Yv) lo = mid; else hi = mid;
    }
    const t = (lo + hi) / 2;
    const p = t * 5 * D2R * Math.sign(y);
    const l = x / (0.8487 * lerpTab(RX, t));
    if (Math.abs(l) > Math.PI) return null;
    return [l, p];
  },
};

const flatCanvas = document.getElementById('flat-canvas');
const flatCtx = flatCanvas.getContext('2d');
let flatVisible = false;
const MOSZ = 3, MOS = 512 << MOSZ;
let mdata = null;                 // mercator-helmosaik (4096²)
let flatBase = null;              // senaste fullrenderade utsnittet (offscreen)
let flatBaseView = null;          // vyn {k,cx,cy,W,H} som flatBase gäller för
let flat = { xm: 1, ym: 1, W: 2, H: 2, k: 1, cx: 0, cy: 0 };
const FLAT_MAX = 16;
let borderFeats = [];           // {gid: 0 | badge-gid, lines}
let flatDirtyFlag = false;
let flatSeq = 0;                  // gör pågående asynkrona renderingar föråldrade
let flatTimer = null;
let patch = null;                 // högupplöst tile-utsnitt {z,tx0,ty0,W,H,data}

fetchJson('assets/art-borders.json?v=' + V)
  .then(gj => {
    borderFeats = gj.features.map(f => ({
      // badge-blobbar OCH dekordelar (Malaysias ansikte) bär sitt gid så
      // konturerna kan släckas medan landet är täckt; Kubas riktiga
      // kustlinje (sann) ritas tvärtom bara medan bilden är dold
      gid: f.properties && (f.properties.badge || f.properties.dekor || f.properties.sann)
        ? f.properties.gid : 0,
      sann: f.properties && f.properties.sann ? 1 : 0,
      lines: f.geometry.coordinates,
    }));
    flatDirty();
  })
  .catch(() => {});

function flatDirty() {
  if (!flatVisible || flatDirtyFlag) return;
  flatDirtyFlag = true;
  requestAnimationFrame(() => { flatDirtyFlag = false; composeFlat(); });
}

async function loadMosaic() {
  if (mdata) return;
  const N = 1 << MOSZ, T = 512;
  const pm = pmSource();
  const mosaic = document.createElement('canvas');
  mosaic.width = MOS; mosaic.height = MOS;
  const mctx = mosaic.getContext('2d');
  const jobs = [];
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) {
      jobs.push(pm.getZxy(MOSZ, x, y).then(async t => {
        if (!t || !t.data) return;
        const img = await createImageBitmap(new Blob([t.data], { type: 'image/webp' }));
        mctx.drawImage(img, x * T, y * T);
      }).catch(() => {}));
    }
  }
  await Promise.all(jobs);
  mdata = mctx.getImageData(0, 0, MOS, MOS).data;
}

// ── vy-transformen: projektionskoordinater ↔ canvaspixlar ──
function flatScale() { return flat.W / (2 * flat.xm) * flat.k; }   // px per projenhet
function projToCanvas(x, y) {
  const s = flatScale();
  return [(x - flat.cx) * s + flat.W / 2, (flat.cy - y) * s + flat.H / 2];
}
function canvasToProj(px, py) {
  const s = flatScale();
  return [flat.cx + (px - flat.W / 2) / s, flat.cy - (py - flat.H / 2) / s];
}
function projPt(lng, lat) {
  const f = robinson.forward(lng * D2R, lat * D2R);
  return projToCanvas(f[0], f[1]);
}
function clampFlatView() {
  flat.k = Math.max(1, Math.min(FLAT_MAX, flat.k));
  const mx = flat.xm * (1 - 1 / flat.k), my = flat.ym * (1 - 1 / flat.k);
  flat.cx = Math.max(-mx, Math.min(mx, flat.cx));
  flat.cy = Math.max(-my, Math.min(my, flat.cy));
}

// Inzoomad vy samplar ett HÖGUPPLÖST tile-utsnitt (z4–z7) över det synliga
// området i stället för helmosaiken — annars blir väggkartan suddig när man
// zoomar. Utsnittet hämtas ur samma förladdade arkiv, max ~48 rutor.
async function ensurePatch(seq) {
  const zWant = MOSZ + Math.max(0, Math.floor(Math.log2(flat.k)));
  if (zWant <= MOSZ) { patch = null; return; }
  // synligt mercatorområde: sampla ett rutnät över canvasen
  let m0x = Infinity, m1x = -Infinity, m0y = Infinity, m1y = -Infinity, any = false;
  for (let iy = 0; iy <= 4; iy++) {
    for (let ix = 0; ix <= 4; ix++) {
      const pr = canvasToProj(flat.W * ix / 4, flat.H * iy / 4);
      const ll = robinson.inverse(pr[0], pr[1]);
      if (!ll) continue;
      any = true;
      const mx = ll[0] / (2 * Math.PI) + 0.5;
      const phi = Math.max(-MAXLAT, Math.min(MAXLAT, ll[1]));
      const my = 0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI);
      if (mx < m0x) m0x = mx; if (mx > m1x) m1x = mx;
      if (my < m0y) m0y = my; if (my > m1y) m1y = my;
    }
  }
  if (!any) { patch = null; return; }
  const marg = 0.03 / flat.k;
  for (let zs = Math.min(7, zWant); zs > MOSZ; zs--) {
    const n = 1 << zs;
    const tx0 = Math.max(0, Math.floor((m0x - marg) * n));
    const tx1 = Math.min(n - 1, Math.floor((m1x + marg) * n));
    const ty0 = Math.max(0, Math.floor((m0y - marg) * n));
    const ty1 = Math.min(n - 1, Math.floor((m1y + marg) * n));
    const txn = tx1 - tx0 + 1, tyn = ty1 - ty0 + 1;
    if (txn * tyn > 48) continue;                    // för stort — prova grövre z
    if (patch && patch.z === zs && patch.tx0 === tx0 && patch.ty0 === ty0 &&
        patch.W === txn * 512 && patch.H === tyn * 512) return;   // återanvänd
    const pm = pmSource();
    const c = document.createElement('canvas');
    c.width = txn * 512; c.height = tyn * 512;
    const cx2 = c.getContext('2d');
    const jobs = [];
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let ty = ty0; ty <= ty1; ty++) {
        jobs.push(pm.getZxy(zs, tx, ty).then(async t => {
          if (!t || !t.data) return;
          const img = await createImageBitmap(new Blob([t.data], { type: 'image/webp' }));
          cx2.drawImage(img, (tx - tx0) * 512, (ty - ty0) * 512);
        }).catch(() => {}));
      }
    }
    await Promise.all(jobs);
    if (seq !== flatSeq) return;                     // vyn hann ändras
    patch = { z: zs, tx0, ty0, W: c.width, H: c.height,
              data: cx2.getImageData(0, 0, c.width, c.height).data };
    return;
  }
  patch = null;
}

// bas-varpen (dyr) renderas per vy; tillstånden komponeras ovanpå varje gång
async function renderFlatBase() {
  const seq = ++flatSeq;
  let xm = 0, ym = 0;
  for (let p = -90; p <= 90; p += 0.5) {
    const [x, y] = robinson.forward(Math.PI, p * D2R);
    xm = Math.max(xm, Math.abs(x)); ym = Math.max(ym, Math.abs(y));
  }
  const r = mapPanel.getBoundingClientRect();
  const availW = r.width - 16, availH = r.height - 16;
  let W = Math.min(1600, Math.max(320, availW));
  let H = Math.round(W * ym / xm);
  if (H > availH) { H = Math.max(200, availH); W = Math.round(H * xm / ym); }
  flat.xm = xm; flat.ym = ym; flat.W = W; flat.H = H;
  clampFlatView();
  await ensurePatch(seq);
  if (seq !== flatSeq) return;
  const base = document.createElement('canvas');
  base.width = W; base.height = H;
  const bctx = base.getContext('2d');
  const id = bctx.createImageData(W, H);
  const out = id.data;
  const p2 = patch, pScale = p2 ? 512 << p2.z : 0;
  for (let py = 0; py < H; py++) {
    for (let px = 0; px < W; px++) {
      const pr = canvasToProj(px + 0.5, py + 0.5);
      const ll = robinson.inverse(pr[0], pr[1]);
      if (!ll) continue;
      const o = (py * W + px) * 4;
      const m01x = ll[0] / (2 * Math.PI) + 0.5;
      const phi = Math.max(-MAXLAT, Math.min(MAXLAT, ll[1]));
      const m01y = 0.5 - Math.log(Math.tan(Math.PI / 4 + phi / 2)) / (2 * Math.PI);
      // högupplösta utsnittet om pixeln täcks av det, annars helmosaiken
      let data = mdata, SW = MOS, SH = MOS;
      let mx = m01x * MOS - 0.5, my = m01y * MOS - 0.5;
      if (p2) {
        const hx = m01x * pScale - p2.tx0 * 512 - 0.5;
        const hy = m01y * pScale - p2.ty0 * 512 - 0.5;
        if (hx >= -0.5 && hy >= -0.5 && hx <= p2.W - 0.5 && hy <= p2.H - 0.5) {
          data = p2.data; SW = p2.W; SH = p2.H; mx = hx; my = hy;
        }
      }
      const fx = Math.floor(mx), fy = Math.floor(my);
      let r2 = 0, g2 = 0, b2 = 0, a2 = 0;
      for (let t = 0; t < 4; t++) {
        const tx2 = Math.min(SW - 1, Math.max(0, fx + (t & 1)));
        const ty2 = Math.min(SH - 1, Math.max(0, fy + (t >> 1)));
        const w = (t & 1 ? mx - fx : 1 - (mx - fx)) * (t >> 1 ? my - fy : 1 - (my - fy));
        const si = (ty2 * SW + tx2) * 4;
        const wa = w * data[si + 3] / 255;
        r2 += data[si] * wa; g2 += data[si + 1] * wa; b2 += data[si + 2] * wa;
        a2 += wa;
      }
      out[o] = r2 + 205 * (1 - a2);
      out[o + 1] = g2 + 228 * (1 - a2);
      out[o + 2] = b2 + 246 * (1 - a2);
      out[o + 3] = 255;
    }
  }
  bctx.putImageData(id, 0, 0);
  flatBase = base;
  flatBaseView = { k: flat.k, cx: flat.cx, cy: flat.cy, W, H };
}

function scheduleFlatRender() {
  clearTimeout(flatTimer);
  flatTimer = setTimeout(async () => {
    await renderFlatBase();
    composeFlat();
  }, 160);
}

function updateZoomLabel() {
  const el = document.getElementById('zoom-level');
  if (mapPanel.classList.contains('orig')) el.textContent = Math.round(origZoom * 100) + '%';
  else el.textContent = Math.round(flat.k * 100) + '%';
}

// zooma mot en canvaspunkt: punkten under pekaren står stilla
function flatZoomTo(newK, px, py) {
  const before = canvasToProj(px, py);
  flat.k = Math.max(1, Math.min(FLAT_MAX, newK));
  const after = canvasToProj(px, py);
  flat.cx += before[0] - after[0];
  flat.cy += before[1] - after[1];
  clampFlatView();
  updateZoomLabel();
  composeFlat();
  scheduleFlatRender();
}

function traceFeature(ctx, f) {
  ctx.beginPath();
  for (const poly of f.geometry.coordinates) {
    for (const ring of poly) {
      ring.forEach(([lng, lat], i) => {
        const [px, py] = projPt(lng, lat);
        if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      });
      ctx.closePath();
    }
  }
}

function composeFlat() {
  if (!flatBase || !regionsGj) return;
  flatCanvas.width = flat.W; flatCanvas.height = flat.H;
  flatCtx.fillStyle = '#0e2438';
  flatCtx.fillRect(0, 0, flat.W, flat.H);
  // rita basen transformerad från vyn den renderades för till den aktuella
  // vyn — under en pågående gest är det en billig förhandsvisning, efter
  // omrenderingen är transformen identitet och bilden knivskarp
  const s = flatScale();
  const sb = flatBaseView.W / (2 * flat.xm) * flatBaseView.k;
  const sc = s / sb;
  const ox = (flatBaseView.cx - flat.cx) * s + flat.W / 2 - sc * flatBaseView.W / 2;
  const oy = (flat.cy - flatBaseView.cy) * s + flat.H / 2 - sc * flatBaseView.H / 2;
  flatCtx.drawImage(flatBase, ox, oy, flatBaseView.W * sc, flatBaseView.H * sc);
  const SJO = 'rgb(205,228,246)';        // väggkartans havston
  for (const f of regionsGj.features) {
    const t = landState(f.id);
    // havs-badges och dekordelar (Malaysias ansikte) döljs i havsfärg när
    // landet är täckt eller kvittofärgat — de har ingen landform att visa.
    // Dekordelar blinkar inte heller vid felklick/tips (samma som globen)
    const havBadge = f.properties.badge === 1 && f.properties.hav === 1;
    let color = null, alpha = 1;
    if (f.properties.dekor === 1) { if (t.gron || t.tackt || t.svar) color = SJO; }
    else if (t.fel) { color = ROD; alpha = 0.92; }
    else if (t.tips) { color = GUL; alpha = 0.92; }
    else if (havBadge) { if (t.gron || t.tackt || t.svar) color = SJO; }
    else if (t.hover) {
      // opak uppljusning — bilden under täcket får inte skymta
      if (t.gron) color = LJUSGRON;
      else if (t.tackt) color = HOVERGUL;
      else { color = '#ffffff'; alpha = 0.25; }
    }
    else if (t.gron) color = GRON;
    else if (t.tackt) color = TACK;
    else if (t.svar) color = SVAR_FARG[Math.min(t.svar, 4)];
    if (!color) continue;
    flatCtx.globalAlpha = alpha;
    flatCtx.fillStyle = color;
    traceFeature(flatCtx, f);
    flatCtx.fill('evenodd');
    // (dolda dekordelar har alltid havsfärg, så de stryks även vid fel/tips)
    if ((havBadge && !t.fel && !t.tips) || f.properties.dekor === 1) {
      // svälj bildens antialiasing-frans strax utanför klickytan
      flatCtx.strokeStyle = color;
      flatCtx.lineWidth = 3;
      flatCtx.lineJoin = 'round';
      flatCtx.stroke();
    }
  }
  flatCtx.globalAlpha = 1;
  // badge-ländernas riktiga former: medan landet är täckt syns BARA
  // cirkeln — formen ritas först när landet avslöjats (grön i den gröna
  // omvärlden, papper med kontur efter avslöjande)
  for (const f of markersGj.features) {
    if (f.properties.form !== 1) continue;
    const t = landState(f.id);
    let color = null;
    const alpha = 1;
    if (t.gron) color = '#45b45e';
    else if (!t.tackt) color = t.svar ? SVAR_FARG[Math.min(t.svar, 4)] : TACK;
    if (!color) continue;
    flatCtx.globalAlpha = alpha;
    flatCtx.fillStyle = color;
    traceFeature(flatCtx, f);
    flatCtx.fill('evenodd');
    flatCtx.globalAlpha = 1;
    flatCtx.lineWidth = 1;
    flatCtx.strokeStyle = '#0a0a0a';
    flatCtx.stroke();
  }
  if (borderFeats.length) {
    flatCtx.strokeStyle = '#0a0a0a';
    flatCtx.lineWidth = 1.5;
    flatCtx.lineJoin = 'round';
    flatCtx.lineCap = 'round';
    flatCtx.beginPath();
    for (const bf of borderFeats) {
      if (bf.gid) {
        // badge-blobbens kontur ritas bara när bilden faktiskt syns, den
        // riktiga kustlinjen bara när den är dold
        const t = landState(bf.gid);
        if (!!(t.tackt || t.gron || t.svar) !== !!bf.sann) continue;
      }
      for (const line of bf.lines) {
        let prev = null;
        for (const [lng, lat] of line) {
          const [px, py] = projPt(lng, lat);
          if (prev !== null && Math.abs(px - prev) > flat.W / 2) { flatCtx.moveTo(px, py); prev = px; continue; }
          if (prev === null) flatCtx.moveTo(px, py); else flatCtx.lineTo(px, py);
          prev = px;
        }
      }
    }
    flatCtx.stroke();
  }
  // huvudstäderna under klickcirklarna, som på globen
  ritaHuvudstaderFlat();
  // klickbara cirklar på täckta småländer — absolut storlek på kartan
  // (zoomar med geografin), ritas EFTER gränslinjerna så inget syns igenom
  const pxPerDeg = flatScale() * 0.8487 * Math.PI / 180;
  for (const m of markerPts) {
    const t = landState(m.gid);
    if (!t.tackt || !prickSyns(m, pxPerDeg)) continue;
    const rr = prickRadiePx(pxPerDeg, m);
    const [mx, my] = projPt(m.lng, m.lat);
    if (mx < -rr - 20 || mx > flat.W + rr + 20 || my < -rr - 20 || my > flat.H + rr + 20) continue;
    flatCtx.beginPath();
    flatCtx.arc(mx, my, rr, 0, Math.PI * 2);
    flatCtx.fillStyle = t.fel ? ROD : (t.tips || t.hover) ? GUL : TACK;
    flatCtx.fill();
    flatCtx.lineWidth = m.spridd ? 2.5 : 1.5;
    flatCtx.strokeStyle = '#0a0a0a';
    flatCtx.stroke();
  }
}
// huvudstäderna på väggkartan: samma prick och namn som på globen, under
// de täckta småländernas cirklar. Namn som skulle krocka med ett redan
// ritat hoppas över (globen gör likadant)
function ritaHuvudstaderFlat() {
  if (!huvudstadPts.length) return;
  const syns = new Set(synligaHuvudstader());
  if (!syns.size) return;
  const r = Math.min(5, 2 + flat.k * 0.5);
  const storlek = Math.round(Math.min(15, 10 + flat.k));
  flatCtx.font = `${storlek}px 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif`;
  flatCtx.textBaseline = 'middle';
  flatCtx.lineJoin = 'round';
  const pts = [];
  for (const h of huvudstadPts) {
    if (!syns.has(h.gid)) continue;
    const [x, y] = projPt(h.lng, h.lat);
    if (x < -200 || x > flat.W + 200 || y < -20 || y > flat.H + 20) continue;
    pts.push({ x, y, namn: h.namn });
    flatCtx.beginPath();
    flatCtx.arc(x, y, r, 0, Math.PI * 2);
    flatCtx.fillStyle = '#0a0a0a';
    flatCtx.fill();
    flatCtx.lineWidth = 1.5;
    flatCtx.strokeStyle = TACK;
    flatCtx.stroke();
  }
  if (flat.k < 1.5) return;                // hela världen: bara prickarna
  // namnen ovanpå alla prickar; prickarna räknas som upptagna
  const tagna = pts.map(q => [q.x - r, q.y - r, q.x + r, q.y + r]);
  for (const { x, y, namn } of pts) {
    const w = flatCtx.measureText(namn).width;
    // höger om pricken, annars vänster
    for (const tx of [x + r + 3, x - r - 3 - w]) {
      const ruta = [tx - 2, y - storlek / 2 - 2, tx + w + 2, y + storlek / 2 + 2];
      if (tagna.some(q => ruta[0] < q[2] && ruta[2] > q[0] && ruta[1] < q[3] && ruta[3] > q[1])) continue;
      tagna.push(ruta);
      flatCtx.lineWidth = 3;
      flatCtx.strokeStyle = TACK;
      flatCtx.strokeText(namn, tx, y);
      flatCtx.fillStyle = '#0a0a0a';
      flatCtx.fillText(namn, tx, y);
      break;
    }
  }
}

function flatHit(ev) {
  const r = flatCanvas.getBoundingClientRect();
  const px = (ev.clientX - r.left) * flatCanvas.width / r.width;
  const py = (ev.clientY - r.top) * flatCanvas.height / r.height;
  const pr = canvasToProj(px, py);
  const ll = robinson.inverse(pr[0], pr[1]);
  if (!ll) return null;
  // prickarna testas FÖRST: de indikerar länder som är för små att träffa
  // på landmassan (Vatikanens prick ligger t.ex. ovanpå Italiens yta).
  // Närmsta pricken inom tryckytan vinner — inte den första i datan.
  const pxPerDeg = flatScale() * 0.8487 * Math.PI / 180;
  let prickGid = null, prickAvst = Infinity;
  for (const m of markerPts) {
    const t = landState(m.gid);
    if (!t.tackt || !prickSyns(m, pxPerDeg)) continue;
    const [mx, my] = projPt(m.lng, m.lat);
    const d = Math.hypot(mx - px, my - py);
    if (d <= prickRadiePx(pxPerDeg, m) + TRYCKMARGINAL + 4 && d < prickAvst) {
      prickGid = m.gid; prickAvst = d;
    }
  }
  if (prickGid !== null) return featureByGid.get(prickGid) || null;
  const lng = ll[0] / D2R, lat = ll[1] / D2R;
  // baklänges = samma företräde som globen: queryRenderedFeatures ger den
  // ÖVERST ritade featuren, och ritordningen är filordningen
  for (let fi = regionsGj.features.length - 1; fi >= 0; fi--) {
    const f = regionsGj.features[fi];
    // dekordelar är hav medan konsten är dold (som spelTraffar på globen)
    if (f.properties.dekor) {
      const t = landState(f.id);
      if (t.tackt || t.gron || (t.svar || 0) >= 1) continue;
    }
    let inside = false;
    for (const poly of f.geometry.coordinates) {
      for (const ring of poly) {
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
          if ((yi > lat) !== (yj > lat) && lng < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside;
        }
      }
    }
    if (inside) return f;
  }
  return null;
}

// ── väggkartans gester: dra = panorera, hjul/nyp = zooma, stillaklick = spel ──
// Nypzoomen går HELT via pointer events (två aktiva pekare) i stället för
// touch events — en och samma kodväg i alla webbläsare, även iOS Safari.
const fPtrs = new Map();          // pointerId → {x, y}
let fDrag = null, fPinch = null;
let flatHoverGid = null, flatHoverRaf = false;
flatCanvas.addEventListener('pointerdown', ev => {
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  ev.preventDefault();
  flatCanvas.setPointerCapture(ev.pointerId);
  fPtrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (fPtrs.size === 2) {
    const [a, b] = [...fPtrs.values()];
    fPinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k0: flat.k };
    fDrag = null;
    flatCanvas.classList.add('dragging');
  } else if (fPtrs.size === 1) {
    // riktiga fingrar darrar flera pixlar under ett tryck — med för snäv
    // tröskel tolkas trycket som en dragning och klicket sväljs
    fDrag = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY,
              cx0: flat.cx, cy0: flat.cy, moved: false,
              tol: ev.pointerType === 'touch' ? 12 : 4 };
  } else {
    fDrag = null;
  }
});
flatCanvas.addEventListener('pointermove', ev => {
  if ((currentMode === 'seterra' || currentMode === 'bildquiz') && seterraTarget && !seterraLocked) {
    cursorLabel.style.left = ev.clientX + 'px';
    cursorLabel.style.top = ev.clientY + 'px';
  }
  const p = fPtrs.get(ev.pointerId);
  if (p) { p.x = ev.clientX; p.y = ev.clientY; }
  if (fPinch && fPtrs.size >= 2) {
    const [a, b] = [...fPtrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 0 && fPinch.d > 0) {
      const r = flatCanvas.getBoundingClientRect();
      flatZoomTo(fPinch.k0 * d / fPinch.d,
        ((a.x + b.x) / 2 - r.left) * flat.W / r.width,
        ((a.y + b.y) / 2 - r.top) * flat.H / r.height);
    }
    return;
  }
  if (fDrag && ev.pointerId === fDrag.id) {
    const dx = ev.clientX - fDrag.sx, dy = ev.clientY - fDrag.sy;
    if (Math.abs(dx) > fDrag.tol || Math.abs(dy) > fDrag.tol) {
      fDrag.moved = true;
      flatCanvas.classList.add('dragging');
    }
    if (fDrag.moved) {
      const r = flatCanvas.getBoundingClientRect();
      const s = flatScale() * (r.width / flat.W);   // skärm-px per projenhet
      flat.cx = fDrag.cx0 - dx / s;
      flat.cy = fDrag.cy0 + dy / s;
      clampFlatView();
      composeFlat();
      scheduleFlatRender();
    }
    return;
  }
  if (flatHoverRaf) return;
  flatHoverRaf = true;
  requestAnimationFrame(() => {
    flatHoverRaf = false;
    const f = flatHit(ev);
    const gid = f && aktivByGid.has(f.id) && !revealed.has(f.id) ? f.id : null;
    if (gid !== flatHoverGid) {
      if (flatHoverGid !== null) setLand(flatHoverGid, { hover: false });
      if (gid !== null && !landState(gid).fel) setLand(gid, { hover: true });
      flatHoverGid = gid;
    }
  });
});
function flatPointerEnd(ev) {
  fPtrs.delete(ev.pointerId);
  if (fPinch) {
    if (fPtrs.size < 2) {
      fPinch = null;
      if (!fPtrs.size) flatCanvas.classList.remove('dragging');
    }
    return;
  }
  if (!fDrag || ev.pointerId !== fDrag.id) return;
  const moved = fDrag.moved;
  fDrag = null;
  flatCanvas.classList.remove('dragging');
  if (moved || ev.type === 'pointercancel') return;
  const f = flatHit(ev);
  if (f) handleMapClick(f.id, ev);
}
flatCanvas.addEventListener('pointerup', flatPointerEnd);
flatCanvas.addEventListener('pointercancel', flatPointerEnd);
flatCanvas.addEventListener('wheel', ev => {
  ev.preventDefault();
  const r = flatCanvas.getBoundingClientRect();
  const px = (ev.clientX - r.left) * flat.W / r.width;
  const py = (ev.clientY - r.top) * flat.H / r.height;
  flatZoomTo(flat.k * (ev.deltaY > 0 ? 0.9 : 1.1), px, py);
}, { passive: false });

// ══════════════════════════════════
// Originalkartan — regionens handritade karta precis som originalsidan:
// map.webp + landbilderna på sina composition-koordinater, alfa-träffytor,
// gula hover-bilder klippta vid gränserna, specialformer och zoom/panorering.
// Drivs av samma speltillstånd som globen och väggkartan.
// ══════════════════════════════════
const origWrap = document.getElementById('orig-wrap');
const origWrapper = document.getElementById('orig-wrapper');
const origBase = document.getElementById('orig-base');
let origInit = false, origLoading = false;
let origSlug = null, origRaw = null;
let ORIG = { L: 0, T: 0, W: 1, H: 1 };
const origOverlayEls = {}, origHoverEls = {}, origMarkerEls = {};
const origHitData = {}, origShapes = {};
let origSorted = [];
let aktivByFile = new Map();      // filnamn → aktivt land (för klick/hover)
let origZoom = 1, origPanX = 0, origPanY = 0;
const ORIG_MIN = 0.5, ORIG_MAX = 5;

function origApplyTransform() {
  origWrapper.style.transform = `translate(${origPanX}px, ${origPanY}px) scale(${origZoom})`;
  updateZoomLabel();
}
function origClampPan() {
  const bw = origBase.offsetWidth, bh = origBase.offsetHeight;
  const pw = origWrap.clientWidth, ph = origWrap.clientHeight;
  const maxX = Math.max(0, (bw * origZoom - pw) / 2 + pw * 0.5);
  const maxY = Math.max(0, (bh * origZoom - ph) / 2 + ph * 0.5);
  origPanX = Math.max(-maxX, Math.min(maxX, origPanX));
  origPanY = Math.max(-maxY, Math.min(maxY, origPanY));
}
function origSetZoom(nz, cursorX, cursorY) {
  const oz = origZoom;
  origZoom = Math.max(ORIG_MIN, Math.min(ORIG_MAX, nz));
  if (origZoom === oz) return;
  if (cursorX !== undefined) {
    const r = origWrap.getBoundingClientRect();
    const px = cursorX - r.left - r.width / 2, py = cursorY - r.top - r.height / 2;
    origPanX = px - ((px - origPanX) / oz) * origZoom;
    origPanY = py - ((py - origPanY) / oz) * origZoom;
  }
  origClampPan();
  origApplyTransform();
}

async function initOrig() {
  const slug = origSlug, raw = origRaw;
  origBase.src = `assets/${slug}/map.webp`;
  await new Promise(res => {
    if (origBase.complete && origBase.naturalWidth > 0) res();
    else { origBase.onload = res; origBase.onerror = res; }
  });
  ORIG = { L: raw.mapOffset.left, T: raw.mapOffset.top, W: raw.mapWidth, H: raw.mapHeight };
  for (const [key, sh] of Object.entries(raw.specialShapes || {})) {
    origShapes[key] = { file: `assets/${slug}/${sh.file}`, left: sh.left, top: sh.top,
      width: sh.width, height: sh.height, hitOnly: !!sh.hitOnly, data: null, canvas: null };
  }
  const list = raw.countries.map(c => {
    const filename = c.filename || c.file.replace('countries/', '').replace('.webp', '');
    return {
      name: c.name, filename,
      bild: SPRAK.lang === 'sv' ? `assets/${slug}/countries/${filename}.webp` : `assets/${slug}/${c.file}?v=` + V,
      left: c.left, top: c.top, width: c.width, height: c.height,
    };
  });
  origSorted = [...list].sort((a, b) => a.width * a.height - b.width * b.height);
  for (const c of list) {
    const img = document.createElement('img');
    img.className = 'country-overlay';
    img.src = c.bild;
    img.draggable = false;
    origWrapper.appendChild(img);
    origOverlayEls[c.filename] = img;
    const sh = origShapes[c.filename];
    if (sh && sh.hitOnly) {
      const marker = document.createElement('div');
      marker.className = 'hit-marker';
      origWrapper.appendChild(marker);
      origMarkerEls[c.filename] = marker;
    } else {
      const hover = document.createElement('img');
      hover.className = 'hover-highlight';
      hover.draggable = false;
      origWrapper.appendChild(hover);
      origHoverEls[c.filename] = hover;
    }
  }
  // konturöverlägg överst, om regionen har ett
  const ov = document.createElement('img');
  ov.className = 'map-overlay';
  ov.id = 'orig-overlay';
  ov.draggable = false;
  ov.style.display = 'none';
  ov.onload = () => { ov.style.display = ''; origPosition(); };
  ov.onerror = () => ov.remove();
  ov.src = `assets/${slug}/${raw.overlay || 'overlay.webp'}` + (SPRAK.lang === 'sv' ? '' : '?v=' + V);
  origWrapper.appendChild(ov);

  // träffdata: alfakanalen i varje landbild (och specialform). Stora länder
  // samplas i HALV upplösning — träffsäkerheten påverkas inte märkbart, men
  // fullupplösta ImageData-buffertar för alla länder samtidigt kan spränga
  // mobilens canvas-minne. Små länder behåller full precision.
  const loadImg = src => new Promise(res => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
  const hitScale = (w, h) => (w * h > 1000000 ? 2 : 1);
  await Promise.all([
    ...list.map(async c => {
      const i = await loadImg(c.bild);
      if (!i) return;
      const s = hitScale(c.width, c.height);
      const w = Math.max(1, Math.round(c.width / s)), h = Math.max(1, Math.round(c.height / s));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx2 = cv.getContext('2d');
      cx2.drawImage(i, 0, 0, w, h);
      origHitData[c.filename] = { data: cx2.getImageData(0, 0, w, h).data, w, h, s, canvas: cv };
    }),
    ...Object.values(origShapes).map(async sh => {
      const i = await loadImg(sh.file);
      if (!i) return;
      const s = hitScale(sh.width, sh.height);
      const w = Math.max(1, Math.round(sh.width / s)), h = Math.max(1, Math.round(sh.height / s));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const cx2 = cv.getContext('2d');
      cx2.drawImage(i, 0, 0, w, h);
      sh.data = cx2.getImageData(0, 0, w, h).data;
      sh.w = w; sh.h = h; sh.s = s;
      sh.canvas = cv;
    }),
  ]);
  origHoverImages(list);
  origPosition();
  for (const [gid, t] of tillstand) origApplyState(gid, t);
  origInit = true;
}

// gula hover-bilder: landbilden tonad gul, klippt vid baskartans konturer.
// Gränsmasken byggs i HALV upplösning (en fjärdedels minne — mobilen) och
// hover-bilderna genereras i träffdatans skala; CSS sträcker upp dem.
function origHoverImages(list) {
  const HR = 255, HG = 220, HB = 50, TH = 150;
  const MW = Math.max(1, ORIG.W >> 1), MH = Math.max(1, ORIG.H >> 1);
  const mc = document.createElement('canvas');
  mc.width = MW; mc.height = MH;
  const mctx = mc.getContext('2d');
  mctx.drawImage(origBase, 0, 0, MW, MH);
  const md = mctx.getImageData(0, 0, MW, MH).data;
  const raw = new Uint8Array(MW * MH);
  for (let i = 0; i < MW * MH; i++) {
    const mi = i * 4;
    const b = (md[mi] + md[mi + 1] + md[mi + 2]) / 3;
    if (b < TH || md[mi + 3] < 128) raw[i] = 1;
  }
  const border = new Uint8Array(raw);
  for (let y = 0; y < MH; y++) {
    for (let x = 0; x < MW; x++) {
      const i = y * MW + x;
      if (border[i]) continue;
      if ((x > 0 && raw[i - 1]) || (x < MW - 1 && raw[i + 1]) ||
          (y > 0 && raw[i - MW]) || (y < MH - 1 && raw[i + MW])) border[i] = 1;
    }
  }
  for (const c of list) {
    const sh = origShapes[c.filename];
    if (sh && sh.hitOnly) continue;
    let hd, L, T, FW, FH;
    if (sh && sh.canvas) { hd = sh; L = sh.left; T = sh.top; FW = sh.width; FH = sh.height; }
    else {
      hd = origHitData[c.filename];
      if (!hd || !hd.canvas) continue;
      L = c.left; T = c.top; FW = c.width; FH = c.height;
    }
    const s = hd.s || 1, W2 = hd.w, H2 = hd.h;
    const cv = document.createElement('canvas');
    cv.width = W2; cv.height = H2;
    const cx2 = cv.getContext('2d');
    cx2.drawImage(hd.canvas, 0, 0);
    const pix = cx2.getImageData(0, 0, W2, H2);
    const d = pix.data;
    const sx = L - ORIG.L, sy = T - ORIG.T;
    for (let y = 0; y < H2; y++) {
      for (let x = 0; x < W2; x++) {
        const mx = (sx + x * s) >> 1, my = (sy + y * s) >> 1;
        const ci = (y * W2 + x) * 4;
        if (mx < 0 || mx >= MW || my < 0 || my >= MH || border[my * MW + mx]) {
          d[ci + 3] = 0;
        } else if (d[ci + 3] > 0) {
          d[ci] = HR; d[ci + 1] = HG; d[ci + 2] = HB;
        }
      }
    }
    cx2.putImageData(pix, 0, 0);
    const el = origHoverEls[c.filename];
    if (el) { el.src = cv.toDataURL(); el._rect = { L, T, W: FW, H: FH }; }
  }
}

function origPosition() {
  if (!origBase.naturalWidth) return;
  const mapRect = origBase.getBoundingClientRect();
  // vyn dold (resize medan glob/väggkarta visas) → rektanglarna är noll och
  // skulle ge skräppositioner som ligger kvar när vyn visas igen
  if (!mapRect.width) return;
  const wrapRect = origWrapper.getBoundingClientRect();
  // rektanglarna är lästa GENOM wrapper-transformen — dela bort zoomen,
  // stilarna sätts i wrapperns otransformerade koordinater
  const scale = mapRect.width / origZoom / ORIG.W;
  const offX = (mapRect.left - wrapRect.left) / origZoom;
  const offY = (mapRect.top - wrapRect.top) / origZoom;
  const place = (el, l, t, w, h) => {
    el.style.left = (offX + (l - ORIG.L) * scale) + 'px';
    el.style.top = (offY + (t - ORIG.T) * scale) + 'px';
    el.style.width = (w * scale) + 'px';
    el.style.height = (h * scale) + 'px';
  };
  for (const c of origSorted) {
    const el = origOverlayEls[c.filename];
    if (el) place(el, c.left, c.top, c.width, c.height);
    const hv = origHoverEls[c.filename];
    if (hv && hv._rect) place(hv, hv._rect.L, hv._rect.T, hv._rect.W, hv._rect.H);
    else if (hv) place(hv, c.left, c.top, c.width, c.height);
    const mk = origMarkerEls[c.filename];
    if (mk) {
      const sh = origShapes[c.filename];
      mk.style.left = (offX + (sh.left + sh.width / 2 - ORIG.L) * scale) + 'px';
      mk.style.top = (offY + (sh.top + sh.height / 2 - ORIG.T) * scale) + 'px';
    }
  }
  const ov = document.getElementById('orig-overlay');
  if (ov) {
    ov.style.left = offX + 'px';
    ov.style.top = offY + 'px';
    ov.style.width = (mapRect.width / origZoom) + 'px';
    ov.style.height = (mapRect.height / origZoom) + 'px';
  }
}

function origHitTest(clientX, clientY) {
  const mapRect = origBase.getBoundingClientRect();
  if (!mapRect.width) return null;
  const sc = ORIG.W / mapRect.width;          // skärm-px → kartpixlar (zoom ingår)
  const mapX = (clientX - mapRect.left) * sc + ORIG.L;
  const mapY = (clientY - mapRect.top) * sc + ORIG.T;
  for (const c of origSorted) {
    const sh = origShapes[c.filename];
    if (sh) {
      if (!sh.data) continue;
      const lx = Math.floor((mapX - sh.left) / sh.s), ly = Math.floor((mapY - sh.top) / sh.s);
      if (lx < 0 || ly < 0 || lx >= sh.w || ly >= sh.h) continue;
      if (sh.data[(ly * sh.w + lx) * 4 + 3] > 30) return c;
    } else {
      const hd = origHitData[c.filename];
      if (!hd) continue;
      const lx = Math.floor((mapX - c.left) / hd.s), ly = Math.floor((mapY - c.top) / hd.s);
      if (lx < 0 || ly < 0 || lx >= hd.w || ly >= hd.h) continue;
      if (hd.data[(ly * hd.w + lx) * 4 + 3] > 30) return c;
    }
  }
  return null;
}

// bildquizets kvitto i originalvyn: landbildens alfakanal fylls med
// kvittofärgen — exakt samma form, men som enfärgad siluett
const svarSilhuettCache = new Map();
function origSvarSilhuett(filename, svar) {
  const nyckel = `${filename}:${svar}`;
  if (svarSilhuettCache.has(nyckel)) return svarSilhuettCache.get(nyckel);
  const hd = origHitData[filename];
  if (!hd || !hd.canvas) return null;      // träffdatan laddar ännu — appliceras om efteråt
  const cv = document.createElement('canvas');
  cv.width = hd.w; cv.height = hd.h;
  const cx = cv.getContext('2d');
  cx.drawImage(hd.canvas, 0, 0);
  cx.globalCompositeOperation = 'source-in';
  cx.fillStyle = SVAR_FARG[svar];
  cx.fillRect(0, 0, hd.w, hd.h);
  const url = cv.toDataURL();
  svarSilhuettCache.set(nyckel, url);
  return url;
}
// spegla speltillståndet till originalvyns element
function origApplyState(gid, t) {
  const a = aktivByGid.get(gid);
  if (!a) return;
  const el = origOverlayEls[a.filename];
  if (!el) return;
  if (t.fel) el.classList.add('visible', 'flash-wrong');
  else {
    el.classList.remove('flash-wrong');
    el.classList.toggle('visible', !t.tackt);
  }
  if (!t.tackt && t.svar) {
    const nivaa = Math.min(t.svar, 4);
    const silu = origSvarSilhuett(a.filename, nivaa);
    if (silu && el.dataset.svar !== String(nivaa)) {
      el.src = silu;
      el.dataset.svar = String(nivaa);
    }
  } else if (el.dataset.svar) {
    // a är det spelbara landet (bild bara satt på andra språk)
    el.src = a.bild || `assets/${origSlug}/countries/${a.filename}.webp`;
    delete el.dataset.svar;
  }
  const glow = !t.fel && !!t.tackt && (!!t.hover || !!t.tips);
  const hv = origHoverEls[a.filename];
  if (hv) hv.classList.toggle('active', glow);
  const mk = origMarkerEls[a.filename];
  if (mk) mk.classList.toggle('active', glow);
}

// gester: dra = panorera, hjul/nyp = zooma, stillaklick = spel — nypzoomen
// via pointer events (två aktiva pekare), samma kodväg även på iOS Safari
const oPtrs = new Map();          // pointerId → {x, y}
let oDrag = null, oPinch = null, origHoverFile = null, origHoverRaf = false;
origWrap.addEventListener('pointerdown', ev => {
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  if (ev.target.closest('.zoom-controls') || ev.target.closest('.view-toggle') ||
      ev.target.closest('.explore-toggle-buttons')) return;
  ev.preventDefault();
  origWrap.setPointerCapture(ev.pointerId);
  oPtrs.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
  if (oPtrs.size === 2) {
    const [a, b] = [...oPtrs.values()];
    oPinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z0: origZoom };
    oDrag = null;
    origWrapper.classList.add('dragging');
  } else if (oPtrs.size === 1) {
    oDrag = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY,
              px0: origPanX, py0: origPanY, moved: false,
              tol: ev.pointerType === 'touch' ? 12 : 4 };
    origWrapper.classList.add('dragging');
  } else {
    oDrag = null;
  }
});
origWrap.addEventListener('pointermove', ev => {
  if ((currentMode === 'seterra' || currentMode === 'bildquiz') && seterraTarget && !seterraLocked) {
    cursorLabel.style.left = ev.clientX + 'px';
    cursorLabel.style.top = ev.clientY + 'px';
  }
  const p = oPtrs.get(ev.pointerId);
  if (p) { p.x = ev.clientX; p.y = ev.clientY; }
  if (oPinch && oPtrs.size >= 2) {
    const [a, b] = [...oPtrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > 0 && oPinch.d > 0) {
      origSetZoom(oPinch.z0 * d / oPinch.d, (a.x + b.x) / 2, (a.y + b.y) / 2);
    }
    return;
  }
  if (oDrag && ev.pointerId === oDrag.id) {
    const dx = ev.clientX - oDrag.sx, dy = ev.clientY - oDrag.sy;
    if (Math.abs(dx) > oDrag.tol || Math.abs(dy) > oDrag.tol) oDrag.moved = true;
    if (oDrag.moved) {
      origPanX = oDrag.px0 + dx;
      origPanY = oDrag.py0 + dy;
      origClampPan();
      origApplyTransform();
    }
    return;
  }
  if (origHoverRaf) return;
  origHoverRaf = true;
  requestAnimationFrame(() => {
    origHoverRaf = false;
    const hit = origHitTest(ev.clientX, ev.clientY);
    const a = hit ? aktivByFile.get(hit.filename) : null;
    const file = a && !revealed.has(a.gid) ? hit.filename : null;
    if (file !== origHoverFile) {
      if (origHoverFile) {
        const prev = aktivByFile.get(origHoverFile);
        if (prev) setLand(prev.gid, { hover: false });
      }
      if (file && !landState(a.gid).fel) setLand(a.gid, { hover: true });
      origHoverFile = file;
    }
    origWrap.style.cursor = hit && a ? 'pointer' : '';
  });
});
function origPointerEnd(ev) {
  oPtrs.delete(ev.pointerId);
  if (oPinch) {
    if (oPtrs.size < 2) {
      oPinch = null;
      if (!oPtrs.size) origWrapper.classList.remove('dragging');
    }
    return;
  }
  if (!oPtrs.size) origWrapper.classList.remove('dragging');
  if (!oDrag || ev.pointerId !== oDrag.id) return;
  const moved = oDrag.moved;
  oDrag = null;
  if (moved || ev.type === 'pointercancel') return;
  const hit = origHitTest(ev.clientX, ev.clientY);
  const a = hit ? aktivByFile.get(hit.filename) : null;
  if (a) handleMapClick(a.gid, ev);
}
origWrap.addEventListener('pointerup', origPointerEnd);
origWrap.addEventListener('pointercancel', origPointerEnd);
origWrap.addEventListener('wheel', ev => {
  ev.preventDefault();
  origSetZoom(origZoom * (ev.deltaY > 0 ? 0.9 : 1.1), ev.clientX, ev.clientY);
}, { passive: false });

// ══════════════════════════════════
// Vyväxling: glob / väggkarta / original
// ══════════════════════════════════
let aktivVy = 'glob';
async function setView(vy) {
  if (vy === 'orig' && !origSlug) vy = 'glob';   // världstestet saknar originalkarta
  aktivVy = vy;
  document.getElementById('view-glob').classList.toggle('active', vy === 'glob');
  document.getElementById('view-platt').classList.toggle('active', vy === 'platt');
  document.getElementById('view-orig').classList.toggle('active', vy === 'orig');
  mapPanel.classList.toggle('platt', vy === 'platt');
  mapPanel.classList.toggle('orig', vy === 'orig');
  flatVisible = vy === 'platt';
  const load = document.getElementById('spel-load');
  if (vy === 'platt') {
    if (!mdata) {
      load.style.display = '';
      document.getElementById('spel-load-txt').textContent = 'Bygger väggkartan …';
      await loadMosaic();
      await renderFlatBase();
      load.style.display = 'none';
    } else if (!flatBase) {
      await renderFlatBase();
    }
    composeFlat();
  } else if (vy === 'orig' && origInit) {
    // layouten kan ha ändrats medan vyn var dold (fönsterstorlek, rotation)
    // — positionera alltid om bitarna när vyn blir synlig
    requestAnimationFrame(() => { origPosition(); origClampPan(); origApplyTransform(); });
  } else if (vy === 'orig' && !origInit && !origLoading) {
    origLoading = true;
    load.style.display = '';
    document.getElementById('spel-load-txt').textContent = SPRAK.t('Laddar originalkartan …');
    try {
      await initOrig();
    } catch (e) {
      // visa åtminstone baskartan i stället för att fastna på spinnern
      console.warn('originalkartan kunde inte laddas helt', e);
    } finally {
      load.style.display = 'none';
      origLoading = false;
    }
  }
  updateZoomLabel();
}
document.getElementById('view-glob').addEventListener('click', () => setView('glob'));
document.getElementById('view-platt').addEventListener('click', () => setView('platt'));
document.getElementById('view-orig').addEventListener('click', () => setView('orig'));
document.getElementById('zoom-in').addEventListener('click', () => {
  if (aktivVy === 'orig') origSetZoom(origZoom * 1.3);
  else if (aktivVy === 'platt') flatZoomTo(flat.k * 1.3, flat.W / 2, flat.H / 2);
});
document.getElementById('zoom-out').addEventListener('click', () => {
  if (aktivVy === 'orig') origSetZoom(origZoom / 1.3);
  else if (aktivVy === 'platt') flatZoomTo(flat.k / 1.3, flat.W / 2, flat.H / 2);
});
window.addEventListener('resize', () => {
  if (flatVisible && mdata) renderFlatBase().then(composeFlat);
  if (origInit) { origPosition(); origClampPan(); origApplyTransform(); }
});

// ══════════════════════════════════
// Spelstart för region / världstest
// ══════════════════════════════════
// De stora världsdelarna går att träna i bitar (config.json: delar).
// aktivDel är delens id, eller null för hela världsdelen.
let aktivDel = null;
function delarFor(raw) { return (raw && raw.delar) || []; }
function delMed(raw, id) { return delarFor(raw).find(d => d.id === id) || null; }

async function startRegion(slug, flyg, delId) {
  window.kakSpara?.('spel_start', { region: slug, del: delId || null });
  if (slug === 'usa') await laddaUsa();   // klickytor + lager måste finnas först
  visaUsaLager(slug === 'usa');
  const raw = await loadRegionConfig(slug);
  const del = delMed(raw, delId);
  aktivDel = del ? del.id : null;
  COUNTRIES = buildCountries(slug, raw);
  if (del) {
    const vill = new Set(del.lander);
    COUNTRIES = COUNTRIES.filter(c => vill.has(c.namnSv));
  }
  aktivByGid = new Map(COUNTRIES.map(c => [c.gid, c]));
  aktivByFile = new Map(COUNTRIES.map(c => [c.filename, c]));
  IMAGE_ASSOCIATIONS = Object.fromEntries(COUNTRIES.filter(c => c.assoc).map(c => [c.filename, c.assoc]));
  // varje del har EGEN rekordlista — annars tävlar 13 länder mot 49
  HS_BAS = 'glob-' + (raw.hsKey || slug + '-highscores') + (del ? '-' + del.id : '');
  uppdateraHsKey();
  ASSET_BASE = 'assets/' + slug;
  isWorldTest = false;
  aktivSlug = slug;
  aktivRegionNamn = del ? del.namn : raw.name;
  origSlug = slug;                 // originalvyn = regionens handritade karta
  origRaw = raw;
  document.getElementById('view-orig').style.display = '';

  document.title = `${aktivRegionNamn} – ${SPRAK.varumarke}`;
  document.querySelector('header h1').textContent = aktivRegionNamn + ' ' + SPRAK.ikon;
  visaSpelVideo(slug);   // världsdelens film nås via play-knappen i headern
  // tränar man en del hoppar filmen till just den delens avsnitt
  const vk = document.getElementById('spel-video');
  vk.dataset.videostart = del && del.videoStart ? del.videoStart : '';
  vk.dataset.videodel = del && del.videoDel != null ? del.videoDel : '';
  document.getElementById('spel-delar').style.display = delarFor(raw).length ? '' : 'none';
  document.querySelectorAll('[data-total]').forEach(el => el.textContent = COUNTRIES.length);
  seterraProgressLabel.textContent = `0 / ${COUNTRIES.length}`;
  uppdateraOrdval();   // delstat/land i alla spelartexter
  window.flaggblixt?.uppdatera();   // ny region: en pågående Flaggblixt stängs (mikrofonen av)
  // Utforska: flaggtavlan för de nya länderna (eller globen, om Flaggor inte går här)
  if (currentMode === 'explore') uppdateraHuvudstadslage();
  // hann någon välja quiz medan regionen laddade? starta det nu på riktigt
  if (seterraVantarPaData && currentMode !== 'explore') startSeterra();

  // resten av världen grön, regionens länder täckta. I delstatsregionen är
  // ALLA länder "resten av världen" (även USA — dess gröna yta ligger under
  // delstatskonsten) och delstatsfeaturerna är de som täcks.
  for (const f of regionsGj.features) {
    if (aktivByGid.has(f.id)) setLand(f.id, { gron: false, tackt: true });
    else setLand(f.id, { gron: true, tackt: false });
  }
  if (slug === 'usa') {
    for (const gid of aktivByGid.keys()) setLand(gid, { gron: false, tackt: true });
    // världens USA-yta är genomskinlig: dess täcke ligger OVANPÅ
    // delstatskonsten och får inte skymma den. Delstatstäcket täcker hela
    // ytan inom USA; läckaget in i Mexiko målas grönt som grannlandet
    const usaVarld = featureByFilename.get('usa');
    if (usaVarld) setLand(usaVarld.id, { gron: false, tackt: false });
    setLand(USA_REMSA_GID, { gron: true, tackt: false });
  }
  sattUtforskBilder();   // Utforska + Huvudstäder med landbilderna på
  // väggkartan bakas ur världsarkivet och känner inte delstaterna — göm
  // det vyvalet i delstatsregionen (globen + originalkartan räcker gott)
  const plattKnapp = document.getElementById('view-platt');
  if (plattKnapp) plattKnapp.style.display = slug === 'usa' ? 'none' : '';
  if (slug === 'usa' && aktivVy === 'platt') setView('glob');
  spelPadding();
  const kam = KAMERA[slug] || KAMERA.world;
  // en del av världsdelen får en egen kamera: ramen läggs runt just de
  // länder som ingår, annars hamnar halva delen utanför bilden
  const ram = del ? delRam() : null;
  if (ram) map.fitBounds(ram, { padding: 60, duration: flyg ? 2400 : 0, essential: true });
  else if (flyg) map.flyTo({ center: kam.center, zoom: kam.zoom, duration: 2400, essential: true });
  else map.jumpTo({ center: kam.center, zoom: kam.zoom });
  preloadCountryImages();
}

// omslutande ram kring den aktiva delens länder (markörpunkterna räcker —
// de ligger mitt i respektive land)
function delRam() {
  let x0 = 180, y0 = 90, x1 = -180, y1 = -90, n = 0;
  for (const c of COUNTRIES) {
    const m = markerPts.find(p => p.gid === c.gid);
    if (!m) continue;
    n++;
    x0 = Math.min(x0, m.lng); x1 = Math.max(x1, m.lng);
    y0 = Math.min(y0, m.lat); y1 = Math.max(y1, m.lat);
  }
  if (n < 2) return null;
  const mx = Math.max((x1 - x0) * 0.12, 1.5), my = Math.max((y1 - y0) * 0.12, 1.5);
  return [[x0 - mx, y0 - my], [x1 + mx, y1 + my]];
}

// kartan täcker numera hela fönstret även i spelläge — paddningen ser till
// att regionen centreras i den fria ytan vänster om den svävande panelen
function spelPadding() {
  if (!map) return;   // resize kan hinna före kartan (eller efter att den kraschat)
  map.setPadding(window.innerWidth > 900
    ? { top: 60, right: 400, bottom: 10, left: 10 }
    : { top: 56, right: 0, bottom: 0, left: 0 });
}

async function startWorld(count, fastaGids) {
  window.kakSpara?.('spel_start', { region: 'varlden', antal: count });
  // proportionellt urval över regionerna (största rest-metoden).
  // Länder som ligger i flera regioner (Turkiet i Europa+Asien, Papua Nya
  // Guinea i Asien+Oceanien) räknas bara EN gång — annars kan samma land
  // dras två gånger och andra frågan går inte att besvara.
  // fastaGids: en utmaning spelas med exakt samma länder som utmanaren fick.
  const entries = [];
  const sedda = new Set();
  for (const slug of WORLD_SLUGS) {
    const raw = await loadRegionConfig(slug);
    const unika = buildCountries(slug, raw)
      .filter(c => !sedda.has(c.gid) && (sedda.add(c.gid), true));
    entries.push({ slug, raw, countries: shuffle(unika) });
  }
  const totalCountries = entries.reduce((s, e) => s + e.countries.length, 0);
  COUNTRIES = [];
  if (fastaGids && fastaGids.length) {
    const vill = new Set(fastaGids);
    for (const e of entries) COUNTRIES.push(...e.countries.filter(c => vill.has(c.gid)));
    // känns inga av länderna igen (trasig länk) → vanligt slumpurval i stället
    if (COUNTRIES.length) count = COUNTRIES.length;
  }
  const helaPotten = count >= totalCountries;   // "Alla!"-knappen skickar ett tak-värde
  if (count > totalCountries) count = totalCountries;
  if (!COUNTRIES.length) {
    const alloc = entries.map(e => {
      const exact = (e.countries.length / totalCountries) * count;
      return { e, exact, n: Math.floor(exact) };
    });
    let allocated = alloc.reduce((s, a) => s + a.n, 0);
    alloc.map((a, i) => ({ i, rem: a.exact - a.n }))
      .sort((a, b) => b.rem - a.rem)
      .forEach(r => { if (allocated < count) { alloc[r.i].n++; allocated++; } });
    for (const a of alloc) COUNTRIES.push(...a.e.countries.slice(0, a.n));
  }
  aktivByGid = new Map(COUNTRIES.map(c => [c.gid, c]));
  aktivByFile = new Map(COUNTRIES.map(c => [c.filename, c]));
  IMAGE_ASSOCIATIONS = Object.fromEntries(COUNTRIES.filter(c => c.assoc).map(c => [c.filename, c.assoc]));
  aktivSlug = 'world';
  uppdateraOrdval();   // tillbaka till 'länder' om man kommer från delstaterna
  aktivRegionNamn = helaPotten
    ? `hela världen (alla ${count} länder)` : `hela världen (${count} länder)`;
  // egen rekordlista per antal — 10/20/30/50/100 länder tävlar var för sig,
  // och "Alla!" har sin egen lista för de riktiga världsmästarna
  HS_BAS = 'glob-world-highscores-' + (helaPotten ? 'alla' : count);
  uppdateraHsKey();
  isWorldTest = true;
  origSlug = null;                 // världstestet har ingen originalkarta
  document.getElementById('view-orig').style.display = 'none';
  if (aktivVy === 'orig') setView('glob');

  document.title = 'Hela världen – Jonas geografi';
  document.querySelector('header h1').textContent = 'Hela världen 🌍';
  visaSpelVideo(null);   // världstestet har ingen egen film
  document.querySelectorAll('[data-total]').forEach(el => el.textContent = COUNTRIES.length);

  // ALLA länder täckta — hela världen är spelplan
  for (const f of regionsGj.features) {
    setLand(f.id, { gron: !aktivByGid.has(f.id), tackt: aktivByGid.has(f.id) });
  }
  map.jumpTo({ center: KAMERA.world.center, zoom: KAMERA.world.zoom });
  switchMode('seterra', true);
  startSeterra();
  preloadCountryImages();
}

// ══════════════════════
// Utforska-läget
// ══════════════════════
function countryImgSrc(c) {
  return c.bild || `assets/${c.slug}/countries/${c.filename}.webp`;
}
// Förladda de spelbara ländernas bilder så infokortet och quiz-feedbacken
// visar landbilden DIREKT i stället för efter en nedladdningssekund.
let bildCache = [];
function preloadCountryImages() {
  bildCache = COUNTRIES.map(c => {
    const i = new Image();
    i.decoding = 'async';
    i.src = countryImgSrc(c);
    return i;
  });
}
// beskrivningen ligger hopfälld bakom en knapp — och den som fällt ut den
// vill läsa om NÄSTA land också, så valet följer med mellan länderna
const infoToggle = document.getElementById('info-toggle');
const infoExtra = document.getElementById('info-extra');
let infoUtfalld = false;
// delstatsregionen pratar om delstater, inte länder — samma texter, rätt ord
// (på engelska: the state / states / a state — via SPRAK.t)
const ordLandet = () => aktivSlug === 'usa' ? SPRAK.t('delstaten') : SPRAK.t('landet');
const ordLander = () => aktivSlug === 'usa' ? SPRAK.t('delstater') : SPRAK.t('länder');
const ordEttLand = () => aktivSlug === 'usa' ? SPRAK.t('en delstat') : SPRAK.t('ett land');
function uppdateraOrdval() {
  visaInfoUtfalld();
  const p = document.querySelector('#info-default p');
  const klicka = SPRAK.t('Klicka på {ett} på globen<br>för att se dess form och<br>läsa om det!', { ett: ordEttLand() });
  // USA: en tydlig länk till filmen där man lär sig alla delstater (på låga
  // telefoner en kortare rad, så att länken ryms, som Huvudstäders tips)
  if (p) p.innerHTML = aktivSlug !== 'usa' ? klicka
    : '<span class="hs-tips-lang">' + klicka + '</span><span class="hs-tips-kort">'
      + SPRAK.t('Klicka på {ett}!', { ett: ordEttLand() }) + '</span>'
      + '<br><button type="button" class="hs-video-lank usa-video-lank" data-video="' + USA_VIDEO.id + '">' + USA_VIDEO.text + '</button>';
  const uo = document.getElementById('utforsk-ord');
  if (uo) uo.textContent = ordLander();
  const so = document.getElementById('stang-ord');
  if (so) so.textContent = ordLandet();
  const ho = document.getElementById('hitta-ord');
  if (ho) ho.textContent = aktivSlug === 'usa' ? SPRAK.t('Hitta denna delstat:') : SPRAK.t('Hitta detta land:');
  if (currentMode === 'explore') headerHint.textContent = SPRAK.t('Klicka på {ett}', { ett: ordEttLand() });
  if (huvudstadslage || flagglage) uppdateraQuizTexter();
  uppdateraUtforskStader();
  uppdateraSpelVideo();
}
// Utforskas växel Länder/Huvudstäder/Flaggor och texterna när man upptäcker
// städer eller flaggor (vanlig svenska: lägena finns bara på svenska
// sajten). En knapp vars läge inte går här göms (Huvudstäder: alla länder
// har en huvudstad på kartan, Flaggor: flaggaKanSpelas); finns bara Länder
// kvar göms hela växeln. Länder-texterna skrivs av uppdateraOrdval ovan,
// som alltid anropar hit sist.
function uppdateraUtforskStader() {
  const kanStad = utforskStaderKan(), kanFlagga = flaggaKanSpelas();
  const val = utforskVal();
  const vx = document.getElementById('utforska-val');
  if (vx) {
    vx.style.display = kanStad || kanFlagga ? '' : 'none';
    let synliga = 0;
    vx.querySelectorAll('.fraga-btn').forEach(b => {
      const f = b.dataset.utforska;
      const dold = (f === 'huvudstad' && !kanStad) || (f === 'flagga' && !kanFlagga);
      b.style.display = dold ? 'none' : '';
      if (!dold) synliga++;
      const pa = f === val;
      b.classList.toggle('active', pa);
      b.setAttribute('aria-pressed', pa ? 'true' : 'false');
    });
    // tre knappar: rubrikraden blir tätare, som i quizen (glob.html .tre-val)
    vx.closest('.info-header')?.classList.toggle('tre-val', (kanStad || kanFlagga) && synliga === 3);
  }
  // "Visa landbilder" (utforskBilder) hör bara till Huvudstäder: i Länder
  // och Flaggor följer bilderna upptäckterna, och raden göms
  const rad = document.getElementById('utforsk-bild-rad');
  if (rad) rad.style.display = val === 'huvudstad' ? '' : 'none';
  const bk = document.getElementById('utforsk-bilder-btn');
  if (bk) {
    bk.classList.toggle('pa', utforskBilder);
    const txt = bk.querySelector('span');
    if (txt) txt.textContent = utforskBilder ? 'Dölj landbilder' : 'Visa landbilder';
  }
  if (val === 'land') return;
  const p = document.querySelector('#info-default p');
  const uo = document.getElementById('utforsk-ord');
  const so = document.getElementById('stang-ord');
  if (val === 'flagga') {
    // flaggtavlan: det är länderna som räknas (som i Länder), och kortets
    // "klicka igen för att dölja" göms (glob.html)
    if (p) p.innerHTML = 'Klicka på en flagga<br>för att läsa om landet<br>och se Jonas minnesbild!';
    if (currentMode === 'explore') headerHint.textContent = 'Klicka på en flagga';
    return;
  }
  // (på låga telefoner en kortare rad, så att videolänken ryms, glob.html)
  if (p) p.innerHTML = '<span class="hs-tips-lang">Klicka på en vit cirkel<br>för att upptäcka huvudstaden!</span>'
    + '<span class="hs-tips-kort">Klicka på en vit cirkel!</span>'
    + '<br><button type="button" class="hs-video-lank">' + HUVUDSTAD_VIDEO.text + '</button>';
  if (uo) uo.textContent = 'huvudstäder';
  if (so) so.textContent = 'staden';
  if (currentMode === 'explore') headerHint.textContent = 'Klicka på en vit cirkel för att upptäcka huvudstaden';
}
// tipsets videolänk: Utforska + Huvudstäder (HUVUDSTAD_VIDEO) och USA:s
// delstater (USA_VIDEO, länken bär sin film i data-video)
infoDefault.addEventListener('click', e => {
  const l = e.target.closest('.hs-video-lank');
  if (!l) return;
  e.stopPropagation();
  oppnaVideo([l.dataset.video || HUVUDSTAD_VIDEO.id]);
});
document.querySelectorAll('#utforska-val .fraga-btn').forEach(b => b.addEventListener('click', () => {
  const vill = ['huvudstad', 'flagga'].includes(b.dataset.utforska) ? b.dataset.utforska : 'land';
  if (vill === villUtforska) return;
  const fore = utforskVal();
  villUtforska = vill;
  try { localStorage.setItem('utforska-fraga', vill); } catch (e) { /* privat läge */ }
  window.kakSpara?.('utforska_vald', { fraga: vill,
    region: (aktivSlug === 'world' ? 'varlden' : aktivSlug) || 'varlden' });
  const nu = utforskVal();
  // (valet gick inte här, så Utforska visade redan länderna: inget byte)
  if (nu === fore) { uppdateraUtforskStader(); return; }
  stoppaBlinkKvar();
  hideExploreTooltip();
  // Till eller från Huvudstäder: ett nytt pass, som när man går in i
  // Utforska — kartan täcks, räknaren nollas och städernas cirklar städas
  // bort (avtäckt betyder en upptäckt stad där, ett land annars). Mellan
  // Länder och Flaggor är det samma länder som upptäcks: passet, kortet och
  // räknaren står kvar. Under flaggtavlan sparar setLand bara tillståndet;
  // tavlan lägger på allt när globen syns igen (flaggtavla.js tackKartan).
  // Till Huvudstäder: landbilderna följer sedan knappen (sattUtforskBilder,
  // valet står kvar mellan passen); till Länder eller Flaggor står alla
  // länder täckta, som i ett nytt pass där.
  if (fore === 'huvudstad' || nu === 'huvudstad') {
    resetOverlays();
    nollaStader();
    sattUtforskBilder();
    utforskade.clear();
    activeCountry = null;
    infoCard.classList.remove('active');
    infoDefault.style.display = '';
    exploredCountEl.textContent = '0';
  }
  uppdateraOrdval();
  uppdateraHuvudstadslage();   // flaggtavlan eller globen (sist: tavlans texter)
  huvudstadDirty();
}));
// "Visa landbilder" i Utforska + Huvudstäder: alla länders bilder av/på
document.getElementById('utforsk-bilder-btn')?.addEventListener('click', () => {
  utforskBilder = !utforskBilder;
  window.kakSpara?.('utforska_bilder', { pa: utforskBilder,
    region: (aktivSlug === 'world' ? 'varlden' : aktivSlug) || 'varlden' });
  sattUtforskBilder();
  uppdateraUtforskStader();
});
function visaInfoUtfalld() {
  infoExtra.style.display = infoUtfalld ? '' : 'none';
  infoToggle.classList.toggle('open', infoUtfalld);
  infoToggle.textContent = infoUtfalld
    ? SPRAK.t('Dölj info om {landet}', { landet: ordLandet() })
    : SPRAK.t('Visa info om {landet}', { landet: ordLandet() });
}
infoToggle.addEventListener('click', () => {
  infoUtfalld = infoExtra.style.display === 'none';
  visaInfoUtfalld();
});
function showInfoCard(c) {
  activeCountry = c.gid;
  infoName.textContent = (flagga(c.flaggNamn || c.name) + ' ' + c.name).trim();
  infoShape.src = countryImgSrc(c);
  const infoAssoc = document.getElementById('info-assoc');
  infoAssoc.textContent = c.assoc || '';
  infoAssoc.style.display = c.assoc ? '' : 'none';   // minnesregeln syns alltid
  visaHuvudstad(huvudstadFor(c));
  visaFlaggRuta(c);
  infoDesc.innerHTML = escHtml(c.desc);
  visaInfoUtfalld();
  infoDefault.style.display = 'none';
  infoCard.classList.add('active');
}
// huvudstaden och dess minnesregel på landets kort (svenska sajten)
function visaHuvudstad(hs) {
  const ruta = document.getElementById('info-hs');
  if (!ruta) return;
  ruta.style.display = hs ? '' : 'none';
  if (!hs) return;
  document.getElementById('info-hs-ord').textContent = flera(hs) ? 'Huvudstäder' : 'Huvudstad';
  document.getElementById('info-hs-namn').textContent = hs.huvudstad;
  const regel = document.getElementById('info-hs-regel');
  regel.innerHTML = minnesHtml(hs.association);
  regel.style.display = hs.association ? '' : 'none';
  const not = document.getElementById('info-hs-not');
  not.textContent = hs.not || '';
  not.style.display = hs.not ? '' : 'none';
}
// "Flaggan" på landets kort (svenska sajten): den riktiga flaggan och Jonas
// minnesbild med texten. Göms för ett land utan minnesbild och tills
// flaggbilder.json kommit (flaggbilderLaddade fyller i).
function visaFlaggRuta(c) {
  const ruta = document.getElementById('info-flagga');
  if (!ruta) return;
  if (SPRAK.lang === 'sv' && c.gid < USA_GID && !FLAGGBILD.size) laddaFlaggbilder();   // delstaterna har inga
  const fb = SPRAK.lang === 'sv' ? flaggbildFor(c) : null;
  ruta.style.display = fb ? '' : 'none';
  ruta.querySelector('.flagg-rubrik-flagga').innerHTML = fb ? flaggImg(c, 'flagg-riktig') : '';
  document.getElementById('info-flagga-minne').innerHTML = fb ? flaggMinneHtml(c, false) : '';
}
function exploreClick(c, e) {
  const stad = utforskStadLage();
  if (stad) {
    // städerna: upptäckten är namnrutan; landets bild följer knappen
    // "Visa landbilder" (utforskBilder), inte klicket
    if (revealed.has(c.gid)) revealed.delete(c.gid);
    else { revealed.add(c.gid); utforskade.add(c.gid); }
    huvudstadDirty();
  } else if (revealed.has(c.gid)) coverCountry(c.gid);
  else revealCountry(c.gid);
  spela('klick');
  showInfoCard(c);
  if (e) {
    clearTimeout(exploreTooltipTimer);
    // minnesregeln direkt vid pekaren — och längre tid när det finns
    // en regel att hinna läsa. Städerna: staden, landet och stadens regel
    const hs = stad ? huvudstadFor(c) : null;
    cursorLabel.classList.remove('gg-etikett', 'tavla-etikett', 'utanfor');
    cursorLabel.innerHTML = hs
      ? `<div class="tt-namn">🏛️ ${escHtml(hs.huvudstad)}, ${flagga(c.flaggNamn || c.name)} ${escHtml(c.name)}</div>` +
        (hs.association ? `<div class="tt-assoc">${minnesHtml(hs.association)}</div>` : '')
      : `<div class="tt-namn">${flagga(c.flaggNamn || c.name)} ${escHtml(c.name)}</div>` +
        (c.assoc ? `<div class="tt-assoc">${escHtml(c.assoc)}</div>` : '');
    cursorLabel.classList.add('explore-tooltip');
    cursorLabel.style.left = e.clientX + 'px';
    cursorLabel.style.top = e.clientY + 'px';
    cursorLabel.style.display = 'block';
    exploreTooltipTimer = setTimeout(hideExploreTooltip, (hs ? hs.association : c.assoc) ? 4000 : 1400);
  }
  exploredCountEl.textContent = utforskade.size;
}
function hideExploreTooltip() {
  clearTimeout(exploreTooltipTimer);
  cursorLabel.style.display = 'none';
  cursorLabel.classList.remove('explore-tooltip', 'gg-etikett');
}
// pekaretiketterna följer pekaren på FÖNSTERNIVÅ: kartans egna mousemove
// tystnar medan man drar i globen, och då blev rutan stående där den var.
// Gäller både utforska-tooltipen och quizens "Hitta detta land"-etikett.
window.addEventListener('mousemove', ev => {
  if (cursorLabel.style.display !== 'block') return;
  const quizEtikett = (currentMode === 'seterra' || currentMode === 'bildquiz') &&
                      seterraTarget && !seterraLocked;
  if (cursorLabel.classList.contains('explore-tooltip') || quizEtikett) {
    cursorLabel.style.left = ev.clientX + 'px';
    cursorLabel.style.top = ev.clientY + 'px';
  }
});

// ══════════════════════
// Klassiskt quiz
// ══════════════════════
let seterraVantarPaData = false;   // quiz begärt innan regionen laddat klart
function startSeterra() {
  if (!COUNTRIES.length) {
    // regionen har inte laddat klart (t.ex. omladdning rakt in i spelet).
    // Utan spärren startade ett 0-landsquiz som gav 100 % på 0 sekunder —
    // vänta i stället: startRegion kör igång quizet när länderna finns.
    seterraVantarPaData = true;
    document.getElementById('seterra-target-name').textContent = SPRAK.t('Laddar …');
    return;
  }
  seterraVantarPaData = false;
  uppdateraHuvudstadslage();          // rundans läge (Länder/Huvudstäder) låses här
  resetOverlays();
  nollaStader();
  stadRunda = new Set(stadslage ? COUNTRIES.map(c => c.gid) : []);
  rundanMedBilder = stadslage && stadBilder;
  // bildquizet: konsten synlig hela tiden — man tränar på att koppla
  // bild till land innan man kör klassiska quizet helt utan stöd.
  // Städerna: bara om spelaren slagit på landbilderna
  if (bildlage && (!stadslage || stadBilder)) COUNTRIES.forEach(c => setLand(c.gid, { tackt: false }));
  huvudstadDirty();
  seterraQueue = shuffle([...COUNTRIES]);
  window.flaggtavla?.nyRunda();       // flaggläget: tavlan blandas för rundan
  seterraCorrect = 0; seterraWrong = 0; seterraSvit = 0;
  seterraTotal = COUNTRIES.length;
  seterraLocked = false; seterraTargetMisses = 0;
  seterraFeedback.className = 'seterra-feedback';
  seterraFeedback.innerHTML = '';
  seterraIsRetry = false;
  seterraMissedCountries.clear();
  seterraStartTime = Date.now();
  autoSparadLofte = null;   // förra rundans autosparning ska inte spöka här
  seterraGame.classList.add('active');
  seterraDone.classList.remove('active');
  cursorLabel.style.display = 'block';
  updateSeterraUI();
  nextSeterraTarget();
  clearInterval(seterraTimerInterval);
  seterraTimerInterval = setInterval(updateSeterraTimer, 500);
}

function startSeterraRetry() {
  const missedList = COUNTRIES.filter(c => seterraMissedCountries.has(c.gid));
  if (missedList.length === 0) return;
  resetOverlays();
  nollaStader();
  // flaggtavlan: hela rundans tavla igen, och ett klick på en annan flagga
  // är fel — de klarade länderna avtäcks inte (seterraClick hoppar över dem)
  if (!flagglage) COUNTRIES.forEach(c => { if (!seterraMissedCountries.has(c.gid)) revealCountry(c.gid); });
  if (stadslage) {
    // bara de missade städernas cirklar är kvar; de andra länderna visar
    // sina bilder (de är ju klara)
    stadRunda = new Set(missedList.map(c => c.gid));
    rundanMedBilder = stadBilder;
    if (stadBilder) COUNTRIES.forEach(c => setLand(c.gid, { tackt: false }));
    huvudstadDirty();
  } else if (bildlage) COUNTRIES.forEach(c =>
    setLand(c.gid, { tackt: false, gron: !seterraMissedCountries.has(c.gid) }));
  seterraQueue = shuffle([...missedList]);
  window.flaggtavla?.nyRunda(true);   // samma tavla som rundan, nollställd
  seterraCorrect = 0; seterraWrong = 0; seterraSvit = 0;
  seterraTotal = missedList.length;
  seterraLocked = false; seterraTargetMisses = 0;
  seterraFeedback.className = 'seterra-feedback';
  seterraFeedback.innerHTML = '';
  seterraIsRetry = true;
  seterraMissedCountries.clear();
  seterraStartTime = Date.now();
  seterraGame.classList.add('active');
  seterraDone.classList.remove('active');
  cursorLabel.style.display = 'block';
  updateSeterraUI();
  nextSeterraTarget();
  clearInterval(seterraTimerInterval);
  seterraTimerInterval = setInterval(updateSeterraTimer, 500);
}

function nextSeterraTarget() {
  if (seterraQueue.length === 0) { endSeterra(); return; }
  seterraTarget = seterraQueue.pop();
  seterraTargetMisses = 0;
  const namn = promptNamn(seterraTarget);
  seterraTargetName.textContent = namn;
  // stadsläget: som på GeoGuessr, en vit ruta "Klicka på <stad>"
  cursorLabel.classList.remove('explore-tooltip');
  cursorLabel.classList.toggle('gg-etikett', stadslage);
  if (stadslage) cursorLabel.innerHTML = 'Klicka på <strong>' + escHtml(namn) + '</strong>';
  else cursorLabel.textContent = huvudstadslage ? '🏛️ ' + namn : namn;
  // feedbacken (RÄTT! + landbilden) ligger kvar tills nästa svar —
  // originalspelet visade bilden på kollaget; här är panelen platsen.
  // Huvudstadsläget: ledtråden är huvudstadens minnesregel (den pekar på
  // landets bild), i huvudstädernas gröna ton
  const hs = huvudstadslage ? huvudstadFor(seterraTarget) : null;
  if (hs) {
    // stadsläget: en cirkel per land, även där huvudstäderna är flera
    document.getElementById('hitta-ord').textContent = stadslage ? 'Klicka på huvudstaden:'
      : flera(hs) ? 'Hitta landet med huvudstäderna:' : 'Hitta landet med huvudstaden:';
    setHint(minnesHtml(hs.association), true);
  } else if (flagglage) {
    // flaggtavlan: ledtråden är Jonas minnesbild för flaggan med hela
    // texten (öppnas när spelaren ber om den). Utan minnesbild (ett land
    // som saknar en) göms knappen. "Klicka på Kina" vid pekaren.
    setHint(flaggMinneHtml(seterraTarget, true), 'flagga');
    window.flaggtavla?.fraga();
  } else {
    setHint(escHtml(seterraTarget.assoc || ''), false);
  }
}

// html: redan escapad (minnesreglernas *kursiv* blir <em>). typ: true eller
// 'huvudstad' (huvudstadens regel, grön ruta), 'flagga' (Jonas minnesbild
// för flaggan), annars landets vanliga ledtråd. visa: rutan öppen direkt.
function setHint(html, typ, visa) {
  currentHintHtml = html || '';
  seterraHintBox.style.display = 'none';
  seterraHintBox.innerHTML = '';
  seterraHintBox.classList.toggle('hs-ledtrad', typ === true || typ === 'huvudstad');
  seterraHintBox.classList.toggle('flagg-ledtrad', typ === 'flagga');
  seterraHintBtn.classList.remove('used');
  seterraHintBtn.style.display = currentHintHtml ? '' : 'none';
  if (visa) visaLedtrad();
}
function visaLedtrad() {
  if (!currentHintHtml) return;
  seterraHintBox.innerHTML = currentHintHtml;
  seterraHintBox.style.display = '';
  seterraHintBtn.classList.add('used');
  // flaggans ledtråd (bild + text) är hög: skrolla panelen så att den syns
  // under frågan, som står fäst överst (flaggtavla.js). Platsen för bilden
  // hålls med aspect-ratio, så måttet stämmer direkt — men rutan "poppar"
  // in (hintPop skalar den), så en gång till när animationen är klar.
  if (seterraHintBox.classList.contains('flagg-ledtrad')) {
    const visa = () => {
      if (seterraHintBox.style.display === 'none' || !seterraHintBox.classList.contains('flagg-ledtrad')) return;
      window.flaggtavla?.visaRuta(seterraHintBox);
    };
    visa();
    seterraHintBox.addEventListener('animationend', visa, { once: true });
  }
}
// Länder/Huvudstäder/Flaggor: valet sparas och en ny runda börjar direkt
// (som när man byter mellan Bildquiz och Klassiskt Quiz). Växeln finns bara
// i quizen; Utforska har en egen (#utforska-val).
document.querySelectorAll('#fraga-val .fraga-btn').forEach(b => b.addEventListener('click', () => {
  const vill = ['huvudstad', 'flagga'].includes(b.dataset.fraga) ? b.dataset.fraga : 'land';
  if (vill === fragaLage() && vill === villFraga) return;
  villFraga = vill;
  try { localStorage.setItem('quiz-fraga', vill); } catch (e) { /* privat läge */ }
  window.kakSpara?.('fraga_vald', { fraga: vill, quiz: bildlage ? 'bild' : 'klassisk',
    region: (aktivSlug === 'world' ? 'varlden' : aktivSlug) || 'varlden' });
  if (currentMode !== 'explore') startSeterra();
}));
// stadsläget: landbilderna av/på mitt i rundan — bara obesvarade länder
// byter (de hittade visar redan sin bild). Har bilderna varit på räknas
// rundan inte till topplistan (endSeterra).
document.getElementById('stad-bilder-btn')?.addEventListener('click', () => {
  stadBilder = !stadBilder;
  if (stadBilder && seterraTarget) rundanMedBilder = true;
  if (stadslage) COUNTRIES.forEach(c => {
    if (!revealed.has(c.gid)) setLand(c.gid, { tackt: !stadBilder });
  });
  uppdateraStadBildKnapp();
});
seterraHintBtn.addEventListener('click', visaLedtrad);

function seterraClick(c) {
  if (!seterraTarget || seterraLocked) return;
  if (revealed.has(c.gid)) return;

  if (c.gid === seterraTarget.gid) {
    seterraCorrect++;
    // kvitto på landet i bildquizet: mörkgrönt = rätt direkt, gult =
    // andra försöket, orange = tredje, rött = fler
    const svar = Math.min(seterraTargetMisses + 1, 4);
    seterraTargetMisses = 0;
    spela('ratt');
    if (stadslage) {
      // stadens cirkel får kvittofärgen och landets bild kommer fram
      // (som i Klassiskt Quiz) — man ser vilket land staden hör till
      revealCountry(c.gid);
      setStad(c.gid, { svar, fel: false, tips: false, hover: false });
      stadSparr = performance.now() + 400;
    } else if (bildlage) {
      revealed.add(c.gid);
      setLand(c.gid, { svar, fel: false, tips: false, hover: false });
    } else {
      revealCountry(c.gid);
    }
    seterraFeedback.className = 'seterra-feedback correct-fb';
    const hs = huvudstadslage ? huvudstadFor(c) : null;
    // huvudstadsläget: "Kiev är huvudstad i Ukraina", huvudstadens regel och
    // bildens regel — landbeskrivningen hoppas över så panelen blir kort
    // flaggläget: flaggan och landets namn, och Jonas minnesbild med texten
    // som förstärkning (tavlan markerar flaggan). Utan minnesbild blir den
    // riktiga flaggan stor under namnet i stället.
    const flaggTitel = () => `<div class="fb-title fb-flagg-titel">${flaggbildFor(c) ? flaggImg(c, 'fb-flagga') : ''}<span>${escHtml(c.name)}</span></div>`;
    seterraFeedback.innerHTML = flagglage
      ? `<div class="fb-banner correct-banner">${SPRAK.t('RÄTT!')}</div>${flaggTitel()}${flaggMinneHtml(c, false)}`
      : hs
      ? `<div class="fb-banner correct-banner">${SPRAK.t('RÄTT!')}</div><div class="fb-title">${escHtml(hs.huvudstad)} ${flera(hs) ? 'är huvudstäder' : 'är huvudstad'} i ${flagga(c.flaggNamn || c.name)} ${escHtml(c.name)}</div><div class="fb-shape"><img src="${countryImgSrc(c)}" alt=""></div>${huvudstadRuta(hs, false)}${c.assoc ? `<div class="assoc-box">${escHtml(c.assoc)}</div>` : ''}`
      : `<div class="fb-banner correct-banner">${SPRAK.t('RÄTT!')}</div><div class="fb-title">${flagga(c.flaggNamn || c.name)} ${escHtml(c.name)}</div><div class="fb-shape"><img src="${countryImgSrc(c)}" alt=""></div>${c.assoc ? `<div class="assoc-box">${escHtml(c.assoc)}</div>` : ''}<div class="fb-desc">${escHtml(c.desc)}</div>`;
    // konfetti bara vid var femte rätta svar i rad — lagom festligt
    seterraSvit++;
    if (seterraSvit % 5 === 0) burstConfetti();
    updateSeterraUI();
    nextSeterraTarget();
  } else if (flagglage && flaggTvilling(c, seterraTarget)) {
    // samma flagga (Indonesien/Monaco, Tchad/Rumänien): klicket är inget
    // fel, men frågan gäller den andra flaggan på tavlan — leta vidare
    const genitiv = n => /[sxz]$/i.test(n) ? n : n + 's';
    seterraFeedback.className = 'seterra-feedback wrong-fb';
    seterraFeedback.innerHTML = `<div class="fb-title fb-flagg-titel">${flaggImg(c, 'fb-flagga')}<span>${escHtml(c.name)}</span></div>`
      + `<div class="assoc-box">Det där var ${escHtml(genitiv(c.name))} flagga – nästan likadan som ${escHtml(genitiv(seterraTarget.name))}! Det räknas inte som fel. Leta efter den andra.</div>`;
    seterraLocked = true;
    setTimeout(() => { seterraLocked = false; }, 600);
  } else {
    seterraWrong++;
    seterraSvit = 0;
    seterraTargetMisses++;
    spela('fel');
    seterraMissedCountries.add(seterraTarget.gid);
    if (stadslage) flashStad(c.gid); else flashWrong(c.gid);
    seterraFeedback.className = 'seterra-feedback wrong-fb';
    // huvudstadsläget: det klickade landets huvudstad (avslöjar inte svaret)
    const hsFel = huvudstadslage ? huvudstadFor(c) : null;
    // stadsläget: "Det var Quito, huvudstad i Ecuador" (staden står i rubriken)
    // flaggläget: "Det var 🇨🇳 Kina" med den klickade flaggans riktiga bild
    // (emojin syns inte överallt) och dess minnesbild med texten — så lär
    // sig spelaren även den flaggan. Ledtråden öppnas inte av sig själv.
    const felFlagga = flagglage ? flaggImg(c, 'fb-flagga') : '';
    const felTitel = stadslage && hsFel
      ? `Det var ${escHtml(hsFel.huvudstad)}, ${flera(hsFel) ? 'huvudstäder' : 'huvudstad'} i ${flagga(c.flaggNamn || c.name)} ${escHtml(c.name)}`
      : SPRAK.t('Det var {namn}', { namn: (felFlagga || flagga(c.flaggNamn || c.name)) + ' ' + escHtml(c.name) });
    seterraFeedback.innerHTML = flagglage
      ? `<div class="fb-title fb-flagg-titel">${felTitel}</div>${flaggMinneHtml(c, true)}`
      : `<div class="fb-title">${felTitel}</div>${c.filename ? `<div class="fb-shape"><img src="${countryImgSrc(c)}" alt=""></div>` : ''}${huvudstadRuta(hsFel, !stadslage)}${c.assoc ? `<div class="assoc-box">${escHtml(c.assoc)}</div>` : ''}${c.desc && !huvudstadslage ? `<div class="fb-desc">${escHtml(c.desc)}</div>` : ''}`;
    updateSeterraUI();
    if (seterraTargetMisses >= 3) (stadslage ? blinkStad : blinkHint)(seterraTarget.gid);
    seterraLocked = true;
    setTimeout(() => { seterraLocked = false; }, 600);
  }
}

function updateSeterraUI() {
  const totalClicks = seterraCorrect + seterraWrong;
  const score = totalClicks > 0 ? Math.round((seterraCorrect / totalClicks) * 100) : 100;
  seterraScoreEl.textContent = score + '%';
  seterraCorrectEl.textContent = seterraCorrect;
  seterraWrongEl.textContent = seterraWrong;
  const pct = Math.round((seterraCorrect / seterraTotal) * 100);
  seterraBar.style.width = pct + '%';
  seterraProgressLabel.textContent = `${seterraCorrect} / ${seterraTotal}`;
}

function updateSeterraTimer() {
  const elapsed = Math.floor((Date.now() - seterraStartTime) / 1000);
  const m = Math.floor(elapsed / 60), s = elapsed % 60;
  seterraTimeEl.textContent = `${m}:${s.toString().padStart(2, '0')}`;
}

let vidareOrig = null;   // "Vidare"-knappens text (bildquizet) innan stadsläget bytte den
function endSeterra() {
  if (!seterraTotal) return;   // ett quiz utan länder kan aldrig bli "klart"
  clearInterval(seterraTimerInterval);
  updateSeterraTimer();
  seterraTarget = null;
  cursorLabel.style.display = 'none';
  const totalClicks = seterraCorrect + seterraWrong;
  const score = totalClicks > 0 ? Math.round((seterraCorrect / totalClicks) * 100) : 100;
  const msTotalt = Date.now() - seterraStartTime;
  seterraElapsed = Math.floor(msTotalt / 1000);
  // tiondelar till topplistorna: de snabbaste låg 19 man tätt på exakt 0:13
  // i Sydamerika — hela sekunder kan inte skilja blixtarna åt
  seterraTidExakt = Math.floor(msTotalt / 100) / 10;
  const m = Math.floor(seterraElapsed / 60), s = seterraElapsed % 60;
  // spel_start säger 'varlden' — quiz_klar ska inte säga 'world' om samma runda
  window.kakSpara?.('quiz_klar', { region: (aktivSlug === 'world' ? 'varlden' : aktivSlug) || 'varlden',
    antal: seterraTotal, poang: score, tid: seterraElapsed, fel: seterraWrong, utmaning: !!aktivUtmaning,
    ...(huvudstadslage ? { fraga: 'huvudstad' } : flagglage ? { fraga: 'flagga' } : {}),
    ...(stadslage ? { stad: true, bilder: rundanMedBilder } : {}) });
  seterraGame.classList.remove('active');
  seterraDone.classList.add('active');
  document.getElementById('seterra-final-score').textContent = score + '%';
  document.getElementById('seterra-final-detail').innerHTML =
    SPRAK.t('{c} av {t} {lander}<br>{w} felklick<br>Tid: {tid}', { c: seterraCorrect,
      t: seterraTotal, lander: ordFragor(), w: seterraWrong, tid: fmtTid(seterraTidExakt) });
  const retryBtn = document.getElementById('seterra-retry');
  if (seterraMissedCountries.size > 0) {
    retryBtn.style.display = '';
    retryBtn.textContent = SPRAK.t('Öva på felaktiga ({n} st)', { n: seterraMissedCountries.size });
  } else {
    retryBtn.style.display = 'none';
  }
  // bildquizet klarat → putta vidare mot klassiska quizet utan stöd
  const vidareBtn = document.getElementById('seterra-vidare');
  if (vidareBtn) {
    vidareBtn.style.display = bildlage ? '' : 'none';
    // stadsläget hade redan bilderna avslagna: nästa steg är att hitta
    // LANDET utan cirklarnas hjälp (Klassiskt Quiz + Huvudstäder)
    if (vidareOrig === null) vidareOrig = vidareBtn.innerHTML;
    if (stadslage) vidareBtn.textContent = 'Nu utan cirklar — Klassiskt Quiz! 🏆';
    else vidareBtn.innerHTML = vidareOrig;
  }
  // många fel i en stor världsdel → tipsa om delquizen (Afrika snittar
  // 7 felklick per runda; delarna hittas sällan spontant)
  const ovaDelBtn = document.getElementById('ova-del-btn');
  if (ovaDelBtn) ovaDelBtn.style.display =
    (!bildlage && !seterraIsRetry && !aktivUtmaning && !aktivDel
     && seterraWrong >= 8 && aktivSlug && aktivSlug !== 'world'
     && delarFor(configCache[aktivSlug]).length) ? '' : 'none';
  spela('fanfar');
  // personbästa (medalj) och världsresans stämpel — bara riktiga, hela
  // klassiska omgångar räknas (en DEL av en världsdel ger varken medalj
  // eller passtämpel: de gäller hela världsdelen). Huvudstäderna och
  // flaggorna har egna medaljer men ger ingen stämpel: Jorden runt-resan
  // gäller länderna
  if ((huvudstadslage || flagglage) && !bildlage && !seterraIsRetry && aktivSlug && !aktivDel) {
    const nyckel = (flagglage ? 'medalj-flagga-' : 'medalj-huvudstad-') + aktivSlug;
    if (score > (+localStorage.getItem(nyckel) || 0)) localStorage.setItem(nyckel, score);
    if (score >= 80 && RESA_ORDNING[resaState().steg] === aktivSlug) {
      document.getElementById('seterra-final-detail').innerHTML +=
        '<br><span class="resa-stampel">🧳 Passtämpeln får du i Länder-quizet — växla till Länder och kör igen!</span>';
    }
  }
  if (!huvudstadslage && !flagglage && !bildlage && !seterraIsRetry && aktivSlug && !aktivDel) {
    const gammal = +localStorage.getItem('medalj-' + aktivSlug) || 0;
    if (score > gammal) localStorage.setItem('medalj-' + aktivSlug, score);
    if (score >= 80) {
      const resa = resaState();
      if (RESA_ORDNING[resa.steg] === aktivSlug) {
        resa.klara[aktivSlug] = score;
        resa.steg++;
        localStorage.setItem('varldsresa', JSON.stringify(resa));
        const nasta = RESA_ORDNING[resa.steg];
        document.getElementById('seterra-final-detail').innerHTML +=
          `<br><span class="resa-stampel">🧳 Stämpel i passet!` +
          (nasta ? ` Nästa stopp: <b>${RESA_NAMN[nasta]}</b>` : ' HELA JORDEN RUNT-RESAN ÄR KLAR! 🏆') + '</span>';
        // hela jorden runt: segerfilmen rullar direkt när den finns
        if (!nasta && SEGER_VIDEO) setTimeout(() => oppnaVideo(SEGER_VIDEO.split(',')), 1800);
      } else if (resa.klara[aktivSlug] != null && score > resa.klara[aktivSlug]) {
        // återbesök på ett redan klarat stopp: bättre resultat uppdaterar
        // stämpeln (steg härleds ur stämplarna, så resan flyttas inte)
        resa.klara[aktivSlug] = score;
        localStorage.setItem('varldsresa', JSON.stringify(resa));
        document.getElementById('seterra-final-detail').innerHTML +=
          `<br><span class="resa-stampel">🧳 Ny stämpel — bättre resultat på ${RESA_NAMN[aktivSlug]}!</span>`;
      }
    }
  }
  // 100 % i klassiska quizet (hela omgången) → diplom!
  const diplomBtn = document.getElementById('seterra-diplom');
  if (diplomBtn) diplomBtn.style.display =
    (!bildlage && !seterraIsRetry && score === 100) ? '' : 'none';
  document.getElementById('hs-form').style.display = 'none';
  document.getElementById('hs-saved-msg').style.display = 'none';
  visaUtmanaKnapp(score);
  // i en utmaning ersätter duellistan de vanliga topplistorna
  document.getElementById('topplista-knapp-klar').style.display = aktivUtmaning ? 'none' : '';
  document.getElementById('utm-vidare-btn').style.display = aktivUtmaning ? '' : 'none';
  // stadsläget med landbilderna påslagna: rundan var lättare och hamnar
  // inte i topplistan (samma lista som utan bilder vore orättvis)
  const medBilder = stadslage && rundanMedBilder;
  if (medBilder && !seterraIsRetry) {
    document.getElementById('seterra-final-detail').innerHTML +=
      '<br><span class="resa-stampel">🖼️ Du körde med landbilderna på, så rundan hamnar inte i topplistan.</span>';
  }
  if (aktivUtmaning && !seterraIsRetry && !bildlage) {
    sparaUtmaningsResultat(score);
  } else if (aktivUtmaning) {
    visaDuellLista(null);            // övnings-/bildrunda i utmaningen: bara duellen visas
  } else if (!seterraIsRetry && !medBilder && score === 100 && seterraWrong === 0) {
    autoSparaRundan(score);
    showCelebration(m, s);
  } else if (!seterraIsRetry && !medBilder) {
    autoSparaRundan(score);
    showNameModal(score, m, s);
  } else {
    renderHighscores();
  }
}

// ══════════════════════
// Topplistor (Firebase + lokalt) — samma som originalsidan
// ══════════════════════
// Fuskgolv: allt under listans minimitid är bluff. Tabellen SPEGLAR
// database.rules.json — servern är facit och avvisar allt under golvet.
// Klienten får aldrig vara mildare (då fastnar synken på poster servern
// avvisar) och inte heller strängare: golvet låg länge på en sekund per
// land, och då försvann äkta blixtrundor spårlöst — Sydamerika på 13 s
// sparades men 12,9 s kastades, fast servern godkänner ner till 10 s.
// Golvet gäller sparande, uppladdning OCH visning.
function rimligMinTid() {
  const k = HS_KEY || '';
  if (/glob-(afrika|asien|europa|usa)-highscores$/.test(k)) return 40;
  if (/glob-sverige-highscores$/.test(k)) return 22;
  if (/glob-(nordamerika|oceanien)-highscores$/.test(k)) return 11;
  if (/glob-sydamerika-highscores$/.test(k)) return 10;
  if (/glob-vastindien-highscores$/.test(k)) return 7;
  if (/glob-world-highscores-alla$/.test(k)) return 170;
  if (/glob-world-highscores-100$/.test(k)) return 85;
  if (/glob-world-highscores-50$/.test(k)) return 40;
  if (/glob-world-highscores-30$/.test(k)) return 25;
  if (/glob-world-highscores-20$/.test(k)) return 16;
  if (/glob-world-highscores-10$/.test(k)) return 8;
  return 5;
}
// egna resultat under EGEN nyckel: gamla HS_KEY blandade ihop egna
// resultat med hela den nedladdade världslistan, så "Mina resultat"
// visade i praktiken den globala listan. Den gamla nyckeln lämnas orörd
// (går inte att skilja eget från nedladdat i efterhand) — mina-listan
// byggs upp på nytt av kommande rundor.
function getLocalHighscores() {
  migreraGamlaKorningar();
  try { return JSON.parse(localStorage.getItem('mina-' + HS_KEY)) || []; }
  catch { return []; }
}
// v51 bytte lagringsnyckel för egna resultat och lämnade de gamla kvar i den
// blandade listan (egna + nedladdade topp 30) — "mina gamla körningar syns
// inte" i användarnas ögon. Det gick inte att skilja eget från nedladdat
// maskinellt då, men spelarens sparade namn pekar ut vilka som rimligen är
// ens egna: de flyttas in i mina-listan. En främmande topp 30-post med samma
// namn kan följa med — hellre det än att åratal av egna rundor ser raderade
// ut. Körs en gång per lista och session; datumet stoppar dubbletter.
const migreradeListor = new Set();
function migreraGamlaKorningar() {
  if (!HS_KEY || migreradeListor.has(HS_KEY)) return;
  const namn = localStorage.getItem(UTM_NAMN_KEY);
  if (!namn) return;   // inget namn än — försök igen när det finns ett
  migreradeListor.add(HS_KEY);
  let gamla = [];
  try { gamla = JSON.parse(localStorage.getItem(HS_KEY)) || []; } catch { return; }
  const egna = gamla.filter(e => e && namnNyckel(e) === namnNyckel({ name: namn }));
  if (!egna.length) return;
  let mina = [];
  try { mina = JSON.parse(localStorage.getItem('mina-' + HS_KEY)) || []; } catch { }
  const finns = new Set(mina.map(e => e.date));
  let nya = 0;
  for (const e of egna) if (!finns.has(e.date)) { mina.push(e); nya++; }
  if (!nya) return;
  localStorage.setItem('mina-' + HS_KEY, JSON.stringify(kapaMina(mina)));
}
// den sammanslagna världslistan cachas också under egen nyckel — när den
// låg i HS_KEY laddade synken upp ANDRAS (rensade) poster igen från
// varje spelares enhet, och skräpet återuppstod hur ofta det än städades
function getCachadeHighscores(nyckel = HS_KEY) {
  try { return JSON.parse(localStorage.getItem('cache-' + nyckel)) || []; }
  catch { return []; }
}
// rundorna (deras date) som den här enheten har på en delad lista
function uppladdade(nyckel) {
  try { return JSON.parse(localStorage.getItem('uppe-' + nyckel)) || []; }
  catch { return []; }
}
// ── En rad per namn ──
// De delade listorna visar varje namn EN gång, med namnets bästa runda.
//
// Före v127 räknades samma namn från olika enheter som olika personer (två
// olika Anna skulle få varsin rad), och bara webbläsaren själv städade bort
// sina sämre rundor. Det räckte inte: "Mina" rymmer 30 rundor per lista, och
// allt en flitig spelare körde utöver dem kändes aldrig igen och låg kvar.
// I december 2026 hade ett enda namn 25 av de 50 översta platserna i
// Sydamerika, och en lärare skrev att listorna var tapetserade.
//
// Den som delar namn med någon snabbare får veta det när rundan är sparad
// (renderHighscores), och kan lägga till något i namnet för en egen rad.
const TOPP_ANTAL = 50;    // så många rader visar de delade listorna
const MINA_ANTAL = 30;    // så många rundor per lista sparas på enheten
// bäst poäng, sedan snabbast tid, och är det också lika den som var först
const bastForst = (a, b) => b.score - a.score || a.time - b.time || a.date - b.date;
const battre = (a, b) => bastForst(a, b) < 0;
// "Kalle  K" med två mellanslag ser likadant ut i listan som med ett
const namnNyckel = e => (e.name || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
function bastaPerNamn(list) {
  const bast = new Map();
  for (const e of list) {
    const n = namnNyckel(e);
    if (!bast.has(n) || battre(e, bast.get(n))) bast.set(n, e);
  }
  return [...bast.values()];
}
// Hela listan i ordning. Golvet och namnvakten läggs FÖRST, annars tar dolda
// fuskposter upp platser. Vyerna visar de TOPP_ANTAL översta, resten behövs
// för "plats 212 av 645".
function enRadPerNamn(list, minTid) {
  return bastaPerNamn(list.filter(e => e.time >= minTid && !olampligtNamn(e.name))).sort(bastForst);
}
// Den egna listan rymmer de MINA_ANTAL bästa rundorna, men varje namns bästa
// är alltid kvar: på en delad enhet (klassens platta) trängde de snabbaste
// annars ut alla andra, och deras rundor kändes inte igen som våra.
function kapaMina(mina) {
  mina.sort(bastForst);
  const kvar = new Set(bastaPerNamn(mina));
  let platser = MINA_ANTAL - kvar.size;
  return mina.filter(e => kvar.has(e) || platser-- > 0);
}

// Hämtar en delad lista (null = den öppna, annars en av de egna listorna) och
// ser till att våra egna rundor stämmer där: namnets bästa läggs upp, och
// rader från oss som ändå inte syns tas bort. Ger hela listan i ordning.
// nyss: rundan som just sparades. Den ska ut även om den inte rymdes i "Mina".
async function getHighscores(lista = null, nyss = null) {
  // listans nyckel läses en gång: växlar man läge (Bildquiz, Huvudstäder)
  // medan listan laddar får rundorna inte hamna i fel lista
  const nyckel = listNyckel(lista);
  const minTid = rimligMinTid();
  // Odelade rundor hör hemma i "Mina": spelaren har inte tryckt Spara på dem,
  // och de får varken laddas upp eller tränga undan en runda som är sparad.
  const local = getLocalHighscores();
  if (nyss && !window.spel && !local.some(e => e.date === nyss.date)) local.push(nyss);
  // en egen lista räknar rundorna från det att man gick med
  const delade = local.filter(e => !e.odelad && (!lista || e.date >= lista.sedan));
  // reservvyn (offline eller trasig läsning): egna rundor + senast hämtade
  const lokalVy = () => {
    const sedda = new Set(delade.map(e => e.date));
    return enRadPerNamn([...delade, ...getCachadeHighscores(nyckel).filter(e => !sedda.has(e.date))], minTid);
  };
  if (!firebaseDB) return lokalVy();
  try {
    const ref = firebaseDB.ref('highscores/' + nyckel);
    const snap = await ref.once('value');
    const rader = [];
    const borta = new Map();   // rundans date → när listans skapare tog bort den
    snap.forEach(barn => {
      const m = lista && LISTA_BORT_RX.exec(barn.key);
      if (m) borta.set(+m[1], barn.val().date);
      else rader.push({ key: barn.key, e: barn.val() });
    });
    const synliga = rader.map(r => r.e).filter(e => !borta.has(e.date));
    // en borttagen runda tar med sig det namnets äldre rundor härifrån,
    // annars hade den näst bästa dykt upp i stället
    const borttaget = new Map();
    for (const e of delade) {
      const nar = borta.get(e.date), n = namnNyckel(e);
      if (nar && nar > (borttaget.get(n) || 0)) borttaget.set(n, nar);
    }
    const vara = enRadPerNamn(delade.filter(e => !(e.date <= borttaget.get(namnNyckel(e)))), minTid);
    const bast = new Map(enRadPerNamn(synliga, minTid).map(e => [namnNyckel(e), e]));
    // Upp: bara det som skulle synas, alltså slår det som redan står på namnet.
    // En i taget, så att en runda som reglerna avvisar inte stoppar de andra.
    const upp = await Promise.all(vara
      .filter(e => !bast.has(namnNyckel(e)) || battre(e, bast.get(namnNyckel(e))))
      .map(e => ref.push(deladRad(e)).then(() => e, fel => { console.warn('Firebase write failed:', fel); return null; })));
    for (const e of upp) if (e) { synliga.push(e); bast.set(namnNyckel(e), e); }
    // Ner: våra egna rader som namnets bästa döljer. Bara vi känner igen dem:
    // rundorna i "Mina", och dem vi minns att vi lagt upp (en runda kan ha
    // trillat ur "Mina" sedan dess, på en enhet som många delar på).
    const vart = new Set([...delade.map(e => e.date), ...uppladdade(nyckel)]);
    const ner = {}, uppe = upp.filter(Boolean).map(e => e.date);
    for (const { key, e } of rader) {
      if (!vart.has(e.date)) continue;
      const b = bast.get(namnNyckel(e));
      if (b && b !== e && (battre(b, e) || b.date === e.date)) ner[key] = null;
      else uppe.push(e.date);
    }
    if (Object.keys(ner).length) ref.update(ner).catch(() => {});
    localStorage.setItem('uppe-' + nyckel, JSON.stringify(uppe));
    const hela = enRadPerNamn(synliga, minTid);
    localStorage.setItem('cache-' + nyckel, JSON.stringify(hela.slice(0, TOPP_ANTAL)));
    return hela;
  } catch (e) {
    console.warn('Firebase read failed, using local:', e);
    return lokalVy();
  }
}
// raden som går till databasen: exakt de här fälten, reglernas $other-spärr
// avvisar allt annat (t.ex. flaggan odelad)
const deladRad = ({ name, score, time, wrong, date }) => ({ name, score, time, wrong, date });
// Sparar rundan på enheten. Till de delade listorna går den när listan ritas
// (renderHighscores → getHighscores), och först när spelaren tryckt Spara.
async function saveHighscore(name, score, time, wrong, odelad) {
  // omöjliga resultat sparas aldrig: quiz utan länder eller orimligt snabbt
  // (databasreglerna avvisar dem också på serversidan)
  if (!seterraTotal || time < rimligMinTid()) return null;
  const entry = { name, score, time, wrong, date: Date.now() };
  // odelade rundor (målgångens autosparning) finns BARA i den egna listan:
  // flaggan håller dem borta från de delade listorna
  if (odelad) entry.odelad = true;
  // felsökningsläget (window.spel aktivt) sparar INGENTING — inte ens
  // lokalt, för allt i HS_KEY synkas förr eller senare upp till den
  // delade listan. Skriptade rundor via ?debug ska aldrig kunna smyga in.
  if (window.spel) return entry;
  const local = getLocalHighscores();
  local.push(entry);
  window.kakSpara?.('resultat_sparat', { lista: HS_KEY, poang: entry.score, tid: entry.time });
  localStorage.setItem('mina-' + HS_KEY, JSON.stringify(kapaMina(local)));
  return entry;
}
// tider lagras med tiondels sekund sedan v72 — äldre poster är hela
// sekunder och visas då utan decimal
function fmtTid(t) {
  const tt = Math.round(t * 10);
  const m = Math.floor(tt / 600), s = Math.floor((tt % 600) / 10), d = tt % 10;
  return `${m}:${s.toString().padStart(2, '0')}` + (d ? SPRAK.decimal + d : '');
}
// ── Namnvakt: topplistorna är en publik yta i ett barnspel ──
// En besökare la in en slaktfilmssajts adress som "namn" på 13 listor
// (föräldrarapport). Vakten jobbar i flera lager: visningen tvättar allt
// som renderas, topplistorna släpper inte in olämpliga poster, sparandet
// vägrar med vänligt besked, och synken laddar aldrig upp olämpliga lokala
// poster (annars återuppstår raderade poster från spammarens egen enhet).
// Databasreglerna har samma URL-spärr serverside (database.rules.json).
const NAMN_URL_RX = new RegExp(
  'https?:|www\\.|@|\\.(se|com|nu|net|org|io|xyz|info|online|site|top|fun|live|' +
  'club|store|space|website|me|tv|cc|biz|eu|dk|no|fi|de|uk|us|co|gg|app|dev|' +
  'blog|news|wiki|life|world|watch|stream|video|link|page|zone|lol|wtf|sex|' +
  'xxx|porn)\\b', 'i');   // @ fångar e-post och sociala handles (personuppgifter)
// kort och träffsäker ordlista — URL-mönstret och visningstvätten tar resten
const NAMN_STOPP = ['watchdominion', 'knull', 'fitta', 'hora', 'porr', 'porn',
  'nazi', 'hitler', 'neger', 'nigga', 'n1gga', 'nigger', 'knark'];
// Den engelska sidan har en egen engelsk lista ovanpå (bara där — svenskan
// använder NAMN_STOPP precis som förut). På engelska prövas långa ord ett
// ord i taget (annars fastnar "Matt Watson" på twat och "Russ Lutz" på
// slut), efter att rader av enstaka bokstäver slagits ihop ("f u c k").
// Korta ord bara som HELA ord, annars fastnar "ass" i Cassandra, svenska
// "hora" i Horace och "nazi" i Nazir. Fraser som skrivs ihop prövas på hela
// namnet utan mellanrum.
const NAMN_STOPP_EN = SPRAK.lang === 'en';
const NAMN_STOPP_FRAS = ['watchdominion', 'heilhitler', 'siegheil', 'killyourself'];
const NAMN_STOPP_DEL = !NAMN_STOPP_EN ? NAMN_STOPP : NAMN_STOPP
  .filter(o => !['hora', 'nazi', 'porr', 'watchdominion'].includes(o)).concat([
  'fuck', 'fvck', 'phuck', 'motherf', 'bitch', 'biatch', 'whore', 'slut', 'faggot', 'retard',
  'asshole', 'arsehole', 'dumbass', 'jackass', 'asshat', 'bullshit', 'dipshit', 'shithead',
  'dickhead', 'bastard', 'dildo', 'jizz', 'twat', 'blowjob', 'handjob', 'hentai',
  'nigg', 'kkk', 'neonazi']);
const NAMN_STOPP_ORD = !NAMN_STOPP_EN ? null : new RegExp('(^|[^a-z])(' + [
  'hora', 'nazi', 'nazis', 'porr', 'horny',
  'ass', 'arse', 'fag', 'fags', 'cock', 'cocks', 'dick', 'dicks', 'tit', 'tits', 'titty',
  'boob', 'boobs', 'cum', 'sex', 'sexy', 'anal', 'anus', 'rape', 'raped', 'rapist', 'nude',
  'nudes', 'naked', 'piss', 'shit', 'shitty', 'crap', 'damn', 'cunt', 'pussy', 'wank', 'wanker',
  'boner', 'penis', 'vagina', 'spic', 'chink', 'kike', 'coon', 'kys', 'hoe', 'hoes', 'stfu',
  'wtf', 'milf', 'thot'].join('|') + ')(?![a-z])');
function olampligtNamn(n) {
  const lower = String(n || '').toLowerCase();
  const norm = lower
    .replace(/\s*[([]?\s*(punkt|dot)\s*[)\]]?\s*/g, '.')   // "punkt com"-tricket
    .replace(/\s+/g, '');
  if (NAMN_URL_RX.test(norm)) return true;
  if (!NAMN_STOPP_EN) return NAMN_STOPP_DEL.some(o => norm.includes(o));
  const ordvis = lower.replace(/\b(\w)\s+(?=\w\b)/g, '$1');
  return NAMN_STOPP_FRAS.some(o => norm.includes(o))
    || ordvis.split(/[^a-z0-9]+/).some(w => NAMN_STOPP_DEL.some(o => w.includes(o)))
    || NAMN_STOPP_ORD.test(lower);
}
const visningsNamn = n => olampligtNamn(n) ? '•••' : n;

// o.perNamn: listan har en rad per namn (de delade listorna)
// o.bort: listans skapare får ett kryss på varje rad (data-rad = radens nummer)
function hsTabellHtml(list, highlightEntry, rubrik, o = {}) {
  let html = `<h3>${rubrik}</h3>` +
    `<div class="hs-sortinfo">${o.perNamn ? SPRAK.t('En rad per namn. Bäst poäng vinner, vid lika poäng snabbast tid')
      : SPRAK.t('Bäst poäng vinner, vid lika poäng snabbast tid')}</div>` +
    `<table class="hs-table"><thead><tr><th>#</th><th>${SPRAK.t('Namn')}</th><th>${SPRAK.t('Poäng')}</th>` +
    `<th>${SPRAK.t('Tid')}</th>${o.bort ? '<th></th>' : ''}</tr></thead><tbody>`;
  list.forEach((e, i) => {
    const isCurrent = highlightEntry && e.date === highlightEntry.date && e.name === highlightEntry.name;
    html += `<tr class="${isCurrent ? 'hs-current' : ''}"><td>${i + 1}</td><td>${escHtml(visningsNamn(e.name))}</td><td>${e.score}%</td><td>${fmtTid(e.time)}</td>`
      + (o.bort ? `<td><button type="button" class="hs-bort" data-rad="${i}" title="${SPRAK.t('Ta bort raden')}" aria-label="${SPRAK.t('Ta bort raden')}">✕</button></td>` : '')
      + '</tr>';
  });
  return html + '</tbody></table>';
}

// Slutsidans lista. Är man med på en egen topplista (klassen, familjen …)
// finns en flik per lista, och den man såg senast visas först.
let hsNr = 0;            // en långsam hämtning får inte skriva över en nyare vy
let hsMarkering;         // rundan som ska lysa när man byter flik
async function renderHighscores(highlightEntry) {
  hsMarkering = highlightEntry;
  // en sparad runda ska ut på ALLA listor man är med på, inte bara den som visas
  const visad = visadLista();
  if (highlightEntry) for (const l of [null, ...egnaListor()]) {
    if ((l && l.kod) !== (visad && visad.kod)) getHighscores(l, highlightEntry);
  }
  await ritaHighscores();
}
async function ritaHighscores() {
  const nr = ++hsNr;
  const highlightEntry = hsMarkering;
  const container = document.getElementById('highscore-list');
  const lista = visadLista();
  const flikar = listFlikarHtml(lista);
  container.innerHTML = flikar + `<div class="hs-empty">${SPRAK.t('Laddar topplista...')}</div>`;
  const hela = await getHighscores(lista, highlightEntry);
  if (nr !== hsNr) return;
  const list = hela.slice(0, TOPP_ANTAL);
  // står rundan inte på listan har namnet redan en bättre: markera den raden
  let markera = highlightEntry;
  let notis = '';
  if (highlightEntry) {
    let plats = hela.findIndex(e => e.date === highlightEntry.date);
    const egenRunda = plats >= 0;
    if (!egenRunda) {
      plats = hela.findIndex(e => namnNyckel(e) === namnNyckel(highlightEntry));
      markera = hela[plats] || null;
    }
    if (markera && !egenRunda && !getLocalHighscores().some(e => e.date === markera.date)) {
      // rekordet är satt på en annan enhet, kanske av någon annan: säg det i
      // stället för att låta rundan försvinna spårlöst
      notis = SPRAK.t('Din runda: {p} % på {tid}. {namn} har redan {bp} % på {btid}. ' +
        'Är det någon annan? Lägg till något i namnet nästa gång, så får du en egen rad!', {
        p: highlightEntry.score, tid: fmtTid(highlightEntry.time), namn: escHtml(visningsNamn(markera.name)),
        bp: markera.score, btid: fmtTid(markera.time) });
    } else if (markera && plats >= TOPP_ANTAL) {
      // rundan ryms inte bland dem som visas — säg VAR den hamnade (vanlig
      // fråga från rekordjagande spelare: "min tid kommer inte upp på
      // leaderboarden")
      const v = { p: markera.score, tid: fmtTid(markera.time), n: plats + 1, total: hela.length, antal: TOPP_ANTAL };
      notis = egenRunda
        ? SPRAK.t('Din runda: {p} % på {tid}, plats {n} av {total}. Här visas topp {antal}.', v)
        : SPRAK.t('Ditt bästa: {p} % på {tid}, plats {n} av {total}. Här visas topp {antal}.', v);
    }
  } else if (highlightEntry === null && seterraTotal && seterraTidExakt
             && seterraTidExakt < rimligMinTid()) {
    // saveHighscore avvisade rundan (under fuskgolvet) — förklara hellre
    // än att svälja den tyst
    notis = '⚡ ' + SPRAK.t('Blixtsnabbt! Tider under {tid} ' +
      'kan topplistan tyvärr inte skilja från fusk, så rundan räknas inte här.',
      { tid: fmtTid(rimligMinTid()) });
  }
  const rubrik = lista ? SPRAK.t('Topp {n}: {lista}', { n: TOPP_ANTAL, lista: escHtml(lista.namn) })
    : huvudstadslage ? `Topp ${TOPP_ANTAL}: huvudstäder` : flagglage ? `Topp ${TOPP_ANTAL}: flaggor`
    : SPRAK.t('Topp {n}', { n: TOPP_ANTAL });
  // beskedet står överst: under femtio rader hittade ingen det
  container.innerHTML = flikar + (notis ? `<div class="hs-plats">${notis}</div>` : '') + (list.length === 0
    ? `<div class="hs-empty">${lista ? SPRAK.t('Ingen har sparat en runda här ännu. Bli först!')
        : SPRAK.t('Inga sparade resultat ännu.')}</div>`
    : hsTabellHtml(list, markera, rubrik, { perNamn: true }));
  // annars rullas listan (inte panelen) så att den egna raden står mitt i den
  // del av listan som syns: på datorn går listan ofta nedanför panelens kant
  const rad = !notis && container.querySelector('.hs-current');
  if (!rad) { container.scrollTop = 0; return; }
  const ruta = container.getBoundingClientRect();
  const syns = Math.min(ruta.bottom, container.closest('.info-panel-content').getBoundingClientRect().bottom) - ruta.top;
  const hojd = syns > 120 ? syns : container.clientHeight;
  container.scrollTop += rad.getBoundingClientRect().top - ruta.top - (hojd - rad.offsetHeight) / 2;
}
document.getElementById('highscore-list').addEventListener('click', e => {
  const flik = e.target.closest('[data-lista]');
  if (!flik) return;
  valjLista(flik.dataset.lista);
  ritaHighscores();
});

// ── Topplistemodalen: alla, den egna listan och de egna rundorna ──
const topplistaModal = document.getElementById('topplista-modal');
let modalNr = 0;         // som hsNr, för modalen
let modalRader = [];     // raderna som visas, för skaparens kryss
async function visaTopplista(flik) {
  const nr = ++modalNr;
  for (const f of ['alla', 'egen', 'mina']) {
    document.getElementById('hs-flik-' + f).classList.toggle('aktiv', flik === f);
  }
  document.getElementById('topplista-region').textContent = huvudstadslage || flagglage
    ? `${aktivRegionNamn} — ${flagglage ? 'Flaggor' : 'Huvudstäder'} · ${bildlage ? 'Bildquiz' : 'Klassiskt Quiz'}`
    : bildlage ? SPRAK.t('{region} — Bildquiz', { region: aktivRegionNamn })
             : SPRAK.t('{region} — Klassiskt Quiz', { region: aktivRegionNamn });
  uppdateraListKnappar();
  const inneh = document.getElementById('topplista-innehall');
  topplistaModal.style.display = 'flex';
  const listor = egnaListor();
  if (flik === 'egen' && !listor.length) {
    inneh.innerHTML = `<div class="lista-ruta"><p>${LISTA_INTRO()}</p>
      <button type="button" class="lista-gul" data-oppna-listor>${SPRAK.t('Skapa eller gå med i en lista')}</button></div>`;
    return;
  }
  // flera listor: en rad knappar att välja bland
  const lista = flik === 'egen' ? visadLista() || listor[0] : null;
  if (lista) valjLista(lista.kod);
  const flikar = listor.length > 1 && lista ? listFlikarHtml(lista, true) : '';
  inneh.innerHTML = flikar + `<div class="hs-empty">${SPRAK.t('Laddar topplista...')}</div>`;
  const list = flik === 'mina' ? getLocalHighscores() : (await getHighscores(lista)).slice(0, TOPP_ANTAL);
  if (nr !== modalNr) return;
  modalRader = list;
  let html = flikar + (list.length === 0
    ? `<div class="hs-empty">${flik === 'mina' ? SPRAK.t('Inga resultat på den här enheten ännu — kör ett quiz!')
        : lista ? SPRAK.t('Ingen har sparat en runda här ännu. Bli först!') : SPRAK.t('Inga sparade resultat ännu.')}</div>`
    : flik === 'mina' ? hsTabellHtml(list, null, SPRAK.t('Dina resultat på den här enheten'))
    : hsTabellHtml(list, null, lista ? SPRAK.t('Topp {n}: {lista}', { n: TOPP_ANTAL, lista: escHtml(lista.namn) })
        : SPRAK.t('Topp {n}: alla spelare', { n: TOPP_ANTAL }), { perNamn: true, bort: !!lista && lista.agare }));
  // den egna listans fot: koden att dela, och vägen till alla ens listor
  if (lista) html += `
    <div class="lista-ruta ph-no-capture">
      <p>${SPRAK.t('Listans kod: <b>{kod}</b>', { kod: lista.kod })}</p>
      <div class="flytt-knappar">
        <button type="button" data-bjud-in="${lista.kod}">&#128232; ${SPRAK.t('Bjud in fler')}</button>
        <button type="button" data-oppna-listor>&#128101; ${SPRAK.t('Mina egna topplistor')}</button>
      </div>
    </div>`;
  // flyttkoden bor under egna resultaten — det är därifrån man vill ta med
  // sig dem, och dit man vill läsa in dem på nya stället
  if (flik === 'mina') html += `
    <div class="flytt-ruta">
      <div class="flytt-rubrik">${SPRAK.t('Byter du enhet — eller har gamla resultat i Safari\n' +
        '        som inte syns i appen? Flyttkoden tar med dem hit.')}</div>
      <div class="flytt-knappar">
        <button id="flytt-export" type="button">&#128228; ${SPRAK.t('Kopiera flyttkod')}</button>
        <button id="flytt-import" type="button">&#128229; ${SPRAK.t('Klistra in flyttkod')}</button>
      </div>
      <div id="flytt-form" style="display:none">
        <textarea id="flytt-kod" rows="3" placeholder="${SPRAK.t('Klistra in flyttkoden här')}"></textarea>
        <button id="flytt-las-in" type="button">${SPRAK.t('Läs in')}</button>
      </div>
      <div id="flytt-status"></div>
    </div>`;
  inneh.innerHTML = html;
}

// ── Flyttkod: resultaten som text, mellan webbläsare och enheter ──
// iPhone ger hemskärmsappen och Safari HELT SKILDA lagringar, så resultat
// gjorda i den ena syns aldrig i den andra — och det finns ingen bro vi kan
// bygga i det tysta. Men spelaren kan bära dem själv: koden är alla egna
// listor som en textsträng. Kopiera i gamla stället, klistra in i nya.
// Base64 runt UTF-8 så åäö och emoji i namn överlever resan.
function skapaFlyttkod() {
  const listor = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || !k.startsWith('mina-')) continue;
    try {
      const v = JSON.parse(localStorage.getItem(k));
      if (Array.isArray(v) && v.length) listor[k] = v;
    } catch { }
  }
  // egna: de egna topplistorna man är med på (listor är rundorna)
  const paket = { v: 1, namn: localStorage.getItem(UTM_NAMN_KEY) || null, listor, egna: sparadeListor() };
  return 'JG1.' + btoa(unescape(encodeURIComponent(JSON.stringify(paket))));
}
function lasInFlyttkod(kod) {
  kod = (kod || '').trim();
  if (!kod.startsWith('JG1.')) return { fel: SPRAK.t('Det där ser inte ut som en flyttkod.') };
  let paket;
  try { paket = JSON.parse(decodeURIComponent(escape(atob(kod.slice(4))))); }
  catch { return { fel: SPRAK.t('Koden gick inte att läsa — kom hela med?') }; }
  if (!paket || typeof paket.listor !== 'object' || !paket.listor) {
    return { fel: SPRAK.t('Koden gick inte att läsa — kom hela med?') };
  }
  let nya = 0;
  for (const [k, lista] of Object.entries(paket.listor)) {
    // bara egna listor får skrivas — koden ska inte kunna peta i något annat
    if (!k.startsWith('mina-') || !Array.isArray(lista)) continue;
    let mina = [];
    try { mina = JSON.parse(localStorage.getItem(k)) || []; } catch { }
    const finns = new Set(mina.map(e => e.date));
    for (const e of lista) {
      if (!e || typeof e.date !== 'number' || finns.has(e.date)) continue;
      if (typeof e.name !== 'string' || typeof e.score !== 'number'
          || typeof e.time !== 'number' || typeof e.wrong !== 'number') continue;
      mina.push({ name: e.name.slice(0, 30), score: e.score, time: e.time,
                  wrong: e.wrong, date: e.date, ...(e.odelad ? { odelad: true } : {}) });
      finns.add(e.date); nya++;
    }
    localStorage.setItem(k, JSON.stringify(kapaMina(mina)));
  }
  if (paket.namn && typeof paket.namn === 'string' && !localStorage.getItem(UTM_NAMN_KEY)) {
    localStorage.setItem(UTM_NAMN_KEY, paket.namn.slice(0, 30));
  }
  const fore = sparadeListor();
  const nyaListor = (Array.isArray(paket.egna) ? paket.egna : []).filter(l => l && LISTA_KOD_RX.test(l.kod)
    && typeof l.namn === 'string' && typeof l.sedan === 'number' && !fore.some(f => f.kod === l.kod))
    .map(l => ({ kod: l.kod, namn: l.namn.slice(0, 30), sedan: l.sedan, agare: !!l.agare, lamnad: !!l.lamnad }));
  if (nyaListor.length) sparaListor([...fore, ...nyaListor]);
  return { nya, listor: nyaListor.length };
}
// knapparna byggs om med innehållet vid varje visning — därför delegering
document.getElementById('topplista-innehall').addEventListener('click', async e => {
  const id = e.target.id;
  const knapp = e.target.closest('button');
  if (knapp?.dataset.lista !== undefined) { valjLista(knapp.dataset.lista); visaTopplista('egen'); }
  else if (knapp?.dataset.bjudIn) visaListKort(knapp.dataset.bjudIn);
  else if (knapp?.dataset.oppnaListor !== undefined) visaListStart();
  else if (knapp?.classList.contains('hs-bort')) tryckBort(knapp);
  else if (id === 'flytt-export') {
    const kod = skapaFlyttkod();
    const status = document.getElementById('flytt-status');
    try {
      await navigator.clipboard.writeText(kod);
      status.textContent = SPRAK.t('Kopierad! Klistra in den under Mina resultat på nya stället.');
    } catch {
      // utan klippbordsrättighet (t.ex. äldre webbläsare): visa koden så
      // att den går att markera och kopiera för hand
      const form = document.getElementById('flytt-form');
      form.style.display = '';
      const ruta = document.getElementById('flytt-kod');
      ruta.value = kod; ruta.select();
      status.textContent = SPRAK.t('Markera och kopiera koden ovan.');
    }
  } else if (id === 'flytt-import') {
    const form = document.getElementById('flytt-form');
    form.style.display = form.style.display === 'none' ? '' : 'none';
    if (form.style.display === '') document.getElementById('flytt-kod').focus();
  } else if (id === 'flytt-las-in') {
    const svar = lasInFlyttkod(document.getElementById('flytt-kod').value);
    if (svar.fel) { document.getElementById('flytt-status').textContent = svar.fel; return; }
    migreradeListor.clear();   // inflyttat namn kan låsa upp gamla listor
    await visaTopplista('mina');
    document.getElementById('flytt-status').textContent =
      svar.nya ? SPRAK.t('{n} resultat inlästa! 🎉', { n: svar.nya })
        : svar.listor ? SPRAK.t('Dina egna topplistor är inlästa! 🎉')
        : SPRAK.t('Inget nytt att läsa in — allt fanns redan här.');
  }
});
document.getElementById('topplista-knapp').addEventListener('click', () => visaTopplista(visadLista() ? 'egen' : 'alla'));
document.getElementById('topplista-knapp-klar').addEventListener('click', () => visaTopplista('mina'));
document.getElementById('hs-flik-alla').addEventListener('click', () => { valjLista(''); visaTopplista('alla'); });
document.getElementById('hs-flik-egen').addEventListener('click', () => visaTopplista('egen'));
document.getElementById('hs-flik-mina').addEventListener('click', () => visaTopplista('mina'));
document.getElementById('topplista-stang').addEventListener('click', () => {
  topplistaModal.style.display = 'none';
});
document.getElementById('topplista-kryss').addEventListener('click', () => {
  topplistaModal.style.display = 'none';
});
topplistaModal.addEventListener('click', e => {
  if (e.target === topplistaModal) topplistaModal.style.display = 'none';
});

// ── Namn-modal ──
const nameModalOverlay = document.getElementById('name-modal-overlay');
const modalNameInput = document.getElementById('modal-name');
function showNameModal(score, m, s) {
  document.getElementById('modal-score').textContent = score + '%';
  document.getElementById('modal-detail').innerHTML =
    SPRAK.t('{c} av {t} {lander} &bull; {w} fel &bull; {tid}', { c: seterraCorrect,
      t: seterraTotal, lander: ordFragor(), w: seterraWrong, tid: fmtTid(seterraTidExakt) });
  // namnet man sparat med förut fylls i — att trycka Spara ska räcka
  modalNameInput.value = localStorage.getItem(UTM_NAMN_KEY) || '';
  const listor = egnaListor().map(l => l.namn).join(', ');
  document.getElementById('modal-lista').textContent =
    listor ? '👥 ' + SPRAK.t('Rundan hamnar också på {listor}', { listor }) : '';
  nameModalOverlay.classList.add('active');
  setTimeout(() => modalNameInput.focus(), 100);
}

// ── Målgången sparar rundan DIREKT, innan någon hunnit röra namnrutan ──
// En runda utan namn+Spara försvann förut spårlöst: modalen var villkoret
// för att resultatet skulle finnas. Nu skrivs rundan till den egna listan i
// samma stund som den går i mål — med sparade namnet om det finns, annars
// som Anonym. Flaggan odelad betyder "har aldrig godkänts för delning":
// rundan stannar på enheten (syns i Mina, aldrig i den delade listan eller
// synken) tills spelaren trycker Spara — då döps den om och delas.
let autoSparadLofte = null;
function autoSparaRundan(score) {
  const namn = localStorage.getItem(UTM_NAMN_KEY);
  autoSparadLofte = saveHighscore(namn || SPRAK.t('Anonym'), score,
                                  seterraTidExakt, seterraWrong, true);
}
async function sparaMedNamn(name) {
  localStorage.setItem(UTM_NAMN_KEY, name);
  // rundan ligger redan i egna listan sedan målgången — döp om i stället
  // för att spara en gång till (dubblett med ny tidsstämpel annars)
  const auto = autoSparadLofte ? await autoSparadLofte : null;
  if (auto && !window.spel) {
    if (namnNyckel(auto) !== namnNyckel({ name })) {
      const local = getLocalHighscores();
      const e = local.find(x => x.date === auto.date);
      if (e) { e.name = name; localStorage.setItem('mina-' + HS_KEY, JSON.stringify(local)); }
      auto.name = name;
    }
    if (auto.odelad) {
      // godkänd för delning: flaggan bort, så lägger renderHighscores (direkt
      // efter) ut rundan på listorna — misslyckas nätet tar synken den nästa
      // gång listan öppnas
      const local = getLocalHighscores();
      const e = local.find(x => x.date === auto.date);
      if (e) { delete e.odelad; localStorage.setItem('mina-' + HS_KEY, JSON.stringify(local)); }
      delete auto.odelad;
    }
    return auto;
  }
  // ingen autosparad runda (felsökningsläge) — spara som förut
  const totalClicks = seterraCorrect + seterraWrong;
  const score = totalClicks > 0 ? Math.round((seterraCorrect / totalClicks) * 100) : 100;
  return saveHighscore(name, score, seterraTidExakt, seterraWrong);
}
function closeNameModal() { nameModalOverlay.classList.remove('active'); }

// vänligt nej: webbadresser och fula ord blir inga topplistenamn
function namnNekad(falt) {
  falt.value = '';
  falt.placeholder = SPRAK.t('Välj ett annat namn 🙂');
  falt.classList.add('namn-nej');
  setTimeout(() => falt.classList.remove('namn-nej'), 1200);
  falt.focus();
}
document.getElementById('hs-save').addEventListener('click', async () => {
  const knapp = document.getElementById('hs-save');
  const name = document.getElementById('hs-name').value.trim();
  if (!name || knapp.disabled) return;
  if (olampligtNamn(name)) { namnNekad(document.getElementById('hs-name')); return; }
  knapp.disabled = true;   // dubbelklick under sparandet gav dubbletter i listan
  const entry = await sparaMedNamn(name);
  knapp.disabled = false;
  document.getElementById('hs-form').style.display = 'none';
  document.getElementById('hs-saved-msg').style.display = '';
  await renderHighscores(entry);
});
document.getElementById('hs-name').addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('hs-save').click();
});

// ══════════════════════
// Diplom: 100 % i klassiska quizet → utskrivbart diplom
// ══════════════════════
document.getElementById('seterra-diplom')?.addEventListener('click', () => {
  // namnet man redan skrivit på topplistan fylls i automatiskt (går att
  // ändra i rutan — den är fortfarande contenteditable)
  const namnEl = document.getElementById('diplom-namn');
  const sparat = localStorage.getItem(UTM_NAMN_KEY);
  if (namnEl && sparat) namnEl.textContent = sparat;
  document.getElementById('diplom-region').textContent = huvudstadslage
    ? 'huvudstäderna i ' + (aktivRegionNamn || 'världen')
    : flagglage ? 'flaggorna i ' + (aktivRegionNamn || 'världen') : aktivRegionNamn || SPRAK.t('världen');
  // (svenskan säger "länder" även i delstatsregionen — den engelska texten
  // gäller bara USA: "all 50 states")
  document.getElementById('diplom-detalj').textContent = huvudstadslage || flagglage
    ? `alla ${seterraTotal} ${flagglage ? 'flaggor' : 'huvudstäder'} · 100 % rätt · tid ${seterraTimeEl.textContent}`
    : SPRAK.t('alla {n} länder · 100 % rätt · tid {tid}', { n: seterraTotal, tid: seterraTimeEl.textContent });
  document.getElementById('diplom-datum').textContent =
    new Date().toLocaleDateString(SPRAK.datum, { year: 'numeric', month: 'long', day: 'numeric' });
  document.getElementById('diplom-modal').style.display = 'flex';
  spela('fanfar');
});
document.getElementById('diplom-stang')?.addEventListener('click', () => {
  document.getElementById('diplom-modal').style.display = 'none';
});
document.getElementById('diplom-skriv')?.addEventListener('click', () => window.print());

document.getElementById('seterra-restart').addEventListener('click', () => startSeterra());
document.getElementById('seterra-vidare').addEventListener('click', () => switchMode('seterra'));
document.getElementById('seterra-retry').addEventListener('click', startSeterraRetry);
document.getElementById('modal-save').addEventListener('click', async () => {
  const knapp = document.getElementById('modal-save');
  const name = modalNameInput.value.trim();
  if (!name) { modalNameInput.focus(); return; }
  if (olampligtNamn(name)) { namnNekad(modalNameInput); return; }
  if (knapp.disabled) return;
  knapp.disabled = true;   // dubbelklick under sparandet gav dubbletter i listan
  const entry = await sparaMedNamn(name);
  knapp.disabled = false;
  closeNameModal();
  await renderHighscores(entry);
});
modalNameInput.addEventListener('keydown', e => {
  if (e.key === 'Enter') document.getElementById('modal-save').click();
});
document.getElementById('modal-skip').addEventListener('click', () => {
  closeNameModal();
  renderHighscores();
});
nameModalOverlay.addEventListener('click', e => {
  if (e.target === nameModalOverlay) { closeNameModal(); renderHighscores(); }
});

// ══════════════════════
// Lägesväxling
// ══════════════════════
function switchMode(mode, force) {
  if (mode === currentMode && !force) return;
  stoppaBlinkKvar();
  currentMode = mode;
  bildlage = mode === 'bildquiz';
  uppdateraHuvudstadslage();
  document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  if (mode === 'explore') {
    document.getElementById('explore-ui').style.display = '';
    document.getElementById('seterra-ui').style.display = 'none';
    document.getElementById('explore-toggle-buttons').style.display = '';
    hideExploreTooltip();
    clearInterval(seterraTimerInterval);
    seterraTarget = null;
    headerHint.textContent = SPRAK.t('Klicka på {ett}', { ett: ordEttLand() });
    resetOverlays();
    nollaStader();        // quizets kvittofärger på städerna hör inte hit
    sattUtforskBilder();
    utforskade.clear();   // nytt pass genom världsdelen
    activeCountry = null;
    infoCard.classList.remove('active');
    infoDefault.style.display = '';
    exploredCountEl.textContent = '0';
    uppdateraUtforskStader();
  } else {
    document.getElementById('explore-ui').style.display = 'none';
    document.getElementById('seterra-ui').style.display = '';
    document.getElementById('explore-toggle-buttons').style.display = 'none';
    // en kvardröjande utforska-tooltip (timern löper i upp till 4 s) skulle
    // annars gömma quizets markörtext mitt i rundan när timern slår till
    hideExploreTooltip();
    uppdateraQuizTexter();
    startSeterra();
  }
  huvudstadDirty();
  window.flaggtavla?.uppdatera();     // utforska-passet är nollat: tavlans bockar också
}
document.querySelectorAll('.mode-btn').forEach(btn => {
  btn.addEventListener('click', () => switchMode(btn.dataset.mode));
});

// ✨: blinka länderna man INTE hittat än — önskemål från träningsläget
// när de sista gömda länderna är svåra att se på den ifyllda kartan
document.getElementById('blink-kvar-btn').addEventListener('click', () => {
  const kvar = COUNTRIES.filter(c => !revealed.has(c.gid)).map(c => c.gid);
  if (!kvar.length) return;
  stoppaBlinkKvar();
  blinkKvarGids = kvar;
  let n = 0;
  // städerna: det är de vita cirklarna som blinkar, inte länderna
  const satt = utforskStadLage() ? setStad : setLand;
  blinkKvarTimer = setInterval(() => {
    for (const gid of kvar) satt(gid, { tips: n % 2 === 0 && !revealed.has(gid) });
    if (++n >= 6) stoppaBlinkKvar();
  }, 260);
});

document.getElementById('show-all-btn').addEventListener('click', () => {
  if (utforskStadLage()) {
    // städerna: alla namnrutor fram; landbilderna följer sin knapp
    COUNTRIES.forEach(c => { revealed.add(c.gid); utforskade.add(c.gid); });
    huvudstadDirty();
  } else COUNTRIES.forEach(c => revealCountry(c.gid));
  exploredCountEl.textContent = utforskade.size;
  if (COUNTRIES.length) showInfoCard(COUNTRIES[0]);
});
document.getElementById('hide-all-btn').addEventListener('click', () => {
  // bara en bulkversion av att klicka bort länderna ett och ett — därför
  // står räknaren kvar, precis som den gör vid enstaka klick
  resetOverlays();
  sattUtforskBilder();
  exploredCountEl.textContent = utforskade.size;
  activeCountry = null;
  infoCard.classList.remove('active');
  infoDefault.style.display = '';
});

// ── Besöksräknare: en anonym pinne per sidladdning, bucketad per dag —
// syns i Firebase-konsolen under 'besok'. Inga kakor, ingen spårning.
// Lokala körningar och förhandskanaler räknas inte. ──
if (firebaseDB && !/^(127\.|localhost)/.test(location.hostname)
    && !location.hostname.includes('--pr')) {
  const dag = new Date().toISOString().slice(0, 10);
  // den engelska sidan räknas för sig (besok/en-<dag>, besok/en-totalt)
  firebaseDB.ref('besok/' + SPRAK.besokPrefix + dag).transaction(c => (c || 0) + 1).catch(() => {});
  firebaseDB.ref('besok/' + SPRAK.besokPrefix + 'totalt').transaction(c => (c || 0) + 1).catch(() => {});
}

// ── Jonas high-five ──
const jonasImg = document.getElementById('jonas-img');
const highfiveCountEl = document.getElementById('highfive-count');
// ?v: service workern cachar ljudfiler för evigt — nya klatschen (syntad
// handklapp i stället för den gamla plingen) måste få en ny URL
const highfiveAudio = new Audio('high_five.wav?v=' + V);
// 'highfives2': räknaren flyttade hit när gamla nyckeln autoklickades
// sönder — gamla klienter är strandade av databasreglerna
const highfiveRef = firebaseDB ? firebaseDB.ref('highfives2') : null;
const startHifiCountEl = document.getElementById('start-hifi-count');
const startHifiImg = document.getElementById('start-hifi-img');
function sattHighfives(n) {
  highfiveCountEl.textContent = n;
  if (startHifiCountEl) startHifiCountEl.textContent = n;
}
if (highfiveRef) {
  highfiveRef.on('value', snap => sattHighfives(snap.val() || 0));
} else {
  sattHighfives(localStorage.getItem('highfive-count') || '0');
}
let hifiRaknade = 0;   // stoppar autoklickare: max 10 räknas per besök
function geHighfive(img) {
  if (!ljudAv) {
    highfiveAudio.currentTime = 0;
    // utan catch blev blockerad uppspelning (autoplay-regler, iOS i
    // tyst läge) ett ohanterat fel — 23 träffar i felspårningen
    highfiveAudio.play().catch(() => {});
  }
  img.src = 'Jonas_2.webp';
  setTimeout(() => { img.src = 'Jonas_1.webp'; }, 1000);
  if (hifiRaknade >= 10) return;   // festen fortsätter, men räknaren står still
  hifiRaknade++;
  window.kakSpara?.('high_five');
  if (highfiveRef) highfiveRef.transaction(cur => (cur || 0) + 1);
  else {
    const count = parseInt(localStorage.getItem('highfive-count') || '0', 10) + 1;
    localStorage.setItem('highfive-count', count);
    sattHighfives(count);
  }
}
jonasImg.addEventListener('click', () => geHighfive(jonasImg));
if (startHifiImg) document.getElementById('start-hifi').addEventListener('click', () => geHighfive(startHifiImg));

// ══════════════════════
// Konfetti + firande — samma som originalsidan
// ══════════════════════
function startConfetti(canvas) {
  const ctx = canvas.getContext('2d');
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ['#ff4444', '#ffdd00', '#44bb44', '#4488ff', '#ff44ff', '#ff8800', '#00ddff', '#ffd700'];
  const pieces = [];
  for (let i = 0; i < 200; i++) {
    pieces.push({
      x: Math.random() * canvas.width, y: Math.random() * -canvas.height,
      w: 6 + Math.random() * 8, h: 4 + Math.random() * 6,
      color: colors[Math.floor(Math.random() * colors.length)],
      speed: 1.5 + Math.random() * 3, drift: (Math.random() - 0.5) * 1.5,
      rot: Math.random() * Math.PI * 2, rotSpeed: (Math.random() - 0.5) * 0.15,
    });
  }
  let running = true;
  (function draw() {
    if (!running) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const p of pieces) {
      p.y += p.speed; p.x += p.drift; p.rot += p.rotSpeed;
      if (p.y > canvas.height) { p.y = -10; p.x = Math.random() * canvas.width; }
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    requestAnimationFrame(draw);
  })();
  return () => { running = false; ctx.clearRect(0, 0, canvas.width, canvas.height); };
}

function burstConfetti() {
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti-burst-canvas';
  document.body.appendChild(canvas);
  const ctx = canvas.getContext('2d');
  const W = window.innerWidth, H = window.innerHeight;
  canvas.width = W; canvas.height = H;
  const colors = ['#ff4444', '#ffdd00', '#44bb44', '#4488ff', '#ff44ff', '#ff8800', '#00ddff', '#ffd700'];
  const pieces = [];
  const cannons = [
    { x: 0, y: H, aMin: -1.35, aMax: -0.35 },
    { x: W, y: H, aMin: Math.PI + 0.35, aMax: Math.PI + 1.35 },
  ];
  for (const cannon of cannons) {
    for (let i = 0; i < 45; i++) {
      const angle = cannon.aMin + Math.random() * (cannon.aMax - cannon.aMin);
      const speed = 11 + Math.random() * 11;
      pieces.push({
        x: cannon.x, y: cannon.y,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        w: 6 + Math.random() * 7, h: 4 + Math.random() * 6,
        color: colors[Math.floor(Math.random() * colors.length)],
        rot: Math.random() * Math.PI * 2, rotSpeed: (Math.random() - 0.5) * 0.3,
      });
    }
  }
  const gravity = 0.32, duration = 1300;
  const start = performance.now();
  (function frame(now) {
    const t = now - start;
    ctx.clearRect(0, 0, W, H);
    const fade = Math.max(0, 1 - t / duration);
    for (const p of pieces) {
      p.vy += gravity; p.vx *= 0.99;
      p.x += p.vx; p.y += p.vy; p.rot += p.rotSpeed;
      ctx.save();
      ctx.globalAlpha = Math.min(1, fade * 1.6);
      ctx.translate(p.x, p.y); ctx.rotate(p.rot);
      ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (t < duration) requestAnimationFrame(frame);
    else canvas.remove();
  })(start);
}

function showCelebration(m, s) {
  const overlay = document.getElementById('celebration-overlay');
  document.getElementById('celebration-detail').innerHTML =
    SPRAK.t('{c} av {t} {lander} &bull; {w} fel &bull; {tid}', { c: seterraCorrect,
      t: seterraTotal, lander: ordFragor(), w: 0, tid: fmtTid(seterraTidExakt) });
  overlay.classList.add('active');
  const stopConfetti = startConfetti(document.getElementById('confetti-canvas'));
  const celebMusic = new Audio('CELEBRATION.mp3');
  celebMusic.loop = true; celebMusic.volume = 0.7;
  celebMusic.play().catch(() => {});
  const jonasEl = document.getElementById('celebration-jonas-img');
  let toggle = false;
  const jonasInterval = setInterval(() => {
    toggle = !toggle;
    jonasEl.src = toggle ? 'Jonas_2.webp' : 'Jonas_1.webp';
  }, 300);
  const celebAudio = new Audio('high_five.wav?v=' + V);
  celebAudio.play().catch(() => {});
  const soundInterval = setInterval(() => {
    celebAudio.currentTime = 0;
    celebAudio.play().catch(() => {});
  }, 800);
  const closeBtn = document.getElementById('celebration-close');
  const closeFn = () => {
    clearInterval(jonasInterval);
    clearInterval(soundInterval);
    stopConfetti();
    celebMusic.pause(); celebMusic.currentTime = 0;
    overlay.classList.remove('active');
    jonasEl.src = 'Jonas_1.webp';
    closeBtn.removeEventListener('click', closeFn);
    showNameModal(100, m, s);
  };
  closeBtn.addEventListener('click', closeFn);
}

// ══════════════════════
// Regionväljare / navigering
// ══════════════════════
// Startskalet: startsidan syns från allra första bildrutan (ingen blink av
// spelvyn), med laddskärmens jordglobsanimation och roterande tips tills
// kartan är redo. Variant väljs med ?ladd=1|2|3 (standard 1).
// Jonas berättelse under laddningen — visas i ordning och stannar på
// sista raden (vitsens poäng ska inte snurra tillbaka till början!)
const LADD_TIPS = [
  'Har du alltid velat ha koll på världskartan?',
  'Med minnestekniker är det enkelt!',
  'På den här sidan kan du lära dig Jonas bilder för ALLA världens länder…',
  'Du kommer imponera både på dig själv och din omgivning!',
  'Alldeles strax har vi laddat klart världen åt dig…',
  'Det kommer att vara väl värt väntan!',
  'Medan vi väntar kan du få höra en rolig vits:',
  'Var i världen är det billigast att köpa nötkreatur?',
  'I nordvästra Asien, för där har de Ko-rea! 😄',
];
let laddTipsTimer = null;
function visaStartSkal() {
  document.body.classList.add('startlage');
  document.querySelector('header').style.display = 'none';
  document.getElementById('spel-load').style.display = 'none';
  document.body.style.overflow = 'hidden';
  const sel = document.getElementById('region-selector');
  sel.classList.add('laddar');
  sel.style.display = '';
  document.getElementById('ladd-rida').style.display = 'block';   // stilarkets default är none
  requestAnimationFrame(() => sel.classList.add('synlig'));
  const skarm = document.getElementById('ladd-skarm');
  const variant = new URLSearchParams(location.search).get('ladd') || '3';
  skarm.classList.add('v' + (['1','2','3'].includes(variant) ? variant : '1'));
  if (variant === '2') {
    const jordar = ['🌍', '🌎', '🌏'];
    let i = 0;
    setInterval(() => { document.getElementById('ladd-emoji').textContent = jordar[++i % 3]; }, 700);
  }
  const info = document.getElementById('ladd-info');
  let t = 0;
  info.textContent = LADD_TIPS[0];
  laddTipsTimer = setInterval(() => {
    if (t >= LADD_TIPS.length - 1) { clearInterval(laddTipsTimer); return; }
    info.classList.add('byter');
    setTimeout(() => {
      info.textContent = LADD_TIPS[++t];
      info.classList.remove('byter');
    }, 400);
  }, 3200);
  const badge = document.getElementById('start-version');
  if (badge) badge.textContent = 'version ' + V;
}
function gomStartSkal() {
  clearInterval(laddTipsTimer);
  const skarm = document.getElementById('ladd-skarm');
  skarm.classList.add('klar');
  setTimeout(() => { skarm.style.display = 'none'; }, 650);
  const rida = document.getElementById('ladd-rida');
  rida.classList.add('borta');
  setTimeout(() => { rida.style.display = 'none'; }, 1000);
  document.getElementById('region-selector').classList.remove('laddar');
}

// Startläget: SAMMA jordglob som i spelet, snurrande i rymden bakom
// startöverlägget. Väljer man en världsdel flyger kameran dit och
// spelpanelerna tonar fram — man byter aldrig sida.
// Globen stannar aldrig helt: rör man den släpper snurren, men efter en
// liten stund tar den mjukt vid igen — åt samma håll som man drog.
let snurrId = null;
let snurrRikt = 1;           // senaste rotationsriktningen (österut = +1)
let snurrLas = false;        // rundturens Italien-steg håller globen stilla
let snurrAterTimer = null;
let pekarNere = false;
let startAvslojad = false;   // globen visad färdigritad första gången?
function startaSnurr(malFart) {
  stoppaSnurr();
  if (malFart == null) malFart = 1.6 * snurrRikt;
  if (malFart) snurrRikt = malFart > 0 ? 1 : -1;
  let fart = 0;              // mjuk start: farten glider upp mot målet
  let last = performance.now();
  const tick = t => {
    if (!document.body.classList.contains('startlage')) { snurrId = null; return; }
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    fart += (malFart - fart) * Math.min(1, dt * 1.2);
    const c = map.getCenter();
    map.setCenter([c.lng + fart * dt, c.lat]);
    snurrId = requestAnimationFrame(tick);
  };
  snurrId = requestAnimationFrame(tick);
}
function stoppaSnurr() {
  if (snurrId !== null) { cancelAnimationFrame(snurrId); snurrId = null; }
}
// efter beröring/zoom: vänta ut rörelsen och återuppta sedan en långsam snurr
function planeraSnurrAter() {
  clearTimeout(snurrAterTimer);
  snurrAterTimer = setTimeout(() => {
    if (document.body.classList.contains('startlage') && startAvslojad
        && !snurrLas && !pekarNere && snurrId === null && !map.isMoving()) {
      startaSnurr(0.9 * snurrRikt);
    }
  }, 1400);
}

// kamerapaddning så att globen ligger mitt i den FRIA ytan mellan
// titeltexten och knappraden — inte mitt i hela fönstret
function startPadding() {
  if (!map) return;   // före init/efter kartkrasch
  const hintEl = document.querySelector('.start-hint');
  const knapparEl = document.getElementById('start-knappar');
  let top = 0, bottom = 0;
  if (hintEl) top = Math.max(0, Math.round(hintEl.getBoundingClientRect().bottom) + 6);
  if (knapparEl) bottom = Math.max(0, Math.round(innerHeight - knapparEl.getBoundingClientRect().top) + 6);
  const max = innerHeight * 0.72;   // paddningen får aldrig äta upp kartan
  if (top + bottom > max) {
    const k = max / (top + bottom);
    top = Math.round(top * k); bottom = Math.round(bottom * k);
  }
  map.setPadding({ top, bottom, left: 0, right: 0 });
}

function startLage(flyg) {
  document.body.classList.add('startlage');
  huvudstadDirty();
  document.querySelector('header').style.display = 'none';
  const sel = document.getElementById('region-selector');
  clearTimeout(selGomTimer);   // en väntande döljning från utflygningen får inte släcka oss
  sel.style.display = '';
  requestAnimationFrame(() => sel.classList.add('synlig'));
  document.title = 'Jonas geografi';
  document.body.style.overflow = 'hidden';
  startPadding();
  // hela världen avslöjad: konstgloben i all sin prakt
  for (const f of regionsGj.features) setLand(f.id, { gron: false, tackt: false });
  map.resize();
  const badge = document.getElementById('start-version');
  if (badge) badge.textContent = 'version ' + V;
  visaMedaljer();
  if (!startAvslojad) {
    // första besöket: globen bakom ridån tills den är FÄRDIGRITAD —
    // snurren väntar också, annars blir kartan aldrig 'idle'
    map.jumpTo({ center: KAMERA.world.center, zoom: KAMERA.world.zoom });
    const klar = () => {
      if (startAvslojad) return;
      startAvslojad = true;
      // hur länge fick besökaren vänta innan globen var på plats?
      window.kakSpara?.('karta_laddad', { ms: Math.round(performance.now()) });
      gomStartSkal();
      if (document.body.classList.contains('startlage')) startaSnurr();
      // (en inbjudan till en egen topplista, ?lista=, besvaras först)
      if (!localStorage.getItem('rundtur-klar')) setTimeout(() => listaInbjudan.then(startaIntro), 800);
      else setTimeout(() => listaInbjudan.then(startaStartNotiser), 1500);   // återvändare: korta notiser
    };
    map.once('idle', klar);
    setTimeout(klar, 12000);   // säkerhetsnät om rutorna strular
  } else if (flyg) {
    // snurren får inte starta förrän återflygningen är klar — varje
    // setCenter avbryter annars kamerans animation direkt
    map.flyTo({ center: KAMERA.world.center, zoom: KAMERA.world.zoom,
                duration: 2000, essential: true });
    map.once('moveend', () => {
      if (document.body.classList.contains('startlage')) startaSnurr();
    });
  } else {
    map.jumpTo({ center: KAMERA.world.center, zoom: KAMERA.world.zoom });
    startaSnurr();
  }

}

// Tillbaka till starten UTAN sidladdning: städa pågående läge, flyg ut
// till världsvyn och tona fram startöverlägget — samma glob hela tiden.
function tillbakaTillStart() {
  aktivUtmaning = null;          // utmaningen gäller bara tills man lämnar den
  aktivSlug = null;              // ordvalen (land/delstat) ska inte hänga kvar
  uppdateraOrdval();
  visaUsaLager(false);           // delstatslagren hör bara hemma i sin region
  const plattKnappStart = document.getElementById('view-platt');
  if (plattKnappStart) plattKnappStart.style.display = '';
  if (seterraTimerInterval) clearInterval(seterraTimerInterval);
  seterraTarget = null;
  cursorLabel.style.display = 'none';
  document.getElementById('world-setup-overlay').classList.remove('active');
  document.getElementById('info-card')?.classList.remove('active');
  if (infoDefault) infoDefault.style.display = '';
  switchMode('explore', true);
  if (aktivVy !== 'glob') setView('glob');
  startLage(true);
}

// rättighetsrutan (kartans attribution) får synas en kort stund första
// gången spelvyn visas och fäller sedan ihop sig till sin lilla ⓘ-knapp
let rattigheterDolda = false;
function fallIhopRattigheter() {
  if (rattigheterDolda) return;
  rattigheterDolda = true;
  setTimeout(() => {
    document.querySelectorAll('.maplibregl-ctrl-attrib.maplibregl-compact-show').forEach(el => {
      el.classList.remove('maplibregl-compact-show');
      el.removeAttribute('open');
    });
  }, 5000);
}

let selGomTimer = null;
function lamnaStart() {
  stoppaSnurr();
  slappStartHover();   // världsdels-skimret får inte fastna i kartans state
  fallIhopRattigheter();
  const sel = document.getElementById('region-selector');
  sel.classList.remove('synlig');
  clearTimeout(selGomTimer);
  selGomTimer = setTimeout(() => { sel.style.display = 'none'; }, 450);
  document.body.classList.remove('startlage');
  huvudstadDirty();
  document.body.classList.add('flyger');          // panelerna tonar in när kameran är framme
  document.querySelector('header').style.display = '';
  document.getElementById('back-btn').style.display = '';   // dold i grundmarkupen
  map.resize();   // panelbredden ändras när infopanelen kommer fram
  const fram = () => document.body.classList.remove('flyger');
  map.once('moveend', fram);
  setTimeout(fram, 3200);                          // säkerhetsnät
}

// startknapparna: ingen sidladdning — kameran flyger till världsdelen
async function gaTillRegion(slug, del) {
  startaForladdning();   // nu behövs sömlösa kartrutor på riktigt
  history.pushState({}, '', '?region=' + slug + (del ? '&del=' + del : ''));
  lamnaStart();
  if (slug === 'world') worldFlow();
  else {
    await startRegion(slug, true, del);
    const raw = await loadRegionConfig(slug);
    // stora världsdelar: erbjud uppdelningen direkt vid ankomst
    if (!del && delarFor(raw).length) visaDelVal(slug, raw);
    else spelTourVidBehov();   // första besöket i spelvyn: förklara lägena
  }
}

// ── Delvalsrutan: träna en bit i taget av de stora världsdelarna ──
const delOverlay = document.getElementById('del-overlay');
function visaDelVal(slug, raw) {
  const delar = delarFor(raw);
  if (!delar.length) return;
  window.flaggblixt?.stang();   // en Flaggblixt-runda (mikrofonen) stängs först
  document.getElementById('del-rubrik').textContent = raw.name.toUpperCase();
  const lista = document.getElementById('del-knappar');
  lista.innerHTML = '';
  const gor = (namn, antal, id, hel) => {
    const k = document.createElement('button');
    if (hel) k.className = 'hel';
    k.innerHTML = `${escHtml(namn)}<i>${antal} länder</i>`;
    k.addEventListener('click', async () => {
      delOverlay.classList.remove('active');
      history.replaceState({}, '', '?region=' + slug + (id ? '&del=' + id : ''));
      await startRegion(slug, false, id);
      switchMode(currentMode, true);   // börja om i aktuellt läge med nya länderna
      spelTourVidBehov();
    });
    lista.appendChild(k);
  };
  for (const d of delar) gor(d.namn, d.lander.length, d.id, false);
  gor('Hela ' + raw.name, raw.countries.length, null, true);
  delOverlay.classList.add('active');
}
document.getElementById('spel-delar').addEventListener('click', async () => {
  if (!aktivSlug || aktivSlug === 'world') return;
  visaDelVal(aktivSlug, await loadRegionConfig(aktivSlug));
});
document.getElementById('ova-del-btn')?.addEventListener('click', async () => {
  if (!aktivSlug || aktivSlug === 'world') return;
  window.kakSpara?.('ova_del_klick', { region: aktivSlug, fel: seterraWrong });
  visaDelVal(aktivSlug, await loadRegionConfig(aktivSlug));
});
delOverlay.addEventListener('click', e => {
  if (e.target === delOverlay) delOverlay.classList.remove('active');
});
// USA:s delstater innan regionen är släppt på svenska sajten (sprak.js
// SLAPPT): ingen startknapp (medaljerna och ▶ letar bland knapparna)
if (!SPRAK.tillat('usa')) document.querySelector('.start-knappar .knapp[href="?region=usa"]')?.remove();
else {
  const uv = document.getElementById('start-video-usa');
  if (uv) { uv.dataset.video = USA_VIDEO.id; uv.title = USA_VIDEO.text; }
}
// Alla flaggor (flaggalleriet) finns bara på svenska; knappen är en vanlig
// länk, så klick-, medalj- och ▶-koden nedan väljer bara regionknapparna
{
  const fk = document.getElementById('flagg-knapp');
  if (fk && SPRAK.lang === 'sv') {
    fk.href = 'flaggor.html';
    fk.title = 'Bläddra bland alla världens flaggor med minnesbilder';
    fk.hidden = false;
  } else fk?.remove();
  // Kungalängden likaså (kungalangden.html, v128)
  const kk = document.getElementById('kung-knapp');
  if (kk && SPRAK.lang === 'sv') {
    kk.href = 'kungalangden.html';
    kk.title = 'Lär dig alla Sveriges regenter från Gustav Vasa på en minnespromenad';
    kk.hidden = false;
  } else kk?.remove();
}
document.querySelectorAll('.start-knappar .knapp[href^="?region="]').forEach(a => {
  a.addEventListener('click', e => {
    if (e.target.closest('.knapp-video')) return;   // ▶ sköter sig själv
    e.preventDefault();
    gaTillRegion(new URL(a.href, location.href).searchParams.get('region'));
  });
});
window.addEventListener('popstate', () => {
  const r = new URLSearchParams(location.search).get('region');
  // bakåt till starten: sömlöst, utan omladdning (en sida utan startsida
  // laddar om och hamnar i sin region)
  if (!r) { if (SPRAK.startRegion) location.reload(); else tillbakaTillStart(); }
  else location.reload();          // bakåt/framåt mellan regioner: enklast så
});


// ══════════════════════
// Medaljer: personbästa i klassiska quizet per region (guld 100, silver 90,
// brons 70) — visas som märken på startsidans knappar
// ══════════════════════
function medaljFor(pct) { return pct >= 100 ? '🥇' : pct >= 90 ? '🥈' : pct >= 70 ? '🥉' : ''; }
// klick på medaljen visar resultatet bakom den — utan att knappen
// under hinner resa i väg till regionen
// typ: undefined (länderna), 'huvudstad' eller 'flagga'
function visaMedaljInfo(span, slug, typ) {
  let ruta = document.getElementById('medalj-info');
  if (!ruta) {
    ruta = document.createElement('div');
    ruta.id = 'medalj-info';
    document.body.appendChild(ruta);
  }
  const pct = +localStorage.getItem((typ ? 'medalj-' + typ + '-' : 'medalj-') + slug) || 0;
  ruta.textContent = typ === 'huvudstad' ? `🏛️ ${medaljFor(pct)} Huvudstäder — ditt rekord: ${pct} %`
    : typ === 'flagga' ? `🚩 ${medaljFor(pct)} Flaggor — ditt rekord: ${pct} %`
    : `${medaljFor(pct)} Ditt rekord: ${pct} %`;
  const r = span.getBoundingClientRect();
  // klampa in i vyn — medaljerna vid kanten fick annars bubblan avklippt
  // utanför skärmen på smala mobiler
  const halv = ruta.getBoundingClientRect().width / 2 + 8;
  ruta.style.left = Math.max(halv, Math.min(window.innerWidth - halv, r.left + r.width / 2)) + 'px';
  ruta.style.top = (r.top - 10) + 'px';
  ruta.classList.add('synlig');
  clearTimeout(visaMedaljInfo._timer);
  visaMedaljInfo._timer = setTimeout(() => ruta.classList.remove('synlig'), 2200);
}
function visaMedaljer() {
  const knappar = [...document.querySelectorAll('.start-knappar .knapp[href^="?region="]')]
    .map(a => [a, new URL(a.href, location.href).searchParams.get('region')]);
  // kungalängden har en egen sida men samma slags medalj (Rätt ordning i kungar.js)
  const kung = document.getElementById('kung-knapp');
  if (kung) knappar.push([kung, 'kungar']);
  knappar.forEach(([a, slug]) => {
    const pct = +localStorage.getItem('medalj-' + slug) || 0;
    const m = medaljFor(pct);
    let span = a.querySelector('.medalj');
    if (!m) { if (span) span.remove(); return; }
    if (!span) {
      span = document.createElement('span');
      span.className = 'medalj';
      span.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        visaMedaljInfo(span, slug);
      });
      a.appendChild(span);
    }
    span.textContent = m;
    span.title = `Ditt rekord: ${pct} %`;
  });
  // (en huvudstadsmedalj från förhandsvisningen syns först när
  // huvudstäderna är släppta, sprak.js SLAPPT)
  if (SPRAK.slappt('huvudstader')) visaHuvudstadMedaljer('huvudstad', 'Huvudstäder');
  visaHuvudstadMedaljer('flagga', 'Flaggor');
  // medaljerna som finns packas i rad (glob.html --plats): ingen tom lucka
  // där en medalj saknas, och raden når inte filmknappen i onödan
  document.querySelectorAll('.start-knappar .knapp[href^="?region="]').forEach(a => {
    const finns = ['.medalj', '.medalj-huvudstad', '.medalj-flagga']
      .map(k => a.querySelector(':scope > ' + k)).filter(Boolean);
    finns.forEach((span, i) => span.style.setProperty('--plats', i));
    a.classList.toggle('tre-medaljer', finns.length === 3);
  });
}
// huvudstadsquizets och flaggquizets medaljer: var sin liten medalj (med en
// pelarbyggnad resp. en flagga) bredvid landquizets uppe till vänster på
// världsdelens knapp
function visaHuvudstadMedaljer(typ, rubrik) {
  document.querySelectorAll('.start-knappar .knapp[href^="?region="]').forEach(a => {
    const slug = new URL(a.href, location.href).searchParams.get('region');
    const pct = SPRAK.lang === 'sv' ? +localStorage.getItem(`medalj-${typ}-${slug}`) || 0 : 0;
    const m = medaljFor(pct);
    let span = a.querySelector('.medalj-' + typ);
    if (!m) { if (span) span.remove(); return; }
    if (!span) {
      span = document.createElement('span');
      span.className = 'medalj-' + typ;
      span.addEventListener('click', e => {
        e.preventDefault();
        e.stopPropagation();
        visaMedaljInfo(span, slug, typ);
      });
      a.appendChild(span);
    }
    span.textContent = m;
    span.title = `${rubrik} — ditt rekord: ${pct} %`;
  });
}

// ══════════════════════
// Jorden runt: valfritt kampanjläge — res världsdel för världsdel, stämpel
// i passet vid minst 80 % i klassiska quizet, nästa stopp låses upp.
// Fritt spel påverkas inte.
// ══════════════════════
const RESA_ORDNING = ['sydamerika', 'nordamerika', 'europa', 'afrika', 'asien', 'oceanien', 'vastindien', 'world'];
// Segerfilmen som spelas när HELA resan är klar. Fyll i YouTube-id:t när
// filmen är inspelad (flera delar separeras med komma) — tills dess visas
// bara pokaltexten, ingen knapp.
const SEGER_VIDEO = '';
const RESA_NAMN = { europa: 'Europa', sydamerika: 'Sydamerika', nordamerika: 'Nordamerika',
  afrika: 'Afrika', asien: 'Asien', oceanien: 'Oceanien', vastindien: 'Västindien',
  world: 'Hela världen 🌍', usa: SPRAK.t('USA:s delstater') + ' 🇺🇸' };   // usa: bara visningsnamn
                                    // (utmaningar m.m.) — INTE med i resan
function resaState() {
  let resa;
  try { resa = JSON.parse(localStorage.getItem('varldsresa')) || { steg: 0, klara: {} }; }
  catch (e) { resa = { steg: 0, klara: {} }; }
  // aktuellt stopp härleds ur stämplarna — så tål sparade resor att
  // ordningen på stoppen ändras
  resa.steg = RESA_ORDNING.findIndex(s => resa.klara[s] == null);
  if (resa.steg < 0) resa.steg = RESA_ORDNING.length;
  return resa;
}
// ── Passet: en riktig gummistämpel per klarad världsdel ──
// Varje stopp har egen bläckfärg och eget motiv; stämpeln ritas som SVG
// (skarp i alla storlekar) med sliten kant via en brusförskjutning.
const STAMPEL = {
  sydamerika:  { ink: '#2f7d4f', motiv: '🦙', ort: 'AMAZONAS' },
  nordamerika: { ink: '#2a5fa8', motiv: '🗽', ort: 'GREAT LAKES' },
  europa:      { ink: '#7a3f9d', motiv: '🏰', ort: 'ALPERNA' },
  afrika:      { ink: '#c9701c', motiv: '🦁', ort: 'SAHARA' },
  asien:       { ink: '#b0343c', motiv: '🐼', ort: 'HIMALAYA' },
  oceanien:    { ink: '#12796f', motiv: '🦘', ort: 'KORALLHAVET' },
  vastindien:  { ink: '#b3357f', motiv: '🌴', ort: 'KARIBIEN' },
  world:       { ink: '#a8811d', motiv: '🌍', ort: 'HELA JORDEN' },
};
function passStampelSvg(slug, procent, i) {
  const s = STAMPEL[slug] || STAMPEL.world;
  const namn = (RESA_NAMN[slug] || slug).replace(' 🌍', '').toUpperCase();
  const lut = (i % 5) * 7 - 14;                 // varje stämpel lite på sned
  const id = 'st-' + slug;
  return `<svg viewBox="0 0 200 200" role="img" aria-label="Stämpel ${escHtml(namn)}"
      style="transform:rotate(${lut}deg)">
    <defs>
      <path id="${id}-topp" d="M100,100 m-72,0 a72,72 0 1,1 144,0" fill="none"/>
      <path id="${id}-bott" d="M100,100 m-64,0 a64,64 0 0,0 128,0" fill="none"/>
      <filter id="${id}-slit" x="-20%" y="-20%" width="140%" height="140%">
        <feTurbulence type="fractalNoise" baseFrequency="0.55" numOctaves="3" seed="${7 + i}"/>
        <feDisplacementMap in="SourceGraphic" scale="3.2" xChannelSelector="R" yChannelSelector="G"/>
      </filter>
    </defs>
    <g filter="url(#${id}-slit)" fill="none" stroke="${s.ink}" opacity="0.88">
      <circle cx="100" cy="100" r="92" stroke-width="5"/>
      <circle cx="100" cy="100" r="80" stroke-width="2"/>
      <g fill="${s.ink}" stroke="none" font-family="Verdana,sans-serif" font-weight="700">
        <text font-size="17" letter-spacing="1.5">
          <textPath href="#${id}-topp" startOffset="50%" text-anchor="middle">${escHtml(namn)}</textPath>
        </text>
        <text font-size="11" letter-spacing="1.2" opacity=".85">
          <textPath href="#${id}-bott" startOffset="50%" text-anchor="middle">${escHtml(s.ort)}</textPath>
        </text>
        <text x="100" y="150" font-size="15" text-anchor="middle">${procent} %</text>
      </g>
      <line x1="34" y1="128" x2="166" y2="128" stroke-width="2" opacity=".8"/>
    </g>
    <text x="100" y="112" font-size="52" text-anchor="middle">${s.motiv}</text>
  </svg>`;
}
function visaPassStamplar(resa) {
  const ruta = document.getElementById('pass-stamplar');
  if (!ruta) return;
  const klara = RESA_ORDNING.filter(slug => resa.klara[slug] != null);
  ruta.innerHTML = klara.length
    ? klara.map((slug, i) => passStampelSvg(slug, resa.klara[slug], i)).join('')
    : '<div class="pass-tom">Ännu inga stämplar — klara ett stopp så får du din första!</div>';
  const agare = document.getElementById('pass-agare');
  if (agare) {
    const namn = localStorage.getItem(UTM_NAMN_KEY);
    agare.textContent = (namn ? namn.toUpperCase() + ' · ' : '') +
      `${klara.length} / ${RESA_ORDNING.length} STÄMPLAR`;
  }
}

function visaResa() {
  const resa = resaState();
  visaPassStamplar(resa);
  const lista = document.getElementById('resa-lista');
  lista.innerHTML = RESA_ORDNING.map((slug, i) => {
    const namn = RESA_NAMN[slug];
    if (resa.klara[slug] != null)
      return `<div class="resa-rad klar">✅ <b>${namn}</b><i>${resa.klara[slug]} %</i>` +
        `<button class="resa-res igen" data-slug="${slug}" title="Res tillbaka och spela igen">Res igen</button></div>`;
    if (i === resa.steg)
      return `<div class="resa-rad nu">▶ <b>${namn}</b><button class="resa-res" data-slug="${slug}">Res hit!</button></div>`;
    return `<div class="resa-rad last">🔒 <b>${namn}</b></div>`;
  }).join('');
  const klar = resaState().steg >= RESA_ORDNING.length;
  document.getElementById('resa-klart').style.display = klar ? '' : 'none';
  document.getElementById('resa-seger').style.display = klar && SEGER_VIDEO ? '' : 'none';
  document.getElementById('resa-modal').style.display = 'flex';
}
document.getElementById('resa-seger')?.addEventListener('click', () => {
  if (SEGER_VIDEO) oppnaVideo(SEGER_VIDEO.split(','));
});
document.getElementById('resa-kryss')?.addEventListener('click', () => {
  document.getElementById('resa-modal').style.display = 'none';
});
// mobilen: passet fälls ut bakom passikonen (på datorn syns det alltid)
document.getElementById('pass-oppna')?.addEventListener('click', () => {
  const bok = document.getElementById('pass-bok');
  const oppet = bok.classList.toggle('oppen');
  document.getElementById('pass-oppna').innerHTML =
    oppet ? '🛂 Dölj passet' : '🛂 Visa passet';
});
document.getElementById('resa-knapp')?.addEventListener('click', e => { e.preventDefault(); visaResa(); });
document.getElementById('resa-stang')?.addEventListener('click', () => {
  document.getElementById('resa-modal').style.display = 'none';
});
document.getElementById('resa-modal')?.addEventListener('click', e => {
  if (e.target === e.currentTarget) e.currentTarget.style.display = 'none';
  const res = e.target.closest('.resa-res');
  if (res) { e.currentTarget.style.display = 'none'; gaTillRegion(res.dataset.slug); }
});

// Världstestets uppställning (antal länder + start) — bunden EN gång
let worldCount = 50;
document.querySelectorAll('#world-count-buttons button').forEach(b => {
  b.addEventListener('click', () => {
    document.querySelectorAll('#world-count-buttons button').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    worldCount = +b.dataset.count;
  });
});
document.getElementById('world-start-btn').addEventListener('click', async () => {
  document.getElementById('world-setup-overlay').classList.remove('active');
  await startWorld(worldCount);
});
// önskemål från en spelare: topplistan ska gå att nå redan HÄR, utan att
// behöva spela en runda först. Rekordlistorna finns per antal, så knappen
// visar listan för det antal som är valt i knappraden ovanför.
document.getElementById('world-mina-btn').addEventListener('click', () => {
  bildlage = false;   // världstestets listor är klassiska quizets
  // ...för det läge spelaren valt (alla världsdelar har huvudstäder och
  // flaggor)
  huvudstadslage = HUVUDSTAD.size > 0 && villFraga === 'huvudstad';
  flagglage = SPRAK.lang === 'sv' && villFraga === 'flagga';
  HS_BAS = 'glob-world-highscores-' + (worldCount === 999 ? 'alla' : worldCount);
  uppdateraHsKey();
  aktivRegionNamn = worldCount === 999
    ? 'hela världen (alla länder)' : `hela världen (${worldCount} länder)`;
  visaTopplista('mina');
});
function worldFlow() {
  spelPadding();
  document.getElementById('view-orig').style.display = 'none';
  document.title = 'Hela världen – Jonas geografi';
  document.querySelector('header h1').textContent = 'Hela världen 🌍';
  visaSpelVideo(null);   // världstestet har ingen egen film
  const overlay = document.getElementById('world-setup-overlay');
  overlay.classList.add('active');
  document.getElementById('world-setup-loading').style.display = 'none';
  document.getElementById('world-setup-ready').style.display = '';
  // visa globen bakom modalen under tiden
  for (const f of regionsGj.features) setLand(f.id, { gron: false, tackt: false });
}
document.getElementById('back-btn').addEventListener('click', () => {
  history.pushState({}, '', window.location.pathname);
  tillbakaTillStart();
});

// ══════════════════════
// Rundturerna: Jonas (riktiga foton, ny pose per steg) berättar medan en
// strålkastare lyfter fram delar av sidan. Samma maskineri driver både
// startsidans rundtur och spelvyns genomgång av lägena.
// Stegflaggor:  stor = stora Jonas utan strålkastare,  el = mål (element
// eller ruta),  rund = runt hål,  hoger = Jonas står till höger,
// spegel = spegelvänd pose,  knapp = text på gå-vidare-knappen.
// ══════════════════════
const introOverlay = document.getElementById('intro-overlay');
const introJonas = document.getElementById('intro-jonas');
const introBubbla = document.getElementById('intro-bubbla');
const introText = document.getElementById('intro-text');
const introNasta = document.getElementById('intro-nasta');
const introHoppa = document.getElementById('intro-hoppa');
const introLank = document.getElementById('intro-lank');
const introVideo = document.getElementById('intro-video');
const tourHal = document.getElementById('tour-hal');

// jordglobens ruta på skärmen: centrum via kartprojektionen, radien ur
// zoomnivån (globens omkrets = kartvärldens bredd i pixlar)
function globRect() {
  if (!map) return null;   // före init/efter kartkrasch — anroparen hoppar över
  const c = map.project(map.getCenter());
  let r = 512 * Math.pow(2, map.getZoom()) / (2 * Math.PI);
  r = Math.min(r, window.innerHeight * 0.42, window.innerWidth * 0.42);
  return { left: c.x - r, top: c.y - r, right: c.x + r, bottom: c.y + r,
           width: r * 2, height: r * 2 };
}

const TOUR = [
  { stor: true, bild: 'assets/jonas/hej.webp', knapp: 'Visa mig runt!',
    text: 'Hej! Det är jag som är Jonas, och det här är min geografisida. Ska jag visa dig runt?' },
  { el: globRect, rund: true, bild: 'assets/jonas/upp.webp', italien: true,
    text: 'Alla minns var Italien ligger eftersom det ser ut som en stövel. På samma sätt går det att hitta på en bild för varje land i världen och på så vis minnas det mycket lättare!' },
  { el: () => document.getElementById('start-knappar'), bild: 'assets/jonas/ner.webp',
    // Jonas svävar mitt ovanför knappraden och pekar ner på den
    asp: 0.50, plats: (r, jw) => ({ left: r.left + r.width / 2 - jw / 2,
      bottom: window.innerHeight - r.top + 20 }),
    text: 'Du kan träna på en världsdel i taget eller utmana dig på hela världen på en gång!' },
  { el: () => document.getElementById('resa-knapp'), bild: 'assets/jonas/lugn2.webp',
    // snett ovanför resknappen, alldeles intill
    plats: (r, jw) => ({ left: r.left - jw * 0.7,
      bottom: window.innerHeight - r.top + 14 }),
    text: 'Om du vill gå igenom hela sidan systematiskt rekommenderar jag Jorden runt-resan!' },
  { el: () => document.getElementById('start-video-syd'), bild: 'assets/jonas/kul.webp',
    // tätt till vänster om play-knappen, bubblan på andra sidan
    asp: 0.68, plats: (r, jw) => ({ left: r.left - jw - 18, bottom: 0,
      bubbLeft: r.right + 26 }),
    text: 'Varje världsdel har en film bakom play-knappen! Om något är oklart är det en bra idé att titta på filmen om Sydamerikas länder där jag också förklarar hur minnesteknikerna fungerar!' },
  { el: () => document.getElementById('start-hifi'), bild: 'assets/jonas/smash.webp',
    hoger: true, spegel: true,
    text: 'Varje gång du känner dig extra nöjd med att ha lyckats minnas något är du välkommen att ge mig en high five i hörnet!' },
  { el: () => document.getElementById('feedback-knapp'), rund: true,
    bild: 'assets/jonas/upp.webp', spegel: true,
    text: 'Och bakom brevet här uppe kan du tycka till om sidan! Jag tar jättegärna emot feedback och förslag på förbättringar.' },
  { stor: true, bild: 'assets/jonas/masken.webp', knapp: 'Nu kör vi!',
    text: 'Kör hårt!' },
];

// kort engångsnotis för den som redan sett rundturen innan
// feedbackknappen fanns: bara "psst, nu kan du tycka till"-steget
const FEEDBACK_TIPS = [
  { el: () => document.getElementById('feedback-knapp'), rund: true,
    bild: 'assets/jonas/upp.webp', spegel: true, knapp: 'Tack, bra att veta!',
    text: 'Psst — en nyhet! Bakom brevet här uppe kan du numera tycka till om sidan. Jag tar jättegärna emot feedback och förslag på förbättringar!' },
];
function startaFeedbackTips(vidSlut) {
  if (localStorage.getItem('feedback-tips-klar')) return false;
  if (!document.body.classList.contains('startlage')) return false;
  if (introOverlay.style.display !== 'none') return false;   // annan tur igång
  startaTour(FEEDBACK_TIPS, 'feedback-tips-klar', vidSlut);
  return true;
}

// samma sorts notis för installationen: många spelar vidare i webbläsaren
// utan att ha sett att sidan går att lägga som app — och missar därmed att
// den funkar utan internet
const INSTALL_TIPS = [
  { el: () => document.getElementById('installera-knapp'),
    bild: 'assets/jonas/ner.webp', knapp: 'Tack, bra att veta!',
    text: 'Psst — en sak till! Spelet går att lägga som en app på hemskärmen. Tryck på knappen här nere, så får du en egen ikon att starta från — och då funkar hela världen även när du är utan internet, till exempel i bilen eller på flyget!' },
];

// Knappen finns bara på mobilen, bara på startskärmen, och på Android först
// när webbläsaren sagt ifrån att appen går att installera — och det beskedet
// (beforeinstallprompt) kan komma både före och efter att vi vill visa
// notisen. Därför en väntflagga i stället för en engångstimer.
let installTipsVantar = false;
function forsokInstallTips() {
  if (!installTipsVantar) return;
  if (localStorage.getItem('install-tips-klar')) { installTipsVantar = false; return; }
  if (!document.body.classList.contains('startlage')) return;
  if (introOverlay.style.display !== 'none') return;   // annan tur igång
  // position: fixed ⇒ offsetParent är alltid null; en dold knapp har i
  // stället nollstor ruta
  const r = installKnapp.getBoundingClientRect();
  if (!r.width || !r.height) return;   // dator, installerad app, eller inget att installera
  installTipsVantar = false;
  startaTour(INSTALL_TIPS, 'install-tips-klar', null);
}

// v115: nu finns flaggorna! Återvändare får veta det en gång, före de andra
// notiserna (sedan v119 efter huvudstadsnyheten). Nya besökare möter flaggorna i spelgenomgången (SPEL_TOUR),
// så när den gåtts klart behövs ingen notis (nastaSteg). Bara svenska sajten.
// Länken går till flaggalleriet och räknas som att notisen är sedd.
const FLAGG_TIPS = [
  { stor: true, bild: 'assets/jonas/kul.webp', knapp: 'Tack, bra att veta!',
    lank: { text: 'Visa mig flaggorna!', href: 'flaggor.html' },
    text: 'Psst — en nyhet! Nu kan du lära dig alla världens flaggor här, med en minnesbild till varje flagga. Välj en världsdel och tryck på Flaggor, eller bläddra bland alla flaggor på en gång!' },
];
function startaFlaggTips(vidSlut) {
  if (SPRAK.lang !== 'sv') return false;
  if (localStorage.getItem('flagg-tips-klar')) return false;
  if (!document.body.classList.contains('startlage')) return false;
  if (introOverlay.style.display !== 'none') return false;   // annan tur igång
  startaTour(FLAGG_TIPS, 'flagg-tips-klar', vidSlut);
  return true;
}

// v119: nu finns huvudstäderna (släppta 12 december, v118)! Som
// flaggnyheten: återvändare får veta det en gång, först av notiserna (den
// nyaste nyheten), och en klar spelgenomgång som visade huvudstadssteget
// räknas som sedd nyhet (nastaSteg). Bara svenska sajten och bara när
// huvudstäderna finns. Länken öppnar Sydamerika (där Jonas
// huvudstadsfilm finns) i Utforska med Huvudstäder valt, och räknas som
// att notisen är sedd.
const HUVUDSTAD_TIPS = [
  { stor: true, bild: 'assets/jonas/stark.webp', knapp: 'Tack, bra att veta!',
    lank: { text: 'Visa huvudstäderna!', href: '?region=sydamerika',
      innan: () => { try { localStorage.setItem('utforska-fraga', 'huvudstad'); } catch (e) {} } },
    text: 'Psst — en nyhet! Nu kan du lära dig alla världens huvudstäder här, med mina minnesregler som ledtrådar. Välj en världsdel och tryck på Huvudstäder!',
    video: HUVUDSTAD_VIDEO },
];
function startaHuvudstadTips(vidSlut) {
  if (SPRAK.lang !== 'sv' || !SPRAK.slappt('huvudstader') || HUVUDSTAD.size === 0) return false;
  if (localStorage.getItem('huvudstad-tips-klar')) return false;
  // den som redan valt Huvudstäder (v118, före notisen) vet om dem
  if (localStorage.getItem('utforska-fraga') === 'huvudstad' || localStorage.getItem('quiz-fraga') === 'huvudstad') {
    localStorage.setItem('huvudstad-tips-klar', '1');
    return false;
  }
  if (!document.body.classList.contains('startlage')) return false;
  if (introOverlay.style.display !== 'none') return false;   // annan tur igång
  startaTour(HUVUDSTAD_TIPS, 'huvudstad-tips-klar', vidSlut);
  return true;
}

// återvändarnas korta engångsnotiser — en i taget, aldrig två på varandra
function startaStartNotiser() {
  installTipsVantar = true;
  const resten = () => {
    const visarFeedback = startaFeedbackTips(() => {
      introOverlay.style.display = 'none';
      forsokInstallTips();
    });
    if (!visarFeedback) forsokInstallTips();
  };
  const flaggor = () => {
    const visarFlaggor = startaFlaggTips(() => {
      introOverlay.style.display = 'none';
      resten();
    });
    if (!visarFlaggor) resten();
  };
  const visarHuvudstader = startaHuvudstadTips(() => {
    introOverlay.style.display = 'none';
    flaggor();
  });
  if (!visarHuvudstader) flaggor();
}

// spelvyns genomgång: förklarar lägena första gången man är inne.
// På datorn ställer sig Jonas rakt under knappen han berättar om,
// med pratbubblan bredvid sig.
function underKnappen(r, jw) {
  const jh = Math.min(window.innerHeight * 0.36, 320);
  return { left: r.left + r.width / 2 - jw / 2,
           bottom: Math.max(0, window.innerHeight - r.bottom - jh - 12) };
}
const SPEL_TOUR = [
  { stor: true, bild: 'assets/jonas/hej.webp', knapp: SPRAK.t('Ja, visa mig!'),
    text: SPRAK.t('Nu är vi inne! Ska jag snabbt förklara hur lägena funkar?') },
  { el: () => document.querySelector('.mode-btn[data-mode="explore"]'),
    bild: 'assets/jonas/upp.webp', plats: underKnappen,
    text: SPRAK.t('Vi börjar alltid i Utforska: klicka runt på länderna och kolla in bilderna och mina minnesknep!') },
  { el: () => document.querySelector('.info-panel'),
    bild: 'assets/jonas/kul.webp',
    plats: (r, jw) => ({ left: r.left - jw - 16, bottom: 0,
      bubbLeft: Math.max(16, r.left - jw - 452), svans: 'hoger' }),
    text: SPRAK.t('Klicka på ett land, så dyker det upp här! Du får se vad landet föreställer och ett minnesknep som kopplar bilden till landets namn.') },
  { el: () => document.querySelector('.mode-btn[data-mode="bildquiz"]'),
    bild: 'assets/jonas/pekar.webp', plats: underKnappen,
    text: SPRAK.t('Bildquiz är perfekt att börja träna med — jag frågar efter länderna medan bilderna fortfarande syns.') },
  { el: () => document.querySelector('.mode-btn[data-mode="seterra"]'),
    bild: 'assets/jonas/stark.webp', plats: underKnappen,
    text: SPRAK.t('Klassiskt Quiz är den riktiga utmaningen: inga bilder! Minst 80 % ger en stämpel i Jorden runt-resan — och 100 % ger ett diplom!') },
  // bara svenska sajten (texten översätts inte) och där huvudstäderna finns
  // (huvudstadSteg: en klar genomgång med det här steget räknas som sedd
  // huvudstadsnyhet, nastaSteg)
  { el: () => document.querySelector('.mode-btn[data-mode="seterra"]'),
    om: () => HUVUDSTAD.size > 0 && aktivSlug !== 'usa', huvudstadSteg: true,
    bild: 'assets/jonas/kul.webp', plats: underKnappen, video: HUVUDSTAD_VIDEO,
    text: 'Du kan också välja Huvudstäder! I Utforska upptäcker du städerna. I Bildquiz säger jag en huvudstad och du klickar på den vita cirkeln där staden ligger, och i Klassiskt Quiz klickar du på landet. Min minnesregel för huvudstaden finns som ledtråd!' },
  // Flaggor: bara svenska sajten, inte bland delstaterna. Pekar på
  // quizknappen som steget före: texten handlar mest om quizen (Utforskas
  // Flaggor-knapp visar bara tavlan att bläddra i). "Eller" svarar på
  // huvudstädernas steg ovan; utan det (huvudstäderna inte släppta,
  // sprak.js SLAPPT) står flaggorna på egna ben.
  { el: () => document.querySelector('.mode-btn[data-mode="seterra"]'),
    om: () => SPRAK.lang === 'sv' && aktivSlug !== 'usa',
    bild: 'assets/jonas/pekar.webp', plats: underKnappen,
    text: (SPRAK.slappt('huvudstader') ? 'Eller välj Flaggor: då' : 'Du kan också välja Flaggor! Då')
      + ' lägger jag ut flaggorna på en tavla, säger ett land och du klickar på rätt flagga. Fastnar du får du se min minnesbild för flaggan! I Utforska kan du bläddra bland flaggorna i lugn och ro.' },
  { el: () => document.getElementById('back-btn'), om: () => !SPRAK.startRegion,
    bild: 'assets/jonas/upp.webp', spegel: true, plats: underKnappen,
    text: SPRAK.t('Pilen tar dig tillbaka till jordgloben när du vill välja något annat.') },
  { stor: true, bild: 'assets/jonas/masken.webp', knapp: SPRAK.t('Nu kör vi!'),
    text: SPRAK.t('Kör hårt!') },
];

let aktivTour = TOUR;
let tourSteg = -1;
let tourNyckel = 'rundtur-klar';
let tourSlut = null;

// posernas bredd/höjd-förhållanden (beskurna figurer) — för placering
const POSE_ASP = { hej: 0.58, upp: 0.47, ner: 0.50, 'ner-hoger': 0.50,
  kul: 0.68, smash: 0.56, stark: 0.67, pekar: 0.54, lugn2: 0.57, masken: 0.82 };
const aspFor = bild =>
  POSE_ASP[(bild || '').replace(/^.*\//, '').replace('.webp', '')] || 0.55;

function visaHal(mal) {
  if (!mal) { nastaSteg(); return; }
  const r = mal.getBoundingClientRect ? mal.getBoundingClientRect() : mal;
  tourHal.style.left = (r.left - 8) + 'px';
  tourHal.style.top = (r.top - 8) + 'px';
  tourHal.style.width = (r.width + 16) + 'px';
  tourHal.style.height = (r.height + 16) + 'px';
  if (window.innerWidth <= 700) return;   // mobilen placerar bubblan själv
  // bubblan får aldrig täcka målet: ovanför mål i nedre halvan, annars under
  if (r.top > window.innerHeight / 2) {
    introBubbla.style.bottom = (window.innerHeight - r.top + 30) + 'px';
  } else {
    introBubbla.style.bottom =
      Math.max(40, window.innerHeight - r.bottom - introBubbla.offsetHeight - 46) + 'px';
  }
}

function visaTourSteg() {
  const s = aktivTour[tourSteg];
  // "Hoppa över" bara i riktiga turer — en ensam notis har redan en enda knapp
  introHoppa.style.display = (tourSteg === 0 && aktivTour.length > 1) ? '' : 'none';
  introOverlay.classList.toggle('steg', !s.stor);
  introOverlay.classList.toggle('hoger', !!s.hoger);
  introJonas.classList.toggle('spegel', !!s.spegel);
  tourHal.classList.toggle('rund', !!s.rund);
  // stövel-steget: globen vrids så att Italien hamnar mitt i cirkeln
  if (s.italien && map) {
    snurrLas = true;
    stoppaSnurr();
    map.easeTo({ center: [12.5, 42.5], duration: 1400, essential: true });
  } else if (snurrLas) {
    snurrLas = false;
    if (document.body.classList.contains('startlage')) startaSnurr(0.9 * snurrRikt);
  }
  // grundplacering (CSS) tills steget säger annat
  introJonas.style.left = ''; introJonas.style.bottom = '';
  introBubbla.style.left = ''; introBubbla.style.right = '';
  introBubbla.style.maxWidth = '';
  if (s.bild) introJonas.src = s.bild;
  introText.textContent = s.text;
  introNasta.textContent = s.knapp || SPRAK.t('Nästa');
  // videolänk i bubblan (HUVUDSTAD_VIDEO)
  introVideo.hidden = !s.video;
  if (s.video) introVideo.textContent = s.video.text;
  // notis med länk (FLAGG_TIPS, HUVUDSTAD_TIPS): länken är huvudknappen och får fokus
  introOverlay.classList.toggle('lank', !!s.lank);
  introLank.hidden = !s.lank;
  if (s.lank) {
    introLank.textContent = s.lank.text;
    introLank.href = s.lank.href;
    introLank.focus({ preventScroll: true });
  }
  if (s.el) {
    const mal = s.el();
    visaHal(mal);
    if (!mal) return;
    const r = mal.getBoundingClientRect ? mal.getBoundingClientRect() : mal;
    const W = window.innerWidth, H = window.innerHeight;
    if (W > 700) {
      // på större skärmar kan Jonas ställa sig alldeles intill målet
      if (s.plats) {
        const jh = Math.min(H * 0.36, 320);
        const jw = jh * aspFor(s.bild);
        const p = s.plats(r, jw);
        const vx = Math.max(8, Math.min(p.left, W - jw - 8));
        introJonas.style.left = vx + 'px';
        introJonas.style.bottom = Math.max(0, p.bottom) + 'px';
        let bubbLeft = p.bubbLeft != null ? p.bubbLeft : vx + jw + 14;
        let svansHoger = p.svans === 'hoger';
        if (p.bubbLeft == null && W - bubbLeft < 280) {
          bubbLeft = Math.max(16, vx - 414);   // trångt till höger → vänster sida
          svansHoger = true;
        }
        if (svansHoger) introOverlay.classList.add('hoger');   // svansen mot Jonas
        introBubbla.style.left = bubbLeft + 'px';
        introBubbla.style.maxWidth = Math.min(400, W - bubbLeft - 16) + 'px';
      }
      return;
    }
    // ── mobil: Jonas får aldrig skymma målet — då flyttar han sig ovanför
    // det — och bubblan ligger ovanför Jonas (eller ovanför målet) ──
    const jh = H * 0.30, jw = jh * aspFor(s.bild);
    let jLeft = s.hoger ? W * 0.98 - jw : W * 0.02;
    let jBottom = 0;
    const skymmer = r.bottom > H - jh - 14
      && r.right > jLeft - 14 && r.left < jLeft + jw + 14;
    if (skymmer) {
      jBottom = H - r.top + 12;
      jLeft = Math.max(8, Math.min(r.left + r.width / 2 - jw / 2, W - jw - 8));
    }
    introJonas.style.left = jLeft + 'px';
    introJonas.style.bottom = jBottom + 'px';
    const bh = introBubbla.offsetHeight;
    let bb = jBottom + jh + 26;   // svansen sticker ner — täck aldrig Jonas
    if (H - bb - bh < r.bottom + 6 && H - bb > r.top - 6) {
      // bubblan skulle skymma målet → lägg den ovanför, aldrig utanför skärmen
      bb = Math.min(H - r.top + 16, H - 6 - bh);
    }
    introBubbla.style.bottom = bb + 'px';
    // svansen pekar mot Jonas
    introBubbla.style.setProperty('--svans-x',
      Math.max(18, Math.min(jLeft + jw / 2 - W * 0.08, W * 0.84 - 46)) + 'px');
    return;
  }
  // inget utpekat: hålet är en punkt utanför skärmen → dimman täcker allt
  tourHal.style.left = '-60px'; tourHal.style.top = '-60px';
  tourHal.style.width = '0px'; tourHal.style.height = '0px';
  introBubbla.style.bottom = '';
  // stora Jonas: bubblan läggs efter posens faktiska bredd (masken är bred!)
  if (window.innerWidth > 700) {
    const jhS = Math.min(window.innerHeight * 0.64, 560);
    introBubbla.style.left = Math.round(Math.min(
      window.innerWidth * 0.06 + jhS * aspFor(s.bild) + 16,
      window.innerWidth - 430)) + 'px';
  }
}

function startaTour(lista, nyckel, vidSlut) {
  // steg med om() visas bara när villkoret gäller (tillbakapilen finns inte
  // på en sida utan startsida)
  lista = lista.filter(s => !s.om || s.om());
  aktivTour = lista; tourNyckel = nyckel; tourSlut = vidSlut; tourSteg = 0;
  lista.forEach(s => { if (s.bild) new Image().src = s.bild; });   // värm cachen
  introOverlay.style.display = '';
  introBubbla.style.display = '';
  introJonas.style.display = '';
  introJonas.style.transform = '';
  tourHal.style.display = '';
  visaTourSteg();
}

function startaIntro() { startaTour(TOUR, 'rundtur-klar', null); }

function nastaSteg() {
  tourSteg++;
  if (tourSteg >= aktivTour.length) {
    localStorage.setItem(tourNyckel, '1');
    // hela rundturen visar redan feedbackknappen — då behövs ingen notis sen
    if (tourNyckel === 'rundtur-klar') localStorage.setItem('feedback-tips-klar', '1');
    // spelgenomgången berättar om flaggorna — då behövs ingen flaggnotis,
    // och om huvudstäderna när det steget visades — då ingen huvudstadsnotis
    if (tourNyckel === 'speltur-klar' && SPRAK.lang === 'sv') {
      localStorage.setItem('flagg-tips-klar', '1');
      if (aktivTour.some(s => s.huvudstadSteg && (!s.om || s.om()))) localStorage.setItem('huvudstad-tips-klar', '1');
    }
    snurrLas = false;
    if (tourSlut) tourSlut();
    else introOverlay.style.display = 'none';
    return;
  }
  visaTourSteg();
}

// spelvyns genomgång startar när kameran har landat i regionen
function spelTourVidBehov() {
  if (usaVideoForst()) return;   // filmen först, genomgången när den stängs
  if (localStorage.getItem('speltur-klar')) return;
  let gjord = false;
  const kor = () => {
    if (gjord) return; gjord = true;
    if (document.body.classList.contains('startlage')) return;   // hann tillbaka
    if (introOverlay.style.display !== 'none') return;           // annan tur igång
    startaTour(SPEL_TOUR, 'speltur-klar', null);
  };
  map.once('moveend', () => setTimeout(kor, 500));
  setTimeout(kor, 3800);                    // säkerhetsnät om flygturen uteblir
}

introNasta.addEventListener('click', nastaSteg);
// länken i en notis (flaggalleriet, huvudstäderna): notisen är sedd, stegets
// innan() får förbereda (huvudstäderna: Utforska med Huvudstäder valt), sen
// går länken dit
introLank.addEventListener('click', () => {
  localStorage.setItem(tourNyckel, '1');
  aktivTour[tourSteg]?.lank?.innan?.();
});
introHoppa.addEventListener('click', () => {
  localStorage.setItem(tourNyckel, '1');
  introOverlay.style.display = 'none';
});
// videolänken i bubblan: videon spelas i videorutan. En ensam notis räknas
// som sedd och stängs (resten av notiserna kommer nästa besök, inte under
// videon); i en rundtur ligger videorutan ovanpå och turen står kvar på
// samma steg när videon stängs.
introVideo.addEventListener('click', () => {
  const s = aktivTour[tourSteg];
  if (!s || !s.video) return;
  if (aktivTour.length === 1) {
    localStorage.setItem(tourNyckel, '1');
    introOverlay.style.display = 'none';
  }
  oppnaVideo([s.video.id]);
});
document.getElementById('start-hjalp').addEventListener('click', startaIntro);
window.addEventListener('resize', () => {
  if (introOverlay.style.display !== 'none' && tourSteg >= 0 && tourSteg < aktivTour.length) {
    visaTourSteg();   // räknar om både hålet och Jonas placering
  }
  if (document.body.classList.contains('startlage')) startPadding();
});

// Videomodal — genomgångsvideor per världsdel (▶-knappen på kortet).
// Flera delar (Afrika) anges kommaseparerat och byts med delknapparna;
// ingen dold spellista, så markeringen stämmer alltid med det som spelas.
const videoModal = document.getElementById('video-modal');
const videoIframe = document.getElementById('video-iframe');
const videoDelar = document.getElementById('video-delar');
const videoVidare = document.getElementById('video-vidare');
const videoRubrik = document.getElementById('video-rubrik');
// rubriken och "Till spelet" hör bara till filmen som visas först (usaVideoForst)
function videoForstAv() {
  videoModal.classList.remove('forst');
  videoVidare.style.display = 'none';
  videoRubrik.style.display = 'none';
}
let undertextTimers = [];
let efterVideo = null;   // det som väntar på att filmen stängs (usaVideoForst)
function stangVideo() {
  videoModal.style.display = 'none';
  videoIframe.src = '';
  videoForstAv();
  undertextTimers.forEach(clearTimeout);
  undertextTimers = [];
  const f = efterVideo;
  efterVideo = null;
  if (f) f();
}
function usaVideoSedd() {
  try { return !!localStorage.getItem(USA_VIDEO_SEDD); } catch (e) { return true; }
}
// första gången i USA: filmen först. Stängs den (✕, "Till spelet", Esc,
// klick bredvid) kommer spelgenomgången, om den inte redan är gjord —
// kakfrågan väntar på båda (kakor.js).
function usaVideoForst() {
  if (aktivSlug !== 'usa' || usaVideoSedd()) return false;
  oppnaVideo([USA_VIDEO.id]);
  videoModal.classList.add('forst');
  videoRubrik.textContent = SPRAK.t('Se en video om delstaterna');
  videoRubrik.style.display = '';
  videoVidare.textContent = SPRAK.t('Till spelet') + ' \u25B8';
  videoVidare.style.display = '';
  efterVideo = () => setTimeout(() => {
    if (localStorage.getItem('speltur-klar')) return;
    if (document.body.classList.contains('startlage')) return;   // hann tillbaka
    if (introOverlay.style.display !== 'none') return;           // annan tur igång
    startaTour(SPEL_TOUR, 'speltur-klar', null);
  }, 500);
  return true;
}
// Undertexterna tänds ändå när tittaren har "visa alltid" påslaget i sitt
// YouTube-konto — cc_load_policy räcker inte. Spelar-API:t kan däremot
// LASTA UR textningsmodulen; kommandot måste komma efter att spelaren
// blivit klar, så det upprepas några gånger under de första sekunderna.
function slaAvUndertexter() {
  undertextTimers.forEach(clearTimeout);
  undertextTimers = [400, 1200, 2500, 4000].map(t => setTimeout(() => {
    const w = videoIframe.contentWindow;
    if (!w) return;
    for (const modul of ['captions', 'cc']) {
      try {
        w.postMessage(JSON.stringify(
          { event: 'command', func: 'unloadModule', args: [modul] }), '*');
      } catch (e) { /* spelaren inte redo än — nästa försök tar det */ }
    }
  }, t));
}
function spelaVideo(delar, start, startSek) {
  videoIframe.src = 'https://www.youtube.com/embed/' + delar[start]
    + '?autoplay=1&rel=0&cc_load_policy=0&iv_load_policy=3&enablejsapi=1'
    + (startSek ? '&start=' + Math.round(startSek) : '');
  slaAvUndertexter();
  videoDelar.querySelectorAll('button').forEach((k, i) =>
    k.classList.toggle('aktiv', i === start));
}
// startSek: tränar man en DEL av världsdelen hoppar filmen till den delens
// avsnitt i stället för att börja om från början
function oppnaVideo(delar, start, startSek) {
  window.flaggblixt?.stang();   // videon läser upp länder: ingen Flaggblixt-mikrofon samtidigt
  efterVideo = null;            // en ny film ersätter en som väntade på att stängas
  videoForstAv();
  if (delar.includes(USA_VIDEO.id)) { try { localStorage.setItem(USA_VIDEO_SEDD, '1'); } catch (e) { /* privat läge */ } }
  start = Math.min(Math.max(start || 0, 0), delar.length - 1);
  videoDelar.innerHTML = '';
  videoDelar.style.display = delar.length > 1 ? 'flex' : 'none';
  if (delar.length > 1) {
    delar.forEach((_, i) => {
      const k = document.createElement('button');
      k.textContent = 'Del ' + (i + 1);
      k.addEventListener('click', () => spelaVideo(delar, i));
      videoDelar.appendChild(k);
    });
  }
  spelaVideo(delar, start, startSek);
  videoModal.style.display = 'flex';
}
document.querySelectorAll('.knapp-video').forEach(b => b.addEventListener('click', e => {
  e.preventDefault(); e.stopPropagation();
  oppnaVideo(b.dataset.video.split(','));
}));
// samma videor inifrån spelvyn: play-knappen bredvid regiontiteln
function regionVideo(slug) {
  const knapp = document.querySelector(
    `.start-knappar .knapp[href*="region=${slug}"] .knapp-video`);
  return knapp ? knapp.dataset.video : null;
}
// Jonas egna filmer för ett val i växlarna (Länder/Huvudstäder/Flaggor):
// finns en för världsdelen spelar ▶ den i stället för världsdelens film så
// länge valet gäller. Valen finns bara på svenska sajten (därför vanlig
// svenska i titlarna, inte SPRAK.t).
const VAL_VIDEO = {
  huvudstad: { sydamerika: 'XXEq3nzAEWc' },
  flagga: { sydamerika: '5i5bADJikwY' },
};
const VAL_VIDEO_TITEL = {
  huvudstad: 'Se videon om världsdelens huvudstäder',
  flagga: 'Se videon om världsdelens flaggor',
};
// det aktiva valet ('land' | 'huvudstad' | 'flagga'): det Utforska visar i
// Utforska (utforskVal), rundans läge i quizen (fragaLage)
function videoVal() {
  return currentMode === 'explore' ? utforskVal() : fragaLage();
}
const spelVideoKnapp = document.getElementById('spel-video');
const spelVideoTitel = spelVideoKnapp.title;
function visaSpelVideo(slug) {
  spelVideoKnapp.dataset.slug = slug || '';
  uppdateraSpelVideo();
}
// ▶ efter valet: anropas när världsdelen, läget eller valet byts. Alla
// vägar dit går genom uppdateraOrdval och uppdateraHuvudstadslage (båda
// anropar hit sist): Utforskas växel (även Länder ⇄ Flaggor, där passet
// står kvar), quizens växel (startSeterra), switchMode, en ny region
// (visaSpelVideo) och tillbakaTillStart.
function uppdateraSpelVideo() {
  const slug = spelVideoKnapp.dataset.slug;
  const val = slug ? videoVal() : 'land';
  const egen = (slug && VAL_VIDEO[val] && VAL_VIDEO[val][slug]) || '';
  const video = egen || (slug ? regionVideo(slug) : null);
  spelVideoKnapp.style.display = video ? '' : 'none';
  spelVideoKnapp.dataset.video = video || '';
  spelVideoKnapp.dataset.val = egen ? val : '';
  // en film utan egen titel i VAL_VIDEO_TITEL får världsdelens titel, inte
  // "undefined" (tabellerna ska hållas i takt, men en miss syns inte då)
  spelVideoKnapp.title = (egen && VAL_VIDEO_TITEL[val]) || (slug === 'usa' ? USA_VIDEO.text : spelVideoTitel);
}
spelVideoKnapp.addEventListener('click', () => {
  if (!spelVideoKnapp.dataset.video) return;
  // en egen film för valet börjar från början (delarna och starttiderna
  // gäller världsdelens film)
  const egen = !!spelVideoKnapp.dataset.val;
  oppnaVideo(spelVideoKnapp.dataset.video.split(','),
    egen ? 0 : +spelVideoKnapp.dataset.videodel || 0, egen ? 0 : +spelVideoKnapp.dataset.videostart || 0);
});
document.getElementById('spel-hjalp').addEventListener('click', () => {
  startaTour(SPEL_TOUR, 'speltur-klar', null);
});
document.getElementById('video-stang').addEventListener('click', stangVideo);
videoVidare.addEventListener('click', stangVideo);
videoModal.addEventListener('click', e => { if (e.target === videoModal) stangVideo(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  // en ensam notis (flaggnyheten m.fl.) stängs som med sin knapp
  if (introOverlay.style.display !== 'none' && aktivTour.length === 1) nastaSteg();
  if (videoModal.style.display !== 'none') stangVideo();
  const rm = document.getElementById('resa-modal');
  if (rm && rm.style.display !== 'none') rm.style.display = 'none';
  const fm = document.getElementById('feedback-modal');
  if (fm && fm.style.display !== 'none') fm.style.display = 'none';
  // den egna listans ruta ligger ovanpå topplistan: en i taget
  if (listaModal.style.display !== 'none') { stangListModal(); return; }
  const tm = document.getElementById('topplista-modal');
  if (tm && tm.style.display !== 'none') tm.style.display = 'none';
});

// ══════════════════════
// Feedback: formulär som mejlas till Jonas via FormSubmit
// ══════════════════════
const FEEDBACK_MOTTAGARE = 'info@jonasvonessen.se';
const feedbackModal = document.getElementById('feedback-modal');
const feedbackStatus = document.getElementById('feedback-status');
document.getElementById('feedback-knapp').addEventListener('click', () => {
  feedbackStatus.textContent = '';
  feedbackStatus.className = '';
  document.getElementById('feedback-form').style.display = '';
  feedbackModal.style.display = 'flex';
  document.getElementById('feedback-medd').focus();
});
document.getElementById('feedback-stang').addEventListener('click', () => {
  feedbackModal.style.display = 'none';
});
feedbackModal.addEventListener('click', e => {
  if (e.target === feedbackModal) feedbackModal.style.display = 'none';
});
document.getElementById('feedback-form').addEventListener('submit', async e => {
  e.preventDefault();
  const medd = document.getElementById('feedback-medd').value.trim();
  if (!medd) return;
  const skicka = document.getElementById('feedback-skicka');
  skicka.disabled = true;
  feedbackStatus.className = '';
  feedbackStatus.textContent = 'Skickar …';
  try {
    const svar = await fetch('https://formsubmit.co/ajax/' + FEEDBACK_MOTTAGARE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        namn: document.getElementById('feedback-namn').value.trim() || '(inget namn)',
        epost: document.getElementById('feedback-epost').value.trim() || '(ingen e-post)',
        meddelande: medd,
        _subject: 'Feedback från ' + SPRAK.varumarke,
        _template: 'table',
      }),
    });
    if (!svar.ok) throw new Error('HTTP ' + svar.status);
    document.getElementById('feedback-form').style.display = 'none';
    feedbackStatus.className = 'tack';
    feedbackStatus.textContent = '🎉 Tack för din feedback! Meddelandet är skickat till Jonas.';
    feedbackModal.querySelector('.feedback-kort').appendChild(feedbackStatus);
    setTimeout(() => { feedbackModal.style.display = 'none'; }, 3500);
  } catch (fel) {
    feedbackStatus.className = 'fel';
    feedbackStatus.innerHTML = 'Hoppsan, det gick inte att skicka just nu. Prova igen — eller mejla direkt till '
      + '<a href="mailto:' + FEEDBACK_MOTTAGARE + '?subject=Feedback%20fr%C3%A5n%20Jonas%20geografi">'
      + FEEDBACK_MOTTAGARE + '</a>.';
  }
  skicka.disabled = false;
});

function showGame() {
  document.body.classList.remove('startlage');   // markupens default är startläge
  huvudstadDirty();
  fallIhopRattigheter();
  document.querySelector('header').style.display = '';
  document.getElementById('region-selector').style.display = 'none';
  document.querySelector('.game-container').style.display = '';
  document.querySelector('.mode-toggle').style.display = '';
  document.getElementById('header-hint').style.display = '';
  document.getElementById('back-btn').style.display = '';
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => {
    const header = document.querySelector('header');
    if (header) document.documentElement.style.setProperty('--mobile-header-h', header.offsetHeight + 'px');
  });
}
// …och följer sidhuvudet sedan: det blir högre när ▶ och 🧩 kommer fram
// (startRegion, efter mätningen ovan: panelen slutade 4 px under skärmen)
// och mäts aldrig ovan när man kommer från startsidan (gaTillRegion)
if (window.ResizeObserver) {
  const header = document.querySelector('header');
  if (header) new ResizeObserver(() => {
    if (header.offsetHeight) document.documentElement.style.setProperty('--mobile-header-h', header.offsetHeight + 'px');
  }).observe(header, { box: 'border-box' });
}

// litet API för tester och felsökning — INTE i produktion: med klick()
// och target i konsolen kunde vem som helst skripta ett perfekt quiz
// på sekunder och toppa listorna med omöjliga tider
// (den engelska sidans riktiga adress öppnar det inte ens med ?debug: ny,
// publik topplista)
if (/^(127\.|localhost)/.test(location.hostname) ||
    (new URLSearchParams(location.search).has('debug') && (SPRAK.lang === 'sv' || SPRAK.dev))) {
  window.spel = {
    get map() { return map; },
    get countries() { return COUNTRIES; },
    get revealed() { return revealed; },
    get utforskade() { return utforskade; },
    get target() { return seterraTarget; },
    get mode() { return currentMode; },
    get vy() { return aktivVy; },
    get flat() { return flat; },
    get origZoom() { return origZoom; },
    klick: gid => handleMapClick(gid, null),
    setLand, landState, setView, flatZoomTo, origSetZoom,
  };
}

// ══════════════════════
// Utmaningar: efter ett klassiskt quiz kan man skapa en länk och utmana
// kompisar. Länken låser region + (för världstestet) exakt samma länder,
// och alla som spelar den hamnar i samma duellista. Ingen inloggning —
// bara ett spelarnamn, precis som i topplistorna.
// ══════════════════════
const UTM_NAMN_KEY = 'spelarnamn';
const utmUrl = id => location.origin + location.pathname + '?utmaning=' + id;
const utmTid = t => `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
const utmRegionNamn = slug => RESA_NAMN[slug] || slug;
const utmDelText = (namn, d, id) =>
  SPRAK.t('{namn} utmanar dig i {sajt}! {region}: {p} % på {tid} — kan du slå det? {url}', {
    namn: visningsNamn(namn), sajt: SPRAK.varumarke, region: utmRegionNamn(d.slug),
    p: d.score, tid: utmTid(d.time), url: utmUrl(id) });

const utmanaBtn = document.getElementById('utmana-btn');
const utmSkapaModal = document.getElementById('utmaning-skapa-modal');
function visaUtmanaKnapp(score) {
  // bara riktiga, hela klassiska omgångar går att utmana på — och inte
  // inne i någon annans utmaning (då delar man vidare i stället).
  // Delar av en världsdel går inte att utmana på: utmaningslänken bär
  // bara regionens slug, så kompisen skulle få hela världsdelen.
  utmanaBtn.style.display =
    (firebaseDB && !bildlage && !huvudstadslage && !flagglage && !seterraIsRetry && !aktivUtmaning && !aktivDel && seterraTotal)
      ? '' : 'none';
  utmanaBtn.dataset.score = score;
}
utmanaBtn.addEventListener('click', () => {
  window.kakSpara?.('utmana_klick', { region: aktivSlug });
  document.getElementById('utm-skapa-form').style.display = '';
  document.getElementById('utm-skapa-klar').style.display = 'none';
  document.getElementById('utm-skapa-status').textContent = '';
  document.getElementById('utm-skapa-detalj').textContent =
    SPRAK.t('{region} — du fick {p} % på {tid}', { region: utmRegionNamn(aktivSlug),
      p: utmanaBtn.dataset.score, tid: utmTid(seterraElapsed) });
  const namn = document.getElementById('utm-skapa-namn');
  namn.value = localStorage.getItem(UTM_NAMN_KEY) || '';
  utmSkapaModal.style.display = 'flex';
  if (!namn.value) setTimeout(() => namn.focus(), 100);
});
document.getElementById('utm-skapa-avbryt').addEventListener('click', () => {
  utmSkapaModal.style.display = 'none';
});
document.getElementById('utm-skapa-stang').addEventListener('click', () => {
  utmSkapaModal.style.display = 'none';
});
utmSkapaModal.addEventListener('click', e => {
  if (e.target === utmSkapaModal) utmSkapaModal.style.display = 'none';
});
document.getElementById('utm-skapa-btn').addEventListener('click', async () => {
  const namnEl = document.getElementById('utm-skapa-namn');
  const namn = namnEl.value.trim();
  if (!namn) { namnEl.focus(); return; }
  if (olampligtNamn(namn)) {
    document.getElementById('utm-skapa-status').textContent = SPRAK.t('Välj ett annat namn 🙂');
    namnNekad(namnEl);
    return;
  }
  localStorage.setItem(UTM_NAMN_KEY, namn);
  const post = {
    namn, slug: aktivSlug, antal: seterraTotal,
    score: +utmanaBtn.dataset.score, time: seterraElapsed,
    wrong: seterraWrong, date: Date.now(),
  };
  if (isWorldTest) post.lander = COUNTRIES.map(c => c.gid).join(',');
  const status = document.getElementById('utm-skapa-status');
  status.textContent = SPRAK.t('Skapar länken …');
  try {
    const ref = await firebaseDB.ref('utmaningar').push(post);
    window.kakSpara?.('utmaning_skapad', { region: post.slug, antal: post.antal });
    status.textContent = '';
    document.getElementById('utm-skapa-form').style.display = 'none';
    document.getElementById('utm-skapa-klar').style.display = '';
    document.getElementById('utm-lank').value = utmUrl(ref.key);
    document.getElementById('utm-dela').onclick = async () => {
      const text = utmDelText(namn, post, ref.key);
      if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) {} }
      kopieraUtmLank();
    };
  } catch (e) {
    status.textContent = SPRAK.t('Kunde inte skapa länken — kolla nätet och prova igen.');
  }
});
function kopieraLank(faltId, knappId) {
  const inp = document.getElementById(faltId);
  inp.select(); inp.setSelectionRange(0, 300);
  (navigator.clipboard ? navigator.clipboard.writeText(inp.value)
                       : Promise.reject()).catch(() => document.execCommand('copy'));
  const k = document.getElementById(knappId);
  k.textContent = SPRAK.t('Kopierad!');
  setTimeout(() => { k.textContent = SPRAK.t('Kopiera länken'); }, 1600);
}
const kopieraUtmLank = () => kopieraLank('utm-lank', 'utm-kopiera');
document.getElementById('utm-kopiera').addEventListener('click', kopieraUtmLank);

// mottagarsidan: ?utmaning=<id> — spelplanen görs i ordning bakom
// anta-rutan, själva quizet startar först när man antagit utmaningen
async function forberedUtmaning(id) {
  window.kakSpara?.('utmaning_oppnad');
  let data = null;
  if (firebaseDB) {
    try { data = (await firebaseDB.ref('utmaningar/' + id).once('value')).val(); }
    catch (e) { /* nätfel → samma felruta som saknad utmaning */ }
  }
  const modal = document.getElementById('utmaning-anta-modal');
  if (!data || !RESA_NAMN[data.slug] || !SPRAK.tillat(data.slug)) {
    if (SPRAK.startRegion) await startRegion(SPRAK.startRegion); else startLage();
    document.getElementById('utm-anta-rubrik').textContent = SPRAK.t('Hoppsan!');
    document.getElementById('utm-anta-text').textContent =
      SPRAK.t('Utmaningen kunde inte hittas — länken kan vara trasig eller nätet nere.');
    document.getElementById('utm-anta-form').style.display = 'none';
    document.getElementById('utm-anta-felknappar').style.display = '';
    modal.style.display = 'flex';
    return;
  }
  aktivUtmaning = { id, data };
  if (data.slug === 'world') {
    document.title = 'Hela världen – Jonas geografi';
    document.querySelector('header h1').textContent = 'Hela världen 🌍';
    document.getElementById('view-orig').style.display = 'none';
    visaSpelVideo(null);
    spelPadding();
    for (const f of regionsGj.features) setLand(f.id, { gron: false, tackt: false });
    map.jumpTo({ center: KAMERA.world.center, zoom: KAMERA.world.zoom });
  } else {
    await startRegion(data.slug);
  }
  document.getElementById('utm-anta-rubrik').textContent = SPRAK.t('⚔️ Utmaning!');
  document.getElementById('utm-anta-text').innerHTML =
    SPRAK.t('<b>{namn}</b> utmanar dig på <b>{region}</b>{med}!<br>Resultatet att slå: <b>{p} %</b> på <b>{tid}</b>.', {
      namn: escHtml(visningsNamn(data.namn)), region: escHtml(utmRegionNamn(data.slug)),
      med: data.slug === 'world' ? SPRAK.t(' med <b>{n} länder</b>', { n: data.antal }) : '',
      p: data.score, tid: utmTid(data.time) });
  const namn = document.getElementById('utm-anta-namn');
  namn.value = localStorage.getItem(UTM_NAMN_KEY) || '';
  document.getElementById('utm-anta-form').style.display = '';
  document.getElementById('utm-anta-felknappar').style.display = 'none';
  modal.style.display = 'flex';
}
document.getElementById('utm-anta-btn').addEventListener('click', async () => {
  const namnEl = document.getElementById('utm-anta-namn');
  const namn = namnEl.value.trim();
  if (!namn) { namnEl.focus(); return; }
  localStorage.setItem(UTM_NAMN_KEY, namn);
  aktivUtmaning.namn = namn;
  document.getElementById('utmaning-anta-modal').style.display = 'none';
  const d = aktivUtmaning.data;
  if (d.slug === 'world') {
    const gids = (d.lander || '').split(',').filter(Boolean).map(Number);
    await startWorld(d.antal, gids);
  } else {
    switchMode('seterra', true);   // startar quizet — länderna är redan laddade
  }
});
const utmAntaNej = () => { location.href = location.pathname; };
document.getElementById('utm-anta-nej').addEventListener('click', utmAntaNej);
document.getElementById('utm-anta-stang').addEventListener('click', utmAntaNej);

async function sparaUtmaningsResultat(score) {
  const u = aktivUtmaning;
  const entry = { name: u.namn || SPRAK.t('Jag'), score, time: seterraElapsed,
                  wrong: seterraWrong, date: Date.now() };
  // samma fuskspärr som topplistorna: under 5 sekunder sparas aldrig
  if (firebaseDB && seterraTotal && entry.time >= 5) {
    try { await firebaseDB.ref('utmaningar/' + u.id + '/resultat').push(entry); }
    catch (e) { /* duellen visas ändå, med det som gick att läsa */ }
    window.kakSpara?.('utmaning_resultat', { poang: score, tid: entry.time });
  }
  visaDuellLista(entry);
}
async function visaDuellLista(egen) {
  const u = aktivUtmaning;
  const el = document.getElementById('highscore-list');
  el.innerHTML = `<div class="hs-empty">${SPRAK.t('Hämtar duellen …')}</div>`;
  const alla = [{ name: u.data.namn + ' 👑', score: u.data.score,
                  time: u.data.time, date: u.data.date }];
  if (firebaseDB) {
    try {
      const snap = await firebaseDB.ref('utmaningar/' + u.id + '/resultat').once('value');
      snap.forEach(ch => alla.push(ch.val()));
    } catch (e) {}
  }
  const basta = new Map();   // bästa försöket per namn — man får försöka igen!
  for (const e of alla) {
    const f = basta.get(e.name);
    if (!f || e.score > f.score || (e.score === f.score && e.time < f.time)) basta.set(e.name, e);
  }
  const lista = [...basta.values()].sort((a, b) => b.score - a.score || a.time - b.time);
  el.innerHTML = hsTabellHtml(lista, egen, SPRAK.t('⚔️ Duellen hittills'));
}
document.getElementById('utm-vidare-btn').addEventListener('click', async () => {
  const u = aktivUtmaning;
  if (!u) return;
  if (navigator.share) {
    try { await navigator.share({ text: utmDelText(u.data.namn, u.data, u.id) }); return; }
    catch (e) {}
  }
  try { await navigator.clipboard.writeText(utmUrl(u.id)); } catch (e) {}
  const b = document.getElementById('utm-vidare-btn');
  b.textContent = SPRAK.t('Länken kopierad! 📋');
  setTimeout(() => { b.textContent = SPRAK.t('Skicka utmaningen vidare 📨'); }, 1800);
});

// ══════════════════════
// Egna topplistor: klassen, skolan, familjen eller kompisgänget gör en egen
// lista och delar koden eller länken (?lista=KOD). Den som gått med får sina
// sparade rundor där också, i alla världsdelar och lägen, utöver den öppna
// listan. Ingen inloggning, bara ett spelarnamn som i topplistorna.
//
// Allt ligger under highscores/ i databasen och följer samma regler som den
// öppna listan (namnspärr, fuskgolv per lista, bara nya rader):
//   highscores/lista-KOD/namn          listans kort: name = vad listan heter
//   highscores/lista-KOD-<HS_KEY>/…    rundorna, som i den öppna listan
//   highscores/lista-KOD-<HS_KEY>/bort-<rundans date>-<när>
//                                      en runda som listans skapare tagit bort
// Koden är nyckeln: highscores går inte att bläddra i, så bara den som har
// koden hittar listan. Reglerna vet inte vem som skapat den, så krysset för
// att ta bort rader finns bara i gränssnittet på skaparens enhet (agare).
// ══════════════════════
// inga vokaler (koden blir aldrig ett ord) och inget som ser likadant ut (0/O, 1/I/L)
const LISTA_TECKEN = 'BCDFGHJKMNPQRSTVWXZ23456789';
const LISTA_KOD_RX = new RegExp('^[' + LISTA_TECKEN + ']{6}$');
const LISTA_BORT_RX = /^bort-(\d+)-/;
const LISTA_INTRO = () => SPRAK.t('Gör en egen topplista för klassen, skolan, familjen eller kompisgänget! ' +
  'Den syns bara för den som har koden. Alla som går med får sina sparade rundor där också, utöver den öppna topplistan.');
// det man skrivit eller klistrat in: en kod i valfri form, eller hela länken
const rensaKod = s => ((/[?&]lista=([^&#]+)/.exec(s) || [, s])[1] || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const listNyckel = lista => (lista ? 'lista-' + lista.kod + '-' : '') + HS_KEY;
const listUrl = kod => location.origin + location.pathname + '?lista=' + kod;
// en rad som inte är en runda (listans kort, en borttagning) i den form
// reglerna kräver; tiden är reglernas tak och går därför under alla golv
const listRad = (name, date) => ({ name, score: 0, time: 360000, wrong: 0, date });
// skolnät kan stoppa databasen helt, och då svarar den aldrig
const medGrans = lofte => Promise.race([lofte,
  new Promise((_, nej) => setTimeout(() => nej(new Error('ingen kontakt med databasen')), 12000))]);

// { kod, namn, sedan: när man gick med, agare: skapad här, lamnad }
function sparadeListor() {
  try {
    const l = JSON.parse(localStorage.getItem('egna-listor'));
    return Array.isArray(l) ? l.filter(x => x && LISTA_KOD_RX.test(x.kod)) : [];
  } catch { return []; }
}
function sparaListor(listor) { localStorage.setItem('egna-listor', JSON.stringify(listor)); }
const egnaListor = () => sparadeListor().filter(l => !l.lamnad);
// listan man såg senast ('' = den öppna) visas först på slutsidan och i modalen
const visadLista = () => egnaListor().find(l => l.kod === localStorage.getItem('visad-lista')) || null;
function valjLista(kod) { localStorage.setItem('visad-lista', kod || ''); }
function gaMedILista(kod, namn, agare) {
  const forr = sparadeListor().find(l => l.kod === kod);
  const med = forr && !forr.lamnad;
  sparaListor([...sparadeListor().filter(l => l.kod !== kod),
    { kod, namn, sedan: med ? forr.sedan : Date.now(), agare: !!(agare || forr?.agare) }]);
  valjLista(kod);
  uppdateraListKnappar();
}
function lamnaLista(kod) {
  // skaparen är kvar som skapare om hen går med igen med koden
  sparaListor(sparadeListor().filter(l => l.kod !== kod || l.agare)
    .map(l => (l.kod === kod ? { ...l, lamnad: true } : l)));
  if (localStorage.getItem('visad-lista') === kod) valjLista('');
  uppdateraListKnappar();
}
// fliken i modalen och länken på startsidan heter som listan när man har en
function uppdateraListKnappar() {
  const l = egnaListor();
  const text = (ingen, flera) => '👥 ' + (l.length === 1 ? l[0].namn : l.length ? flera : ingen);
  document.getElementById('hs-flik-egen').textContent = text(SPRAK.t('Egen lista'), SPRAK.t('Egna listor'));
  document.getElementById('start-lista').textContent = text(SPRAK.t('Egen topplista'), SPRAK.t('Egna topplistor'));
}
// en knapp per lista; den öppna först utom i modalen (där har den en egen flik)
function listFlikarHtml(vald, utanAlla) {
  const listor = egnaListor();
  if (!listor.length) return '';
  const flik = (kod, text) => {
    const aktiv = (vald ? vald.kod : '') === kod;
    return `<button type="button" data-lista="${kod}" class="${aktiv ? 'aktiv' : ''}" aria-pressed="${aktiv}">${text}</button>`;
  };
  return '<div class="lista-flikar ph-no-capture">' + (utanAlla ? '' : flik('', SPRAK.t('🌍 Alla')))
    + listor.map(l => flik(l.kod, '👥 ' + escHtml(l.namn))).join('') + '</div>';
}

// ── databasen ──
// null = ingen lista med den koden; nätfel kastas
async function hamtaListnamn(kod) {
  if (!LISTA_KOD_RX.test(kod)) return null;
  if (!firebaseDB) throw new Error('ingen databas');
  const kort = (await medGrans(firebaseDB.ref('highscores/lista-' + kod + '/namn').once('value'))).val();
  return kort && typeof kort.name === 'string' && !olampligtNamn(kort.name) ? kort.name : null;
}
async function skapaLista(namn) {
  if (!firebaseDB) throw new Error('ingen databas');
  for (;;) {
    const kod = [...crypto.getRandomValues(new Uint32Array(6))].map(x => LISTA_TECKEN[x % LISTA_TECKEN.length]).join('');
    const ref = firebaseDB.ref('highscores/lista-' + kod + '/namn');
    if ((await medGrans(ref.once('value'))).exists()) continue;   // upptagen kod: dra en ny
    await medGrans(ref.set(listRad(namn, Date.now())));
    return kod;
  }
}
// Listans skapare tar bort en rad: namnets rundor i just den här listan
// (världsdel och läge). Borttagningen sparas, annars hade spelarens enhet
// lagt upp rundan igen nästa gång den öppnade listan. Nya rundor räknas.
async function taBortRad(lista, rad) {
  const ref = firebaseDB.ref('highscores/' + listNyckel(lista));
  const nu = Date.now(), andringar = {};
  (await medGrans(ref.once('value'))).forEach(barn => {
    const e = barn.val();
    if (LISTA_BORT_RX.test(barn.key) || namnNyckel(e) !== namnNyckel(rad)) return;
    andringar[barn.key] = null;
    andringar['bort-' + e.date + '-' + nu] = listRad('borttagen', nu);
  });
  await medGrans(ref.update(andringar));
}
// krysset frågar en gång till i samma knapp innan något händer
async function tryckBort(knapp) {
  const lista = visadLista(), rad = modalRader[+knapp.dataset.rad];
  if (!lista || !rad) return;
  if (!knapp.classList.contains('saker')) {
    knapp.classList.add('saker');
    knapp.textContent = SPRAK.t('Ta bort?');
    setTimeout(() => { knapp.classList.remove('saker'); knapp.textContent = '✕'; }, 4000);
    return;
  }
  knapp.disabled = true;
  try { await taBortRad(lista, rad); } catch (e) {
    console.warn('Firebase write failed:', e);
    const fel = document.createElement('div');
    fel.className = 'hs-plats';
    fel.textContent = LISTA_NATFEL();
    knapp.closest('table').before(fel);
    knapp.disabled = false;
    return;
  }
  visaTopplista('egen');
}

// ── rutan: start (mina listor, kod, skapa), fråga (en inbjudan) och kort (koden att dela) ──
const listaModal = document.getElementById('lista-modal');
const listEl = id => document.getElementById('lista-' + id);
// Rundturen, notiserna och spelgenomgången väntar på listaInbjudan: den som
// kommer via en länk (?lista=) svarar på den först. Löst när rutan stängs.
let listaInbjudan = Promise.resolve();
let inbjudanKlar = null;
let listorFore = '';     // de egna listorna när rutan öppnades
function visaListVy(vy) {
  if (listaModal.style.display === 'none') listorFore = localStorage.getItem('egna-listor') || '';
  for (const v of ['start', 'fraga', 'kort']) listEl(v).style.display = v === vy ? '' : 'none';
  listaModal.style.display = 'flex';
}
function stangListModal() {
  listaModal.style.display = 'none';
  inbjudanKlar?.();
  inbjudanKlar = null;
  // ändrades något medan rutan var öppen ritas det som ligger under om
  if (listorFore === (localStorage.getItem('egna-listor') || '')) return;
  if (topplistaModal.style.display !== 'none') visaTopplista(egnaListor().length ? 'egen' : 'alla');
  if (seterraDone.classList.contains('active') && !aktivUtmaning) ritaHighscores();
}
const LISTA_NATFEL = () => SPRAK.t('Topplistorna går inte att nå just nu. Kolla nätet och prova igen.');
const LISTA_SAKNAS = () => SPRAK.t('Hittar ingen lista med den koden. Kolla att alla tecken stämmer.');
function visaListStart(status = '', kod = '') {
  listEl('intro').textContent = LISTA_INTRO();
  listEl('kod').value = kod;
  listEl('namn').value = '';
  listEl('status').textContent = status;
  const mina = listEl('mina');
  mina.replaceChildren(...egnaListor().map(l => {
    const rad = document.createElement('div');
    rad.className = 'lista-minrad';
    rad.innerHTML = `<b>👥 ${escHtml(l.namn)}</b><span>${l.kod}</span>
      <button type="button" class="lista-bla" data-bjud-in>${SPRAK.t('Bjud in')}</button>
      <button type="button" class="lista-bla" data-lamna>${SPRAK.t('Lämna')}</button>`;
    rad.querySelector('[data-bjud-in]').addEventListener('click', () => visaListKort(l.kod));
    const lamna = rad.querySelector('[data-lamna]');
    lamna.addEventListener('click', () => {
      if (lamna.classList.contains('saker')) { lamnaLista(l.kod); visaListStart(); return; }
      lamna.classList.add('saker');
      lamna.textContent = SPRAK.t('Säkert?');
      setTimeout(() => { lamna.classList.remove('saker'); lamna.textContent = SPRAK.t('Lämna'); }, 4000);
    });
    return rad;
  }));
  visaListVy('start');
}
function visaListKort(kod, nyss) {
  const l = egnaListor().find(x => x.kod === kod);
  if (!l) return;
  listEl('kort-rubrik').textContent = '👥 ' + l.namn;
  listEl('kort-text').textContent = nyss ? SPRAK.t('Listan är klar, och du är redan med! Bjud in de andra med koden eller länken.')
    : SPRAK.t('Bjud in fler med koden eller länken.');
  listEl('kort-kod').textContent = kod;
  listEl('kort-skapare').style.display = l.agare ? '' : 'none';
  listEl('lank').value = listUrl(kod);
  visaListVy('kort');
}
// en inbjudan: frågan först, och efter ja en rad om hur man hamnar på listan
function visaListFraga(namn, text, med) {
  listEl('fraga-rubrik').textContent = '👥 ' + (namn || SPRAK.t('Egen topplista'));
  listEl('fraga-text').textContent = text;
  listEl('ja').style.display = listEl('nej').style.display = namn && !med ? '' : 'none';
  listEl('kor').style.display = med ? '' : 'none';
  visaListVy('fraga');
}
function valkommenTillLista(kod, namn, via) {
  gaMedILista(kod, namn);
  window.kakSpara?.('lista_gick_med', { via });
  visaListFraga(namn, SPRAK.t('Nu är du med! 🎉 Spela en runda och spara den med ditt namn, så syns du på listan.'), true);
}
async function visaInbjudan(kod) {
  visaListFraga(null, SPRAK.t('Hämtar listan …'));
  let namn = null, fel = LISTA_SAKNAS();
  try { namn = await hamtaListnamn(kod); } catch (e) { fel = LISTA_NATFEL(); }
  if (listaModal.style.display === 'none') return;   // stängd under tiden
  if (!namn) { visaListStart(fel, kod); return; }
  visaListFraga(namn, SPRAK.t('Vill du vara med på den här topplistan? Rundor du sparar från och med nu hamnar både här och på den öppna topplistan.'));
  listEl('ja').onclick = () => valkommenTillLista(kod, namn, 'lank');
}
// ?lista=KOD är en inbjudan och ?lista=ny (lärarsidan) öppnar "skapa".
// Adressen städas, så att en omladdning inte frågar igen.
function oppnaListLank(varde) {
  if (varde === null) return;
  const u = new URL(location.href);
  u.searchParams.delete('lista');
  history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  const kod = rensaKod(varde);
  if (egnaListor().some(l => l.kod === kod)) { valjLista(kod); return; }   // redan med
  listaInbjudan = new Promise(res => { inbjudanKlar = res; });
  if (kod && kod !== 'NY') { visaInbjudan(kod); return; }
  visaListStart();
  if (kod) listEl('namn').focus();
}
listEl('kod-form').addEventListener('submit', async e => {
  e.preventDefault();
  const knapp = e.submitter || listEl('kod-form').querySelector('button');
  const kod = rensaKod(listEl('kod').value);
  if (!kod || knapp.disabled) { listEl('kod').focus(); return; }
  knapp.disabled = true;
  listEl('status').textContent = SPRAK.t('Hämtar listan …');
  try {
    const namn = await hamtaListnamn(kod);
    if (namn) valkommenTillLista(kod, namn, 'kod');
    else listEl('status').textContent = LISTA_SAKNAS();
  } catch (fel) { listEl('status').textContent = LISTA_NATFEL(); }
  knapp.disabled = false;
});
listEl('namn-form').addEventListener('submit', async e => {
  e.preventDefault();
  const knapp = e.submitter || listEl('namn-form').querySelector('button');
  const namn = listEl('namn').value.replace(/\s+/g, ' ').trim();
  if (!namn || knapp.disabled) { listEl('namn').focus(); return; }
  if (olampligtNamn(namn)) { namnNekad(listEl('namn')); return; }
  knapp.disabled = true;
  listEl('status').textContent = SPRAK.t('Skapar listan …');
  try {
    const kod = await skapaLista(namn);
    gaMedILista(kod, namn, true);
    window.kakSpara?.('lista_skapad');
    visaListKort(kod, true);
  } catch (fel) {
    console.warn('Firebase write failed:', fel);
    listEl('status').textContent = LISTA_NATFEL();
  }
  knapp.disabled = false;
});
listEl('dela').addEventListener('click', async () => {
  const kod = listEl('kort-kod').textContent;
  const text = SPRAK.t('Var med på topplistan {namn} i {sajt}! {url}', {
    namn: egnaListor().find(l => l.kod === kod)?.namn, sajt: SPRAK.varumarke, url: listUrl(kod) });
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) {} }
  kopieraLank('lista-lank', 'lista-kopiera');
});
listEl('kopiera').addEventListener('click', () => kopieraLank('lista-lank', 'lista-kopiera'));
for (const id of ['kryss', 'nej', 'kor', 'klar']) listEl(id).addEventListener('click', stangListModal);
listaModal.addEventListener('click', e => { if (e.target === listaModal) stangListModal(); });
document.getElementById('start-lista').addEventListener('click', () => visaListStart());
uppdateraListKnappar();

// ══════════════════════
// "Installera appen": riktiga installationsdialogen där webbläsaren har en
// (Chrome på Android/desktop), annars steg-för-steg-instruktioner. Knappen
// syns bara när det finns något att göra — aldrig inne i den installerade
// appen själv.
// ══════════════════════
const installKnapp = document.getElementById('installera-knapp');
const installModal = document.getElementById('installera-modal');
const arIos = /iphone|ipod|ipad/i.test(navigator.userAgent)
  || (navigator.userAgent.includes('Mac') && navigator.maxTouchPoints > 1);
const korSomApp = matchMedia('(display-mode: standalone)').matches
  || navigator.standalone === true;
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();               // vi visar en egen knapp i stället för bannern
  installPrompt = e;
  if (!korSomApp) {
    installKnapp.style.display = '';
    forsokInstallTips();   // beskedet kom efter att notisen ville visas
  }
});
if (arIos && !korSomApp) installKnapp.style.display = '';
installKnapp.addEventListener('click', () => {
  window.kakSpara?.('installera_klick');
  if (installPrompt) {
    // dialogen får bara visas en gång per händelse — avböjer man får
    // man instruktionerna nästa gång i stället
    const p = installPrompt;
    installPrompt = null;
    p.prompt();
    return;
  }
  document.getElementById('installera-ios').style.display = arIos ? '' : 'none';
  document.getElementById('installera-android').style.display = arIos ? 'none' : '';
  installModal.style.display = 'flex';
});
window.addEventListener('appinstalled', () => {
  window.kakSpara?.('app_installerad');
  installKnapp.style.display = 'none';
});
document.getElementById('installera-stang').addEventListener('click', () => {
  installModal.style.display = 'none';
});
installModal.addEventListener('click', e => {
  if (e.target === installModal) installModal.style.display = 'none';
});

// ══════════════════════
// Uppstart
// ══════════════════════
// PWA: installerbar + offline (service workern cachar kartarkiv och data)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* http utan SW-stöd */ });
}

(async () => {
  const params = new URLSearchParams(window.location.search);
  let region = params.get('region');
  const utmaningId = params.get('utmaning');
  // en sida med bara en region (engelska USA) har ingen startsida: den går
  // direkt in i regionen, och andra regioner finns inte där
  if (SPRAK.startRegion && !utmaningId && (!region || !SPRAK.tillat(region))) region = SPRAK.startRegion;
  // en region som inte är släppt här (USA på svenska sajten, sprak.js
  // SLAPPT): startsidan i stället, och adressen städas (?region, ?del)
  if (region && !SPRAK.tillat(region)) {
    region = null;
    const u = new URL(location.href);
    u.searchParams.delete('region');
    u.searchParams.delete('del');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  }

  if (region || utmaningId) showGame(); else visaStartSkal();
  oppnaListLank(params.get('lista'));   // inbjudan till en egen topplista
  const loadTxt = document.getElementById('spel-load-txt');
  if (region || utmaningId) {
    document.getElementById('spel-load').style.display = '';   // dold i markupen numera
    loadTxt.textContent = SPRAK.t('Startar …');
  }
  // Bara klickytorna behövs innan spelet drar igång — kartrutorna strömmar
  // på begäran (regionens rutor är en handfull). Hela arkivet förladdas
  // först vid engagemang (startaForladdning): direktlänk in i spelet,
  // beröring av globen, regionsval eller en stunds kvarstannande.
  // Gamla enheter utan WebGL kraschade i kartmotorn och fastnade på en död
  // laddskärm (riktiga barn i felspårningen) — säg hellre VAD som är fel.
  // Samma kontext-ordning som MapLibre själv provar: webgl2, sedan webgl.
  const webglStods = (() => {
    try {
      const c = document.createElement('canvas');
      return !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch { return false; }
  })();
  const visaWebglBesked = () => {
    const txt = SPRAK.t('Din webbläsare klarar tyvärr inte 3D-globen 😢 Prova att ' +
      'uppdatera webbläsaren, stänga av batterisparläge eller byta enhet.');
    clearInterval(laddTipsTimer);
    const info = document.getElementById('ladd-info');
    if (info) info.textContent = txt;
    document.getElementById('spel-load').style.display = '';
    loadTxt.textContent = txt;
  };
  if (!webglStods) { visaWebglBesked(); return; }
  try {
    await Promise.all([loadRegions(), loadMarkers().then(loadHuvudstader)]);
    if (region || utmaningId) {
      startaForladdning();               // direktlänk in i spelet = engagerad
    } else {
      // återbesökare: arkivet ligger redan i SW-cachen → förladda gratis
      if (window.caches) {
        const nyckel = new URL(TILE_URL, location.href); nyckel.search = '';
        caches.open('geografi-tiles').then(c => c.match(nyckel.href))
          .then(traff => { if (traff) startaForladdning(); }).catch(() => {});
      }
      setTimeout(startaForladdning, 45000);   // den som stannar är nyfiken på riktigt
    }
    initMap();
    // feature-states kan inte sättas innan stilen laddat klart — men om
    // kartrutorna strular (t.ex. trög förhandsproxy) startar spelet ändå:
    // vektorlagren funkar direkt och tillstånden återappliceras på 'load'
    await new Promise(res => { map.once('load', res); setTimeout(res, 8000); });
  } catch (e) {
    // fastna ALDRIG tyst på "Startar …" — visa vad som gick fel
    if (/webgl/i.test(String(e && e.message))) { visaWebglBesked(); return; }
    loadTxt.textContent = SPRAK.t('Kunde inte ladda kartdata — prova att ladda om sidan. [{fel}]',
      { fel: (e && e.message) || e });
    throw e;
  }
  document.getElementById('spel-load').style.display = 'none';
  if (!region && !utmaningId) document.querySelector('.game-container').style.display = '';

  if (utmaningId) {
    await forberedUtmaning(utmaningId);   // ingen rundtur — kompisen vill duellera
  } else if (region === 'world') {
    worldFlow();
  } else if (WORLD_SLUGS.includes(region) || region === 'usa') {
    const del = params.get('del');
    await startRegion(region, false, del);
    const raw = await loadRegionConfig(region);
    await listaInbjudan;   // inbjudan (?lista=) först, sedan delval, film och genomgång
    if (!del && delarFor(raw).length) visaDelVal(region, raw);
    else spelTourVidBehov();
  } else {
    startLage();
  }
})();
