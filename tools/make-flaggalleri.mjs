// Flaggalleriets data (flaggor.html): assets/flaggalleri.json, genererad ur
// samma källor som spelet använder.
//
//   node tools/make-flaggalleri.mjs           # skriver assets/flaggalleri.json
//   node tools/make-flaggalleri.mjs --check   # felkod 1 om filen saknas eller skulle ändras
//
// Källorna, så att galleriet aldrig glider isär från spelet:
//   assets/<världsdel>/config.json  vilka länder som hör till vilken världsdel
//                                   (världsdelens namn och ländernas svenska namn)
//   FLAGG_ISO i glob-spel.js        landnamn → flaggans kod, alltså
//                                   assets/flaggor/<kod>.svg (som flaggSrc)
//   WORLD_SLUGS i glob-spel.js      att flikarna är precis spelets världsdelar
// Ett land kan höra till flera världsdelar (Turkiet: Europa och Asien); i
// galleriet står det en gång, med båda.
//
// Jonas minnesbilder och texter står INTE här: flaggor.html läser
// assets/flaggbilder.json direkt (samma fil som spelet), så en ny eller
// ändrad text syns utan att något behöver genereras om. Den här filen
// ändras bara när ett land, en världsdel eller en flaggkod ändras.
//
// test/regress.mjs kör --check: glömmer man köra skriptet efter en sådan
// ändring blir testet rött. Bara node-inbyggda moduler (som make-sajt-html).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROT = join(dirname(fileURLToPath(import.meta.url)), '..');
const UT = join(ROT, 'assets', 'flaggalleri.json');
// flikarnas ordning i galleriet: Västindien direkt efter Nordamerika
const ORDNING = ['europa', 'afrika', 'asien', 'nordamerika', 'vastindien', 'sydamerika', 'oceanien'];

function fel(s) {
  console.error('make-flaggalleri: ' + s);
  process.exit(2);
}

// en toppnivåkonstant ur glob-spel.js (ett objekt- eller listliteral)
function konstant(kod, namn) {
  const m = new RegExp(`^const ${namn} = ([\\[{][\\s\\S]*?[\\]}]);$`, 'm').exec(kod);
  if (!m) fel(`hittar inte const ${namn} i glob-spel.js`);
  return vm.runInNewContext('(' + m[1] + ')');
}

export function bygg() {
  const spel = readFileSync(join(ROT, 'glob-spel.js'), 'utf8');
  const ISO = konstant(spel, 'FLAGG_ISO');
  const SLUGS = konstant(spel, 'WORLD_SLUGS');
  if ([...SLUGS].sort().join() !== [...ORDNING].sort().join()) {
    fel(`WORLD_SLUGS i glob-spel.js (${SLUGS.join(', ')}) är inte galleriets världsdelar (${ORDNING.join(', ')})`);
  }
  const varldsdelar = [];
  const lander = new Map();      // landnamn → { land, flagga, varldsdelar }
  for (const slug of ORDNING) {
    const cfg = JSON.parse(readFileSync(join(ROT, 'assets', slug, 'config.json'), 'utf8'));
    const namn = cfg.countries.map(c => c.name);
    varldsdelar.push({ slug, namn: cfg.name, antal: namn.length });
    for (const land of namn) {
      const kod = ISO[land];
      if (!kod) fel(`${land} (${slug}) saknar flaggkod i FLAGG_ISO`);
      const flagga = `assets/flaggor/${kod.toLowerCase()}.svg`;
      if (!existsSync(join(ROT, flagga))) fel(`${land}: ${flagga} finns inte`);
      if (!lander.has(land)) lander.set(land, { land, flagga, varldsdelar: [] });
      lander.get(land).varldsdelar.push(slug);
    }
  }
  const sv = new Intl.Collator('sv');
  const data = {
    om: 'GENERERAD av tools/make-flaggalleri.mjs ur assets/<världsdel>/config.json och FLAGG_ISO i glob-spel.js. Ändra där och kör skriptet igen, inte här.',
    varldsdelar,
    lander: [...lander.values()].sort((a, b) => sv.compare(a.land, b.land)),
  };
  // ett land per rad: läsbar diff när ett land ändras
  return '{\n'
    + `  "om": ${JSON.stringify(data.om)},\n`
    + '  "varldsdelar": [\n' + data.varldsdelar.map(v => '    ' + JSON.stringify(v)).join(',\n') + '\n  ],\n'
    + '  "lander": [\n' + data.lander.map(l => '    ' + JSON.stringify(l)).join(',\n') + '\n  ]\n'
    + '}\n';
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const json = bygg();
  if (process.argv.includes('--check')) {
    const nu = existsSync(UT) ? readFileSync(UT, 'utf8') : null;
    if (nu !== json) {
      console.error('make-flaggalleri: assets/flaggalleri.json ' + (nu == null ? 'saknas' : 'är inaktuell')
        + ' (kör node tools/make-flaggalleri.mjs)');
      process.exit(1);
    }
    console.log('assets/flaggalleri.json är aktuell');
  } else {
    writeFileSync(UT, json);
    const d = JSON.parse(json);
    console.log(`assets/flaggalleri.json: ${d.lander.length} länder i ${d.varldsdelar.length} världsdelar`);
  }
}
