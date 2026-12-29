// Regressionssvit för globspelet. Kräver playwright-core + chromium och en
// statisk server på :8099:  npx http-server . -p 8099 -s
// Kör:  TESTV=<dataversion> node test/regress.mjs
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
import { utanFirebase } from './lat-databas.mjs';
import { testaTopplistor } from './topplistor.mjs';
const BASE = process.env.TESTBASE || 'http://127.0.0.1:8099';
const V = process.env.TESTV || '19';
const results = [];
const ok = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond, detail });
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
// Testerna prövar allt som finns i koden, även det som inte är släppt på
// svenska sajten än (SLAPPT i sprak.js: huvudstäderna, USA, Flaggblixt):
// varje ny sida (browser.newPage går också hit) har ?visa=allt-läget på.
// Bara testerna av själva brytarna (v115) tar en ren sida, utanVisaAllt.
const VISA_ALLT = "try { localStorage.setItem('visa-allt', '1') } catch (e) {}";
// Ingen sida når den riktiga databasen: med nät hade testernas låtsasspelare
// ("Testbarn") annars lagts upp på de riktiga topplistorna av synken.
const nyKontext = browser.newContext.bind(browser);
const utanVisaAllt = async (o) => { const c = await nyKontext(o); await utanFirebase(c); return c; };
browser.newContext = async (o) => { const c = await utanVisaAllt(o); await c.addInitScript(VISA_ALLT); return c; };
const page = await browser.newPage({ viewport: { width: 1100, height: 750 } });
await page.addInitScript("localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')");
const pageErrors = [];
const reqUrls = [];
page.on('pageerror', e => pageErrors.push(String(e)));
page.on('request', r => reqUrls.push(r.url()));
await page.goto(BASE + '/glob.html?region=world', { waitUntil: 'domcontentloaded' });
await page.waitForFunction("typeof map !== 'undefined' && map && map.loaded && map.loaded()", null, { timeout: 30000 });
const relevantErrors = pageErrors.filter(e => !/firebase/i.test(e));
ok('inga JS-fel vid laddning', relevantErrors.length === 0, relevantErrors.join(' | ').slice(0, 200));
const has = (frag) => reqUrls.some(u => u.includes(frag));
ok(`datafiler v=${V}`, has(`art-regions.json?v=${V}`) && has(`art-markers.json?v=${V}`) && has(`art-borders.json?v=${V}`));
ok('tiles kvar på v=3', has('world.pmtiles?v=3') && !has(`world.pmtiles?v=${V}`));
ok('tileSize 256', (await page.evaluate("map.getSource('art').tileSize")) === 256);
await page.click('#world-start-btn');
await page.waitForTimeout(1500);
await page.evaluate("map.setPadding({ top: 0, right: 0, bottom: 0, left: 0 })");
const malta = await page.evaluate(`(() => {
  const m = markerPts.find(p => p.gid === 2);
  setLand(2, { tackt: true, fel: true, gron: false, tips: false });
  return m ? { lng: m.lng, lat: m.lat } : null;
})()`);
ok('Malta-markör finns', !!malta);
async function grabRow(zoom) {
  await page.evaluate(`(() => {
    map.jumpTo({ center: [${malta.lng}, ${malta.lat}], zoom: ${zoom} });
    return new Promise(res => { map.once('idle', res); setTimeout(res, 8000); });
  })()`);
  await page.waitForTimeout(300);
  const box = await page.locator('canvas').first().boundingBox();
  const buf = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    const cx = Math.round(img.width / 2), cy = Math.round(img.height / 2);
    const row = ctx.getImageData(0, cy, img.width, 1).data;
    const red = x => { const r = row[x*4], g = row[x*4+1], b = row[x*4+2];
                       return r > 170 && g < 130 && b < 130; };
    let min = -1, max = -2, run = 0, maxRun = 0;
    for (let x = Math.max(0, cx - 80); x < Math.min(img.width, cx + 80); x++) {
      if (red(x)) { if (min < 0) min = x; max = x; run++; if (run > maxRun) maxRun = run; }
      else run = 0;
    }
    return { extent: max >= min && min >= 0 ? max - min + 1 : 0, maxRun };
  }, buf.toString('base64'));
}
const redBlobWidth = async z => (await grabRow(z)).extent;
const w4 = await redBlobWidth(4);
const w5 = await redBlobWidth(5);
const ratio = w5 / Math.max(w4, 1);
ok('cirkeln geografiskt fast', w4 > 8 && ratio > 1.6 && ratio < 2.4, `z4=${w4} z5=${w5}`);
const w2 = await redBlobWidth(2);
const w3 = await redBlobWidth(3);
const rUt = w3 / Math.max(w2, 1);
ok('ingen minsta-klamp', w2 >= 3 && w2 <= 10 && rUt > 1.4 && rUt < 2.9, `z2=${w2} z3=${w3}`);
const solid = await grabRow(5);
ok('cirkeln helt tät', solid.maxRun >= solid.extent * 0.9 && solid.extent > 20, `${solid.maxRun}/${solid.extent}`);
const hitsAt = (lng, lat) => page.evaluate(
  `map.queryRenderedFeatures(map.project([${lng}, ${lat}]), { layers: ['prickar'] }).length`);
const hitCovered = await hitsAt(malta.lng, malta.lat);
await page.evaluate("setLand(2, { tackt: false, fel: false })");
await page.waitForTimeout(600);
ok('täckt träffbar / avslöjad fri', hitCovered > 0 && (await hitsAt(malta.lng, malta.lat)) === 0);
async function prickHit(gid, lng, lat, zoom) {
  await page.evaluate(`setLand(${gid}, { tackt: true, gron: false, fel: false, tips: false })`);
  await page.evaluate(`(() => {
    map.jumpTo({ center: [${lng}, ${lat}], zoom: ${zoom} });
    return new Promise(res => { map.once('idle', res); setTimeout(res, 8000); });
  })()`);
  await page.waitForTimeout(300);
  const n = await hitsAt(lng, lat);
  await page.evaluate(`setLand(${gid}, { tackt: false })`);
  return n;
}
ok('Ukraina aldrig prick', (await prickHit(1, 31.32, 49.20, 1.4)) === 0 && (await prickHit(1, 31.32, 49.20, 5)) === 0);
// Malta blev emblem i v3-arkivet (konsten har inte öns form) — emblemens
// prick ska tvärtom ALDRIG försvinna, hur långt in man än zoomar
ok('Malta prick z5 och kvar z7 (emblem)', (await prickHit(2, 14.211, 34.342, 5)) > 0 && (await prickHit(2, 14.211, 34.342, 7)) > 0);
ok('Vatikanen prick kvar z7', (await prickHit(36, 12.43, 41.90, 7)) > 0);
async function darkPix(gid, lng, lat, tackt) {
  await page.evaluate(`setLand(${gid}, { tackt: ${tackt}, gron: false, fel: false, tips: false })`);
  await page.evaluate(`(() => {
    map.jumpTo({ center: [${lng}, ${lat}], zoom: 6.2 });
    return new Promise(res => { map.once('idle', res); setTimeout(res, 8000); });
  })()`);
  await page.waitForTimeout(400);
  const box = await page.locator('canvas').first().boundingBox();
  const buf = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    const cx = Math.round(img.width / 2), cy = Math.round(img.height / 2);
    const d = ctx.getImageData(cx - 90, cy - 90, 180, 180).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] < 45 && d[i+1] < 45 && d[i+2] < 45 && Math.abs(d[i+2] - d[i]) < 12) n++;
    }
    return n;
  }, buf.toString('base64'));
}
const smT = await darkPix(38, 12.46, 43.94, true);
const smA = await darkPix(38, 12.46, 43.94, false);
ok('San Marino-konturen släcks', smA > 50 && smT < smA * 0.45, `${smT} vs ${smA}`);
const vaT = await darkPix(36, 12.43, 41.90, true);
const vaA = await darkPix(36, 12.43, 41.90, false);
ok('Vatikan-konturen släcks', vaA > 50 && vaT < vaA * 0.45, `${vaT} vs ${vaA}`);
const fr = await page.evaluate(`(() => {
  const f = regionsGj.features.find(f => f.properties.namn === 'Frankrike');
  setLand(f.id, { tackt: true, gron: false });
  return f.id;
})()`);
await page.evaluate(`(() => {
  map.jumpTo({ center: [2.4, 47.0], zoom: 4.5 });
  return new Promise(res => { map.once('idle', res); setTimeout(res, 8000); });
})()`);
await page.waitForTimeout(400);
const hoverProbe = async () => {
  const box = await page.locator('canvas').first().boundingBox();
  const buf = await page.screenshot({ clip: { x: box.x, y: box.y, width: box.width, height: box.height } });
  return page.evaluate(async (b64) => {
    const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
    const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0);
    const cx = Math.round(img.width/2), cy = Math.round(img.height/2);
    const d = ctx.getImageData(cx-60, cy-60, 120, 120).data;
    let dark = 0, n = 0, rs = 0;
    for (let i = 0; i < d.length; i += 4) { n++; rs += d[i]; if (d[i]<100 && d[i+1]<100 && d[i+2]<100) dark++; }
    return { darkFrac: dark/n, avgR: rs/n };
  }, buf.toString('base64'));
};
const utan = await hoverProbe();
await page.evaluate(`setLand(${fr}, { hover: true })`);
await page.waitForTimeout(500);
const med = await hoverProbe();
await page.evaluate(`setLand(${fr}, { hover: false, tackt: false })`);
ok('hover opak utan skuggbild', med.darkFrac <= utan.darkFrac + 0.005 && med.avgR > 200);
await page.evaluate(`switchMode('seterra', true); startSeterra()`);
await page.waitForTimeout(900);
const fb = await page.evaluate(`(() => {
  const t = seterraTarget;
  seterraClick(aktivByGid.get(t.gid));
  const img = seterraFeedback.querySelector('.fb-shape img');
  return { src: img ? img.getAttribute('src') : null, cls: seterraFeedback.className };
})()`);
ok('quizfeedback med bild', !!fb.src && fb.cls.includes('correct-fb'));
const dom = await page.evaluate(`(() => {
  const side = document.querySelector('#info-card .info-side');
  const assoc = document.getElementById('info-assoc');
  const counter = document.querySelector('#info-card .counter');
  const toggle = document.getElementById('info-toggle');
  const order = assoc && toggle && (assoc.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING);
  showInfoCard({ slug: 'test', filename: 'x', gid: 999, name: 'T', assoc: 'M', desc: 'D' });
  const shownWith = assoc.style.display !== 'none';
  showInfoCard({ slug: 'test', filename: 'x', gid: 998, name: 'U', assoc: '', desc: 'D' });
  return { inSide: !!(side && assoc && side.contains(assoc)), counterInCard: !!counter,
           order: !!order, shownWith, hiddenWithout: assoc.style.display === 'none' };
})()`);
ok('infokortet rätt', dom.inSide && dom.order && dom.shownWith && dom.hiddenWithout && dom.counterInCard);
// ── råkade svar vid rotation ──
// ett tryck som roterar globen (eller fångar in en som glider) får aldrig
// räknas som ett landklick; ett vanligt klick måste räknas precis som förr
await page.evaluate(`(() => { switchMode('seterra', true); startSeterra(); })()`);
await page.waitForTimeout(700);
// landmarkörerna ligger mitt i länderna → skärmpunkten fås direkt ur
// projektionen, snabbt nog att användas mitt under en pågående rörelse
const landPunkt = () => page.evaluate(`(() => {
  const cv = map.getCanvas(), r = cv.getBoundingClientRect();
  for (const m of markerPts) {
    if (revealed.has(m.gid)) continue;
    const p = map.project([m.lng, m.lat]);
    if (p.x < 60 || p.x > 640 || p.y < 60 || p.y > cv.clientHeight - 60) continue;
    const h = map.queryRenderedFeatures([p.x, p.y], { layers: ['prickar', 'former', 'cover'] });
    if (h.length && h[0].id === m.gid) return { x: r.left + p.x, y: r.top + p.y };
  }
  return null;
})()`);
const svarAntal = () => page.evaluate('seterraCorrect + seterraWrong');
const stilla = async () => {
  await page.waitForFunction('!map.isMoving() && !seterraLocked', null, { timeout: 10000 });
  await page.waitForTimeout(200);
};
await stilla();
const glidFore = await svarAntal();
// OBS: får inte returnera map-objektet — serialiseringen tar sekunder
await page.evaluate(`(() => { map.easeTo({ center: [map.getCenter().lng + 2, map.getCenter().lat],
                                            duration: 4000, essential: true }); })()`);
await page.waitForTimeout(150);
const glidP = await landPunkt();                       // punkten hämtas i rörelsen
const gledVidKlick = await page.evaluate('map.isMoving()');
await page.mouse.click(glidP.x, glidP.y);
await page.waitForTimeout(500);
ok('klick på glidande glob ger inget svar',
  gledVidKlick && (await svarAntal()) === glidFore, gledVidKlick ? '' : 'globen stod still');
await stilla();
const klickP = await landPunkt();
const klickFore = await svarAntal();
await page.mouse.click(klickP.x, klickP.y);
await page.waitForTimeout(500);
ok('vanligt klick registreras ändå', (await svarAntal()) === klickFore + 1);
try {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await stilla();
  const gP = await landPunkt();
  const gFore = await svarAntal();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: gP.x, y: gP.y }] });
  for (let i = 1; i <= 4; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: gP.x + i * 3, y: gP.y }] });
    await page.waitForTimeout(25);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(500);
  ok('12 px fingerglid ger inget svar', (await svarAntal()) === gFore);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
} catch (e) {
  ok('12 px fingerglid ger inget svar', false, String(e).slice(0, 140));
}

// ── kakrutan: visas utan val, "ja" sparas och rutan kommer inte igen ──
// (PostHog laddas aldrig lokalt — rutan och valet är rena spelet)
try {
  const kp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await kp.addInitScript("localStorage.setItem('rundtur-klar','1'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')");
  await kp.goto(BASE + '/glob.html', { waitUntil: 'domcontentloaded' });
  await kp.waitForSelector('#kakruta.inne', { timeout: 20000 });
  ok('kakrutan visas utan val', true);
  ok('kakan ligger i handen', await kp.evaluate(
    "document.querySelector('.kak-kaka svg') !== null"));
  await kp.click('#kak-ja');
  await kp.waitForTimeout(700);
  ok('ja-valet sparas', await kp.evaluate("localStorage.getItem('kakval')") === 'ja');
  await kp.goto(BASE + '/glob.html', { waitUntil: 'domcontentloaded' });
  await kp.waitForTimeout(2200);
  ok('rutan kommer inte tillbaka efter val', await kp.evaluate("!document.getElementById('kakruta')"));
  await kp.close();
} catch (e) {
  ok('kakrutan visas utan val', false, String(e).slice(0, 140));
}

// ── turordningen: rundturen går före kakfrågan för nya besökare ──
try {
  const tp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await tp.goto(BASE + '/glob.html', { waitUntil: 'domcontentloaded' });   // INGEN rundtur-klar
  await tp.waitForFunction("document.getElementById('intro-overlay').style.display !== 'none'",
    null, { timeout: 40000 });
  await tp.waitForTimeout(1800);   // kakrutans egen fördröjning har passerat
  ok('kakrutan väntar medan rundturen pågår', await tp.evaluate("!document.getElementById('kakruta')"));
  await tp.click('#intro-hoppa');
  await tp.waitForSelector('#kakruta.inne', { timeout: 8000 });
  ok('kakrutan kommer när rundturen hoppats över', true);
  await tp.close();
} catch (e) {
  ok('kakrutan väntar medan rundturen pågår', false, String(e).slice(0, 140));
}

// ── v72: topplistegolv från serverreglerna, tiondelar och placeringsbesked ──
try {
  const sp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await sp.addInitScript("localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')");
  await sp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  // vänta på SPELET, inte kartans idle: på en blixtsnabb lokal server kan
  // förladdningens arkivbyte hålla kartan i evig omritning (når aldrig
  // loaded()) — kontrollerna här behöver bara regiondatan, inte rutorna
  await sp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof rimligMinTid === 'function' && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika')",
    null, { timeout: 30000 });
  // klienten får aldrig vara strängare än database.rules.json — riktiga
  // blixtrundor (Sydamerika 13 s) försvann när golvet låg på 1 s/land.
  // December 2026: 9,9 och 9,4 s försvann på 10 s-golvet, nu 7 s — och
  // regelfilen ska säga samma sak som klienten.
  const regelGolv = +(/glob-sydamerika-highscores\$\/\) \? (\d+(?:\.\d+)?) :/.exec(
    readFileSync(new URL('../database.rules.json', import.meta.url), 'utf8')) || [])[1];
  const klientGolv = await sp.evaluate('rimligMinTid()');
  ok('golvet speglar servern (Sydamerika 7 s, 9,4 s räknas)',
    klientGolv === 7 && regelGolv === 7 && 9.4 >= klientGolv && 6.9 < klientGolv, JSON.stringify({ klientGolv, regelGolv }));
  ok('fmtTid: tiondelar med komma', await sp.evaluate(
    "fmtTid(13.7) === '0:13,7' && fmtTid(13) === '0:13' && fmtTid(83.4) === '1:23,4' && fmtTid(5.96) === '0:06'"));
  // utmaningsknappen ska ligga FÖRE topplistan (ingen hittade den längst ner)
  ok('utmana-knappen ovanför topplistan', await sp.evaluate(`(() => {
    const b = document.getElementById('utmana-btn'), l = document.getElementById('highscore-list');
    return !!b && !!l && !!(b.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING)
      && b.classList.contains('utmana-lyft');
  })()`));
  // simulerad runda: 15,4 s och 9 fel i en region med (injicerade) delar
  await sp.evaluate(`(() => {
    switchMode('seterra', true); startSeterra();
    configCache[aktivSlug] = Object.assign({}, configCache[aktivSlug],
      { delar: [{ id: 'test', namn: 'Testdel', lander: ['Brasilien'] }] });
    seterraStartTime = Date.now() - 15400;
    seterraCorrect = seterraTotal; seterraWrong = 9;
    endSeterra();
  })()`);
  await sp.waitForTimeout(400);
  ok('tiondelar i resultatet', /Tid: 0:15,[34]/.test(
    await sp.evaluate("document.getElementById('seterra-final-detail').textContent")));
  ok('öva-del-tips vid många fel', await sp.evaluate(
    "document.getElementById('ova-del-btn').style.display !== 'none'"));
  await sp.evaluate("document.getElementById('ova-del-btn').click()");
  await sp.waitForTimeout(400);
  ok('öva-del-tips öppnar delväljaren', await sp.evaluate(
    "delOverlay.classList.contains('active')"));
  await sp.evaluate("delOverlay.classList.remove('active')");
  // rundan hamnar under 51 fejkade hundringar → plats-beskedet.
  // (sparaflödet går inte att köra på 127.0.0.1 — debugspärren window.spel
  // stoppar all sparning där — så listorna byggs direkt i lagringen)
  const notis = await sp.evaluate(`(async () => {
    const fejk = [];
    for (let i = 0; i < 51; i++) fejk.push({ name: 'Fejk' + i, score: 100, time: 13, wrong: 0, date: 1700000000000 + i });
    localStorage.setItem('cache-' + HS_KEY, JSON.stringify(fejk));
    const entry = { name: 'Testbarn', score: 59, time: 15.4, wrong: 9, date: Date.now() };
    localStorage.setItem('mina-' + HS_KEY, JSON.stringify([entry]));
    await renderHighscores(entry);
    const el = document.querySelector('#highscore-list .hs-plats');
    return el ? el.textContent : '(ingen notis)';
  })()`);
  ok('placeringsbesked utanför topp 50', /plats 52 av 52/.test(notis), notis.slice(0, 90));
  // under golvet: rundan avvisas men spelaren får veta VARFÖR
  const blixt = await sp.evaluate(`(async () => {
    startSeterra();
    seterraStartTime = Date.now() - 6200;   // 6,2 s < golvet 7 s
    seterraCorrect = seterraTotal; seterraWrong = 3;
    endSeterra();
    const entry = await sparaMedNamn('Testbarn');
    await renderHighscores(entry);
    const el = document.querySelector('#highscore-list .hs-plats');
    return { entry: entry === null, text: el ? el.textContent : '(ingen notis)' };
  })()`);
  ok('blixtrunda under golvet avvisas med besked',
    blixt.entry && /Blixtsnabbt/.test(blixt.text), blixt.text.slice(0, 90));
  await sp.close();
} catch (e) {
  ok('golvet speglar servern (Sydamerika 7 s, 9,4 s räknas)', false, String(e).slice(0, 140));
}

// ── v96: Länder/Huvudstäder i quizen (bara svenska sajten) ──
// Huvudstadsrundorna har egna topplistor (prefixet huvudstad-, samma
// tidsgolv), egna medaljer, ingen passtämpel och ingen utmaning
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')";
  const hp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await hp.addInitScript(INIT_LS);
  await hp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await hp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && HUVUDSTAD.size > 0",
    null, { timeout: 30000 });
  const r = await hp.evaluate(`(() => {
    switchMode('seterra', true);
    const vaxel = document.getElementById('fraga-val');
    const landForst = vaxel.style.display !== 'none' && !huvudstadslage
      && HS_KEY === 'glob-sydamerika-highscores';
    document.querySelector('#fraga-val [data-fraga="huvudstad"]').click();
    const hs = HUVUDSTAD.get(seterraTarget.namnSv);
    const fraga = document.getElementById('seterra-target-name').textContent;
    seterraHintBtn.click();
    const ledtrad = document.getElementById('seterra-hint');
    const em = !!ledtrad.querySelector('em') && ledtrad.classList.contains('hs-ledtrad');
    seterraClick(seterraTarget);
    const fb = seterraFeedback.innerHTML;
    return { landForst, lage: huvudstadslage, key: HS_KEY, sparat: localStorage.getItem('quiz-fraga'),
      fragaOk: !!hs && fraga === hs.huvudstad, em, golv: rimligMinTid(),
      fb: /är huvudst(ad|äder) i/.test(fb) && fb.includes('hs-box') && !fb.includes('fb-desc') };
  })()`);
  ok('huvudstadsväxeln syns och byter läge', r.landForst && r.lage && r.sparat === 'huvudstad', JSON.stringify(r).slice(0, 160));
  ok('huvudstäder: egen topplista, samma golv',
    r.key === 'huvudstad-glob-sydamerika-highscores' && r.golv === 7, r.key);
  ok('huvudstäder: frågar efter huvudstaden', r.fragaOk);
  ok('huvudstäder: ledtråden är huvudstadens regel (kursiv)', r.em);
  ok('huvudstäder: feedback "X är huvudstad i Y"', r.fb);
  // simulerad 100 %-runda
  const slut = await hp.evaluate(`(() => {
    startSeterra();
    seterraStartTime = Date.now() - 30000;
    seterraCorrect = seterraTotal; seterraWrong = 0;
    endSeterra();
    return { medalj: localStorage.getItem('medalj-huvudstad-sydamerika'),
      land: localStorage.getItem('medalj-sydamerika'), resa: localStorage.getItem('varldsresa'),
      utmana: document.getElementById('utmana-btn').style.display,
      diplom: document.getElementById('seterra-diplom').style.display,
      text: document.getElementById('seterra-final-detail').textContent };
  })()`);
  ok('huvudstäder: egen medalj, ingen stämpel eller utmaning',
    slut.medalj === '100' && slut.land === null && slut.resa === null && slut.utmana === 'none'
    && slut.diplom !== 'none' && /13 av 13 huvudstäder/.test(slut.text) && /Passtämpeln/.test(slut.text),
    JSON.stringify(slut).slice(0, 200));
  // tillbaka till Länder: som förut
  const tillbaka = await hp.evaluate(`(() => {
    document.querySelector('#fraga-val [data-fraga="land"]').click();
    return { key: HS_KEY, lage: huvudstadslage, sparat: localStorage.getItem('quiz-fraga'),
      fraga: document.getElementById('seterra-target-name').textContent === seterraTarget.name,
      hitta: document.getElementById('hitta-ord').textContent };
  })()`);
  ok('huvudstäder: tillbaka till Länder', tillbaka.key === 'glob-sydamerika-highscores' && !tillbaka.lage
    && tillbaka.sparat === 'land' && tillbaka.fraga && tillbaka.hitta === 'Hitta detta land:', JSON.stringify(tillbaka));
  await hp.close();
  // USA: ingen växel och inga huvudstadslistor, även med Huvudstäder valt
  const up = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await up.addInitScript(INIT_LS + "; localStorage.setItem('quiz-fraga','huvudstad')");
  await up.goto(BASE + '/glob.html?region=usa', { waitUntil: 'domcontentloaded' });
  await up.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('usa') && COUNTRIES.length >= 50",
    null, { timeout: 60000 });
  const usa = await up.evaluate(`(() => {
    switchMode('seterra', true);
    return { vis: document.getElementById('fraga-val').style.display, lage: huvudstadslage, key: HS_KEY,
      fraga: document.getElementById('seterra-target-name').textContent === seterraTarget.name };
  })()`);
  ok('usa: ingen huvudstadsväxel', usa.vis === 'none' && !usa.lage && usa.key === 'glob-usa-highscores' && usa.fraga,
    JSON.stringify(usa));
  await up.close();
} catch (e) {
  ok('huvudstadsväxeln syns och byter läge', false, String(e).slice(0, 140));
}

// ── v97: Bildquiz + Huvudstäder som på Seterra (klicka på staden) ──
// Vita cirklar där huvudstäderna ligger, landbilderna avslagna från start
// (knapp för att slå på dem), riktiga musklick på globen avgör svaret
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','huvudstad')";
  const sp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await sp.addInitScript(INIT_LS);
  await sp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await sp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal')",
    null, { timeout: 30000 });
  const start = await sp.evaluate(`(() => {
    switchMode('bildquiz', true);
    const knapp = document.getElementById('stad-bilder-btn');
    return { stad: stadslage, key: HS_KEY, golv: rimligMinTid(), runda: stadRunda.size,
      knapp: knapp.style.display !== 'none' && knapp.textContent.includes('Visa landbilder'),
      tackta: COUNTRIES.every(c => landState(c.gid).tackt),
      hitta: document.getElementById('hitta-ord').textContent,
      fraga: document.getElementById('seterra-target-name').textContent
        === HUVUDSTAD.get(seterraTarget.namnSv).huvudstad };
  })()`);
  await sp.waitForTimeout(200);   // huvudstadDirty väntar en bildruta
  const lager = await sp.evaluate(`(() => ({
    prickar: map.getLayoutProperty('prickar', 'visibility'),
    mal: map.getFilter('stad-mal')[2][1].length }))()`);
  ok('städer: Bildquiz + Huvudstäder klickar på staden',
    start.stad && start.runda === 13 && start.fraga && start.hitta === 'Klicka på huvudstaden:'
    && lager.mal === 13 && lager.prickar === 'none', JSON.stringify({ ...start, ...lager }).slice(0, 200));
  ok('städer: egen topplista, samma golv', start.key === 'huvudstad-stad-glob-sydamerika-highscores' && start.golv === 7, start.key);
  ok('städer: landbilderna avslagna, knappen syns', start.tackta && start.knapp);
  // riktiga klick: kameran över frågans stad, ett fel på en annan stad
  // som syns på kartan, sedan rätt
  const pkt = await sp.evaluate(`(() => {
    const p = stadPunkt.get(seterraTarget.gid);
    map.jumpTo({ center: [p.lng, p.lat], zoom: 3 });
    const r = map.getCanvas().getBoundingClientRect();
    const skarm = g => { const q = stadPunkt.get(g), s = map.project([q.lng, q.lat]);
      return { x: r.left + s.x, y: r.top + s.y }; };
    const mal = skarm(seterraTarget.gid);
    let fel = null;
    for (const g of stadRunda) {
      if (g === seterraTarget.gid) continue;
      const s = skarm(g);
      if (Math.hypot(s.x - mal.x, s.y - mal.y) < 40) continue;
      if (document.elementFromPoint(s.x, s.y) !== map.getCanvas()) continue;
      fel = { ...s, gid: g, namn: HUVUDSTAD.get(aktivByGid.get(g).namnSv).huvudstad };
      break;
    }
    // en punkt i havet/landet långt från alla städer
    return { mal, fel, tom: { x: r.left + 30, y: r.top + r.height - 30 }, gid: seterraTarget.gid };
  })()`);
  await sp.waitForTimeout(300);
  await sp.mouse.click(pkt.tom.x, pkt.tom.y);
  await sp.mouse.click(pkt.fel.x, pkt.fel.y);
  const efterFel = await sp.evaluate(`({ fel: seterraWrong, ratt: seterraCorrect,
    fb: seterraFeedback.textContent,
    rod: !!map.getFeatureState({ source: 'huvudstader', id: ${pkt.fel.gid} }).fel })`);
  ok('städer: klick bredvid räknas inte, fel stad ger felklick',
    efterFel.fel === 1 && efterFel.ratt === 0 && efterFel.rod
    && efterFel.fb.includes('Det var ' + pkt.fel.namn + ', huvudstad'), JSON.stringify(efterFel).slice(0, 200));
  await sp.waitForTimeout(700);   // felklickets spärr
  await sp.mouse.move(pkt.mal.x + 2, pkt.mal.y + 1);
  const hover = await sp.evaluate(`!!map.getFeatureState({ source: 'huvudstader', id: ${pkt.gid} }).hover`);
  await sp.mouse.click(pkt.mal.x + 2, pkt.mal.y + 1);
  const efterRatt = await sp.evaluate(`({ ratt: seterraCorrect, fb: seterraFeedback.textContent,
    avtackt: !landState(${pkt.gid}).tackt && revealed.has(${pkt.gid}),
    svar: map.getFeatureState({ source: 'huvudstader', id: ${pkt.gid} }).svar })`);
  ok('städer: rätt stad avslöjar landet och färgar cirkeln',
    hover && efterRatt.ratt === 1 && efterRatt.avtackt && efterRatt.svar === 2
    && /är huvudst(ad|äder) i/.test(efterRatt.fb), JSON.stringify({ hover, ...efterRatt }).slice(0, 200));
  // dubbelklick och klick på en färdig cirkel: inget nytt svar (grannstaden
  // intill får inte klicket)
  await sp.mouse.click(pkt.mal.x + 2, pkt.mal.y + 1);
  await sp.waitForTimeout(500);
  await sp.mouse.click(pkt.mal.x, pkt.mal.y);
  const efterDubbel = await sp.evaluate(`({ ratt: seterraCorrect, fel: seterraWrong })`);
  ok('städer: klick på en hittad stad räknas inte', efterDubbel.ratt === 1 && efterDubbel.fel === 1,
    JSON.stringify(efterDubbel));
  // landbilderna på mitt i rundan: obesvarade länder visar bilden, och
  // rundan hamnar inte i topplistan
  const bilder = await sp.evaluate(`(() => {
    document.getElementById('stad-bilder-btn').click();
    const pa = COUNTRIES.every(c => !landState(c.gid).tackt);
    const txt = document.getElementById('stad-bilder-btn').textContent;
    seterraStartTime = Date.now() - 30000;
    seterraCorrect = seterraTotal; seterraWrong = 0; seterraQueue = [];
    endSeterra();
    return { pa, txt, med: rundanMedBilder, sparad: autoSparadLofte !== null,
      text: document.getElementById('seterra-final-detail').textContent,
      vidare: document.getElementById('seterra-vidare').textContent };
  })()`);
  ok('städer: landbilderna går att slå på, rundan sparas då inte',
    bilder.pa && bilder.txt.includes('Dölj landbilder') && bilder.med && !bilder.sparad
    && /hamnar inte i topplistan/.test(bilder.text) && /utan cirklar/.test(bilder.vidare),
    JSON.stringify(bilder).slice(0, 220));
  // ny runda utan bilder sparas; tillbaka till Utforska städar kartan
  const igen = await sp.evaluate(`(() => {
    document.getElementById('stad-bilder-btn').click();
    startSeterra();
    const tackta = COUNTRIES.every(c => landState(c.gid).tackt);
    seterraStartTime = Date.now() - 30000;
    seterraCorrect = seterraTotal; seterraWrong = 0; seterraQueue = [];
    endSeterra();
    const sparad = autoSparadLofte !== null;
    const textOk = !/hamnar inte/.test(document.getElementById('seterra-final-detail').textContent);
    switchMode('explore');
    return { tackta, sparad, textOk, stad: stadslage,
      knapp: document.getElementById('stad-bilder-btn').style.display };
  })()`);
  await sp.waitForTimeout(200);
  const utforska = await sp.evaluate(`({ prickar: map.getLayoutProperty('prickar', 'visibility'),
    mal: map.getFilter('stad-mal')[2][1].length, klar: map.getFilter('stad-klar')[2][1].length })`);
  ok('städer: runda utan bilder sparas, Utforska utan cirklar',
    igen.tackta && igen.sparad && igen.textOk && !igen.stad && igen.knapp === 'none'
    && utforska.prickar === 'visible' && utforska.mal === 0 && utforska.klar === 0,
    JSON.stringify({ ...igen, ...utforska }));
  // Klassiskt Quiz + Huvudstäder klickar fortfarande på landet
  const klassisk = await sp.evaluate(`(() => {
    switchMode('seterra', true);
    return { stad: stadslage, lage: huvudstadslage, key: HS_KEY, runda: stadRunda.size,
      knapp: document.getElementById('stad-bilder-btn').style.display,
      hitta: document.getElementById('hitta-ord').textContent };
  })()`);
  ok('städer: Klassiskt Quiz frågar fortfarande efter landet',
    !klassisk.stad && klassisk.lage && klassisk.key === 'huvudstad-glob-sydamerika-highscores'
    && klassisk.runda === 0 && klassisk.knapp === 'none' && klassisk.hitta.startsWith('Hitta landet'),
    JSON.stringify(klassisk));
  await sp.close();
} catch (e) {
  ok('städer: Bildquiz + Huvudstäder klickar på staden', false, String(e).slice(0, 160));
}

// ── v99: huvudstäderna på rätt bild + upptäck städerna i Utforska ──
// Kartan är tecknad: varje huvudstads prick ska ligga på det egna landets
// bild och inte på någon annans (Valletta låg på Sicilien). I Utforska går
// städerna att upptäcka som länderna: vit cirkel, klick visar staden.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')";
  const up = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await up.addInitScript(INIT_LS);
  await up.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await up.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal')",
    null, { timeout: 30000 });
  const plats = await up.evaluate(`(() => {
    const inRing = (x, y, r) => { let i2 = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) i2 = !i2; } return i2; };
    const inMp = (x, y, mp) => mp.some(p => inRing(x, y, p[0]) && !p.slice(1).some(h => inRing(x, y, h)));
    const fel = [];
    for (const f of huvudstadGj.features) {
      const [x, y] = f.geometry.coordinates;
      const egen = regionsGj.features.filter(r => r.id === f.id && !r.properties.dekor);
      const annan = regionsGj.features.find(r => r.id !== f.id && inMp(x, y, r.geometry.coordinates));
      if (!egen.some(r => inMp(x, y, r.geometry.coordinates)) || annan)
        fel.push(f.properties.namn + (annan ? ' på ' + annan.properties.namn : ''));
    }
    const malta = huvudstadGj.features.find(f => f.properties.namn === 'Valletta');
    const jakarta = huvudstadGj.features.find(f => f.properties.namn === 'Jakarta');
    const ekv = HUVUDSTAD.get('Ekvatorialguinea');
    return { n: huvudstadGj.features.length, fel, valletta: malta && malta.geometry.coordinates,
      jakarta: jakarta && jakarta.geometry.coordinates,
      ekv: ekv && { stad: ekv.huvudstad, not: ekv.not, prick: huvudstadGj.features.some(f => f.properties.namn === 'Ciudad de la Paz') } };
  })()`);
  // Ekvatorialguinea bytte huvudstad i januari 2026 (Malabo → Ciudad de la Paz)
  ok('Ekvatorialguineas huvudstad är Ciudad de la Paz (sedan januari 2026)',
    plats.ekv && plats.ekv.stad === 'Ciudad de la Paz' && plats.ekv.prick && /Malabo/.test(plats.ekv.not || ''), JSON.stringify(plats.ekv));
  // Jakarta: Java är ritad ~2° söder om den riktiga — staden ska ligga på
  // den ritade Java (lat < -7.9), inte på Sumatras östkust
  ok('huvudstäderna ligger på sitt eget lands bild', plats.n >= 200 && plats.fel.length === 0
    && plats.valletta && plats.valletta[1] < 35 && plats.jakarta && plats.jakarta[1] < -7.9,
    JSON.stringify(plats).slice(0, 200));
  const val = await up.evaluate(`(() => {
    const vx = document.getElementById('utforska-val');
    const syns = vx.style.display !== 'none' && !utforskStadLage();
    document.querySelector('#utforska-val [data-utforska="huvudstad"]').click();
    return { syns, lage: utforskStadLage(), sparat: localStorage.getItem('utforska-fraga'),
      ord: document.getElementById('utforsk-ord').textContent,
      tom: document.querySelector('#info-default p').textContent };
  })()`);
  await up.waitForTimeout(200);   // huvudstadDirty väntar en bildruta
  const lager = await up.evaluate(`({ prickar: map.getLayoutProperty('prickar', 'visibility'),
    mal: map.getFilter('stad-mal')[2][1].length })`);
  ok('Utforska: växeln Huvudstäder visar städerna som vita cirklar',
    val.syns && val.lage && val.sparat === 'huvudstad' && val.ord === 'huvudstäder'
    && /vit cirkel/.test(val.tom) && lager.mal === 13 && lager.prickar === 'none', JSON.stringify({ ...val, ...lager }));
  // riktigt klick på en stad mitt på kartan
  const pkt = await up.evaluate(`(() => {
    const c = COUNTRIES.find(x => x.namnSv === 'Bolivia');
    const p = stadPunkt.get(c.gid);
    map.jumpTo({ center: [p.lng, p.lat], zoom: 3 });
    const r = map.getCanvas().getBoundingClientRect(), s = map.project([p.lng, p.lat]);
    return { x: r.left + s.x, y: r.top + s.y, gid: c.gid, tom: { x: r.left + 30, y: r.top + r.height - 30 } };
  })()`);
  await up.waitForTimeout(300);
  await up.mouse.click(pkt.tom.x, pkt.tom.y);
  const efterTom = await up.evaluate('revealed.size');
  await up.mouse.click(pkt.x + 1, pkt.y + 1);
  await up.waitForTimeout(200);
  const upptackt = await up.evaluate(`({ avt: revealed.has(${pkt.gid}),
    kort: document.getElementById('info-card').classList.contains('active'),
    hs: document.getElementById('info-hs-namn').textContent,
    tt: document.getElementById('cursor-label').textContent,
    mal: map.getFilter('stad-mal')[2][1].length,
    etikett: map.getFilter('stad-etikett')[2][1].includes(${pkt.gid}),
    prick: map.getFilter('huvudstad-prick')[2][1].length,
    antal: document.getElementById('explored-count').textContent })`);
  // v102: staden får en vit namnruta (stad-etikett) och cirkeln står kvar;
  // ingen svart prick som i Länder-läget
  ok('Utforska: klick på en stad upptäcker den',
    efterTom === 0 && upptackt.avt && upptackt.kort && upptackt.hs === 'Sucre / La Paz'
    && upptackt.tt.includes('Sucre / La Paz, ') && upptackt.tt.includes('Bolivia') && upptackt.mal === 13
    && upptackt.etikett && upptackt.prick === 0 && upptackt.antal === '1',
    JSON.stringify(upptackt).slice(0, 200));
  await up.mouse.click(pkt.x + 1, pkt.y + 1);
  const dold = await up.evaluate(`({ avt: revealed.has(${pkt.gid}), antal: document.getElementById('explored-count').textContent })`);
  ok('Utforska: ett klick till döljer staden igen', !dold.avt && dold.antal === '1', JSON.stringify(dold));
  // tillbaka till Länder: som förut
  const land = await up.evaluate(`(() => {
    document.querySelector('#utforska-val [data-utforska="land"]').click();
    return { lage: utforskStadLage(), ord: document.getElementById('utforsk-ord').textContent,
      sparat: localStorage.getItem('utforska-fraga') };
  })()`);
  await up.waitForTimeout(200);
  const land2 = await up.evaluate(`({ prickar: map.getLayoutProperty('prickar', 'visibility'),
    mal: map.getFilter('stad-mal')[2][1].length })`);
  ok('Utforska: tillbaka till Länder', !land.lage && land.ord === 'länder' && land.sparat === 'land'
    && land2.prickar === 'visible' && land2.mal === 0, JSON.stringify({ ...land, ...land2 }));
  await up.close();
} catch (e) {
  ok('huvudstäderna ligger på sitt eget lands bild', false, String(e).slice(0, 160));
}

// ── v99b: Utforska + Huvudstäder — granskningens fynd ──
// Rom och Vatikanstaten ligger nästan ovanpå varandra: en upptäckt stad
// (svart prick under den vita cirkeln) får inte stjäla klicket från den
// vita cirkeln. ✨-blinkningen får inte lämna länder gula när man byter
// Länder/Huvudstäder mitt i. Tillbaka till startsidan: förra regionens
// städer ska inte synas bakom 'Hela världen'.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('utforska-fraga','huvudstad')";
  const eu = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const euFel = [];
  eu.on('pageerror', e => euFel.push(String(e)));
  await eu.addInitScript(INIT_LS);
  await eu.goto(BASE + '/glob.html?region=europa', { waitUntil: 'domcontentloaded' });
  await eu.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('europa') && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal')" +
    " && utforskStadLage()", null, { timeout: 30000 });
  await eu.waitForTimeout(600);
  // Europa frågar först vilken del man vill öva på: stäng den rutan
  await eu.evaluate("document.getElementById('del-overlay').classList.remove('active')");
  const rv = await eu.evaluate(`(() => {
    const hitta = n => COUNTRIES.find(c => (huvudstadFor(c) || {}).huvudstad === n);
    const it = hitta('Rom'), va = hitta('Vatikanstaten');
    const r = map.getCanvas().getBoundingClientRect();
    const sr = map.project([stadPunkt.get(it.gid).lng, stadPunkt.get(it.gid).lat]);
    const sv = map.project([stadPunkt.get(va.gid).lng, stadPunkt.get(va.gid).lat]);
    const D = Math.hypot(sr.x - sv.x, sr.y - sv.y), ritad = stadRadiePx(map.getZoom()) + 2;
    // en punkt bortom Rom, sett från Vatikanen: närmare Rom men inuti
    // Vatikanens ritade cirkel
    const ux = (sr.x - sv.x) / D, uy = (sr.y - sv.y) / D, k = ritad * 0.3;
    return { it: it.gid, va: va.gid, D, ritad, rom: { x: r.left + sr.x, y: r.top + sr.y },
      bortom: { x: r.left + sr.x + ux * k, y: r.top + sr.y + uy * k } };
  })()`);
  await eu.mouse.click(rv.rom.x, rv.rom.y);
  await eu.waitForTimeout(200);
  const forsta = await eu.evaluate(`[revealed.has(${rv.it}), revealed.has(${rv.va})]`);
  await eu.mouse.click(rv.bortom.x, rv.bortom.y);
  await eu.waitForTimeout(200);
  const andra = await eu.evaluate(`[revealed.has(${rv.it}), revealed.has(${rv.va})]`);
  ok('Utforska: en upptäckt stad stjäl inte klicket från den vita cirkeln ovanpå',
    rv.D <= 3 && rv.D < rv.ritad && forsta[0] !== forsta[1] && andra[0] && andra[1],
    JSON.stringify({ D: +rv.D.toFixed(1), ritad: +rv.ritad.toFixed(1), forsta, andra }));
  // v102: upptäckta städer är också vita cirklar. Två städer som går att
  // skilja åt (Wien och Bratislava, ~5 px isär): ett klick till på den
  // hittade döljer den, i stället för att hitta grannen
  const wb = await eu.evaluate(`(() => {
    revealed.clear(); huvudstadDirty();
    const hitta = n => COUNTRIES.find(c => (huvudstadFor(c) || {}).huvudstad === n);
    const w = hitta('Wien'), b = hitta('Bratislava');
    const pw = stadPunkt.get(w.gid), pb = stadPunkt.get(b.gid);
    const avst = () => { const a = map.project([pw.lng, pw.lat]), c = map.project([pb.lng, pb.lat]); return Math.hypot(a.x - c.x, a.y - c.y); };
    map.jumpTo({ center: [pw.lng, pw.lat], zoom: map.getZoom() });
    map.jumpTo({ center: [pw.lng, pw.lat], zoom: map.getZoom() + Math.log2(5 / avst()) });
    const r = map.getCanvas().getBoundingClientRect(), s = map.project([pw.lng, pw.lat]);
    const t = map.project([pb.lng, pb.lat]), D = avst();
    // en punkt inuti Wiens cirkel, 4 px vid sidan om linjen mot Bratislava:
    // närmare Wien (4 px) än Bratislava (~6,4 px), men bara ~2,4 px skillnad
    const off = Math.min(4, (stadRadiePx(map.getZoom()) + 2) * 0.8);
    const nx = -(t.y - s.y) / D, ny = (t.x - s.x) / D;
    return { w: w.gid, b: b.gid, D, off, x: r.left + s.x, y: r.top + s.y,
      sx: r.left + s.x + nx * off, sy: r.top + s.y + ny * off };
  })()`);
  await eu.waitForTimeout(300);
  const wbKlick = async (x, y) => {
    await eu.mouse.click(x, y);
    await eu.waitForTimeout(200);
    return eu.evaluate(`[revealed.has(${wb.w}), revealed.has(${wb.b})]`);
  };
  const wb1 = await wbKlick(wb.x, wb.y);     // mitt på: Wien hittas
  const wb2 = await wbKlick(wb.sx, wb.sy);   // vid sidan om: Wien döljs
  const wb3 = await wbKlick(wb.x, wb.y);     // mitt på: hittas igen
  const wb4 = await wbKlick(wb.x, wb.y);     // mitt på: döljs
  ok('Utforska: ett klick till på en hittad stad döljer den, även bredvid en annan',
    wb.D > 3.5 && wb1[0] && !wb1[1] && !wb2[0] && !wb2[1] && wb3[0] && !wb3[1] && !wb4[0] && !wb4[1],
    JSON.stringify({ D: +wb.D.toFixed(1), off: +wb.off.toFixed(1), wb1, wb2, wb3, wb4 }));
  // ✨ i Länder, byt till Huvudstäder mitt i blinkningen, ✨ igen
  // bytet sker medan länderna är gula (väntar på blinken i sidan själv,
  // så att testet inte hänger på hur snabbt maskinen är)
  const gulaMitti = await eu.evaluate(`(async () => {
    document.querySelector('#utforska-val [data-utforska="land"]').click();
    document.getElementById('blink-kvar-btn').click();
    const gula = () => COUNTRIES.filter(c => landState(c.gid).tips).length;
    for (let i = 0; i < 100 && !gula(); i++) await new Promise(r => setTimeout(r, 10));
    const n = gula();
    document.querySelector('#utforska-val [data-utforska="huvudstad"]').click();
    document.getElementById('blink-kvar-btn').click();
    return n;
  })()`);
  await eu.waitForTimeout(1900);
  const gula = await eu.evaluate('COUNTRIES.filter(c => landState(c.gid).tips).length');
  ok('Utforska: byte Länder/Huvudstäder mitt i ✨ lämnar inga gula länder',
    gulaMitti > 0 && gula === 0, JSON.stringify({ gulaMitti, gula }));
  // tillbaka till startsidan och vidare till Hela världen
  await eu.evaluate('tillbakaTillStart()');
  await eu.waitForTimeout(300);
  await eu.evaluate("gaTillRegion('world')");
  await eu.waitForTimeout(500);
  const varld = await eu.evaluate(`({ lage: utforskStadLage(), slug: aktivSlug,
    mal: map.getFilter('stad-mal')[2][1].length, prickar: map.getLayoutProperty('prickar', 'visibility') })`);
  ok("Utforska: förra regionens städer syns inte bakom 'Hela världen'",
    !varld.lage && varld.mal === 0 && varld.prickar === 'visible', JSON.stringify(varld));
  ok('Utforska + Huvudstäder i Europa utan JS-fel', euFel.length === 0, euFel.join(' | ').slice(0, 160));
  await eu.close();
} catch (e) {
  ok('Utforska: en upptäckt stad stjäl inte klicket från den vita cirkeln ovanpå', false, String(e).slice(0, 160));
}

// ── v98: Flaggor som på Seterra (bara svenska sajten) ──
// Med Flaggor valt täcks kartytan av flaggtavlan (flaggtavla.js): en riktig
// flagga (assets/flaggor) per land i rundan. Quizen säger landets NAMN och
// man klickar på rätt flagga; Bildquiz vänder den hittade flaggan till Jonas
// minnesbild (assets/flaggbilder). Utforska har en egen växel
// (#utforska-val: Länder | Huvudstäder | Flaggor, sparad i 'utforska-fraga',
// oberoende av quizens 'quiz-fraga'); med Flaggor visar den tavlan i
// bokstavsordning och ett klick öppnar landets kort (som börjar med Flaggan). Egna
// topplistor (prefixet flagga-), egna medaljer, ingen passtämpel och ingen
// utmaning. Globen ligger kvar under tavlan: inga nya kartlager eller
// källor, inert och utan omritningar (kartaTackt) tills den syns igen.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')";
  const fp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const fFel = [];
  fp.on('pageerror', e => fFel.push(String(e)));
  await fp.addInitScript(INIT_LS);
  await fp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await fp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && HUVUDSTAD.size > 0",
    null, { timeout: 30000 });
  const lagerFore = await fp.evaluate("map.getStyle().layers.length + '/' + Object.keys(map.getStyle().sources).length");
  // rutornas ramar och blekning utan övergångar: testet läser slutlägena
  // (övergångarna går på bildrutor, och mjukvaru-GPU:n här är seg)
  await fp.addStyleTag({ content: '#flaggtavla .tavla-kort, #flaggtavla .tavla-flagga { transition: none !important; }' });
  // Utforska: EN växel i landinformationens rubrikrad (v99:s #utforska-val)
  // med Länder, Huvudstäder och Flaggor, på samma rad som rubriken. Quizens
  // #fraga-val står kvar i quizpanelen.
  const utf0 = await fp.evaluate(`(() => {
    const vx = document.getElementById('utforska-val');
    const h = vx.closest('.info-header'), h2 = h.querySelector('h2');
    const hr = h.getBoundingClientRect(), vr = vx.getBoundingClientRect(), tr = h2.getBoundingClientRect();
    return { knappar: [...vx.querySelectorAll('.fraga-btn')].filter(b => b.style.display !== 'none')
        .map(b => b.textContent).join('|'),
      iUtforska: !!vx.closest('#explore-ui'), syns: vx.style.display !== 'none' && vx.offsetHeight > 0,
      aktiv: vx.querySelector('.fraga-btn.active').dataset.utforska, tre: h.classList.contains('tre-val'),
      // ryms: på rubrikens rad, inom panelen, och rubriken kapas inte
      ryms: vr.top < tr.bottom && vr.right <= hr.right && h2.scrollWidth <= h2.clientWidth,
      ensam: document.querySelectorAll('#explore-ui .fraga-val').length === 1,
      fragaIQuiz: !!document.getElementById('fraga-val').closest('#seterra-ui'),
      tavla: document.getElementById('flaggtavla').hidden };
  })()`);
  ok('flaggtavla: Utforska har en växel Länder|Huvudstäder|Flaggor', utf0.knappar === 'Länder|Huvudstäder|Flaggor'
    && utf0.iUtforska && utf0.syns && utf0.aktiv === 'land' && utf0.tre && utf0.ryms && utf0.ensam && utf0.fragaIQuiz
    && utf0.tavla, JSON.stringify(utf0));
  // quizen: tre val; Flaggor ger tavlan med en flagga per land i rundan
  const val = await fp.evaluate(`(async () => {
    window.__kakor = [];
    const kak = window.kakSpara;
    window.kakSpara = (n, p) => { window.__kakor.push([n, p]); kak?.(n, p); };
    switchMode('seterra', true);
    const vx = document.getElementById('fraga-val');
    const knappar = [...vx.querySelectorAll('.fraga-btn')].filter(b => b.style.display !== 'none').map(b => b.textContent);
    document.querySelector('#fraga-val [data-fraga="flagga"]').click();
    await laddaFlaggbilder();
    const t = seterraTarget;
    const tavla = document.getElementById('flaggtavla');
    const rutor = [...tavla.querySelectorAll('.tavla-ruta')];
    const sortera = a => a.sort((x, y) => x - y).join();
    const dold = el => !el || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).display === 'none'
      || el.getBoundingClientRect().width === 0;
    const ui = document.getElementById('seterra-ui');
    const fraga = document.getElementById('seterra-target-name');
    return { knappar, iQuiz: !!vx.closest('#seterra-ui'), lage: flagglage, hs: huvudstadslage, key: HS_KEY,
      golv: rimligMinTid(), sparat: localStorage.getItem('quiz-fraga'),
      utforskaOrord: localStorage.getItem('utforska-fraga') === null && villUtforska === 'land' && !utforskaFlaggor,
      kaka: JSON.stringify(window.__kakor.find(k => k[0] === 'fraga_vald')),
      aktiv: vx.querySelector('.fraga-btn.active').dataset.fraga,
      treVal: document.querySelector('#seterra-ui .info-header').classList.contains('tre-val'),
      n: rutor.length, total: COUNTRIES.length,
      sammaLander: sortera(rutor.map(b => +b.dataset.gid)) === sortera(COUNTRIES.map(c => c.gid)),
      tavlaSyns: !tavla.hidden && tavla.getBoundingClientRect().width > 300,
      karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'),
      kontroller: dold(document.querySelector('.maplibregl-ctrl-zoom-in')) && dold(document.getElementById('explore-toggle-buttons'))
        && dold(document.querySelector('.maplibregl-ctrl-attrib')),
      // frågan är NAMNET — ingen flagga, emoji eller ruta säger vilken flagga det är
      namn: fraga.textContent === t.name, hitta: document.getElementById('hitta-ord').textContent,
      ingenFlagga: !ui.querySelector('img[src*="assets/flaggor/"]') && !ui.textContent.includes(flagga(t.flaggNamn || t.name))
        && !headerHint.textContent.includes(flagga(t.flaggNamn || t.name)),
      etikett: cursorLabel.textContent === 'Klicka på ' + t.name && cursorLabel.classList.contains('tavla-etikett')
        && !cursorLabel.querySelector('img'),
      rutorTiga: rutor.every(b => b.getAttribute('aria-label') === 'Flagga' && !b.title
        && !b.textContent.trim() && b.querySelector('img').alt === ''),
      knappar2: rutor.every(b => b.tagName === 'BUTTON'),
      forladdat: COUNTRIES.every(c => flaggForladdade.has(flaggSrc(c))),
      // globen under tavlan: varken fokus, tangenter eller omritningar
      inert: document.getElementById('spel-map').inert && kartaTackt,
      // statistiken står överst på tavlan, panelens göms; Visa ledtråd står i frågans block
      status: document.querySelector('#flaggtavla .tavla-status').textContent.replace(/\s+/g, ' ').trim(),
      statusSyns: getComputedStyle(document.querySelector('#flaggtavla .tavla-status')).display === 'flex',
      panelStats: getComputedStyle(document.querySelector('#seterra-game .seterra-stats')).display,
      hintIFragan: !!seterraHintBtn.closest('.seterra-target') };
  })()`);
  ok('flaggtavla: quizens växel har tre val (Länder, Huvudstäder, Flaggor)',
    val.knappar.join('|') === 'Länder|Huvudstäder|Flaggor' && val.iQuiz && val.aktiv === 'flagga' && val.treVal, val.knappar.join('|'));
  ok('flaggtavla: valet sparas och loggas', val.lage && !val.hs && val.sparat === 'flagga' && val.utforskaOrord
    && /"fraga":"flagga"/.test(val.kaka) && /"quiz":"klassisk"/.test(val.kaka), JSON.stringify(val).slice(0, 200));
  ok('flaggtavla: egen topplista, samma golv', val.key === 'flagga-glob-sydamerika-highscores' && val.golv === 7, val.key);
  ok('flaggtavla: tavlan har en flaggknapp per land, kartans knappar göms',
    val.tavlaSyns && val.n === val.total && val.n === 13 && val.sammaLander && val.knappar2
    && val.karta === 'täckt' && val.kontroller && val.forladdat && val.inert,
    JSON.stringify({ n: val.n, s: val.tavlaSyns, k: val.karta, c: val.kontroller, f: val.forladdat, i: val.inert }));
  ok('flaggtavla: siffrorna står på tavlan, Visa ledtråd vid frågan',
    val.statusSyns && /Poäng 100%/.test(val.status) && /Rätt 0/.test(val.status) && /0 \/ 13/.test(val.status)
    && val.panelStats === 'none' && val.hintIFragan, JSON.stringify({ st: val.status, ps: val.panelStats, h: val.hintIFragan }));
  ok('flaggtavla: frågan är landets namn, ingen flagga avslöjar svaret',
    val.namn && val.hitta === 'Klicka på flaggan för:' && val.ingenFlagga && val.etikett && val.rutorTiga,
    JSON.stringify({ namn: val.namn, h: val.hitta, i: val.ingenFlagga, e: val.etikett, r: val.rutorTiga }));
  // globen under tavlan vilar: den täcks i stället för att döljas — en
  // dold WebGL-duk blir aldrig klar med globens felmätning och ritar om
  // varje bildruta (då gick sidan inte ens att ladda om)
  const omritningar = await fp.evaluate(`new Promise(res => setTimeout(() => {
    let n = 0; const h = () => n++; map.on('render', h);
    setTimeout(() => { map.off('render', h); res(n); }, 2000);
  }, 2500))`);
  ok('flaggtavla: globen under tavlan ritar inte om hela tiden', omritningar < 20, omritningar + ' omritningar på 2 s');
  // flaggorna laddar på riktigt
  await fp.waitForFunction("[...document.querySelectorAll('#flaggtavla img.tavla-flagga')].every(i => i.complete)", null, { timeout: 15000 });
  const laddade = await fp.evaluate(`(() => {
    const imgs = [...document.querySelectorAll('#flaggtavla img.tavla-flagga')];
    const h = imgs.map(i => Math.round(i.getBoundingClientRect().height));
    return { ok: imgs.every(i => i.naturalWidth > 0), hojd: h[0], lika: h.every(x => x === h[0]) };
  })()`);
  ok('flaggtavla: flaggorna laddar och är lika höga', laddade.ok && laddade.lika && laddade.hojd >= 80 && laddade.hojd <= 100,
    JSON.stringify(laddade));
  // fel svar med ett riktigt klick: räknas, rutan blir röd, panelen säger
  // vems flaggan var — och visar den flaggans minnesbild
  const felGid = await fp.evaluate("COUNTRIES.find(c => c.gid !== seterraTarget.gid && flaggbildFor(c)?.text).gid");
  const fore = await fp.evaluate("({ gid: seterraTarget.gid, fel: seterraWrong })");
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${felGid}"]`);
  const fel = await fp.evaluate(`(() => {
    const c = aktivByGid.get(${felGid});
    const fb = seterraFeedback;
    const bild = fb.querySelector('img.flagg-minnesbild');
    return { fel: seterraWrong, kvar: seterraTarget.gid, text: fb.textContent, namn: c.name,
      flagga: !!fb.querySelector('.fb-flagg-titel img.fb-flagga[src="' + flaggSrc(c) + '"]'),
      minne: !!bild && bild.getAttribute('src') === flaggbildSrc(flaggbildFor(c)),
      minneText: fb.textContent.includes(flaggbildFor(c).text), inteLand: !fb.querySelector('.fb-shape, .fb-desc'),
      rod: document.querySelector('#flaggtavla .tavla-ruta[data-gid="${felGid}"]').classList.contains('fel'),
      statusFel: document.querySelector('#flaggtavla .ts-fel b').textContent === String(seterraWrong),
      felRuta: getComputedStyle(document.querySelector('#flaggtavla .tavla-ruta[data-gid="${felGid}"] .tavla-kort')).boxShadow };
  })()`);
  ok('flaggtavla: fel flagga räknas och panelen säger vems den var',
    fel.fel === fore.fel + 1 && fel.kvar === fore.gid && fel.text.includes('Det var') && fel.text.includes(fel.namn)
    && fel.flagga && fel.minne && fel.minneText && fel.inteLand && fel.rod && /224, 82, 82/.test(fel.felRuta) && fel.statusFel,
    JSON.stringify({ ...fel, text: fel.text.slice(0, 60) }).slice(0, 260));
  // svaret står under frågan och panelen skrollar fram det, medan landets
  // namn och Visa ledtråd står kvar överst (inte skymda av något)
  await fp.waitForTimeout(800);   // panelen skrollar mjukt
  const svarSyns = await fp.evaluate(`(() => {
    const p = document.querySelector('#info-panel .info-panel-content').getBoundingClientRect();
    const fb = seterraFeedback.getBoundingClientRect();
    const namn = document.getElementById('seterra-target-name').getBoundingClientRect();
    const fast = document.querySelector('#seterra-game .seterra-target').getBoundingClientRect();
    const synlig = el => { const b = el.getBoundingClientRect();
      const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return !!e && (e === el || el.contains(e)); };
    return { svar: fb.top >= fast.bottom - 1 && fb.top + 120 <= p.bottom,
      namn: namn.top >= p.top - 1 && synlig(document.getElementById('seterra-target-name')),
      knapp: synlig(seterraHintBtn), sida: document.scrollingElement.scrollTop === 0 };
  })()`);
  ok('flaggtavla: svaret syns under frågan, namnet och Visa ledtråd står kvar', svarSyns.svar && svarSyns.namn
    && svarSyns.knapp && svarSyns.sida, JSON.stringify(svarSyns));
  // ledtråden (på begäran): frågans minnesbild med Jonas HELA text (några
  // minnesbilder har ingen text, t.ex. Franska Guyana: då bara bilden)
  const hint = await fp.evaluate(`(async () => {
    const t = seterraTarget, fb = flaggbildFor(t);
    const box = document.getElementById('seterra-hint');
    const stangd = box.style.display === 'none' && seterraHintBtn.style.display !== 'none';
    seterraHintBtn.click();
    const bild = box.querySelector('img.flagg-minnesbild');
    if (bild && !bild.complete) await new Promise(r => { bild.onload = bild.onerror = r; });
    const br = COUNTRIES.find(c => c.namnSv === 'Brasilien');
    return { stangd, syns: box.style.display !== 'none' && box.classList.contains('flagg-ledtrad'),
      bild: !!bild && bild.naturalWidth > 0 && bild.getAttribute('src') === flaggbildSrc(fb),
      hel: !fb.text || box.textContent.includes(fb.text), lucka: !!box.querySelector('.flagg-lucka'),
      // texter som säger landet står kvar hela nu (frågan är ju namnet)
      brasilien: /BRASILIENS/.test(flaggMinneHtml(br, true)) && !flaggMinneHtml(br, true).includes('flagg-lucka') };
  })()`);
  await fp.waitForTimeout(900);   // rutan poppar in och panelen skrollar
  const hintPlats = await fp.evaluate(`(() => {
    const fast = document.querySelector('#seterra-game .seterra-target').getBoundingClientRect();
    const box = document.getElementById('seterra-hint').getBoundingClientRect();
    const p = document.querySelector('#info-panel .info-panel-content').getBoundingClientRect();
    return { under: box.top >= fast.bottom - 1, iBild: box.top < p.bottom - 100 };
  })()`);
  ok('flaggtavla: ledtråden är minnesbilden med hela texten', hint.stangd && hint.syns && hint.bild && hint.hel
    && !hint.lucka && hint.brasilien && hintPlats.under && hintPlats.iBild, JSON.stringify({ ...hint, ...hintPlats }));
  // rätt svar med ett riktigt klick: grön ram och ✓, namnet under, nästa fråga
  await fp.waitForTimeout(700);   // felklickets spärr
  const rattGid = await fp.evaluate('seterraTarget.gid');
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${rattGid}"]`);
  await fp.waitForFunction(`(() => { const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="${rattGid}"]');
    return /46, 158, 68/.test(getComputedStyle(b.querySelector('.tavla-kort')).boxShadow)
      && +getComputedStyle(b.querySelector('.tavla-flagga')).opacity < 0.6; })()`, null, { timeout: 5000 }).catch(() => {});
  const ratt = await fp.evaluate(`(() => {
    const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="${rattGid}"]');
    const c = aktivByGid.get(${rattGid});
    const fb = seterraFeedback;
    return { ratt: seterraCorrect, nasta: !!seterraTarget && seterraTarget.gid !== ${rattGid},
      // en hittad flagga med minnesbild går att vända: en vanlig knapp
      hittad: b.classList.contains('hittad') && b.classList.contains('vandbar') && !b.hasAttribute('aria-disabled')
        && b.getAttribute('aria-pressed') === 'false' && b.getAttribute('aria-label') === c.name + ', hittad – visa minnesbilden',
      namn: b.querySelector('.tavla-namn').textContent === c.name && b.getAttribute('aria-label').startsWith(c.name),
      ram: getComputedStyle(b.querySelector('.tavla-kort')).boxShadow,
      bock: getComputedStyle(b, '::after').content,
      blek: +getComputedStyle(b.querySelector('.tavla-flagga')).opacity < 0.6,
      text: fb.textContent, cnamn: c.name, flagga: !!fb.querySelector('.fb-flagg-titel img.fb-flagga'),
      minne: !!fb.querySelector('img.flagg-minnesbild'), fragaNy: document.getElementById('seterra-target-name').textContent === seterraTarget.name,
      platt: [...document.querySelectorAll('#flaggtavla .tavla-kort')].every(k => getComputedStyle(k).transformStyle === 'flat'),
      statusRatt: document.querySelector('#flaggtavla .ts-ratt b').textContent === '1' && document.querySelector('#flaggtavla .ts-framsteg').textContent.includes('1 / 13') };
  })()`);
  ok('flaggtavla: rätt flagga markeras (grön ram, ✓, namnet) och nästa fråga kommer',
    ratt.ratt === 1 && ratt.nasta && ratt.hittad && ratt.namn && /46, 158, 68/.test(ratt.ram) && ratt.bock.includes('✓')
    && ratt.blek && ratt.text.includes('RÄTT!') && ratt.text.includes(ratt.cnamn) && ratt.flagga && ratt.minne && ratt.fragaNy
    && ratt.platt && ratt.statusRatt,
    JSON.stringify({ ...ratt, text: undefined }).slice(0, 240));
  // v101: en hittad flagga vänds vid varje klick — Klassiskt Quiz: den
  // bleka flaggan → minnesbilden → den bleka flaggan → … — och det är aldrig
  // ett svar: poäng, tid, räknare, svaret i panelen, frågan och spärren
  // står kvar, och det låter bara ett mjukt klick. Vändningen går också med
  // tangentbordet (Enter på knappen) och medan ett felklick spärrar.
  const VAND_LAGE = `(gid => {
    const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + gid + '"]');
    const kort = b.querySelector('.tavla-kort'), flagga = b.querySelector('.tavla-flagga');
    const minnen = b.querySelectorAll('.tavla-minne'), m = minnen[0];
    return { klass: b.className, vand: b.classList.contains('vand'), klar: b.classList.contains('vand-klar'),
      i3d: b.classList.contains('minne'), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'),
      disabled: b.hasAttribute('aria-disabled'), minnen: minnen.length,
      minneSyns: !!m && getComputedStyle(m).display !== 'none', minneData: !!m && m.src.startsWith('data:image/'),
      flaggaSyns: getComputedStyle(flagga).display !== 'none', flaggaHel: +getComputedStyle(flagga).opacity === 1,
      flaggaBlek: +getComputedStyle(flagga).opacity < 0.6, titel: b.title,
      platt: getComputedStyle(kort).transformStyle === 'flat' && getComputedStyle(kort).transform === 'none',
      ram: /46, 158, 68/.test(getComputedStyle(kort).boxShadow), bock: getComputedStyle(b, '::after').content.includes('✓'),
      namn: b.querySelector('.tavla-namn').textContent, pekare: getComputedStyle(b).cursor };
  })`;
  const QUIZ_LAGE = `(() => ({ r: seterraCorrect, f: seterraWrong, t: seterraTarget && seterraTarget.gid, lock: seterraLocked,
    poang: seterraScoreEl.textContent, fb: seterraFeedback.innerHTML.length, fram: seterraProgressLabel.textContent,
    status: document.querySelector('#flaggtavla .tavla-status').textContent }))()`;
  const vantaVila = (pg, gid, minne) => pg.waitForFunction(`(() => { const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="${gid}"]');
    return !b.classList.contains('minne') && b.classList.contains('vand') === ${minne} && b.classList.contains('vand-klar') === ${minne}; })()`,
    null, { timeout: 8000 }).catch(() => {});
  await fp.waitForTimeout(700);   // (rätt svar spärrar inte, men vänta ut allt)
  await fp.evaluate("window.__ljud = []; window.__spela = spela; spela = t => { window.__ljud.push(t); }");
  const kFore = await fp.evaluate(QUIZ_LAGE);
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${rattGid}"]`);
  await vantaVila(fp, rattGid, true);
  const kMinne = await fp.evaluate(VAND_LAGE + `(${rattGid})`);
  const kMinneQ = await fp.evaluate(QUIZ_LAGE);
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${rattGid}"]`);
  await vantaVila(fp, rattGid, false);
  const kFlagga = await fp.evaluate(VAND_LAGE + `(${rattGid})`);
  // tangentbordet: Enter på den hittade flaggan, mitt i ett felklicks spärr
  await fp.evaluate('seterraLocked = true');
  await fp.focus(`#flaggtavla .tavla-ruta[data-gid="${rattGid}"]`);
  await fp.keyboard.press('Enter');
  await vantaVila(fp, rattGid, true);
  const kTangent = await fp.evaluate(VAND_LAGE + `(${rattGid})`);
  const kEfter = await fp.evaluate(QUIZ_LAGE);
  const ljud = await fp.evaluate('window.__ljud.join()');
  await fp.evaluate('spela = window.__spela; seterraLocked = false; document.activeElement.blur()');
  const rattNamn = await fp.evaluate(`aktivByGid.get(${rattGid}).name`);
  const kSamma = q => q.r === kFore.r && q.f === kFore.f && q.t === kFore.t && q.poang === kFore.poang && q.fb === kFore.fb
    && q.fram === kFore.fram && q.status.replace(/Tid \S+/, '') === kFore.status.replace(/Tid \S+/, '');
  ok('flaggtavla: Klassiskt Quiz — en hittad flagga vänds till minnesbilden och tillbaka, utan att räknas',
    kMinne.vand && kMinne.klar && kMinne.minneSyns && kMinne.minneData && !kMinne.flaggaSyns && kMinne.platt && kMinne.minnen === 1
    && kMinne.pressed === 'true' && kMinne.label === rattNamn + ', hittad – visa flaggan' && kMinne.ram && kMinne.bock
    && kMinne.namn === rattNamn && kMinne.pekare === 'pointer' && !kMinne.disabled
    && !kFlagga.vand && !kFlagga.klar && !kFlagga.i3d && kFlagga.flaggaSyns && kFlagga.flaggaBlek && !kFlagga.minneSyns && kFlagga.platt
    && kFlagga.minnen === 1 && kFlagga.pressed === 'false' && kFlagga.label === rattNamn + ', hittad – visa minnesbilden'
    && kFlagga.ram && kFlagga.bock && kFlagga.namn === rattNamn && kFlagga.titel === rattNamn + ' – klicka för att vända'
    && kSamma(kMinneQ) && !kMinneQ.lock && ljud === 'klick,klick,klick',
    JSON.stringify({ kMinne, kFlagga, kFore, kMinneQ, ljud }).slice(0, 400));
  ok('flaggtavla: Enter vänder en hittad flagga, även under felklickets spärr',
    kTangent.vand && kTangent.klar && kTangent.minneSyns && kTangent.minnen === 1 && kTangent.pressed === 'true'
    && kSamma(kEfter) && kEfter.lock === true, JSON.stringify({ kTangent, kEfter }).slice(0, 300));
  const igenKlick = await fp.evaluate('({ r: seterraCorrect, f: seterraWrong })');
  // tre missar på samma fråga: den rätta flaggan blinkar
  for (let i = 0; i < 3; i++) {
    await fp.waitForTimeout(650);
    const g = await fp.evaluate("COUNTRIES.find(c => c.gid !== seterraTarget.gid && !revealed.has(c.gid)).gid");
    await fp.click(`#flaggtavla .tavla-ruta[data-gid="${g}"]`);
  }
  const tips = await fp.evaluate(`(() => ({ missar: seterraTargetMisses, fel: seterraWrong,
    blink: document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + seterraTarget.gid + '"]').classList.contains('tips') }))()`);
  ok('flaggtavla: hittad flagga räknas inte igen, tre missar blinkar den rätta',
    igenKlick.r === 1 && igenKlick.f === 1 && tips.missar === 3 && tips.fel === 4 && tips.blink, JSON.stringify({ igenKlick, tips }));
  // Indonesien/Monaco och Tchad/Rumänien har (nästan) samma flagga: ett
  // klick på tvillingen räknas inte som fel, och frågan står kvar
  const tvilling = await fp.evaluate(`(() => {
    const spar = seterraTarget, fore = seterraWrong;
    seterraLocked = false;
    seterraTarget = { gid: -90, namnSv: 'Indonesien', name: 'Indonesien' };
    seterraClick({ gid: -91, namnSv: 'Monaco', name: 'Monaco' });
    const r = { fel: seterraWrong - fore, kvar: seterraTarget.gid === -90,
      text: seterraFeedback.textContent, flagga: !!seterraFeedback.querySelector('img.fb-flagga'),
      td: flaggTvilling({ gid: 1, namnSv: 'Tchad' }, { gid: 2, namnSv: 'Rumänien' }),
      inte: flaggTvilling({ gid: 1, namnSv: 'Indonesien' }, { gid: 2, namnSv: 'Polen' }) };
    seterraTarget = spar; seterraLocked = false;
    return r;
  })()`);
  ok('flaggtavla: tvillingflaggor (Indonesien/Monaco) räknas inte som fel',
    tvilling.fel === 0 && tvilling.kvar && tvilling.flagga && tvilling.text.includes('Det där var Monacos flagga – nästan likadan som Indonesiens!')
    && tvilling.td && !tvilling.inte, JSON.stringify(tvilling).slice(0, 200));
  // Nordirland använder Storbritanniens flagga och minnesbild, med noten
  const ni = await fp.evaluate(`(() => {
    const c = { namnSv: 'Nordirland', name: 'Nordirland', gid: 0 };
    return { ledtrad: flaggMinneHtml(c, true), kuba: FLAGGBILD.get('Kuba').text };
  })()`);
  ok('flaggtavla: Nordirland visar Storbritanniens bild och noten', /storbritannien\.webp/.test(ni.ledtrad)
    && /Nordirland använder Storbritanniens flagga/.test(ni.ledtrad)
    && ni.kuba === 'En KUBANSK CIGARR med en stor röd glödande spets med en vit gnista.', ni.ledtrad.slice(0, 160));
  // Öva på felaktiga: samma tavla (alla flaggor, samma ordning), bara de
  // missade frågas — en annan flagga är fel
  const retry = await fp.evaluate(`(() => {
    const ordning = () => [...document.querySelectorAll('#flaggtavla .tavla-ruta')].map(b => b.dataset.gid).join();
    const fore = ordning();
    const missade = COUNTRIES.slice(0, 2).map(c => c.gid);
    seterraMissedCountries = new Set(missade);
    startSeterraRetry();
    const rutor = [...document.querySelectorAll('#flaggtavla .tavla-ruta')];
    const r = { samma: ordning() === fore, n: rutor.length, total: COUNTRIES.length,
      farska: rutor.every(b => !b.classList.contains('hittad')), fragor: seterraTotal,
      bara: [seterraTarget.gid, ...seterraQueue.map(c => c.gid)].every(g => missade.includes(g)), key: HS_KEY };
    const annan = COUNTRIES.find(c => !missade.includes(c.gid));
    rutor.find(b => +b.dataset.gid === annan.gid).click();
    r.fel = seterraWrong;
    return r;
  })()`);
  ok('flaggtavla: Öva på felaktiga visar hela tavlan, bara de missade frågas',
    retry.samma && retry.n === retry.total && retry.farska && retry.fragor === 2 && retry.bara && retry.fel === 1,
    JSON.stringify(retry));
  // simulerad 100 %-runda: egen medalj, ingen stämpel, ingen utmaning
  const slut = await fp.evaluate(`(() => {
    startSeterra();
    seterraStartTime = Date.now() - 30000;
    seterraCorrect = seterraTotal; seterraWrong = 0;
    endSeterra();
    return { medalj: localStorage.getItem('medalj-flagga-sydamerika'),
      land: localStorage.getItem('medalj-sydamerika'), hs: localStorage.getItem('medalj-huvudstad-sydamerika'),
      resa: localStorage.getItem('varldsresa'),
      utmana: document.getElementById('utmana-btn').style.display,
      diplom: document.getElementById('seterra-diplom').style.display,
      kaka: JSON.stringify(window.__kakor.filter(k => k[0] === 'quiz_klar').pop()),
      text: document.getElementById('seterra-final-detail').textContent,
      tavla: !document.getElementById('flaggtavla').hidden };
  })()`);
  ok('flaggtavla: egen medalj, ingen stämpel eller utmaning',
    slut.medalj === '100' && slut.land === null && slut.hs === null && slut.resa === null && slut.utmana === 'none'
    && slut.diplom !== 'none' && /13 av 13 flaggor/.test(slut.text) && /"fraga":"flagga"/.test(slut.kaka) && slut.tavla,
    JSON.stringify(slut).slice(0, 220));
  // Bildquiz + Flaggor: tavlan, egen lista, och en hittad flagga vänds till
  // Jonas minnesbild
  const bild = await fp.evaluate(`(() => {
    // firandet och namnrutan efter 100 %-rundan ligger över allt
    if (document.getElementById('celebration-overlay').classList.contains('active'))
      document.getElementById('celebration-close').click();
    nameModalOverlay.classList.remove('active');
    switchMode('bildquiz', true);
    const rutor = document.querySelectorAll('#flaggtavla .tavla-ruta');
    return { lage: flagglage, stad: stadslage, runda: stadRunda.size, key: HS_KEY, n: rutor.length,
      knapp: document.getElementById('stad-bilder-btn').style.display,
      tavla: !document.getElementById('flaggtavla').hidden, gid: seterraTarget.gid,
      harBild: !!flaggbildFor(seterraTarget) };
  })()`);
  if (!bild.harBild) {
    // ett land utan minnesbild (om ett sådant kommer till): ta en fråga som har
    await fp.evaluate(`(() => { const i = seterraQueue.findIndex(c => flaggbildFor(c));
      const k = seterraQueue.splice(i, 1)[0]; seterraQueue.unshift(seterraTarget); seterraQueue.push(k); nextSeterraTarget(); })()`);
  }
  const vandGid = await fp.evaluate('seterraTarget.gid');
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${vandGid}"]`);
  await fp.waitForFunction(`document.querySelector('#flaggtavla .tavla-ruta[data-gid="${vandGid}"]').classList.contains('vand-klar')`,
    null, { timeout: 10000 }).catch(() => {});
  // minnesbilden ritas ner till rutans storlek (en liten egen bild), och
  // efter vändningen är rutan platt igen (inget eget GPU-lager)
  const vand = await fp.evaluate(`(() => {
    const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="${vandGid}"]');
    const img = b.querySelector('img.tavla-minne');
    const kort = b.querySelector('.tavla-kort').getBoundingClientRect();
    return { vand: b.classList.contains('vand') && b.classList.contains('hittad'),
      src: !!img && img.dataset.bild === flaggbildSrc(flaggbildFor(aktivByGid.get(${vandGid}))) && img.src.startsWith('data:image/'),
      liten: !!img && img.naturalWidth > 0 && img.naturalWidth <= Math.ceil(kort.width * 2) + 1,
      platt: !b.classList.contains('minne') && getComputedStyle(b.querySelector('.tavla-kort')).transformStyle === 'flat'
        && getComputedStyle(b.querySelector('.tavla-flagga')).display === 'none',
      namn: b.querySelector('.tavla-namn').textContent === aktivByGid.get(${vandGid}).name };
  })()`);
  ok('flaggtavla: Bildquiz vänder hittade flaggor till minnesbilden',
    bild.lage && !bild.stad && bild.runda === 0 && bild.key === 'flagga-bild-glob-sydamerika-highscores' && bild.n === 13
    && bild.knapp === 'none' && bild.tavla && vand.vand && vand.src && vand.liten && vand.platt && vand.namn,
    JSON.stringify({ ...bild, ...vand }));
  // v101: Bildquiz — ett klick på den hittade flaggan vänder fram flaggan
  // (hel, inte blek) och ett till minnesbilden igen: samma lilla bild, som
  // bara ritas en gång. Inget räknas, frågan står kvar.
  await fp.evaluate(`document.querySelector('#flaggtavla .tavla-ruta[data-gid="${vandGid}"] .tavla-minne').__test = 1`);
  const bFore = await fp.evaluate(QUIZ_LAGE);
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${vandGid}"]`);
  await vantaVila(fp, vandGid, false);
  const bFlagga = await fp.evaluate(VAND_LAGE + `(${vandGid})`);
  const bFlaggaQ = await fp.evaluate(QUIZ_LAGE);
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${vandGid}"]`);
  await vantaVila(fp, vandGid, true);
  const bMinne = await fp.evaluate(VAND_LAGE + `(${vandGid})`);
  const bMinneQ = await fp.evaluate(QUIZ_LAGE);
  const sammaBild = await fp.evaluate(`document.querySelector('#flaggtavla .tavla-ruta[data-gid="${vandGid}"] .tavla-minne').__test === 1`);
  const vandNamn = await fp.evaluate(`aktivByGid.get(${vandGid}).name`);
  const bSamma = q => q.r === bFore.r && q.f === bFore.f && q.t === bFore.t && q.poang === bFore.poang && q.fb === bFore.fb
    && q.fram === bFore.fram && !q.lock;
  ok('flaggtavla: Bildquiz — en hittad flagga vänds till flaggan och tillbaka, utan att räknas',
    !bFlagga.vand && bFlagga.flaggaSyns && bFlagga.flaggaHel && !bFlagga.minneSyns && bFlagga.platt && bFlagga.minnen === 1
    && bFlagga.pressed === 'false' && bFlagga.label === vandNamn + ', hittad – visa minnesbilden' && bFlagga.ram && bFlagga.bock
    && bFlagga.namn === vandNamn && bMinne.vand && bMinne.klar && bMinne.minneSyns && !bMinne.flaggaSyns && bMinne.platt
    && bMinne.minnen === 1 && sammaBild && bMinne.pressed === 'true' && bMinne.label === vandNamn + ', hittad – visa flaggan'
    && bMinne.ram && bMinne.bock && bSamma(bFlaggaQ) && bSamma(bMinneQ) && bFore.t !== vandGid,
    JSON.stringify({ bFlagga, bMinne, sammaBild, bFore, bFlaggaQ }).slice(0, 400));
  // en ohittad flagga svarar som förut: rätt flagga räknas och vänds
  const nyGid = await fp.evaluate('seterraTarget.gid');
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${nyGid}"]`);
  await vantaVila(fp, nyGid, true);
  const nySvar = await fp.evaluate(`({ r: seterraCorrect, f: seterraWrong, nasta: !seterraTarget || seterraTarget.gid !== ${nyGid},
    hittad: document.querySelector('#flaggtavla .tavla-ruta[data-gid="${nyGid}"]').classList.contains('hittad') })`);
  const nyVand = await fp.evaluate(VAND_LAGE + `(${nyGid})`);
  ok('flaggtavla: en ohittad flagga svarar som förut (efter vändningarna)',
    nySvar.r === bFore.r + 1 && nySvar.f === bFore.f && nySvar.nasta && nySvar.hittad && nyVand.vand && nyVand.klar,
    JSON.stringify({ nySvar, nyVand: nyVand.klass }));
  // Spela igen bygger en ny tavla: alla rutor på flaggan, inga vända
  const omBygg = await fp.evaluate(`(() => {
    const fore = document.querySelector('#flaggtavla .tavla-ruta');
    document.getElementById('seterra-restart').click();
    const rutor = [...document.querySelectorAll('#flaggtavla .tavla-ruta')];
    return { ny: !rutor.includes(fore) && rutor.length === COUNTRIES.length, r: seterraCorrect,
      orord: rutor.every(b => !b.querySelector('.tavla-minne') && !b.hasAttribute('aria-pressed')
        && !/hittad|vandbar|vand|minne|flagga-igen/.test(b.className) && b.getAttribute('aria-label') === 'Flagga') };
  })()`);
  ok('flaggtavla: Spela igen börjar med alla flaggor ovända', omBygg.ny && omBygg.r === 0 && omBygg.orord, JSON.stringify(omBygg));
  // kompisutmaning: ingen växel och inget flaggläge i quizet, och Utforskas
  // växel har ingen Flaggor-knapp (även med Flaggor valt där)
  const utm = await fp.evaluate(`(() => {
    aktivUtmaning = { id: 'test', data: {}, namn: 'Test' };
    uppdateraHuvudstadslage();
    const r = { vis: document.getElementById('fraga-val').style.display, lage: flagglage, key: HS_KEY,
      tavla: document.getElementById('flaggtavla').hidden };
    villUtforska = 'flagga';          // som om Flaggor var valt i Utforska (inte sparat)
    switchMode('explore', true);
    r.utfFlagga = document.querySelector('#utforska-val [data-utforska="flagga"]').style.display;
    r.utfAktiv = document.querySelector('#utforska-val .fraga-btn.active').dataset.utforska;
    r.utf = utforskaFlaggor || !document.getElementById('flaggtavla').hidden;
    aktivUtmaning = null;
    villUtforska = 'land';
    switchMode('bildquiz', true);
    return r;
  })()`);
  ok('flaggtavla: inte i en kompisutmaning', utm.vis === 'none' && !utm.lage && utm.key === 'bild-glob-sydamerika-highscores'
    && utm.tavla && utm.utfFlagga === 'none' && utm.utfAktiv === 'land' && !utm.utf, JSON.stringify(utm));
  // Flaggor i quizet (sparat i 'quiz-fraga') ändrar inte Utforska: efter
  // omladdning öppnar Utforska på globen med Länder, som förut
  const laddaOm = async () => {
    await fp.reload({ waitUntil: 'domcontentloaded' });
    await fp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
      " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && COUNTRIES.length > 0 && !!map.getLayer('stad-mal')",
      null, { timeout: 30000 });
    await fp.waitForTimeout(300);
  };
  await laddaOm();
  const orord = await fp.evaluate(`({ quiz: localStorage.getItem('quiz-fraga'), utforska: localStorage.getItem('utforska-fraga'),
    val: villUtforska, lage: utforskaFlaggor, tavla: document.getElementById('flaggtavla').hidden,
    aktiv: document.querySelector('#utforska-val .fraga-btn.active').dataset.utforska,
    karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'), hint: headerHint.textContent })`);
  ok('flaggtavla: Flaggor i quizet ändrar inte Utforskas val', orord.quiz === 'flagga' && orord.utforska === null
    && orord.val === 'land' && !orord.lage && orord.tavla && orord.aktiv === 'land' && orord.karta === 'synlig'
    && orord.hint === 'Klicka på ett land', JSON.stringify(orord));
  // Flaggor i Utforskas växel: tavlan och inga stadscirklar; valet sparas
  // (och loggas) i 'utforska-fraga', quizens val står kvar
  await fp.evaluate(`(() => { window.__kakor = []; const kak = window.kakSpara;
    window.kakSpara = (n, p) => { window.__kakor.push([n, p]); kak?.(n, p); }; })()`);
  await fp.click('#utforska-val [data-utforska="flagga"]');
  await fp.waitForTimeout(300);
  const utfVal = await fp.evaluate(`({ sparat: localStorage.getItem('utforska-fraga'), quiz: localStorage.getItem('quiz-fraga'),
    lage: utforskaFlaggor, tavla: !document.getElementById('flaggtavla').hidden, stader: map.getFilter('stad-mal')[2][1].length,
    stadLage: utforskStadLage(), aktiv: document.querySelector('#utforska-val .fraga-btn.active').dataset.utforska,
    kaka: JSON.stringify(window.__kakor.find(k => k[0] === 'utforska_vald')) })`);
  ok('flaggtavla: Flaggor i Utforska visar tavlan och inga stadscirklar', utfVal.sparat === 'flagga' && utfVal.quiz === 'flagga'
    && utfVal.lage && utfVal.tavla && utfVal.stader === 0 && !utfVal.stadLage && utfVal.aktiv === 'flagga'
    && /"fraga":"flagga"/.test(utfVal.kaka), JSON.stringify(utfVal));
  // valet ligger kvar efter omladdning — och Utforska öppnar på tavlan
  await laddaOm();
  const utf = await fp.evaluate(`(async () => {
    await laddaFlaggbilder();
    const rutor = [...document.querySelectorAll('#flaggtavla .tavla-ruta')];
    const namn = rutor.map(b => b.querySelector('.tavla-namn').textContent);
    return { sparat: localStorage.getItem('utforska-fraga'), lage: utforskaFlaggor, quiz: flagglage,
      tavla: !document.getElementById('flaggtavla').hidden, stader: map.getFilter('stad-mal')[2][1].length,
      n: rutor.length, alfa: namn.join('|') === [...namn].sort((a, b) => a.localeCompare(b, 'sv')).join('|'),
      // v101: knappen säger att ett klick visar minnesbilden (och vänder flaggan)
      namnOk: rutor.every(b => b.getAttribute('aria-label') === b.querySelector('.tavla-namn').textContent + ' – visa minnesbilden'
        && b.getAttribute('aria-pressed') === 'false' && b.classList.contains('vandbar') && b.textContent.trim()),
      aktiv: document.querySelector('#utforska-val .fraga-btn.active').dataset.utforska,
      hint: headerHint.textContent, karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'),
      knappar: getComputedStyle(document.getElementById('explore-toggle-buttons')).display };
  })()`);
  ok("flaggtavla: 'utforska-fraga' = flagga ligger kvar efter omladdning", utf.sparat === 'flagga' && utf.lage && utf.tavla
    && utf.aktiv === 'flagga' && utf.stader === 0, JSON.stringify(utf));
  ok('flaggtavla: Utforska visar tavlan i bokstavsordning med namnen',
    utf.lage && !utf.quiz && utf.tavla && utf.n === 13 && utf.alfa && utf.namnOk && utf.aktiv === 'flagga'
    && utf.hint === 'Klicka på en flagga' && utf.karta === 'täckt' && utf.knappar === 'none', JSON.stringify(utf));
  const brGid = await fp.evaluate("COUNTRIES.find(c => c.namnSv === 'Brasilien').gid");
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${brGid}"]`);
  await fp.waitForTimeout(300);
  await vantaVila(fp, brGid, true);
  const uVand = await fp.evaluate(VAND_LAGE + `(${brGid})`);
  const kort = await fp.evaluate(`(() => {
    const r = document.getElementById('info-flagga');
    const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="${brGid}"]');
    const p = document.querySelector('#info-panel .info-panel-content').getBoundingClientRect();
    return { kort: infoCard.classList.contains('active') && document.getElementById('info-name').textContent.includes('Brasilien'),
      vis: r.style.display !== 'none' && r.offsetHeight > 0, flagga: !!r.querySelector('img.flagg-riktig[src*="assets/flaggor/br.svg"]'),
      // Flaggan direkt under namnet, och i bild utan att skrolla
      forst: document.getElementById('info-name').nextElementSibling === r && r.getBoundingClientRect().top < p.bottom - 200,
      minne: !!r.querySelector('img.flagg-minnesbild'), text: r.textContent.includes('BRASILIENS'),
      raknat: document.getElementById('explored-count').textContent, utforskad: utforskade.has(${brGid}),
      bock: b.classList.contains('utforskad') && b.classList.contains('aktiv'),
      stangHint: getComputedStyle(document.querySelector('#info-card .close-hint')).display };
  })()`);
  // v101: flera flaggor kan vara vända samtidigt (Chile också)
  const clGid = await fp.evaluate("COUNTRIES.find(c => c.namnSv === 'Chile').gid");
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${clGid}"]`);
  await vantaVila(fp, clGid, true);
  const tva = await fp.evaluate(`({ br: document.querySelector('#flaggtavla .tavla-ruta[data-gid="${brGid}"]').classList.contains('vand-klar'),
    cl: document.querySelector('#flaggtavla .tavla-ruta[data-gid="${clGid}"]').classList.contains('vand-klar'),
    raknat: document.getElementById('explored-count').textContent,
    kortCl: document.getElementById('info-name').textContent.includes('Chile') })`);
  // ett klick till på Brasilien döljer inget (kortet står kvar på landet)
  // men vänder tillbaka till flaggan, och räknas inte igen
  await fp.click(`#flaggtavla .tavla-ruta[data-gid="${brGid}"]`);
  await vantaVila(fp, brGid, false);
  const kvar = await fp.evaluate(`({ kort: infoCard.classList.contains('active'), raknat: document.getElementById('explored-count').textContent,
    avtackt: revealed.has(${brGid}), brKort: document.getElementById('info-name').textContent.includes('Brasilien'),
    clVand: document.querySelector('#flaggtavla .tavla-ruta[data-gid="${clGid}"]').classList.contains('vand-klar') })`);
  const uFlagga = await fp.evaluate(VAND_LAGE + `(${brGid})`);
  ok('flaggtavla: en flagga i Utforska öppnar landets kort och räknas som utforskad',
    kort.kort && kort.vis && kort.flagga && kort.forst && kort.minne && kort.text && kort.raknat === '1' && kort.utforskad && kort.bock
    && kort.stangHint === 'none' && kvar.kort && kvar.raknat === '2' && kvar.avtackt && kvar.brKort, JSON.stringify({ ...kort, kvar }));
  ok('flaggtavla: Utforska — klicket vänder flaggan till minnesbilden, nästa klick tillbaka, flera kan vara vända',
    uVand.vand && uVand.klar && uVand.minneSyns && uVand.minneData && !uVand.flaggaSyns && uVand.platt && uVand.minnen === 1
    && uVand.pressed === 'true' && uVand.label === 'Brasilien – visa flaggan' && uVand.namn === 'Brasilien'
    && tva.br && tva.cl && tva.raknat === '2' && tva.kortCl
    && !uFlagga.vand && !uFlagga.klar && uFlagga.flaggaSyns && !uFlagga.minneSyns && uFlagga.platt && uFlagga.minnen === 1
    && uFlagga.pressed === 'false' && uFlagga.label === 'Brasilien – visa minnesbilden' && kvar.clVand,
    JSON.stringify({ uVand, tva, uFlagga: uFlagga.klass, kvar }).slice(0, 400));
  // Länder i Utforska: tillbaka till globen, landet är avtäckt där och
  // räknaren står kvar (Länder och Flaggor upptäcker samma länder); landets
  // kort på globen har också Flaggan
  await fp.click('#utforska-val [data-utforska="land"]');
  const land = await fp.evaluate(`(async () => {
    const r = { tavla: document.getElementById('flaggtavla').hidden, karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'),
      knappar: getComputedStyle(document.getElementById('explore-toggle-buttons')).display,
      sparat: localStorage.getItem('utforska-fraga'), quiz: localStorage.getItem('quiz-fraga'), lage: utforskaFlaggor, raknat: document.getElementById('explored-count').textContent,
      avtackt: revealed.has(${brGid}) && !landState(${brGid}).tackt, hint: headerHint.textContent,
      platshallare: document.querySelector('#info-default p').textContent,
      // kartan är nåbar igen och har fått det som hände under tavlan
      inert: document.getElementById('spel-map').inert || kartaTackt,
      synkad: map.getFeatureState({ source: 'regioner', id: ${brGid} }).tackt === false,
      flaggRutaHemma: !!document.getElementById('info-flagga').closest('.info-side'),
      // tavlan gick: Chile är vänd tillbaka till flaggan när den kommer igen
      ovanda: [...document.querySelectorAll('#flaggtavla .tavla-ruta')].every(b => !/(^| )(vand|vand-klar|minne)( |$)/.test(b.className)
        && b.getAttribute('aria-pressed') !== 'true') };
    const ar = COUNTRIES.find(c => c.namnSv === 'Argentina');
    exploreClick(ar, null);
    r.kortFlagga = document.getElementById('info-flagga').style.display !== 'none'
      && !!document.querySelector('#info-flagga img.flagg-riktig[src*="assets/flaggor/ar.svg"]');
    return r;
  })()`);
  ok('flaggtavla: Länder i Utforska ger tillbaka globen (och Utforskas vända flaggor vänds tillbaka)',
    land.tavla && land.karta === 'synlig' && land.knappar !== 'none' && land.sparat === 'land' && land.quiz === 'flagga' && !land.lage
    && land.raknat === '2' && land.avtackt && land.ovanda && land.hint === 'Klicka på ett land' && /på globen/.test(land.platshallare)
    && land.kortFlagga && !land.inert && land.synkad && land.flaggRutaHemma, JSON.stringify(land));
  // Flaggor → Huvudstäder: tavlan försvinner helt (globen är nåbar, inga
  // kvarglömda täcken) och städerna är vita cirklar — ett nytt pass, som i v99
  await fp.click('#utforska-val [data-utforska="flagga"]');
  await fp.waitForTimeout(200);
  await fp.click('#utforska-val [data-utforska="huvudstad"]');
  await fp.waitForTimeout(300);
  const stad = await fp.evaluate(`({ tavla: document.getElementById('flaggtavla').hidden,
    tackt: kartaTackt || document.getElementById('map-panel').classList.contains('tavla-pa') || document.getElementById('spel-map').inert,
    karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'), lage: utforskStadLage(), utf: utforskaFlaggor,
    mal: map.getFilter('stad-mal')[2][1].length, prickar: map.getLayoutProperty('prickar', 'visibility'),
    sparat: localStorage.getItem('utforska-fraga'), raknat: document.getElementById('explored-count').textContent,
    avtackt: revealed.size, aktiv: document.querySelector('#utforska-val .fraga-btn.active').dataset.utforska,
    hint: headerHint.textContent, knappar: getComputedStyle(document.getElementById('explore-toggle-buttons')).display })`);
  ok('flaggtavla: Huvudstäder efter Flaggor visar stadscirklarna och ingen tavla', stad.tavla && !stad.tackt
    && stad.karta === 'synlig' && stad.lage && !stad.utf && stad.mal === 13 && stad.prickar === 'none' && stad.sparat === 'huvudstad'
    && stad.raknat === '0' && stad.avtackt === 0 && stad.aktiv === 'huvudstad' && /vit cirkel/.test(stad.hint)
    && stad.knappar !== 'none', JSON.stringify(stad));
  // Huvudstäder → Flaggor mitt i en ✨-blinkning med en upptäckt stad: allt
  // det städas bort innan tavlan kommer (som v99:s byte Länder/Huvudstäder)
  const stadad = await fp.evaluate(`(async () => {
    const c = COUNTRIES.find(x => x.namnSv === 'Bolivia');
    exploreClick(c, null);
    await new Promise(r => setTimeout(r, 200));     // huvudstadDirty väntar en bildruta
    // (v102: en upptäckt stad har en vit namnruta, stad-etikett)
    const fore = revealed.has(c.gid) && map.getFilter('stad-etikett')[2][1].includes(c.gid);
    document.getElementById('blink-kvar-btn').click();
    await new Promise(r => setTimeout(r, 300));
    const blinkar = blinkKvarTimer !== null;
    document.querySelector('#utforska-val [data-utforska="flagga"]').click();
    await new Promise(r => setTimeout(r, 300));
    return { fore, blinkar, timer: blinkKvarTimer === null, avtackt: revealed.size, utforskade: utforskade.size,
      raknat: document.getElementById('explored-count').textContent, kort: infoCard.classList.contains('active'),
      tavla: !document.getElementById('flaggtavla').hidden, mal: map.getFilter('stad-mal')[2][1].length,
      etikett: map.getFilter('stad-etikett')[2][1].length, rad: getComputedStyle(document.getElementById('utforsk-bild-rad')).display,
      tips: COUNTRIES.filter(x => (map.getFeatureState({ source: 'huvudstader', id: x.gid }) || {}).tips).length,
      gula: COUNTRIES.filter(x => landState(x.gid).tips).length, hint: headerHint.textContent };
  })()`);
  ok('flaggtavla: Flaggor efter Huvudstäder städar städernas läge', stadad.fore && stadad.blinkar && stadad.timer
    && stadad.avtackt === 0 && stadad.utforskade === 0 && stadad.raknat === '0' && !stadad.kort && stadad.tavla
    && stadad.mal === 0 && stadad.etikett === 0 && stadad.rad === 'none' && stadad.tips === 0 && stadad.gula === 0
    && stadad.hint === 'Klicka på en flagga', JSON.stringify(stadad));
  // och tillbaka till Länder: globen exakt som i Länder-läget
  await fp.click('#utforska-val [data-utforska="land"]');
  await fp.waitForTimeout(300);
  const landIgen = await fp.evaluate(`({ tavla: document.getElementById('flaggtavla').hidden, karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'),
    tackt: kartaTackt || document.getElementById('spel-map').inert, lage: utforskStadLage() || utforskaFlaggor,
    mal: map.getFilter('stad-mal')[2][1].length, prickar: map.getLayoutProperty('prickar', 'visibility'),
    sparat: localStorage.getItem('utforska-fraga'), ord: document.getElementById('utforsk-ord').textContent,
    stang: document.getElementById('stang-ord').textContent, hint: headerHint.textContent,
    tackta: COUNTRIES.every(c => landState(c.gid).tackt && map.getFeatureState({ source: 'regioner', id: c.gid }).tackt) })`);
  ok('flaggtavla: Länder efter Huvudstäder och Flaggor ger globen som förut', landIgen.tavla && landIgen.karta === 'synlig'
    && !landIgen.tackt && !landIgen.lage && landIgen.mal === 0 && landIgen.prickar === 'visible' && landIgen.sparat === 'land'
    && landIgen.ord === 'länder' && landIgen.stang === 'landet' && landIgen.hint === 'Klicka på ett land' && landIgen.tackta,
    JSON.stringify(landIgen));
  // quizen: Utforskas Länder rörde inte quizens val (quizet öppnar på
  // tavlan), och quizens egen Länder-knapp ger tillbaka globen — som förut
  const quizLand = await fp.evaluate(`(() => {
    switchMode('seterra', true);
    const fore = flagglage && !document.getElementById('flaggtavla').hidden;
    document.querySelector('#fraga-val [data-fraga="land"]').click();
    return { fore, sparat: localStorage.getItem('quiz-fraga'), utforska: localStorage.getItem('utforska-fraga'),
      key: HS_KEY, lage: flagglage, tavla: document.getElementById('flaggtavla').hidden,
      karta: (getComputedStyle(document.getElementById('map-panel'), '::after').content === 'none' ? 'synlig' : 'täckt'),
      fraga: document.getElementById('seterra-target-name').textContent === seterraTarget.name,
      etikett: cursorLabel.textContent === seterraTarget.name && !cursorLabel.classList.contains('tavla-etikett'),
      hitta: document.getElementById('hitta-ord').textContent, iQuiz: !!document.getElementById('fraga-val').closest('#seterra-ui') };
  })()`);
  ok('flaggtavla: Länder i quizet ger tillbaka globen', quizLand.fore && quizLand.sparat === 'land' && quizLand.utforska === 'land'
    && quizLand.key === 'glob-sydamerika-highscores' && !quizLand.lage
    && quizLand.tavla && quizLand.karta === 'synlig' && quizLand.fraga && quizLand.etikett && quizLand.hitta === 'Hitta detta land:'
    && quizLand.iQuiz, JSON.stringify(quizLand));
  // och ett riktigt klick på globen räknas som förut (Brasilien mitt i bild)
  const pt = await fp.evaluate(`(async () => {
    const br = COUNTRIES.find(c => c.namnSv === 'Brasilien');
    // (var frågan redan Brasilien kom den annars tillbaka direkt efter
    // svaret: en på tretton körningar föll testet så)
    seterraQueue = seterraQueue.filter(c => c !== br);
    if (seterraTarget !== br) seterraQueue.push(seterraTarget);
    seterraQueue.push(br); nextSeterraTarget();
    map.jumpTo({ center: [-51, -10], zoom: 3 });
    await new Promise(res => { map.once('idle', res); setTimeout(res, 8000); });
    const p = map.project([-51, -10]), r = map.getCanvas().getBoundingClientRect();
    return { x: r.left + p.x, y: r.top + p.y, ratt: seterraCorrect, gid: br.gid };
  })()`);
  await fp.mouse.move(pt.x - 30, pt.y - 20);
  await fp.mouse.click(pt.x, pt.y);
  await fp.waitForTimeout(300);
  const kartKlick = await fp.evaluate(`({ ratt: seterraCorrect, nasta: seterraTarget && seterraTarget.gid !== ${pt.gid} })`);
  ok('flaggtavla: efter Flaggor svarar ett klick på globen som förut', kartKlick.ratt === pt.ratt + 1 && kartKlick.nasta,
    JSON.stringify({ pt, kartKlick }));
  const lagerEfter = await fp.evaluate("map.getStyle().layers.length + '/' + Object.keys(map.getStyle().sources).length");
  ok('flaggtavla: inga nya kartlager eller källor', lagerFore === lagerEfter, lagerFore + ' → ' + lagerEfter);
  const tur = await fp.evaluate("SPEL_TOUR.map(s => s.text).find(t => /Flaggor/.test(t)) || ''");
  ok('flaggtavla: rundturen beskriver tavlan', /tavla/.test(tur) && /rätt flagga/.test(tur), tur.slice(0, 120));
  // Flaggor-steget pekar på samma knapp som Huvudstäder-steget (Klassiskt
  // Quiz): texten handlar om quizen, inte om Utforskas Flaggor-knapp
  const turEl = await fp.evaluate(`(() => {
    const steg = t => SPEL_TOUR.find(s => s.text && t.test(s.text));
    const hs = steg(/välja Huvudstäder/), fl = steg(/välj Flaggor/);
    const quiz = document.querySelector('.mode-btn[data-mode="seterra"]');
    return { hs: hs.el() === quiz, fl: fl.el() === quiz };
  })()`);
  ok('flaggtavla: rundturens Flaggor-steg pekar på Klassiskt Quiz som Huvudstäder-steget', turEl.hs && turEl.fl, JSON.stringify(turEl));
  ok('flaggtavla: inga JS-fel', fFel.filter(e => !/firebase/i.test(e)).length === 0, fFel.join(' | ').slice(0, 160));
  await fp.close();
  // v117: vippan "Hittade flaggor längst ner" i tavlans statusrad (av från
  // början, sparas): på flyttas varje hittad flagga längst ner (efter en
  // stund på sin plats), efter de som hittats före den, och de kvarvarande
  // står kvar i blandningens ordning. På/av mitt i rundan ordnar om tavlan
  // direkt. Ett dubbelklick på rätt flagga blir inget fel på grannen som
  // glider in, och tangentbordet tappar inte platsen.
  {
    const sp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
    const sFel = [];
    sp.on('pageerror', e => sFel.push(String(e)));
    await sp.addInitScript(INIT_LS);
    await sp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
    await sp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && typeof switchMode === 'function' && COUNTRIES.length > 0",
      null, { timeout: 30000 });
    await sp.evaluate("switchMode('seterra', true); document.querySelector('#fraga-val [data-fraga=\"flagga\"]').click()");
    await sp.waitForFunction("seterraTarget && document.querySelectorAll('#flaggtavla .tavla-rutnat .tavla-ruta').length === COUNTRIES.length",
      null, { timeout: 15000 });
    const ORDN = "[...document.querySelectorAll('#flaggtavla .tavla-rutnat .tavla-ruta')].map(b => +b.dataset.gid)";
    const svara = async () => {
      const gid = await sp.evaluate('seterraTarget.gid');
      await sp.click(`#flaggtavla .tavla-rutnat .tavla-ruta[data-gid="${gid}"]`);
      await sp.waitForTimeout(150);
      return gid;
    };
    const vanta = () => sp.waitForFunction("!document.querySelector('#flaggtavla .tavla-spoke')", null, { timeout: 5000 }).then(() => sp.waitForTimeout(400));
    const dubbel = async () => {
      const gid = await sp.evaluate('seterraTarget.gid');
      const r = await sp.evaluate(`(() => { const r = document.querySelector('#flaggtavla .tavla-rutnat .tavla-ruta[data-gid="${gid}"] .tavla-kort').getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await sp.mouse.click(r.x, r.y);
      await sp.waitForTimeout(250);
      await sp.mouse.click(r.x, r.y);           // andra klicket i ett dubbelklick
      await sp.waitForTimeout(500);
      await sp.mouse.click(r.x, r.y);           // ett klick till när grannen just glidit in
      return gid;
    };
    const k0 = await sp.evaluate(`(() => { const b = document.querySelector('#flaggtavla .ts-sist');
      return { finns: !!b && !!b.closest('.tavla-status'), roll: b && b.getAttribute('role'), pa: b && b.getAttribute('aria-checked'),
        namn: b && b.textContent, utanEtikett: !!b && !b.hasAttribute('aria-label'), syns: !!b && b.offsetWidth > 0,
        sparat: localStorage.getItem('flaggtavla-hittade-sist') }; })()`);
    const fore = await sp.evaluate(ORDN);
    const a1 = await svara();
    const avOrdn = await sp.evaluate(ORDN);
    await sp.click('#flaggtavla .ts-sist');
    await sp.waitForTimeout(500);
    const paOrdn = await sp.evaluate(ORDN);
    const kPa = await sp.evaluate("({ pa: document.querySelector('#flaggtavla .ts-sist').getAttribute('aria-checked'), sparat: localStorage.getItem('flaggtavla-hittade-sist') })");
    await vanta();
    const a2 = await svara();
    await sp.waitForTimeout(250);              // ~400 ms: står kvar på sin plats
    const kvarStund = await sp.evaluate(`${ORDN}.pop() !== ${a2}`);
    await sp.waitForTimeout(350);              // ~750 ms: flyttad, kopian bleknar
    const spoke = await sp.evaluate("[...document.querySelectorAll('#flaggtavla .tavla-spoke')].map(k => ({ gid: k.dataset.gid || null, dold: k.getAttribute('aria-hidden'), inert: k.inert, klick: getComputedStyle(k).pointerEvents }))");
    await vanta();
    const fel0 = await sp.evaluate('seterraWrong');
    const a3 = await dubbel();
    await vanta();
    const fel1 = await sp.evaluate('seterraWrong');
    const tre = await sp.evaluate(ORDN);
    const kvar = g => fore.filter(x => !g.includes(x));
    // tangentbordet: Enter på rätt flagga, fokus till flaggan som tar dess plats
    const tg = await sp.evaluate(`(() => { const b = document.querySelector('#flaggtavla .tavla-rutnat .tavla-ruta[data-gid="' + seterraTarget.gid + '"]');
      let n = b.nextElementSibling; while (n && n.classList.contains('hittad')) n = n.nextElementSibling; b.focus();
      return { gid: +b.dataset.gid, nasta: n ? +n.dataset.gid : null }; })()`);
    await sp.keyboard.press('Enter');
    await sp.waitForTimeout(250);
    await sp.keyboard.press('Enter');         // dubbeltryck: den hittade står kvar
    await sp.waitForTimeout(550);
    await sp.keyboard.press('Enter');         // strax efter flytten: inget svar på grannen
    await vanta();
    const felT = await sp.evaluate('seterraWrong');
    const tgEfter = await sp.evaluate(`({ fokus: document.activeElement && +document.activeElement.dataset.gid, sist: ${ORDN}.pop(),
      inga: document.querySelectorAll('#flaggtavla .tavla-spoke').length })`);
    // av igen: tillbaka till blandningen
    await sp.click('#flaggtavla .ts-sist');
    await sp.waitForTimeout(500);
    const avIgen = await sp.evaluate(ORDN);
    ok('flaggtavla: vippan Hittade flaggor längst ner står i statusraden, av från början',
      k0.finns && k0.roll === 'switch' && k0.pa === 'false' && k0.namn === 'Hittade flaggor längst ner' && k0.utanEtikett && k0.syns && k0.sparat === null,
      JSON.stringify(k0));
    ok('flaggtavla: av: en hittad flagga står kvar på sin plats', JSON.stringify(avOrdn) === JSON.stringify(fore), '');
    ok('flaggtavla: på (mitt i rundan): de hittade sist, de andra i blandningens ordning, sparas',
      kPa.pa === 'true' && kPa.sparat === '1' && paOrdn[paOrdn.length - 1] === a1
      && JSON.stringify(paOrdn.slice(0, -1)) === JSON.stringify(kvar([a1])), JSON.stringify({ kPa, a1, sist: paOrdn.slice(-2) }));
    ok('flaggtavla: på: den hittade står kvar en stund och hamnar sedan sist, efter de som hittats före den',
      kvarStund && JSON.stringify(tre.slice(-3)) === JSON.stringify([a1, a2, a3]) && JSON.stringify(tre.slice(0, -3)) === JSON.stringify(kvar([a1, a2, a3])),
      JSON.stringify({ sist: tre.slice(-3), vantat: [a1, a2, a3] }));
    ok('flaggtavla: den hittade bleknar bort där den stod (en kopia utan gid och klick)',
      spoke.length === 1 && spoke[0].gid === null && spoke[0].dold === 'true' && spoke[0].inert && spoke[0].klick === 'none' && tgEfter.inga === 0,
      JSON.stringify({ spoke, efter: tgEfter.inga }));
    ok('flaggtavla: på: ett dubbelklick på rätt flagga blir inget fel på grannen som glider in', fel1 === fel0,
      JSON.stringify({ fel0, fel1 }));
    ok('flaggtavla: tangentbordet: fokus till flaggan som tar den hittades plats, och dubbla Enter blir inget fel',
      tg.nasta !== null && tgEfter.fokus === tg.nasta && tgEfter.sist === tg.gid && felT === fel1, JSON.stringify({ tg, tgEfter, felT, fel1 }));
    ok('flaggtavla: av igen: tillbaka till blandningens ordning', JSON.stringify(avIgen) === JSON.stringify(fore), '');
    // Utforska har ingen statusrad och ingen vippa; vippan minns sitt läge
    await sp.click('#flaggtavla .ts-sist');
    await sp.reload({ waitUntil: 'domcontentloaded' });
    await sp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && COUNTRIES.length > 0", null, { timeout: 30000 });
    const kLadd = await sp.evaluate("document.querySelector('#flaggtavla .ts-sist').getAttribute('aria-checked')");
    await sp.evaluate("switchMode('explore', true); document.querySelector('#utforska-val [data-utforska=\"flagga\"]').click()");
    await sp.waitForTimeout(400);
    const utf = await sp.evaluate("({ tavla: !document.getElementById('flaggtavla').hidden, vippa: document.querySelector('#flaggtavla .ts-sist').offsetWidth })");
    ok('flaggtavla: vippan minns sitt läge, och Utforska visar den inte', kLadd === 'true' && utf.tavla && utf.vippa === 0,
      JSON.stringify({ kLadd, utf }));
    ok('flaggtavla: Hittade flaggor längst ner utan JS-fel', sFel.filter(e => !/firebase/i.test(e)).length === 0, sFel.join(' | ').slice(0, 160));
    await sp.close();
  }
  // Hela världen: på väg ut ur en flaggregion (←) och in i världsvalet syns
  // ingen gammal tavla och ingen växel; världsrundan får sin egen tavla.
  // Tvillingflaggan på tavlan räknas inte som fel. Kartans utforska-tooltip
  // ligger inte kvar över tavlan.
  const wp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const wFel = [];
  wp.on('pageerror', e => wFel.push(String(e)));
  await wp.addInitScript(INIT_LS + "; localStorage.setItem('quiz-fraga','flagga'); localStorage.setItem('utforska-fraga','flagga')");
  await wp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await wp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && COUNTRIES.length > 0", null, { timeout: 30000 });
  await wp.waitForTimeout(300);
  const tip = await wp.evaluate(`(() => {
    const fore = !document.getElementById('flaggtavla').hidden;
    document.querySelector('#utforska-val [data-utforska="land"]').click();
    exploreClick(COUNTRIES[0], { clientX: 300, clientY: 300 });
    const tt = cursorLabel.style.display === 'block' && cursorLabel.classList.contains('explore-tooltip');
    document.querySelector('#utforska-val [data-utforska="flagga"]').click();
    return { fore, tt, efter: cursorLabel.style.display === 'none' && !cursorLabel.classList.contains('explore-tooltip') };
  })()`);
  ok('flaggtavla: kartans tooltip ligger inte kvar över tavlan', tip.fore && tip.tt && tip.efter, JSON.stringify(tip));
  await wp.click('#back-btn');
  await wp.waitForTimeout(600);
  await wp.evaluate("gaTillRegion('world')");
  await wp.waitForTimeout(1200);
  const val0 = await wp.evaluate(`({ tavla: document.getElementById('flaggtavla').hidden,
    tackt: document.getElementById('map-panel').classList.contains('tavla-pa') || kartaTackt || document.getElementById('spel-map').inert,
    vx: document.getElementById('utforska-val').style.display, fv: document.getElementById('fraga-val').style.display,
    utf: utforskaFlaggor, slug: aktivSlug,
    overlay: document.getElementById('world-setup-overlay').classList.contains('active'), hint: headerHint.textContent })`);
  ok('flaggtavla: världsvalet efter en flaggregion visar globen, ingen tavla',
    val0.tavla && !val0.tackt && val0.vx === 'none' && val0.fv === 'none' && !val0.utf && !val0.slug && val0.overlay && val0.hint === 'Klicka på ett land',
    JSON.stringify(val0));
  await wp.click('#world-start-btn');
  await wp.waitForFunction("aktivSlug === 'world' && flagglage && document.querySelectorAll('#flaggtavla .tavla-ruta').length === COUNTRIES.length",
    null, { timeout: 30000 }).catch(() => {});
  const varld = await wp.evaluate("({ lage: flagglage, n: document.querySelectorAll('#flaggtavla .tavla-ruta').length, total: COUNTRIES.length, key: HS_KEY })");
  ok('flaggtavla: världsrundan får sin tavla', varld.lage && varld.n === varld.total && varld.n > 0 && /^flagga-/.test(varld.key),
    JSON.stringify(varld));
  // en världsrunda med tvillingarna: frågan Monaco, klick på Indonesiens flagga
  const tv = await wp.evaluate(`(async () => {
    const lista = [];
    for (const slug of WORLD_SLUGS) lista.push(...buildCountries(slug, await loadRegionConfig(slug)));
    const ids = ['Indonesien', 'Monaco', 'Tchad', 'Rumänien', 'Sverige', 'Kenya'].map(n => lista.find(c => c.namnSv === n).gid);
    await startWorld(ids.length, ids);
    const mon = COUNTRIES.find(c => c.namnSv === 'Monaco');
    seterraQueue = seterraQueue.filter(c => c !== mon); seterraQueue.push(seterraTarget); seterraQueue.push(mon); nextSeterraTarget();
    return { n: document.querySelectorAll('#flaggtavla .tavla-ruta').length, t: seterraTarget.namnSv,
      ind: COUNTRIES.find(c => c.namnSv === 'Indonesien').gid };
  })()`);
  await wp.click(`#flaggtavla .tavla-ruta[data-gid="${tv.ind}"]`);
  const tv2 = await wp.evaluate(`({ fel: seterraWrong, t: seterraTarget.namnSv,
    orange: document.querySelector('#flaggtavla .tavla-ruta[data-gid="${tv.ind}"]').classList.contains('tvilling'),
    text: seterraFeedback.textContent })`);
  ok('flaggtavla: tvillingflaggan på tavlan räknas inte som fel', tv.n === 6 && tv.t === 'Monaco' && tv2.fel === 0
    && tv2.t === 'Monaco' && tv2.orange && tv2.text.includes('Det där var Indonesiens flagga – nästan likadan som Monacos!'),
    JSON.stringify({ tv, tv2 }));
  ok('flaggtavla: inga JS-fel i världsrundan', wFel.filter(e => !/firebase/i.test(e)).length === 0, wFel.join(' | ').slice(0, 160));
  await wp.close();
  // Europa: England, Skottland och Wales har fått Jonas minnesbilder —
  // ledtråden och rätt svar visar Englands, och landets kort har Flaggan.
  // Utforskas växel har alla tre valen även här.
  const ep = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await ep.addInitScript(INIT_LS + "; localStorage.setItem('quiz-fraga','flagga')");
  await ep.goto(BASE + '/glob.html?region=europa', { waitUntil: 'domcontentloaded' });
  await ep.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('europa') && COUNTRIES.length > 40", null, { timeout: 40000 });
  const eu = await ep.evaluate(`(async () => {
    document.getElementById('del-overlay')?.classList.remove('active');
    const synliga = sel => [...document.querySelectorAll(sel)].filter(b => b.style.display !== 'none').map(b => b.textContent).join('|');
    const utfKnappar = synliga('#utforska-val .fraga-btn');
    switchMode('seterra', true);
    await laddaFlaggbilder();
    const knappar = synliga('#fraga-val .fraga-btn');
    const tavla = document.getElementById('flaggtavla');
    const eng = COUNTRIES.find(c => c.namnSv === 'England');
    seterraQueue = seterraQueue.filter(c => c !== eng); seterraQueue.push(eng); nextSeterraTarget();
    const hint = document.getElementById('seterra-hint');
    const engBild = 'img.flagg-minnesbild[src^="assets/flaggbilder/england.webp"]';
    const r = { utfKnappar, knappar, key: HS_KEY, lage: flagglage, n: tavla.querySelectorAll('.tavla-ruta').length, total: COUNTRIES.length,
      // alla flaggor ryms på datorn: man ska se hela tavlan på en gång
      ryms: tavla.scrollHeight <= tavla.clientHeight + 1,
      knapp: seterraHintBtn.style.display !== 'none', ni: (FLAGGBILD.get('Nordirland') || {}).bild,
      skWa: ['Skottland', 'Wales'].every(n => new RegExp('flaggbilder/' + n.toLowerCase() + '\\.webp')
        .test(flaggMinneHtml(COUNTRIES.find(c => c.namnSv === n), true))) };
    seterraHintBtn.click();
    r.hint = hint.style.display !== 'none' && !!hint.querySelector(engBild) && hint.textContent.includes(FLAGGBILD.get('England').text);
    tavla.querySelector('.tavla-ruta[data-gid="' + eng.gid + '"]').click();
    r.ratt = !!seterraFeedback.querySelector(engBild)
      && !!seterraFeedback.querySelector('.fb-flagg-titel img.fb-flagga[src="assets/flaggor/gbeng.svg"]');
    r.tre = document.querySelector('#seterra-ui .info-header').classList.contains('tre-val');
    switchMode('explore', true);
    exploreClick(eng, null);
    const ruta = document.getElementById('info-flagga');
    r.kort = ruta.style.display !== 'none' && !!ruta.querySelector(engBild)
      && !!ruta.querySelector('img.flagg-riktig[src="assets/flaggor/gbeng.svg"]');
    return r;
  })()`);
  ok('flaggtavla: Europa ryms på datorn, England har sin minnesbild',
    eu.knappar === 'Länder|Huvudstäder|Flaggor' && eu.utfKnappar === 'Länder|Huvudstäder|Flaggor' && eu.lage
    && eu.key === 'flagga-glob-europa-highscores' && eu.n === eu.total && eu.ryms && eu.knapp && eu.hint && eu.ratt && eu.skWa
    && eu.tre && eu.kort && /storbritannien\.webp$/.test(eu.ni || ''), JSON.stringify(eu));
  // Bildquiz: svaret skrollar panelen, men rubrikraden (Klassiskt Quiz och
  // växeln) står hel eller är helt bortskrollad, aldrig halvt kapad — och
  // svaret syns helt under den fästa frågan
  const rubrikSkroll = await ep.evaluate(`(async () => {
    switchMode('bildquiz', true);
    const vila = ms => new Promise(r => setTimeout(r, ms));
    const rulla = document.querySelector('#seterra-ui').closest('.info-panel-content');
    const hdr = document.querySelector('#seterra-ui > .info-header');
    const mal = document.querySelector('#seterra-game .seterra-target');
    const lagen = [];
    const mat = () => {
      const p = rulla.getBoundingClientRect(), fb = seterraFeedback.getBoundingClientRect();
      const kant = hdr.getBoundingClientRect().bottom - p.top + rulla.scrollTop;
      const s = rulla.scrollTop, max = rulla.scrollHeight - rulla.clientHeight;
      lagen.push({ s: Math.round(s), kant: Math.round(kant), max,
        hel: s < 1 || s >= kant - 1 || max < kant,
        svar: fb.top >= mal.getBoundingClientRect().bottom - 1 && fb.bottom <= p.bottom + 1 });
    };
    // den mjuka skrollningen kan gå långsamt på en upptagen dator: mät
    // först när scrollTop stått still två bildrutor i rad (högst 2 s till)
    const bildruta = () => new Promise(r => requestAnimationFrame(() => r()));
    const stilla = async () => {
      const slut = performance.now() + 2000;
      let fore = rulla.scrollTop, lika = 0;
      while (lika < 2 && performance.now() < slut) {
        await bildruta();
        lika = rulla.scrollTop === fore ? lika + 1 : 0;
        fore = rulla.scrollTop;
      }
    };
    for (let i = 0; i < 6; i++) {
      document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + seterraTarget.gid + '"]').click();
      await vila(900);
      await stilla();
      mat();
    }
    return lagen;
  })()`);
  ok('flaggtavla: svaret kapar aldrig quizens rubrikrad (dator)',
    rubrikSkroll.every(l => l.hel && l.svar) && rubrikSkroll.some(l => l.s > 0), JSON.stringify(rubrikSkroll));
  await ep.close();
  // USA: ingen växel och inga flagglistor, även med Flaggor valt — och
  // flaggorna hämtas inte ens när man klickar på en delstat
  const up = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const usaUrl = [];
  up.on('request', r => usaUrl.push(r.url()));
  await up.addInitScript(INIT_LS + "; localStorage.setItem('quiz-fraga','flagga'); localStorage.setItem('utforska-fraga','flagga')");
  await up.goto(BASE + '/glob.html?region=usa', { waitUntil: 'domcontentloaded' });
  await up.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('usa') && COUNTRIES.length >= 50",
    null, { timeout: 60000 });
  const usa = await up.evaluate(`(async () => {
    const r = { utfVis: document.getElementById('utforska-val').style.display, utf: utforskaFlaggor,
      utfTavla: document.getElementById('flaggtavla').hidden };
    switchMode('seterra', true);
    Object.assign(r, { vis: document.getElementById('fraga-val').style.display, lage: flagglage, key: HS_KEY,
      fraga: document.getElementById('seterra-target-name').textContent === seterraTarget.name,
      tre: document.querySelector('#seterra-ui .info-header').classList.contains('tre-val'),
      tavla: document.getElementById('flaggtavla').hidden });
    switchMode('explore', true);
    exploreClick(COUNTRIES[0], null);
    await new Promise(res => setTimeout(res, 300));
    r.kort = document.getElementById('info-flagga').style.display;
    return r;
  })()`);
  ok('flaggtavla: usa har ingen växel och ingen tavla', usa.vis === 'none' && usa.utfVis === 'none' && !usa.lage && !usa.utf
    && usa.utfTavla && usa.tavla && usa.key === 'glob-usa-highscores' && usa.fraga && !usa.tre
    && usa.kort === 'none' && !usaUrl.some(u => /flaggbilder|assets\/flaggor\//.test(u)), JSON.stringify(usa));
  await up.close();
  // engelska sajten: inget Flaggor-val, ingen tavla och ingen flaggbilder.json
  const en = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const enUrl = [];
  en.on('request', r => enUrl.push(r.url()));
  await en.addInitScript(INIT_LS + "; localStorage.setItem('quiz-fraga','flagga'); localStorage.setItem('utforska-fraga','flagga')");
  await en.goto(BASE + '/glob.html?lang=en', { waitUntil: 'domcontentloaded' });
  await en.waitForFunction("typeof aktivSlug !== 'undefined' && aktivSlug === 'usa' && COUNTRIES.length > 0",
    null, { timeout: 60000 });
  const eng = await en.evaluate(`(() => {
    const r0 = { utfVis: document.getElementById('utforska-val').style.display, utfTavla: !document.getElementById('flaggtavla') && window.flaggtavla === null };
    switchMode('seterra', true);
    const h = document.querySelector('#seterra-ui .info-header');
    const r = { ...r0, lang: SPRAK.lang, vis: document.getElementById('fraga-val').style.display, lage: flagglage,
      key: HS_KEY, tavla: !document.getElementById('flaggtavla'),
      // rubriken som förut: ingen tre-val-klass, samma storlek som utforska-panelens
      tre: h.classList.contains('tre-val'), h2: getComputedStyle(h.querySelector('h2')).fontSize,
      pad: getComputedStyle(h).paddingLeft };
    switchMode('explore', true);
    exploreClick(COUNTRIES[0], null);
    r.kort = document.getElementById('info-flagga').style.display;
    r.utfLage = utforskaFlaggor;
    return r;
  })()`);
  ok('flaggtavla: engelska sajten har inget Flaggor-val', eng.lang === 'en' && eng.vis === 'none' && eng.utfVis === 'none'
    && !eng.lage && !eng.utfLage && eng.tavla && eng.utfTavla
    && !eng.key.includes('flagga') && eng.kort === 'none' && !enUrl.some(u => /flaggbilder|assets\/flaggor\//.test(u))
    && !eng.tre && eng.h2 === '16px' && eng.pad === '24px',
    JSON.stringify(eng));
  await en.close();
  // startsidan på mobilen: medaljerna packas i ordningen Länder,
  // Huvudstäder, Flaggor utan luckor och når inte filmknappen
  const mp = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await mp.addInitScript(INIT_LS + "; ['europa','afrika'].forEach(r => { localStorage.setItem('medalj-' + r, '100');"
    + " localStorage.setItem('medalj-huvudstad-' + r, '95'); localStorage.setItem('medalj-flagga-' + r, '75'); });"
    + " localStorage.setItem('medalj-flagga-asien', '100');");
  await mp.goto(BASE + '/glob.html', { waitUntil: 'domcontentloaded' });
  await mp.waitForFunction("document.body.classList.contains('startlage') && document.querySelector('.start-knappar .medalj-flagga')",
    null, { timeout: 20000 });
  const med = await mp.evaluate(() => {
    const knapp = r => document.querySelector(`.start-knappar a[href="?region=${r}"]`);
    const r = {};
    for (const reg of ['europa', 'afrika', 'asien']) {
      const a = knapp(reg);
      const span = a.querySelector('.medalj-flagga');
      const fl = span.getBoundingClientRect();
      const vid = a.querySelector('.knapp-video').getBoundingClientRect();
      // den lilla flaggan (::after) börjar vid 62 % och är ungefär 1,2 em bred
      const hoger = fl.left + fl.width * 0.62 + parseFloat(getComputedStyle(span, '::after').fontSize) * 1.2;
      r[reg] = { left: Math.round(fl.left - a.getBoundingClientRect().left), luft: Math.round(vid.left - hoger) };
    }
    r.tavla = getComputedStyle(document.getElementById('flaggtavla')).display;
    return r;
  });
  ok('flaggtavla: medaljerna packas och når inte filmknappen (390 px)',
    med.asien.left === -8 && ['europa', 'afrika', 'asien'].every(r => med[r].luft >= 0) && med.tavla === 'none', JSON.stringify(med));
  await mp.close();
  // mobilen (390 px): tavlan ligger ovanför bottenpanelen och skrollar, och
  // landets namn står kvar i bild även när ledtråden skrollat panelen
  const mq = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mFel = [];
  mq.on('pageerror', e => mFel.push(String(e)));
  await mq.addInitScript(INIT_LS + "; localStorage.setItem('quiz-fraga', 'flagga')");
  await mq.goto(BASE + '/glob.html?region=europa', { waitUntil: 'domcontentloaded' });
  await mq.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('europa') && COUNTRIES.length > 40", null, { timeout: 40000 });
  // Utforskas växel med tre val ryms i rubrikraden bredvid rubriken, även
  // på smala mobiler (344 px: Galaxy Z Folds yttre skärm, 320 px: minsta).
  // Knapparna är låga, men en osynlig kant ovanför och under tar emot
  // fingret (rubrikraden blir inte högre).
  const RUBRIK_MAT = `(sel => {
    const vx = document.querySelector(sel), h = vx.closest('.info-header'), h2 = h.querySelector('h2');
    const vr = vx.getBoundingClientRect(), tr = h2.getBoundingClientRect(), hr = h.getBoundingClientRect();
    const b = vx.querySelector('.fraga-btn.active'), br = b.getBoundingClientRect();
    const traff = y => { const e = document.elementFromPoint(br.left + br.width / 2, y); return !!e && (e === b || b.contains(e)); };
    return { knappar: [...vx.querySelectorAll('.fraga-btn')].filter(b => b.style.display !== 'none').map(b => b.textContent).join('|'),
      rad: vr.top < tr.bottom && vr.left >= tr.right, inom: vr.right <= innerWidth - 8,
      helRubrik: h2.scrollWidth <= h2.clientWidth, sidled: document.documentElement.scrollWidth <= innerWidth,
      kant: traff(br.top - 5) && traff(br.bottom + 4) && br.top - 6 >= hr.top && br.bottom + 6 <= hr.bottom };
  })`;
  await mq.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
  const mobVal = {};
  for (const w of [390, 360, 344, 341, 320]) {
    await mq.setViewportSize({ width: w, height: 844 });
    await mq.waitForTimeout(200);
    mobVal[w] = await mq.evaluate(RUBRIK_MAT + "('#utforska-val')");
  }
  await mq.setViewportSize({ width: 390, height: 844 });
  await mq.waitForTimeout(200);
  ok('flaggtavla: Utforskas tre val ryms i rubrikraden på mobilen (390, 360, 344, 341 och 320 px)',
    Object.values(mobVal).every(v => v.knappar === 'Länder|Huvudstäder|Flaggor' && v.rad && v.inom && v.helRubrik && v.sidled && v.kant),
    JSON.stringify(mobVal));
  const mob = await mq.evaluate(`(async () => {
    document.getElementById('del-overlay')?.classList.remove('active');
    switchMode('seterra', true);
    await laddaFlaggbilder();
    const vila = ms => new Promise(r => setTimeout(r, ms));
    const synlig = el => {
      const b = el.getBoundingClientRect();
      const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return !!e && (e === el || el.contains(e));
    };
    const tavla = document.getElementById('flaggtavla');
    const panel = document.getElementById('info-panel').getBoundingClientRect();
    const tb = tavla.getBoundingClientRect();
    const h = Math.round(document.querySelector('#flaggtavla .tavla-flagga').getBoundingClientRect().height);
    const r = { skrollar: tavla.scrollHeight > tavla.clientHeight + 20, ovanfor: tb.bottom <= panel.top + 1 && tb.top >= 0,
      bredd: tb.left >= 0 && tb.right <= innerWidth, h, etikett: getComputedStyle(cursorLabel).display,
      sidled: document.documentElement.scrollWidth <= innerWidth,
      // panelen är högre i flaggläget (svaret med minnesbild och text)
      panelH: Math.round(panel.height) > innerHeight * 0.36 };
    tavla.scrollTop = 400;
    await vila(100);
    r.skrollat = tavla.scrollTop > 0;
    // en fråga med minnesbild: namnet syns direkt (och i sidhuvudet, som
    // syns på liggande mobil, i pekaretikettens form sedan v105), sedan
    // ett fel på tavlan och ledtråden
    const i = seterraQueue.findIndex(c => flaggbildFor(c));
    const k = seterraQueue.splice(i, 1)[0]; seterraQueue.unshift(seterraTarget); seterraQueue.push(k); nextSeterraTarget();
    const fore = seterraTarget;
    r.namnStart = synlig(document.getElementById('seterra-target-name'));
    r.sidhuvud = headerHint.innerHTML === 'Klicka på <b>' + escHtml(fore.name) + '</b>';
    document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + COUNTRIES.find(c => c.gid !== fore.gid && flaggbildFor(c)).gid + '"]').click();
    await vila(900);
    const fb = seterraFeedback.getBoundingClientRect(), fast = document.querySelector('#seterra-game .seterra-target').getBoundingClientRect();
    r.svarEfterFel = seterraWrong === 1 && fb.top >= fast.bottom - 1 && fb.top < document.getElementById('info-panel').getBoundingClientRect().bottom - 150;
    r.knappEfterFel = synlig(seterraHintBtn) && synlig(document.getElementById('seterra-target-name'));
    await vila(700);
    seterraHintBtn.click();
    await vila(1200);
    r.ledtradSyns = synlig(document.getElementById('seterra-hint'));
    r.namnEfterLedtrad = synlig(document.getElementById('seterra-target-name'))
      && document.getElementById('seterra-target-name').textContent === fore.name;
    document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + fore.gid + '"]').click();
    await vila(400);
    r.ny = !!seterraTarget && seterraTarget.gid !== fore.gid;
    r.namnNasta = synlig(document.getElementById('seterra-target-name'));
    return r;
  })()`);
  ok('flaggtavla: mobilen — tavlan skrollar ovanför panelen och namnet syns (390 px)',
    mob.skrollar && mob.skrollat && mob.ovanfor && mob.bredd && mob.h >= 48 && mob.h <= 64 && mob.etikett === 'none' && mob.sidled
    && mob.panelH && mob.namnStart && mob.sidhuvud && mob.svarEfterFel && mob.knappEfterFel
    && mob.ledtradSyns && mob.namnEfterLedtrad && mob.ny && mob.namnNasta, JSON.stringify(mob));
  // v101: pekskärmen — ett tryck på den hittade flaggan vänder den
  // (Klassiskt Quiz: till minnesbilden) och ett till tillbaka, utan svar
  const tGid = await mq.evaluate("document.querySelector('#flaggtavla .tavla-ruta.hittad.vandbar')?.dataset.gid");
  await mq.waitForTimeout(700);   // (ett tryck strax efter svaret hör till svaret, som ett dubbeltryck)
  const tFore = await mq.evaluate('({ r: seterraCorrect, f: seterraWrong, t: seterraTarget && seterraTarget.gid })');
  await mq.tap(`#flaggtavla .tavla-ruta[data-gid="${tGid}"]`);
  await vantaVila(mq, tGid, true);
  const tMinne = await mq.evaluate(VAND_LAGE + `(${tGid})`);
  await mq.waitForTimeout(100);
  await mq.tap(`#flaggtavla .tavla-ruta[data-gid="${tGid}"]`);
  await vantaVila(mq, tGid, false);
  const tFlagga = await mq.evaluate(VAND_LAGE + `(${tGid})`);
  const tEfter = await mq.evaluate('({ r: seterraCorrect, f: seterraWrong, t: seterraTarget && seterraTarget.gid })');
  ok('flaggtavla: mobilen — ett tryck vänder en hittad flagga och ett till tillbaka',
    !!tGid && tMinne.vand && tMinne.klar && tMinne.minneSyns && tMinne.pressed === 'true' && !tFlagga.vand && tFlagga.flaggaSyns
    && !tFlagga.minneSyns && tFlagga.pressed === 'false' && tMinne.minnen === 1 && tFlagga.minnen === 1
    && JSON.stringify(tFore) === JSON.stringify(tEfter), JSON.stringify({ tGid, tMinne: tMinne.klass, tFlagga: tFlagga.klass, tFore, tEfter }));
  // quizens växel (Klassiskt Quiz + tre val) på samma bredder; panelen
  // skrollas upp så att rubrikraden syns
  await mq.waitForTimeout(600);
  await mq.evaluate("document.querySelector('#seterra-ui').closest('.info-panel-content').scrollTop = 0");
  const mobQuiz = {};
  for (const w of [390, 360, 344, 341, 320]) {
    await mq.setViewportSize({ width: w, height: 844 });
    await mq.waitForTimeout(200);
    mobQuiz[w] = await mq.evaluate(RUBRIK_MAT + "('#fraga-val')");
  }
  await mq.setViewportSize({ width: 390, height: 844 });
  ok('flaggtavla: quizens tre val ryms i rubrikraden på mobilen (390, 360, 344, 341 och 320 px)',
    Object.values(mobQuiz).every(v => v.knappar === 'Länder|Huvudstäder|Flaggor' && v.rad && v.inom && v.helRubrik && v.sidled && v.kant),
    JSON.stringify(mobQuiz));
  ok('flaggtavla: inga JS-fel på mobilen', mFel.filter(e => !/firebase/i.test(e)).length === 0, mFel.join(' | ').slice(0, 160));
  await mq.close();
} catch (e) {
  ok('flaggtavla: quizens växel har tre val (Länder, Huvudstäder, Flaggor)', false, String(e).slice(0, 200));
}

// ── v101: vändningen med riktiga övergångar ──
// Ovan är tavlans övergångar avstängda; här går de som hos Jonas. Ett
// dubbelklick eller dubbeltryck är ett klick: klicket som hittade flaggan
// vänder inte tillbaka (Bildquiz behåller minnesbilden, som i v100), och
// två snabba klick på en hittad flagga vänder den en gång. Ett klick mitt
// i en vändning vänder tillbaka därifrån. Efteråt finns inget 3D-läge kvar
// och en enda minnesbild per ruta. Klassiskt Quiz: den bleka flaggan är
// blek medan den vänds bort och när den vänds tillbaka. Tipset om
// vändningen, ↻ vid hovring, förritade minnesbilder, en tavla som växer,
// klick innan flaggbilder.json kommit och en minnesbild som inte gick att
// hämta.
try {
  const INIT_V = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')";
  const RUTA = gid => `#flaggtavla .tavla-ruta[data-gid="${gid}"]`;
  const LAGE = `(gid => {
    const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + gid + '"]');
    const f = b.querySelector('.tavla-flagga');
    return { klass: b.className, vand: b.classList.contains('vand'), klar: b.classList.contains('vand-klar'),
      i3d: b.classList.contains('minne') || b.classList.contains('direkt'), igen: b.classList.contains('flagga-igen'),
      hittad: b.classList.contains('hittad'), pressed: b.getAttribute('aria-pressed'), label: b.getAttribute('aria-label'),
      titel: b.title, minnen: b.querySelectorAll('.tavla-minne').length, op: +getComputedStyle(f).opacity,
      vil: b.vilMinne, ikon: getComputedStyle(b.querySelector('.tavla-kort'), '::after').content };
  })`;
  // vänta tills rutan vilar på den sidan (en vändning tar 700 ms)
  const vantaSida = (pg, gid, minne) => pg.waitForFunction(`(() => {
    const b = document.querySelector('#flaggtavla .tavla-ruta[data-gid="${gid}"]');
    return !b.classList.contains('minne') && b.classList.contains('vand') === ${minne} && b.classList.contains('vand-klar') === ${minne}; })()`,
    null, { timeout: 8000 }).catch(() => {});
  const TAVLA = `(() => { const rutor = [...document.querySelectorAll('#flaggtavla .tavla-ruta')];
    return { kvar3d: rutor.filter(b => /(^| )(minne|direkt)( |$)/.test(b.className)).length,
      dubbla: rutor.filter(b => b.querySelectorAll('.tavla-minne').length > 1).length,
      osynk: rutor.filter(b => b.classList.contains('vandbar') && (b.getAttribute('aria-pressed') === 'true') !== b.classList.contains('vand')).length,
      halv: rutor.filter(b => b.classList.contains('vand') !== b.classList.contains('vand-klar')).length }; })()`;
  const RAKNARE = `({ r: seterraCorrect, f: seterraWrong, t: seterraTarget && seterraTarget.gid })`;
  // nästa fråga är ett land med minnesbild
  const MED_BILD = `(() => { if (!flaggbildFor(seterraTarget)) { const i = seterraQueue.findIndex(c => flaggbildFor(c));
    const k = seterraQueue.splice(i, 1)[0]; seterraQueue.unshift(seterraTarget); seterraQueue.push(k); nextSeterraTarget(); }
    return seterraTarget.gid; })()`;
  const mitt = async (pg, gid) => { const r = await pg.locator(RUTA(gid)).boundingBox(); return [r.x + r.width / 2, r.y + r.height * 0.4]; };
  const rp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const rFel = [];
  rp.on('pageerror', e => rFel.push(String(e)));
  await rp.addInitScript(INIT_V + "; localStorage.setItem('quiz-fraga','flagga')");
  await rp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await rp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof HS_KEY === 'string' && HS_KEY.includes('sydamerika') && COUNTRIES.length > 0", null, { timeout: 30000 });
  await rp.evaluate("(async () => { switchMode('bildquiz', true); await laddaFlaggbilder(); })()");
  await rp.waitForTimeout(300);
  // Bildquiz: ett dubbelklick på rätt flagga — svaret räknas en gång och
  // minnesbilden står kvar (v101 vände tillbaka till den bleka flaggan)
  const d1 = await rp.evaluate(MED_BILD);
  const dFore = await rp.evaluate(RAKNARE);
  const vinkFore = await rp.evaluate("document.querySelector('#flaggtavla .tavla-vink').classList.contains('syns')");
  await rp.dblclick(RUTA(d1));
  const vink = await rp.evaluate(`(() => { const v = document.querySelector('#flaggtavla .tavla-vink');
    return { syns: v.classList.contains('syns'), text: v.textContent, pe: getComputedStyle(v).pointerEvents }; })()`);
  await rp.waitForFunction(`document.querySelector('${RUTA(d1)}').classList.contains('vand-klar')`, null, { timeout: 8000 }).catch(() => {});
  await rp.waitForTimeout(400);
  const dEfter = await rp.evaluate(LAGE + `(${d1})`);
  const dRakn = await rp.evaluate(RAKNARE);
  ok('flaggvändning: dubbelklick på rätt flagga i Bildquiz — minnesbilden står kvar, svaret räknas en gång',
    dEfter.vand && dEfter.klar && !dEfter.i3d && dEfter.pressed === 'true' && dEfter.minnen === 1
    && dRakn.r === dFore.r + 1 && dRakn.f === dFore.f, JSON.stringify({ dEfter, dFore, dRakn }));
  ok('flaggvändning: tipset om vändningen kommer när den första flaggan hittats',
    !vinkFore && vink.syns && vink.text === 'Klicka på en hittad flagga för att vända den' && vink.pe === 'none', JSON.stringify({ vinkFore, vink }));
  // ett andra klick 60 ms efter svaret hör också till svaret (dubbeltryck)
  const d2 = await rp.evaluate(MED_BILD);
  const [x2, y2] = await mitt(rp, d2);
  await rp.mouse.move(x2, y2);
  await rp.waitForTimeout(250);
  const ikonOhittad = await rp.evaluate(LAGE + `(${d2})`);
  await rp.mouse.click(x2, y2);
  await rp.waitForTimeout(60);
  await rp.mouse.click(x2, y2);
  await rp.waitForFunction(`document.querySelector('${RUTA(d2)}').classList.contains('vand-klar')`, null, { timeout: 8000 }).catch(() => {});
  await rp.waitForTimeout(400);
  const d2Efter = await rp.evaluate(LAGE + `(${d2})`);
  const d2Rakn = await rp.evaluate(RAKNARE);
  // ett klick efter en stund vänder fram flaggan (hel), utan att räknas
  await rp.mouse.click(x2, y2);
  await rp.waitForTimeout(150);
  await vantaSida(rp, d2, false);
  const d2Flagga = await rp.evaluate(LAGE + `(${d2})`);
  const vinkEfter = await rp.evaluate("document.querySelector('#flaggtavla .tavla-vink').classList.contains('syns')");
  // två klick 150 ms isär (ett dubbelklick): en vändning, till minnesbilden
  await rp.waitForTimeout(500);
  await rp.mouse.click(x2, y2);
  await rp.waitForTimeout(150);
  await rp.mouse.click(x2, y2);
  await rp.waitForTimeout(200);
  await vantaSida(rp, d2, true);
  const d2Dubbel = await rp.evaluate(LAGE + `(${d2})`);
  // ett klick mitt i en vändning vänder tillbaka därifrån
  await rp.waitForTimeout(500);
  await rp.mouse.click(x2, y2);
  await rp.waitForTimeout(450);
  const iLuften = await rp.evaluate(LAGE + `(${d2})`);
  await rp.mouse.click(x2, y2);
  await rp.waitForTimeout(200);
  await vantaSida(rp, d2, true);
  const d2Tillbaka = await rp.evaluate(LAGE + `(${d2})`);
  // många snabba klick: rutan kommer till vila på en sida, utan 3D-läge
  await rp.waitForTimeout(500);
  for (let i = 0; i < 7; i++) { await rp.mouse.click(x2, y2); await rp.waitForTimeout(90); }
  await rp.waitForTimeout(1200);
  const tavla1 = await rp.evaluate(TAVLA);
  const d2Slut = await rp.evaluate(RAKNARE);
  const d2Namn = await rp.evaluate(`aktivByGid.get(${d2}).name`);
  ok('flaggvändning: Bildquiz — ett klick strax efter svaret vänder inte tillbaka, ett klick senare vänder fram flaggan (hel)',
    d2Efter.vand && d2Efter.klar && d2Efter.minnen === 1 && d2Rakn.r === dRakn.r + 1 && d2Rakn.f === dRakn.f
    && !d2Flagga.vand && !d2Flagga.i3d && d2Flagga.igen && d2Flagga.op === 1 && d2Flagga.pressed === 'false' && d2Flagga.minnen === 1
    && d2Flagga.titel === d2Namn + ' – klicka för att vända' && !vinkEfter
    && ikonOhittad.ikon === 'none' && d2Efter.ikon === '"↻"',
    JSON.stringify({ d2Efter, d2Rakn, d2Flagga, vinkEfter, ikon: ikonOhittad.ikon }).slice(0, 500));
  ok('flaggvändning: dubbelklick på en hittad flagga vänder en gång, ett klick mitt i vändningen vänder tillbaka',
    d2Dubbel.vand && d2Dubbel.klar && d2Dubbel.pressed === 'true' && iLuften.i3d && !iLuften.vand
    && d2Tillbaka.vand && d2Tillbaka.klar && !d2Tillbaka.i3d && d2Tillbaka.minnen === 1
    && tavla1.kvar3d === 0 && tavla1.dubbla === 0 && tavla1.osynk === 0 && tavla1.halv === 0
    && d2Slut.r === d2Rakn.r && d2Slut.f === d2Rakn.f && d2Slut.t === d2Rakn.t,
    JSON.stringify({ d2Dubbel: d2Dubbel.klass, iLuften: iLuften.klass, d2Tillbaka: d2Tillbaka.klass, tavla1, d2Slut, d2Rakn }));
  // Klassiskt Quiz: dubbelklick på rätt flagga vänder inte; minnesbilden
  // ritas i förväg; den bleka flaggan är blek medan den vänds bort och när
  // den vänds tillbaka (som de andra hittade). Tipset kommer inte igen.
  await rp.evaluate("switchMode('seterra', true)");
  await rp.waitForTimeout(300);
  const k1 = await rp.evaluate(MED_BILD);
  await rp.dblclick(RUTA(k1));
  const kVink = await rp.evaluate("document.querySelector('#flaggtavla .tavla-vink').classList.contains('syns')");
  await rp.waitForTimeout(900);
  const kSvar = await rp.evaluate(LAGE + `(${k1})`);
  await rp.waitForFunction(`!!document.querySelector('${RUTA(k1)} .tavla-minne')`, null, { timeout: 6000 }).catch(() => {});
  const kForritad = await rp.evaluate(`!!document.querySelector('${RUTA(k1)} .tavla-minne')`);
  await rp.click(RUTA(k1));
  await rp.waitForTimeout(90);
  const kBort = await rp.evaluate(LAGE + `(${k1})`);
  await vantaSida(rp, k1, true);
  const kMinne = await rp.evaluate(LAGE + `(${k1})`);
  await rp.waitForTimeout(200);
  await rp.click(RUTA(k1));
  await rp.waitForTimeout(200);
  await vantaSida(rp, k1, false);
  const kTillbaka = await rp.evaluate(LAGE + `(${k1})`);
  ok('flaggvändning: Klassiskt Quiz — dubbelklick vänder inte, minnesbilden förritad, flaggan blek åt båda hållen',
    kSvar.hittad && !kSvar.vand && !kSvar.i3d && kSvar.op < 0.6 && kSvar.pressed === 'false' && !kVink && kForritad
    && kBort.i3d && kBort.op < 0.6 && kMinne.vand && kMinne.klar && kMinne.minnen === 1
    && !kTillbaka.vand && !kTillbaka.igen && kTillbaka.op < 0.6 && kTillbaka.pressed === 'false' && kTillbaka.minnen === 1,
    JSON.stringify({ kSvar, kVink, kForritad, kBort: [kBort.klass, kBort.op], kMinne: kMinne.klass, kTillbaka: [kTillbaka.klass, kTillbaka.op] }).slice(0, 500));
  // Utforska (mindre fönster): ett dubbelklick öppnar kortet, räknas en
  // gång och vänder flaggan en gång; pekaren på en flagga ritar minnesbilden
  // i förväg
  await rp.setViewportSize({ width: 1000, height: 650 });
  await rp.evaluate("switchMode('explore', true)");
  await rp.click('#utforska-val [data-utforska="flagga"]');
  await rp.waitForTimeout(400);
  const u1 = await rp.evaluate("COUNTRIES.find(c => c.namnSv === 'Peru').gid");
  const uFore = await rp.evaluate("document.getElementById('explored-count').textContent");
  await rp.dblclick(RUTA(u1));
  await rp.waitForFunction(`document.querySelector('${RUTA(u1)}').classList.contains('vand-klar')`, null, { timeout: 8000 }).catch(() => {});
  await rp.waitForTimeout(400);
  const uEfter = await rp.evaluate(LAGE + `(${u1})`);
  const uKort = await rp.evaluate(`({ kort: infoCard.classList.contains('active') && document.getElementById('info-name').textContent.includes('Peru'),
    raknat: document.getElementById('explored-count').textContent, utforskad: utforskade.has(${u1}) })`);
  const u2 = await rp.evaluate("COUNTRIES.find(c => c.namnSv === 'Chile').gid");
  const [ux, uy] = await mitt(rp, u2);
  await rp.mouse.move(ux, uy);
  await rp.waitForFunction(`!!document.querySelector('${RUTA(u2)} .tavla-minne')`, null, { timeout: 6000 }).catch(() => {});
  const uForritad = await rp.evaluate(`({ minne: !!document.querySelector('${RUTA(u2)} .tavla-minne'), utforskad: utforskade.has(${u2}) })`);
  ok('flaggvändning: Utforska — dubbelklick öppnar kortet, räknas en gång och vänder en gång',
    uEfter.vand && uEfter.klar && uEfter.pressed === 'true' && uEfter.label === 'Peru – visa flaggan' && uEfter.minnen === 1
    && uKort.kort && uKort.utforskad && +uKort.raknat === +uFore + 1, JSON.stringify({ uEfter: uEfter.klass, uKort, uFore }));
  ok('flaggvändning: Utforska — pekaren på en flagga ritar minnesbilden i förväg (inget klick, inget räknat)',
    uForritad.minne && !uForritad.utforskad, JSON.stringify(uForritad));
  // en tavla som växer: minnesbilden som syns ritas om större (samma bild)
  await rp.click(RUTA(u2));
  await vantaSida(rp, u2, true);
  const fore = await rp.evaluate(`(() => { const m = document.querySelector('${RUTA(u2)} .tavla-minne'); m.__test = 1;
    return { w: m.naturalWidth, h: parseFloat(getComputedStyle(document.getElementById('flaggtavla')).getPropertyValue('--h')) }; })()`);
  await rp.setViewportSize({ width: 1600, height: 1000 });
  await rp.waitForFunction(`document.querySelector('${RUTA(u2)} .tavla-minne').naturalWidth > ${fore.w}`, null, { timeout: 8000 }).catch(() => {});
  const efter = await rp.evaluate(`(() => { const b = document.querySelector('${RUTA(u2)}'), ms = b.querySelectorAll('.tavla-minne');
    return { w: ms[0].naturalWidth, n: ms.length, samma: ms[0].__test === 1, kort: b.querySelector('.tavla-kort').getBoundingClientRect().width,
      h: parseFloat(getComputedStyle(document.getElementById('flaggtavla')).getPropertyValue('--h')), klar: b.classList.contains('vand-klar') }; })()`);
  ok('flaggvändning: en tavla som växer ritar om minnesbilden som syns',
    efter.h > fore.h * 1.15 && efter.w > fore.w && efter.w >= Math.round(efter.kort) && efter.n === 1 && efter.samma && efter.klar,
    JSON.stringify({ fore, efter }));
  const tavla2 = await rp.evaluate(TAVLA);
  ok('flaggvändning: inget 3D-läge eller dubbla minnesbilder kvar, inga JS-fel',
    tavla2.kvar3d === 0 && tavla2.dubbla === 0 && tavla2.osynk === 0 && tavla2.halv === 0
    && rFel.filter(e => !/firebase/i.test(e)).length === 0, JSON.stringify(tavla2) + ' ' + rFel.join(' | ').slice(0, 160));
  await rp.close();
  // Långsam uppkoppling (servicearbetaren av, så att vägarna nedan gäller):
  // klick innan flaggbilder.json kommit räknas — ett klick vänder när den
  // kommer, två är tillbaka på flaggan. En minnesbild som inte gick att
  // hämta: nästa klick försöker igen och vänder (inget klick går förlorat).
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 750 }, serviceWorkers: 'block' });
  const sp = await ctx.newPage();
  const sFel = [];
  sp.on('pageerror', e => sFel.push(String(e)));
  let slapp;
  const jsonVantar = new Promise(r => { slapp = r; });
  await sp.route('**/assets/flaggbilder.json*', async route => { await jsonVantar; await route.continue(); });
  let blockera = '';
  await sp.route('**/assets/flaggbilder/**', route => (blockera && route.request().url().includes(blockera) ? route.abort() : route.continue()));
  await sp.addInitScript(INIT_V + "; localStorage.setItem('utforska-fraga','flagga')");
  await sp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await sp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && COUNTRIES.length > 0"
    + " && document.querySelectorAll('#flaggtavla .tavla-ruta').length === COUNTRIES.length", null, { timeout: 30000 });
  await sp.waitForTimeout(300);
  const [ar, bo, cl] = await sp.evaluate("['Argentina', 'Bolivia', 'Chile'].map(n => COUNTRIES.find(c => c.namnSv === n).gid)");
  const innan = await sp.evaluate(`({ tom: FLAGGBILD.size === 0, vandbar: document.querySelectorAll('#flaggtavla .tavla-ruta.vandbar').length })`);
  await sp.click(RUTA(ar));
  await sp.click(RUTA(bo));
  await sp.waitForTimeout(500);
  await sp.click(RUTA(bo));
  await sp.waitForTimeout(300);
  slapp();
  await sp.waitForFunction(`FLAGGBILD.size > 0`, null, { timeout: 10000 }).catch(() => {});
  await vantaSida(sp, ar, true);
  await sp.waitForTimeout(800);
  const vAr = await sp.evaluate(LAGE + `(${ar})`), vBo = await sp.evaluate(LAGE + `(${bo})`);
  ok('flaggvändning: klick innan flaggbilder.json kommit räknas (ett: minnesbilden, två: flaggan)',
    innan.tom && innan.vandbar === 0 && vAr.vand && vAr.klar && vAr.pressed === 'true'
    && !vBo.vand && !vBo.i3d && vBo.pressed === 'false' && /vandbar/.test(vBo.klass),
    JSON.stringify({ innan, vAr: vAr.klass, vBo: vBo.klass }));
  blockera = await sp.evaluate("FLAGGBILD.get('Chile').bild.split('/').pop()");
  await sp.click(RUTA(cl));
  await sp.waitForTimeout(1200);
  const misslyckad = await sp.evaluate(LAGE + `(${cl})`);
  blockera = '';
  await sp.waitForTimeout(300);
  await sp.click(RUTA(cl));
  await sp.waitForTimeout(200);
  await vantaSida(sp, cl, true);
  const igen = await sp.evaluate(LAGE + `(${cl})`);
  ok('flaggvändning: en minnesbild som inte gick att hämta — nästa klick vänder',
    !misslyckad.vand && !misslyckad.i3d && misslyckad.vil === false && misslyckad.minnen === 0
    && igen.vand && igen.klar && igen.minnen === 1 && igen.pressed === 'true'
    && sFel.filter(e => !/firebase/i.test(e)).length === 0,
    JSON.stringify({ misslyckad: [misslyckad.klass, misslyckad.vil, misslyckad.minnen], igen: igen.klass, fel: sFel.slice(0, 2) }));
  await ctx.close();
} catch (e) {
  ok('flaggvändning: med riktiga övergångar', false, String(e).slice(0, 200));
}

// ── v102: Utforska + Huvudstäder som på GeoGuessr ──
// En upptäckt stad får en vit namnruta bredvid cirkeln, landbilderna är
// avslagna från start och slås på med en egen knapp (alla eller inga), och
// quizets etikett vid pekaren är en vit "Klicka på <stad>"-ruta.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('utforska-fraga','huvudstad'); localStorage.setItem('quiz-fraga','huvudstad')";
  const gg = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const ggFel = [];
  gg.on('pageerror', e => ggFel.push(String(e)));
  await gg.addInitScript(INIT_LS);
  await gg.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await gg.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && HUVUDSTAD.size > 0 && !!map.getLayer('stad-etikett') && utforskStadLage()", null, { timeout: 30000 });
  await gg.waitForTimeout(800);
  const tackta = 'COUNTRIES.filter(c => landState(c.gid).tackt).length';
  const start = await gg.evaluate(`({ rad: getComputedStyle(document.getElementById('utforsk-bild-rad')).display,
    knapp: document.getElementById('utforsk-bilder-btn').textContent.trim(), tackt: ${tackta}, n: COUNTRIES.length,
    hinder: map.getFilter('stad-hinder')[2][1].length, ring: map.getFilter('stad-ring')[2][1].length })`);
  ok('Utforska + Huvudstäder: landbilderna avslagna från start', start.rad !== 'none'
    && start.knapp.includes('Visa landbilder') && start.tackt === start.n && start.hinder === start.n
    && start.ring === start.n, JSON.stringify(start));
  // riktigt klick på Lima: namnrutan ritas, landet står kvar täckt
  const lima = await gg.evaluate(`(() => {
    const c = COUNTRIES.find(x => x.namnSv === 'Peru');
    const r = map.getCanvas().getBoundingClientRect(), p = stadPunkt.get(c.gid), s = map.project([p.lng, p.lat]);
    return { x: r.left + s.x, y: r.top + s.y, gid: c.gid };
  })()`);
  await gg.mouse.move(lima.x, lima.y);
  await gg.waitForTimeout(150);
  const pekar = await gg.evaluate(`!!map.getFeatureState({ source: 'huvudstader', id: ${lima.gid} }).hover`);
  await gg.mouse.click(lima.x, lima.y);
  // namnrutan placeras vid en senare bildruta — på en upptagen dator kan det
  // dröja ett par sekunder: vänta på den i stället för en fast tid
  await gg.waitForFunction("map.queryRenderedFeatures({ layers: ['stad-etikett'] }).some(f => f.properties.namn === 'Lima')",
    null, { timeout: 8000 }).catch(() => {});
  const upp = await gg.evaluate(`({ avt: revealed.has(${lima.gid}), tackt: !!landState(${lima.gid}).tackt,
    etikett: map.getFilter('stad-etikett')[2][1], bild: map.hasImage('etikett-vit'),
    ritad: map.queryRenderedFeatures({ layers: ['stad-etikett'] }).map(f => f.properties.namn) })`);
  ok('Utforska + Huvudstäder: upptäckt stad får en vit namnruta, landet står täckt',
    pekar && upp.avt && upp.tackt && upp.etikett.length === 1 && upp.etikett[0] === lima.gid && upp.bild
    && upp.ritad.includes('Lima'), JSON.stringify({ pekar, ...upp }));
  // namnrutans åtta lägen (sidorna och hörnen) får aldrig krocka med
  // stadens egen cirkel (stad-hinder): prova vart och ett för sig
  const lagen = [];
  const allaLagen = await gg.evaluate(`map.getLayoutProperty('stad-etikett', 'text-variable-anchor-offset')`);
  const kamera = await gg.evaluate(`({ center: map.getCenter().toArray(), zoom: map.getZoom() })`);
  for (const z of [4, 8]) for (let i = 0; i < allaLagen.length; i += 2) {
    await gg.evaluate(`(() => { const p = stadPunkt.get(${lima.gid}); map.jumpTo({ center: [p.lng, p.lat], zoom: ${z} });
      map.setLayoutProperty('stad-etikett', 'text-variable-anchor-offset', ${JSON.stringify(allaLagen.slice(i, i + 2))}); })()`);
    await gg.waitForTimeout(450);
    // (ett läge som krockar ritas aldrig; ett som går kan dröja på en
    // upptagen dator — vänta då upp till 4 s till på det)
    const ritad = await gg.waitForFunction("map.queryRenderedFeatures({ layers: ['stad-etikett'] }).length > 0",
      null, { timeout: 4000 }).then(() => true, () => false);
    if (!ritad) lagen.push(z + ':' + allaLagen[i]);
  }
  await gg.evaluate(`map.setLayoutProperty('stad-etikett', 'text-variable-anchor-offset', ${JSON.stringify(allaLagen)});
    map.jumpTo(${JSON.stringify(kamera)})`);
  await gg.waitForTimeout(300);
  ok('Utforska + Huvudstäder: namnrutan kan ligga på alla åtta sidor om staden',
    allaLagen.length === 16 && lagen.length === 0, JSON.stringify(lagen));
  // knappen: alla bilder på; upptäckterna rörs inte; ett klick döljer
  // staden men landets bild står kvar
  await gg.click('#utforsk-bilder-btn');
  await gg.waitForTimeout(100);
  const pa = await gg.evaluate(`({ tackt: ${tackta}, knapp: document.getElementById('utforsk-bilder-btn').textContent.trim(),
    aktiv: document.getElementById('utforsk-bilder-btn').classList.contains('pa'), rev: revealed.size })`);
  await gg.mouse.click(lima.x, lima.y);
  await gg.waitForTimeout(150);
  const dold = await gg.evaluate(`({ avt: revealed.has(${lima.gid}), tackt: !!landState(${lima.gid}).tackt,
    etikett: map.getFilter('stad-etikett')[2][1].length })`);
  ok('Utforska + Huvudstäder: Visa landbilder visar alla bilder, upptäckterna står kvar',
    pa.tackt === 0 && pa.knapp.includes('Dölj landbilder') && pa.aktiv && pa.rev === 1
    && !dold.avt && !dold.tackt && dold.etikett === 0, JSON.stringify({ ...pa, dold }));
  // visa/dölj alla följer knappen för bilderna
  const alla = await gg.evaluate(`(() => {
    document.getElementById('hide-all-btn').click();
    const efterDolj = { rev: revealed.size, tackt: ${tackta} };
    document.getElementById('utforsk-bilder-btn').click();
    document.getElementById('show-all-btn').click();
    return { efterDolj, rev: revealed.size, tackt: ${tackta}, n: COUNTRIES.length };
  })()`);
  await gg.waitForTimeout(150);
  const alla2 = await gg.evaluate(`map.getFilter('stad-etikett')[2][1].length`);
  ok('Utforska + Huvudstäder: visa/dölj alla rör inte landbilderna',
    alla.efterDolj.rev === 0 && alla.efterDolj.tackt === 0 && alla.rev === alla.n && alla.tackt === alla.n
    && alla2 === alla.n, JSON.stringify({ ...alla, alla2 }));
  // bilderna på + Länder och tillbaka: valet står kvar; Länder som förut
  const vx = await gg.evaluate(`(() => {
    document.getElementById('utforsk-bilder-btn').click();
    document.querySelector('#utforska-val [data-utforska="land"]').click();
    const land = { rad: getComputedStyle(document.getElementById('utforsk-bild-rad')).display, tackt: ${tackta} };
    document.querySelector('#utforska-val [data-utforska="huvudstad"]').click();
    return { land, tackt: ${tackta}, rev: revealed.size };
  })()`);
  ok('Utforska + Huvudstäder: bildvalet följer med mellan Länder och Huvudstäder',
    vx.land.rad === 'none' && vx.land.tackt === start.n && vx.tackt === 0 && vx.rev === 0, JSON.stringify(vx));
  // quizet: vit "Klicka på <stad>"-ruta vid pekaren; Länder som förut
  await gg.evaluate("document.querySelector('.mode-btn[data-mode=\"bildquiz\"]').click()");
  await gg.waitForTimeout(400);
  const quiz = await gg.evaluate(`({ stadslage, cls: document.getElementById('cursor-label').className,
    txt: document.getElementById('cursor-label').textContent, mal: seterraTarget && huvudstadFor(seterraTarget).huvudstad })`);
  await gg.evaluate(`document.querySelector('#fraga-val [data-fraga="land"]').click()`);
  await gg.waitForTimeout(400);
  const quizLand = await gg.evaluate(`({ cls: document.getElementById('cursor-label').className })`);
  ok('Bildquiz + Huvudstäder: vit "Klicka på"-ruta vid pekaren',
    quiz.stadslage && quiz.cls.includes('gg-etikett') && quiz.txt === 'Klicka på ' + quiz.mal
    && !quizLand.cls.includes('gg-etikett'), JSON.stringify({ quiz, quizLand }));
  ok('Utforska + Huvudstäder i GeoGuessr-stil utan JS-fel', ggFel.length === 0, ggFel.join(' | ').slice(0, 160));
  await gg.close();
} catch (e) {
  ok('Utforska + Huvudstäder: landbilderna avslagna från start', false, String(e).slice(0, 160));
}

// ── v103: huvudstädernas GeoGuessr-läge (v102) och flaggtavlan (v100–v101) ihop ──
// Utforskas växel har tre val (villUtforska). "Visa landbilder"
// (utforskBilder, #utforsk-bild-rad) hör bara till Huvudstäder och rör
// aldrig Länder eller Flaggor. Ett byte till eller från Huvudstäder är ett
// nytt pass (alla länder täckta, räknaren noll); Länder ⇄ Flaggor behåller
// passet. Bildvalet står kvar mellan passen (som i v102), och flaggtavlan
// med vändningen fungerar som förut efter Huvudstäder med bilderna på.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')";
  const hf = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const hfFel = [];
  hf.on('pageerror', e => hfFel.push(String(e)));
  await hf.addInitScript(INIT_LS);
  const laddad = async () => {
    await hf.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
      " && HUVUDSTAD.size > 0 && COUNTRIES.length > 0 && !!map.getLayer('stad-etikett') && currentMode === 'explore'",
      null, { timeout: 30000 });
    await hf.waitForTimeout(500);
  };
  await hf.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await laddad();
  await hf.evaluate('laddaFlaggbilder()');
  await hf.addStyleTag({ content: '#flaggtavla .tavla-kort, #flaggtavla .tavla-flagga { transition: none !important; }' });
  // allt som avgör vad Utforska visar: valet, raden, bilderna (tillståndet
  // och det globen ritar — det senare bara när tavlan inte täcker den)
  const HF = `(() => ({
    val: villUtforska, visar: utforskVal(), stad: utforskStadLage(), flaggor: utforskaFlaggor,
    rad: getComputedStyle(document.getElementById('utforsk-bild-rad')).display,
    knapp: document.getElementById('utforsk-bilder-btn').textContent.trim(), bilder: utforskBilder,
    aktiv: document.querySelector('#utforska-val .fraga-btn.active').dataset.utforska,
    tavla: !document.getElementById('flaggtavla').hidden, tacktKarta: kartaTackt,
    n: COUNTRIES.length, tackt: COUNTRIES.filter(c => landState(c.gid).tackt).length,
    ritadTackt: kartaTackt ? -1 : COUNTRIES.filter(c => map.getFeatureState({ source: 'regioner', id: c.gid }).tackt).length,
    avtackta: COUNTRIES.filter(c => !landState(c.gid).tackt).map(c => c.namnSv).sort().join(','),
    rev: [...revealed].map(g => aktivByGid.get(g).namnSv).sort().join(','), utforskade: utforskade.size,
    raknat: document.getElementById('explored-count').textContent,
    etikett: map.getFilter('stad-etikett')[2][1].length, mal: map.getFilter('stad-mal')[2][1].length,
    vanda: [...document.querySelectorAll('#flaggtavla .tavla-ruta.vand, #flaggtavla .tavla-ruta.vand-klar')].length,
    bockar: [...document.querySelectorAll('#flaggtavla .tavla-ruta.utforskad')].length,
    kort: infoCard.classList.contains('active') ? document.getElementById('info-name').textContent : '' }))()`;
  const lage = async () => { await hf.waitForTimeout(250); return hf.evaluate(HF); };
  const vaxla = async v => { await hf.click(`#utforska-val [data-utforska="${v}"]`); return lage(); };
  const gidFor = namn => hf.evaluate(`COUNTRIES.find(c => c.namnSv === ${JSON.stringify(namn)}).gid`);
  const RUTA = gid => `#flaggtavla .tavla-ruta[data-gid="${gid}"]`;
  const vantaVila = (gid, minne) => hf.waitForFunction(`(() => { const b = document.querySelector('${RUTA(gid)}');
    return !b.classList.contains('minne') && b.classList.contains('vand') === ${minne} && b.classList.contains('vand-klar') === ${minne}; })()`,
    null, { timeout: 8000 }).catch(() => {});
  const vandFlagga = async (gid, minne) => {
    await hf.click(RUTA(gid));
    await vantaVila(gid, minne);
    await hf.waitForTimeout(450);      // ett klick till är inte resten av ett dubbelklick
    return hf.evaluate(`(() => { const b = document.querySelector('${RUTA(gid)}');
      return { klar: b.classList.contains('vand-klar'), pressed: b.getAttribute('aria-pressed') }; })()`);
  };
  // raden syns bara i Huvudstäder
  const land0 = await lage();
  const hs0 = await vaxla('huvudstad');
  const fl0 = await vaxla('flagga');
  const land1 = await vaxla('land');
  ok('v103: raden Visa landbilder syns i Huvudstäder, inte i Länder eller Flaggor',
    land0.aktiv === 'land' && land0.rad === 'none' && hs0.aktiv === 'huvudstad' && hs0.stad && hs0.rad !== 'none'
    && hs0.knapp.endsWith('Visa landbilder') && fl0.aktiv === 'flagga' && fl0.flaggor && fl0.tavla && fl0.rad === 'none'
    && land1.aktiv === 'land' && land1.rad === 'none' && !land1.tavla,
    JSON.stringify([land0, hs0, fl0, land1].map(x => [x.aktiv, x.rad, x.tavla])));
  // Huvudstäder: en upptäckt stad och landbilderna på — alla länder avtäckta
  await vaxla('huvudstad');
  await hf.evaluate("exploreClick(COUNTRIES.find(c => c.namnSv === 'Peru'), null)");
  await hf.click('#utforsk-bilder-btn');
  const hsPa = await lage();
  ok('v103: Huvudstäder med landbilderna på (start för bytena)', hsPa.stad && hsPa.bilder && hsPa.knapp.endsWith('Dölj landbilder')
    && hsPa.tackt === 0 && hsPa.ritadTackt === 0 && hsPa.rev === 'Peru' && hsPa.raknat === '1' && hsPa.etikett === 1
    && hsPa.mal === hsPa.n, JSON.stringify(hsPa));
  // → Flaggor: ett nytt pass, alla länder täckta under tavlan (bildvalet
  // står kvar men rör inte Flaggor), inga städer kvar
  const flPa = await vaxla('flagga');
  ok('v103: Huvudstäder (bilderna på) → Flaggor: nytt pass, alla länder täckta, inga städer',
    flPa.flaggor && flPa.tavla && flPa.tacktKarta && flPa.rad === 'none' && flPa.bilder && flPa.tackt === flPa.n
    && flPa.rev === '' && flPa.utforskade === 0 && flPa.raknat === '0' && flPa.etikett === 0 && flPa.mal === 0
    && flPa.vanda === 0 && flPa.bockar === 0 && flPa.kort === '', JSON.stringify(flPa));
  // flaggtavlan och vändningen som förut: Brasilien vänds fram och tillbaka,
  // Chile vänds; två länder upptäckta
  const br = await gidFor('Brasilien'), cl = await gidFor('Chile'), ar = await gidFor('Argentina');
  const brMinne = await vandFlagga(br, true);
  const brKort = await lage();
  const brFlagga = await vandFlagga(br, false);
  const clMinne = await vandFlagga(cl, true);
  const flTva = await lage();
  ok('v103: Flaggor efter Huvudstäder med bilderna på — kortet, räknaren och vändningen fungerar',
    brMinne.klar && brMinne.pressed === 'true' && /Brasilien/.test(brKort.kort) && brKort.raknat === '1'
    && !brFlagga.klar && brFlagga.pressed === 'false' && clMinne.klar && flTva.raknat === '2' && flTva.bockar === 2
    && flTva.rev === 'Brasilien,Chile' && flTva.tackt === flTva.n - 2 && flTva.vanda === 1 && flTva.bilder,
    JSON.stringify({ brMinne, brFlagga, clMinne, flTva }));
  // → Länder: samma pass, globen visar just de två länderna (bilderna
  // följer upptäckterna, inte knappen); ett klick på globen räknas vidare
  const landPa = await vaxla('land');
  await hf.evaluate(`exploreClick(aktivByGid.get(${ar}), null)`);
  const landTre = await lage();
  ok('v103: Flaggor → Länder: samma pass, bara de upptäckta länderna avtäckta på globen',
    !landPa.tavla && !landPa.tacktKarta && landPa.rad === 'none' && landPa.raknat === '2' && landPa.rev === 'Brasilien,Chile'
    && landPa.avtackta === 'Brasilien,Chile' && landPa.ritadTackt === landPa.n - 2 && landPa.etikett === 0 && landPa.mal === 0
    && landTre.raknat === '3' && landTre.avtackta === 'Argentina,Brasilien,Chile' && landTre.ritadTackt === landTre.n - 3,
    JSON.stringify({ landPa, landTre: [landTre.raknat, landTre.avtackta, landTre.ritadTackt] }));
  // → Huvudstäder: ett nytt pass; bildvalet står kvar (alla bilder), och
  // knappen slår av dem igen
  const hsIgen = await vaxla('huvudstad');
  await hf.click('#utforsk-bilder-btn');
  const hsAv = await lage();
  await hf.click('#utforsk-bilder-btn');
  const hsPaIgen = await lage();
  ok('v103: Länder → Huvudstäder: nytt pass, bildvalet står kvar och knappen styr alla bilder',
    hsIgen.stad && hsIgen.rad !== 'none' && hsIgen.bilder && hsIgen.knapp.endsWith('Dölj landbilder') && hsIgen.tackt === 0
    && hsIgen.ritadTackt === 0 && hsIgen.rev === '' && hsIgen.utforskade === 0 && hsIgen.raknat === '0' && hsIgen.etikett === 0
    && hsIgen.mal === hsIgen.n && hsAv.tackt === hsAv.n && hsAv.ritadTackt === hsAv.n && hsAv.knapp.endsWith('Visa landbilder')
    && hsPaIgen.tackt === 0 && hsPaIgen.ritadTackt === 0, JSON.stringify({ hsIgen, av: [hsAv.tackt, hsAv.ritadTackt, hsAv.knapp] }));
  // Flaggor igen (bilderna på): tavlan börjar ovänd, vändningen fungerar;
  // tillbaka i Länder är bara det upptäckta landet avtäckt
  const flIgen = await vaxla('flagga');
  // Flaggor → Huvudstäder direkt: det enda bytet där sattUtforskBilder()
  // körs medan tavlan ännu täcker kartan (kartaTackt). setLand sparar då
  // bara tillståndet, och tavlan lägger på det när globen syns igen
  // (tackKartan) — både tillståndet och det globen ritar ska stämma, med
  // bilderna på (alla avtäckta) och av (alla täckta). Chile upptäcks först
  // i Flaggor, så att det nya passet syns.
  const clFl = await vandFlagga(cl, true);
  const flChile = await lage();
  const hsFranFl = await vaxla('huvudstad');
  await hf.click('#utforsk-bilder-btn');
  await vaxla('flagga');
  const hsFranFlAv = await vaxla('huvudstad');
  await hf.click('#utforsk-bilder-btn');
  const flIgen2 = await vaxla('flagga');
  ok('v103: Flaggor → Huvudstäder: nytt pass, landbilderna följer knappen (på och av) på globen',
    clFl.klar && flChile.raknat === '1' && flChile.rev === 'Chile'
    && hsFranFl.stad && !hsFranFl.tavla && !hsFranFl.tacktKarta && hsFranFl.rad !== 'none' && hsFranFl.bilder
    && hsFranFl.knapp.endsWith('Dölj landbilder') && hsFranFl.tackt === 0 && hsFranFl.ritadTackt === 0
    && hsFranFl.raknat === '0' && hsFranFl.rev === '' && hsFranFl.utforskade === 0 && hsFranFl.kort === ''
    && hsFranFl.etikett === 0 && hsFranFl.mal === hsFranFl.n
    && hsFranFlAv.stad && !hsFranFlAv.bilder && hsFranFlAv.knapp.endsWith('Visa landbilder') && hsFranFlAv.rad !== 'none'
    && hsFranFlAv.tackt === hsFranFlAv.n && hsFranFlAv.ritadTackt === hsFranFlAv.n && hsFranFlAv.raknat === '0'
    && hsFranFlAv.mal === hsFranFlAv.n
    && flIgen2.tavla && flIgen2.bilder && flIgen2.vanda === 0 && flIgen2.bockar === 0 && flIgen2.tackt === flIgen2.n
    && flIgen2.raknat === '0', JSON.stringify({ clFl, flChile: [flChile.raknat, flChile.rev], hsFranFl,
      av: [hsFranFlAv.bilder, hsFranFlAv.tackt, hsFranFlAv.ritadTackt, hsFranFlAv.knapp], flIgen2: [flIgen2.vanda, flIgen2.tackt, flIgen2.raknat] }));
  const brIgen = await vandFlagga(br, true);
  const brIgenTillbaka = await vandFlagga(br, false);
  const flEfter = await lage();
  const landEfter = await vaxla('land');
  ok('v103: Huvudstäder → Flaggor igen: tavlan ovänd, vändningen fungerar, Länder visar bara det upptäckta',
    flIgen.tavla && flIgen.vanda === 0 && flIgen.bockar === 0 && flIgen.tackt === flIgen.n && flIgen.raknat === '0'
    && brIgen.klar && !brIgenTillbaka.klar && flEfter.raknat === '1' && flEfter.bockar === 1
    && landEfter.avtackta === 'Brasilien' && landEfter.ritadTackt === landEfter.n - 1 && landEfter.raknat === '1'
    && landEfter.rad === 'none', JSON.stringify({ flIgen, brIgen, brIgenTillbaka, landEfter }));
  // 'utforska-fraga' = land, huvudstad och flagga kommer tillbaka efter
  // omladdning (och ett okänt värde blir Länder). Bildvalet sparas inte
  // mellan sidladdningar: bilderna är avslagna från start.
  const aterstallt = {};
  for (const v of ['land', 'huvudstad', 'flagga', 'okänt']) {
    await hf.evaluate(`localStorage.setItem('utforska-fraga', ${JSON.stringify(v)})`);
    await hf.reload({ waitUntil: 'domcontentloaded' });
    await laddad();
    const s = await hf.evaluate(HF);
    const pressed = await hf.evaluate(`[...document.querySelectorAll('#utforska-val .fraga-btn')].map(b => b.dataset.utforska + '=' + b.getAttribute('aria-pressed')).join(',')`);
    aterstallt[v] = { ...s, pressed };
  }
  const { land: lsL, huvudstad: lsH, flagga: lsF, 'okänt': lsX } = aterstallt;
  ok("v103: 'utforska-fraga' land, huvudstad och flagga återställs efter omladdning",
    lsL.val === 'land' && lsL.aktiv === 'land' && !lsL.stad && !lsL.flaggor && !lsL.tavla && lsL.rad === 'none'
    && lsL.pressed === 'land=true,huvudstad=false,flagga=false'
    && lsH.val === 'huvudstad' && lsH.aktiv === 'huvudstad' && lsH.stad && !lsH.tavla && lsH.rad !== 'none' && !lsH.bilder
    && lsH.tackt === lsH.n && lsH.knapp.endsWith('Visa landbilder') && lsH.mal === lsH.n
    && lsH.pressed === 'land=false,huvudstad=true,flagga=false'
    && lsF.val === 'flagga' && lsF.aktiv === 'flagga' && lsF.flaggor && lsF.tavla && lsF.rad === 'none' && lsF.mal === 0
    && lsF.pressed === 'land=false,huvudstad=false,flagga=true'
    && lsX.val === 'land' && lsX.aktiv === 'land' && !lsX.tavla && lsX.rad === 'none',
    JSON.stringify(Object.fromEntries(Object.entries(aterstallt).map(([k, s]) => [k, [s.val, s.aktiv, s.rad, s.tavla, s.pressed]]))));
  // Bildquiz: städernas vita "Klicka på"-ruta (gg-etikett) och flaggtavlans
  // (tavla-etikett) blandas aldrig när man växlar mellan dem
  await hf.evaluate("document.querySelector('.mode-btn[data-mode=\"bildquiz\"]').click()");
  await hf.waitForTimeout(400);
  const etikett = () => hf.evaluate(`({ cls: document.getElementById('cursor-label').className,
    txt: document.getElementById('cursor-label').textContent, stad: stadslage, flagga: flagglage,
    mal: seterraTarget && seterraTarget.name, hs: seterraTarget && (huvudstadFor(seterraTarget) || {}).huvudstad })`);
  const fraga = async v => { await hf.click(`#fraga-val [data-fraga="${v}"]`); await hf.waitForTimeout(400); return etikett(); };
  const qH = await fraga('huvudstad'), qF = await fraga('flagga'), qH2 = await fraga('huvudstad'), qL = await fraga('land');
  const har = (e, k) => e.cls.split(/\s+/).includes(k);
  ok('v103: Bildquiz — Huvudstäders vita ruta och flaggtavlans etikett blandas inte',
    qH.stad && har(qH, 'gg-etikett') && !har(qH, 'tavla-etikett') && qH.txt === 'Klicka på ' + qH.hs
    && qF.flagga && har(qF, 'tavla-etikett') && !har(qF, 'gg-etikett') && qF.txt === 'Klicka på ' + qF.mal
    && qH2.stad && har(qH2, 'gg-etikett') && !har(qH2, 'tavla-etikett')
    && !qL.stad && !qL.flagga && !har(qL, 'gg-etikett') && !har(qL, 'tavla-etikett'),
    JSON.stringify({ qH, qF, qH2, qL }).slice(0, 400));
  ok('v103: huvudstäder och flaggor ihop utan JS-fel', hfFel.filter(e => !/firebase/i.test(e)).length === 0,
    hfFel.join(' | ').slice(0, 160));
  await hf.close();
} catch (e) {
  ok('v103: raden Visa landbilder syns i Huvudstäder, inte i Länder eller Flaggor', false, String(e).slice(0, 200));
}

// ── v104: lägesknapparna står still, mobilpanelens tips syns ──
// Datorn: tipset till höger i sidhuvudet har fast bredd, så lägesknapparna
// flyttar sig inte när tipset byter längd (Länder → Huvudstäder var 164 px).
// Mobilen: Utforskas tips före första klicket får plats i den låga
// bottenpanelen även med landbildsknappen, i stället för bakom sidfoten.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','land')";
  // (v105: spel-load göms före startRegion — aktivSlug sätts där, i samma
  // svep som ▶ och 🧩 visas: vänta på den i stället för en fast paus)
  const klar = "document.getElementById('spel-load').style.display === 'none' && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal') && !!aktivSlug";
  const rp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await rp.addInitScript(INIT_LS + "; localStorage.setItem('utforska-fraga','land')");
  await rp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await rp.waitForFunction(klar, null, { timeout: 30000 });
  const lagen = await rp.evaluate(`(async () => {
    const vila = ms => new Promise(r => setTimeout(r, ms));
    const ut = {};
    const vanster = () => Math.round(document.querySelector('header .mode-toggle').getBoundingClientRect().left);
    const mat = n => { ut[n] = [vanster(), document.getElementById('header-hint').textContent]; };
    // på en upptagen dator kan typsnitt och knappar i sidhuvudet komma på
    // plats efter laddningen: vänta tills knapparna stått still 0,5 s
    await document.fonts.ready;
    for (let i = 0, fore = null, lika = 0; i < 60 && lika < 5; i++) {
      await vila(100); const x = vanster(); lika = x === fore ? lika + 1 : 0; fore = x;
    }
    mat('utforska');
    document.querySelector('#utforska-val [data-utforska="huvudstad"]').click(); await vila(200); mat('utforskaStader');
    for (const m of ['bildquiz', 'seterra']) {
      document.querySelector('.mode-btn[data-mode="' + m + '"]').click(); await vila(300); mat(m);
      document.querySelector('#fraga-val [data-fraga="huvudstad"]').click(); await vila(300); mat(m + 'Stader');
      document.querySelector('#fraga-val [data-fraga="land"]').click(); await vila(200);
    }
    document.querySelector('.mode-btn[data-mode="explore"]').click(); await vila(300); mat('utforskaIgen');
    return ut;
  })()`);
  const xs = Object.values(lagen).map(v => v[0]);
  ok('v104: lägesknapparna står still när tipset i sidhuvudet byter längd',
    Object.keys(lagen).length === 7 && Math.max(...xs) - Math.min(...xs) <= 4
    && new Set(Object.values(lagen).map(v => v[1])).size >= 5, JSON.stringify(lagen));
  await rp.close();
  // trångt sidhuvud (Europa har även 🧩): de runda knapparna förblir runda
  const ep = await browser.newPage({ viewport: { width: 905, height: 760 } });
  await ep.addInitScript(INIT_LS + "; localStorage.setItem('utforska-fraga','land')");
  await ep.goto(BASE + '/glob.html?region=europa', { waitUntil: 'domcontentloaded' });
  await ep.waitForFunction(klar + " && aktivSlug === 'europa' && document.getElementById('spel-delar').style.display !== 'none'",
    null, { timeout: 30000 });
  await ep.evaluate('document.fonts.ready.then(() => 0)');
  const runda = await ep.evaluate(`(async () => {
    document.getElementById('del-overlay')?.classList.remove('active');
    const mat = () => ['spel-video', 'spel-delar'].map(id => {
      const r = document.getElementById(id).getBoundingClientRect(); return Math.round(r.width) + 'x' + Math.round(r.height); });
    const ut = [mat()];
    document.querySelector('#utforska-val [data-utforska="huvudstad"]').click();
    await new Promise(r => setTimeout(r, 200));
    ut.push(mat());
    return ut;
  })()`);
  ok('v104: ▶ och 🧩 i sidhuvudet förblir runda när det är trångt',
    runda.flat().every(m => m === '28x28'), JSON.stringify(runda));
  await ep.close();
  const syns = [], tavlor = [];
  // (v105: även Flaggor, där flaggtavlan täcker kartan och växeln har tre
  // knappar, och 360 × 540 — en telefon med webbläsarens fält — där
  // Flaggor har en egen fast höjd under 560 px)
  for (const [w, h, lagen] of [[375, 667], [320, 640], [320, 568], [360, 540, ['land', 'flagga']]]) {
    for (const fraga of lagen || ['land', 'huvudstad', 'flagga']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
      const mp = await ctx.newPage();
      await mp.addInitScript(INIT_LS + `; localStorage.setItem('utforska-fraga','${fraga}')`);
      await mp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
      await mp.waitForFunction(klar + (fraga === 'huvudstad' ? ' && utforskStadLage()'
        : fraga === 'flagga' ? " && document.body.classList.contains('flaggtavla') && !!document.querySelector('#flaggtavla .tavla-ruta')" : ''),
        null, { timeout: 30000 });
      await mp.evaluate('document.fonts.ready.then(() => 0)');
      await mp.waitForTimeout(800);
      syns.push(await mp.evaluate(`(() => {
        const pc = document.querySelector('.info-panel-content').getBoundingClientRect();
        const t = document.querySelector('#info-default p').getBoundingClientRect();
        const rad = document.getElementById('utforsk-bild-rad');
        const el = document.querySelector('.info-panel-content');
        return { vy: '${w}x${h} ${fraga}', inne: t.top >= pc.top - 1 && t.bottom <= pc.bottom + 1 && t.height > 10,
          rullar: el.scrollHeight > el.clientHeight + 1, rad: getComputedStyle(rad).display !== 'none' };
      })()`));
      if (fraga === 'flagga') {
        // flaggtavlan: rubrikraden (Landinformation + tre knappar) på en rad,
        // tavlan ovanför panelen, pilen fri från ?-knappen — och panelen
        // behåller sin höjd när tipset byts mot kortet (tavlan har en egen
        // fast höjd, v105 och v107), så att tavlan står still
        const hojd = `(() => Math.round(document.getElementById('info-panel').getBoundingClientRect().height)
          + ':' + getComputedStyle(document.getElementById('flaggtavla')).getPropertyValue('--h'))()`;
        const fore = await mp.evaluate(hojd);
        const rubrik = await mp.evaluate(`(() => {
          const hd = document.querySelector('#explore-ui .info-header'), h2 = hd.querySelector('h2');
          const k = [...hd.querySelectorAll('.fraga-btn')].filter(b => b.offsetParent).map(b => b.getBoundingClientRect());
          const hr = hd.getBoundingClientRect(), h2r = h2.getBoundingClientRect();
          const pil = document.querySelector('#info-default .arrow-icon').getBoundingClientRect();
          const hj = document.getElementById('spel-hjalp').getBoundingClientRect();
          return { tre: hd.classList.contains('tre-val') && k.length === 3, helRubrik: h2.scrollWidth <= h2.clientWidth + 1,
            enRad: k.every(r => Math.abs(r.top - k[0].top) < 2 && r.right <= hr.right + 1) && h2r.bottom > k[0].top && h2r.top < k[0].bottom,
            tavlaOvan: document.getElementById('flaggtavla').getBoundingClientRect().bottom
              <= document.getElementById('info-panel').getBoundingClientRect().top + 1,
            pilFri: !pil.width || pil.right <= hj.left || pil.left >= hj.right || pil.bottom <= hj.top || pil.top >= hj.bottom,
            text: document.querySelector('#info-default p').textContent };
        })()`);
        await mp.evaluate("document.querySelector('#flaggtavla .tavla-ruta').click()");
        await mp.waitForFunction("document.getElementById('info-card').classList.contains('active')", null, { timeout: 5000 }).catch(() => {});
        await mp.waitForTimeout(400);
        tavlor.push({ vy: `${w}x${h}`, ...rubrik, fore, efter: await mp.evaluate(hojd) });
      }
      await ctx.close();
    }
  }
  ok('v104: mobilen visar Utforskas tips i panelen, även med landbildsknappen',
    syns.length === 11 && syns.every(v => v.inne && !v.rullar && v.rad === v.vy.endsWith('huvudstad')), JSON.stringify(syns));
  ok('v105: Utforska + Flaggor på mobilen — tipset, tre knappar på en rad och tavlan som står still',
    tavlor.length === 4 && tavlor.every(v => v.tre && v.helRubrik && v.enRad && v.tavlaOvan && v.pilFri
      && /flagga/.test(v.text) && v.fore === v.efter), JSON.stringify(tavlor));
} catch (e) {
  ok('v104: lägesknapparna står still när tipset i sidhuvudet byter längd', false, String(e).slice(0, 160));
}

// ── v105: flaggorna under v104:s fasta tips i sidhuvudet ──
// Lägesknapparna står still också när Utforska byter Länder → Flaggor →
// Huvudstäder (flaggtavlan tar kartans plats) och när quizen byter till
// Flaggor, och Bildquiz + Flaggors tips ryms på en rad i den fasta bredden.
// Varje läge i Utforska har sina egna texter, hur man än växlar.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','land'); localStorage.setItem('utforska-fraga','land')";
  const klar = "document.getElementById('spel-load').style.display === 'none' && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal') && !!aktivSlug";
  const UTF_TEXTER = {
    land: ['Klicka på ett land på globen<br>för att se dess form och<br>läsa om det!', 'Klicka på ett land'],
    // (v121: en kort rad för låga telefoner och videolänken, CSS väljer)
    huvudstad: ['<span class="hs-tips-lang">Klicka på en vit cirkel<br>för att upptäcka huvudstaden!</span>'
      + '<span class="hs-tips-kort">Klicka på en vit cirkel!</span><br><button type="button" class="hs-video-lank">Se en video om hur det funkar.</button>',
      'Klicka på en vit cirkel för att upptäcka huvudstaden'],
    flagga: ['Klicka på en flagga<br>för att läsa om landet<br>och se Jonas minnesbild!', 'Klicka på en flagga'],
  };
  const still = [];
  for (const [w, h] of [[1100, 750], [960, 760]]) {
    const dp = await browser.newPage({ viewport: { width: w, height: h } });
    await dp.addInitScript(INIT_LS);
    await dp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
    await dp.waitForFunction(klar, null, { timeout: 30000 });
    still.push(await dp.evaluate(`(async () => {
      const vila = ms => new Promise(r => setTimeout(r, ms));
      const tills = async (f, ms) => { for (let t = 0; t < ms && !f(); t += 100) await vila(100); };
      const vanster = () => Math.round(document.querySelector('header .mode-toggle').getBoundingClientRect().left);
      const tips = () => document.getElementById('header-hint');
      const tavla = () => document.body.classList.contains('flaggtavla');
      await document.fonts.ready;
      for (let i = 0, fore = null, lika = 0; i < 60 && lika < 5; i++) {
        await vila(100); const x = vanster(); lika = x === fore ? lika + 1 : 0; fore = x;
      }
      const enRad = Math.round(tips().getBoundingClientRect().height);
      const ut = { vy: '${w}x${h}', utforska: [vanster()], bildquiz: [], seterra: [], texter: [] };
      // Utforskas texter: platshållarens tips i panelen och sidhuvudets tips
      const text = vantat => ut.texter.push([vantat, document.querySelector('#info-default p').innerHTML, tips().textContent]);
      text('land');
      const valj = async (sel, f) => { document.querySelector(sel).click(); await tills(f, 3000); await vila(300); };
      await valj('#utforska-val [data-utforska="flagga"]', tavla); ut.utforska.push(vanster()); ut.tavla = tavla();
      ut.tipsFlaggor = tips().textContent; text('flagga');
      await valj('#utforska-val [data-utforska="huvudstad"]', () => !tavla()); ut.utforska.push(vanster()); text('huvudstad');
      await valj('#utforska-val [data-utforska="land"]', () => true); ut.utforska.push(vanster()); text('land');
      for (const m of ['bildquiz', 'seterra']) {
        await valj('.mode-btn[data-mode="' + m + '"]', () => true); ut[m].push(vanster());
        await valj('#fraga-val [data-fraga="huvudstad"]', () => true); ut[m].push(vanster());
        await valj('#fraga-val [data-fraga="flagga"]', tavla); ut[m].push(vanster());
        if (m === 'bildquiz') ut.bildquizTips = [tips().textContent, Math.round(tips().getBoundingClientRect().height), enRad];
        await valj('#fraga-val [data-fraga="land"]', () => !tavla());
      }
      // tillbaka till Utforska, fram och tillbaka mellan lägena, och via
      // quizet: varje läge sätter sina egna texter (uppdateraUtforskStader)
      await valj('.mode-btn[data-mode="explore"]', () => true); text('land');
      for (const [val, f] of [['flagga', tavla], ['huvudstad', () => !tavla()], ['flagga', tavla], ['land', () => !tavla()],
        ['huvudstad', () => true], ['land', () => true], ['flagga', tavla]]) {
        await valj('#utforska-val [data-utforska="' + val + '"]', f); text(val);
      }
      await valj('.mode-btn[data-mode="seterra"]', () => true);
      await valj('.mode-btn[data-mode="explore"]', tavla); text('flagga');
      await valj('#utforska-val [data-utforska="huvudstad"]', () => !tavla());
      await valj('.mode-btn[data-mode="bildquiz"]', () => true);
      await valj('.mode-btn[data-mode="explore"]', () => true); text('huvudstad');
      return ut;
    })()`));
    await dp.close();
  }
  const spann = a => Math.max(...a) - Math.min(...a);
  ok('v105: lägesknapparna står still när Utforska byter Länder → Flaggor → Huvudstäder, och i flaggquizen',
    still.length === 2 && still.every(v => v.tavla && v.tipsFlaggor === 'Klicka på en flagga' && v.utforska.length === 4
      && spann(v.utforska) <= 3 && v.bildquiz.length === 3 && spann(v.bildquiz) <= 3
      && v.seterra.length === 3 && spann(v.seterra) <= 3), JSON.stringify(still));
  ok('v105: Utforskas tips i panelen och sidhuvudet följer läget (Länder, Huvudstäder, Flaggor), hur man än växlar',
    still.every(v => v.texter.length === 14 && v.texter.every(([l, p, t]) => p === UTF_TEXTER[l][0] && t === UTF_TEXTER[l][1])),
    JSON.stringify(still.map(v => [v.texter.length, v.texter.filter(([l, p, t]) => p !== UTF_TEXTER[l][0] || t !== UTF_TEXTER[l][1])])));
  ok('v105: Bildquiz + Flaggors tips i sidhuvudet ryms på en rad (1100 och 960 px)',
    still.every(v => v.bildquizTips[0] === 'Klicka på rätt flagga – den blir Jonas minnesbild!'
      && v.bildquizTips[1] <= v.bildquizTips[2] + 1), JSON.stringify(still.map(v => v.bildquizTips)));
  // pekplatta på tvären (hover: none, > 900 px): ingen pekaretikett, så
  // frågan står i sidhuvudets fasta tips — på en rad även för de längsta namnen
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, isMobile: true, hasTouch: true });
  const tp = await ctx.newPage();
  await tp.addInitScript(INIT_LS.replace("'quiz-fraga','land'", "'quiz-fraga','flagga'"));
  await tp.goto(BASE + '/glob.html?region=afrika', { waitUntil: 'domcontentloaded' });
  await tp.waitForFunction(klar + " && aktivSlug === 'afrika'", null, { timeout: 30000 });
  const platta = await tp.evaluate(`(async () => {
    const vila = ms => new Promise(r => setTimeout(r, ms));
    document.getElementById('del-overlay')?.classList.remove('active');
    await document.fonts.ready;
    document.querySelector('.mode-btn[data-mode="seterra"]').click();
    for (let t = 0; t < 8000 && !(seterraTarget && document.body.classList.contains('flaggtavla')); t += 100) await vila(100);
    const hh = document.getElementById('header-hint');
    const ut = { hover: matchMedia('(hover: none)').matches, namn: [] };
    const fraga = c => { seterraQueue.push(c); nextSeterraTarget(); const r = hh.getBoundingClientRect();
      return [c.name, hh.textContent, Math.round(r.height)]; };
    ut.kort = fraga(COUNTRIES.find(c => c.name === 'Kenya'));
    for (const c of [...COUNTRIES].sort((a, b) => b.name.length - a.name.length).slice(0, 3)) ut.namn.push(fraga(c));
    return ut;
  })()`);
  ok('v105: flaggquizets fråga i sidhuvudet på en pekplatta (1024 px) ryms på en rad',
    platta.hover && platta.kort[1] === 'Klicka på Kenya' && platta.namn.length === 3
      && platta.namn.every(([n, t, h]) => n.length >= 19 && t === 'Klicka på ' + n && h === platta.kort[2]), JSON.stringify(platta));
  await ctx.close();
} catch (e) {
  ok('v105: lägesknapparna står still när Utforska byter Länder → Flaggor → Huvudstäder, och i flaggquizen', false, String(e).slice(0, 160));
}

// ── v105: mobilens flaggquiz — långa namn och rubrikraden ──
// 320 px: ett långt namn (Centralafrikanska, Ekvatorialguinea) gick in under
// Visa ledtråd och Demokratiska Republiken Kongo blev tre rader: de får ett
// mindre typsnitt. 390 × 844: efter ett fel räckte panelen inte till för att
// skrolla bort hela rubrikraden (10 px av växeln syntes ovanför frågan).
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','flagga'); localStorage.setItem('utforska-fraga','land')";
  const klar = "document.getElementById('spel-load').style.display === 'none' && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal') && aktivSlug === 'afrika'";
  const flaggquiz = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    await mp.addInitScript(INIT_LS);
    await mp.goto(BASE + '/glob.html?region=afrika', { waitUntil: 'domcontentloaded' });
    await mp.waitForFunction(klar, null, { timeout: 30000 });
    await mp.evaluate(`(async () => {
      document.getElementById('del-overlay')?.classList.remove('active');
      await document.fonts.ready;
      await laddaFlaggbilder();
      document.querySelector('.mode-btn[data-mode="seterra"]').click();
    })()`);
    await mp.waitForFunction("document.body.classList.contains('flaggtavla') && !!seterraTarget", null, { timeout: 10000 });
    return [ctx, mp];
  };
  let [ctx, mp] = await flaggquiz(320, 568);
  const namn = await mp.evaluate(`(() => {
    const el = document.getElementById('seterra-target-name');
    const knapp = document.querySelector('#seterra-game .seterra-target .hint-btn');
    const ut = [];
    for (const n of ['Centralafrikanska Republiken', 'Ekvatorialguinea', 'Elfenbenskusten', 'Demokratiska Republiken Kongo', 'Kenya']) {
      const c = COUNTRIES.find(c => c.name === n);
      if (!c) { ut.push([n, 'saknas']); continue; }
      seterraQueue.push(c); nextSeterraTarget();
      const r = el.getBoundingClientRect();
      ut.push([n, el.classList.contains('langt'), el.scrollWidth <= el.clientWidth + 1,
        Math.round(r.height / parseFloat(getComputedStyle(el).lineHeight)), r.right <= knapp.getBoundingClientRect().left + 1]);
    }
    return ut;
  })()`);
  ok('v105: långa namn i mobilens flaggquiz ryms bredvid Visa ledtråd, på högst två rader (320 px)',
    namn.length === 5 && namn.every(([n, langt, ryms, rader, fri]) => ryms === true && rader <= 2 && fri && langt === (n !== 'Kenya')),
    JSON.stringify(namn));
  await ctx.close();
  [ctx, mp] = await flaggquiz(390, 844);
  // samma fråga, fel svar på några olika flaggor: rubrikraden står hel
  // eller är helt bortskrollad, och svaret syns helt under frågan
  const rubrik = await mp.evaluate(`(async () => {
    const vila = ms => new Promise(r => setTimeout(r, ms));
    const bildruta = () => new Promise(r => requestAnimationFrame(() => r()));
    const rulla = document.querySelector('#seterra-ui').closest('.info-panel-content');
    const hdr = document.querySelector('#seterra-ui > .info-header');
    const mal = document.querySelector('#seterra-game .seterra-target');
    const stilla = async () => {
      const slut = performance.now() + 2500;
      let fore = rulla.scrollTop, lika = 0;
      while (lika < 3 && performance.now() < slut) {
        await bildruta();
        lika = rulla.scrollTop === fore ? lika + 1 : 0;
        fore = rulla.scrollTop;
      }
    };
    // först ett rätt svar: panelen skrollar rubrikraden ur sikte. Sedan fel
    // svar på en annan fråga, vars rutor (Det var …) är nästan lika höga
    const fraga = n => { seterraQueue.push(COUNTRIES.find(c => c.name === n)); nextSeterraTarget(); };
    fraga('Kenya');
    document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + seterraTarget.gid + '"]').click();
    await vila(900);
    await stilla();
    fraga('Tanzania');
    const ut = [];
    for (const n of ['Burundi', 'Rwanda', 'Egypten', 'Ghana', 'Nigeria']) {
      const c = COUNTRIES.find(c => c.name === n);
      if (!c) { ut.push({ n, saknas: true }); continue; }
      document.querySelector('#flaggtavla .tavla-ruta[data-gid="' + c.gid + '"]').click();
      await vila(400);
      for (const img of seterraFeedback.querySelectorAll('img')) {
        if (!img.complete) await new Promise(r => { img.addEventListener('load', r, { once: true }); img.addEventListener('error', r, { once: true }); setTimeout(r, 3000); });
      }
      await vila(300);
      await stilla();
      const p = rulla.getBoundingClientRect(), fb = seterraFeedback.getBoundingClientRect();
      const kant = Math.round(hdr.getBoundingClientRect().bottom - p.top + rulla.scrollTop), s = Math.round(rulla.scrollTop);
      ut.push({ n, s, kant, luft: document.getElementById('seterra-game').style.paddingBottom, hel: s === 0 || s >= kant - 1,
        svar: fb.top >= mal.getBoundingClientRect().bottom - 1 && fb.bottom <= p.bottom + 1 });
    }
    return ut;
  })()`);
  ok('v105: mobilens flaggquiz kapar aldrig rubrikraden efter ett fel (390 × 844)',
    rubrik.length === 5 && rubrik.every(l => l.hel && l.svar) && rubrik.some(l => l.s > 0), JSON.stringify(rubrik));
  await ctx.close();
} catch (e) {
  ok('v105: långa namn i mobilens flaggquiz ryms bredvid Visa ledtråd, på högst två rader (320 px)', false, String(e).slice(0, 160));
}

// ── v106: Utforskas panel har samma höjd före och efter första klicket ──
// Tipset före första klicket är lägre än landkortet efter. Panelen får inte
// växa vid klicket (då krymper kartan och globen hoppar), och på låga
// skärmar (Safari på små telefoner) ska tipset ändå synas ovanför sidfoten.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')";
  const ut = [];
  for (const [w, h] of [[390, 844], [375, 548], [360, 540]]) {
    for (const fraga of ['land', 'huvudstad']) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
      const mp = await ctx.newPage();
      await mp.addInitScript(INIT_LS + `; localStorage.setItem('utforska-fraga','${fraga}')`);
      await mp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
      await mp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && HUVUDSTAD.size > 0"
        + " && !!map.getLayer('stad-mal') && typeof aktivSlug === 'string' && !!aktivSlug"
        + (fraga === 'huvudstad' ? ' && utforskStadLage()' : ''), null, { timeout: 30000 });
      await mp.evaluate('document.fonts.ready.then(() => 0)');
      await mp.waitForTimeout(800);
      const fore = await mp.evaluate(`(() => {
        const pc = document.querySelector('.info-panel-content').getBoundingClientRect();
        const t = document.querySelector('#info-default p').getBoundingClientRect();
        const c = COUNTRIES.find(x => x.namnSv === 'Brasilien'), r = map.getCanvas().getBoundingClientRect();
        const ll = '${fraga}' === 'huvudstad' ? stadPunkt.get(c.gid) : { lng: -50, lat: -10 };
        const s = map.project([ll.lng, ll.lat]);
        return { karta: map.getCanvas().clientHeight, inne: t.top >= pc.top - 1 && t.bottom <= pc.bottom + 1 && t.height > 10,
          x: r.left + s.x, y: r.top + s.y };
      })()`);
      await mp.mouse.click(fore.x, fore.y);
      await mp.waitForTimeout(800);
      const efter = await mp.evaluate(`({ karta: map.getCanvas().clientHeight,
        kort: getComputedStyle(document.getElementById('info-default')).display === 'none' })`);
      ut.push({ vy: `${w}x${h} ${fraga}`, inne: fore.inne, karta: [fore.karta, efter.karta], kort: efter.kort });
      await ctx.close();
    }
  }
  ok('v106: Utforska på mobilen: tipset syns och kartan står still vid första klicket',
    ut.length === 6 && ut.every(v => v.inne && v.kort && Math.abs(v.karta[0] - v.karta[1]) <= 1), JSON.stringify(ut));
} catch (e) {
  ok('v106: Utforska på mobilen: tipset syns och kartan står still vid första klicket', false, String(e).slice(0, 160));
}

// ── v107: v106:s fasta Utforska-höjd och flaggtavlan ihop ──
// Låga telefoner (≤400 px bred, under 560 px hög): Flaggor har samma fasta
// höjd som Länder och Huvudstäder (192 px), så att flaggtipset syns även på
// 320 × 460 (med 34vh låg sista raden under sidfoten) och panelen står still
// när man byter läge. Efter Flaggor står globen still vid första klicket i
// Länder och Huvudstäder (v106:s mål), med sidhuvudets ResizeObserver igång.
try {
  const INIT_LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','land'); localStorage.setItem('utforska-fraga','flagga')";
  const klar = "document.getElementById('spel-load').style.display === 'none' && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal') && !!aktivSlug"
    + " && document.body.classList.contains('flaggtavla') && !!document.querySelector('#flaggtavla .tavla-ruta')";
  const LAGE = `(() => {
    const pc = document.querySelector('.info-panel-content').getBoundingClientRect();
    const def = document.getElementById('info-default'), t = document.querySelector('#info-default p').getBoundingClientRect();
    const el = document.querySelector('.info-panel-content');
    return { panel: Math.round(document.getElementById('info-panel').getBoundingClientRect().height),
      karta: map.getCanvas().clientHeight, h: getComputedStyle(document.getElementById('flaggtavla')).getPropertyValue('--h'),
      tips: getComputedStyle(def).display !== 'none' && t.top >= pc.top - 1 && t.bottom <= pc.bottom + 1 && t.height > 10
        && el.scrollHeight <= el.clientHeight + 1,
      kort: document.getElementById('info-card').classList.contains('active') };
  })()`;
  const ut = [];
  for (const [w, h] of [[320, 460], [360, 540], [390, 844]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    await mp.addInitScript(INIT_LS);
    await mp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
    await mp.waitForFunction(klar, null, { timeout: 30000 });
    await mp.evaluate('document.fonts.ready.then(() => 0)');
    await mp.waitForTimeout(800);
    const valj = async (val) => {
      await mp.evaluate(`document.querySelector('#utforska-val [data-utforska="${val}"]').click()`);
      await mp.waitForFunction(val === 'flagga' ? "document.body.classList.contains('flaggtavla') && !!document.querySelector('#flaggtavla .tavla-ruta')"
        : `!document.body.classList.contains('flaggtavla') && ${val === 'huvudstad' ? '' : '!'}utforskStadLage()`, null, { timeout: 10000 });
      await mp.waitForTimeout(600);
    };
    // klick på globen (Brasilien eller Brasília), före och efter
    const globen = async (fraga) => {
      const fore = await mp.evaluate(LAGE);
      const xy = await mp.evaluate(`(() => {
        const c = COUNTRIES.find(x => x.namnSv === 'Brasilien'), r = map.getCanvas().getBoundingClientRect();
        const ll = '${fraga}' === 'huvudstad' ? stadPunkt.get(c.gid) : { lng: -50, lat: -10 };
        const s = map.project([ll.lng, ll.lat]);
        return { x: r.left + s.x, y: r.top + s.y };
      })()`);
      await mp.mouse.click(xy.x, xy.y);
      await mp.waitForTimeout(800);
      return [fore, await mp.evaluate(LAGE)];
    };
    const v = { vy: `${w}x${h}` };
    v.flagga = await mp.evaluate(LAGE);
    await valj('land'); v.land = await globen('land');
    await valj('flagga'); v.flagga2 = await mp.evaluate(LAGE);
    await valj('huvudstad'); v.huvudstad = await globen('huvudstad');
    await valj('flagga');
    await mp.evaluate("document.querySelector('#flaggtavla .tavla-ruta').click()");
    await mp.waitForFunction("document.getElementById('info-card').classList.contains('active')", null, { timeout: 5000 }).catch(() => {});
    await mp.waitForTimeout(600);
    v.flaggaKort = await mp.evaluate(LAGE);
    ut.push(v);
    await ctx.close();
  }
  ok('v107: Utforska + Flaggor på låga telefoner har Länders höjd, och flaggtipset syns (320 × 460, 360 × 540)',
    ut.length === 3 && ut.every(v => v.flagga.tips && v.flaggaKort.kort && v.flaggaKort.panel === v.flagga.panel && v.flaggaKort.h === v.flagga.h
      && v.flagga2.panel === v.flagga.panel && (v.vy === '390x844' || v.flagga.panel === v.land[0].panel)), JSON.stringify(ut));
  ok('v107: efter Flaggor står globen still vid första klicket i Länder och Huvudstäder',
    ut.length === 3 && ut.every(v => [v.land, v.huvudstad].every(([f, e]) => f.tips && e.kort && Math.abs(f.karta - e.karta) <= 1)),
    JSON.stringify(ut.map(v => [v.vy, v.land.map(x => x.karta), v.huvudstad.map(x => x.karta)])));
} catch (e) {
  ok('v107: Utforska + Flaggor på låga telefoner har Länders höjd, och flaggtipset syns (320 × 460, 360 × 540)', false, String(e).slice(0, 160));
}

// ── v107: granskningen — flaggquizens fråga och flaggornas Utforska på låga skärmar ──
// Flaggquizen på låga telefoner på höjden (375 × 548: iPhone SE i Safari):
// panelen var 30vh och frågan stod under sidfoten, och ?-knappen låg över
// namnet. Nu syns namnet före första svaret, fritt från ?-knappen också på
// två rader, och panelen och tavlan står still efter svaret. Utforska +
// Flaggor har Länders höjd också mellan 401 och 900 px bredd (401 × 559:
// tavlan hoppade 1,4 px vid första klicket), och en höjd mellan 559 och
// 560 px (zoom) faller inte mellan reglerna (då blev panelen 30vh och
// tipset kapades).
try {
  const INIT = (q, u) => `localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','${q}'); localStorage.setItem('utforska-fraga','${u}')`;
  const klar = "document.getElementById('spel-load').style.display === 'none' && HUVUDSTAD.size > 0 && !!map.getLayer('stad-mal') && !!aktivSlug";
  const tavlaKlar = " && document.body.classList.contains('flaggtavla') && !!document.querySelector('#flaggtavla .tavla-ruta')";
  const FRAGA = `(() => {
    const r = el => el.getBoundingClientRect();
    const pc = r(document.querySelector('.info-panel-content')), n = r(document.getElementById('seterra-target-name'));
    const hj = r(document.getElementById('spel-hjalp'));
    return { panel: Math.round(r(document.getElementById('info-panel')).height * 100) / 100,
      tavla: Math.round(r(document.getElementById('flaggtavla')).height * 100) / 100,
      syns: n.height > 10 && n.top >= pc.top - 1 && n.bottom <= pc.bottom + 1,
      fri: n.bottom <= hj.top || n.left >= hj.right,
      namn: document.getElementById('seterra-target-name').textContent + ' ' + Math.round(n.bottom) + '/' + Math.round(hj.top) };
  })()`;
  const quiz = [];
  for (const [w, h, lage] of [[320, 460, 'seterra'], [375, 548, 'bildquiz'], [412, 540, 'seterra']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    await mp.addInitScript(INIT('flagga', 'land'));
    await mp.goto(BASE + '/glob.html?region=afrika', { waitUntil: 'domcontentloaded' });
    await mp.waitForFunction(klar + " && aktivSlug === 'afrika'", null, { timeout: 30000 });
    await mp.evaluate("document.getElementById('del-overlay')?.classList.remove('active'); document.fonts.ready.then(() => 0)");
    await mp.evaluate(`document.querySelector('.mode-btn[data-mode="${lage}"]').click()`);
    await mp.waitForFunction('!!seterraTarget' + tavlaKlar, null, { timeout: 10000 });
    await mp.waitForTimeout(800);
    const v = { vy: `${w}x${h} ${lage}`, fore: [] };
    // före första svaret: ett namn på en rad och två på två rader
    for (const n of ['Kenya', 'Centralafrikanska Republiken', 'Demokratiska Republiken Kongo']) {
      await mp.evaluate(`seterraQueue.push(COUNTRIES.find(c => c.name === '${n}')); nextSeterraTarget()`);
      await mp.waitForTimeout(150);
      v.fore.push(await mp.evaluate(FRAGA));
    }
    // fel svar (en annan flagga): svaret visas, panelen och tavlan står still
    await mp.evaluate("[...document.querySelectorAll('#flaggtavla .tavla-ruta')].find(r => r.dataset.gid !== String(seterraTarget.gid)).click()");
    await mp.waitForTimeout(900);
    v.efter = await mp.evaluate(FRAGA);
    quiz.push(v);
    await ctx.close();
  }
  ok('v107: flaggquizens fråga syns före första svaret på låga telefoner, fri från ?-knappen (320 × 460, 375 × 548, 412 × 540)',
    quiz.length === 3 && quiz.every(v => v.fore.length === 3 && v.fore.every(f => f.syns && f.fri && f.panel === v.efter.panel && f.tavla === v.efter.tavla)
      && v.efter.syns && v.efter.fri), JSON.stringify(quiz));
  // Utforska 401 × 559: Flaggor som Länder, före och efter första klicket
  const ctx = await browser.newContext({ viewport: { width: 401, height: 559 }, isMobile: true, hasTouch: true });
  const mp = await ctx.newPage();
  await mp.addInitScript(INIT('land', 'flagga'));
  await mp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await mp.waitForFunction(klar + tavlaKlar, null, { timeout: 30000 });
  await mp.evaluate('document.fonts.ready.then(() => 0)');
  await mp.waitForTimeout(800);
  const P = "Math.round(document.getElementById('info-panel').getBoundingClientRect().height * 100) / 100";
  const bred = { flagga: await mp.evaluate(P) };
  await mp.evaluate("document.querySelector('#flaggtavla .tavla-ruta').click()");
  await mp.waitForFunction("document.getElementById('info-card').classList.contains('active')", null, { timeout: 5000 }).catch(() => {});
  await mp.waitForTimeout(600);
  bred.flaggaKort = await mp.evaluate(P);
  await mp.evaluate(`document.querySelector('#utforska-val [data-utforska="land"]').click()`);
  await mp.waitForFunction("!document.body.classList.contains('flaggtavla')", null, { timeout: 10000 });
  await mp.waitForTimeout(600);
  bred.land = await mp.evaluate(P);
  await ctx.close();
  // 559,5 px hög (zoom): glob.html i en iframe med zoom 2, där sidan blir
  // 360 × 559,5 css-px stor
  const zctx = await browser.newContext({ viewport: { width: 800, height: 1200 }, isMobile: true, hasTouch: true });
  const zp = await zctx.newPage();
  await zp.addInitScript(INIT('land', 'flagga'));
  // samma ursprung som spelet först (annars nekas iframen localStorage)
  await zp.goto(BASE + '/finns-inte.html', { waitUntil: 'domcontentloaded' });
  await zp.setContent(`<body style="margin:0"><iframe id="f" src="${BASE}/glob.html?region=sydamerika" style="border:0;width:360px;height:559.5px;zoom:2"></iframe></body>`);
  const zf = await (await zp.$('#f')).contentFrame();
  await zf.waitForFunction(klar + tavlaKlar, null, { timeout: 30000 });
  await zf.evaluate('document.fonts.ready.then(() => 0)');
  await zp.waitForTimeout(800);
  const zoom = await zf.evaluate(`(() => { const pc = document.querySelector('.info-panel-content');
    return { glapp: !matchMedia('(max-height: 559px)').matches && !matchMedia('(min-height: 560px)').matches,
      panel: Math.round(document.getElementById('info-panel').getBoundingClientRect().height), tips: pc.scrollHeight <= pc.clientHeight + 1 }; })()`);
  await zctx.close();
  ok('v107: Utforska + Flaggor har Länders höjd också på 401 × 559 och 559,5 px höjd (zoom), och flaggtipset syns',
    bred.flagga === bred.land && bred.flaggaKort === bred.flagga && zoom.glapp && zoom.panel === 192 && zoom.tips,
    JSON.stringify({ bred, zoom }));
} catch (e) {
  ok('v107: flaggquizens fråga syns före första svaret på låga telefoner, fri från ?-knappen (320 × 460, 375 × 548, 412 × 540)', false, String(e).slice(0, 160));
}

// ── v108: ▶ spelar Jonas huvudstadsvideo när Huvudstäder är valt ──
// Jonas egna filmer för ett val (VAL_VIDEO): i Sydamerika spelar ▶ i
// sidhuvudet huvudstadsvideon så länge Huvudstäder är valt, i Utforska och
// i quizen, med ett 🏛️-märke. Länder och världsdelar utan egen film har
// världsdelens film som förut.
try {
  // (i try: init-skriptet körs även i videons iframe, där localStorage är spärrat)
  const INIT_LS = "try { localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('utforska-fraga','huvudstad'); localStorage.setItem('quiz-fraga','land') } catch (e) {}";
  const vp = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  // klicken på ▶ sätter iframens src: YouTube laddas aldrig i testerna
  await vp.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
  const vFel = [];
  vp.on('pageerror', e => vFel.push(String(e)));
  await vp.addInitScript(INIT_LS);
  await vp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await vp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && typeof aktivSlug === 'string'"
    + " && !!aktivSlug && utforskStadLage()", null, { timeout: 30000 });
  await vp.waitForTimeout(500);
  const steg = await vp.evaluate(`(async () => {
    const vila = ms => new Promise(r => setTimeout(r, ms));
    const k = document.getElementById('spel-video');
    const st = () => [k.style.display === 'none' ? 'dold' : 'syns', k.dataset.video, k.dataset.val || '',
      getComputedStyle(k, '::after').content, k.title];
    const ut = { utfStad: st() };
    document.querySelector('#utforska-val [data-utforska="land"]').click(); await vila(200); ut.utfLand = st();
    document.querySelector('#utforska-val [data-utforska="huvudstad"]').click(); await vila(200);
    document.querySelector('.mode-btn[data-mode="bildquiz"]').click(); await vila(300); ut.bildLand = st();
    document.querySelector('#fraga-val [data-fraga="huvudstad"]').click(); await vila(300); ut.bildStad = st();
    k.click(); await vila(100);
    ut.film = document.getElementById('video-iframe').src;
    document.getElementById('video-stang').click();
    document.querySelector('.mode-btn[data-mode="seterra"]').click(); await vila(300); ut.klassStad = st();
    document.querySelector('#fraga-val [data-fraga="land"]').click(); await vila(300); ut.klassLand = st();
    return ut;
  })()`);
  const HS = 'XXEq3nzAEWc', SYD = 'iyU2bR1MsQ8';
  const ar = (v, film, val) => v[0] === 'syns' && v[1] === film && v[2] === val
    && (val ? v[3].includes('🏛') && v[4].includes('huvudstäder') : v[3] === 'none' && v[4].includes('länder'));
  ok('v108: ▶ spelar huvudstadsvideon i Sydamerika när Huvudstäder är valt',
    ar(steg.utfStad, HS, 'huvudstad') && ar(steg.bildStad, HS, 'huvudstad') && ar(steg.klassStad, HS, 'huvudstad')
    && ar(steg.utfLand, SYD, '') && ar(steg.bildLand, SYD, '') && ar(steg.klassLand, SYD, '')
    && steg.film.includes('/embed/' + HS + '?') && !/[?&]start=/.test(steg.film), JSON.stringify(steg));
  // Europa har ingen egen huvudstadsfilm: världsdelens film även i Huvudstäder
  await vp.evaluate('tillbakaTillStart()');
  await vp.waitForTimeout(300);
  await vp.evaluate("gaTillRegion('europa')");
  await vp.waitForFunction("aktivSlug === 'europa' && utforskStadLage()", null, { timeout: 30000 });
  await vp.waitForTimeout(300);
  const eu = await vp.evaluate(`(() => { const k = document.getElementById('spel-video');
    return [k.style.display === 'none' ? 'dold' : 'syns', k.dataset.video, k.dataset.val || ''] })()`);
  ok('v108: världsdelar utan egen huvudstadsfilm visar världsdelens film',
    eu[0] === 'syns' && eu[1] === 't_-lDvNDF5g' && eu[2] === '', JSON.stringify(eu));
  // en egen film börjar från början, även i en del av världsdelen där
  // världsdelens film hoppar till delens avsnitt (Östeuropa: 456 s).
  // Europa har ingen egen huvudstadsfilm, så testet lägger till en.
  await vp.goto(BASE + '/glob.html?region=europa&del=ost', { waitUntil: 'domcontentloaded' });
  await vp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'europa'"
    + " && utforskStadLage()", null, { timeout: 30000 });
  await vp.waitForTimeout(300);
  const del = await vp.evaluate(`(async () => {
    const vila = ms => new Promise(r => setTimeout(r, ms));
    const k = document.getElementById('spel-video'), film = () => document.getElementById('video-iframe').src;
    document.getElementById('del-overlay')?.classList.remove('active');
    VAL_VIDEO.huvudstad.europa = 'EGENFILM_01';
    uppdateraSpelVideo();
    k.click(); await vila(100);
    const egen = film(); document.getElementById('video-stang').click();
    document.querySelector('#utforska-val [data-utforska="land"]').click(); await vila(200);
    k.click(); await vila(100);
    const land = film(); document.getElementById('video-stang').click();
    delete VAL_VIDEO.huvudstad.europa;
    return { start: k.dataset.videostart, egen, land };
  })()`);
  ok('v108: en egen film börjar från början, världsdelens film på delens avsnitt',
    del.start === '456' && del.egen.includes('/embed/EGENFILM_01?') && !/[?&]start=/.test(del.egen)
    && del.land.includes('/embed/t_-lDvNDF5g?') && /[?&]start=456\b/.test(del.land), JSON.stringify(del));
  ok('v108: ▶-växlingen utan JS-fel', vFel.length === 0, vFel.join(' | ').slice(0, 160));
  await vp.close();
} catch (e) {
  ok('v108: ▶ spelar huvudstadsvideon i Sydamerika när Huvudstäder är valt', false, String(e).slice(0, 160));
}

// ── v109: ▶ spelar Jonas flaggvideo när Flaggor är valt ──
// VAL_VIDEO.flagga: i Sydamerika spelar ▶ i sidhuvudet flaggvideon så länge
// Flaggor är valt (Utforska, Bildquiz, Klassiskt Quiz), med ett 🚩-märke
// och från början. Länder har världsdelens film, Huvudstäder
// huvudstadsvideon. Vägarna som byter valet: Utforskas växel (även Länder ⇄
// Flaggor, där passet står kvar), quizens växel, lägesknapparna, Spela igen,
// Öva på felaktiga, startsidan och en ny världsdel. Andra världsdelar, USA
// och engelska sajten har ▶ som förut. YouTube laddas aldrig (avbryts).
try {
  const INIT = (u, q) => "try { localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej');"
    + ` localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('utforska-fraga','${u}'); localStorage.setItem('quiz-fraga','${q}') } catch (e) {}`;
  const YT = /youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/;
  const fFel = [];
  const nySida = async (u, q) => {
    const p = await browser.newPage({ viewport: { width: 1100, height: 760 } });
    p.on('pageerror', e => fFel.push(String(e)));
    await p.route(YT, r => r.abort());
    await p.addInitScript(INIT(u, q));
    return p;
  };
  const FL = '5i5bADJikwY', HS = 'XXEq3nzAEWc', SYD = 'iyU2bR1MsQ8', EU = 't_-lDvNDF5g';
  // [synlig, film, data-val, märket, titel]
  const ar = (v, film, val) => !!v && v[0] === 'syns' && v[1] === film && v[2] === val
    && (val === 'flagga' ? v[3].includes('🚩') && v[4] === 'Se videon om världsdelens flaggor'
      : val === 'huvudstad' ? v[3].includes('🏛') && v[4] === 'Se videon om världsdelens huvudstäder'
      : v[3] === 'none' && v[4] === 'Se videon om världsdelens länder');
  // klick på ▶: filmen i modalen (iframens src), från början
  const fran = (src, film) => !!src && src.startsWith('https://www.youtube.com/embed/' + film + '?') && !/[?&]start=/.test(src);
  const HJALP = `const vila = ms => new Promise(r => setTimeout(r, ms));
    const k = document.getElementById('spel-video');
    const st = () => [k.style.display === 'none' ? 'dold' : 'syns', k.dataset.video, k.dataset.val || '',
      getComputedStyle(k, '::after').content, k.title];
    const utf = async v => { document.querySelector('#utforska-val [data-utforska="' + v + '"]').click(); await vila(250); };
    const fraga = async v => { document.querySelector('#fraga-val [data-fraga="' + v + '"]').click(); await vila(300); };
    const lage = async v => { document.querySelector('.mode-btn[data-mode="' + v + '"]').click(); await vila(350); };
    const spela = async () => { k.click(); await vila(150);
      const m = document.getElementById('video-modal');
      const r = [getComputedStyle(m).display, document.getElementById('video-iframe').src];
      document.getElementById('video-stang').click(); await vila(100); return r; };`;
  const vp = await nySida('flagga', 'land');
  await vp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await vp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'sydamerika' && HUVUDSTAD.size > 0"
    + " && document.body.classList.contains('flaggtavla') && !!document.querySelector('#flaggtavla .tavla-ruta')", null, { timeout: 30000 });
  await vp.waitForTimeout(500);
  const s = await vp.evaluate(`(async () => { ${HJALP}
    const ut = { utfFlagga: st() };
    // Länder ⇄ Flaggor: passet, kortet och räknaren står kvar
    document.querySelector('#flaggtavla .tavla-ruta').click(); await vila(300);
    const pass = () => [utforskade.size, exploredCountEl.textContent, infoCard.classList.contains('active')];
    ut.passFore = pass();
    await utf('land'); ut.utfLand = st(); ut.passLand = pass();
    await utf('flagga'); ut.utfFlagga2 = st(); ut.passFlagga = pass();
    await utf('huvudstad'); ut.utfStad = st();
    await utf('flagga'); ut.utfFlagga3 = st();
    ut.utfFilm = await spela();
    // quizen (Utforska står på Länder under tiden)
    await utf('land');
    await lage('bildquiz'); ut.bildLand = st();
    await fraga('flagga'); ut.bildFlagga = st();
    ut.bildFilm = await spela();
    await fraga('huvudstad'); ut.bildStad = st();
    await fraga('flagga');
    await lage('seterra'); ut.klassFlagga = st();
    document.getElementById('seterra-restart').click(); await vila(300); ut.klassOmstart = st();
    seterraMissedCountries.add(COUNTRIES[0].gid);
    document.getElementById('seterra-retry').click(); await vila(300); ut.klassOva = [st(), seterraIsRetry, flagglage];
    ut.klassFilm = await spela();
    // lägesknapparna: Utforska visar Länder, quizen Flaggor
    await lage('explore'); ut.utfLand2 = st();
    await lage('seterra'); ut.klassFlagga2 = st();
    await fraga('land'); ut.klassLand = st();
    await fraga('flagga');
    await lage('explore'); await utf('flagga'); ut.utfFlagga4 = st();
    return ut;
  })()`);
  ok('v109: ▶ spelar flaggvideon i Utforska + Flaggor i Sydamerika (🚩, titeln, från början)',
    ar(s.utfFlagga, FL, 'flagga') && ar(s.utfFlagga2, FL, 'flagga') && ar(s.utfFlagga3, FL, 'flagga') && ar(s.utfFlagga4, FL, 'flagga')
    && s.utfFilm[0] === 'flex' && fran(s.utfFilm[1], FL), JSON.stringify(s));
  ok('v109: Utforska Länder ⇄ Flaggor byter film och passet står kvar, Huvudstäder har huvudstadsvideon',
    ar(s.utfLand, SYD, '') && ar(s.utfStad, HS, 'huvudstad') && s.passFore[0] === 1 && s.passFore[2]
    && JSON.stringify(s.passLand) === JSON.stringify(s.passFore) && JSON.stringify(s.passFlagga) === JSON.stringify(s.passFore),
    JSON.stringify([s.utfLand, s.utfStad, s.passFore, s.passLand, s.passFlagga]));
  ok('v109: quizens växel: Flaggor ger flaggvideon i Bildquiz och Klassiskt Quiz, Länder och Huvudstäder sina filmer',
    ar(s.bildLand, SYD, '') && ar(s.bildFlagga, FL, 'flagga') && ar(s.bildStad, HS, 'huvudstad')
    && ar(s.klassFlagga, FL, 'flagga') && ar(s.klassLand, SYD, '')
    && s.bildFilm[0] === 'flex' && fran(s.bildFilm[1], FL) && fran(s.klassFilm[1], FL),
    JSON.stringify([s.bildLand, s.bildFlagga, s.bildStad, s.klassFlagga, s.klassLand, s.bildFilm, s.klassFilm]));
  ok('v109: Spela igen, Öva på felaktiga och lägesknapparna behåller rätt film',
    ar(s.klassOmstart, FL, 'flagga') && ar(s.klassOva[0], FL, 'flagga') && s.klassOva[1] && s.klassOva[2]
    && ar(s.utfLand2, SYD, '') && ar(s.klassFlagga2, FL, 'flagga'),
    JSON.stringify([s.klassOmstart, s.klassOva, s.utfLand2, s.klassFlagga2]));
  // startsidan och en ny världsdel med Flaggor valt i både Utforska och quizen
  await vp.evaluate('tillbakaTillStart()');
  await vp.waitForTimeout(400);
  const start = await vp.evaluate(`(() => { const k = document.getElementById('spel-video');
    return [k.dataset.video, k.dataset.val || '', getComputedStyle(k, '::after').content,
      getComputedStyle(document.querySelector('header')).display, document.body.classList.contains('startlage')]; })()`);
  await vp.evaluate("gaTillRegion('europa')");
  await vp.waitForFunction("aktivSlug === 'europa' && COUNTRIES.length > 0 && utforskVal() === 'flagga'"
    + " && document.body.classList.contains('flaggtavla')", null, { timeout: 30000 });
  await vp.waitForTimeout(400);
  const eu = await vp.evaluate(`(async () => { ${HJALP}
    document.getElementById('del-overlay')?.classList.remove('active');
    const ut = { utf: st() };
    ut.film = await spela();
    await lage('bildquiz'); ut.bild = st(); ut.lage = fragaLage();
    await lage('seterra'); ut.klass = st();
    await lage('explore');
    return ut;
  })()`);
  await vp.evaluate('tillbakaTillStart()');
  await vp.waitForTimeout(400);
  await vp.evaluate("gaTillRegion('sydamerika')");
  await vp.waitForFunction("aktivSlug === 'sydamerika' && COUNTRIES.length > 0 && utforskVal() === 'flagga'", null, { timeout: 30000 });
  await vp.waitForTimeout(400);
  const tillbaka = await vp.evaluate(`(async () => { ${HJALP}
    const ut = { utf: st() };
    await lage('bildquiz'); ut.bild = st();
    await lage('explore');
    return ut;
  })()`);
  ok('v109: startsidan som förut och Sydamerika → Europa med Flaggor valt: Europas film utan märke, tillbaka: flaggvideon',
    start[0] === SYD && start[1] === '' && start[2] === 'none' && start[3] === 'none' && start[4]
    && ar(eu.utf, EU, '') && ar(eu.bild, EU, '') && ar(eu.klass, EU, '') && eu.lage === 'flagga'
    && eu.film[0] === 'flex' && fran(eu.film[1], EU)
    && ar(tillbaka.utf, FL, 'flagga') && ar(tillbaka.bild, FL, 'flagga'),
    JSON.stringify({ start, eu, tillbaka }));
  // en kompisutmaning kan inte spela Flaggor (aktivUtmaning): ▶ har
  // världsdelens film fast Flaggor är sparat i båda växlarna, och
  // flaggvideon kommer tillbaka efteråt. Sydamerika är den enda världsdelen
  // med egna filmer, och utmaningen det enda där valet inte går att spela —
  // utan den här kontrollen gick ett videoVal() som läser de råa önskemålen
  // (villUtforska/villFraga) igenom alla andra.
  const utm = await vp.evaluate(`(async () => { ${HJALP}
    const ut = { vill: [villUtforska, villFraga] };
    aktivUtmaning = { id: 'x', data: { slug: 'sydamerika' } };
    switchMode('seterra', true); await vila(300); ut.klass = st(); ut.lage = fragaLage();
    switchMode('explore', true); await vila(300); ut.utf = st(); ut.utfVal = utforskVal();
    aktivUtmaning = null;
    switchMode('seterra', true); await vila(300); ut.klassEfter = st();
    switchMode('explore', true); await vila(300); ut.utfEfter = st();
    // en film utan titel i VAL_VIDEO_TITEL: världsdelens titel, aldrig "undefined"
    const titel = VAL_VIDEO_TITEL.flagga;
    delete VAL_VIDEO_TITEL.flagga; uppdateraSpelVideo(); ut.utanTitel = [k.dataset.val, k.title];
    VAL_VIDEO_TITEL.flagga = titel; uppdateraSpelVideo(); ut.medTitel = st();
    return ut;
  })()`);
  ok('v109: i en kompisutmaning (Flaggor går inte) har ▶ världsdelens film, efteråt flaggvideon igen',
    utm.vill[0] === 'flagga' && utm.vill[1] === 'flagga'
    && ar(utm.klass, SYD, '') && utm.lage === 'land' && ar(utm.utf, SYD, '') && utm.utfVal === 'land'
    && ar(utm.klassEfter, FL, 'flagga') && ar(utm.utfEfter, FL, 'flagga')
    && utm.utanTitel[0] === 'flagga' && utm.utanTitel[1] === 'Se videon om världsdelens länder'
    && ar(utm.medTitel, FL, 'flagga'), JSON.stringify(utm));
  await vp.close();
  // USA och engelska sajten (bara usa): ingen egen film för valen; ▶ har
  // delstatsfilmen (v123)
  const usa = [];
  for (const [url, slug] of [['/glob.html?region=usa', 'usa'], ['/glob.html?lang=en', 'usa']]) {
    const p = await nySida('flagga', 'flagga');
    await p.goto(BASE + url, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(`document.getElementById('spel-load').style.display === 'none' && aktivSlug === '${slug}' && COUNTRIES.length > 0`,
      null, { timeout: 60000 });
    await p.waitForTimeout(400);
    usa.push(await p.evaluate(`(async () => { ${HJALP}
      const ut = { lang: SPRAK.lang, utf: st() };
      switchMode('seterra', true); await vila(300); ut.klass = st(); ut.lage = fragaLage();
      switchMode('bildquiz', true); await vila(300); ut.bild = st();
      return ut;
    })()`));
    await p.close();
  }
  // v123: USA har Jonas delstatsfilm på ▶ (svensk och engelsk), utan valmärke
  const usaFilm = (v, id, titel) => v[0] === 'syns' && v[1] === id && v[2] === '' && v[3] === 'none' && v[4] === titel;
  const USA_FILM = { sv: ['upoY8oEWyGY', 'Se videon där du lär dig alla delstater!'], en: ['06CC0BhTVQI', 'Watch the video and learn all 50 states!'] };
  ok('v123: USA och engelska sajten: ▶ spelar delstatsfilmen på sidans språk (inget valmärke) i alla lägen',
    usa.length === 2 && usa[0].lang === 'sv' && usa[1].lang === 'en'
    && usa.every(u => usaFilm(u.utf, ...USA_FILM[u.lang]) && usaFilm(u.klass, ...USA_FILM[u.lang]) && usaFilm(u.bild, ...USA_FILM[u.lang])
      && u.lage === 'land'), JSON.stringify(usa));
  // telefonen: videons ×-knapp sticker inte ut över skärmkanten (spelaren
  // är 94vw bred, ×:et satt 14 px utanför den)
  const tp = await nySida('flagga', 'land');
  await tp.setViewportSize({ width: 390, height: 844 });
  await tp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await tp.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'sydamerika'"
    + " && utforskVal() === 'flagga'", null, { timeout: 30000 });
  await tp.waitForTimeout(400);
  const stang = [];
  for (const [w, h] of [[390, 844], [320, 640]]) {
    await tp.setViewportSize({ width: w, height: h });
    await tp.waitForTimeout(250);
    stang.push(await tp.evaluate(`(async () => { ${HJALP}
      k.click(); await vila(150);
      const b = document.getElementById('video-stang').getBoundingClientRect();
      const r = [innerWidth, k.dataset.val, +b.left.toFixed(1), +b.right.toFixed(1), +b.top.toFixed(1),
        document.getElementById('video-iframe').src.includes('/embed/${FL}?')];
      document.getElementById('video-stang').click(); await vila(100);
      return r;
    })()`));
  }
  await tp.close();
  ok('v109: telefon: videons × ryms på skärmen (390 och 320 px)',
    stang.length === 2 && stang.every(s => s[1] === 'flagga' && s[5] && s[2] >= 0 && s[3] <= s[0] && s[4] >= 0),
    JSON.stringify(stang));
  ok('v109: flaggvideon utan JS-fel', fFel.length === 0, fFel.join(' | ').slice(0, 160));
} catch (e) {
  ok('v109: ▶ spelar flaggvideon i Utforska + Flaggor i Sydamerika (🚩, titeln, från början)', false, String(e).slice(0, 160));
}

// ── v113: Flaggblixt — säg flaggans land på en minut (flaggblixt.js) ──
// Jonas önskan: en flagga i taget, man säger landet, rösten ger bara
// godkänt eller inte, och allt går fort. Ingen riktig mikrofon och inget
// nät: en låtsas-SpeechRecognition (window.__sr) styrs av testet och ger
// del- och slutresultat med alternativ, end och fel. Rundan kortas med
// flaggblixt.installningar (tid, nedräkning, fördröjning, forst = ordning).
try {
  const FAKE_SR = `(() => {
    const F = window.__sr = { instanser: [], startade: 0, abortade: 0, stoppade: 0, auto: true, gum: 0, fel: null };
    try { if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = () => { F.gum++; return Promise.reject(new DOMException('nej', 'NotAllowedError')); }; } catch (e) {}
    class FakeSR extends EventTarget {
      constructor() { super(); this.lang = ''; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
        this.aktiv = false; this.lista = []; F.instanser.push(this); }
      _e(typ, extra) { const e = new Event(typ); if (extra) Object.assign(e, extra); this.dispatchEvent(e);
        const h = this['on' + typ]; if (typeof h === 'function') h.call(this, e); }
      start() {
        if (this.aktiv) throw new DOMException('redan', 'InvalidStateError');
        this.aktiv = true; F.startade++; F.senaste = this;
        if (F.fel) { const f = F.fel; setTimeout(() => { if (!this.aktiv) return; this._e('error', { error: f }); this.aktiv = false; this._e('end'); }, 20); return; }
        if (F.auto) setTimeout(() => { if (!this.aktiv) return; this._e('start'); this._e('audiostart'); }, 20);
      }
      stop() { F.stoppade++; if (!this.aktiv) return; this.aktiv = false; setTimeout(() => this._e('end'), 0); }
      abort() { F.abortade++; if (!this.aktiv) return; this.aktiv = false; setTimeout(() => this._e('end'), 0); }
    }
    window.SpeechRecognition = FakeSR;
    window.webkitSpeechRecognition = FakeSR;
    F.lyssna = () => { const r = F.senaste; if (r && r.aktiv) { r._e('start'); r._e('audiostart'); } };
    F.sag = (alts, slutgiltig) => {
      const r = F.senaste; if (!r || !r.aktiv || typeof r.onresult !== 'function') return -1;
      const res = alts.map((t, i) => ({ transcript: t, confidence: 1 - i * 0.1 }));
      res.isFinal = !!slutgiltig; res.item = i => res[i];
      let idx;
      if (r.lista.length && !r.lista[r.lista.length - 1].isFinal) { idx = r.lista.length - 1; r.lista[idx] = res; }
      else { idx = r.lista.length; r.lista.push(res); }
      const results = [...r.lista]; results.item = i => results[i];
      r._e('result', { resultIndex: idx, results });
      return idx;
    };
    F.yttra = t => { F.sag([t], false); return F.sag([t], true); };
    F.slut = () => { const r = F.senaste; if (r && r.aktiv) { r.aktiv = false; r._e('end'); } };
    F.fela = kod => { const r = F.senaste; if (r && r.aktiv) { r._e('error', { error: kod }); r.aktiv = false; r._e('end'); } };
    F.aktiva = () => F.instanser.filter(x => x.aktiv).length;
  })()`;
  const UTAN_SR = '(() => { window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined; })()';
  const INIT = (q, u) => "try { localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej');"
    + ` localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','${q}'); localStorage.setItem('utforska-fraga','${u}') } catch (e) {}`;
  const YT = /youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/;
  const fFel = [];
  const sidor = [];
  const nySida = async (o = {}) => {
    const ctx = await browser.newContext({ viewport: o.vy || { width: 1100, height: 750 }, ...(o.mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    p.on('pageerror', e => fFel.push(String(e)));
    await p.route(YT, r => r.abort());
    await p.addInitScript(INIT(o.q || 'flagga', o.u || 'land'));
    await p.addInitScript(o.sr === false ? UTAN_SR : FAKE_SR);
    await p.goto(BASE + '/glob.html?' + (o.sok || 'region=' + (o.region || 'sydamerika')), { waitUntil: 'domcontentloaded' });
    if (o.slug !== null) {
      await p.waitForFunction(`document.getElementById('spel-load').style.display === 'none' && aktivSlug === '${o.slug || o.region || 'sydamerika'}'`
        + ' && COUNTRIES.length > 0 && typeof flaggblixt !== "undefined"', null, { timeout: 30000 });
      await p.evaluate("document.getElementById('del-overlay')?.classList.remove('active'); document.fonts.ready.then(() => 0)");
      await p.waitForTimeout(300);
    }
    return p;
  };
  // hjälpare i sidan: vila, läget, klockan av/på och en runda som startas
  const H = `const vila = ms => new Promise(r => setTimeout(r, ms));
    const L = () => flaggblixt.lage();
    const fb = document.getElementById('flaggblixt');
    const kvizz = () => { document.querySelector('.mode-btn[data-mode="seterra"]').click(); };
    const starta = async (inst) => {
      Object.assign(flaggblixt.installningar, { tid: 60000, nedrakning: 0, steg: 450, fordroj: 450, kor: 0, forst: null }, inst || {});
      if (L().lage === 'stangd') flaggblixt.oppna('quiz');
      document.querySelector('#flaggblixt .blixt-starta').click();
      for (let i = 0; i < 40 && L().lage !== 'spelar'; i++) await vila(25);
    };`;

  // ── A: matchningen (rena funktioner) över alla länder ──
  const sp = await nySida();
  const m = await sp.evaluate(`(() => {
    const k = (t, kod) => flaggblixt.matchaKod(t, kod);
    const FEL = [['Guinea','GW'], ['Guinea','GQ'], ['Guinea','PG'], ['Niger','NG'], ['Nigeria','NE'], ['Sudan','SS'], ['Sydsudan','SD'],
      ['Kongo','CD'], ['Kongo','CG'], ['Kongo Brazzaville','CD'], ['Kongo Kinshasa','CG'], ['Dominica','DO'], ['Dominikanska republiken','DM'],
      ['Österrike','AU'], ['Australien','AT'], ['Irak','IR'], ['Iran','IQ'], ['Nordkorea','KR'], ['Korea','KP'], ['Island','IE'],
      ['Irland','IS'], ['Gambia','ZM'], ['Zambia','GM'], ['Slovakien','SI'], ['Slovenien','SK'], ['England','GB'], ['Storbritannien','gbeng'],
      ['Sverige','NO'], ['pass','SE'], ['Indonesien','TD'], ['Tchad','MC'], ['', 'SE'], ['det är', 'SE'],
      // granskningen av v113: atrapper, engelska namn som låg nära fel land,
      // två länder ihop som blev ett tredje, och uppräkningar (det första räknas)
      ['Sydamerika','ZA'], ['Afrika','US'], ['Grönland','GR'], ['Åland','TH'], ['Sibirien','SY'], ['Persien','RS'],
      ['Oceanien','ES'], ['Nya Kaledonien','MK'], ['Södra Sudan','SD'], ['South Sudan','SD'], ['Romania','SO'],
      ['Poland','NL'], ['Libya','LR'], ['South Africa','US'], ['Austria','AU'], ['Australia','AT'], ['New Zealand','EE'],
      ['Niger eller Kina','NG'], ['Kina eller Ryssland','BY'], ['Norge Irland','GB'], ['Dominica eller Kuba','DO'],
      ['Burma eller Kina','BF'], ['Guinea eller Kina','GW'], ['Benin Guinea','PG'], ['Sri Lanka Guyana','GF'],
      ['Wales Kina','PS'], ['Sverige Norge Danmark Finland Island','FI'], ['slovenska','SE'], ['ryska','DE']];
    const RATT = [['Guinea','GN'], ['Guinea-Bissau','GW'], ['guinea bissau','GW'], ['Ekvatorialguinea','GQ'], ['Papua Nya Guinea','PG'],
      ['Niger','NE'], ['Nigeria','NG'], ['Sudan','SD'], ['Sydsudan','SS'], ['syd sudan','SS'], ['Kongo-Kinshasa','CD'],
      ['Demokratiska republiken Kongo','CD'], ['Kongo-Brazzaville','CG'], ['Dominica','DM'], ['Dominikanska republiken','DO'],
      ['Österrike','AT'], ['Australien','AU'], ['Holland','NL'], ['Nederländerna','NL'], ['Vitryssland','BY'], ['Belarus','BY'],
      ['Burma','MM'], ['Myanmar','MM'], ['Makedonien','MK'], ['Nordmakedonien','MK'], ['Elfenbenskusten','CI'], ["Côte d'Ivoire",'CI'],
      ['Tjeckien','CZ'], ['Tjeckiska republiken','CZ'], ['Storbritannien','GB'], ['Förenade kungariket','GB'], ['Nordirland','GB'],
      ['USA','US'], ['Förenta staterna','US'], ['Amerika','US'], ['Sydkorea','KR'], ['Korea','KR'], ['Östtimor','TL'], ['Timor-Leste','TL'],
      ['Eswatini','SZ'], ['Swaziland','SZ'], ['Bosnien','BA'], ['Bosnien och Hercegovina','BA'], ['Saint Kitts och Nevis','KN'],
      ['Saint Kitts & Nevis','KN'], ['Trinidad och Tobago','TT'], ['Vatikanstaten','VA'], ['Vatikanen','VA'], ['Kongo-Brazzaville','CG'],
      ['det är Sverige','SE'], ['jag tror att det är flaggan från Norge','NO'], ['Sveriges flagga','SE'], ['mexico','MX'],
      ['Kolombia','CO'], ['Schweitz','CH'], ['Moçambique','MZ'], ['Tjad','TD'], ['Indonesien','MC'], ['Monaco','ID'], ['Tchad','RO'],
      ['Rumänien','TD'], ['Niger nej Nigeria','NG'],
      ['Moldova','MD'], ['St Kitts','KN'], ['S:t Kitts','KN'], ['Bahamaöarna','BS'], ['Bahamasöarna','BS'], ['USAs','US'],
      ['Brasil','BR'], ['den svenska flaggan','SE'], ['norska flaggan','NO'], ['Brittiska flaggan','GB'], ['franska','FR'],
      ['Germany','DE'], ['France','FR'], ['New Zealand','NZ'], ['Romania','RO'], ['Poland','PL'], ['Libya','LY'],
      ['South Africa','ZA'], ['Södra Sudan','SS'], ['South Sudan','SS'], ['Austria','AT'], ['Australia','AU'],
      ['Sverige förlåt jag menar Norge','NO'], ['mmm eeh Sverige','SE'], ['Kina eller Ryssland','CN'],
      ['jag hoppas att det är Sverige','SE'], ['jag vet inte Sverige','SE']];
    const t0 = performance.now();
    const sjalv = flaggblixt.sjalvkontroll();
    const t1 = performance.now();
    const par = flaggblixt.parkontroll();
    const t2 = performance.now();
    const koder = t => flaggblixt.tolka(t).map(x => x.kod).join();
    return { sjalv, ms: Math.round(t1 - t0), koder: new Set(Object.values(FLAGG_ISO)).size,
      par, parMs: Math.round(t2 - t1),
      fel: FEL.filter(([t, kod]) => k(t, kod)), ratt: RATT.filter(([t, kod]) => !k(t, kod)),
      hoppa: ['pass', 'nästa', 'hoppa över', 'skippa', 'passar'].map(koder),
      inteHoppa: ['jag vet inte', 'vet ej', 'ingen aning', 'hoppas', 'jag hoppas', 'nästan', 'näst', 'passa', 'pasta',
        'kasta', 'basta', 'fasta', 'skicka', 'hoppla', 'hoppa'].map(t => [t, koder(t)]).filter(([, x]) => x.includes('HOPPA')),
      tva: [['Kina eller Ryssland', 'CN,RU'], ['Kap Verde eller Malta', 'CV,MT'], ['Niger Kina', 'NE,CN'], ['Norge Irland', 'NO,IE'],
        ['Guinea Bissau', 'GW'], ['syd sudan', 'SS'], ['Papua Nya Guinea', 'PG'], ['Amerikas förenta stater', 'US']]
        .filter(([t, v]) => koder(t) !== v).map(([t]) => [t, koder(t)]),
      mummel: ['mmm', 'eeeh', 'ehh', 'jaha', 'åhh', 'aaa', 'hmmm', 'mmm vänta'].filter(t => flaggblixt.normalisera(t) !== ''),
      kongo: flaggblixt.tolka('Kongo').map(x => x.tvetydig + ':' + x.koder.join('/')) };
  })()`);
  ok('v113: matchningen: varje lands namn och alias (alla flaggkoder) pekar bara på landet självt eller tvillingen',
    m.sjalv.length === 0 && m.koder >= 200, `${m.koder} koder, ${m.ms} ms ` + JSON.stringify(m.sjalv).slice(0, 300));
  ok('v113: matchningen: två länder i rad (alla par i spelet) blir de två, aldrig ett tredje som liknar dem ihop',
    m.par.length === 0 && m.tva.length === 0, `${m.parMs} ms ` + JSON.stringify([m.par.slice(0, 10), m.tva]).slice(0, 300));
  ok('v113: matchningen: tvetydigt räknas inte (Guinea, Niger, Sudan, Kongo, Dominica, Österrike/Australien …)',
    m.fel.length === 0 && m.kongo.join() === 'true:CD/CG', JSON.stringify(m.fel) + ' ' + m.kongo);
  ok('v113: matchningen: alias, tvillingar, fyllnadsord, böjningar och stavningar räknas, och hoppord hoppar',
    m.ratt.length === 0 && m.hoppa.every(h => h === 'HOPPA'), JSON.stringify(m.ratt) + ' ' + m.hoppa);
  ok('v113: matchningen: bara exakta hoppord hoppar ("jag vet inte", "hoppas", "nästan" gör det inte), och mummel är inget svar',
    m.inteHoppa.length === 0 && m.mummel.length === 0, JSON.stringify([m.inteHoppa, m.mummel]));

  // ── B: ingångarna, och ingen mikrofon före Starta ──
  const ing = await sp.evaluate(`(async () => { ${H}
    const syns = e => !!e && !e.closest('[hidden]') && e.offsetParent !== null && getComputedStyle(e).display !== 'none';
    const rad = document.getElementById('blixt-startrad'), tl = document.getElementById('topplista-knapp');
    const ut = { utfLand: syns(document.querySelector('.blixt-utforska')) };
    document.querySelector('#utforska-val [data-utforska="flagga"]').click(); await vila(300);
    ut.utfFlagga = syns(document.getElementById('blixt-utforska-knapp'));
    document.querySelector('#utforska-val [data-utforska="land"]').click(); await vila(200);
    kvizz(); await vila(500);
    ut.quiz = syns(document.getElementById('blixt-quiz-knapp')) && tl.parentNode === rad
      && rad.firstElementChild === tl && rad.parentNode === document.getElementById('seterra-game');
    ut.text = document.getElementById('blixt-quiz-knapp').textContent;
    document.querySelector('#fraga-val [data-fraga="land"]').click(); await vila(300);
    ut.lander = !syns(document.getElementById('blixt-quiz-knapp')) && tl.parentNode === document.getElementById('seterra-game')
      && tl.nextElementSibling === document.querySelector('#seterra-game .seterra-target');
    document.querySelector('#fraga-val [data-fraga="huvudstad"]').click(); await vila(300);
    ut.huvudstad = !syns(document.getElementById('blixt-quiz-knapp'));
    document.querySelector('#fraga-val [data-fraga="flagga"]').click(); await vila(300);
    // kompisutmaning: ingen Flaggblixt
    aktivUtmaning = { id: 'x', data: { slug: 'sydamerika' } }; uppdateraHuvudstadslage();
    ut.utmaning = !syns(document.getElementById('blixt-quiz-knapp'));
    flaggblixt.oppna('quiz'); ut.utmaningOppna = L().lage;
    aktivUtmaning = null; switchMode('seterra', true); await vila(300);
    ut.efter = syns(document.getElementById('blixt-quiz-knapp'));
    // öppna: introt med raden om mikrofonen, men ingen mikrofon än
    document.getElementById('blixt-quiz-knapp').click(); await vila(300);
    ut.intro = L().lage === 'intro' && syns(fb.querySelector('.blixt-starta'));
    ut.integritet = fb.querySelector('.blixt-integritet').textContent;
    // det igenkänningen hör hålls utanför PostHogs inspelningar
    ut.phNo = ['.blixt-hort', '.blixt-live'].map(s => fb.querySelector(s).classList.contains('ph-no-capture'));
    ut.fokus = document.activeElement === fb.querySelector('.blixt-starta');
    ut.inert = document.querySelector('.game-container').hasAttribute('inert');
    ut.mik = [__sr.instanser.length, __sr.startade, __sr.gum];
    fb.querySelector('.blixt-stang').click(); await vila(100);
    ut.stangd = L().lage === 'stangd' && fb.hidden && !document.querySelector('.game-container').hasAttribute('inert');
    ut.mik2 = [__sr.instanser.length, __sr.startade, __sr.gum];
    return ut;
  })()`);
  ok('v113: Flaggblixt-knappen bredvid Topplista med Flaggor valt (inte Länder, Huvudstäder eller i en kompisutmaning), och i Utforska + Flaggor',
    !ing.utfLand && ing.utfFlagga && ing.quiz && /Flaggblixt/.test(ing.text) && ing.lander && ing.huvudstad && ing.utmaning
    && ing.utmaningOppna === 'stangd' && ing.efter, JSON.stringify(ing));
  ok('v113: introt säger att mikrofonen bara är på under rundan och vart rösten går — och ingen mikrofon begärs före Starta',
    ing.intro && /bara på under rundan/.test(ing.integritet) && /Google i Chrome/.test(ing.integritet)
    && /Apple i Safari/.test(ing.integritet) && /sparar inget/.test(ing.integritet) && ing.phNo.join() === 'true,true' && ing.fokus && ing.inert
    && ing.stangd && ing.mik.join() === '0,0,0' && ing.mik2.join() === '0,0,0', JSON.stringify(ing));

  // ── C: en runda med rösten ──
  const r = await sp.evaluate(`(async () => { ${H}
    const ut = {};
    __sr.auto = false;
    flaggblixt.oppna('quiz');
    await starta({});
    const rek = __sr.senaste;
    ut.start = [L().lage, __sr.startade, rek && rek.lang, rek && rek.continuous, rek && rek.interimResults, rek && rek.maxAlternatives];
    await vila(600);
    // klockan står still tills mikrofonen lyssnar
    ut.vantar = [L().lage, L().kvar, fb.querySelector('.blixt-tid').textContent];
    __sr.lyssna(); await vila(60);
    ut.lyssnar = [L().lage, L().kvar > 58000 && L().kvar <= 60000];
    // ett delresultat som stämmer: ✓ och nästa flagga direkt (samma anrop)
    const forsta = L().aktuell;
    __sr.sag(['det är ' + forsta], false);
    ut.direkt = [L().poang, L().aktuell !== forsta, fb.querySelector('.blixt-svar').textContent.includes(forsta),
      fb.querySelector('.blixt-svar').classList.contains('ratt')];
    await vila(30);
    ut.live = fb.querySelector('.blixt-live').textContent;
    // samma yttrande blir slutgiltigt: räknas inte igen och ger inget ✗
    __sr.sag(['det är ' + forsta], true);
    ut.enGang = [L().poang, fb.querySelector('.blixt-kort').classList.contains('fel'), fb.querySelector('.blixt-hort').classList.contains('fel')];
    // fel slutresultat: ✗ och "Jag hörde", flaggan står kvar
    const andra = L().aktuell;
    const fel = COUNTRIES.find(c => c.name !== andra && !L().resultat.some(x => x[0] === c.name)).name;
    __sr.sag(['jag tror ' + fel], false);
    ut.felDel = [L().poang, L().aktuell === andra, fb.querySelector('.blixt-hort').textContent];
    __sr.sag(['jag tror ' + fel], true);
    await vila(30);
    ut.fel = [L().poang, L().aktuell === andra, fb.querySelector('.blixt-kort').classList.contains('fel'),
      fb.querySelector('.blixt-hort').textContent, fb.querySelector('.blixt-live').textContent];
    // alla alternativ prövas
    __sr.sag(['blä bla', andra], true);
    ut.alternativ = [L().poang, L().aktuell !== andra];
    // pass, och knappen
    const tredje = L().aktuell;
    __sr.yttra('pass');
    ut.pass = [L().aktuell !== tredje, L().resultat.find(x => x[0] === tredje)[1], fb.querySelector('.blixt-svar').textContent.includes(tredje)];
    const fjarde = L().aktuell;
    fb.querySelector('.blixt-hoppa').click();
    ut.knapp = [L().aktuell !== fjarde, L().resultat.find(x => x[0] === fjarde)[1]];
    // igenkänningen stannar (tystnad): startas om, klockan går vidare
    const fore = __sr.startade;
    __sr.slut(); await vila(80);
    ut.omstart = [__sr.startade === fore + 1, __sr.aktiva(), L().lage, L().lyssnar];
    __sr.lyssna();
    // ett ofarligt fel (no-speech): den gamla avbryts, en ny startas, rösten är kvar
    const f0 = __sr.startade;
    __sr.fela('no-speech'); await vila(80);
    ut.tyst = [__sr.startade === f0 + 1, __sr.aktiva(), L().satt, L().lage];
    __sr.lyssna();
    // tiden ut (kort runda): mikrofonen stängs direkt, sena resultat räknas inte
    fb.querySelector('.blixt-stang').click(); await vila(50);
    ut.stang = [L().lage, __sr.aktiva()];
    __sr.auto = true;
    await starta({ tid: 1200 });
    __sr.yttra(L().aktuell);
    const abort = __sr.abortade;
    for (let i = 0; i < 60 && L().lage !== 'slut'; i++) await vila(50);
    const poang = L().poang;
    ut.tidUt = [L().lage, __sr.aktiva(), __sr.abortade > abort, __sr.sag([L().aktuell || 'Chile'], true), L().poang === poang && poang === 1];
    ut.slut = [fb.querySelector('.blixt-slutrubrik').textContent, fb.querySelector('.blixt-resultat').textContent,
      fb.querySelectorAll('.blixt-lista li').length, fb.querySelector('.blixt-lista li.ratt') && fb.querySelector('.blixt-lista li.ratt .blixt-st').textContent,
      fb.querySelector('.blixt-rekordrad').textContent];
    ut.rekord = JSON.parse(localStorage.getItem('flaggblixt-glob-sydamerika-highscores') || 'null');
    // Spela igen: inte direkt efter slutet (ett Enter för rundan startar
    // ingen ny), sedan en ny runda (mikrofonen startas igen först nu)
    const s0 = __sr.startade;
    fb.querySelector('.blixt-igen').click(); await vila(50);
    ut.forTidigt = [L().lage, __sr.startade === s0, document.activeElement === fb.querySelector('.blixt-resultat')];
    await vila(950);
    ut.forTidigt.push(document.activeElement === fb.querySelector('.blixt-igen'));
    fb.querySelector('.blixt-igen').click();
    for (let i = 0; i < 40 && L().lage !== 'spelar'; i++) await vila(25);
    ut.igen = [L().lage, L().poang, __sr.startade === s0 + 1, __sr.aktiva()];
    return ut;
  })()`);
  ok('v113: Starta begär mikrofonen (sv-SE, interim, continuous, 5 alternativ); klockan börjar först när den lyssnar',
    r.start.join() === 'vantar,1,sv-SE,true,true,5' && r.vantar[0] === 'vantar' && r.vantar[1] === null && r.vantar[2] === '1:00'
    && r.lyssnar[0] === 'spelar' && r.lyssnar[1], JSON.stringify([r.start, r.vantar, r.lyssnar]));
  ok('v113: ett delresultat som stämmer ger ✓ och nästa flagga direkt, och räknas en gång',
    r.direkt.join() === '1,true,true,true' && /Rätt/.test(r.live) && r.enGang.join() === '1,false,false', JSON.stringify([r.direkt, r.live, r.enGang]));
  ok('v113: fel slutresultat ger ✗ och "Jag hörde" och flaggan står kvar; alla alternativ prövas',
    r.felDel[0] === 1 && r.felDel[1] && /Jag hörde: jag tror/.test(r.felDel[2]) && r.fel[0] === 1 && r.fel[1] && r.fel[2]
    && /✗ Jag hörde: jag tror/.test(r.fel[3]) && /Fel/.test(r.fel[4]) && r.alternativ.join() === '2,true', JSON.stringify([r.felDel, r.fel, r.alternativ]));
  ok('v113: "pass" och Hoppa över visar svaret och går vidare',
    r.pass.join() === 'true,hoppad,true' && r.knapp.join() === 'true,hoppad', JSON.stringify([r.pass, r.knapp]));
  ok('v113: igenkänningen startas om när den stannar av sig själv eller inte hör något (no-speech)',
    r.omstart.join() === 'true,1,spelar,true' && r.tyst.join() === 'true,1,rost,spelar', JSON.stringify([r.omstart, r.tyst]));
  ok('v113: när tiden är ute stängs mikrofonen, slutsidan visar listan och rekordet sparas per region',
    r.stang.join() === 'stangd,0' && r.tidUt.join() === 'slut,0,true,-1,true' && r.slut[0] === 'Tiden är ute!' && /^1\s*rätt/.test(r.slut[1])
    && r.slut[2] >= 2 && r.slut[3] === '✓ rätt' && /rekord/.test(r.slut[4]) && r.rekord && r.rekord.ratt === 1
    && r.forTidigt.join() === 'slut,true,true,true' && r.igen.join() === 'spelar,0,true,1',
    JSON.stringify([r.stang, r.tidUt, r.slut, r.rekord, r.forTidigt, r.igen]));

  // ── D: mikrofonen av vid lägesbyte, ny region och dold sida ──
  const ab = await sp.evaluate(`(async () => { ${H}
    const ut = {};
    flaggblixt.stang();
    __sr.auto = true;
    kvizz(); await vila(300);
    await starta({});
    ut.fore = [L().lage, __sr.aktiva()];
    return ut;
  })()`);
  // lägesbytet med en riktig klickning i sidhuvudet (det täcks inte)
  await sp.click('.mode-btn[data-mode="explore"]');
  await sp.waitForTimeout(200);
  ab.lageByte = await sp.evaluate(`[flaggblixt.lage().lage, __sr.aktiva(), document.getElementById('flaggblixt').hidden]`);
  Object.assign(ab, await sp.evaluate(`(async () => { ${H}
    const ut = {};
    kvizz(); await vila(400);
    // quizens klocka bakom: väntar om inget svar getts än, går vidare mitt i ett quiz
    const k0 = seterraStartTime;
    ut.klocka = [!!seterraTarget && !seterraCorrect && !seterraWrong];
    flaggblixt.oppna('quiz'); await vila(400);
    ut.klocka.push(fb.querySelector('.blixt-klocknot').hidden);
    flaggblixt.stang();
    ut.klocka.push(seterraStartTime - k0 >= 350);
    seterraCorrect = 1;
    const k1 = seterraStartTime;
    flaggblixt.oppna('quiz'); await vila(300);
    // mitt i ett quiz säger introt att quizets klocka går vidare
    ut.klocka.push(!fb.querySelector('.blixt-klocknot').hidden && /fortsätter/.test(fb.querySelector('.blixt-klocknot').textContent));
    flaggblixt.stang();
    ut.klocka.push(seterraStartTime === k1);
    seterraCorrect = 0;
    await starta({});
    ut.fore2 = [L().lage, __sr.aktiva()];
    const rek = JSON.stringify(localStorage.getItem('flaggblixt-glob-sydamerika-highscores'));
    // dold sida: mikrofonen av, rundan avbryts och räknas inte
    __sr.yttra(L().aktuell); __sr.yttra(L().aktuell);
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    ut.dold = [L().lage, __sr.aktiva(), fb.querySelector('.blixt-avbruten').textContent,
      JSON.stringify(localStorage.getItem('flaggblixt-glob-sydamerika-highscores')) === rek];
    delete document.hidden;
    // ny region (Nordamerika): Flaggblixt stängs
    await starta({});
    ut.fore3 = [L().lage, __sr.aktiva()];
    await startRegion('nordamerika');
    await vila(100);
    ut.region = [L().lage, __sr.aktiva(), fb.hidden];
    return ut;
  })()`));
  ok('v113: quizens klocka väntar bara om quizet inte börjat (mitt i ett quiz går den, som med videon, och introt säger det)',
    ab.klocka.join() === 'true,true,true,true,true', JSON.stringify(ab.klocka));
  ok('v113: mikrofonen stängs vid lägesbyte, ny region och när sidan göms (rundan räknas då inte)',
    ab.fore.join() === 'spelar,1' && ab.lageByte.join() === 'stangd,0,true' && ab.fore2.join() === 'spelar,1'
    && ab.dold[0] === 'slut' && ab.dold[1] === 0 && /räknas inte/.test(ab.dold[2]) && ab.dold[3]
    && ab.fore3.join() === 'spelar,1' && ab.region.join() === 'stangd,0,true', JSON.stringify(ab));
  await sp.close();

  // ── E: reserven: skriv i stället ──
  const rp = await nySida({ sr: false });
  const res = await rp.evaluate(`(async () => { ${H}
    const ut = {};
    kvizz(); await vila(400);
    document.getElementById('blixt-quiz-knapp').click(); await vila(200);
    ut.intro = [fb.querySelector('.blixt-meddelande').textContent, fb.querySelector('.blixt-integritet').hidden,
      fb.querySelector('.blixt-starta').textContent, fb.querySelector('.blixt-skrivval').hidden];
    Object.assign(flaggblixt.installningar, { tid: 60000, nedrakning: 0, kor: 0, forst: ['Argentina', 'Brasilien', 'Venezuela'] });
    fb.querySelector('.blixt-starta').click(); await vila(50);
    const inp = fb.querySelector('.blixt-skriv input');
    ut.skriv = [L().lage, L().satt, document.activeElement === inp, getComputedStyle(fb.querySelector('.blixt-skriv')).display,
      getComputedStyle(fb.querySelector('.blixt-mik')).display];
    // ett exakt namn godkänns medan man skriver
    const a = L().aktuell;
    inp.value = a; inp.dispatchEvent(new Event('input', { bubbles: true }));
    ut.exakt = [L().poang, L().aktuell !== a, inp.value];
    // fel + Enter: ✗ och "Du skrev"
    const b = L().aktuell;
    inp.value = 'Atlantis'; fb.querySelector('.blixt-skriv').requestSubmit();
    ut.fel = [L().poang, L().aktuell === b, fb.querySelector('.blixt-hort').textContent];
    // stavfel + Enter räknas (samma matchning)
    inp.value = 'brazilien'; fb.querySelector('.blixt-skriv').requestSubmit();
    ut.stavning = [L().poang, L().aktuell !== b];
    inp.value = 'pass'; fb.querySelector('.blixt-skriv').requestSubmit();
    ut.pass = L().resultat.at(-2)[1];
    return ut;
  })()`);
  ok('v113: utan röstigenkänning (Firefox): introt säger det, man skriver i stället (fokus, Enter, ✗, pass)',
    /kan inte lyssna/.test(res.intro[0]) && res.intro[1] && /skriv/.test(res.intro[2]) && res.intro[3]
    && res.skriv.join() === 'spelar,skriv,true,flex,none' && res.exakt.join() === '1,true,' && res.fel[0] === 1 && res.fel[1]
    && /Du skrev: Atlantis/.test(res.fel[2]) && res.stavning.join() === '2,true' && res.pass === 'hoppad', JSON.stringify(res));
  // Enter (den som skriver och trycker Enter efter varje gissning) precis
  // när klockan når 0:00: slutsidan står kvar, Enter går ingenstans den
  // första stunden, sedan står fokus på Spela igen
  await rp.evaluate(`flaggblixt.installningar.tid = 60000 - flaggblixt.lage().kvar + 200;
    document.querySelector('#flaggblixt .blixt-skriv input').focus()`);
  await rp.keyboard.press('Enter');
  await rp.waitForFunction("flaggblixt.lage().lage === 'slut'", null, { timeout: 5000 });
  await rp.keyboard.press('Enter');
  const mash = [await rp.evaluate("[flaggblixt.lage().lage, document.activeElement.className]")];
  await rp.waitForTimeout(1000);
  mash.push(await rp.evaluate("[flaggblixt.lage().lage, document.activeElement.className]"));
  await rp.keyboard.press('Enter');
  await rp.waitForTimeout(400);
  mash.push(await rp.evaluate("flaggblixt.lage().lage"));
  ok('v113: skrivläget: Enter precis vid 0:00 startar ingen ny runda (slutsidan står kvar, sedan fokus på Spela igen)',
    mash[0][0] === 'slut' && /blixt-resultat/.test(mash[0][1]) && mash[1][0] === 'slut' && /blixt-igen/.test(mash[1][1])
    && mash[2] === 'spelar', JSON.stringify(mash));
  await rp.close();
  const np = await nySida();
  const na = await np.evaluate(`(async () => { ${H}
    const ut = {};
    kvizz(); await vila(400);
    __sr.fel = 'not-allowed';
    flaggblixt.oppna('quiz');
    await starta({});
    await vila(150);
    ut.nekad = [L().lage, __sr.aktiva(), fb.querySelector('.blixt-meddelande').textContent, fb.querySelector('.blixt-starta').textContent];
    __sr.fel = null;
    const s0 = __sr.startade;
    fb.querySelector('.blixt-starta').click(); await vila(50);
    ut.skriv = [L().lage, L().satt, __sr.startade === s0];
    // nätet går ner mitt i en rösttrunda: tangentbordet tar över, klockan går vidare
    fb.querySelector('.blixt-stang').click();
    flaggblixt.oppna('quiz');
    document.querySelector('#flaggblixt .blixt-knapp:not(.blixt-gron):not(.blixt-skrivval)').click();   // Försök med rösten
    await vila(30);
    await starta({});
    ut.rost = [L().lage, L().satt];
    __sr.fela('network'); await vila(50);
    ut.natet = [L().lage, L().satt, __sr.aktiva(), fb.querySelector('.blixt-hort').textContent, L().kvar > 50000];
    return ut;
  })()`);
  ok('v113: not-allowed före start och network mitt i rundan: tangentbordet tar över, mikrofonen är av',
    na.nekad[0] === 'intro' && na.nekad[1] === 0 && /inte tillåten/.test(na.nekad[2]) && /skriv/.test(na.nekad[3])
    && na.skriv.join() === 'spelar,skriv,true' && na.rost.join() === 'spelar,rost'
    && na.natet[0] === 'spelar' && na.natet[1] === 'skriv' && na.natet[2] === 0 && /skriv landets namn/.test(na.natet[3]) && na.natet[4],
    JSON.stringify(na));
  await np.close();

  // ── F: tvillingar, alias och samma andetag (Europa) ──
  const ep = await nySida({ region: 'europa' });
  const eu = await ep.evaluate(`(async () => { ${H}
    kvizz(); await vila(400);
    await starta({ forst: ['Monaco', 'Rumänien', 'Nederländerna', 'Belarus', 'Nordmakedonien', 'Bosnien-Hercegovina',
      'Vatikanstaten', 'Nordirland', 'Tjeckien', 'Sverige', 'Norge', 'Danmark'] });
    const ut = { ordning: L().aktuell, svar: [] };
    for (const t of ['Indonesien', 'Tchad', 'Holland', 'Vitryssland', 'Makedonien', 'Bosnien', 'Vatikanen', 'Storbritannien',
      'Tjeckiska republiken']) {
      const fore = L().aktuell;
      __sr.yttra('det är ' + t);
      ut.svar.push([fore, t, L().poang, fb.querySelector('.blixt-kort').classList.contains('fel')]);
    }
    // samma andetag: "Sverige … Norge" i ett och samma resultat
    __sr.sag(['Sverige'], false);
    ut.andetag = [L().poang, L().aktuell];
    __sr.sag(['Sverige Norge'], false);
    ut.andetag.push(L().poang, L().aktuell);
    __sr.sag(['Sverige Norge'], true);
    ut.andetag.push(L().poang, fb.querySelector('.blixt-kort').classList.contains('fel'));
    ut.lista = L().resultat.slice(0, 11).map(x => x[1]).join();
    // rekordet i Europa har egen nyckel
    flaggblixt.installningar.tid = 1;
    return ut;
  })()`);
  await ep.waitForFunction("flaggblixt.lage().lage === 'slut'", null, { timeout: 15000 }).catch(() => {});
  const euSlut = await ep.evaluate(`[flaggblixt.lage().lage, JSON.parse(localStorage.getItem(SPRAK.hsPrefix + 'flaggblixt-' + HS_BAS) || 'null'),
    HS_BAS, Object.keys(localStorage).filter(k => k.includes('flaggblixt-'))]`);
  ok('v113: tvillingflaggor (Indonesien/Monaco, Tchad/Rumänien) och alias (Holland, Vitryssland, Bosnien …) räknas',
    eu.ordning === 'Monaco' && eu.svar.every(([, , p, f], i) => p === i + 1 && !f), JSON.stringify(eu.svar));
  ok('v113: fortsätter man prata i samma andetag räknas nästa land, men inget två gånger',
    eu.andetag.join() === '10,Norge,11,Danmark,11,false' && eu.lista === 'ratt,ratt,ratt,ratt,ratt,ratt,ratt,ratt,ratt,ratt,ratt',
    JSON.stringify([eu.andetag, eu.lista]));
  ok('v113: rekordet sparas lokalt per region (egen nyckel flaggblixt-<regionens rekordnyckel>)',
    euSlut[0] === 'slut' && euSlut[1] && euSlut[1].ratt === 11 && /europa/.test(euSlut[2]) && euSlut[3].length === 1
    && euSlut[3][0].endsWith('flaggblixt-' + euSlut[2]), JSON.stringify(euSlut));
  // alternativen i igenkänningens ordning: ett tydligt sagt grannland först
  // vinner inte på att rätt land står längre ner; Union Jack heter
  // Storbritannien (Nordirland) i svaret
  const eu2 = await ep.evaluate(`(async () => { ${H}
    await vila(950);
    await starta({ forst: ['Irland', 'Slovenien', 'Lettland', 'Nordirland', 'Island'] });
    const ut = {};
    const felv = () => fb.querySelector('.blixt-kort').classList.contains('fel');
    __sr.sag(['Island', 'Irland'], true); ut.ie = [L().poang, L().aktuell, felv()];
    __sr.sag(['Islandia?', 'Irland'], true); ut.ie.push(L().poang, L().aktuell);
    __sr.sag(['Slovakien', 'Slovenien'], true); ut.si = [L().poang, L().aktuell];
    __sr.yttra('Slovenien');
    __sr.sag(['Litauen', 'Lettland'], true); ut.lv = [L().poang, L().aktuell];
    __sr.yttra('Lettland');
    __sr.yttra('Storbritannien');
    ut.gb = [L().poang, L().aktuell, fb.querySelector('.blixt-svar').textContent];
    return ut;
  })()`);
  ok('v113: alternativen avgörs i ordning (Island före Irland är ✗, ungefärligt "Islandia" före Irland är ✓); Union Jack = Storbritannien (Nordirland)',
    eu2.ie.join() === '0,Irland,true,1,Slovenien' && eu2.si.join() === '1,Slovenien' && eu2.lv.join() === '2,Lettland'
    && eu2.gb.join() === '4,Island,✓ Storbritannien (Nordirland)', JSON.stringify(eu2));
  await ep.close();

  // ── G: Guinea / Guinea-Bissau, Niger, Sudan och Kongo i en runda (Afrika) ──
  const ap = await nySida({ region: 'afrika' });
  const af = await ap.evaluate(`(async () => { ${H}
    kvizz(); await vila(400);
    await starta({ fordroj: 300, forst: ['Guinea', 'Guinea-Bissau', 'Niger', 'Sudan', 'Demokratiska Republiken Kongo', 'Nigeria'] });
    const ut = {};
    const fel = () => fb.querySelector('.blixt-kort').classList.contains('fel');
    // "Guinea" som blir "Guinea-Bissau": inget godkänt på vägen, ✗ till slut
    __sr.sag(['Guinea'], false);
    ut.g1 = [L().poang, L().aktuell];
    __sr.sag(['Guinea Bissau'], false); await vila(450);
    ut.g1.push(L().poang);
    __sr.sag(['Guinea Bissau'], true);
    ut.g1.push(L().poang, L().aktuell, fel());
    // "Guinea" ensamt: godkänt när inget mer ord kommit
    __sr.sag(['Guinea'], false);
    ut.g2 = [L().poang]; await vila(450);
    ut.g2.push(L().poang, L().aktuell);
    __sr.sag(['Guinea'], true);
    ut.g2.push(L().poang, fel());
    // Guinea-Bissau: "Guinea" är fel (direkt efter Guinea är det ett eko: inget ✗)
    __sr.yttra('Guinea'); ut.gb = [L().poang, L().aktuell, fel()];
    __sr.yttra('Guinea-Bissau'); ut.gb.push(L().poang, L().aktuell);
    // Niger: "Nigeria" är fel; "Niger" slutgiltigt godkänns direkt
    __sr.yttra('Nigeria'); ut.ni = [L().poang, L().aktuell, fel()];
    __sr.yttra('Niger'); ut.ni.push(L().poang, L().aktuell);
    // Sudan: "Sydsudan" är fel
    __sr.yttra('Sydsudan'); ut.su = [L().poang, L().aktuell];
    __sr.yttra('Sudan'); ut.su.push(L().poang, L().aktuell);
    // DR Kongo: "Kongo" är tvetydigt (Vilket Kongo?), "Kongo-Kinshasa" rätt
    __sr.yttra('Kongo'); ut.ko = [L().poang, fb.querySelector('.blixt-hort').textContent];
    __sr.yttra('Kongo Kinshasa'); ut.ko.push(L().poang, L().aktuell);
    // Nigeria: "Niger" är fel
    __sr.yttra('Niger'); ut.ng = [L().poang, L().aktuell, fel()];
    return ut;
  })()`);
  ok('v113: Guinea/Guinea-Bissau, Niger/Nigeria, Sudan/Sydsudan och Kongo avgörs rätt i rundan',
    af.g1.join() === '0,Guinea,0,0,Guinea,true' && af.g2.join() === '0,1,Guinea-Bissau,1,false'
    && af.gb.join() === '1,Guinea-Bissau,false,2,Niger' && af.ni.join() === '2,Niger,true,3,Sudan'
    && af.su.join() === '3,Sudan,4,Demokratiska Republiken Kongo' && af.ko[0] === 4 && /Vilket Kongo\? Kinshasa eller Brazzaville/.test(af.ko[1])
    && af.ko[2] === 5 && af.ko[3] === 'Nigeria' && af.ng.join() === '5,Nigeria,true', JSON.stringify(af));
  const af2 = await ap.evaluate(`(async () => { ${H}
    await starta({ forst: ['Nigeria', 'Mali', 'Kenya', 'Demokratiska Republiken Kongo', 'Niger', 'Malawi'] });
    const ut = {};
    const hort = () => fb.querySelector('.blixt-hort').textContent;
    const felv = () => fb.querySelector('.blixt-kort').classList.contains('fel');
    // två länder i ett andetag blir inte ett tredje (Niger + Kina ≠ Nigeria)
    __sr.yttra('Niger eller Kina'); ut.ng = [L().poang, L().aktuell, felv()];
    __sr.yttra('Nigeria');
    // "Mali" i ett delresultat kan bli Malawi: inget ✓ direkt
    __sr.sag(['Mali'], false); ut.ml = [L().poang, L().aktuell];
    __sr.sag(['Malawi'], true); ut.ml.push(L().poang, L().aktuell, felv());
    __sr.sag(['Mali'], false); await vila(550); ut.ml.push(L().poang, L().aktuell);
    __sr.sag(['Mali'], true); ut.ml.push(L().poang);
    // "Kongo" på Kenya: vanligt ✗; på Kongo-Kinshasa: vilket Kongo?
    __sr.yttra('Kongo'); ut.kongo = [hort()];
    __sr.yttra('Kenya');
    __sr.yttra('Kongo'); ut.kongo.push(hort());
    __sr.yttra('Kongo Kinshasa');
    // "Niger" väntar (Nigeria?), man trycker Hoppa över: det sena "Niger" ger inget ✗ på Malawi
    __sr.sag(['Niger'], false);
    fb.querySelector('.blixt-hoppa').click();
    __sr.sag(['Niger'], true);
    ut.ni = [L().poang, L().aktuell, felv(), hort(), L().resultat.find(x => x[0] === 'Niger')[1]];
    return ut;
  })()`);
  ok('v113: "Niger eller Kina" är inte Nigeria, "Mali" väntar på Malawi, Kongo-ledtråden bara på ett Kongo, Niger + Hoppa över spiller inte',
    af2.ng.join() === '0,Nigeria,true' && af2.ml.join() === '1,Mali,1,Mali,true,2,Kenya,2'
    && /✗ Jag hörde: Kongo$/.test(af2.kongo[0]) && /Vilket Kongo/.test(af2.kongo[1])
    && af2.ni.join() === '4,Malawi,false,,hoppad', JSON.stringify(af2));
  await ap.close();

  // ── I: granskningen av v113 — rösten i en riktig runda (Sydamerika) ──
  // Hoppa över medan ett svar fortfarande tolkas, upprepningar och
  // omskrivningar mellan del- och slutresultat, uppräkningar, att tänka
  // högt, hoppordets väntan, snurrskyddet, att hoppa över allt, Esc,
  // ▶ i sidhuvudet och Kör! före första flaggan.
  const ip = await nySida();
  const gr = await ip.evaluate(`(async () => { ${H}
    kvizz(); await vila(400);
    const ut = {};
    const hort = () => fb.querySelector('.blixt-hort').textContent;
    const felv = () => fb.querySelector('.blixt-kort').classList.contains('fel');
    const SA = ['Argentina', 'Brasilien', 'Uruguay', 'Chile', 'Ecuador', 'Peru', 'Colombia', 'Bolivia', 'Paraguay', 'Venezuela',
      'Guyana', 'Surinam', 'Franska Guyana'];
    await starta({ forst: SA });
    // (1) "Brasilien" hörs på Argentina, man trycker Hoppa över, slutresultatet
    // kommer på Brasilien: ingen poäng för ord som sades före flaggan
    __sr.sag(['Brasilien'], false);
    fb.querySelector('.blixt-hoppa').click();
    __sr.sag(['Brasilien'], true);
    ut.hoppa1 = [L().poang, L().aktuell, felv(), hort()];
    // (2) "Peru" hörs på Brasilien, Hoppa över, slutresultatet på Uruguay: inget ✗
    __sr.sag(['Peru'], false);
    fb.querySelector('.blixt-hoppa').click();
    __sr.sag(['Peru'], true);
    ut.hoppa2 = [L().poang, L().aktuell, felv(), L().resultat.slice(0, 2).map(x => x[1]).join()];
    // upprepat i ett andetag: inget ✗ på nästa flagga
    __sr.yttra('Uruguay Uruguay');
    ut.igen1 = [L().poang, L().aktuell, felv(), /✗/.test(hort())];
    // rätt på ett delresultat, och sedan samma namn som ett nytt yttrande
    __sr.sag(['Chile'], false); __sr.sag(['Chile'], true);
    __sr.yttra('Chile!');
    ut.igen2 = [L().poang, L().aktuell, felv(), /✗/.test(hort())];
    // omskrivning: "ecua dor" (2 ord) blir "Ecuador Peru" (färre ord): Peru räknas
    __sr.sag(['ecua dor'], false);
    __sr.sag(['Ecuador Peru'], true);
    ut.omskriv = [L().poang, L().aktuell, felv()];
    // en uppräkning räknas inte (det första landet avgör), en rättelse gör det
    __sr.sag(['Peru Venezuela Colombia'], false);
    ut.upprakning = [L().poang, L().aktuell];
    __sr.sag(['Peru Venezuela Colombia'], true);
    ut.upprakning.push(felv());
    __sr.yttra('Bolivia nej Colombia');
    ut.rattelse = [L().poang, L().aktuell];
    // tänka högt: "jag vet inte … Bolivia", "jag hoppas att det är …" och "nästan"
    __sr.sag(['jag vet inte'], false); await vila(500);
    ut.tanka = [L().aktuell];
    __sr.sag(['jag vet inte Bolivia'], true);
    ut.tanka.push(L().poang, L().aktuell);
    __sr.sag(['jag hoppas'], false); await vila(500);
    __sr.sag(['jag hoppas att det är Paraguay'], true);
    ut.tanka.push(L().poang, L().aktuell);
    __sr.yttra('nästan'); await vila(500);
    ut.tanka.push(L().aktuell);
    // pass i ett delresultat väntar en stund (det kan komma mer), sedan hoppar det
    __sr.sag(['pass'], false);
    ut.pass = [L().aktuell];
    await vila(550);
    ut.pass.push(L().aktuell, L().resultat.find(x => x[0] === 'Venezuela')[1]);
    __sr.sag(['pass'], true);
    ut.pass.push(L().aktuell, felv());
    // "Kongo" på en flagga som inte är ett Kongo: vanligt ✗, ingen ledtråd
    __sr.yttra('Kongo'); await vila(40);
    ut.kongo = [hort(), /Vilket/.test(fb.querySelector('.blixt-live').textContent)];
    // ✗ direkt efter ett ✓: bara ✗ syns
    __sr.yttra('Guyana');
    __sr.yttra('Venezuela');
    ut.bara = [fb.querySelector('.blixt-svar').classList.contains('syns'), felv()];
    // mummel, och ord som inte liknar något land, ger inget ✗
    await vila(950);
    __sr.yttra('mmm eeh');
    ut.mummel = [felv(), /✗/.test(hort())];
    __sr.yttra('vänta lite');
    ut.mummel.push(felv(), hort());
    // snurrskyddet: korta sessioner som ger resultat är ingen snurra
    for (let i = 0; i < 8; i++) { __sr.sag(['bla'], true); __sr.slut(); await vila(40); __sr.lyssna(); }
    ut.snurra = [L().satt, L().lage, __sr.aktiva()];
    // listan: "jag hörde" hålls utanför PostHogs inspelningar
    flaggblixt.installningar.tid = 1;
    for (let i = 0; i < 40 && L().lage !== 'slut'; i++) await vila(25);
    ut.lista = [...fb.querySelectorAll('.blixt-lista small')].map(e => e.classList.contains('ph-no-capture'));
    ut.hoppadLista = [...fb.querySelectorAll('.blixt-lista li')].slice(0, 2).map(li => li.className + ':' + !!li.querySelector('small'));
    return ut;
  })()`);
  ok('v113: Hoppa över medan ett svar tolkas: det sena slutresultatet ger varken poäng eller ✗ på nästa flagga',
    gr.hoppa1.join() === '0,Brasilien,false,' && gr.hoppa2.join() === '0,Uruguay,false,hoppad,hoppad'
    && gr.hoppadLista.join() === 'hoppad:false,hoppad:false', JSON.stringify([gr.hoppa1, gr.hoppa2, gr.hoppadLista]));
  ok('v113: upprepningar och omskrivningar (Uruguay Uruguay, Chile! igen, ecua dor → Ecuador Peru) ger inget ✗ och inget tappas',
    gr.igen1.join() === '1,Chile,false,false' && gr.igen2.join() === '2,Ecuador,false,false' && gr.omskriv.join() === '4,Colombia,false',
    JSON.stringify([gr.igen1, gr.igen2, gr.omskriv]));
  ok('v113: en uppräkning av länder räknas inte (det första avgör, ✗), en rättelse ("nej") gör det',
    gr.upprakning.join() === '4,Colombia,true' && gr.rattelse.join() === '5,Bolivia', JSON.stringify([gr.upprakning, gr.rattelse]));
  ok('v113: att tänka högt ("jag vet inte …", "jag hoppas …", "nästan") hoppar inte över; pass i ett delresultat väntar en stund',
    gr.tanka.join() === 'Bolivia,6,Paraguay,7,Venezuela,Venezuela' && gr.pass.join() === 'Venezuela,Guyana,hoppad,Guyana,false',
    JSON.stringify([gr.tanka, gr.pass]));
  ok('v113: "Kongo" på en annan flagga ger vanligt ✗ utan Kongo-ledtråd; ✗ efter ✓ visar bara ✗; mummel ger inget ✗',
    /✗ Jag hörde: Kongo/.test(gr.kongo[0]) && !/Vilket/.test(gr.kongo[0]) && !gr.kongo[1] && gr.bara.join() === 'false,true'
    && gr.mummel.join() === 'false,false,false,Jag hörde: vänta lite', JSON.stringify([gr.kongo, gr.bara, gr.mummel]));
  ok('v113: snurrskyddet räknar bara sessioner utan resultat (fort svarande går inte till tangentbordet); "jag hörde" i listan hålls utanför inspelningar',
    gr.snurra.join() === 'rost,spelar,1' && gr.lista.length > 0 && gr.lista.every(Boolean), JSON.stringify([gr.snurra, gr.lista]));
  // hoppa över allt: inga fler flaggor, ingen 🎉 och inget "snabbare" rekord
  const allt = await ip.evaluate(`(async () => { ${H}
    const ut = {};
    localStorage.removeItem('flaggblixt-glob-sydamerika-highscores');
    await starta({ tid: 1500 });
    __sr.yttra(L().aktuell); __sr.yttra(L().aktuell);
    for (let i = 0; i < 80 && L().lage !== 'slut'; i++) await vila(25);
    ut.forsta = JSON.parse(localStorage.getItem('flaggblixt-glob-sydamerika-highscores') || 'null');
    await vila(950);
    await starta({});
    __sr.yttra(L().aktuell); __sr.yttra(L().aktuell);
    for (let i = 0; i < 20 && L().lage === 'spelar'; i++) fb.querySelector('.blixt-hoppa').click();
    ut.slut = [L().lage, fb.querySelector('.blixt-slutrubrik').textContent, fb.querySelector('.blixt-rekordrad').textContent];
    ut.andra = JSON.parse(localStorage.getItem('flaggblixt-glob-sydamerika-highscores') || 'null');
    // allt hoppat utan ett enda rätt
    await vila(950);
    await starta({});
    for (let i = 0; i < 20 && L().lage === 'spelar'; i++) fb.querySelector('.blixt-hoppa').click();
    ut.noll = [fb.querySelector('.blixt-slutrubrik').textContent, fb.querySelector('.blixt-resultat').textContent];
    return ut;
  })()`);
  ok('v113: hoppar man över resten tar flaggorna slut utan 🎉 och utan "snabbare" rekord (lika många rätt räknas inte)',
    allt.forsta && allt.forsta.ratt === 2 && allt.slut[0] === 'slut' && allt.slut[1] === 'Inga fler flaggor' && !/snabbare|Nytt/.test(allt.slut[2])
    && allt.andra && allt.andra.ratt === 2 && allt.andra.tid === null && allt.andra.datum === allt.forsta.datum
    && allt.noll[0] === 'Inga fler flaggor' && /^0/.test(allt.noll[1]), JSON.stringify(allt));
  // Esc med fokus på sidan stänger; ▶ i sidhuvudet går inte att nå med musen,
  // och anropas videon ändå stängs Flaggblixt först (mikrofonen av)
  await ip.evaluate(`(async () => { ${H} await vila(950); await starta({}); document.activeElement.blur(); })()`);
  await ip.keyboard.press('Escape');
  await ip.waitForTimeout(100);
  const esc = await ip.evaluate("[flaggblixt.lage().lage, __sr.aktiva()]");
  await ip.evaluate(`(async () => { ${H} await starta({}); })()`);
  const vk = await ip.evaluate(`(() => { const b = document.getElementById('spel-video'); const r = b.getBoundingClientRect();
    return { syns: getComputedStyle(b).display !== 'none', vis: getComputedStyle(b).visibility, inert: b.hasAttribute('inert'),
      delar: getComputedStyle(document.getElementById('spel-delar')).visibility, hjalp: document.getElementById('spel-hjalp').hasAttribute('inert'),
      x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
  await ip.mouse.click(vk.x, vk.y);
  await ip.waitForTimeout(150);
  vk.musen = await ip.evaluate("[flaggblixt.lage().lage, __sr.aktiva(), document.getElementById('video-modal').style.display]");
  await ip.evaluate("window.oppnaVideo(['5i5bADJikwY'])");
  await ip.waitForTimeout(150);
  vk.video = await ip.evaluate("[flaggblixt.lage().lage, __sr.aktiva(), document.getElementById('video-modal').style.display, document.getElementById('spel-video').hasAttribute('inert')]");
  await ip.evaluate("document.getElementById('video-stang').click()");
  ok('v113: Esc med fokus på sidan stänger Flaggblixt; ▶ och 🧩 i sidhuvudet nås inte under rundan, och videon stänger rundan först',
    esc.join() === 'stangd,0' && vk.syns && vk.vis === 'hidden' && vk.inert && vk.delar === 'hidden' && vk.hjalp
    && vk.musen.join() === 'spelar,1,none' && vk.video.join() === 'stangd,0,flex,false', JSON.stringify([esc, vk]));
  // Kör! står i den tomma rutan, sedan kommer flaggan och klockan
  const kor = await ip.evaluate(`(async () => { ${H}
    flaggblixt.stang(); kvizz(); await vila(300);
    Object.assign(flaggblixt.installningar, { tid: 60000, nedrakning: 0, kor: 300, forst: null });
    flaggblixt.oppna('quiz');
    fb.querySelector('.blixt-starta').click();
    for (let i = 0; i < 40 && fb.querySelector('.blixt-splash').textContent !== 'Kör!'; i++) await vila(10);
    const ut = [L().lage, fb.querySelector('.blixt-kort').hasAttribute('data-tom'), fb.querySelector('.blixt-tid').textContent];
    await vila(400);
    ut.push(L().lage, fb.querySelector('.blixt-kort').hasAttribute('data-tom'), fb.querySelector('.blixt-splash').classList.contains('syns'));
    flaggblixt.stang();
    return ut;
  })()`);
  ok('v113: Kör! visas i den tomma rutan innan första flaggan och klockan (inte ovanpå flaggan)',
    kor.join() === 'nedrakning,true,1:00,spelar,false,false', JSON.stringify(kor));
  await ip.close();

  // ── H: hela världen (alla 202), USA, engelska sajten och telefonerna ──
  const vp = await nySida({ sok: 'region=world', slug: null });
  await vp.waitForFunction("typeof map !== 'undefined' && map && map.loaded && map.loaded() && !!document.getElementById('world-start-btn')", null, { timeout: 30000 });
  await vp.evaluate("document.querySelector('#world-count-buttons [data-count=\"10\"]').click(); document.getElementById('world-start-btn').click()");
  await vp.waitForFunction("aktivSlug === 'world' && COUNTRIES.length === 10 && !!seterraTarget", null, { timeout: 30000 });
  const varld = await vp.evaluate(`(async () => { ${H}
    flaggblixt.oppna('quiz'); await vila(400);
    const ut = { pool: L().pool, region: fb.querySelector('.blixt-region').textContent };
    await starta({});
    __sr.yttra(L().aktuell);
    ut.poang = L().poang;
    // tvillingflaggorna räknas åt båda hållen, i vilken ordning de än kommer,
    // och ✓ visar både flaggans land och det man sa
    await starta({ forst: ['Indonesien', 'Monaco', 'Tchad', 'Rumänien', 'Papua Nya Guinea', 'Kenya', 'USA', 'Peru',
      'Sydkorea', 'Mali', 'Östtimor', 'Chile'] });
    const chip = () => fb.querySelector('.blixt-svar').textContent;
    const felv = () => fb.querySelector('.blixt-kort').classList.contains('fel');
    ut.tvilling = [];
    for (const t of ['Indonesien', 'Indonesien', 'Rumänien', 'Rumänien']) { __sr.yttra(t); ut.tvilling.push(L().poang + ':' + chip()); }
    // hela namnet ord för ord: "Papua" räknas direkt, resten ("Nya Guinea")
    // är samma land och ger inget ✗ på nästa flagga; likaså Amerikas förenta stater
    ut.ordForOrd = [];
    for (const fras of ['Papua Nya Guinea', 'Amerikas förenta stater']) {
      const ord = fras.split(' ');
      for (let i = 1; i <= ord.length; i++) __sr.sag([ord.slice(0, i).join(' ')], false);
      __sr.sag([fras], true);
      ut.ordForOrd.push([L().poang, L().aktuell, felv(), /✗/.test(fb.querySelector('.blixt-hort').textContent)].join(':'));
      __sr.yttra(L().aktuell);
    }
    // igenkänningen skriver om mellan del- och slutresultat: sydkorea → Syd-Korea, östtimor → Öst Timor
    for (const [del, slut] of [['sydkorea', 'Syd-Korea'], ['Mali', 'Mali'], ['östtimor', 'Öst Timor']]) {
      __sr.sag([del], false); await vila(del === 'Mali' ? 500 : 0); __sr.sag([slut], true);
    }
    ut.omskriv = [L().poang, L().aktuell, felv(), fb.querySelector('.blixt-hort').textContent];
    flaggblixt.stang();
    return ut;
  })()`);
  ok('v113: Hela världen: rundan har alla 202 länders flaggor (inte bara världstestets urval)',
    varld.pool === 202 && varld.region === 'Hela världen' && varld.poang === 1, JSON.stringify(varld));
  ok('v113: tvillingflaggor räknas åt båda hållen i vilken ordning som helst, och ✓ visar båda namnen',
    varld.tvilling.join('|') === '1:✓ Indonesien|2:✓ Monaco / Indonesien|3:✓ Tchad / Rumänien|4:✓ Rumänien', JSON.stringify(varld.tvilling));
  ok('v113: Papua Nya Guinea och Amerikas förenta stater ord för ord, och Syd-Korea/Öst Timor-omskrivningar, ger inget ✗ på nästa flagga',
    varld.ordForOrd.join() === '5:Kenya:false:false,7:Peru:false:false' && varld.omskriv.join() === '11,Chile,false,',
    JSON.stringify([varld.ordForOrd, varld.omskriv]));
  // skrivläget, bokstav för bokstav: ett kortare namn som är början på det
  // långa godkänns inte halvvägs (resten hamnade i nästa flaggas ruta)
  const skriv = await vp.evaluate(`(async () => { ${H}
    flaggblixt.oppna('quiz'); await vila(200);
    Object.assign(flaggblixt.installningar, { tid: 60000, nedrakning: 0, kor: 0, forst: ['Elfenbenskusten', 'Trinidad & Tobago',
      'Burkina Faso', 'Saudiarabien', 'Papua Nya Guinea', 'Bosnien-Hercegovina', 'Centralafrikanska Republiken', 'Kap Verde', 'Guinea'] });
    fb.querySelector('.blixt-skrivval').click();
    for (let i = 0; i < 40 && L().lage !== 'spelar'; i++) await vila(25);
    const inp = fb.querySelector('.blixt-skriv input');
    const ut = [];
    for (const namn of ['Elfenbenskusten', 'Trinidad och Tobago', 'Burkina Faso', 'Saudiarabien', 'Papua Nya Guinea',
      'Bosnien-Hercegovina', 'Centralafrikanska republiken', 'Kapverdeöarna']) {
      const p0 = L().poang;
      for (let i = 1; i <= namn.length; i++) { inp.value = namn.slice(0, i); inp.dispatchEvent(new Event('input', { bubbles: true })); }
      if (L().poang !== p0 + 1 || inp.value !== '') ut.push(namn + ' → ' + (L().poang - p0) + ' "' + inp.value + '"');
    }
    // en paus efter ett kortare namn som är början på ett annat (Guinea → Guinea-Bissau): godkänns efter en stund
    inp.value = 'Guinea'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const fore = L().poang;
    await vila(700);
    ut.push('paus:' + (L().poang - fore) + ':' + inp.value);
    flaggblixt.stang();
    return [ut, L().satt];
  })()`);
  ok('v113: skrivläget godkänner inte ett namn halvvägs (Elfenbenskust|en, Trinidad| och Tobago …), men efter en paus',
    skriv[0].join() === 'paus:1:', JSON.stringify(skriv));
  // stilen läcker inte: varje regel gäller bara Flaggblixt (blixt-), och
  // quizsvarets egen flagga (spelets .fb-flagga) ser ut som förut
  const stilen = await vp.evaluate(`(() => {
    const ute = [];
    const gå = rs => { for (const r of rs) {
      if (r.cssRules && !r.selectorText) gå(r.cssRules);
      else if (r.selectorText) for (const s of r.selectorText.split(',')) if (!/blixt/.test(s)) ute.push(s.trim());
    } };
    gå(document.getElementById('flaggblixt-stil').sheet.cssRules);
    const prov = document.createElement('img'); prov.className = 'fb-flagga';
    seterraFeedback.appendChild(prov);
    const cs = getComputedStyle(prov), svar = [cs.position, cs.height, cs.display];
    prov.remove();
    return { ute, svar };
  })()`);
  ok('v113: Flaggblixts stil gäller bara Flaggblixt (quizsvarets .fb-flagga orörd)',
    stilen.ute.length === 0 && stilen.svar.join() === 'static,27px,inline-block', JSON.stringify(stilen));
  await vp.close();
  const up = await nySida({ region: 'usa' });
  const usa = await up.evaluate(`(async () => { ${H}
    kvizz(); await vila(400);
    flaggblixt.oppna('quiz');
    return [document.getElementById('blixt-startrad').hidden, document.getElementById('blixt-klar-knapp').hidden,
      document.querySelector('.blixt-utforska').hidden, L().lage, __sr.instanser.length];
  })()`);
  ok('v113: USA har ingen Flaggblixt', usa.join() === 'true,true,true,stangd,0', JSON.stringify(usa));
  await up.close();
  const enp = await nySida({ sok: 'lang=en', slug: 'usa' });
  const eng = await enp.evaluate(`[window.flaggblixt, !!document.getElementById('flaggblixt'), !!document.getElementById('blixt-quiz-knapp'),
    !!document.getElementById('blixt-startrad'), document.getElementById('topplista-knapp').parentNode.id]`);
  ok('v113: engelska sajten har ingen Flaggblixt (och Topplista står kvar på sin plats)',
    eng.join() === ',false,false,false,seterra-game', JSON.stringify(eng));
  await enp.close();
  // den riktiga engelska sidan (tools/make-sajt-html.mjs bygger allusstates.html
  // ur glob.html) hämtar varken flaggblixt.js eller flaggtavla.js. Byggs i en
  // tillfällig mapp: skriptet skriver bredvid sig själv.
  try {
    const fs = await import('node:fs'), pth = await import('node:path'), os = await import('node:os'), url = await import('node:url');
    const { execFileSync } = await import('node:child_process');
    const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
    const tmp = fs.mkdtempSync(pth.join(os.tmpdir(), 'sajt-'));
    fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
    for (const f of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, f), pth.join(tmp, f));
    execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
    const en = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
    const sv = fs.readFileSync(pth.join(rot, 'glob.html'), 'utf8');
    fs.rmSync(tmp, { recursive: true, force: true });
    const skript = h => [...h.matchAll(/<script src="([^"?]+)/g)].map(x => x[1]);
    ok('v113: engelska bygget (make-sajt-html) har varken flaggblixt.js eller flaggtavla.js, svenska glob.html har båda',
      !skript(en).includes('flaggblixt.js') && !skript(en).includes('flaggtavla.js') && skript(en).includes('glob-spel.js')
      && skript(sv).includes('flaggblixt.js') && skript(sv).includes('flaggtavla.js'), skript(en).join(','));
  } catch (e) {
    ok('v113: engelska bygget (make-sajt-html) har varken flaggblixt.js eller flaggtavla.js, svenska glob.html har båda', false, String(e).slice(0, 200));
  }
  // telefonerna: allt ryms (320 × 568, 390 × 844), ingen sidledsskroll
  const tel = [];
  for (const [w, h] of [[320, 568], [390, 844]]) {
    const tp = await nySida({ vy: { width: w, height: h }, mobil: true });
    tel.push(await tp.evaluate(`(async () => { ${H}
      kvizz(); await vila(500);
      const r = e => e.getBoundingClientRect();
      const inne = e => { const b = r(e); return b.width > 0 && b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1; };
      const hj = r(document.getElementById('spel-hjalp')), kn = r(document.getElementById('blixt-quiz-knapp')), tl = r(document.getElementById('topplista-knapp'));
      const ut = { vy: innerWidth + 'x' + innerHeight, knapp: inne(document.getElementById('blixt-quiz-knapp')),
        rad: Math.abs(kn.top - tl.top) < 2, friHjalp: tl.left >= hj.right || tl.top >= hj.bottom || tl.bottom <= hj.top };
      flaggblixt.oppna('quiz'); await vila(200);
      ut.intro = ['.blixt-starta', '.blixt-skrivval', '.blixt-integritet', '.blixt-stang'].every(s => inne(fb.querySelector(s)));
      ut.huvud = r(fb).top >= r(document.querySelector('header')).bottom - 1;
      await starta({});
      await vila(100);
      ut.spel = ['.blixt-tid', '.blixt-poang', '.blixt-flagga', '.blixt-hoppa', '.blixt-stang'].every(s => inne(fb.querySelector(s)));
      const f = r(fb.querySelector('.blixt-flagga'));
      ut.flagga = Math.round(f.width) + 'x' + Math.round(f.height);
      const h0 = r(fb.querySelector('.blixt-hoppa')).top;
      __sr.yttra(L().aktuell); __sr.yttra('Atlantis');
      await vila(50);
      ut.stilla = Math.abs(r(fb.querySelector('.blixt-hoppa')).top - h0) < 1;
      ut.bred = document.documentElement.scrollWidth <= innerWidth && fb.scrollWidth <= fb.clientWidth;
      flaggblixt.installningar.tid = 1;
      for (let i = 0; i < 200 && L().lage !== 'slut'; i++) await vila(50);
      await vila(100);
      ut.slut = L().lage === 'slut' && ['.blixt-igen', '.blixt-tillbaka'].every(s => inne(fb.querySelector(s)));
      return ut;
    })()`));
    await tp.close();
  }
  ok('v113: telefonerna (320 × 568, 390 × 844): knappen bredvid Topplista fri från ?-knappen, introt, flaggan och slutet ryms',
    tel.every(t => t.knapp && t.rad && t.friHjalp && t.intro && t.huvud && t.spel && parseInt(t.flagga) >= 270 && t.stilla && t.bred && t.slut),
    JSON.stringify(tel));
  // skriva med tangentbordet uppe (Firefox på Android krymper sidan): klockan,
  // poängen, flaggan, rutan och ⏭ syns, och lagret har inte rullats
  const kb = [];
  for (const [w, h] of [[320, 300], [360, 340]]) {
    const tp = await nySida({ vy: { width: w, height: h }, mobil: true, sr: false });
    kb.push(await tp.evaluate(`(async () => { ${H}
      kvizz(); await vila(400);
      flaggblixt.oppna('quiz'); await vila(150);
      await starta({});
      const inp = fb.querySelector('.blixt-skriv input');
      inp.value = 'Atlantis'; fb.querySelector('.blixt-skriv').requestSubmit(); await vila(80);
      const inne = e => { const b = e.getBoundingClientRect(); return b.width > 0 && b.left >= -1 && b.right <= innerWidth + 1 && b.top >= -1 && b.bottom <= innerHeight + 1; };
      const ut = { vy: innerWidth + 'x' + innerHeight, kort: fb.hasAttribute('data-kort'), rullat: fb.scrollTop,
        syns: ['.blixt-tid', '.blixt-poang', '.blixt-flagga', '.blixt-skriv input', '.blixt-hoppa-liten', '.blixt-stang']
          .filter(s => !inne(fb.querySelector(s))), fokus: document.activeElement === inp };
      const p0 = L().poang, a = L().aktuell;
      fb.querySelector('.blixt-hoppa-liten').click();
      ut.hoppa = L().aktuell !== a && L().poang === p0;
      return ut;
    })()`));
    await tp.close();
  }
  ok('v113: skrivläget med tangentbordet uppe (320 × 300, 360 × 340): klockan, flaggan, rutan och ⏭ syns',
    kb.every(k => k.kort && k.rullat === 0 && k.syns.length === 0 && k.fokus && k.hoppa), JSON.stringify(kb));
  ok('v113: Flaggblixt utan JS-fel', fFel.length === 0, fFel.join(' | ').slice(0, 200));
  for (const c of sidor) await c.close().catch(() => {});
} catch (e) {
  ok('v113: Flaggblixt', false, String(e && e.stack || e).slice(0, 300));
}

// ── v72: lärarsidan + lärarlänken på startsidan ──
try {
  const lp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  const lFel = [];
  lp.on('pageerror', e => lFel.push(String(e)));
  await lp.goto(BASE + '/larare.html', { waitUntil: 'domcontentloaded' });
  await lp.waitForSelector('#kakruta.inne', { timeout: 15000 });
  ok('lärarsidan visar kakfrågan direkt (ingen rundtur)', true);
  ok('lärarsidan utan JS-fel', lFel.filter(e => !/firebase/i.test(e)).length === 0,
    lFel.join(' | ').slice(0, 120));
  await lp.close();
  const st = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await st.addInitScript("localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')");
  await st.goto(BASE + '/glob.html', { waitUntil: 'domcontentloaded' });
  await st.waitForFunction("document.body.classList.contains('startlage')", null, { timeout: 20000 });
  ok('lärarlänken syns i startläget', await st.evaluate(
    "getComputedStyle(document.querySelector('.larare-lank')).display === 'block'"));
  await st.close();
} catch (e) {
  ok('lärarsidan visar kakfrågan direkt (ingen rundtur)', false, String(e).slice(0, 140));
}

// ── v76: namnvakten — webbadresser och fula ord på topplistorna ──
try {
  const vp = await browser.newPage({ viewport: { width: 1100, height: 750 } });
  await vp.addInitScript("localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1')");
  await vp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
  await vp.waitForFunction("document.getElementById('spel-load').style.display === 'none'" +
    " && typeof olampligtNamn === 'function'", null, { timeout: 30000 });
  ok('namnvakten känner igen adresser och trick', await vp.evaluate(`
    olampligtNamn('watchdominion.org') && olampligtNamn('www punkt com')
    && olampligtNamn('WWW.KOLLA') && olampligtNamn('kolla.se') && olampligtNamn('http://x')
    && olampligtNamn('namn@skola.se') && olampligtNamn('n1ggaslicker') && olampligtNamn('Knarktiggarn')`));
  ok('namnvakten friar riktiga namn', await vp.evaluate(`
    !olampligtNamn('Kalle') && !olampligtNamn('J.R') && !olampligtNamn('bajs')
    && !olampligtNamn('Nico') && !olampligtNamn('Gustav Stegeby')`));
  // olämpliga poster i molnlistan varken visas eller tar platser på topplistan
  const html = await vp.evaluate(`(async () => {
    localStorage.setItem('cache-' + HS_KEY, JSON.stringify([
      { name: 'watchdominion.org', score: 100, time: 13, wrong: 0, date: 1700000000001 },
      { name: 'Ella', score: 100, time: 14, wrong: 0, date: 1700000000002 },
    ]));
    await renderHighscores();
    return document.getElementById('highscore-list').innerHTML;
  })()`);
  ok('olämplig post släpps inte in i listan', !html.includes('watchdominion') && html.includes('Ella'));
  // sparandet vägrar vänligt: namnmodalen efter en runda
  await vp.evaluate(`(() => {
    switchMode('seterra', true); startSeterra();
    seterraStartTime = Date.now() - 15400;
    seterraCorrect = seterraTotal; seterraWrong = 9;
    endSeterra();
  })()`);
  await vp.waitForTimeout(400);
  await vp.fill('#modal-name', 'www.exempel.se');
  await vp.click('#modal-save');
  await vp.waitForTimeout(400);
  ok('sparandet vägrar webbadress som namn', await vp.evaluate(`
    nameModalOverlay.classList.contains('active')
    && document.getElementById('modal-name').placeholder.includes('annat namn')
    && document.getElementById('modal-name').value === ''`));
  await vp.close();
} catch (e) {
  ok('namnvakten känner igen adresser och trick', false, String(e).slice(0, 140));
}

// ── v114: flaggquizen på mobilen på tvären ──
// Panelen syns där bara 20-130 px, och den fästa frågan (54 px, på bred
// skärm 115 px) täckte allt som skrollade fram: Flaggblixt och Topplista
// gick inte att trycka på och Jonas minnestext syntes aldrig. På tvären
// (lägre än 500 px) skrollar frågan nu med panelen; på höjden står den kvar.
try {
  const INIT = `localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('quiz-fraga','flagga'); localStorage.setItem('utforska-fraga','land')`;
  const klar = "document.getElementById('spel-load').style.display === 'none' && !!aktivSlug && aktivSlug === 'sydamerika'";
  const tavlaKlar = "!!seterraTarget && document.body.classList.contains('flaggtavla') && !!document.querySelector('#flaggtavla .tavla-ruta')";
  // stega panelen genom alla skrollägen: kan knapparna nås, och hur mycket
  // av minnestexten syns som mest?
  const SVEP = `(() => {
    const pc = document.querySelector('.info-panel-content');
    const traff = id => { const e = document.getElementById(id); if (!e) return false;
      const r = e.getBoundingClientRect(); if (!r.height) return false;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return document.elementFromPoint(x, y)?.closest('#' + id) != null; };
    const ut = { fast: getComputedStyle(document.querySelector('#seterra-game .seterra-target')).position,
      blixt: 0, topplista: 0, text: 0 };
    for (let s = 0; s <= pc.scrollHeight; s += 2) {
      pc.scrollTop = s;
      if (traff('blixt-quiz-knapp')) ut.blixt++;
      if (traff('topplista-knapp')) ut.topplista++;
      const t = document.querySelector('.seterra-feedback .flagg-minnestext');
      if (t) { const r = t.getBoundingClientRect(), p = pc.getBoundingClientRect(), m = document.querySelector('#seterra-game .seterra-target').getBoundingClientRect();
        const ovan = ut.fast === 'sticky' ? Math.max(p.top, m.bottom) : p.top;
        ut.text = Math.max(ut.text, Math.min(r.bottom, p.bottom) - Math.max(r.top, ovan)); }
    }
    pc.scrollTop = 0;
    return ut;
  })()`;
  // nyttCtx: browser.newContext (?visa=allt-läget, med Flaggblixt) eller
  // utanVisaAllt (svenska sajten som den är släppt, v115)
  const svep = async ([w, h], nyttCtx) => {
    const ctx = await nyttCtx({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    const mp = await ctx.newPage();
    await mp.addInitScript(INIT);
    await mp.goto(BASE + '/glob.html?region=sydamerika', { waitUntil: 'domcontentloaded' });
    await mp.waitForFunction(klar, null, { timeout: 30000 });
    await mp.evaluate("document.getElementById('del-overlay')?.classList.remove('active'); document.fonts.ready.then(() => 0)");
    await mp.evaluate(`document.querySelector('.mode-btn[data-mode="seterra"]').click()`);
    await mp.waitForFunction(tavlaKlar, null, { timeout: 10000 });
    await mp.waitForTimeout(600);
    // rätt svar: minnesbilden och texten visas i panelen. Några flaggor
    // (Franska Guyana i Sydamerika) har ännu ingen text från Jonas: svara
    // då vidare tills en flagga med text visas, annars fallerar testet
    // slumpvis när den råkar komma först.
    for (let f = 0; f < 4; f++) {
      await mp.evaluate("[...document.querySelectorAll('#flaggtavla .tavla-ruta')].find(r => r.dataset.gid === String(seterraTarget.gid)).click()");
      await mp.waitForTimeout(900);
      if (await mp.evaluate("!!document.querySelector('.seterra-feedback .flagg-minnestext')")) break;
    }
    const ut = { vy: `${w}x${h}`, ...(await mp.evaluate(SVEP)) };
    await ctx.close();
    return ut;
  };
  const res = [];
  for (const vy of [[844, 390], [667, 375], [945, 396], [390, 844]]) res.push(await svep(vy, browser.newContext));
  const tvaren = res.slice(0, 3), hojden = res[3];
  ok('v114: flaggquizen på mobilen på tvären: Flaggblixt, Topplista och minnestexten går att nå (844 × 390, 667 × 375, 945 × 396), på höjden står frågan kvar',
    tvaren.every(v => v.fast === 'static' && v.blixt > 0 && v.topplista > 0 && v.text >= 20) && hojden.fast === 'sticky' && hojden.blixt > 0,
    JSON.stringify(res));
  // v115: utan Flaggblixt (inte släppt) står Topplista på sin gamla plats
  // överst i panelen; den och minnestexten ska ändå gå att nå på tvären
  const utan = [];
  for (const vy of [[844, 390], [667, 375], [945, 396]]) utan.push(await svep(vy, utanVisaAllt));
  ok('v115: flaggquizen på mobilen på tvären utan Flaggblixt: Topplista och minnestexten går att nå',
    utan.every(v => v.fast === 'static' && v.blixt === 0 && v.topplista > 0 && v.text >= 20), JSON.stringify(utan));
} catch (e) {
  ok('v114: flaggquizen på mobilen på tvären: Flaggblixt, Topplista och minnestexten går att nå (844 × 390, 667 × 375, 945 × 396), på höjden står frågan kvar', false, String(e).slice(0, 160));
}

// ── v115: släppbrytarna (SLAPPT i sprak.js) ──
// Första släppet på svenska sajten (v116) hade Länder och Flaggor i de gamla
// lägena (Utforska, Bildquiz, Klassiskt Quiz). v118 släpper Huvudstäderna:
// de syns utan ?visa=allt, och sparade huvudstadsval från förhandsvisningen
// gäller igen. v123 släpper USA:s delstater: startknappen och ?region=usa.
// Flaggblixt finns kvar i koden (testerna ovan kör den med ?visa=allt-läget)
// men syns inte: inga knappar, texter, länkar eller medaljer.
// ?visa=allt visar allt igen och minns det tills ?visa=normal. Engelska
// sajten (allusstates.html ur make-sajt-html) har kvar USA. Sidorna här är
// rena (utanVisaAllt): inget visa-allt i förväg.
try {
  const LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');";
  const sidor = [];
  const ren = async (sok, init = LS, html = null) => {
    const ctx = await utanVisaAllt({ viewport: { width: 1100, height: 750 }, serviceWorkers: 'block' });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [], urls = [];
    p.on('pageerror', e => fel.push(String(e)));
    p.on('request', r => urls.push(r.url()));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (html) await p.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    await p.addInitScript('try { ' + init + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    return { p, fel, urls, ctx };
  };
  const startKlar = "document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map && map.isStyleLoaded()"
    + " && !document.getElementById('region-selector').classList.contains('laddar')";
  const iRegion = slug => `document.getElementById('spel-load').style.display === 'none' && aktivSlug === '${slug}' && COUNTRIES.length > 0`;
  const jsFel = f => f.filter(e => !/firebase/i.test(e));
  // växelns synliga knappar och den aktiva
  const VAXEL = `(sel => ({ syns: [...document.querySelectorAll(sel + ' .fraga-btn')].filter(b => b.offsetParent !== null).map(b => b.textContent.trim()),
    alla: document.querySelectorAll(sel + ' .fraga-btn').length,
    aktiv: (document.querySelector(sel + ' .fraga-btn.active') || {}).textContent }))`;
  const BLIXT = `[window.flaggblixt, document.querySelectorAll('#flaggblixt, #flaggblixt-stil, #blixt-startrad, #blixt-klar-knapp, .blixt-ingang, .blixt-utforska').length,
    /Flaggblixt/.test(document.body.innerText)]`;

  // A: startsidan — USA-knappen (v123) och huvudstädernas och flaggornas medaljer finns
  const a = await ren('/glob.html', LS + " localStorage.setItem('medalj-huvudstad-europa','100'); localStorage.setItem('medalj-flagga-europa','100'); localStorage.setItem('medalj-usa','100');");
  await a.p.waitForFunction(startKlar, null, { timeout: 45000 });
  await a.p.waitForTimeout(600);
  const start = await a.p.evaluate(`({
    brytare: ['huvudstader', 'usa', 'flaggblixt'].map(n => SPRAK.slappt(n)).join(),
    visaAllt: SPRAK.visaAllt, tillatUsa: SPRAK.tillat('usa'), europa: SPRAK.tillat('europa'),
    knappar: [...document.querySelectorAll('.start-knappar .knapp')].map(k => new URL(k.href, location.href).searchParams.get('region')).filter(Boolean).join(),
    delstater: /delstater|USA/.test(document.getElementById('region-selector').innerText),
    medaljer: ['.medalj', '.medalj-huvudstad', '.medalj-flagga'].map(s => document.querySelectorAll('.start-knappar ' + s).length).join(),
    blixt: ${BLIXT},
  })`);
  ok('v123: startsidan med USA:s delstater och deras medalj, huvudstads- och flaggmedaljerna (Flaggblixt fortfarande av)',
    start.brytare === 'true,true,false' && start.visaAllt === false && start.tillatUsa === true && start.europa === true
    && start.knappar === 'sydamerika,nordamerika,europa,afrika,asien,oceanien,vastindien,usa,world' && start.delstater
    && start.medaljer === '1,1,1' && start.blixt.join() === ',0,false' && jsFel(a.fel).length === 0,
    JSON.stringify(start) + ' ' + jsFel(a.fel).join(' | ').slice(0, 200));
  await a.ctx.close();   // startsidans glob snurrar: en i taget räcker

  // B: ?region=usa på svenska sajten (släppt i v123) öppnar USA:s 50
  // delstater, utan ?visa=allt
  const b = await ren('/glob.html?region=usa');
  await b.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
  await b.p.waitForTimeout(800);
  const usaLank = await b.p.evaluate(`({ slug: aktivSlug, antal: COUNTRIES.length, sok: location.search, laddad: !!usaLaddad,
    start: document.body.classList.contains('startlage') })`);
  const usaFiler = b.urls.filter(u => /tiles\/usa|assets\/usa\//.test(u));
  ok('v123: ?region=usa på svenska sajten öppnar USA:s 50 delstater utan ?visa=allt',
    usaLank.slug === 'usa' && usaLank.antal === 50 && usaLank.sok === '?region=usa' && usaLank.laddad && !usaLank.start
    && usaFiler.length > 0 && jsFel(b.fel).length === 0,
    JSON.stringify(usaLank) + ' ' + jsFel(b.fel).join(' | ').slice(0, 200));
  await b.ctx.close();
  // en ny besökare (rundturen klar, inget kakval) på ?region=usa: kakfrågan
  // väntar på spelgenomgången i USA och kommer när den är klar (kakor.js)
  const bk = await ren('/glob.html?region=usa', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');");
  let iTur = true, kak = true;
  try { await bk.p.waitForFunction("aktivSlug === 'usa' && document.getElementById('intro-overlay').style.display !== 'none'", null, { timeout: 60000 }); } catch (e) { iTur = false; }
  await bk.p.waitForTimeout(2500);
  const kakFore = await bk.p.evaluate("!!document.querySelector('#kakruta.inne')");
  if (iTur) await bk.p.click('#intro-hoppa');
  try { await bk.p.waitForSelector('#kakruta.inne', { timeout: 25000 }); } catch (e) { kak = false; }
  ok('v123: ?region=usa, ny besökare: spelgenomgången i USA först, kakfrågan efter den',
    iTur && !kakFore && kak && jsFel(bk.fel).length === 0, JSON.stringify({ iTur, kakFore, kak }) + ' ' + jsFel(bk.fel).join(' | ').slice(0, 200));
  await bk.ctx.close();

  // C: Sydamerika med sparade huvudstadsval från förhandsvisningen: de gäller
  // (huvudstäderna släppta), växlarna är Länder | Huvudstäder | Flaggor, och
  // ingen Flaggblixt någonstans
  const c = await ren('/glob.html?region=sydamerika', LS + " localStorage.setItem('quiz-fraga','huvudstad'); localStorage.setItem('utforska-fraga','huvudstad');");
  await c.p.waitForFunction(iRegion('sydamerika'), null, { timeout: 45000 });
  await c.p.evaluate("document.getElementById('del-overlay')?.classList.remove('active'); document.fonts.ready.then(() => 0)");
  await c.p.waitForTimeout(400);
  const HS_DELAR = ['#info-hs', '#utforsk-bild-rad', '#stad-bilder-btn', '[data-fraga="huvudstad"]', '[data-utforska="huvudstad"]'];
  const utf = await c.p.evaluate(`(() => {
    return { val: [villFraga, villUtforska, utforskVal()].join(), hs: HUVUDSTAD.size, vaxel: ${VAXEL}('#utforska-val'),
      finns: ${JSON.stringify(HS_DELAR)}.filter(s => document.querySelector(s)).join(),
      cirklar: !!map.getLayer('stad-mal') && map.getLayoutProperty('stad-mal', 'visibility') !== 'none',
      video: spelVideoKnapp.dataset.val, tips: headerHint.textContent, blixt: ${BLIXT} };
  })()`);
  // Utforska + Flaggor: tavlan och flaggvideon, men ingen "Kan du dem redan?"
  await c.p.evaluate(`document.querySelector('#utforska-val [data-utforska="flagga"]').click()`);
  await c.p.waitForTimeout(600);
  const utfF = await c.p.evaluate(`({ tavla: document.body.classList.contains('flaggtavla'), video: spelVideoKnapp.dataset.val, blixt: ${BLIXT} })`);
  ok('v118: Utforska med sparat Huvudstäder: Länder | Huvudstäder | Flaggor, städernas cirklar och huvudstadsfilmen, Flaggor utan Flaggblixt',
    utf.val === 'huvudstad,huvudstad,huvudstad' && utf.hs > 190 && utf.vaxel.syns.join() === 'Länder,Huvudstäder,Flaggor' && utf.vaxel.alla === 3
    && utf.vaxel.aktiv === 'Huvudstäder' && utf.finns === HS_DELAR.join() && utf.cirklar && utf.video === 'huvudstad' && /cirkel/i.test(utf.tips)
    && utf.blixt.join() === ',0,false' && utfF.tavla && utfF.video === 'flagga' && utfF.blixt.join() === ',0,false',
    JSON.stringify({ utf, utfF }));
  // quizen: Huvudstäder först (det sparade valet), sedan Flaggor, och
  // tillbaka till Huvudstäder inför nästa läge
  const quiz = [];
  for (const lage of ['bildquiz', 'seterra']) {
    await c.p.evaluate(`document.querySelector('.mode-btn[data-mode="${lage}"]').click()`);
    await c.p.waitForFunction('!!seterraTarget', null, { timeout: 10000 });
    await c.p.waitForTimeout(300);
    const hs = await c.p.evaluate(`({ vaxel: ${VAXEL}('#fraga-val'), lage: fragaLage(), hsKey: HS_KEY, stad: stadslage,
      fraga: document.getElementById('hitta-ord').textContent, video: spelVideoKnapp.dataset.val })`);
    await c.p.evaluate(`document.querySelector('#fraga-val [data-fraga="flagga"]').click()`);
    await c.p.waitForFunction("!!seterraTarget && document.body.classList.contains('flaggtavla')", null, { timeout: 10000 });
    await c.p.waitForTimeout(300);
    const flagga = await c.p.evaluate(`({ vaxel: ${VAXEL}('#fraga-val'), lage: fragaLage(), video: spelVideoKnapp.dataset.val,
      topplista: document.getElementById('topplista-knapp').parentNode.id, blixt: ${BLIXT} })`);
    await c.p.evaluate(`document.querySelector('#fraga-val [data-fraga="huvudstad"]').click()`);
    quiz.push({ lage, hs, flagga });
  }
  ok('v118: Bildquiz och Klassiskt Quiz med sparat Huvudstäder: Länder | Huvudstäder | Flaggor, Huvudstäder valt, Flaggor utan Flaggblixt',
    quiz.every(q => q.hs.vaxel.syns.join() === 'Länder,Huvudstäder,Flaggor' && q.hs.vaxel.aktiv === 'Huvudstäder' && q.hs.lage === 'huvudstad'
      && /huvudstad/.test(q.hs.hsKey) && q.hs.stad === (q.lage === 'bildquiz')
      && (q.lage === 'bildquiz' ? q.hs.fraga === 'Klicka på huvudstaden:' : /^Hitta landet med (huvudstaden|huvudstäderna):$/.test(q.hs.fraga))
      && q.hs.video === 'huvudstad' && q.flagga.vaxel.aktiv === 'Flaggor' && q.flagga.lage === 'flagga' && q.flagga.video === 'flagga'
      && q.flagga.topplista === 'seterra-game' && q.flagga.blixt.join() === ',0,false'),
    JSON.stringify(quiz));
  const tur = await c.p.evaluate("SPEL_TOUR.filter(s => !s.om || s.om()).map(s => s.text).join(' | ')");
  ok('v118: spelgenomgången visar Huvudstäder, sedan "Eller välj Flaggor", men inte Flaggblixt',
    !/Flaggblixt/.test(tur) && tur.includes('Du kan också välja Huvudstäder!') && tur.includes('Eller välj Flaggor: då lägger jag')
    && !tur.includes('Du kan också välja Flaggor!'), tur.slice(0, 300));
  ok('v118: huvudstader.json hämtas, och sidan har inga JS-fel',
    c.urls.some(u => u.includes('huvudstader.json')) && jsFel(c.fel).length === 0, jsFel(c.fel).join(' | ').slice(0, 200));
  await c.ctx.close();

  // D: ?visa=allt visar allt igen och minns det; ?visa=normal tar bort det
  const d = await ren('/glob.html?region=sydamerika&visa=allt');
  await d.p.waitForFunction(iRegion('sydamerika') + " && typeof flaggblixt !== 'undefined'", null, { timeout: 45000 });
  await d.p.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
  await d.p.evaluate(`document.querySelector('.mode-btn[data-mode="seterra"]').click()`);
  await d.p.waitForFunction('!!seterraTarget', null, { timeout: 10000 });
  await d.p.waitForTimeout(300);
  const allt = await d.p.evaluate(`({ visaAllt: SPRAK.visaAllt, sparat: localStorage.getItem('visa-allt'),
    brytare: ['huvudstader', 'usa', 'flaggblixt'].map(n => SPRAK.slappt(n)).join(), hs: HUVUDSTAD.size,
    vaxel: ${VAXEL}('#fraga-val'), usaKnapp: !!document.querySelector('.start-knappar a[href="?region=usa"]'),
    blixt: typeof window.flaggblixt?.oppna })`);
  await d.p.goto(BASE + '/glob.html?region=usa', { waitUntil: 'domcontentloaded' });
  await d.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
  const allUsa = await d.p.evaluate("({ antal: COUNTRIES.length, visaAllt: SPRAK.visaAllt })");
  await d.p.goto(BASE + '/glob.html?visa=normal', { waitUntil: 'domcontentloaded' });
  await d.p.waitForFunction(startKlar, null, { timeout: 45000 });
  const normal = await d.p.evaluate(`({ visaAllt: SPRAK.visaAllt, sparat: localStorage.getItem('visa-allt'),
    usaKnapp: !!document.querySelector('.start-knappar a[href="?region=usa"]'), blixt: window.flaggblixt })`);
  ok('v123: ?visa=allt visar Huvudstäder, USA och Flaggblixt och minns det, ?visa=normal döljer Flaggblixt igen (USA släppt)',
    allt.visaAllt === true && allt.sparat === '1' && allt.brytare === 'true,true,true' && allt.hs > 0
    && allt.vaxel.syns.join() === 'Länder,Huvudstäder,Flaggor' && allt.usaKnapp && allt.blixt === 'function'
    && allUsa.antal === 50 && allUsa.visaAllt === true
    && normal.visaAllt === false && normal.sparat === null && normal.usaKnapp && normal.blixt === null && jsFel(d.fel).length === 0,
    JSON.stringify({ allt, allUsa, normal }) + ' ' + jsFel(d.fel).join(' | ').slice(0, 200));
  await d.ctx.close();

  // E: engelska sajten — det riktiga bygget (allusstates.html) har kvar USA
  const fs = await import('node:fs'), pth = await import('node:path'), os = await import('node:os'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const tmp = fs.mkdtempSync(pth.join(os.tmpdir(), 'sajt-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const f of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, f), pth.join(tmp, f));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const e = await ren('/allusstates.html', LS, enHtml);
  await e.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
  const eng = await e.p.evaluate(`({ id: SPRAK.id, lang: SPRAK.lang, visaAllt: SPRAK.visaAllt, antal: COUNTRIES.length,
    brytare: ['huvudstader', 'usa', 'flaggblixt'].map(n => SPRAK.slappt(n)).join(), tillat: SPRAK.tillat('usa'),
    start: document.body.classList.contains('startlage'), rubrik: document.querySelector('header h1').textContent,
    sok: location.search })`);
  ok('v115: engelska sajten (allusstates.html ur make-sajt-html) har kvar USA:s 50 delstater, utan ?visa=allt',
    eng.id === 'allusstates' && eng.lang === 'en' && eng.visaAllt === false && eng.antal === 50 && eng.brytare === 'true,true,true'
    && eng.tillat === true && !eng.start && jsFel(e.fel).length === 0,
    JSON.stringify(eng) + ' ' + jsFel(e.fel).join(' | ').slice(0, 200));
  for (const s of sidor) await s.close().catch(() => {});
} catch (e) {
  ok('v115: släppbrytarna', false, String(e && e.stack || e).slice(0, 300));
}

// ── v115: flaggalleriet (flaggor.html) ──
// Alla världens flaggor med Jonas minnesbilder på en egen sida (bara svenska
// sajten): flikar per världsdel, ett kort per flagga som vänds till
// minnesbilden med Jonas text under, Dölj namnen, Alla bilder och sök.
// Datan kommer ur spelets egna källor: assets/flaggalleri.json genereras av
// tools/make-flaggalleri.mjs (--check här: röd om den inte körts efter en
// ändring av ett land, en världsdel eller FLAGG_ISO), och texterna läses
// direkt ur assets/flaggbilder.json. Spelet länkar dit från quizpanelen med
// Flaggor, quizens slutsida och Utforska + Flaggor (flaggtavla.js).
// Engelska sajten har varken sidan eller länkarna.
try {
  const fs = await import('node:fs'), pth = await import('node:path'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const las = f => fs.readFileSync(pth.join(rot, f), 'utf8');
  const jsFel = f => f.filter(e => !/firebase|posthog/i.test(e));

  // A: datafilen är aktuell, och sidans egna ?v= följer spelets V
  let aktuell = true, utskrift = '';
  try {
    utskrift = execFileSync(process.execPath, [pth.join(rot, 'tools', 'make-flaggalleri.mjs'), '--check'], { stdio: 'pipe' }).toString();
  } catch (e) { aktuell = false; utskrift = String(e.stderr || e); }
  ok('v115: flaggalleriets data är aktuell (node tools/make-flaggalleri.mjs --check)', aktuell, utskrift.trim().slice(0, 200));
  const sidHtml = las('flaggor.html');
  const versioner = [...sidHtml.matchAll(/[\w.-]+\?v=(\d+)/g)].filter(m => !m[0].startsWith('manifest.webmanifest')).map(m => m[0]);
  const seo = {
    titel: /<title>Alla flaggor med minnesbilder \| Jonas geografi<\/title>/.test(sidHtml),
    beskrivning: /<meta name="description" content="[^"]{60,}">/.test(sidHtml),
    kanonisk: sidHtml.includes('<link rel="canonical" href="https://www.jonasgeografi.se/flaggor.html">'),
    og: ['og:title', 'og:description', 'og:url', 'og:type'].every(t => sidHtml.includes(`property="${t}"`)),
  };
  ok('v115: flaggalleriet har titel, beskrivning, kanonisk adress och og-taggar, och alla sidans ?v= är spelets V',
    Object.values(seo).every(Boolean) && versioner.length >= 3 && versioner.every(v => v.endsWith('?v=' + V)),
    JSON.stringify({ seo, versioner }));

  const LSG = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');";
  const gctx = await browser.newContext({ viewport: { width: 1100, height: 750 }, serviceWorkers: 'block' });
  const g = await gctx.newPage();
  const gFel = [], gUrls = [], gTrasiga = [];
  g.on('pageerror', e => gFel.push(String(e)));
  g.on('request', r => gUrls.push(r.url()));
  g.on('response', r => { if (r.status() >= 400 && r.url().startsWith(BASE) && !/favicon/.test(r.url())) gTrasiga.push(r.status() + ' ' + r.url()); });
  await g.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
  // produktionens rewrite "/" → glob.html (firebase.json); http-servern har den inte
  await g.route(u => u.href.startsWith(BASE + '/') && u.pathname === '/',
    r => r.fulfill({ status: 200, contentType: 'text/html', body: las('glob.html') }));
  await g.addInitScript(LSG);
  await g.goto(BASE + '/flaggor.html', { waitUntil: 'domcontentloaded' });
  await g.waitForSelector('body[data-klar]', { timeout: 20000 });

  // B: 202 kort, flikarna filtrerar efter regionernas egna config.json
  const config = {};
  for (const slug of ['europa', 'afrika', 'asien', 'nordamerika', 'vastindien', 'sydamerika', 'oceanien']) {
    config[slug] = JSON.parse(las(`assets/${slug}/config.json`)).countries.map(c => c.name).sort().join('|');
  }
  const flikar = await g.evaluate(() => {
    const synliga = () => [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden);
    const ut = { kort: document.querySelectorAll('#galleri .kort').length };
    for (const b of document.querySelectorAll('#flikar .flik')) {
      b.click();
      const s = synliga();
      ut[b.dataset.flik] = { antal: s.length, namn: s.map(k => k.dataset.land).sort().join('|'), etikett: b.querySelector('.antal').textContent,
        status: document.getElementById('status').textContent, hash: location.hash,
        tryckta: [...document.querySelectorAll('#flikar .flik[aria-pressed="true"]')].map(x => x.dataset.flik).join(),
        spela: document.getElementById('spela').getAttribute('href') };
    }
    return ut;
  });
  const flikFel = Object.entries(config).filter(([slug, namn]) => !flikar[slug] || flikar[slug].namn !== namn
    || flikar[slug].etikett !== String(flikar[slug].antal) || flikar[slug].hash !== '#' + slug || flikar[slug].tryckta !== slug
    || flikar[slug].spela !== '/?region=' + slug).map(([s]) => s);
  ok('v115: flaggalleriet: 202 flaggor under Alla, och varje världsdel visar precis sina länder (Turkiet i Europa och Asien)',
    flikar.kort === 202 && flikar.alla.antal === 202 && flikar.alla.etikett === '202' && flikar.alla.status === '202 flaggor från hela världen'
    && flikar.europa.antal === 49 && flikar.afrika.antal === 55 && flikar.vastindien.antal === 9
    && flikar.europa.namn.includes('Turkiet') && flikar.asien.namn.includes('Turkiet') && flikFel.length === 0,
    JSON.stringify({ kort: flikar.kort, flikFel, alla: flikar.alla.antal, europa: flikar.europa && flikar.europa.status }));

  // C: vändningen (musen och tangentbordet)
  await g.click('#flikar [data-flik="europa"]');
  const fbs = new Map(JSON.parse(las('assets/flaggbilder.json')).bilder.map(b => [b.land, b]));
  const kortLage = land => g.evaluate(l => {
    const k = document.querySelector(`.kort[data-land="${l}"]`);
    const img = k.querySelector('.minnesbild');
    return { vand: k.classList.contains('vand'), tryckt: k.querySelector('.vand-knapp').getAttribute('aria-pressed'),
      etikett: k.querySelector('.vand-knapp').getAttribute('aria-label'), flagga: !k.querySelector('.fram').hidden,
      bild: !k.querySelector('.bak').hidden && img.complete && img.naturalWidth > 0, src: img.getAttribute('src'),
      text: k.querySelector('.minne').hidden ? '' : k.querySelector('.minne').innerText, namn: k.querySelector('.namn').innerText };
  }, land);
  const vantaVand = (land, vand) => g.waitForFunction(([l, v]) => {
    const k = document.querySelector(`.kort[data-land="${l}"]`);
    const img = k.querySelector('.minnesbild');
    return k.classList.contains('vand') === v && (!v || (img.complete && img.naturalWidth > 0));
  }, [land, vand], { timeout: 10000 });
  await g.click('.kort[data-land="Sverige"] .vand-knapp');
  await vantaVand('Sverige', true);
  const sv1 = await kortLage('Sverige');
  await g.click('.kort[data-land="Sverige"] .vand-knapp');
  await vantaVand('Sverige', false);
  await g.waitForTimeout(450);
  const sv2 = await kortLage('Sverige');
  const fbSv = fbs.get('Sverige');
  ok('v115: flaggalleriet: ett klick vänder flaggan till Jonas minnesbild med texten under, ett klick till vänder tillbaka',
    sv1.vand && sv1.tryckt === 'true' && !sv1.flagga && sv1.bild && sv1.src === fbSv.bild + '?h=' + fbSv.h && sv1.text.includes(fbSv.text)
    && sv1.etikett === 'Minnesbilden för Sverige'
    && !sv2.vand && sv2.tryckt === 'false' && sv2.flagga && sv2.text === '' && sv2.namn === 'Sverige',
    JSON.stringify({ sv1, sv2 }).slice(0, 300));
  await g.focus('.kort[data-land="Norge"] .vand-knapp');
  await g.keyboard.press('Enter');
  await vantaVand('Norge', true);
  await g.waitForTimeout(450);
  await g.keyboard.press('Space');
  await vantaVand('Norge', false);
  ok('v115: flaggalleriet: korten är knappar som vänds med Enter och mellanslag', true);
  // Nordirland: Storbritanniens bild och noten; de fem utan text: bara bilden
  await g.click('#flikar [data-flik="alla"]');
  const utanText = [...fbs.values()].filter(b => !b.text).map(b => b.land);
  for (const land of ['Nordirland', ...utanText]) await g.click(`.kort[data-land="${land}"] .vand-knapp`);
  for (const land of ['Nordirland', ...utanText]) await vantaVand(land, true);
  const ni = await kortLage('Nordirland');
  const utan = await g.evaluate(l => l.map(land => {
    const k = document.querySelector(`.kort[data-land="${land}"]`);
    return !k.querySelector('.minnestext') && k.querySelector('.minnesbild').naturalWidth > 0;
  }), utanText);
  ok('v115: flaggalleriet: Nordirland visar Storbritanniens bild med noten, och de fem utan text bara bilden',
    utanText.length === 5 && ni.src.startsWith('assets/flaggbilder/storbritannien.webp') && ni.bild
    && ni.text.includes('Nordirland använder Storbritanniens flagga.') && utan.every(Boolean),
    JSON.stringify({ utanText, ni: ni.src, utan }));
  for (const land of ['Nordirland', ...utanText]) await g.click(`.kort[data-land="${land}"] .vand-knapp`);
  for (const land of ['Nordirland', ...utanText]) await vantaVand(land, false);

  // D: Dölj namnen: inga namn (inte heller för skärmläsaren) förrän kortet vänds
  await g.click('#flikar [data-flik="sydamerika"]');
  await g.click('#dolj-namn');
  const dolt = await g.evaluate(() => {
    const kort = [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden);
    return { tryckt: document.getElementById('dolj-namn').getAttribute('aria-pressed'), antal: kort.length,
      namn: kort.filter(k => k.querySelector('.namn').innerText.trim() !== '?').length,
      etiketter: kort.filter(k => (k.querySelector('.vand-knapp').getAttribute('aria-label') + k.querySelector('.vand-knapp').title).includes(k.dataset.land)).length,
      text: document.getElementById('galleri').innerText };
  });
  await g.click('.kort[data-land="Chile"] .vand-knapp');
  await vantaVand('Chile', true);
  const chile = await kortLage('Chile');
  await g.click('#dolj-namn');
  const igen = await g.evaluate(() => ({ tryckt: document.getElementById('dolj-namn').getAttribute('aria-pressed'),
    namn: [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden && k.querySelector('.namn').innerText === k.dataset.land).length }));
  ok('v115: flaggalleriet: Dölj namnen gömmer namnen (också i knapparnas etiketter), ett vänt kort visar namnet, och de kommer tillbaka',
    dolt.tryckt === 'true' && dolt.antal === 13 && dolt.namn === 0 && dolt.etiketter === 0 && !/Chile|Brasilien|Peru/.test(dolt.text)
    && chile.namn === 'Chile' && chile.etikett === 'Minnesbilden för Chile' && chile.bild
    && igen.tryckt === 'false' && igen.namn === 13,
    JSON.stringify({ dolt: { ...dolt, text: dolt.text.slice(0, 60) }, chile: chile.namn, igen }));
  await g.click('.kort[data-land="Chile"] .vand-knapp');
  await vantaVand('Chile', false);

  // E: Alla bilder vänder alla kort i fliken, och tillbaka
  await g.click('#alla-bilder');
  await g.waitForFunction(() => [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden).every(k => k.classList.contains('vand')), null, { timeout: 10000 });
  const alla = await g.evaluate(() => {
    const kort = [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden);
    return { tryckt: document.getElementById('alla-bilder').getAttribute('aria-pressed'), antal: kort.length,
      bilder: kort.filter(k => !k.querySelector('.bak').hidden && k.querySelector('.fram').hidden).length,
      texter: kort.filter(k => !k.querySelector('.minne').hidden).length,
      utanText: kort.filter(k => !k.querySelector('.minnestext')).map(k => k.dataset.land).join() };
  });
  await g.click('#alla-bilder');
  await g.waitForFunction(() => [...document.querySelectorAll('#galleri .kort')].every(k => !k.classList.contains('vand')), null, { timeout: 10000 });
  ok('v115: flaggalleriet: Alla bilder vänder alla flaggor i fliken till minnesbilderna med texterna, och tillbaka',
    alla.tryckt === 'true' && alla.antal === 13 && alla.bilder === 13 && alla.texter === 13 && alla.utanText === 'Franska Guyana'
    && (await g.getAttribute('#alla-bilder', 'aria-pressed')) === 'false', JSON.stringify(alla));

  // F: sökningen (utan accenter, & = och) och "Sök i hela världen"
  const sok = async (flik, q) => {
    await g.click(`#flikar [data-flik="${flik}"]`);
    await g.fill('#sok', q);
    return g.evaluate(() => [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden).map(k => k.dataset.land).join(','));
  };
  const s1 = await sok('alla', 'kongo'), s2 = await sok('alla', 'osterrike'), s3 = await sok('alla', 'trinidad och');
  const s4 = await sok('europa', 'kenya');
  const tomtSyns = await g.evaluate(() => !document.getElementById('tomt').hidden && /Sök i hela världen/.test(document.getElementById('tomt').innerText));
  await g.click('#tomt button');
  const s5 = await g.evaluate(() => [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden).map(k => k.dataset.land).join(',')
    + '|' + document.querySelector('#flikar [aria-pressed="true"]').dataset.flik);
  await g.fill('#sok', '');
  ok('v115: flaggalleriet: sökningen hittar Kongo, osterrike, "trinidad och", och i fel världsdel erbjuder den hela världen',
    s1 === 'Demokratiska Republiken Kongo,Kongo-Brazzaville' && s2 === 'Österrike' && s3 === 'Trinidad & Tobago'
    && s4 === '' && tomtSyns && s5 === 'Kenya|alla', JSON.stringify({ s1, s2, s3, s4, tomtSyns, s5 }));

  // G: inga trasiga bilder: varje flagga och minnesbild finns, och allt som laddats har ritats
  const bilder = await g.evaluate(async () => {
    const urls = new Set();
    for (const k of document.querySelectorAll('#galleri .kort')) urls.add(k.querySelector('.flagga').getAttribute('src'));
    const fb = (await (await fetch('assets/flaggbilder.json?v=' + Date.now())).json()).bilder;
    for (const b of fb) urls.add(b.bild + (b.h ? '?h=' + b.h : ''));
    const fel = [];
    await Promise.all([...urls].map(async u => {
      const r = await fetch(u);
      if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) fel.push(r.status + ' ' + u);
    }));
    const ritade = [...document.images].filter(i => i.complete && i.getAttribute('src'));
    return { antal: urls.size, fel, trasiga: ritade.filter(i => !i.naturalWidth).map(i => i.getAttribute('src')), ritade: ritade.length };
  });
  ok('v115: flaggalleriet: inga trasiga bilder (alla flaggor och minnesbilder finns, inga 404)',
    bilder.antal > 300 && bilder.fel.length === 0 && bilder.trasiga.length === 0 && gTrasiga.length === 0,
    JSON.stringify({ ...bilder, gTrasiga }).slice(0, 300));
  ok('v115: flaggalleriet laddar datan med ?v=' + V + ' och har inga JS-fel',
    gUrls.some(u => u.includes('assets/flaggalleri.json?v=' + V)) && gUrls.some(u => u.includes('assets/flaggbilder.json?v=' + V))
    && gUrls.some(u => u.includes('kakor.js?v=' + V)) && jsFel(gFel).length === 0, jsFel(gFel).join(' | ').slice(0, 200));

  // H: telefonen: två kolumner, ingen sidledsskroll, verktygsraden står kvar överst
  const tel = [];
  for (const [w, h] of [[390, 844], [320, 568]]) {
    await g.setViewportSize({ width: w, height: h });
    await g.click('#flikar [data-flik="alla"]');
    await g.evaluate(() => scrollTo(0, 3000));
    await g.waitForTimeout(200);
    tel.push(await g.evaluate(() => {
      const kort = [...document.querySelectorAll('#galleri .kort')].slice(0, 3).map(k => Math.round(k.getBoundingClientRect().top));
      const knappar = ['dolj-namn', 'alla-bilder', 'sok'].map(id => document.getElementById(id).getBoundingClientRect());
      return { bredd: document.scrollingElement.scrollWidth, inner: innerWidth, kolumner: kort[0] === kort[1] && kort[1] !== kort[2],
        verktyg: Math.round(document.getElementById('verktyg').getBoundingClientRect().top),
        knapparInne: knappar.every(r => r.left >= 0 && r.right <= innerWidth && r.width >= 30) };
    }));
  }
  await g.setViewportSize({ width: 1100, height: 750 });
  ok('v115: flaggalleriet på telefonen (390, 320): två kolumner, ingen sidledsskroll, verktygsraden står kvar överst',
    tel.every(t => t.bredd <= t.inner && t.kolumner && t.verktyg === 0 && t.knapparInne), JSON.stringify(tel));

  // I: länken tillbaka till spelet (utan att ha kommit därifrån: startsidan)
  await g.evaluate(() => scrollTo(0, 0));
  const tillbaka = await g.getAttribute('#till-spelet', 'href');
  await g.click('#till-spelet');
  await g.waitForFunction("typeof gaTillRegion === 'function' && document.body.classList.contains('startlage')", null, { timeout: 45000 });
  ok('v115: flaggalleriets "Till spelet" går till spelets startsida', tillbaka === '/' && new URL(g.url()).pathname === '/', g.url());

  // J: spelet länkar hit: Utforska + Flaggor, quizen med Flaggor (inte Länder)
  await g.goto(BASE + '/glob.html?region=europa', { waitUntil: 'domcontentloaded' });
  await g.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'europa' && COUNTRIES.length > 0", null, { timeout: 45000 });
  await g.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
  const LANKAR = `['galleri-quiz', 'galleri-klar', 'galleri-utforska', 'galleri-kort'].map(id => { const a = document.getElementById(id);
    return a ? id + ':' + (a.offsetParent !== null ? 'syns' : 'dold') + ':' + a.getAttribute('href') : id + ':saknas'; }).join(' ')`;
  const lLand = await g.evaluate(LANKAR);
  await g.evaluate(`document.querySelector('#utforska-val [data-utforska="flagga"]').click()`);
  await g.waitForTimeout(400);
  const lUtf = await g.evaluate(LANKAR);
  await g.click('#flaggtavla .tavla-ruta >> nth=2');
  await g.waitForTimeout(500);
  const lKort = await g.evaluate(LANKAR);
  await g.evaluate(`document.querySelector('.mode-btn[data-mode="seterra"]').click()`);
  await g.waitForFunction('!!seterraTarget', null, { timeout: 10000 });
  await g.evaluate(`document.querySelector('#fraga-val [data-fraga="flagga"]').click()`);
  await g.waitForFunction("document.body.classList.contains('flaggtavla')", null, { timeout: 10000 });
  await g.waitForTimeout(300);
  const lQuiz = await g.evaluate(LANKAR);
  await g.evaluate(`document.querySelector('#fraga-val [data-fraga="land"]').click()`);
  await g.waitForTimeout(300);
  const lQuizLand = await g.evaluate(LANKAR);
  const H = 'flaggor.html#europa';
  ok('v115: spelet länkar till flaggalleriet (📖 Alla flaggor med minnesbilder) i Utforska + Flaggor och quizen med Flaggor, inte med Länder',
    !/syns/.test(lLand)
    && lUtf === `galleri-quiz:dold:${H} galleri-klar:dold:${H} galleri-utforska:syns:${H} galleri-kort:dold:${H}`
    && lKort === `galleri-quiz:dold:${H} galleri-klar:dold:${H} galleri-utforska:dold:${H} galleri-kort:syns:${H}`
    && lQuiz === `galleri-quiz:syns:${H} galleri-klar:dold:${H} galleri-utforska:dold:${H} galleri-kort:dold:${H}`
    && !/syns/.test(lQuizLand)
    && (await g.textContent('#galleri-quiz')).trim() === '📖 Alla flaggor med minnesbilder',
    JSON.stringify({ lLand, lUtf, lKort, lQuiz, lQuizLand }));
  // klicket: galleriet öppnas på Europa, och Till spelet går tillbaka till Europa
  await g.evaluate(`document.querySelector('.mode-btn[data-mode="explore"]').click()`);
  await g.waitForTimeout(400);
  await g.locator('.galleri-lank:visible').first().click();
  await g.waitForSelector('body[data-klar]', { timeout: 20000 });
  const fran = await g.evaluate(() => ({ flik: document.querySelector('#flikar [aria-pressed="true"]').dataset.flik,
    antal: [...document.querySelectorAll('#galleri .kort')].filter(k => !k.hidden).length,
    tillbaka: document.getElementById('till-spelet').getAttribute('href'), spela: document.getElementById('spela').getAttribute('href') }));
  ok('v115: länken från spelet öppnar galleriet på regionens världsdel, och Till spelet går tillbaka dit',
    fran.flik === 'europa' && fran.antal === 49 && fran.tillbaka === '/?region=europa' && fran.spela === '/?region=europa',
    JSON.stringify(fran));
  await gctx.close();

  // K: inte på engelska sajten: målet en laddar inte upp sidan eller datan,
  // och engelska bygget (make-sajt-html) nämner den inte
  const fb = JSON.parse(las('firebase.json'));
  const ign = t => fb.hosting.find(h => h.target === t).ignore;
  const tmp = fs.mkdtempSync(pth.join((await import('node:os')).tmpdir(), 'galleri-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const f of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, f), pth.join(tmp, f));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  ok('v115: flaggalleriet finns inte på engelska sajten (firebase.json en: ignore; engelska bygget nämner det inte)',
    ign('en').includes('flaggor.html') && ign('en').includes('assets/flaggalleri.json')
    && !ign('sv').includes('flaggor.html') && !ign('sv').includes('assets/flaggalleri.json')
    && !enHtml.includes('flaggor.html') && !/<script src="flaggtavla\.js/.test(enHtml) && /<script src="flaggtavla\.js/.test(las('glob.html')),
    JSON.stringify({ en: ign('en').slice(-4) }));
} catch (e) {
  ok('v115: flaggalleriet', false, String(e && e.stack || e).slice(0, 300));
}

// ── v115: flaggnyheten för återvändare (FLAGG_TIPS i glob-spel.js) ──
// Den som gått rundturen förut (rundtur-klar) får en gång, först av
// startsidans notiser, veta att flaggorna finns: "Visa mig flaggorna!" går
// till flaggalleriet, "Tack, bra att veta!" och Escape stänger. Sedd en gång
// (flagg-tips-klar) kommer den aldrig igen. Nya besökare får rundturen, och
// spelgenomgången (som berättar om flaggorna) sätter flagg-tips-klar.
// Aldrig på engelska sajten. Kakrutan kliver undan medan Jonas pratar.
// Huvudstadsnyheten (v119, egna tester nedan) kommer före; här är den sedd.
try {
  const fs = await import('node:fs'), pth = await import('node:path'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const ATER = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');";
  const sidor = [];
  const ny = async (sok, init, { w = 1100, h = 750, mobil = false, html = null } = {}) => {
    const ctx = await utanVisaAllt({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [];
    p.on('pageerror', e => fel.push(String(e)));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (html) await p.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    if (init) await p.addInitScript('try { ' + init + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    return { p, fel, ctx };
  };
  const UPPE = "document.getElementById('intro-overlay').style.display !== 'none'";
  const NOTIS = `(() => { const l = document.getElementById('intro-lank'), n = document.getElementById('intro-nasta');
    return { text: document.getElementById('intro-text').textContent, uppe: ${UPPE},
      lank: l.hidden ? null : l.textContent, href: l.getAttribute('href'), fokus: document.activeElement === l,
      nasta: n.textContent, hoppa: getComputedStyle(document.getElementById('intro-hoppa')).display,
      lankFarg: getComputedStyle(l).backgroundColor, nastaFarg: getComputedStyle(n).backgroundColor,
      klar: localStorage.getItem('flagg-tips-klar') }; })()`;
  const jsFel = f => f.filter(e => !/firebase/i.test(e));
  const startKlar = "document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map && map.isStyleLoaded()";

  // A: återvändare ser nyheten, stänger, och den kommer inte igen
  const a = await ny('/glob.html', ATER);
  await a.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await a.p.waitForTimeout(300);
  const a1 = await a.p.evaluate(NOTIS);
  await a.p.click('#intro-nasta');
  await a.p.waitForTimeout(400);
  const a2 = await a.p.evaluate(NOTIS);
  await a.p.reload({ waitUntil: 'domcontentloaded' });
  await a.p.waitForFunction(startKlar, null, { timeout: 45000 });
  await a.p.waitForTimeout(4500);   // notiserna kommer 1,5 s efter att globen ritats klart
  const a3 = await a.p.evaluate(NOTIS);
  ok('v115: återvändare får flaggnyheten en gång (länken till galleriet är huvudknappen och har fokus), Tack stänger och den kommer inte igen',
    a1.uppe && /alla världens flaggor/.test(a1.text) && /^Psst/.test(a1.text) && a1.lank === 'Visa mig flaggorna!' && a1.href === 'flaggor.html'
    && a1.fokus && a1.nasta === 'Tack, bra att veta!' && a1.hoppa === 'none' && a1.lankFarg === 'rgb(255, 220, 50)' && a1.nastaFarg !== a1.lankFarg && !a1.klar
    && !a2.uppe && a2.klar === '1' && !a3.uppe && jsFel(a.fel).length === 0,
    JSON.stringify({ a1, a2: [a2.uppe, a2.klar], a3: a3.uppe, fel: jsFel(a.fel) }).slice(0, 400));
  await a.ctx.close();

  // B: länken går till flaggalleriet och räknas som sedd
  const b = await ny('/glob.html', ATER);
  await b.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await b.p.click('#intro-lank');
  await b.p.waitForSelector('body[data-klar]', { timeout: 20000 });
  const bKlar = await b.p.evaluate("localStorage.getItem('flagg-tips-klar')");
  ok('v115: flaggnyhetens "Visa mig flaggorna!" öppnar flaggalleriet och räknas som sedd',
    new URL(b.p.url()).pathname === '/flaggor.html' && bKlar === '1', b.p.url() + ' ' + bKlar);
  await b.ctx.close();

  // C: Escape stänger (och räknas som sedd)
  const c = await ny('/glob.html', ATER);
  await c.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await c.p.keyboard.press('Escape');
  await c.p.waitForTimeout(300);
  const cc = await c.p.evaluate(NOTIS);
  ok('v115: Escape stänger flaggnyheten', !cc.uppe && cc.klar === '1', JSON.stringify([cc.uppe, cc.klar]));
  await c.ctx.close();

  // D: en i taget: flaggnyheten först, sedan feedbacknotisen (för den som inte sett den)
  const d = await ny('/glob.html', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('huvudstad-tips-klar','1');");
  await d.p.waitForFunction(UPPE, null, { timeout: 45000 });
  const d1 = await d.p.evaluate(NOTIS);
  await d.p.click('#intro-nasta');
  await d.p.waitForTimeout(400);
  const d2 = await d.p.evaluate(NOTIS);
  ok('v115: flaggnyheten kommer före feedbacknotisen, och feedbacknotisen är som förr (utan länk)',
    /alla världens flaggor/.test(d1.text) && d2.uppe && /Bakom brevet/.test(d2.text) && d2.lank === null && d2.nasta === 'Tack, bra att veta!',
    JSON.stringify({ d1: d1.text.slice(0, 40), d2 }).slice(0, 300));
  await d.ctx.close();

  // E: nya besökare får rundturen, inte nyheten; spelgenomgången sätter flagg-tips-klar
  const e = await ny('/glob.html', null);
  await e.p.waitForFunction(UPPE, null, { timeout: 45000 });
  const e1 = await e.p.evaluate(NOTIS);
  await e.ctx.close();
  // Sydamerika: ingen delvalsruta, så spelgenomgången börjar direkt
  const e2 = await ny('/glob.html?region=sydamerika', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');");
  await e2.p.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'sydamerika'", null, { timeout: 45000 });
  await e2.p.waitForFunction(UPPE, null, { timeout: 20000 });
  for (let i = 0; i < 12 && await e2.p.evaluate(UPPE); i++) { await e2.p.click('#intro-nasta'); await e2.p.waitForTimeout(250); }
  const e3 = await e2.p.evaluate("[localStorage.getItem('speltur-klar'), localStorage.getItem('flagg-tips-klar')]");
  ok('v115: nya besökare får rundturen (inte flaggnyheten), och klar spelgenomgång (som visar Flaggor) räknas som sedd nyhet',
    /Det är jag som är Jonas/.test(e1.text) && e1.lank === null && !e1.klar && e3[0] === '1' && e3[1] === '1',
    JSON.stringify({ e1: e1.text.slice(0, 50), lank: e1.lank, e3 }));
  await e2.ctx.close();

  // F: kakrutan kliver undan medan nyheten visas och kommer tillbaka efteråt
  const f = await ny('/glob.html', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');");
  await f.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await f.p.waitForTimeout(2200);
  const KAK = "(() => { const k = document.getElementById('kakruta'); return !k ? 'ingen' : k.classList.contains('undan') ? 'undan' : k.classList.contains('inne') ? 'inne' : 'annat'; })()";
  const f1 = await f.p.evaluate(KAK);
  await f.p.click('#intro-nasta');
  await f.p.waitForFunction("(() => { const k = document.getElementById('kakruta'); return !!k && k.classList.contains('inne') && !k.classList.contains('undan'); })()", null, { timeout: 10000 });
  ok('v115: kakrutan syns inte medan flaggnyheten visas, och kommer när den stängts', f1 === 'ingen' || f1 === 'undan', f1);
  await f.ctx.close();

  // G: telefonen: bubblan och båda knapparna ryms på skärmen
  const tel = [];
  for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
    const g = await ny('/glob.html', ATER, { w, h, mobil: true });
    await g.p.waitForFunction(UPPE, null, { timeout: 45000 });
    await g.p.waitForTimeout(400);
    tel.push(await g.p.evaluate(([w, h]) => {
      const r = id => document.getElementById(id).getBoundingClientRect();
      const inne = b => b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && b.width > 0;
      const l = r('intro-lank'), n = r('intro-nasta'), bub = r('intro-bubbla');
      const krock = !(l.right <= n.left || n.right <= l.left || l.bottom <= n.top || n.bottom <= l.top);
      return { w, h, bubbla: inne(bub), lank: inne(l), nasta: inne(n), krock, lankH: Math.round(l.height), nastaH: Math.round(n.height) };
    }, [w, h]));
    await g.ctx.close();
  }
  ok('v115: flaggnyheten på telefonen (390 × 844, 320 × 568, 844 × 390): bubblan och båda knapparna ryms och krockar inte',
    tel.every(t => t.bubbla && t.lank && t.nasta && !t.krock && t.lankH >= 30 && t.nastaH >= 30), JSON.stringify(tel));

  // H: aldrig på engelska sajten
  const tmp = fs.mkdtempSync(pth.join((await import('node:os')).tmpdir(), 'nyhet-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const fil of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, fil), pth.join(tmp, fil));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const en = await ny('/allusstates.html', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1');", { html: enHtml });
  await en.p.waitForFunction("typeof SPRAK !== 'undefined' && SPRAK.lang === 'en' && typeof startaFlaggTips === 'function' && typeof map !== 'undefined' && !!map", null, { timeout: 45000 });
  await en.p.waitForTimeout(5000);
  const enRes = await en.p.evaluate(`({ uppe: ${UPPE}, text: document.getElementById('intro-text').textContent, forsok: startaFlaggTips(null),
    klar: localStorage.getItem('flagg-tips-klar') })`);
  ok('v115: flaggnyheten visas aldrig på engelska sajten', !/flaggor/i.test(enRes.text) && enRes.forsok === false && !enRes.klar && !enHtml.includes('flaggor.html'),
    JSON.stringify(enRes).slice(0, 200));
  for (const ctx of sidor) await ctx.close().catch(() => {});
} catch (e) {
  ok('v115: flaggnyheten', false, String(e && e.stack || e).slice(0, 300));
}

// ── v115: Alla flaggor på startsidan (Jonas 2026-12-02) ──
// En mångfärgad knapp bland världsdelarna går till flaggalleriet. Den är en
// vanlig länk (inte en region): ingen medalj, ingen ▶, inget gaTillRegion.
// På surfplattor och telefoner krockar den inte med high five-gubben.
// Engelska sajten har ingen sådan knapp och nämner inte flaggor.html.
try {
  const fs = await import('node:fs'), pth = await import('node:path'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const LS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('medalj-world','100'); localStorage.setItem('medalj-flagga-world','100');";
  const jsFel = f => f.filter(e => !/firebase|posthog/i.test(e));
  const sidor = [];
  const ny = async (sok, { w = 1100, h = 750, mobil = false, html = null } = {}) => {
    const ctx = await utanVisaAllt({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [];
    p.on('pageerror', e => fel.push(String(e)));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (html) await p.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    await p.addInitScript('try { ' + LS + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction("typeof SPRAK !== 'undefined' && document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map", null, { timeout: 45000 });
    return { p, fel };
  };
  const LAGE = `(() => { const k = document.getElementById('flagg-knapp'); if (!k) return { finns: false };
    const r = k.getBoundingClientRect(), hf = document.getElementById('start-hifi').getBoundingClientRect();
    const ihop = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const alla = [...document.querySelectorAll('.start-knappar .knapp')].map(x => x.getBoundingClientRect());
    return { finns: true, synlig: !k.hidden && r.width > 60 && r.height > 30, text: k.textContent.trim(), href: k.getAttribute('href'),
      bakgrund: getComputedStyle(k).backgroundImage.includes('svg'), etikett: !!k.querySelector('.etikett'), sist: k === document.querySelector('.start-knappar').lastElementChild,
      medaljer: k.querySelectorAll('.medalj, .medalj-huvudstad, .medalj-flagga').length, video: !!k.querySelector('.knapp-video'),
      varldMedalj: !!document.querySelector('.start-knappar a[href="?region=world"] .medalj'),
      krockHifi: ihop(r, hf), innanfor: alla.every(a => a.left >= 0 && a.right <= innerWidth && a.top >= 0 && a.bottom <= innerHeight) }; })()`;
  // A: datorn, svenska sajten som den släpps
  const d = await ny('/glob.html');
  // medaljerna sätts strax efter att startsidan visats
  await d.p.waitForFunction(`!!document.querySelector('.start-knappar a[href="?region=world"] .medalj')`, null, { timeout: 15000 }).catch(() => {});
  await d.p.waitForTimeout(300);
  const dl = await d.p.evaluate(LAGE);
  ok('v115: startsidans knapp Alla flaggor: sist bland världsdelarna, med flaggfält och vit etikett, utan medalj och ▶',
    dl.finns && dl.synlig && dl.text.includes('Alla flaggor') && dl.href === 'flaggor.html' && dl.bakgrund && dl.etikett && dl.sist
      && dl.medaljer === 0 && !dl.video && dl.varldMedalj, JSON.stringify(dl));
  await d.p.click('#flagg-knapp');
  await d.p.waitForURL(/flaggor\.html/, { timeout: 15000 }).catch(() => {});
  ok('v115: Alla flaggor öppnar flaggalleriet', /\/flaggor\.html$/.test(d.p.url()) && jsFel(d.fel).length === 0, d.p.url() + ' ' + jsFel(d.fel).join(' | ').slice(0, 200));
  await d.p.context().close().catch(() => {});
  // B: storlekarna: ingen krock med high five-gubben, allt ryms
  const mat = [];
  for (const [w, h, mobil] of [[820, 1180, true], [768, 1024, true], [1024, 768, false], [390, 844, true], [360, 640, true], [740, 360, true], [1440, 900, false]]) {
    const s = await ny('/glob.html', { w, h, mobil });
    await s.p.waitForTimeout(1200);
    mat.push({ vy: w + '×' + h, ...(await s.p.evaluate(LAGE)) });
    // stäng direkt: åtta öppna globsidor samtidigt (programvaru-WebGL) svälter maskinen
    await s.p.context().close().catch(() => {});
  }
  ok('v115: Alla flaggor krockar inte med high five-gubben och ryms (820 × 1180, 768 × 1024, 1024 × 768, 390 × 844, 360 × 640, 740 × 360, 1440 × 900)',
    mat.every(m => m.finns && m.synlig && !m.krockHifi && m.innanfor), JSON.stringify(mat.map(m => [m.vy, m.synlig, m.krockHifi, m.innanfor])));
  // C: engelska sajten
  const tmp = fs.mkdtempSync(pth.join((await import('node:os')).tmpdir(), 'flaggknapp-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const fil of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, fil), pth.join(tmp, fil));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const ctxE = await utanVisaAllt({ viewport: { width: 1100, height: 750 }, serviceWorkers: 'block' });
  sidor.push(ctxE);
  const pe = await ctxE.newPage();
  await pe.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
  await pe.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: enHtml }));
  await pe.addInitScript('try { ' + LS + ' } catch (e) {}');
  await pe.goto(BASE + '/allusstates.html', { waitUntil: 'domcontentloaded' });
  await pe.waitForFunction("typeof SPRAK !== 'undefined' && SPRAK.lang === 'en' && typeof map !== 'undefined' && !!map", null, { timeout: 45000 });
  const enKnapp = await pe.evaluate("!!document.getElementById('flagg-knapp')");
  ok('v115: engelska sajten har ingen Alla flaggor-knapp och nämner inte flaggor.html', !enKnapp && !enHtml.includes('flaggor.html'), String(enKnapp));
  for (const ctx of sidor) await ctx.close().catch(() => {});
} catch (e) {
  ok('v115: Alla flaggor på startsidan', false, String(e && e.stack || e).slice(0, 300));
}

// ── v119: huvudstadsnyheten för återvändare (HUVUDSTAD_TIPS i glob-spel.js) ──
// Huvudstäderna släpptes i v118. Den som gått rundturen förut får en gång,
// först av startsidans notiser (före flaggnyheten), veta att de finns:
// "Visa huvudstäderna!" öppnar Sydamerika i Utforska med Huvudstäder
// valt, "Tack, bra att veta!" och Escape stänger. Sedd en gång
// (huvudstad-tips-klar) kommer den aldrig igen. En klar spelgenomgång med
// huvudstadssteget räknas som sedd. Aldrig på engelska sajten. Sidorna är
// rena (utanVisaAllt): så som en vanlig besökare ser sajten.
try {
  const fs = await import('node:fs'), pth = await import('node:path'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const ATER = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1');";
  const sidor = [];
  const ny = async (sok, init, { w = 1100, h = 750, mobil = false, html = null } = {}) => {
    const ctx = await utanVisaAllt({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [];
    p.on('pageerror', e => fel.push(String(e)));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (html) await p.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    if (init) await p.addInitScript('try { ' + init + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    return { p, fel, ctx };
  };
  const UPPE = "document.getElementById('intro-overlay').style.display !== 'none'";
  const NOTIS = `(() => { const l = document.getElementById('intro-lank'), n = document.getElementById('intro-nasta');
    return { text: document.getElementById('intro-text').textContent, uppe: ${UPPE},
      lank: l.hidden ? null : l.textContent, href: l.getAttribute('href'), fokus: document.activeElement === l,
      nasta: n.textContent, hoppa: getComputedStyle(document.getElementById('intro-hoppa')).display,
      bild: document.getElementById('intro-jonas').getAttribute('src'),
      video: document.getElementById('intro-video').hidden ? null : document.getElementById('intro-video').textContent,
      klar: localStorage.getItem('huvudstad-tips-klar'), flaggKlar: localStorage.getItem('flagg-tips-klar') }; })()`;
  const jsFel = f => f.filter(e => !/firebase/i.test(e));
  const startKlar = "document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map && map.isStyleLoaded()";

  // A: återvändare ser nyheten, stänger, och den kommer inte igen
  const a = await ny('/glob.html', ATER);
  await a.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await a.p.waitForTimeout(300);
  const a1 = await a.p.evaluate(NOTIS);
  await a.p.click('#intro-nasta');
  await a.p.waitForTimeout(400);
  const a2 = await a.p.evaluate(NOTIS);
  await a.p.reload({ waitUntil: 'domcontentloaded' });
  await a.p.waitForFunction(startKlar, null, { timeout: 45000 });
  await a.p.waitForTimeout(4500);   // notiserna kommer 1,5 s efter att globen ritats klart
  const a3 = await a.p.evaluate(NOTIS);
  ok('v119: återvändare får huvudstadsnyheten en gång (länken är huvudknappen och har fokus), Tack stänger och den kommer inte igen',
    a1.uppe && /alla världens huvudstäder/.test(a1.text) && /^Psst/.test(a1.text) && /Huvudstäder/.test(a1.text)
    && a1.lank === 'Visa huvudstäderna!' && a1.href === '?region=sydamerika' && a1.fokus && a1.nasta === 'Tack, bra att veta!'
    && a1.hoppa === 'none' && /stark\.webp/.test(a1.bild) && a1.video === 'Se en video om hur det funkar.' && !a1.klar
    && !a2.uppe && a2.klar === '1' && !a3.uppe && jsFel(a.fel).length === 0,
    JSON.stringify({ a1, a2: [a2.uppe, a2.klar], a3: a3.uppe, fel: jsFel(a.fel) }).slice(0, 500));
  await a.ctx.close();

  // B: länken öppnar Sydamerika i Utforska med Huvudstäder valt och räknas som sedd
  // (förra valet Länder; init-skriptet körs vid varje sidladdning, därav villkoret)
  const b = await ny('/glob.html', ATER + " localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); if (!localStorage.getItem('utforska-fraga')) localStorage.setItem('utforska-fraga','land');");
  await b.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await b.p.click('#intro-lank');
  await b.p.waitForFunction("typeof aktivSlug !== 'undefined' && aktivSlug === 'sydamerika' && document.getElementById('spel-load').style.display === 'none' && COUNTRIES.length > 0", null, { timeout: 45000 });
  await b.p.waitForTimeout(800);
  const bRes = await b.p.evaluate(`({ sok: new URL(location.href).searchParams.get('region'), lage: currentMode, val: utforskVal(),
    aktiv: (document.querySelector('#utforska-val .fraga-btn.active') || {}).textContent,
    tips: headerHint.textContent, video: spelVideoKnapp.dataset.val,
    klar: localStorage.getItem('huvudstad-tips-klar'), sparat: localStorage.getItem('utforska-fraga'), uppe: ${UPPE} })`);
  ok('v119: "Visa huvudstäderna!" öppnar Sydamerika i Utforska med Huvudstäder valt (cirkeltipset, huvudstadsfilmen) och räknas som sedd',
    bRes.lage === 'explore' && bRes.val === 'huvudstad' && bRes.aktiv === 'Huvudstäder' && /vit cirkel/.test(bRes.tips) && bRes.video === 'huvudstad'
    && bRes.klar === '1' && bRes.sparat === 'huvudstad' && !bRes.uppe && jsFel(b.fel).length === 0,
    JSON.stringify(bRes) + ' ' + jsFel(b.fel).join(' | ').slice(0, 200));
  await b.ctx.close();

  // C: Escape stänger (och räknas som sedd)
  const c = await ny('/glob.html', ATER);
  await c.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await c.p.keyboard.press('Escape');
  await c.p.waitForTimeout(300);
  const cc = await c.p.evaluate(NOTIS);
  ok('v119: Escape stänger huvudstadsnyheten', !cc.uppe && cc.klar === '1', JSON.stringify([cc.uppe, cc.klar]));
  await c.ctx.close();

  // D: en i taget: huvudstäderna först, sedan flaggorna, sedan feedbacknotisen
  const d = await ny('/glob.html', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej');");
  await d.p.waitForFunction(UPPE, null, { timeout: 45000 });
  const d1 = await d.p.evaluate(NOTIS);
  await d.p.click('#intro-nasta');
  await d.p.waitForTimeout(400);
  const d2 = await d.p.evaluate(NOTIS);
  await d.p.click('#intro-nasta');
  await d.p.waitForTimeout(400);
  const d3 = await d.p.evaluate(NOTIS);
  ok('v119: huvudstadsnyheten kommer först, sedan flaggnyheten (med sin länk), sedan feedbacknotisen',
    /alla världens huvudstäder/.test(d1.text) && d2.uppe && /alla världens flaggor/.test(d2.text) && d2.lank === 'Visa mig flaggorna!'
    && d2.href === 'flaggor.html' && d2.klar === '1' && d3.uppe && /Bakom brevet/.test(d3.text) && d3.lank === null && d3.flaggKlar === '1',
    JSON.stringify({ d1: d1.text.slice(0, 50), d2: d2.text.slice(0, 50), d3: d3.text.slice(0, 50), l: [d2.lank, d3.lank] }).slice(0, 300));
  await d.ctx.close();

  // E: nya besökare får rundturen, inte nyheten; spelgenomgången (med
  // huvudstadssteget) sätter huvudstad-tips-klar
  const e = await ny('/glob.html', null);
  await e.p.waitForFunction(UPPE, null, { timeout: 45000 });
  const e1 = await e.p.evaluate(NOTIS);
  await e.ctx.close();
  const e2 = await ny('/glob.html?region=sydamerika', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1');");
  await e2.p.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'sydamerika'", null, { timeout: 45000 });
  await e2.p.waitForFunction(UPPE, null, { timeout: 20000 });
  const texter = [];
  for (let i = 0; i < 12 && await e2.p.evaluate(UPPE); i++) {
    texter.push(await e2.p.evaluate("document.getElementById('intro-text').textContent"));
    await e2.p.click('#intro-nasta'); await e2.p.waitForTimeout(250);
  }
  const e3 = await e2.p.evaluate("[localStorage.getItem('speltur-klar'), localStorage.getItem('huvudstad-tips-klar'), localStorage.getItem('flagg-tips-klar')]");
  ok('v119: nya besökare får rundturen (inte huvudstadsnyheten), och klar spelgenomgång med huvudstadssteget räknas som sedd nyhet',
    /Det är jag som är Jonas/.test(e1.text) && e1.lank === null && !e1.klar && texter.some(t => t.startsWith('Du kan också välja Huvudstäder!'))
    && e3.join() === '1,1,1', JSON.stringify({ e1: e1.text.slice(0, 50), e3, n: texter.length }));
  await e2.ctx.close();

  // F: telefonen: bubblan och båda knapparna ryms på skärmen
  const tel = [];
  for (const [w, h] of [[390, 844], [320, 568], [844, 390]]) {
    const g = await ny('/glob.html', ATER, { w, h, mobil: true });
    await g.p.waitForFunction(UPPE, null, { timeout: 45000 });
    await g.p.waitForTimeout(400);
    tel.push(await g.p.evaluate(([w, h]) => {
      const r = id => document.getElementById(id).getBoundingClientRect();
      const inne = b => b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && b.width > 0;
      const l = r('intro-lank'), n = r('intro-nasta'), bub = r('intro-bubbla');
      const krock = !(l.right <= n.left || n.right <= l.left || l.bottom <= n.top || n.bottom <= l.top);
      return { w, h, bubbla: inne(bub), lank: inne(l), nasta: inne(n), krock, lankH: Math.round(l.height), nastaH: Math.round(n.height),
        text: /huvudstäder/.test(document.getElementById('intro-text').textContent) };
    }, [w, h]));
    await g.ctx.close();
  }
  ok('v119: huvudstadsnyheten på telefonen (390 × 844, 320 × 568, 844 × 390): bubblan och båda knapparna ryms och krockar inte',
    tel.every(t => t.text && t.bubbla && t.lank && t.nasta && !t.krock && t.lankH >= 30 && t.nastaH >= 30), JSON.stringify(tel));

  // H: den som redan valt Huvudstäder (i v118, före notisen) får ingen
  // nyhet, men flaggnyheten och resten kommer som vanligt
  const vald = [];
  for (const nyckel of ['utforska-fraga', 'quiz-fraga']) {
    const h = await ny('/glob.html', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('" + nyckel + "','huvudstad');");
    await h.p.waitForFunction(UPPE, null, { timeout: 45000 });
    await h.p.waitForTimeout(300);
    const h1 = await h.p.evaluate(NOTIS);
    vald.push({ nyckel, text: h1.text.slice(0, 60), klar: h1.klar, fel: jsFel(h.fel).length });
    await h.ctx.close();
  }
  ok('v119: den som redan valt Huvudstäder får ingen huvudstadsnyhet (räknas som sedd), flaggnyheten kommer som vanligt',
    vald.every(v => /alla världens flaggor/.test(v.text) && v.klar === '1' && v.fel === 0), JSON.stringify(vald));

  // G: aldrig på engelska sajten
  const tmp = fs.mkdtempSync(pth.join((await import('node:os')).tmpdir(), 'hsnyhet-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const fil of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, fil), pth.join(tmp, fil));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const en = await ny('/allusstates.html', "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1');", { html: enHtml });
  await en.p.waitForFunction("typeof SPRAK !== 'undefined' && SPRAK.lang === 'en' && typeof startaHuvudstadTips === 'function' && typeof map !== 'undefined' && !!map", null, { timeout: 45000 });
  await en.p.waitForTimeout(5000);
  const enRes = await en.p.evaluate(`({ uppe: ${UPPE}, text: document.getElementById('intro-text').textContent, forsok: startaHuvudstadTips(null),
    klar: localStorage.getItem('huvudstad-tips-klar') })`);
  ok('v119: huvudstadsnyheten visas aldrig på engelska sajten', !/huvudst/i.test(enRes.text) && enRes.forsok === false && !enRes.klar,
    JSON.stringify(enRes).slice(0, 200));
  for (const ctx of sidor) await ctx.close().catch(() => {});
} catch (e) {
  ok('v119: huvudstadsnyheten', false, String(e && e.stack || e).slice(0, 300));
}

// ── v121: "Se en video om hur det funkar." (Jonas) ──
// Där huvudstäderna tipsas om (huvudstadsnyheten, spelgenomgångens
// huvudstadssteg) och i Utforskas tips när man går in på Huvudstäder finns
// en länk till hans huvudstadsvideo (Sydamerika), som spelas i sidans
// videoruta. I en ensam notis räknas notisen som sedd och resten av
// notiserna väntar till nästa besök; i en rundtur ligger videon ovanpå och
// turen står kvar. Andra notiser och steg har ingen videolänk.
try {
  const sidor = [];
  const ny = async (sok, init, { w = 1100, h = 750, mobil = false } = {}) => {
    const ctx = await utanVisaAllt({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [];
    p.on('pageerror', e => fel.push(String(e)));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (init) await p.addInitScript('try { ' + init + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    return { p, fel, ctx };
  };
  const UPPE = "document.getElementById('intro-overlay').style.display !== 'none'";
  const LAGE = `({ uppe: ${UPPE}, text: document.getElementById('intro-text').textContent,
    video: document.getElementById('intro-video').hidden ? null : document.getElementById('intro-video').textContent,
    modal: document.getElementById('video-modal').style.display, src: document.getElementById('video-iframe').getAttribute('src') || '',
    hsKlar: localStorage.getItem('huvudstad-tips-klar'), flaggKlar: localStorage.getItem('flagg-tips-klar') })`;
  const jsFel = f => f.filter(e => !/firebase/i.test(e));
  const startKlar = "document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map && map.isStyleLoaded()";
  const ATER = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1');";

  // A: huvudstadsnyheten har länken, flaggnyheten efter den har ingen
  const a = await ny('/glob.html', ATER);
  await a.p.waitForFunction(UPPE, null, { timeout: 45000 });
  const a1 = await a.p.evaluate(LAGE);
  await a.p.click('#intro-nasta');
  await a.p.waitForTimeout(400);
  const a2 = await a.p.evaluate(LAGE);
  ok('v121: huvudstadsnyheten har "Se en video om hur det funkar.", flaggnyheten efter den har ingen videolänk',
    /alla världens huvudstäder/.test(a1.text) && a1.video === 'Se en video om hur det funkar.'
    && a2.uppe && /alla världens flaggor/.test(a2.text) && a2.video === null && jsFel(a.fel).length === 0,
    JSON.stringify({ a1, a2 }).slice(0, 400));
  await a.ctx.close();

  // B: länken i nyheten spelar videon; nyheten är sedd, flaggnyheten väntar till nästa besök
  const b = await ny('/glob.html', ATER);
  await b.p.waitForFunction(UPPE, null, { timeout: 45000 });
  await b.p.click('#intro-video');
  await b.p.waitForTimeout(2500);
  const b1 = await b.p.evaluate(LAGE);
  await b.p.click('#video-stang');
  await b.p.waitForTimeout(1500);
  const b2 = await b.p.evaluate(LAGE);
  await b.p.reload({ waitUntil: 'domcontentloaded' });
  await b.p.waitForFunction(UPPE, null, { timeout: 45000 });
  const b3 = await b.p.evaluate(LAGE);
  ok('v121: nyhetens videolänk spelar huvudstadsvideon i videorutan, nyheten räknas som sedd och flaggnyheten kommer nästa besök',
    !b1.uppe && b1.modal === 'flex' && /\/embed\/XXEq3nzAEWc\?/.test(b1.src) && b1.hsKlar === '1' && !b1.flaggKlar
    && !b2.uppe && b2.modal === 'none' && b3.uppe && /alla världens flaggor/.test(b3.text) && jsFel(b.fel).length === 0,
    JSON.stringify({ b1, b2: [b2.uppe, b2.modal], b3: b3.text.slice(0, 50) }).slice(0, 400));
  await b.ctx.close();

  // C: spelgenomgången: bara huvudstadssteget har länken; videon ligger
  // ovanpå och turen står kvar på samma steg
  const c = await ny('/glob.html?region=sydamerika', ATER + " localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');");
  await c.p.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'sydamerika'", null, { timeout: 45000 });
  await c.p.waitForFunction(UPPE, null, { timeout: 20000 });
  const steg = [];
  let fore = null, efter = null, slut = null;
  for (let i = 0; i < 12 && await c.p.evaluate(UPPE); i++) {
    const l = await c.p.evaluate(LAGE);
    steg.push({ hs: l.text.startsWith('Du kan också välja Huvudstäder!'), video: l.video });
    if (l.video && !fore) {
      fore = l;
      await c.p.click('#intro-video');
      await c.p.waitForTimeout(800);
      efter = await c.p.evaluate(LAGE);
      await c.p.click('#video-stang');
      await c.p.waitForTimeout(400);
      slut = await c.p.evaluate(LAGE);
    }
    await c.p.click('#intro-nasta'); await c.p.waitForTimeout(250);
  }
  ok('v121: spelgenomgångens huvudstadssteg (och bara det) har videolänken; videon ligger ovanpå och turen står kvar',
    steg.filter(x => x.video).length === 1 && steg.every(x => !!x.video === x.hs) && fore && fore.video === 'Se en video om hur det funkar.'
    && efter.uppe && efter.modal === 'flex' && /XXEq3nzAEWc/.test(efter.src) && efter.text === fore.text
    && slut.uppe && slut.modal === 'none' && slut.text === fore.text
    && await c.p.evaluate("localStorage.getItem('speltur-klar')") === '1' && jsFel(c.fel).length === 0,
    JSON.stringify({ steg, efter: efter && [efter.uppe, efter.modal], slut: slut && [slut.uppe, slut.modal] }).slice(0, 400));
  await c.ctx.close();

  // D: Utforska + Huvudstäder: tipset har länken (inte Länder eller Flaggor),
  // den går att trycka på även på låga telefoner och spelar videon
  const REN = ATER + " localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1');";
  const PANEL = `(() => { const l = document.querySelector('#info-default .hs-video-lank');
    if (!l) return { finns: false };
    const r = l.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const pc = document.querySelector('.info-panel-content');
    return { finns: true, text: l.textContent, traff: !!hit?.closest('.hs-video-lank'), rullar: pc.scrollHeight > pc.clientHeight + 1 }; })()`;
  const panel = [];
  for (const [w, h, mobil] of [[1100, 750, false], [390, 844, true], [375, 667, true], [360, 740, true], [320, 568, true]]) {
    const d = await ny('/glob.html?region=europa', REN + " if (!localStorage.getItem('utforska-fraga')) localStorage.setItem('utforska-fraga','huvudstad');", { w, h, mobil });
    await d.p.waitForFunction("document.getElementById('spel-load').style.display === 'none' && aktivSlug === 'europa' && COUNTRIES.length > 0", null, { timeout: 45000 });
    await d.p.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
    await d.p.waitForTimeout(1200);
    const hs = await d.p.evaluate(PANEL);
    let spelar = null;
    if (hs.traff) {
      await d.p.click('#info-default .hs-video-lank');
      await d.p.waitForTimeout(500);
      spelar = await d.p.evaluate("[document.getElementById('video-modal').style.display, document.getElementById('video-iframe').getAttribute('src') || '']");
      await d.p.click('#video-stang');
    }
    const andra = [];
    for (const val of ['land', 'flagga']) {
      await d.p.evaluate(`document.querySelector('#utforska-val [data-utforska="${val}"]').click()`);
      await d.p.waitForTimeout(500);
      andra.push((await d.p.evaluate(PANEL)).finns);
    }
    panel.push({ w, h, hs, spelar, andra, fel: jsFel(d.fel).length });
    await d.ctx.close();
  }
  ok('v121: Utforska + Huvudstäder: tipset har videolänken (inte Länder eller Flaggor), den nås utan att panelen rullar (1100 × 750, 390 × 844, 375 × 667, 360 × 740, 320 × 568) och spelar videon',
    panel.every(x => x.hs.finns && x.hs.text === 'Se en video om hur det funkar.' && x.hs.traff && !x.hs.rullar && x.spelar && x.spelar[0] === 'flex'
      && /XXEq3nzAEWc/.test(x.spelar[1]) && x.andra.join() === 'false,false' && x.fel === 0), JSON.stringify(panel).slice(0, 500));
  for (const ctx of sidor) await ctx.close().catch(() => {});
} catch (e) {
  ok('v121: videolänken', false, String(e && e.stack || e).slice(0, 300));
}

// ── v123: USA släppt på svenska sajten + "lär dig alla delstater"-filmen (Jonas) ──
// I USA har Utforskas ruta en tydlig länk till Jonas film där man lär sig
// alla delstaterna: den svenska (upoY8oEWyGY) på jonasgeografi och den
// engelska (06CC0BhTVQI) på allusstates. Samma film på USA-knappens ▶ på
// startsidan och på ▶ i spelvyn. Andra världsdelar har ingen sådan länk.
try {
  const sidor = [];
  const ny = async (sok, init, { w = 1100, h = 750, mobil = false, html = null } = {}) => {
    const ctx = await utanVisaAllt({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [];
    p.on('pageerror', e => fel.push(String(e)));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (html) await p.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    if (init) await p.addInitScript('try { ' + init + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    return { p, fel, ctx };
  };
  const jsFel = f => f.filter(e => !/firebase/i.test(e));
  const REN = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('kakval','nej'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1'); localStorage.setItem('speltur-klar','1'); localStorage.setItem('usa-video-sedd','1');";
  const iRegion = slug => `document.getElementById('spel-load').style.display === 'none' && aktivSlug === '${slug}' && COUNTRIES.length > 0`;
  const MODAL = "[document.getElementById('video-modal').style.display, document.getElementById('video-iframe').getAttribute('src') || '']";
  const PANEL = `(() => { const l = document.querySelector('#info-default .usa-video-lank');
    if (!l) return { finns: false };
    const r = l.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const pc = document.querySelector('.info-panel-content');
    return { finns: true, text: l.textContent, video: l.dataset.video, traff: !!hit?.closest('.usa-video-lank'), rullar: pc.scrollHeight > pc.clientHeight + 1 }; })()`;

  // A: startsidan: USA-knappens ▶ spelar den svenska filmen och öppnar inte regionen
  const a = await ny('/glob.html', REN);
  await a.p.waitForFunction("document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map && map.isStyleLoaded()", null, { timeout: 45000 });
  const knapp = await a.p.evaluate("(b => b && { video: b.dataset.video, title: b.title, syns: b.offsetParent !== null })(document.querySelector('.start-knappar .knapp[href=\"?region=usa\"] .knapp-video'))");
  await a.p.click('.start-knappar .knapp[href="?region=usa"] .knapp-video');
  await a.p.waitForTimeout(800);
  const aSpelar = await a.p.evaluate(MODAL);
  const aKvar = await a.p.evaluate("document.body.classList.contains('startlage') && location.search === ''");
  ok('v123: startsidans USA-knapp har ▶ som spelar den svenska delstatsfilmen utan att öppna regionen',
    knapp && knapp.video === 'upoY8oEWyGY' && knapp.syns && knapp.title === 'Se videon där du lär dig alla delstater!'
    && aSpelar[0] === 'flex' && /\/embed\/upoY8oEWyGY\?/.test(aSpelar[1]) && aKvar && jsFel(a.fel).length === 0,
    JSON.stringify({ knapp, aSpelar, aKvar }).slice(0, 300));
  await a.ctx.close();

  // B: svenska USA: länken i Utforskas ruta och ▶ i spelvyn; Europa har ingen länk
  const b = await ny('/glob.html?region=usa', REN);
  await b.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
  await b.p.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
  await b.p.waitForTimeout(800);
  const bPanel = await b.p.evaluate(PANEL);
  const bSpel = await b.p.evaluate("({ syns: spelVideoKnapp.style.display !== 'none', video: spelVideoKnapp.dataset.video, title: spelVideoKnapp.title })");
  await b.p.click('#info-default .usa-video-lank');
  await b.p.waitForTimeout(800);
  const bSpelar = await b.p.evaluate(MODAL);
  await b.p.click('#video-stang');
  await b.p.goto(BASE + '/glob.html?region=europa', { waitUntil: 'domcontentloaded' });
  await b.p.waitForFunction(iRegion('europa'), null, { timeout: 45000 });
  await b.p.waitForTimeout(800);
  const europa = await b.p.evaluate(PANEL);
  ok('v123: svenska USA: Utforskas ruta länkar tydligt till den svenska filmen (spelar i videorutan), ▶ i spelvyn har samma film; Europa har ingen länk',
    bPanel.finns && bPanel.text === 'Se videon där du lär dig alla delstater!' && bPanel.video === 'upoY8oEWyGY' && bPanel.traff
    && bSpel.syns && bSpel.video === 'upoY8oEWyGY' && bSpel.title === 'Se videon där du lär dig alla delstater!'
    && bSpelar[0] === 'flex' && /\/embed\/upoY8oEWyGY\?/.test(bSpelar[1]) && !europa.finns && jsFel(b.fel).length === 0,
    JSON.stringify({ bPanel, bSpel, bSpelar, europa }).slice(0, 400));
  await b.ctx.close();

  // C: engelska sajten (allusstates.html ur make-sajt-html): den engelska filmen
  const fs = await import('node:fs'), pth = await import('node:path'), os = await import('node:os'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const tmp = fs.mkdtempSync(pth.join(os.tmpdir(), 'sajt-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const f of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, f), pth.join(tmp, f));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const c = await ny('/allusstates.html', REN, { html: enHtml });
  await c.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
  await c.p.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
  await c.p.waitForTimeout(800);
  const cPanel = await c.p.evaluate(PANEL);
  const cSpel = await c.p.evaluate("({ syns: spelVideoKnapp.style.display !== 'none', video: spelVideoKnapp.dataset.video, title: spelVideoKnapp.title })");
  await c.p.click('#info-default .usa-video-lank');
  await c.p.waitForTimeout(800);
  const cSpelar = await c.p.evaluate(MODAL);
  ok('v123: engelska sajten: "Watch the video and learn all 50 states!" i Utforskas ruta och ▶ spelar den engelska filmen',
    cPanel.finns && cPanel.text === 'Watch the video and learn all 50 states!' && cPanel.video === '06CC0BhTVQI' && cPanel.traff
    && cSpel.syns && cSpel.video === '06CC0BhTVQI' && cSpel.title === 'Watch the video and learn all 50 states!'
    && cSpelar[0] === 'flex' && /\/embed\/06CC0BhTVQI\?/.test(cSpelar[1]) && jsFel(c.fel).length === 0,
    JSON.stringify({ cPanel, cSpel, cSpelar }).slice(0, 400));
  await c.ctx.close();

  // D: länken nås utan att panelen rullar, också på telefoner (båda sajterna)
  const panel = [];
  for (const [w, h, mobil] of [[1100, 750, false], [390, 844, true], [375, 667, true], [360, 740, true], [320, 568, true]]) {
    for (const [sok, html] of [['/glob.html?region=usa', null], ['/allusstates.html', enHtml]]) {
      const d = await ny(sok, REN, { w, h, mobil, html });
      await d.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
      await d.p.evaluate("document.getElementById('del-overlay')?.classList.remove('active')");
      await d.p.waitForTimeout(1200);
      panel.push({ w, h, sv: !html, ...(await d.p.evaluate(PANEL)), fel: jsFel(d.fel).length });
      await d.ctx.close();
    }
  }
  ok('v123: USA-filmens länk nås utan att panelen rullar (1100 × 750, 390 × 844, 375 × 667, 360 × 740, 320 × 568, båda sajterna)',
    panel.every(x => x.finns && x.traff && !x.rullar && x.fel === 0), JSON.stringify(panel.filter(x => !(x.finns && x.traff && !x.rullar && x.fel === 0))).slice(0, 500));
  for (const ctx of sidor) await ctx.close().catch(() => {});
} catch (e) {
  ok('v123: USA-filmen', false, String(e && e.stack || e).slice(0, 300));
}

// ── v124: delstatsfilmen först, första gången i USA (Jonas) ──
// Den som kommer in i USA första gången (allusstates.com, jonasgeografi.se/usa
// → ?region=usa, en länk eller startknappen) ser Jonas film först, med
// "Till spelet ▸" under och (v125) rubriken "Se en video om delstaterna" ovanför. När filmen stängs kommer spelgenomgången (om den
// inte är gjord) och sist kakfrågan. En gång per enhet: har man sett filmen,
// eller själv spelat den med ▶, kommer den inte igen. Andra världsdelar
// och kompisutmaningar påverkas inte.
try {
  const sidor = [];
  const ny = async (sok, init, { w = 1100, h = 750, mobil = false, html = null } = {}) => {
    const ctx = await utanVisaAllt({ viewport: { width: w, height: h }, serviceWorkers: 'block', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    const p = await ctx.newPage();
    const fel = [];
    p.on('pageerror', e => fel.push(String(e)));
    await p.route(/youtube\.com|youtube-nocookie\.com|ytimg\.com|googlevideo\.com/, r => r.abort());
    if (html) await p.route(BASE + '/allusstates.html', r => r.fulfill({ status: 200, contentType: 'text/html', body: html }));
    if (init) await p.addInitScript('try { ' + init + ' } catch (e) {}');
    await p.goto(BASE + sok, { waitUntil: 'domcontentloaded' });
    return { p, fel, ctx };
  };
  const jsFel = f => f.filter(e => !/firebase/i.test(e));
  const iRegion = slug => `document.getElementById('spel-load').style.display === 'none' && aktivSlug === '${slug}' && COUNTRIES.length > 0`;
  const BAS = "localStorage.setItem('rundtur-klar','1'); localStorage.setItem('feedback-tips-klar','1'); localStorage.setItem('flagg-tips-klar','1'); localStorage.setItem('huvudstad-tips-klar','1');";
  const GJORD = BAS + " localStorage.setItem('speltur-klar','1'); localStorage.setItem('kakval','nej');";
  const OPPEN = "document.getElementById('video-modal').style.display === 'flex'";
  const FILM = `(() => { const v = document.getElementById('video-vidare'), r = v.getBoundingClientRect();
    const x = document.getElementById('video-stang').getBoundingClientRect();
    return { modal: document.getElementById('video-modal').style.display, src: document.getElementById('video-iframe').getAttribute('src') || '',
      vidare: v.style.display !== 'none' && v.offsetParent !== null ? v.textContent : null,
      rubrik: (h => h.style.display !== 'none' && h.offsetParent !== null ? h.textContent : null)(document.getElementById('video-rubrik')),
      inne: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth && x.top >= 0 && x.right <= innerWidth
        && (h => { if (h.style.display === 'none') return true; const q = h.getBoundingClientRect();
          return q.top >= 0 && q.left >= 0 && q.right <= innerWidth && (q.bottom <= x.top + 1 || q.right <= x.left); })(document.getElementById('video-rubrik')),
      tur: document.getElementById('intro-overlay').style.display !== 'none', kak: !!document.querySelector('#kakruta.inne'),
      sedd: localStorage.getItem('usa-video-sedd'), slug: aktivSlug }; })()`;
  const USA_KNAPP = '.start-knappar .knapp[href="?region=usa"]';
  const startKlar = "document.body.classList.contains('startlage') && typeof map !== 'undefined' && !!map && map.isStyleLoaded()";

  // A: ny besökare på svenska ?region=usa (dit jonasgeografi.se/usa leder)
  const a = await ny('/glob.html?region=usa', BAS);
  let aFilm = true, aTur = true, aKak = true;
  try { await a.p.waitForFunction(OPPEN, null, { timeout: 60000 }); } catch (e) { aFilm = false; }
  await a.p.waitForTimeout(3000);   // kakfrågan och genomgången får inte hinna lägga sig över
  const a1 = await a.p.evaluate(FILM);
  await a.p.click('#video-vidare');
  try { await a.p.waitForFunction("document.getElementById('intro-overlay').style.display !== 'none'", null, { timeout: 8000 }); } catch (e) { aTur = false; }
  const a2 = await a.p.evaluate(FILM);
  if (aTur) await a.p.click('#intro-hoppa');
  try { await a.p.waitForSelector('#kakruta.inne', { timeout: 25000 }); } catch (e) { aKak = false; }
  ok('v124: ny besökare på ?region=usa: den svenska filmen först med rubrik och "Till spelet ▸", sedan spelgenomgången, sist kakfrågan',
    aFilm && a1.modal === 'flex' && /\/embed\/upoY8oEWyGY\?/.test(a1.src) && a1.vidare === 'Till spelet ▸' && a1.rubrik === 'Se en video om delstaterna' && a1.inne
    && !a1.tur && !a1.kak && a1.sedd === '1' && a1.slug === 'usa'
    && a2.modal === 'none' && a2.src === '' && a2.vidare === null && a2.rubrik === null && aTur && aKak && jsFel(a.fel).length === 0,
    JSON.stringify({ aFilm, a1, a2, aTur, aKak }).slice(0, 500) + ' ' + jsFel(a.fel).join(' | ').slice(0, 200));
  // samma enhet igen: ingen film
  await a.p.goto(BASE + '/glob.html?region=usa', { waitUntil: 'domcontentloaded' });
  await a.p.waitForFunction(iRegion('usa'), null, { timeout: 60000 });
  await a.p.waitForTimeout(2500);
  const aIgen = await a.p.evaluate(FILM);
  ok('v124: andra besöket i USA på samma enhet: ingen film först', aIgen.modal === 'none' && aIgen.slug === 'usa' && jsFel(a.fel).length === 0,
    JSON.stringify(aIgen));
  await a.ctx.close();

  // B: engelska sajten (allusstates.html ur make-sajt-html), genomgången redan gjord
  const fs = await import('node:fs'), pth = await import('node:path'), os = await import('node:os'), url = await import('node:url');
  const { execFileSync } = await import('node:child_process');
  const rot = pth.join(pth.dirname(url.fileURLToPath(import.meta.url)), '..');
  const tmp = fs.mkdtempSync(pth.join(os.tmpdir(), 'sajt-'));
  fs.mkdirSync(pth.join(tmp, 'tools', 'sajter'), { recursive: true });
  for (const f of ['glob.html', 'tools/make-sajt-html.mjs', 'tools/sajter/allusstates-head.html']) fs.copyFileSync(pth.join(rot, f), pth.join(tmp, f));
  execFileSync(process.execPath, [pth.join(tmp, 'tools', 'make-sajt-html.mjs')], { stdio: 'pipe' });
  const enHtml = fs.readFileSync(pth.join(tmp, 'allusstates.html'), 'utf8');
  fs.rmSync(tmp, { recursive: true, force: true });
  const b = await ny('/allusstates.html', GJORD, { html: enHtml });
  let bFilm = true;
  try { await b.p.waitForFunction(OPPEN, null, { timeout: 60000 }); } catch (e) { bFilm = false; }
  const b1 = await b.p.evaluate(FILM);
  await b.p.click('#video-stang');
  await b.p.waitForTimeout(1500);
  const b2 = await b.p.evaluate(FILM);
  ok('v124: engelska sajten: den engelska filmen först med engelsk rubrik och "Play the game ▸"; ✕ stänger, ingen genomgång när den är gjord',
    bFilm && b1.modal === 'flex' && /\/embed\/06CC0BhTVQI\?/.test(b1.src) && b1.vidare === 'Play the game ▸' && b1.rubrik === 'Take a look at the video to see how to remember the states' && b1.slug === 'usa'
    && b2.modal === 'none' && !b2.tur && jsFel(b.fel).length === 0,
    JSON.stringify({ bFilm, b1, b2 }).slice(0, 400));
  await b.ctx.close();

  // C: startsidans USA-knapp första gången: filmen; Europa: ingen film
  const c = await ny('/glob.html', GJORD);
  await c.p.waitForFunction(startKlar, null, { timeout: 45000 });
  await c.p.click(USA_KNAPP, { position: { x: 14, y: 14 } });
  let cFilm = true;
  try { await c.p.waitForFunction(OPPEN + " && aktivSlug === 'usa'", null, { timeout: 30000 }); } catch (e) { cFilm = false; }
  const c1 = await c.p.evaluate(FILM);
  const e = await ny('/glob.html?region=europa', GJORD);
  await e.p.waitForFunction(iRegion('europa'), null, { timeout: 45000 });
  await e.p.waitForTimeout(2500);
  const e1 = await e.p.evaluate(FILM);
  ok('v124: startsidans USA-knapp första gången: filmen först; Europa visar ingen film',
    cFilm && c1.modal === 'flex' && /\/embed\/upoY8oEWyGY\?/.test(c1.src) && c1.vidare === 'Till spelet ▸'
    && e1.modal === 'none' && e1.sedd === null && jsFel(c.fel).length === 0 && jsFel(e.fel).length === 0,
    JSON.stringify({ cFilm, c1, e1 }).slice(0, 400));
  await c.ctx.close(); await e.ctx.close();

  // D: har man spelat filmen med ▶ på startknappen kommer den inte igen i USA
  const d = await ny('/glob.html', GJORD);
  await d.p.waitForFunction(startKlar, null, { timeout: 45000 });
  await d.p.click(USA_KNAPP + ' .knapp-video');
  await d.p.waitForTimeout(800);
  const d1 = await d.p.evaluate(FILM);
  await d.p.click('#video-stang');
  await d.p.click(USA_KNAPP, { position: { x: 14, y: 14 } });
  await d.p.waitForFunction(iRegion('usa'), null, { timeout: 45000 });
  await d.p.waitForTimeout(2500);
  const d2 = await d.p.evaluate(FILM);
  ok('v124: sedd med ▶ på startknappen: ingen film när man sedan går in i USA (och ▶ själv har inget "Till spelet")',
    d1.modal === 'flex' && d1.vidare === null && d1.rubrik === null && d1.sedd === '1' && d2.modal === 'none' && d2.slug === 'usa' && jsFel(d.fel).length === 0,
    JSON.stringify({ d1, d2 }).slice(0, 400));
  await d.ctx.close();

  // E: "Till spelet ▸" och ✕ ryms på telefoner, också på tvären
  const mob = [];
  for (const [w, h] of [[390, 844], [320, 568], [844, 390], [667, 375]]) {
    for (const [sok, html] of [['/glob.html?region=usa', null], ['/allusstates.html', enHtml]]) {
      const m = await ny(sok, GJORD, { w, h, mobil: true, html });
      try { await m.p.waitForFunction(OPPEN, null, { timeout: 60000 }); } catch (err) { /* syns i resultatet */ }
      mob.push({ w, h, sv: !html, ...(await m.p.evaluate(FILM)), fel: jsFel(m.fel).length });
      await m.ctx.close();
    }
  }
  ok('v124: filmen först på telefoner (390 × 844, 320 × 568, 844 × 390, 667 × 375): rubriken, "Till spelet ▸" och ✕ syns helt',
    mob.every(x => x.modal === 'flex' && x.vidare && x.rubrik && x.inne && x.fel === 0),
    JSON.stringify(mob.filter(x => !(x.modal === 'flex' && x.vidare && x.rubrik && x.inne && x.fel === 0))).slice(0, 500));
  for (const ctx of sidor) await ctx.close().catch(() => {});
} catch (e) {
  ok('v124: delstatsfilmen först', false, String(e && e.stack || e).slice(0, 300));
}

// ── v127: en rad per namn, topp 50 och de egna topplistorna (test/topplistor.mjs) ──
await testaTopplistor({ browser, BASE, ok });

const fails = results.filter(r => !r.pass);
console.log(`\n${results.length - fails.length}/${results.length} godkända`);
await browser.close();
process.exit(fails.length ? 1 : 0);
