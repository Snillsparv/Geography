// Kungalängden (v128): kungalangden.html, dess topplistor och knappen på
// startsidan. Sidan frågar databasen med vanliga hämtningar (topplista.js), och
// här svarar låtsasdatabasen (test/lat-databas.mjs) med de riktiga reglerna.
//
// Körs av test/regress.mjs, eller för sig (en knapp minut):
//   npx http-server . -p 8099 -s     (i ett annat fönster)
//   node tools/make-sajt-html.mjs && node test/kungar.mjs
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { latDatabas, utanFirebase } from './lat-databas.mjs';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { FILM, RUM, REGENTER } = createRequire(import.meta.url)(path.join(ROT, 'kungar-data.js'));
const ANTAL = 23, KOD = 'K7MXQ2';
const ORDNING = 'glob-kungar-highscores', BILD = 'bild-glob-kungar-highscores';
const GJORT = ['rundtur-klar', 'speltur-klar', 'usa-video-sedd', 'feedback-tips-klar', 'flagg-tips-klar', 'huvudstad-tips-klar', 'install-tips-klar'];
const las = fil => readFileSync(path.join(ROT, fil), 'utf8');

export async function testaKungar({ browser, BASE, ok }) {
  const sidor = [], jsFel = [];
  // host: sidan öppnas som om den låg på den adressen (filerna kommer från BASE)
  async function enhet(db, { sida = '/kungalangden.html', ls = {}, vy = { width: 1280, height: 760 }, mobil = false, host = null } = {}) {
    const ctx = await browser.newContext({ viewport: vy, serviceWorkers: 'block', reducedMotion: 'reduce', ...(mobil ? { isMobile: true, hasTouch: true } : {}) });
    sidor.push(ctx);
    await utanFirebase(ctx);
    await ctx.route(/posthog\.com|youtube(-nocookie)?\.com|ytimg\.com/, r => r.abort());
    if (db) await db.kopplaRest(ctx);
    if (host) await ctx.route(host + '/**', async r => r.fulfill({ response: await r.fetch({ url: r.request().url().replace(host, BASE) }) }));
    await ctx.addInitScript(o => {
      try { for (const [k, v] of Object.entries(o)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); } catch (e) { /* filmens iframe */ }
      const nu = performance.now.bind(performance);
      window.__spola = 0;                        // spolar fram klockan, se starta
      performance.now = () => nu() + window.__spola;
    }, { ...Object.fromEntries(GJORT.map(k => [k, '1'])), kakval: 'nej', 'ljud-av': '1', ...ls });
    const p = await ctx.newPage();
    p.on('pageerror', e => { if (!/firebase|posthog/i.test(String(e))) jsFel.push(String(e)); });
    await p.goto((host || BASE) + sida, { waitUntil: 'load' });
    if (sida.startsWith('/kungalangden')) await p.waitForFunction("document.body.dataset.klar === '1'");
    return p;
  }
  const stang = p => p.context().close();
  const text = (p, vad) => p.evaluate(`document.querySelector(${JSON.stringify(vad)})?.innerText.replace(/\\s+/g, ' ').trim() ?? null`);
  const lagring = (p, k) => p.evaluate(`localStorage.getItem(${JSON.stringify(k)})`);
  // Starta!, och 20 sekunder på klockan: listorna tar inte emot rundor under fem
  const starta = async p => { await p.click('[data-gor=starta]'); await p.evaluate('window.__spola += 20000'); };
  // hela Rätt ordning; fel: nummer på frågor där man först svarar med den sista kungen
  const ordna = async (p, { fel = [] } = {}) => {
    await starta(p);
    for (let i = 1; i <= ANTAL; i++) {
      if (fel.includes(i)) { await p.click(`[data-namn="${ANTAL}"]`); await p.waitForTimeout(480); }
      await p.click(`[data-namn="${i}"]`);
    }
  };
  // ett klick mitt i ytan man kan klicka på hos en regent
  const mitt = (p, nr) => p.evaluate(`(() => {
    const r = window.KUNGAR.REGENTER[${nr - 1}], el = [...document.querySelectorAll('.plats')][${nr - 1}].getBoundingClientRect();
    const q = r.yta.split(',').map(x => x.split(' ').map(Number));
    let a = 0, x = 0, y = 0;                     // polygonens tyngdpunkt
    q.forEach(([x1, y1], i) => { const [x2, y2] = q[(i + 1) % q.length], k = x1 * y2 - x2 * y1; a += k; x += (x1 + x2) * k; y += (y1 + y2) * k; });
    return [el.left + x / (3 * a) / 100 * el.width, el.top + y / (3 * a) / 100 * el.height];
  })()`);
  const klicka = async (p, nr, mobil) => {
    if (mobil) await p.click(`#rumsflikar button:nth-child(${REGENTER[nr - 1].rum + 1})`);
    await p.mouse.click(...await mitt(p, nr));
  };

  try {
    // ── innehållet ──
    const fel = [];
    if (REGENTER.length !== ANTAL || REGENTER[0].namn !== 'Gustav Vasa' || REGENTER[ANTAL - 1].till) fel.push('antal, början eller slut');
    REGENTER.forEach((r, i) => {
      const n = REGENTER[i + 1];
      if (r.nr !== i + 1) fel.push('nr ' + r.namn);
      // två glapp, som i filmen: Karl IX blev kung först 1604, och Karl XII dog
      // sista november 1718 så att Ulrika Eleonora valdes året efter
      if (n && n.fran !== r.till && !(n.namn === 'Karl IX' && n.fran === 1604) && !(n.namn === 'Ulrika Eleonora' && n.fran === 1719)) fel.push(`${r.namn} till ${r.till}, ${n.namn} från ${n.fran}`);
      if (n && !(n.film > r.film && n.rum >= r.rum)) fel.push('film eller rum ' + n.namn);
      if (!/\*.+\*/.test(r.regel) || !r.fakta || !r.pa) fel.push('text ' + r.namn);
      if (!existsSync(path.join(ROT, 'assets/kungar', r.bild + '.webp'))) fel.push('bild ' + r.bild);
      const [x, y, b, h] = r.matt || [];
      if (!(x >= 0 && y >= 0 && x + b <= 100.2 && y + h <= 100.2)) fel.push('mått ' + r.namn);
    });
    for (const r of RUM) if (!existsSync(path.join(ROT, `assets/kungar/rum-${r.id}.webp`))) fel.push('rum ' + r.id);
    ok('v128: kungalängden: 23 regenter i följd från Gustav Vasa, med årtal som hänger ihop, texter, bilder och platser', fel.length === 0, fel.join(' | '));

    // listan i sidan skrivs av verktyget: en omskriven kopia ska bli likadan
    const tmp = mkdtempSync(path.join(tmpdir(), 'kungar-'));
    for (const f of ['kungalangden.html', 'kungar-data.js', 'tools/make-kungar.mjs', 'tools/kungar']) cpSync(path.join(ROT, f), path.join(tmp, f), { recursive: true });
    execFileSync(process.execPath, [path.join(tmp, 'tools/make-kungar.mjs'), '--bara-listan'], { stdio: 'pipe' });
    const lika = readFileSync(path.join(tmp, 'kungalangden.html'), 'utf8') === las('kungalangden.html');
    rmSync(tmp, { recursive: true, force: true });
    ok('v128: listan i kungalangden.html har samma texter som korten (annars: node tools/make-kungar.mjs --bara-listan)', lika);

    const V = /const V = '(\d+)'/.exec(las('glob-spel.js'))[1];
    const sidans = [...las('kungalangden.html').matchAll(/<script src="([^"?]+)\?v=(\d+)"/g)];
    const bas = t => /https:\/\/[\w.-]+firebasedatabase\.app/.exec(t)[0];
    const [sv, en] = ['sv', 'en'].map(t => JSON.parse(las('firebase.json')).hosting.find(h => h.target === t));
    const filer = ['kungalangden.html', 'assets/kungar/**', 'kungar.js', 'kungar-data.js', 'topplista.js'];
    ok('v128: kungalängden följer spelets version och databas, och laddas bara upp på svenska sajten',
      sidans.length === 4 && sidans.every(m => m[2] === V) && bas(las('topplista.js')) === bas(las('firebase-config.js'))
      && filer.every(f => en.ignore.includes(f) && !sv.ignore.includes(f)) && sv.redirects.some(r => r.destination === '/kungalangden.html'),
      JSON.stringify([V, sidans.map(m => m[1] + ' ' + m[2])]));

    // ── Utforska: promenaden ──
    const u = await enhet(null);
    const fore = [await u.locator('.plats').count(), await u.locator('.plats.dold').count(), await text(u, '#panel')];
    await u.click('[data-gor=promenad]');
    const sedda = [], dolda = [];
    for (let i = 1; i <= ANTAL; i++) {
      sedda.push(await text(u, '#panel h2'));
      dolda.push(await u.locator('.plats.dold').count());
      if (i < ANTAL) await (i % 2 ? u.click('[data-gor=nasta]') : u.keyboard.press('ArrowRight'));
    }
    ok('v128: Börja promenaden visar alla 23 i ordning, en bild i taget (Nästa och pil höger)',
      fore[0] === ANTAL && fore[1] === 0 && /Häng med på en promenad/.test(fore[2])
      && sedda.join() === REGENTER.map(r => r.namn).join() && dolda.join() === REGENTER.map((_, i) => ANTAL - 1 - i).join()
      && /Testa dig/.test(await text(u, '#panel')), JSON.stringify([fore, sedda, dolda]).slice(0, 500));
    await u.keyboard.press('ArrowLeft');
    const bakat = await text(u, '#panel h2');
    await u.click('#gom');
    const gomda = await u.locator('.plats.dold').count();
    await u.mouse.click(...await mitt(u, 10));
    const tolv = await text(u, '#panel');
    ok('v128: Göm bilderna, och ett klick på ett nummer visar vem som står där',
      bakat === 'Gustaf VI Adolf' && gomda === ANTAL && /^Karl XII 1697–1718/.test(tolv) && await u.locator('.plats.dold').count() === ANTAL - 1, JSON.stringify([bakat, gomda, tolv]));
    await u.click('#panel [data-film]');
    const film = [await u.evaluate("document.getElementById('film').open"), await u.evaluate("document.querySelector('#film iframe').src")];
    await u.click('#film .kryss');
    const tyst = await u.waitForFunction("!document.getElementById('film').open && document.querySelector('#film iframe').getAttribute('src') === ''", null, { timeout: 3000 }).then(() => true, () => false);
    ok('v128: ▶ Se i filmen öppnar Jonas film vid rätt kung, och ✕ stänger och tystar den',
      film[0] && film[1].includes(`/embed/${FILM}?`) && film[1].includes('start=' + REGENTER[9].film) && tyst, JSON.stringify([film, tyst]));
    await stang(u);

    // ── Bildquiz: med riktiga klick på bilderna ──
    const klass = { 'egna-listor': JSON.stringify([{ kod: KOD, namn: 'Blåklockan', sedan: Date.now() - 1000, agare: false }]) };
    const db = latDatabas({ ['test-' + BILD]: { '-A1': { name: 'Kajsa Exempel', score: 100, time: 40.2, wrong: 0, date: 1.7e12 } } });
    for (const mobil of [false, true]) {
      const b = await enhet(db, { sida: '/kungalangden.html#bildquiz', ls: klass, mobil, vy: mobil ? { width: 390, height: 664 } : { width: 1280, height: 720 } });
      await starta(b);
      const namnlosa = await b.evaluate("[...document.querySelectorAll('.namnskylt')].every(e => getComputedStyle(e).display === 'none')");
      for (let i = 0; i < ANTAL; i++) {
        const namn = await text(b, '#fraga-namn');
        await klicka(b, REGENTER.find(r => r.namn === namn).nr, mobil);
      }
      await b.waitForSelector('#spara');
      const res = await text(b, '.resultat');
      await b.fill('#namn', mobil ? 'Test Mobil' : 'Test Dator');
      await b.click('#spara button');
      await b.waitForSelector('.topplista .jag');
      await b.waitForTimeout(300);
      ok(`v128: Bildquiz med riktiga klick (${mobil ? 'mobil' : 'dator'}): alla 23 bilder går att träffa, 100 %, och rundan hamnar på listan`,
        namnlosa && /100 % 23 av 23 · 0 fel/.test(res) && /Test (Mobil|Dator) 100 %/.test(await text(b, '.topplista .jag')), JSON.stringify([namnlosa, res]));
      await stang(b);
    }
    const pa = l => db.rader(l).map(e => e.name).sort().join();
    ok('v128: rundorna från Bildquiz ligger på den öppna listan och på klassens egen',
      pa('test-' + BILD) === 'Kajsa Exempel,Test Dator,Test Mobil' && pa('lista-' + KOD + '-test-' + BILD) === 'Test Dator,Test Mobil', JSON.stringify(Object.keys(db.data)));

    // ── Rätt ordning: på sajtens riktiga adress, mot de riktiga listnamnen ──
    const HOST = 'https://www.jonasgeografi.se';
    const o = await enhet(db, { sida: '/kungalangden.html#ordning', host: HOST, ls: klass });
    const tomt = await o.locator('.plats.dold').count();
    await starta(o);
    const forsta = await text(o, '#fraga');
    await o.click(`[data-namn="${ANTAL}"]`);
    const inteAn = await text(o, '#fraga');
    await o.waitForTimeout(1600);
    for (let i = 1; i <= 4; i++) await o.click(`[data-namn="${i}"]`);
    const femte = [await text(o, '#fraga'), await o.locator('.plats.dold').count(), await o.locator('.plats.nasta').count()];
    await o.click('#ledtrad');
    const ledtrad = await o.locator('.plats.dold').count();
    for (let i = 5; i <= ANTAL; i++) await o.click(`[data-namn="${i}"]`);
    await o.waitForSelector('#spara');
    ok('v128: Rätt ordning: tomma rum, "Vem kom efter", ett fel ger "Inte än", ledtråden visar bilden',
      tomt === ANTAL && forsta === 'Vem är den första?' && inteAn === 'Inte än! Carl XVI Gustaf kom 1973' && femte.join() === 'Vem kom efter Sigismund?,19,1' && ledtrad === 18
      && /96 % 23 av 23 · 1 fel/.test(await text(o, '.resultat')) && await lagring(o, 'medalj-kungar') === '96', JSON.stringify([tomt, forsta, inteAn, femte, ledtrad, await text(o, '.resultat')]));
    // namnvakten, och sedan ett namn som går bra
    await o.fill('#namn', 'www.reklam.se');
    await o.click('#spara button');
    const stoppad = await o.evaluate("document.getElementById('namn').value === '' && !document.getElementById('lista').open");
    await o.fill('#namn', 'Test  Ordning ');
    await o.click('#spara button');
    await o.waitForSelector('.topplista .jag');
    await o.waitForTimeout(300);
    const [post] = db.rader(ORDNING);
    ok('v128: Rätt ordning sparas på jonasgeografi.se på de riktiga listorna, genom databasens regler (och bara rena namn)',
      stoppad && db.rader(ORDNING).length === 1 && post.name === 'Test Ordning' && post.score === 96 && post.wrong === 1 && !('odelad' in post)
      && pa('lista-' + KOD + '-' + ORDNING) === 'Test Ordning', JSON.stringify([stoppad, Object.keys(db.data), post]));
    // bättre runda med samma namn: en rad per namn
    await o.click('#lista .kryss');
    await ordna(o);
    await o.waitForSelector('#spara');
    await o.click('#spara button');
    await o.waitForSelector('.topplista .jag');
    await o.waitForTimeout(400);
    ok('v128: en bättre runda ersätter den gamla (en rad per namn), och 100 % ger guldmedaljen',
      db.rader(ORDNING).length === 1 && db.rader(ORDNING)[0].score === 100 && await lagring(o, 'medalj-kungar') === '100', JSON.stringify(db.rader(ORDNING)));
    // utan nät: rundan stannar på enheten och läggs upp nästa gång
    db.natfel(true);
    await o.click('#lista .kryss');
    await ordna(o, { fel: [3] });
    await o.waitForSelector('#spara');
    await o.fill('#namn', 'Test Utan Nät');
    await o.click('#spara button');
    await o.waitForSelector('.list-notis');
    const utan = await text(o, '#lista-innehall');
    db.natfel(false);
    await o.click('[data-flik=alla]');
    await o.waitForFunction("document.querySelectorAll('.topplista tbody tr').length === 2 && !document.querySelector('.list-notis')", null, { timeout: 8000 });
    ok('v128: utan nät sparas rundan på enheten och läggs upp när listan öppnas igen',
      /går inte att nå just nu/.test(utan) && /Test Utan Nät/.test(utan) && pa(ORDNING) === 'Test Ordning,Test Utan Nät', JSON.stringify([utan, pa(ORDNING)]));
    await stang(o);

    // ── storlekarna: allt ryms, och skyltarna ligger inte på varandra ──
    const s = await enhet(null, { sida: '/kungalangden.html#ordning' });
    await ordna(s);
    await s.waitForSelector('.resultat');
    const krock = [];
    for (const [w, h] of [[1920, 1000], [1366, 660], [1280, 600], [1024, 768], [820, 1106], [768, 1024], [844, 390], [430, 740], [390, 664], [360, 640], [320, 568]]) {
      await s.setViewportSize({ width: w, height: h });
      await s.waitForTimeout(80);
      krock.push(...await s.evaluate(`(() => {
        const ut = [], q = e => e.getBoundingClientRect(), i = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
        if (document.documentElement.scrollWidth > innerWidth) ut.push('sidled');
        const flikar = [...document.querySelectorAll('#rumsflikar button')];
        document.querySelectorAll('.rum').forEach((rum, nr) => {
          if (flikar[0].offsetWidth) flikar[nr].click();
          const scen = q(rum.querySelector('.scen')), skyltar = [...rum.querySelectorAll('.namnskylt'), rum.querySelector('.rumsskylt')];
          if (!scen.width) ut.push('rum ' + nr + ' syns inte');
          skyltar.forEach((a, n) => {
            const A = q(a);
            if (A.left < scen.left - 1 || A.right > scen.right + 1 || A.bottom > scen.bottom + 1) ut.push(a.textContent + ' utanför');
            for (const b of skyltar.slice(n + 1)) if (i(A, q(b))) ut.push(a.textContent + ' × ' + b.textContent);
          });
        });
        return ut.map(x => '${w}x${h} ' + x);
      })()`));
    }
    await stang(s);
    const m = [];
    for (const [w, h] of [[390, 664], [375, 667], [360, 640]]) {
      const t = await enhet(null, { sida: '/kungalangden.html#ordning', mobil: true, vy: { width: w, height: h } });
      await t.click('[data-gor=starta]');
      m.push([w, h, await t.evaluate("Math.round(document.querySelector('.namnen').getBoundingClientRect().bottom - innerHeight)")]);
      await stang(t);
    }
    ok('v128: kungalängden ryms på mobil, platta och dator, och namnskyltarna krockar inte', krock.length === 0, krock.join(' | ').slice(0, 500));
    // panelen bredvid rummen: introt, startrutorna och alla namnen utan att rulla,
    // också på skolans lilla bärbara dator (1366 × 768 med webbläsarens ramar)
    const rullar = [];
    const r = await enhet(null);
    const lagen = { intro: '[data-lage=utforska]', bild: '[data-lage=bild]', ordning: '[data-lage=ordning]', namnen: '[data-gor=starta]' };
    for (const [w, h] of [[1920, 950], [1536, 730], [1366, 625], [1280, 720], [1024, 704], [820, 1106], [768, 954]]) {
      await r.setViewportSize({ width: w, height: h });
      for (const [namn, knapp] of Object.entries(lagen)) {
        await r.click(knapp);
        const over = await r.evaluate(`(() => { const p = document.getElementById('panel');
          return [p.scrollHeight - p.clientHeight, ...[...p.querySelectorAll('.namnen button')].map(b => Math.max(b.scrollHeight - b.clientHeight, b.scrollWidth - b.clientWidth) - 1)]; })()`);
        if (Math.max(...over) > 0) rullar.push(`${w}x${h} ${namn} ${over[0]}`);
      }
    }
    await stang(r);
    ok('v128: introt, startrutorna och alla 23 namnen ryms i panelen utan att rulla, också på en liten bärbar dator', rullar.length === 0, rullar.join(' | '));
    ok('v128: Rätt ordning på telefonen: rummet och alla 23 namnen syns samtidigt', m.every(x => x[2] <= 0), JSON.stringify(m));

    // ── startsidan ──
    const start = await enhet(null, { sida: '/glob.html', vy: { width: 1100, height: 750 }, ls: { 'medalj-kungar': '96' } });
    await start.waitForFunction("typeof SPRAK !== 'undefined' && document.body.classList.contains('startlage') && !!document.querySelector('#kung-knapp .medalj')", null, { timeout: 60000 });
    await start.evaluate("map.triggerRepaint = () => {}; map.stop()");
    const knapp = await start.evaluate(`(() => { const k = document.getElementById('kung-knapp'), r = k.getBoundingClientRect();
      return [k.getAttribute('href'), r.width > 60 && r.bottom < innerHeight, k.querySelector('.medalj').textContent, k.querySelector('.knapp-video').dataset.video, k.firstChild.textContent.trim()]; })()`);
    await start.click('#kung-knapp .knapp-video');
    const klipp = await start.evaluate("[document.getElementById('video-modal').style.display, document.querySelector('#video-modal iframe').src]");
    await start.evaluate('stangVideo()');
    await start.click('#kung-knapp', { position: { x: 60, y: 24 } });
    await start.waitForURL(/kungalangden\.html$/, { timeout: 15000 }).catch(() => {});
    ok('v128: startsidans knapp Kungalängden: medaljen, ▶ öppnar filmen, och ett klick öppnar sidan',
      knapp.join('|') === `kungalangden.html|true|🥈|${FILM}|👑 Kungalängden` && klipp[0] === 'flex' && klipp[1].includes(FILM) && /kungalangden\.html$/.test(start.url()), JSON.stringify([knapp, klipp, start.url()]));
    await stang(start);
    const eng = await enhet(null, { sida: '/allusstates.html', vy: { width: 1100, height: 750 } });
    await eng.waitForFunction("typeof SPRAK !== 'undefined' && SPRAK.lang === 'en' && typeof map !== 'undefined' && !!map", null, { timeout: 60000 });
    ok('v128: engelska sajten har ingen Kungalängden-knapp', await eng.evaluate("!document.getElementById('kung-knapp')"));
    await stang(eng);

    ok('v128: inga JS-fel', jsFel.length === 0, jsFel.join(' | ').slice(0, 300));
  } catch (e) {
    ok('v128: kungalängden', false, String(e && e.stack || e).slice(0, 500));
  }
  for (const ctx of sidor) await ctx.close().catch(() => {});
}

// för sig: node test/kungar.mjs
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
  let ratt = 0, alla = 0;
  await testaKungar({ browser, BASE: process.env.TESTBASE || 'http://127.0.0.1:8099',
    ok: (namn, bra, detalj = '') => { alla++; ratt += !!bra; console.log(`${bra ? 'PASS' : 'FAIL'}  ${namn}${!bra && detalj ? '  — ' + detalj : ''}`); } });
  console.log(`\n${ratt}/${alla} godkända`);
  await browser.close();
  process.exit(ratt === alla ? 0 : 1);
}
