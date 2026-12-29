// Topplistorna (v127): en rad per namn, topp 50 och de egna topplistorna
// (klassen, skolan, familjen). Flera sidor mot samma låtsasdatabas
// (test/lat-databas.mjs) är flera enheter mot samma listor.
//
// Körs av test/regress.mjs, eller för sig (en knapp minut):
//   npx http-server . -p 8099 -s     (i ett annat fönster)
//   node tools/make-sajt-html.mjs && node test/topplistor.mjs
import { fileURLToPath } from 'node:url';
import { latDatabas, utanFirebase } from './lat-databas.mjs';

const OPPEN = 'glob-sydamerika-highscores';
const KOD = 'K7MXQ2';
const KLASS = 'lista-' + KOD + '-' + OPPEN;
const GJORT = ['rundtur-klar', 'speltur-klar', 'usa-video-sedd', 'feedback-tips-klar', 'flagg-tips-klar', 'huvudstad-tips-klar', 'install-tips-klar'];
const kort = name => ({ namn: { name, score: 0, time: 360000, wrong: 0, date: Date.now() - 1e6 } });
const rad = (name, score, time, date) => ({ name, score, time, wrong: score === 100 ? 0 : 2, date });

export async function testaTopplistor({ browser, BASE, ok }) {
  const sidor = [], jsFel = [];
  // stäng sidor som är klara: startsidans jordglob snurrar annars vidare och
  // bromsar resten
  const stang = async (...klara) => { for (const p of klara) { jsFel.push(...p.fel.splice(0)); await p.context().close(); } };
  const slappSpelet = "map.triggerRepaint = () => {}; map.stop(); delete window.spel;";   // spara på riktigt, rita inte kartan
  // en ny enhet: egen lagring. ls: det som redan ligger i lagringen
  async function enhet(db, { sok = '?region=sydamerika', sida = '/glob.html', ls = {}, vy = { width: 1100, height: 750 }, forsta = false } = {}) {
    const ctx = await browser.newContext({ viewport: vy, serviceWorkers: 'block' });
    await utanFirebase(ctx);
    sidor.push(ctx);
    const start = { ...(forsta ? {} : { ...Object.fromEntries(GJORT.map(k => [k, '1'])), kakval: 'nej' }), ...ls };
    await ctx.addInitScript(o => {
      try { for (const [k, v] of Object.entries(o)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch (e) { /* filmens iframe */ }
    }, start);
    const p = await ctx.newPage();
    p.fel = [];
    p.on('pageerror', e => { if (!/firebase|posthog/i.test(String(e))) p.fel.push(String(e)); });
    // Databasen kopplas in när sidan har laddat, men spelet kan hinna fråga
    // efter en inbjudan (?lista=) före det: då väntar frågan i kön.
    await p.route('**/firebase-config.js*', r => r.fulfill({ contentType: 'text/javascript',
      body: 'window.__ko = []; let firebaseDB = { ref: vag => ({ once: () => new Promise(res => __ko.push([vag, res])), on() {}, off() {}, transaction: async () => {} }) };' }));
    await p.goto(BASE + sida + sok, { waitUntil: 'domcontentloaded' });
    await db.koppla(p);
    await p.evaluate("Promise.all(__ko.splice(0).map(async ([vag, res]) => res(firebaseDB.ref(vag).once('value'))))");
    return p;
  }
  const iSpelet = async (p, region = 'sydamerika') => {
    await p.waitForFunction(`document.getElementById('spel-load').style.display === 'none' && typeof HS_KEY === 'string' && HS_KEY.includes('${region}')`, null, { timeout: 60000 });
    await p.evaluate(slappSpelet + " switchMode('seterra', true)");
    return p;
  };
  // en hel runda i Klassiskt Quiz: tid i sekunder, antal felklick
  const runda = (p, tid, fel, namn) => p.evaluate(`(async () => {
    startSeterra(); seterraStartTime = Date.now() - ${Math.round(tid * 1000) + 30};
    seterraCorrect = seterraTotal; seterraWrong = ${fel}; endSeterra();
    document.getElementById('celebration-overlay').classList.remove('active');
    await autoSparadLofte;
    const e = ${namn === null} ? undefined : await sparaMedNamn(${JSON.stringify(namn)});
    closeNameModal(); await renderHighscores(e);
    await new Promise(r => setTimeout(r, 30));   // nästa runda får ett eget datum
  })()`);
  const rader = (p, var_ = '#highscore-list') => p.evaluate(`[...document.querySelectorAll('${var_} .hs-table tbody tr')]
    .map(r => [...r.children].map(c => c.textContent).join(' ') + (r.classList.contains('hs-current') ? ' <' : ''))`);
  const notis = p => p.evaluate("document.querySelector('#highscore-list .hs-plats')?.textContent || ''");
  const medlem = (agare, extra = []) => ({ 'egna-listor': JSON.stringify([{ kod: KOD, namn: 'Blåklockan', sedan: Date.now() - 1000, agare }, ...extra]), 'visad-lista': KOD });
  const vantaRader = (p, var_, n) => p.waitForFunction(`document.querySelectorAll('${var_} .hs-table tbody tr').length === ${n}`, null, { timeout: 8000 });

  try {
    // ── den öppna listan ──
    const oppna = {};
    for (let i = 0; i < 25; i++) oppna['-A' + String(i).padStart(3, '0')] = rad('Flisan', 100, 10.6 + i / 100, 1.7e12 + i);
    Object.assign(oppna, { '-B1': rad('Kajsa Exempel', 100, 10, 1.7e12 + 100), '-B2': rad('kajsa  exempel ', 100, 10.2, 1.7e12 + 101), '-B3': rad('Kajsa Exempelsson', 100, 10.3, 1.7e12 + 102) });
    for (let i = 0; i < 60; i++) oppna['-C' + String(i).padStart(3, '0')] = rad('Elev ' + i, 100, 12 + i / 10, 1.7e12 + 200 + i);
    // exakt lika: Tvåan har den äldsta raden i listan, men Ettan nådde tiden först
    Object.assign(oppna, { '-00': rad('Tvåan', 87, 50, 1.7e12 - 9), '-D1': rad('Ettan', 100, 10.1, 1.7e12 + 300), '-D2': rad('Tvåan', 100, 10.1, 1.7e12 + 301) });
    const db = latDatabas({ [OPPEN]: oppna });
    const a = await iSpelet(await enhet(db));
    await a.click('#topplista-knapp');
    await vantaRader(a, '#topplista-innehall', 50);
    const topp = await rader(a, '#topplista-innehall');
    ok('v127: topplistan har en rad per namn (oavsett versaler och mellanslag) och visar topp 50',
      topp[0] === '1 Kajsa Exempel 100% 0:10' && topp[3] === '4 Kajsa Exempelsson 100% 0:10,3' && topp[4] === '5 Flisan 100% 0:10,6'
      && topp[5] === '6 Elev 0 100% 0:12' && /^50 Elev 44 /.test(topp[49])
      && (await a.evaluate("document.querySelector('#topplista-innehall h3').textContent")) === 'Topp 50: alla spelare',
      topp.slice(0, 7).join(' | '));
    ok('v127: vid exakt lika resultat står den som var först överst',
      topp[1] === '2 Ettan 100% 0:10,1' && topp[2] === '3 Tvåan 100% 0:10,1', topp.slice(1, 3).join(' | '));
    ok('v127: utan egna listor ser slutsidan ut som förut (inga flikar)', await (async () => {
      await a.evaluate("document.getElementById('topplista-modal').style.display = 'none'");
      await runda(a, 40, 3, null);
      return a.evaluate("!document.querySelector('.lista-flikar') && document.querySelector('#highscore-list h3').textContent === 'Topp 50'");
    })());

    // samma spelare, samma enhet, fler rundor än "Mina" rymmer: förut låg
    // allt utanför de 30 bästa kvar på listan för alltid
    for (let i = 0; i < 34; i++) await runda(a, 13 + (i * 7) % 20 + i / 10, 0, 'Flitig');
    const flitig = db.rader(OPPEN).filter(e => e.name === 'Flitig');
    // och en svagare spelare på samma enhet, vars rundor inte ryms bland de 30
    for (let i = 0; i < 3; i++) await runda(a, 60 - i, 4, 'Lillebror');
    const lillebror = db.rader(OPPEN).filter(e => e.name === 'Lillebror');
    ok('v127: en flitig spelare lämnar en rad, och en svagare på samma enhet också',
      flitig.length === 1 && flitig[0].time < 13.2 && lillebror.length === 1 && lillebror[0].time < 58.2,
      JSON.stringify({ flitig, lillebror }));
    ok('v127: "Mina" rymmer 30 rundor men behåller varje namns bästa', await a.evaluate(`(() => {
      const m = getLocalHighscores(); return m.length === 30 && m.some(e => e.name === 'Lillebror' && e.time < 58.2); })()`));

    // en bra runda som hoppas över får inte ta bort den som sparas sedan
    const b = await iSpelet(await enhet(db, { ls: { spelarnamn: 'Skippa' } }));
    await runda(b, 12, 0, null);
    await runda(b, 25, 0, 'Skippa');
    ok('v127: en överhoppad runda tränger inte undan en sparad', db.rader(OPPEN).filter(e => e.name === 'Skippa').length === 1
      && /Din runda: 100 % på 0:25, plats \d+ av \d+\. Här visas topp 50\./.test(await notis(b)), await notis(b));

    // namnet är upptaget av någon snabbare: besked, och raden läggs inte upp
    const c = await iSpelet(await enhet(db));
    await runda(c, 30, 2, 'flisan');
    const krock = await notis(c);
    const krockRader = db.rader(OPPEN).filter(e => /^flisan$/i.test(e.name)).length;
    await runda(c, 30, 2, 'Flisan B');
    const egen = await notis(c);
    await runda(c, 45, 5, 'Flisan B');
    ok('v127: upptaget namn ger besked, ett eget namn ger en egen rad, och en sämre runda visar ens bästa',
      /^Din runda: 87 % på 0:30\. Flisan har redan 100 % på 0:10,6\. Är det någon annan\?/.test(krock) && krockRader === 25
      && /^Din runda: 87 % på 0:30, plats/.test(egen) && /^Ditt bästa: 87 % på 0:30, plats/.test(await notis(c)),
      JSON.stringify([krock, krockRader, egen, await notis(c)]));
    // rundan ryms: raden lyser och står mitt i den del av listan som syns (i
    // ett lågt fönster ligger listan under kanten, och då mitt i hela listan)
    await runda(c, 14.05, 0, 'Flisan B');
    const rullat = [];
    for (const [w, h] of [[1280, 800], [1100, 700], [390, 844]]) {
      await c.setViewportSize({ width: w, height: h });
      await c.evaluate('ritaHighscores()');
      await vantaRader(c, '#highscore-list', 50);
      rullat.push(await c.evaluate(`(() => {
        const l = document.getElementById('highscore-list'), r = l.querySelector('.hs-current');
        const R = r.getBoundingClientRect(), L = l.getBoundingClientRect(), P = l.closest('.info-panel-content').getBoundingClientRect();
        const syns = Math.min(L.bottom, P.bottom) - L.top;
        return { vy: '${w}x${h}', rad: r.textContent, syns: Math.round(syns), hojd: l.clientHeight, fran: Math.round(R.top - L.top), till: Math.round(R.bottom - L.top) }; })()`));
    }
    ok('v127: listan rullar fram till den egna raden', rullat.every(r => /Flisan B/.test(r.rad) && r.fran > 30
      && r.till <= (r.syns > 120 ? r.syns : r.hojd)), JSON.stringify(rullat));

    // en rad som reglerna avvisar (golvet) stoppar inte de andra
    await c.evaluate(`(() => { const m = getLocalHighscores();
      m.push({ name: 'x'.repeat(40), score: 100, time: 11, wrong: 0, date: Date.now() - 5 }, { name: 'Sena Svar', score: 100, time: 16, wrong: 0, date: Date.now() - 4 });
      localStorage.setItem('mina-' + HS_KEY, JSON.stringify(m)); })()`);
    await c.evaluate('renderHighscores()');
    ok('v127: en avvisad runda stoppar inte uppladdningen av de andra', db.rader(OPPEN).some(e => e.name === 'Sena Svar')
      && !db.rader(OPPEN).some(e => e.name.length > 30));

    await stang(a, b, c);

    // ── en egen lista: skapa ──
    const larare = await enhet(db, { sok: '?lista=ny' });
    await larare.waitForSelector('#lista-start', { state: 'visible' });
    const stadad = !larare.url().includes('lista=');
    await larare.fill('#lista-namn', 'www.kolla.se');
    await larare.click('#lista-namn-form button');
    const nekad = await larare.evaluate("document.getElementById('lista-namn').placeholder");
    await larare.fill('#lista-namn', '  Klass   2B ');
    await larare.click('#lista-namn-form button');
    await larare.waitForSelector('#lista-kort', { state: 'visible' });
    const ny = await larare.evaluate(`({ kod: document.getElementById('lista-kort-kod').textContent, lank: document.getElementById('lista-lank').value,
      rubrik: document.getElementById('lista-kort-rubrik').textContent, start: document.getElementById('start-lista').textContent, mina: egnaListor() })`);
    ok('v127: ?lista=ny (lärarsidan) skapar en lista: kod, länk och listans kort i databasen; adressen städas och en webbadress nekas som namn',
      stadad && /annat namn/.test(nekad) && /^[B-DF-HJ-NP-TV-XZ2-9]{6}$/.test(ny.kod) && ny.lank.endsWith('?lista=' + ny.kod)
      && ny.rubrik === '👥 Klass 2B' && ny.start === '👥 Klass 2B' && ny.mina.length === 1 && ny.mina[0].agare === true
      && db.data['lista-' + ny.kod].namn.name === 'Klass 2B', JSON.stringify({ stadad, nekad, ny }));

    await stang(larare);

    // ── gå med: länken, första besöket någonsin ──
    db.data['lista-' + KOD] = kort('Blåklockan');
    const elev = await enhet(db, { sok: '?lista=' + KOD.toLowerCase(), forsta: true });
    await elev.waitForSelector('#lista-ja', { state: 'visible', timeout: 20000 });
    await elev.waitForFunction('startAvslojad', null, { timeout: 60000 });
    await elev.waitForTimeout(1600);
    const vantar = await elev.evaluate(`({ tur: document.getElementById('intro-overlay').style.display, kaka: !!document.getElementById('kakruta'),
      rubrik: document.getElementById('lista-fraga-rubrik').textContent, med: egnaListor().length })`);
    await elev.click('#lista-ja');
    const med = await elev.evaluate("({ text: document.getElementById('lista-fraga-text').textContent, listor: egnaListor().map(l => l.namn + l.agare), visad: visadLista()?.namn })");
    await elev.click('#lista-kor');
    await elev.waitForFunction("document.getElementById('intro-overlay').style.display === ''", null, { timeout: 5000 });
    ok('v127: inbjudan via länken: frågan först, rundturen och kakfrågan väntar, och man är med först efter ja',
      vantar.tur === 'none' && !vantar.kaka && vantar.rubrik === '👥 Blåklockan' && vantar.med === 0
      && /^Nu är du med!/.test(med.text) && med.listor.join() === 'Blåklockanfalse' && med.visad === 'Blåklockan', JSON.stringify({ vantar, med }));
    await stang(elev);

    // ── gå med: koden, slarvigt skriven eller hela länken; fel kod och nätfel ──
    const kodsida = await enhet(db);
    const skrivKod = async kod => {
      await kodsida.evaluate("visaListStart()");
      await kodsida.fill('#lista-kod', kod);
      await kodsida.click('#lista-kod-form button');
      await kodsida.waitForFunction("!document.querySelector('#lista-kod-form button').disabled", null, { timeout: 20000 });
      return kodsida.evaluate("[document.getElementById('lista-status').textContent, egnaListor().map(l => l.namn).join()]");
    };
    const fel = [await skrivKod('BBBBBB'), await skrivKod('hej')];
    db.natfel(true);
    fel.push(await skrivKod(KOD));
    db.natfel(false);
    const ratt = await skrivKod(' k7m-xq2 ');
    await kodsida.evaluate(`lamnaLista('${KOD}')`);
    const lank = await skrivKod('https://www.jonasgeografi.se/?lista=' + KOD);
    ok('v127: koden går att skriva slarvigt eller klistra in som länk; fel kod och nätfel får var sitt besked',
      /^Hittar ingen lista/.test(fel[0][0]) && /^Hittar ingen lista/.test(fel[1][0]) && /går inte att nå/.test(fel[2][0])
      && fel.every(f => f[1] === '') && ratt[1] === 'Blåklockan' && lank[1] === 'Blåklockan', JSON.stringify({ fel, ratt, lank }));

    await stang(kodsida);

    // ── rundorna: från det att man gick med, på båda listorna ──
    const skapare = await iSpelet(await enhet(db, { ls: medlem(true) }));
    const e1 = await iSpelet(await enhet(db, { ls: { ...medlem(false),
      ['mina-' + OPPEN]: JSON.stringify([rad('Alva', 100, 10.1, Date.now() - 9e6)]) } }));
    const e2 = await iSpelet(await enhet(db, { ls: medlem(false) }));
    await runda(e1, 14.2, 0, 'Alva');
    await runda(e2, 13.1, 0, 'Bosse');
    await runda(e2, 22.5, 2, 'Cleo');
    await e2.waitForTimeout(300);
    const klass = await rader(e2);
    ok('v127: klassens lista räknar från det att man gick med, och rundorna hamnar på den öppna listan också',
      klass.join(' | ') === '1 Bosse 100% 0:13,1 | 2 Alva 100% 0:14,2 | 3 Cleo 87% 0:22,5 <'
      && db.rader(KLASS).length === 3 && ['Bosse', 'Cleo'].every(n => db.rader(OPPEN).some(e => e.name === n))
      && db.rader(OPPEN).find(e => e.name === 'Alva').time === 10.1, klass.join(' | '));
    ok('v127: namnrutan säger att rundan hamnar på klassens lista', await e2.evaluate(`(() => {
      showNameModal(90, 0, 30); const t = document.getElementById('modal-lista').textContent; closeNameModal(); return t; })()`) === '👥 Rundan hamnar också på Blåklockan');
    // flikarna: valet står kvar till nästa runda
    await e2.click('#highscore-list [data-lista=""]');
    await vantaRader(e2, '#highscore-list', 50);
    const flikAlla = await e2.evaluate("[document.querySelector('#highscore-list .lista-flikar .aktiv').textContent, localStorage.getItem('visad-lista')]");
    await e2.click(`#highscore-list [data-lista="${KOD}"]`);
    await vantaRader(e2, '#highscore-list', 3);
    ok('v127: slutsidans flikar växlar mellan alla och klassen', flikAlla.join() === '🌍 Alla,');

    // ── skaparen tar bort en rad ──
    await skapare.click('#topplista-knapp');
    await vantaRader(skapare, '#topplista-innehall', 3);
    const flik = await skapare.evaluate("document.querySelector('.hs-flikar .aktiv').textContent");
    await skapare.click('#topplista-innehall tr:nth-child(3) .hs-bort');
    const fraga = await skapare.evaluate("document.querySelector('#topplista-innehall tr:nth-child(3) .hs-bort').textContent");
    const kvarEfterEtt = db.rader(KLASS).length;
    await skapare.click('#topplista-innehall tr:nth-child(3) .hs-bort');
    await vantaRader(skapare, '#topplista-innehall', 2);
    await e2.evaluate('ritaHighscores()');
    await vantaRader(e2, '#highscore-list', 2);
    const efter = db.rader(KLASS).map(e => e.name).sort().join();
    const oppenKvar = db.rader(OPPEN).some(e => e.name === 'Cleo');
    await runda(e2, 30, 3, 'Cleo');
    ok('v127: skaparen tar bort en rad (två tryck); elevens enhet lägger inte upp den igen, men en ny runda räknas',
      flik === '👥 Blåklockan' && fraga === 'Ta bort?' && kvarEfterEtt === 3 && efter === 'Alva,Bosse' && oppenKvar
      && (await rader(e2))[2] === '3 Cleo 81% 0:30 <', JSON.stringify({ flik, fraga, kvarEfterEtt, efter, oppenKvar, nu: await rader(e2) }));
    await e1.click('#topplista-knapp-klar');
    await e1.click('#hs-flik-egen');
    await vantaRader(e1, '#topplista-innehall', 3);
    ok('v127: bara skaparen har kryss på raderna', await e1.evaluate("document.querySelectorAll('.hs-bort').length") === 0);

    // ── lämna, och gå med igen som skapare ──
    await skapare.click('[data-oppna-listor]');
    await skapare.click('[data-lamna]');
    const saker = await skapare.evaluate("[document.querySelector('[data-lamna]').textContent, egnaListor().length]");
    await skapare.click('[data-lamna]');
    const lamnat = await skapare.evaluate("[egnaListor().length, document.getElementById('hs-flik-egen').textContent]");
    await skapare.fill('#lista-kod', KOD);
    await skapare.click('#lista-kod-form button');
    await skapare.waitForSelector('#lista-kor', { state: 'visible' });
    ok('v127: Lämna frågar en gång till, och skaparen är skapare igen med koden',
      saker.join() === 'Säkert?,1' && lamnat.join() === '0,👥 Egen lista' && await skapare.evaluate('egnaListor()[0].agare'), JSON.stringify({ saker, lamnat }));

    // ── flyttkoden ──
    const flyttkod = await e1.evaluate('skapaFlyttkod()');
    const nyEnhet = await iSpelet(await enhet(db));
    await nyEnhet.evaluate("visaTopplista('mina')");
    await nyEnhet.click('#flytt-import');
    await nyEnhet.fill('#flytt-kod', flyttkod);
    await nyEnhet.click('#flytt-las-in');
    await nyEnhet.waitForFunction("/inlästa/.test(document.getElementById('flytt-status')?.textContent || '')", null, { timeout: 5000 });
    ok('v127: flyttkoden tar med de egna listorna', await nyEnhet.evaluate("egnaListor().map(l => l.kod + l.namn).join()") === KOD + 'Blåklockan'
      && await nyEnhet.evaluate("document.getElementById('hs-flik-egen').textContent") === '👥 Blåklockan');

    // ── utan databas (offline): senast hämtade listan och de egna rundorna ──
    await e1.evaluate('firebaseDB = null');
    await e1.evaluate("document.getElementById('topplista-modal').style.display = 'none'");
    await runda(e1, 13.6, 0, 'Alva');
    ok('v127: offline visas den senast hämtade klasslistan med den nya rundan',
      (await rader(e1)).slice(0, 2).join(' | ') === '1 Bosse 100% 0:13,1 | 2 Alva 100% 0:13,6 <', (await rader(e1)).join(' | '));
    await db.koppla(e1);
    await e1.evaluate('ritaHighscores()');
    await e1.waitForTimeout(300);
    ok('v127: och läggs upp när nätet är tillbaka', db.rader(KLASS).filter(e => e.name === 'Alva').map(e => e.time).join() === '13.6',
      JSON.stringify(db.rader(KLASS).filter(e => e.name === 'Alva')));

    await stang(skapare, e1, e2, nyEnhet);

    // ── engelska sajten: samma sak, på engelska, före filmen ──
    const en = await enhet(db, { sida: '/allusstates.html', sok: '?lista=' + KOD, ls: Object.fromEntries(GJORT.map(k => [k, k === 'usa-video-sedd' ? '' : '1'])), forsta: true });
    await en.waitForSelector('#lista-ja', { state: 'visible', timeout: 20000 });
    await en.waitForFunction("document.getElementById('spel-load').style.display === 'none' && HS_KEY.includes('usa')", null, { timeout: 60000 });
    await en.waitForTimeout(500);
    const enFore = await en.evaluate("[document.getElementById('lista-ja').textContent, document.getElementById('video-modal').style.display, document.getElementById('lista-fraga-text').textContent]");
    await en.click('#lista-ja');
    await en.click('#lista-kor');
    await en.evaluate("stangVideo()");
    await iSpelet(en, 'usa');
    await en.click('#topplista-knapp');
    await en.waitForSelector('#topplista-innehall .lista-ruta');
    const enTopp = await en.evaluate("document.getElementById('topplista-modal').innerText");
    ok('v127: engelska sajten: inbjudan före filmen, allt på engelska',
      enFore[0] === 'Yes, count me in!' && enFore[1] === 'none' && /^Want to join/.test(enFore[2]) && /Leaderboard code: K7MXQ2/.test(enTopp)
      && /No one has saved a round here yet/.test(enTopp) && await en.evaluate('SPRAK.saknade.size') === 0, JSON.stringify([enFore, enTopp]));

    await stang(en);

    // ── startsidans länkar står fria från allt annat på nederkanten ──
    const hornet = await enhet(db, { sok: '', ls: { 'egna-listor': JSON.stringify([{ kod: KOD, namn: 'Björkskolans fritidshem Blåklockan', sedan: 1, agare: false }]) } });
    await hornet.waitForFunction('startAvslojad', null, { timeout: 60000 });
    await hornet.evaluate("map.triggerRepaint = () => {}; map.stop(); document.getElementById('installera-knapp').style.display = ''");
    const krockar = [];
    for (const [w, h] of [[320, 568], [390, 664], [768, 954], [820, 1106], [844, 390], [1112, 760], [1180, 746], [1366, 625], [1920, 960]]) {
      await hornet.setViewportSize({ width: w, height: h });
      await hornet.waitForTimeout(120);
      krockar.push(...await hornet.evaluate(`(() => { const q = e => e.getBoundingClientRect();
        const krock = (a, b) => a.width && b.width && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        const andra = [...document.querySelectorAll('.start-knappar .knapp, #ljud-knapp, #installera-knapp, #start-hifi, #start-version')];
        return [...document.querySelectorAll('.start-lankar > *')].flatMap(l => andra.filter(a => krock(q(l), q(a))).map(a => '${w}x${h} ' + l.textContent.trim().slice(0, 12) + ' × ' + (a.id || a.textContent.trim()))); })()`));
    }
    ok('v127: startsidans länkar (Egen topplista, För lärare) krockar inte med knapparna på mobil, platta eller dator', krockar.length === 0, krockar.join(' | '));

    await stang(hornet);
    ok('v127: inga JS-fel', jsFel.length === 0, jsFel.join(' | ').slice(0, 300));
  } catch (e) {
    ok('v127: topplistorna', false, String(e && e.stack || e).slice(0, 500));
  }
  for (const ctx of sidor) await ctx.close().catch(() => {});
}

// för sig: node test/topplistor.mjs
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  let ratt = 0, alla = 0;
  await testaTopplistor({ browser, BASE: process.env.TESTBASE || 'http://127.0.0.1:8099',
    ok: (namn, bra, detalj = '') => { alla++; ratt += !!bra; console.log(`${bra ? 'PASS' : 'FAIL'}  ${namn}${!bra && detalj ? '  — ' + detalj : ''}`); } });
  console.log(`\n${ratt}/${alla} godkända`);
  await browser.close();
  process.exit(ratt === alla ? 0 : 1);
}
