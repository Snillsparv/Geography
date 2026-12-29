// Låtsasdatabas för testerna av topplistorna: samma yta som spelet använder av
// Firebase (ref → once, push, set, update), med reglerna för highscores lästa
// ur database.rules.json. En otillåten skrivning avvisas alltså som på riktigt.
// Kopplas samma databas till flera sidor blir de flera enheter mot samma listor.
//
// Testerna får aldrig nå den riktiga databasen: test/regress.mjs och
// test/topplistor.mjs spärrar Firebase för alla sidor (utanFirebase nedan).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// spelets firebaseDB blir null (som utan nät) tills en låtsasdatabas kopplas in
export const utanFirebase = kontext =>
  kontext.route(/gstatic\.com\/firebasejs|firebasedatabase\.app|firebaseio\.com/, r => r.abort());

// ── reglerna: uttrycken i filen körs som JavaScript ──
const REGLER = JSON.parse(readFileSync(path.join(ROT, 'database.rules.json'), 'utf8')).rules.highscores.$lista.$post;
String.prototype.matches = function (rx) { return rx.test(this); };   // regelspråkets matches
const uttryck = s => new Function('newData', 'data', 'now', '$lista',
  'return (' + String(s).replace(/matches\(\/\(\?i\)(.+?)\/\)/g, 'matches(/$1/i)') + ')');
const nod = v => ({
  val: () => v, exists: () => v !== null && v !== undefined,
  isString: () => typeof v === 'string', isNumber: () => typeof v === 'number',
  hasChildren: namn => !!v && typeof v === 'object' && namn.every(n => v[n] !== undefined),
});
const SKRIV = uttryck(REGLER['.write']), POST = uttryck(REGLER['.validate']);
const FALT = Object.fromEntries(Object.entries(REGLER).filter(([k]) => /^\w/.test(k)).map(([k, r]) => [k, uttryck(r['.validate'])]));
function tillaten(lista, ny, gammal) {
  const args = [Date.now(), lista];
  if (!SKRIV(nod(ny), nod(gammal), ...args)) return false;
  if (ny === null) return true;   // borttagning: ingen validering
  return POST(nod(ny), nod(gammal), ...args)
    && Object.entries(ny).every(([k, v]) => FALT[k] && FALT[k](nod(v), nod(null), ...args));
}

export function latDatabas(data = {}) {
  // data: { lista: { post: rad } }, som under highscores/
  const dela = vag => {
    const m = /^highscores\/([^/]+)(?:\/([^/]+))?$/.exec(vag);
    if (!m) throw new Error('låtsasdatabasen har bara highscores: ' + vag);
    return m.slice(1);
  };
  const las = vag => {
    const [lista, post] = dela(vag);
    const l = data[lista];
    return (post ? l && l[post] : l && Object.keys(l).length ? l : null) ?? null;
  };
  // flera vägar i en skrivning: allt eller inget, som update
  const skriv = andringar => {
    for (const [vag, v] of Object.entries(andringar)) {
      const [lista, post] = dela(vag);
      if (!post || !tillaten(lista, v, las(vag))) throw new Error('PERMISSION_DENIED: ' + vag);
    }
    for (const [vag, v] of Object.entries(andringar)) {
      const [lista, post] = dela(vag);
      if (v === null) delete (data[lista] || {})[post];
      else (data[lista] ||= {})[post] = v;
    }
  };
  let nere = false, nr = 0;
  return {
    data,
    rader: lista => Object.entries(data[lista] || {}).filter(([k]) => !k.startsWith('bort-')).map(([, e]) => e),
    // true: databasen svarar med fel (ett nät som stoppar den)
    natfel(v) { nere = v; },
    // sidor som frågar databasen med vanliga hämtningar (topplista.js): GET, POST och PATCH
    async kopplaRest(kontext) {
      await kontext.route(/firebasedatabase\.app\/highscores\/[^/]+\.json$/, r => {
        if (nere) return r.abort();
        const svara = (kod, v) => r.fulfill({ status: kod, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, PATCH' }, body: JSON.stringify(v) });
        const vag = 'highscores/' + decodeURIComponent(/\/([^/]+)\.json$/.exec(r.request().url())[1]);
        const metod = r.request().method(), kropp = r.request().postDataJSON();
        try {
          if (metod === 'GET') return svara(200, las(vag));
          if (metod === 'POST') { const name = '-T' + String(++nr).padStart(8, '0'); skriv({ [vag + '/' + name]: kropp }); return svara(200, { name }); }
          if (metod === 'PATCH') { skriv(Object.fromEntries(Object.entries(kropp).map(([k, v]) => [vag + '/' + k, v]))); return svara(200, kropp); }
          return svara(metod === 'OPTIONS' ? 200 : 405, null);
        } catch (e) { return svara(401, { error: String(e.message) }); }
      });
    },
    // gäller sidan som är öppen: anropas igen efter en omladdning
    async koppla(sida) {
      if (!sida.latDatabas) {
        sida.latDatabas = true;
        await sida.exposeFunction('__db', (op, a) => {
          if (nere) throw new Error('nätfel');
          return op === 'las' ? las(a) : op === 'skriv' ? (skriv(a), null) : ++nr;
        });
      }
      await sida.evaluate(`(() => {
        const bild = v => ({ val: () => v, exists: () => v !== null,
          forEach: f => { for (const k of Object.keys(v || {}).sort()) if (f({ key: k, val: () => v[k] }) === true) return true; return false; } });
        let n = 0;
        firebaseDB = { ref: vag => ({
          once: async () => bild(await __db('las', vag)),
          set: v => __db('skriv', { [vag]: v }),
          update: o => __db('skriv', Object.fromEntries(Object.entries(o).map(([k, v]) => [vag + '/' + k, v]))),
          push: v => __db('nyckel').then(nr => __db('skriv', { [vag + '/-T' + String(nr).padStart(8, '0')]: v })),
          transaction: async () => {},
        }) };
      })()`);
    },
  };
}
