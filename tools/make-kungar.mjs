// Bilderna till kungalängden (kungalangden.html), ur SVG:erna i tools/kungar/.
//
//   node tools/make-kungar.mjs                 bilderna och listan
//   node tools/make-kungar.mjs --bara-listan   bara listan i kungalangden.html
//
// Skriver assets/kungar/:
//   rum-<id>.webp            rummet med tomma platser, 1600 × 1200
//   <nr>-<namn>.webp         minnesbilden, beskuren, med vit klistermärkeskant
//   dela.jpg                 delningsbilden för sociala medier, 1200 × 630
// och bildernas mått i kungar-data.js, mellan markörerna BILDMÅTT. Varje rad är
// [x, y, bredd, höjd] i procent av rummet och en polygon (procent av bilden)
// som är ytan man kan klicka på. Sist skrivs listan "Hela kungalängden" i
// kungalangden.html (mellan markörerna LISTAN) ur texterna i kungar-data.js.
//
// Vill Jonas byta en bild mot en egen: lägg en webp med samma namn och samma
// proportioner i assets/kungar/, höj BILD_V i kungar-data.js och kör sedan bara
// --bara-listan (hela skriptet ritar över bilden). Byts formen, ändra måtten i
// kungar-data.js för hand.
//
// Kräver playwright (eller playwright-core) och Chromium. Skylttexterna i
// bilderna är satta i Poppins; saknas den tar Chromium DejaVu Sans.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RUM } from './kungar/rum.mjs';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UT = join(ROT, 'assets', 'kungar');
const DATA = join(ROT, 'kungar-data.js');
const req = createRequire(import.meta.url);

// ── listan i sidan: samma texter som i korten, läsbara utan skript ──
function skrivListan() {
  const { FILM, BILD_V, RUM: rum, REGENTER } = req(DATA);
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const fet = s => esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>');
  const html = rum.map((r, i) => `  <h3>${r.sekel} <span>${r.namn}</span></h3>
  <ol start="${REGENTER.find(k => k.rum === i).nr}">
${REGENTER.filter(k => k.rum === i).map(k => `    <li><img src="assets/kungar/${k.bild}.webp?b=${BILD_V}" alt="" width="92" height="92" loading="lazy" decoding="async"><div>
      <h4>${k.nr}. ${k.namn} <small>${k.ar}</small></h4>
      <p>${fet(k.regel)}</p><p class="f">${esc(k.fakta)}</p>
      <a href="https://www.youtube.com/watch?v=${FILM}&amp;t=${k.film}s" data-film="${k.film}">▶ Se i filmen</a></div></li>`).join('\n')}
  </ol>`).join('\n');
  const SIDA = join(ROT, 'kungalangden.html');
  const RX = /(<!-- LISTAN-START -->\n)[\s\S]*?([ \t]*<!-- LISTAN-SLUT -->)/;
  const sida = readFileSync(SIDA, 'utf8');
  if (!RX.test(sida)) throw new Error('kungalangden.html saknar markörerna LISTAN-START/SLUT');
  writeFileSync(SIDA, sida.replace(RX, (_, a, z) => a + html + '\n' + z));
  console.log('listan i kungalangden.html är skriven');
}
if (process.argv.includes('--bara-listan')) { skrivListan(); process.exit(0); }

const data = readFileSync(DATA, 'utf8');
const fil = new Map([...data.matchAll(/nr: (\d+),.*?bild: '([^']+)'/g)].map(m => [+m[1], m[2]]));

let pw;
try { pw = createRequire(process.env.PLAYWRIGHT || import.meta.url)('playwright'); } catch { pw = req('playwright-core'); }

const KLISTER = `<filter id="klister" x="-15%" y="-15%" width="130%" height="130%">
  <feMorphology in="SourceAlpha" operator="dilate" radius="4"/><feGaussianBlur stdDeviation="1.6"/>
  <feComponentTransfer result="kant"><feFuncA type="linear" slope="5" intercept="-1.6"/></feComponentTransfer>
  <feFlood flood-color="#fff"/><feComposite in2="kant" operator="in" result="vit"/>
  <feDropShadow in="vit" dx="0" dy="4" stdDeviation="4" flood-color="#0b1a2c" flood-opacity=".36" result="skugga"/>
  <feMerge><feMergeNode in="skugga"/><feMergeNode in="SourceGraphic"/></feMerge></filter>`;
const svg = (inne, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" width="1600" height="1200">${defs ? `<defs>${defs}</defs>` : ''}${inne}</svg>`;

const b = await pw.chromium.launch({ executablePath: process.env.CHROMIUM || '/opt/pw-browsers/chromium' });
const sida = await b.newPage();
// ritar en SVG i webbläsaren och ger tillbaka en webp; beskar = klipp till det
// som syns och räkna ut den konvexa ytan runt motivet (utan skuggan)
const rita = (s, kvalitet, beskar) => sida.evaluate(async ({ s, kvalitet, beskar }) => {
  const img = new Image();
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(s)));
  await img.decode();
  const W = 1600, H = 1200;
  const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  if (!beskar) return { webp: c.toDataURL('image/webp', kvalitet) };
  const d = x.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  const kant = [];
  for (let yy = 0; yy < H; yy++) {
    let v = -1, h = -1;
    for (let xx = 0; xx < W; xx++) {
      const a = d[(yy * W + xx) * 4 + 3];
      if (a > 6) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; y1 = yy; }
      if (a > 200) { if (v < 0) v = xx; h = xx; }
    }
    if (v >= 0) kant.push([v, yy], [h, yy]);
  }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  // konvext hölje (Andrews monotona kedja), sedan glesas punkterna ut
  kant.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const kors = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const halva = pts => { const u = []; for (const q of pts) { while (u.length > 1 && kors(u[u.length - 2], u[u.length - 1], q) <= 0) u.pop(); u.push(q); } u.pop(); return u; };
  let hol = [...halva(kant), ...halva([...kant].reverse())];
  while (hol.length > 12) {
    let bast = 0, minst = Infinity;
    hol.forEach((q, i) => {
      const a = Math.abs(kors(hol[(i + hol.length - 1) % hol.length], q, hol[(i + 1) % hol.length]));
      if (a < minst) { minst = a; bast = i; }
    });
    hol.splice(bast, 1);
  }
  const u = Object.assign(document.createElement('canvas'), { width: bw, height: bh });
  u.getContext('2d').drawImage(c, x0, y0, bw, bh, 0, 0, bw, bh);
  const pr = (v, av) => Math.round(v / av * 1000) / 10;
  return { webp: u.toDataURL('image/webp', kvalitet), matt: [pr(x0, W), pr(y0, H), pr(bw, W), pr(bh, H)],
    yta: hol.map(([px, py]) => [Math.round((px - x0) / bw * 100), Math.round((py - y0) / bh * 100)]) };
}, { s, kvalitet, beskar });
const spara = (namn, url) => { const buf = Buffer.from(url.split(',')[1], 'base64'); writeFileSync(join(UT, namn), buf); return buf.length; };

mkdirSync(UT, { recursive: true });
let summa = 0;
const rader = [];
for (const r of RUM) {
  const n = spara(`rum-${r.id}.webp`, (await rita(svg(r.bakgrund), 0.84)).webp);
  summa += n;
  console.log(`rum-${r.id}.webp ${(n / 1024).toFixed(0)} kB`);
  for (const [nr, inne] of Object.entries(r.bilder)) {
    const ut = await rita(svg(`<g filter="url(#klister)">${inne}</g>`, KLISTER), 0.86, true);
    const m = spara(fil.get(+nr) + '.webp', ut.webp);
    summa += m;
    rader.push(`    ${nr}: { matt: [${ut.matt.join(', ')}], yta: '${ut.yta.map(q => q.join(' ')).join(',')}' },`);
    console.log(`  ${fil.get(+nr)}.webp ${(m / 1024).toFixed(0)} kB  ${ut.matt.join(' ')}`);
  }
}
console.log(`totalt ${(summa / 1024).toFixed(0)} kB`);
const RX = /(\/\/ BILDMÅTT-START[^\n]*\n)[\s\S]*?([ \t]*\/\/ BILDMÅTT-SLUT)/;
if (!RX.test(data)) throw new Error('kungar-data.js saknar markörerna BILDMÅTT-START/SLUT');
writeFileSync(DATA, data.replace(RX, (_, a, z) => a + rader.join('\n') + '\n' + z));

// ── delningsbilden ──
const bild = n => 'data:image/webp;base64,' + readFileSync(join(UT, n + '.webp')).toString('base64');
const dela = await b.newPage({ viewport: { width: 1200, height: 630 } });
await dela.setContent(`<style>*{margin:0;box-sizing:border-box}body{width:1200px;height:630px;overflow:hidden;position:relative;font-family:Georgia,Gelasio,serif;
  background:radial-gradient(ellipse at 50% -10%,#1d4a78 0,#0b1a2c 55%,#02060d 100%)}
  .t{position:absolute;left:0;right:0;top:44px;text-align:center;color:#ffdc32;font:800 74px/1.05 Inter,'Segoe UI',sans-serif;text-shadow:4px 4px 0 #0008;transform:rotate(-1.5deg)}
  .u{position:absolute;left:50%;bottom:30px;transform:translateX(-50%);white-space:nowrap;padding:12px 30px;background:#14302b;border:3px solid #c9a45c;color:#f6ead0;font-size:34px;font-weight:700}
  img{position:absolute}</style>
  <div class="t">Lär dig hela kungalängden</div>
  <img src="${bild(fil.get(1))}" style="left:40px;top:176px;height:400px"><img src="${bild(fil.get(11))}" style="left:300px;top:200px;height:320px">
  <img src="${bild(fil.get(23))}" style="left:610px;top:168px;height:350px"><img src="${bild(fil.get(9))}" style="left:880px;top:158px;height:205px"><img src="${bild(fil.get(6))}" style="left:836px;top:380px;height:162px">
  <div class="u">Från Gustav Vasa till Carl XVI Gustaf</div>`);
await dela.waitForTimeout(300);
await dela.screenshot({ path: join(UT, 'dela.jpg'), type: 'jpeg', quality: 86 });
await b.close();
skrivListan();
