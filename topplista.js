// Topplistan för sidor som inte laddar spelet (kungalangden.html).
//
// Samma listor, samma regler och samma lagring på enheten som i spelet: det
// här är getHighscores med kringliggande funktioner ur glob-spel.js, utan
// Firebase-biblioteket (databasen nås med vanliga hämtningar, REST).
// Läs kommentarerna där om varför; ändras något där ska det ändras här också:
//   highscores/<nyckel>                den öppna listan
//   highscores/lista-KOD-<nyckel>      en egen topplista (klassen, familjen …)
//   localStorage: mina-, uppe-, cache-<nyckel>, spelarnamn, egna-listor, visad-lista
//
//   const t = skapaTopplista();
//   t.sparaRunda(nyckel, { score, time, wrong })   rundan sparas på enheten
//   t.dela(nyckel, rundan, namn)                   spelaren tryckte Spara
//   await t.hamta(nyckel, lista, rundan)           hela listan i ordning
window.skapaTopplista = () => {
  // samma databas som i firebase-config.js (test/kungar.mjs jämför)
  const DATABAS = 'https://geography-fa6a4-default-rtdb.europe-west1.firebasedatabase.app';
  // rundor från förhandsvisningar och lokala servrar hamnar på egna testlistor
  const TEST = /^(127\.|localhost$|\[::1\]$)|--/.test(location.hostname) ? 'test-' : '';
  const MIN_TID = 5;        // reglernas golv för listor utan eget golv (database.rules.json)
  const TOPP = 50, MINA = 30;

  const las = (nyckel, reserv) => { try { return JSON.parse(localStorage.getItem(nyckel)) || reserv; } catch (e) { return reserv; } };
  const skriv = (nyckel, v) => { try { localStorage.setItem(nyckel, typeof v === 'string' ? v : JSON.stringify(v)); } catch (e) { /* privat läge */ } };

  // ── databasen ──
  async function fraga(vag, metod = 'GET', kropp) {
    const stopp = new AbortController();
    const klocka = setTimeout(() => stopp.abort(), 12000);   // skolnät kan svälja frågan
    try {
      const svar = await fetch(`${DATABAS}/highscores/${encodeURIComponent(vag)}.json`,
        { method: metod, signal: stopp.signal, ...(kropp ? { body: JSON.stringify(kropp) } : {}) });
      if (!svar.ok) throw new Error('databasen svarade ' + svar.status);
      return await svar.json();
    } finally { clearTimeout(klocka); }
  }

  // ── en rad per namn ──
  const bastForst = (a, b) => b.score - a.score || a.time - b.time || a.date - b.date;
  const battre = (a, b) => bastForst(a, b) < 0;
  const namnNyckel = e => (e.name || '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
  function bastaPerNamn(rader) {
    const bast = new Map();
    for (const e of rader) {
      const n = namnNyckel(e);
      if (!bast.has(n) || battre(e, bast.get(n))) bast.set(n, e);
    }
    return [...bast.values()];
  }
  const enRadPerNamn = rader => bastaPerNamn(rader.filter(e => e.time >= MIN_TID && !olampligtNamn(e.name))).sort(bastForst);
  function kapaMina(mina) {
    mina.sort(bastForst);
    const kvar = new Set(bastaPerNamn(mina));
    let platser = MINA - kvar.size;
    return mina.filter(e => kvar.has(e) || platser-- > 0);
  }

  // ── namnvakten (den svenska listan i glob-spel.js) ──
  const URL_RX = new RegExp('https?:|www\\.|@|\\.(se|com|nu|net|org|io|xyz|info|online|site|top|fun|live|' +
    'club|store|space|website|me|tv|cc|biz|eu|dk|no|fi|de|uk|us|co|gg|app|dev|blog|news|wiki|life|world|' +
    'watch|stream|video|link|page|zone|lol|wtf|sex|xxx|porn)\\b', 'i');
  const STOPP = ['watchdominion', 'knull', 'fitta', 'hora', 'porr', 'porn',
    'nazi', 'hitler', 'neger', 'nigga', 'n1gga', 'nigger', 'knark'];
  function olampligtNamn(n) {
    const norm = String(n || '').toLowerCase().replace(/\s*[([]?\s*(punkt|dot)\s*[)\]]?\s*/g, '.').replace(/\s+/g, '');
    return URL_RX.test(norm) || STOPP.some(o => norm.includes(o));
  }

  // ── de egna topplistorna (skapas i spelet, gäller här också) ──
  const egnaListor = () => {
    const l = las('egna-listor', []);
    return Array.isArray(l) ? l.filter(x => x && /^[A-Z0-9]{6}$/.test(x.kod) && !x.lamnad) : [];
  };
  const visadLista = () => {
    let vald = null;
    try { vald = localStorage.getItem('visad-lista'); } catch (e) { /* privat läge */ }
    return egnaListor().find(l => l.kod === vald) || null;
  };
  const valjLista = kod => skriv('visad-lista', kod || '');

  // ── rundorna på enheten ──
  const mina = nyckel => las('mina-' + TEST + nyckel, []);
  // målgången sparar rundan direkt; odelad = bara på enheten tills man trycker Spara
  function sparaRunda(nyckel, { score, time, wrong }) {
    if (time < MIN_TID) return null;
    const runda = { name: namn() || 'Anonym', score, time, wrong, date: Date.now(), odelad: true };
    skriv('mina-' + TEST + nyckel, kapaMina([...mina(nyckel), runda]));
    return runda;
  }
  const namn = () => { try { return localStorage.getItem('spelarnamn') || ''; } catch (e) { return ''; } };
  function dela(nyckel, runda, nytt) {
    skriv('spelarnamn', nytt);
    const alla = mina(nyckel);
    const e = alla.find(x => x.date === runda.date);
    if (e) { e.name = nytt; delete e.odelad; skriv('mina-' + TEST + nyckel, alla); }
    runda.name = nytt;
    delete runda.odelad;
    return runda;
  }

  // Hämtar en lista (null = den öppna) och ser till att våra egna rundor stämmer
  // där: namnets bästa läggs upp, våra rader som ändå inte syns tas bort.
  const deladRad = ({ name, score, time, wrong, date }) => ({ name, score, time, wrong, date });
  async function hamta(grund, lista = null, nyss = null) {
    const nyckel = (lista ? 'lista-' + lista.kod + '-' : '') + TEST + grund;
    const lokala = mina(grund);
    if (nyss && !lokala.some(e => e.date === nyss.date)) lokala.push(nyss);
    const delade = lokala.filter(e => !e.odelad && (!lista || e.date >= lista.sedan));
    try {
      const svar = await fraga(nyckel) || {};
      const rader = [], borta = new Map();
      for (const [key, e] of Object.entries(svar)) {
        const m = lista && /^bort-(\d+)-/.exec(key);
        if (m) borta.set(+m[1], e.date); else rader.push({ key, e });
      }
      const synliga = rader.map(r => r.e).filter(e => !borta.has(e.date));
      // en runda som listans skapare tagit bort tar med sig namnets äldre rundor
      const borttaget = new Map();
      for (const e of delade) {
        const nar = borta.get(e.date), n = namnNyckel(e);
        if (nar && nar > (borttaget.get(n) || 0)) borttaget.set(n, nar);
      }
      const vara = enRadPerNamn(delade.filter(e => !(e.date <= borttaget.get(namnNyckel(e)))));
      const bast = new Map(enRadPerNamn(synliga).map(e => [namnNyckel(e), e]));
      const upp = await Promise.all(vara
        .filter(e => !bast.has(namnNyckel(e)) || battre(e, bast.get(namnNyckel(e))))
        .map(e => fraga(nyckel, 'POST', deladRad(e)).then(() => e, fel => { console.warn('Topplistan tog inte emot rundan:', fel); return null; })));
      for (const e of upp) if (e) { synliga.push(e); bast.set(namnNyckel(e), e); }
      const vart = new Set([...delade.map(e => e.date), ...las('uppe-' + nyckel, [])]);
      const ner = {}, uppe = upp.filter(Boolean).map(e => e.date);
      for (const { key, e } of rader) {
        if (!vart.has(e.date)) continue;
        const b = bast.get(namnNyckel(e));
        if (b && b !== e && (battre(b, e) || b.date === e.date)) ner[key] = null; else uppe.push(e.date);
      }
      if (Object.keys(ner).length) fraga(nyckel, 'PATCH', ner).catch(() => {});
      skriv('uppe-' + nyckel, uppe);
      const hela = enRadPerNamn(synliga);
      skriv('cache-' + nyckel, hela.slice(0, TOPP));
      return hela;
    } catch (fel) {
      console.warn('Topplistan gick inte att hämta, visar det som finns på enheten:', fel);
      const sedda = new Set(delade.map(e => e.date));
      return Object.assign(enRadPerNamn([...delade, ...las('cache-' + nyckel, []).filter(e => !sedda.has(e.date))]), { utanNat: true });
    }
  }

  return { TOPP, MIN_TID, hamta, mina, sparaRunda, dela, namn, namnNyckel, olampligtNamn, egnaListor, visadLista, valjLista };
};
