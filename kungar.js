// Kungalängden: minnespromenaden och quizen på kungalangden.html.
//
//   Utforska       alla bilderna framme, klicka för att läsa regeln. "Börja
//                  promenaden" gömmer dem och tar fram dem en i taget, i ordning
//   Bildquiz       "Klicka på Karl XII": bilderna syns men inte namnen
//   Rätt ordning   rummen är tomma, namnen blandade: klicka på alla 23 i rätt
//                  ordning. Nästa plats blinkar, och för varje rätt svar
//                  kommer bilden fram där
//
// Innehållet ligger i kungar-data.js, topplistan i topplista.js. Poäng, tid,
// ljud och händelser fungerar som i jordglobens quiz (glob-spel.js).
(() => {
  const { FILM, BILD_V, RUM, REGENTER } = window.KUNGAR;
  const ANTAL = REGENTER.length;
  // topplistornas nycklar: samma mönster som världsdelarnas, bild- för Bildquiz
  const LISTA = { bild: 'bild-glob-kungar-highscores', ordning: 'glob-kungar-highscores' };
  const LAGE = { utforska: 'Utforska', bild: 'Bildquiz', ordning: 'Rätt ordning' };
  const HASH = { bildquiz: 'bild', ordning: 'ordning' };
  const MEDALJ = 'medalj-kungar';       // bästa resultatet i Rätt ordning (startsidans knapp)

  const $ = id => document.getElementById(id);
  const hus = $('hus'), panel = $('panel'), fraga = $('fraga'), pekare = $('pekare');
  const lista = window.skapaTopplista();
  const statistik = (namn, p) => { try { window.kakSpara?.(namn, p); } catch (e) { /* får aldrig störa */ } };
  const minns = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* privat läge */ } };
  const hamta = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const esc = s => String(s).replace(/[&<>"]/g, t => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[t]));
  const fet = s => esc(s).replace(/\*([^*]+)\*/g, '<b>$1</b>');
  const bildSrc = namn => `assets/kungar/${namn}.webp?b=${BILD_V}`;
  const lugn = matchMedia('(prefers-reduced-motion: reduce)');
  const saga = s => { $('sagt').textContent = s; };       // till skärmläsaren
  const blanda = a => {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const fmtTid = t => {                                    // som i topplistorna: 1:05,3
    const tt = Math.round(t * 10), s = Math.floor((tt % 600) / 10), d = tt % 10;
    return `${Math.floor(tt / 600)}:${String(s).padStart(2, '0')}${d ? ',' + d : ''}`;
  };

  let lage = 'utforska';
  let aktiv = null;       // regenten vars kort visas i Utforska
  let promenad = false;   // bilderna kommer fram en i taget
  let runda = null;       // pågående quiz, se starta()
  let senast = null;      // rundan som just blev klar (topplistan markerar den)

  // ══ rummen ══
  const platser = new Map();       // nr → knappen i rummet
  const rumsEl = RUM.map((rum, i) => {
    const el = document.createElement('section');
    el.className = 'rum';
    el.setAttribute('aria-label', `${rum.namn}, ${rum.sekel}`);
    el.innerHTML = `<div class="scen" style="background-image:url('${bildSrc('rum-' + rum.id)}')"></div>
      <div class="rumsskylt" aria-hidden="true">${rum.sekel} <span>${rum.namn}</span></div>`;
    for (const r of REGENTER.filter(x => x.rum === i)) {
      const [x, y, b, h] = r.matt, mitt = x + b / 2;
      const knapp = document.createElement('button');
      knapp.type = 'button';
      knapp.className = 'plats' + (mitt < 14 ? ' v' : mitt > 86 ? ' h' : '');
      knapp.style.cssText = `left:${x}%;top:${y}%;width:${b}%;height:${h}%${r.rad ? ';--rad:' + r.rad : ''}`;
      knapp.innerHTML = `<span class="traff" style="clip-path:polygon(${r.yta.split(',').map(q => q.split(' ').map(v => v + '%').join(' ')).join(',')})"></span>
        <img src="${bildSrc(r.bild)}" alt="" draggable="false" decoding="async"><span class="mynt" aria-hidden="true">${r.nr}</span><span class="namnskylt" aria-hidden="true">${esc(r.namn)}</span>`;
      knapp.addEventListener('click', () => klickPlats(r));
      platser.set(r.nr, knapp);
      el.firstChild.appendChild(knapp);
    }
    hus.insertBefore(el, panel);
    return el;
  });
  const flikar = RUM.map((rum, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = rum.sekel.slice(0, 4);
    b.setAttribute('aria-label', `${rum.sekel}, ${rum.namn}`);
    b.addEventListener('click', () => visaRum(i));
    $('rumsflikar').appendChild(b);
    return b;
  });
  // på telefonen syns ett rum i taget
  function visaRum(i) {
    rumsEl.forEach((el, j) => el.classList.toggle('nu', i === j));
    flikar.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
  }
  const lysUppRum = i => {
    rumsEl.forEach((el, j) => el.classList.toggle('har', i === j));
    flikar.forEach((b, j) => b.classList.toggle('har', i === j));
  };
  const klasser = (nr, satt) => { for (const [k, pa] of Object.entries(satt)) platser.get(nr).classList.toggle(k, pa); };
  function etiketter() {
    for (const r of REGENTER) {
      const el = platser.get(r.nr), dold = el.classList.contains('dold');
      el.setAttribute('aria-label', lage === 'utforska' ? (dold ? `Plats ${r.nr}, ${r.pa}` : r.namn)
        : el.classList.contains('klar') ? r.namn : dold ? `Tom plats ${r.pa}` : `Bilden ${r.pa}`);
    }
  }
  function nollstall(dold) {
    for (const r of REGENTER) klasser(r.nr, { dold, aktiv: false, klar: false, fel: false, tips: false, nasta: false, namnad: false, poppar: false });
    lysUppRum(-1);
  }
  function poppa(nr) {
    const el = platser.get(nr);
    el.classList.remove('dold', 'poppar');
    void el.offsetWidth;                                   // så att animationen börjar om
    el.classList.add('poppar');
    el.querySelector('img').addEventListener('animationend', () => el.classList.remove('poppar'), { once: true });
  }
  const skaka = (el, klass = 'fel') => { el.classList.remove(klass); void el.offsetWidth; el.classList.add(klass); setTimeout(() => el.classList.remove(klass), 420); };

  // ══ lägena ══
  function bytLage(nytt) {
    lage = nytt;
    avbryt();
    for (const b of $('lagen').children) b.setAttribute('aria-pressed', String(b.dataset.lage === nytt));
    hus.className = 'hus' + (nytt === 'utforska' ? '' : ' quiz ' + nytt);
    panel.className = 'panel';
    panel.scrollTop = 0;
    $('rubrik').hidden = false;
    $('gom').hidden = nytt !== 'utforska';
    fraga.hidden = $('siffror').hidden = $('ledtrad').hidden = true;
    const hash = Object.keys(HASH).find(h => HASH[h] === nytt);
    history.replaceState(null, '', location.pathname + location.search + (hash ? '#' + hash : ''));
    if (nytt === 'utforska') visaIntro(); else visaStart();
  }
  function avbryt() {
    if (runda) clearInterval(runda.klocka);
    runda = null;
    hus.classList.remove('pagar');
    pekare.hidden = true;
  }

  // ══ Utforska ══
  const gomText = framme => { const t = framme ? 'Göm bilderna' : 'Visa bilderna'; $('gom').innerHTML = `${framme ? '🙈' : '👀'} <span>${t}</span>`; $('gom').title = t; $('gom').setAttribute('aria-label', t); };
  function visaIntro() {
    promenad = false;
    aktiv = null;
    nollstall(false);
    visaRum(0);
    gomText(true);
    etiketter();
    panel.innerHTML = `<div class="prat"><img src="assets/jonas/hej.webp" alt="Jonas vinkar"><div class="prat-text">
      <p class="bubbla">Häng med på en promenad genom mitt hus! Varje rum är ett århundrade, och på varje plats står en kung eller drottning. <span class="mer">Gå samma väg i tankarna, så kan du snart alla ${ANTAL}!</span></p>
      <div class="prat-knappar"><button type="button" class="gul" data-gor="promenad">Börja promenaden</button>
      <button type="button" class="bla mobil" data-film="0">▶ Se filmen</button></div></div></div>`;
  }
  function borjaPromenad() {
    promenad = true;
    nollstall(true);
    gomText(false);
    visaKort(REGENTER[0]);
    statistik('kungar_promenad');
  }
  function visaKort(r) {
    if (aktiv) klasser(aktiv.nr, { aktiv: false, namnad: false });
    aktiv = r;
    if (platser.get(r.nr).classList.contains('dold')) { poppa(r.nr); spela('klick'); }
    klasser(r.nr, { aktiv: true, namnad: true });
    visaRum(r.rum);
    lysUppRum(r.rum);
    etiketter();
    const sist = r.nr === ANTAL, hade = panel.contains(document.activeElement) && document.activeElement.dataset.gor;
    panel.innerHTML = `<div class="kort">
      <div class="kort-topp"><h2>${esc(r.namn)}</h2><span class="ar">${r.ar}</span>
        <span class="var">Nummer ${r.nr} av ${ANTAL} · ${RUM[r.rum].sekel}, ${esc(r.pa)}</span></div>
      <p class="regel">${fet(r.regel)}</p><p class="fakta">${esc(r.fakta)}</p>
      <div class="kort-knappar"><button type="button" class="bla" data-gor="forra" aria-label="Förra"${r.nr === 1 ? ' disabled' : ''}>←</button>
        <button type="button" class="se" data-film="${r.film}">▶ Se i filmen</button>
        ${sist ? '<button type="button" class="gul" data-gor="bild">Testa dig! 👑</button>' : '<button type="button" class="gul" data-gor="nasta">Nästa →</button>'}</div></div>`;
    panel.scrollTop = 0;
    // knappen man tryckte på byttes ut: den nya får fokus, så att Enter fortsätter promenaden
    if (hade) panel.querySelector(`[data-gor=${sist && hade === 'nasta' ? 'bild' : hade === 'forra' && r.nr > 1 ? hade : 'nasta'}]`)?.focus({ preventScroll: true });
    saga(`${r.namn}, ${r.fran} till ${r.till || 'nu'}. ${r.regel.replace(/\*/g, '')} ${r.fakta}`);
  }
  const steg = d => { const r = REGENTER[(aktiv ? aktiv.nr - 1 : d > 0 ? -1 : 0) + d]; if (r) visaKort(r); };
  $('gom').addEventListener('click', () => {
    const nagonDold = REGENTER.some(r => platser.get(r.nr).classList.contains('dold'));
    promenad = !nagonDold;
    for (const r of REGENTER) klasser(r.nr, { dold: !nagonDold, aktiv: false, namnad: false, poppar: false });
    gomText(nagonDold);
    if (!nagonDold) {
      aktiv = null;
      lysUppRum(-1);
      panel.innerHTML = '<div class="mitt"><p class="vink">Vem står var? Tänk efter först, och klicka sedan på ett nummer för att se om du minns rätt.</p></div>';
    } else if (aktiv) visaKort(aktiv); else visaIntro();
    etiketter();
  });

  // ══ quizen ══
  function visaStart() {
    aktiv = null;
    nollstall(lage === 'ordning');
    visaRum(0);
    etiketter();
    $('rubrik').textContent = lage === 'bild' ? 'Bildquiz: vem är vem? 👑' : 'Klarar du hela längden i ordning? 👑';
    panel.innerHTML = `<div class="prat"><img src="assets/jonas/${lage === 'bild' ? 'kul' : 'stark'}.webp" alt="Jonas"><div class="prat-text">
      <p class="bubbla">${lage === 'bild'
        ? 'Du får ett namn i taget och ska klicka på rätt bild. Tänk på siffran: vilken Karl har ett lasso som ser ut som en nia?'
        : 'Gå promenaden i huvudet! Nästa plats blinkar, och du klickar på den som står där. <span class="mer">Alla ' + ANTAL + ' i rätt ordning, från Gustav Vasa till Carl XVI Gustaf.</span>'}</p>
      <div class="prat-knappar"><button type="button" class="gul" data-gor="starta">Starta!</button>
      <button type="button" class="bla" data-gor="lista">🏆 Topplista</button></div></div></div>`;
  }
  // bara: regenterna man missade (Öva på de du missade), den rundan räknas inte
  function starta(bara) {
    avbryt();
    senast = null;
    const med = bara || REGENTER;
    hus.classList.add('pagar');
    nollstall(lage === 'ordning');
    if (bara) for (const r of REGENTER) if (!med.includes(r)) klasser(r.nr, { klar: true, namnad: true });
    runda = { ko: lage === 'ordning' ? [...med].reverse() : blanda([...med]), mal: null, antal: med.length, ratt: 0, fel: 0, svit: 0, missar: 0,
      missade: new Set(), ovning: !!bara, last: false, start: performance.now(), klocka: setInterval(tick, 200) };
    $('rubrik').hidden = $('gom').hidden = true;
    fraga.hidden = $('siffror').hidden = $('ledtrad').hidden = false;
    $('s-totalt').textContent = runda.antal;
    panel.scrollTop = 0;
    if (lage === 'ordning') {
      panel.className = 'panel tat';
      panel.innerHTML = '<div class="namnen">' + blanda([...REGENTER]).map(r => `<button type="button" data-namn="${r.nr}">${esc(r.namn)}</button>`).join('') + '</div>';
    } else panel.innerHTML = '<div class="mitt"><p class="vink">Leta i rummen och klicka på rätt bild!</p></div>';
    tick();
    siffror();
    nastaFraga();
    // spelet ska ligga överst på skärmen när tiden går
    if (scrollY > 4) scrollTo({ top: 0, behavior: lugn.matches ? 'auto' : 'smooth' });
    statistik('spel_start', { region: 'kungar', quiz: lage });
  }
  function tick() { if (runda) { const s = Math.floor((performance.now() - runda.start) / 1000); $('s-tid').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }
  const poang = () => (runda.ratt + runda.fel ? Math.round(runda.ratt / (runda.ratt + runda.fel) * 100) : 100);
  function siffror() { $('s-poang').textContent = poang() + ' %'; $('s-antal').textContent = runda.ratt; }

  function nastaFraga() {
    if (!runda.ko.length) { slut(); return; }
    runda.mal = runda.ko.pop();
    runda.missar = 0;
    lysUppRum(-1);
    if (lage === 'ordning') {
      klasser(runda.mal.nr, { nasta: true });
      visaRum(runda.mal.rum);
    }
    fragetext();
    etiketter();
  }
  let felText = null;
  function fragetext() {
    clearTimeout(felText);
    const fore = REGENTER[runda.mal.nr - 2];
    if (lage === 'bild') { $('fraga-text').textContent = 'Klicka på'; $('fraga-namn').textContent = pekare.textContent = runda.mal.namn; }
    else { $('fraga-text').textContent = fore ? 'Vem kom efter' : 'Vem är den'; $('fraga-namn').textContent = fore ? fore.namn + '?' : 'första?'; }
  }
  const rattSvar = () => {
    runda.ratt++;
    if (++runda.svit % 5 === 0) konfetti();
    if (runda.missar === 0) spela('ratt'); else spela('klick');
    siffror();
  };
  const felSvar = () => {
    runda.fel++;
    runda.svit = 0;
    runda.missar++;
    runda.missade.add(runda.mal.nr);
    runda.last = true;                    // ett dubbelklick ska inte räknas som två fel
    setTimeout(() => { if (runda) runda.last = false; }, 450);
    spela('fel');
    siffror();
  };
  const svarKort = (r, ratt) => `<div class="kort"><p class="besked ${ratt ? 'ratt' : 'fel'}">${ratt ? 'RÄTT!' : 'Det där var'}</p>
    <div class="kort-topp"><h2>${esc(r.namn)}</h2><span class="ar">${r.ar}</span></div><p class="regel">${fet(r.regel)}</p></div>`;

  function klickPlats(r) {
    if (lage === 'utforska') { visaKort(r); return; }
    if (lage !== 'bild' || !runda || runda.last || platser.get(r.nr).classList.contains('klar')) return;
    panel.scrollTop = 0;
    if (r === runda.mal) {
      klasser(r.nr, { klar: true, namnad: true, tips: false });
      panel.innerHTML = svarKort(r, true);
      saga('Rätt! ' + r.namn);
      rattSvar();
      nastaFraga();
    } else {
      panel.innerHTML = svarKort(r, false);
      saga(`Fel, det där var ${r.namn}. Leta efter ${runda.mal.namn}.`);
      felSvar();
      skaka(platser.get(r.nr));
      skaka(fraga, 'skaka');
      if (runda.missar >= 3) visaRatt();
    }
  }
  function klickNamn(knapp) {
    if (!runda || runda.last) return;
    const r = REGENTER[+knapp.dataset.namn - 1];
    if (r === runda.mal) {
      knapp.classList.add('tagen');
      knapp.classList.remove('tips');
      klasser(r.nr, { nasta: false, klar: true, namnad: true });
      if (platser.get(r.nr).classList.contains('dold')) poppa(r.nr);
      saga(`Rätt! ${r.namn}, ${r.fran}.`);
      rattSvar();
      nastaFraga();
    } else {
      // alla som är kvar kom efter den man letar efter
      felSvar();
      skaka(knapp);
      $('fraga-text').textContent = 'Inte än!';
      $('fraga-namn').textContent = `${r.namn} kom ${r.fran}`;
      saga(`Inte än, ${r.namn} kom ${r.fran}.`);
      clearTimeout(felText);
      felText = setTimeout(() => { if (runda) fragetext(); }, 1500);
      if (runda.missar >= 3) visaRatt();
    }
  }
  // tredje missen på samma fråga: det rätta blinkar
  function visaRatt() {
    if (lage === 'bild') { visaRum(runda.mal.rum); skakaTips(platser.get(runda.mal.nr)); }
    else skakaTips(panel.querySelector(`[data-namn="${runda.mal.nr}"]`));
  }
  const skakaTips = el => { el.classList.remove('tips'); void el.offsetWidth; el.classList.add('tips'); };
  $('ledtrad').addEventListener('click', () => {
    if (!runda) return;
    const r = runda.mal, rum = RUM[r.rum];
    if (lage === 'bild') {                // rummet
      visaRum(r.rum);
      lysUppRum(r.rum);
      panel.innerHTML = `<div class="mitt"><p class="vink">💡 Leta ${rum.i}, för ${esc(r.namn)} hör till ${rum.sekel}.</p></div>`;
      saga(`Leta ${rum.i}.`);
    } else if (platser.get(r.nr).classList.contains('dold')) {   // bilden, utan namnet
      poppa(r.nr);
      saga(`Bilden ${r.pa} visas.`);
    }
    statistik('kungar_ledtrad', { quiz: lage, nr: r.nr });
  });

  function slut() {
    clearInterval(runda.klocka);
    const { ratt, fel, missade, ovning, antal, start } = runda;
    const p = poang(), tid = Math.floor((performance.now() - start) / 100) / 10;
    avbryt();
    fraga.hidden = $('siffror').hidden = $('ledtrad').hidden = true;
    $('rubrik').hidden = false;
    statistik('quiz_klar', { region: 'kungar', quiz: lage, antal, poang: p, tid: Math.floor(tid), fel, ovning });
    spela('fanfar');
    if (p === 100) { konfetti(); setTimeout(konfetti, 500); setTimeout(konfetti, 1000); }
    if (lage === 'ordning' && !ovning && p > (+hamta(MEDALJ) || 0)) minns(MEDALJ, p);
    senast = ovning ? null : lista.sparaRunda(LISTA[lage], { score: p, time: tid, wrong: fel });
    $('rubrik').textContent = p === 100 ? 'Perfekt! 👑' : 'Bra jobbat! 👑';
    const fler = [...missade].map(nr => REGENTER[nr - 1]).sort((a, b) => a.nr - b.nr);
    const medalj = p === 100 ? '🥇' : p >= 90 ? '🥈' : p >= 70 ? '🥉' : '';
    panel.className = 'panel';
    const jubel = ovning ? 'Bra övat!' : p < 100 ? '' : lage === 'ordning' ? 'Du kan hela kungalängden!' : 'Du kan alla bilderna!';
    panel.innerHTML = `<div class="resultat">${jubel ? `<h2>${jubel}</h2>` : ''}
      <div class="utfall"><span class="poang">${medalj} ${p} %</span><span class="detalj">${ratt} av ${antal} · ${fel} fel<br>${fmtTid(tid)}</span></div>
      ${senast ? `<form id="spara"><label class="sr" for="namn">Ditt namn</label><input id="namn" maxlength="20" autocomplete="off" placeholder="Ditt namn" value="${esc(lista.namn())}"><button class="gul">Spara</button></form>` : ''}
      <div class="knappar">${lage === 'bild' && !ovning ? '<button type="button" class="gul" data-gor="ordning">Nu i rätt ordning! 👑</button>' : ''}
        <button type="button" class="${lage === 'bild' && !ovning ? 'bla' : 'gul'}" data-gor="starta">Spela igen</button>
        ${lage === 'bild' && fler.length ? `<button type="button" class="bla" data-gor="ova">Öva på de du missade (${fler.length})</button>` : ''}
        <button type="button" class="bla" data-gor="lista">🏆 Topplista</button></div>
      ${fler.length ? `<p class="missade">Titta en gång till på:<br>${fler.map(r => `<button type="button" data-kort="${r.nr}">${esc(r.namn)}</button>`).join('')}</p>` : ''}</div>`;
    panel.scrollTop = 0;
    ovaPa = fler;
    saga(`Klart! ${p} procent rätt på ${fmtTid(tid)}.`);
  }
  let ovaPa = [];

  // ══ klick i panelen och på de andra knapparna ══
  const GOR = {
    promenad: borjaPromenad, nasta: () => steg(1), forra: () => steg(-1), starta: () => starta(), ova: () => starta(ovaPa),
    bild: () => bytLage('bild'), ordning: () => bytLage('ordning'), lista: () => visaTopplista(),
  };
  document.addEventListener('click', e => {
    const k = e.target.closest('[data-gor], [data-film], [data-namn], [data-kort], [data-stang]');
    if (!k) return;
    if (k.dataset.film !== undefined) { e.preventDefault(); oppnaFilm(+k.dataset.film); }
    else if (k.dataset.namn) klickNamn(k);
    else if (k.dataset.kort) { const r = REGENTER[+k.dataset.kort - 1]; bytLage('utforska'); visaKort(r); }
    else if (k.dataset.stang !== undefined) k.closest('dialog').close();
    else GOR[k.dataset.gor]();
  });
  panel.addEventListener('submit', async e => {
    e.preventDefault();
    const falt = $('namn'), namn = falt.value.replace(/\s+/g, ' ').trim();
    if (!namn || lista.olampligtNamn(namn)) {
      if (namn) { falt.value = ''; falt.placeholder = 'Välj ett annat namn 🙂'; }
      skaka(falt, 'nej');
      falt.focus();
      return;
    }
    senast = lista.dela(LISTA[lage], senast, namn);
    e.target.outerHTML = '<p class="detalj" style="margin-top:8px">Sparat! 🎉</p>';
    statistik('resultat_sparat', { lista: LISTA[lage], poang: senast.score, tid: senast.time });
    visaTopplista(senast);
  });
  $('lagen').addEventListener('click', e => { const b = e.target.closest('[data-lage]'); if (b) { bytLage(b.dataset.lage); if (scrollY > 4) scrollTo({ top: 0 }); } });
  document.addEventListener('keydown', e => {
    if (lage !== 'utforska' || e.altKey || e.ctrlKey || e.metaKey || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowRight' && (aktiv || promenad)) steg(1); else if (e.key === 'ArrowLeft' && aktiv) steg(-1);
  });
  // namnet följer musen i Bildquiz, som på jordgloben
  if (matchMedia('(hover: hover)').matches) {
    hus.addEventListener('mousemove', e => {
      pekare.hidden = !(runda && lage === 'bild') || !!e.target.closest('.panel');
      if (!pekare.hidden) pekare.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - pekare.offsetWidth - 8)}px, ${e.clientY + 18}px)`;
    });
    hus.addEventListener('mouseleave', () => { pekare.hidden = true; });
  }

  // ══ filmen ══
  const film = $('film'), topp = $('lista');
  function oppnaFilm(sek) {
    film.querySelector('iframe').src = `https://www.youtube.com/embed/${FILM}?autoplay=1&rel=0&cc_load_policy=0${sek ? '&start=' + sek : ''}`;
    film.showModal();
    statistik('kungar_film', { sek });
  }
  film.addEventListener('close', () => { film.querySelector('iframe').src = ''; });
  for (const d of [film, topp]) d.addEventListener('click', e => { if (e.target === d) d.close(); });

  // ══ topplistan ══
  let listNr = 0;          // en långsam hämtning får inte skriva över en nyare vy
  async function visaTopplista(nyss = null, flik = null) {
    const quiz = lage === 'utforska' ? 'ordning' : lage, nr = ++listNr;
    const listor = lista.egnaListor();
    const vald = flik === null ? (lista.visadLista() ? lista.visadLista().kod : 'alla') : flik;
    const egen = listor.find(l => l.kod === vald) || null;
    $('lista-lage').textContent = `Kungalängden, ${LAGE[quiz]}`;
    $('lista-flikar').innerHTML = [['alla', '🌍 Alla'], ...listor.map(l => [l.kod, '👥 ' + l.namn]), ['mina', '🏠 Mina']]
      .map(([kod, text]) => `<button type="button" data-flik="${kod}" aria-pressed="${kod === vald}">${esc(text)}</button>`).join('');
    const inne = $('lista-innehall');
    inne.innerHTML = '<p class="list-tom">Laddar topplistan …</p>';
    if (!topp.open) topp.showModal();
    // en sparad runda ska ut på alla listor man är med på, inte bara den som visas
    if (nyss) for (const l of [null, ...listor]) if ((l && l.kod) !== (egen && egen.kod)) lista.hamta(LISTA[quiz], l, nyss);
    const hela = vald === 'mina' ? lista.mina(LISTA[quiz]) : await lista.hamta(LISTA[quiz], egen, nyss);
    if (nr !== listNr) return;
    const rader = hela.slice(0, lista.TOPP);
    const min = nyss || senast;
    let jag = min ? hela.find(e => e.date === min.date) : null, notis = '';
    if (hela.utanNat) notis = 'Topplistan går inte att nå just nu. Din runda är sparad på enheten och läggs upp nästa gång du öppnar listan.';
    else if (nyss && !jag && vald !== 'mina') {
      jag = hela.find(e => lista.namnNyckel(e) === lista.namnNyckel(nyss));
      if (jag) notis = `Din runda: ${nyss.score} % på ${fmtTid(nyss.time)}. ${jag.name} har redan ${jag.score} % på ${fmtTid(jag.time)}. Är det någon annan? Lägg till något i namnet nästa gång, så får du en egen rad!`;
    } else if (jag && hela.indexOf(jag) >= lista.TOPP) notis = `Din runda: ${jag.score} % på ${fmtTid(jag.time)}, plats ${hela.indexOf(jag) + 1} av ${hela.length}. Här visas topp ${lista.TOPP}.`;
    inne.innerHTML = (notis ? `<p class="list-notis">${esc(notis)}</p>` : '') + (rader.length
      ? `<table class="topplista"><thead><tr><th>#</th><th>Namn</th><th>Rätt</th><th>Tid</th></tr></thead><tbody>${rader.map((e, i) =>
        `<tr${e === jag ? ' class="jag"' : ''}><td>${i + 1}</td><td>${esc(lista.olampligtNamn(e.name) ? '•••' : e.name)}</td><td>${e.score} %</td><td>${fmtTid(e.time)}</td></tr>`).join('')}</tbody></table>`
      : `<p class="list-tom">${vald === 'mina' ? 'Inga resultat på den här enheten än. Kör ett quiz!' : 'Ingen har sparat en runda här än. Bli först!'}</p>`);
    inne.querySelector('.jag')?.scrollIntoView({ block: 'nearest' });
  }
  $('lista-flikar').addEventListener('click', e => {
    const b = e.target.closest('[data-flik]');
    if (!b) return;
    if (b.dataset.flik !== 'mina') lista.valjLista(b.dataset.flik === 'alla' ? '' : b.dataset.flik);
    visaTopplista(null, b.dataset.flik);
  });
  $('lista-knapp').addEventListener('click', () => visaTopplista());

  // ══ ljuden (samma som i spelet, och samma av-knapp) ══
  let ljudAv = hamta('ljud-av') === '1', ctx = null;
  const visaLjud = () => { $('ljud').textContent = ljudAv ? '🔇' : '🔊'; };
  $('ljud').addEventListener('click', () => { ljudAv = !ljudAv; minns('ljud-av', ljudAv ? '1' : '0'); visaLjud(); });
  visaLjud();
  function spela(typ) {
    if (ljudAv) return;
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      if (ctx.state === 'suspended') ctx.resume();
      const t = ctx.currentTime;
      const toner = typ === 'klick' ? [[587.33, 0, .07]] : typ === 'ratt' ? [[523.25, 0, .09], [659.25, .08, .09], [783.99, .16, .18]]
        : typ === 'fel' ? [[196, 0, .16], [155.56, .1, .22]] : [[523.25, 0, .12], [659.25, .1, .12], [783.99, .2, .12], [1046.5, .3, .34]];
      for (const [fr, st, len] of toner) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.type = typ === 'fel' ? 'triangle' : 'sine';
        o.frequency.value = fr;
        g.gain.setValueAtTime(.0001, t + st);
        g.gain.exponentialRampToValueAtTime(typ === 'fel' ? .2 : typ === 'klick' ? .08 : .16, t + st + .015);
        g.gain.exponentialRampToValueAtTime(.0001, t + st + len);
        o.connect(g); g.connect(ctx.destination);
        o.start(t + st); o.stop(t + st + len + .05);
      }
    } catch (e) { /* ljud är aldrig kritiskt */ }
  }
  function konfetti() {
    if (lugn.matches) return;
    const duk = document.createElement('canvas'), x = duk.getContext('2d'), W = duk.width = innerWidth, H = duk.height = innerHeight;
    duk.style.cssText = 'position:fixed;inset:0;z-index:40;pointer-events:none';
    document.body.appendChild(duk);
    const farger = ['#ff4444', '#ffdd00', '#44bb44', '#4488ff', '#ff8800', '#00ddff', '#c9a45c'];
    const bitar = Array.from({ length: 80 }, (_, i) => {
      const v = i % 2, a = v ? Math.PI + .35 + Math.random() : -1.35 + Math.random(), f = 11 + Math.random() * 11;
      return { x: v ? W : 0, y: H, vx: Math.cos(a) * f, vy: Math.sin(a) * f, b: 6 + Math.random() * 7, h: 4 + Math.random() * 6, f: farger[i % farger.length], r: Math.random() * 6, dr: (Math.random() - .5) * .3 };
    });
    const start = performance.now();
    (function ruta(nu) {
      const t = nu - start;
      x.clearRect(0, 0, W, H);
      x.globalAlpha = Math.max(0, Math.min(1, (1 - t / 1400) * 1.6));
      for (const p of bitar) {
        p.vy += .32; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.r += p.dr;
        x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.f; x.fillRect(-p.b / 2, -p.h / 2, p.b, p.h); x.restore();
      }
      if (t < 1400) requestAnimationFrame(ruta); else duk.remove();
    })(start);
  }

  // ══ start ══
  bytLage(HASH[location.hash.slice(1)] || 'utforska');
  addEventListener('hashchange', () => { const l = HASH[location.hash.slice(1)]; if (l && l !== lage) bytLage(l); });
  // rummen man inte ser än på telefonen hämtas i förväg
  addEventListener('load', () => setTimeout(() => { for (const rum of RUM) new Image().src = bildSrc('rum-' + rum.id); }, 300));
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  document.body.dataset.klar = '1';
})();
