// Kungalängden från Gustav Vasa: innehållet till kungalangden.html.
//
// Minnesreglerna och platserna kommer från Jonas film "Lär dig HELA
// KUNGALÄNGDEN på 10 minuter!" (YouTube UbSn4Z0lPko): en promenad genom
// hans hus, ett århundrade per rum. Namnen stavas och årtalen räknas som i
// filmen (regeringsåren stämmer med Livrustkammarens lista; Karl IX räknas
// från 1604, då han blev kung, och Ulrika Eleonora från valet 1719).
//
//   film    sekunden i filmen där regenten börjar (▶ Se i filmen)
//   plats   platsen i rummet, pa = "på/i/vid platsen" i löpande text
//   regel   Jonas minnesregel; *så här* blir fetstil: det som ska fastna
//   fakta   en sak att minnas om regenten
//   bild    filen i assets/kungar/ (ritas av tools/make-kungar.mjs)
//   rad     flyttar namnskylten så många rader uppåt (eller nedåt, om talet är
//           negativt), där två grannars skyltar annars hamnar på varandra
//
// Samma texter står i listan längst ner i kungalangden.html, för sökmotorer och
// för den som läser utan skript. Den skrivs av verktyget, så kör efter en ändring:
//   node tools/make-kungar.mjs --bara-listan        (test/kungar.mjs jämför dem)
(() => {
  const FILM = 'UbSn4Z0lPko';
  const BILD_V = 1;      // bumpa när en bild i assets/kungar/ byts ut (service workern sparar bilderna)
  const RUM = [
    { id: 'ute', sekel: '1500-talet', namn: 'Uppfarten', i: 'på uppfarten' },
    { id: 'hall', sekel: '1600-talet', namn: 'Hallen', i: 'i hallen' },
    { id: 'kok', sekel: '1700-talet', namn: 'Köket', i: 'i köket' },
    { id: 'vardag', sekel: '1800-talet', namn: 'Vardagsrummet', i: 'i vardagsrummet' },
    { id: 'bad', sekel: '1900-talet', namn: 'Badrummet', i: 'i badrummet' },
  ];
  const REGENTER = [
    { nr: 1, rum: 0, namn: 'Gustav Vasa', fran: 1523, till: 1560, film: 19, bild: '01-gustav-vasa', rad: 1,
      plats: 'Brevlådan', pa: 'i brevlådan',
      regel: 'Katten *Gustav* har lämnat ett *Vasa*bröd i min brevlåda. Så har du Gustav Vasa där!',
      fakta: 'Han valdes till kung i Strängnäs den 6 juni 1523. Det är en av anledningarna till att vi firar nationaldagen just den dagen.' },
    { nr: 2, rum: 0, namn: 'Erik XIV', fran: 1560, till: 1568, film: 32, bild: '02-erik-xiv',
      plats: 'Bilen', pa: 'i bilen',
      regel: 'Är bilen gjord av guld så är ägaren *rik*. E*rik*! Och fyller vi den med *hjortron* har vi också *fjorton*.',
      fakta: 'Gustav Vasas äldste son. Han avsattes av sina halvbröder, och enligt sägnen dog han av en förgiftad ärtsoppa i fängelset.' },
    { nr: 3, rum: 0, namn: 'Johan III', fran: 1568, till: 1592, film: 49, bild: '03-johan-iii',
      plats: 'Garaget', pa: 'vid garaget',
      regel: '*Johan* försöker bryta sig in i garaget med en *tre*udd, så det måste vara Johan den *tredje*. Jag tänker på Johan Glans, men ta en Johan som du minns!',
      fakta: 'Erik XIV:s halvbror. Först satte Erik Johan i fängelse, och några år senare gjorde Johan samma sak med Erik.' },
    { nr: 4, rum: 0, namn: 'Sigismund', fran: 1592, till: 1599, film: 63, bild: '04-sigismund',
      plats: 'Soptunnan', pa: 'i soptunnan',
      regel: '*Sigi*smund kallades kanske för *Sigge*, och Sigge är ett av de vanligaste namnen på svenska hankatter. Så när en hankatt tittar upp ur soptunnan har vi Sigismund.',
      fakta: 'Johan III:s son. Han var kung i Polen också, och förlorade den svenska kronan 1599 efter en maktkamp med sin farbror, hertig Karl.' },

    { nr: 5, rum: 1, namn: 'Karl IX', fran: 1604, till: 1611, film: 85, bild: '05-karl-ix',
      plats: 'Ytterdörren', pa: 'vid ytterdörren',
      regel: '*Karl* står vid dörren och kastar ett lasso som ser ut som en *nia*, för att fånga dörrhandtaget.',
      fakta: 'Gustav Vasas yngste son, alltså hertig Karl. Han styrde Sverige redan från 1599 men blev officiellt kung först på 1600-talet.' },
    { nr: 6, rum: 1, namn: 'Gustav II Adolf', fran: 1611, till: 1632, film: 120, bild: '06-gustav-ii-adolf',
      plats: 'Hallmattan', pa: 'på hallmattan',
      regel: '*Två Gustav Adolfsbakelser* står på hallmattan, en för varje fot. Trampar du på dem pyser det ut dimma, för Gustav II Adolf föll i dimman vid Lützen.',
      fakta: 'Han stupade den 6 november 1632. Det är därför många äter Gustav Adolfsbakelser just den dagen.' },
    { nr: 7, rum: 1, namn: 'Kristina', fran: 1632, till: 1654, film: 152, bild: '07-kristina',
      plats: 'Skohyllan', pa: 'på skohyllan',
      regel: 'På skohyllan står ett par riktigt varma tofflor som kan *tina* fötterna när du kommer in från kylan. Kris*tina*!',
      fakta: 'Gustav II Adolfs dotter, bara fem år gammal när hon blev drottning. Hon abdikerade 1654 och flyttade till Rom.' },
    { nr: 8, rum: 1, namn: 'Karl X Gustav', fran: 1654, till: 1660, film: 175, bild: '08-karl-x-gustav',
      plats: 'Hatthyllan', pa: 'på hatthyllan',
      regel: '*Karl Gustav* heter ju vår kung, så vi ställer honom på hatthyllan. Där bowlar han ner *tio* käglor, på en bana av is.',
      fakta: 'Kristinas kusin. Isen påminner om tåget över Bält: 1658 gick han med sin armé över det frusna havet i Danmark.' },
    { nr: 9, rum: 1, namn: 'Karl XI', fran: 1660, till: 1697, film: 213, bild: '09-karl-xi', rad: -1.2,
      plats: 'Hallampan', pa: 'vid hallampan',
      regel: '*Karl* surrar runt lampan med två små vingar som ser ut som en *elva*.',
      fakta: 'Han var bara fyra år när han blev kung. När slottet Tre Kronor brann 1697 fick man bära ut hans kista ur lågorna.' },

    { nr: 10, rum: 2, namn: 'Karl XII', fran: 1697, till: 1718, film: 232, bild: '10-karl-xii',
      plats: 'Köksstolen', pa: 'på köksstolen',
      regel: '*Karl* sitter och tittar på klockan, otålig över att få mat. En klocka har ju *tolv* timmar. På minutvisaren sitter en liten knapp.',
      fakta: 'Knappen påminner om sägnen att han 1718 sköts med en knapp från sin egen uniform. Nyare forskning tyder på att det inte stämmer.' },
    { nr: 11, rum: 2, namn: 'Ulrika Eleonora', fran: 1719, till: 1720, film: 277, bild: '11-ulrika-eleonora',
      plats: 'Köksbordet', pa: 'på köksbordet',
      regel: 'På köksbordet står en *ullig älg* som heter *Nora*. *Ull*rika *Älg*-*nora*!',
      fakta: 'Karl XII:s syster, och den senaste kvinnan som har regerat Sverige. Redan 1720 lämnade hon över kronan till sin man.' },
    { nr: 12, rum: 2, namn: 'Fredrik I', fran: 1720, till: 1751, film: 293, bild: '12-fredrik-i', rad: 1.1,
      plats: 'Diskmaskinen', pa: 'i diskmaskinen',
      regel: 'I diskmaskinens bestickkorg står en *fred*sflagga. Då vet vi att vi har *Fred*rik den förste där.',
      fakta: 'Han kom från Hessen i Tyskland och blev kung tack vare att han var gift med Ulrika Eleonora.' },
    { nr: 13, rum: 2, namn: 'Adolf Fredrik', fran: 1751, till: 1771, film: 312, bild: '13-adolf-fredrik', rad: 1,
      plats: 'Diskhon', pa: 'i diskhon',
      regel: 'I diskhon badar delfinen *Adolf* Fin, som också har en liten *fred*sflagga. Han ligger i en stor semla.',
      fakta: 'Semlan är med för att han sägs ha ätit ihjäl sig 1771, på bland annat semlor, hummer och kaviar.' },
    { nr: 14, rum: 2, namn: 'Gustav III', fran: 1771, till: 1792, film: 343, bild: '14-gustav-iii',
      plats: 'Spisen', pa: 'vid spisen',
      regel: 'Katten *Gustav* står vid spisen och lagar lasagne med *tre* lasagneplattor. Han har maskeradmask på sig, för Gustav III sköts på en maskeradbal.',
      fakta: 'Han grundade Operan och Svenska Akademien. En av mina förfäder, von Essen, gick arm i arm med kungen på balen och hade försökt varna honom!' },
    { nr: 15, rum: 2, namn: 'Gustav IV Adolf', fran: 1792, till: 1809, film: 392, bild: '15-gustav-iv-adolf',
      plats: 'Kylskåpet', pa: 'i kylskåpet',
      regel: 'Längst ner i kylskåpet ligger *fyra Gustav Adolfsbakelser* i en elegant kartong.',
      fakta: 'Gustav III:s son. Han avsattes i en statskupp 1809, när Sverige höll på att förlora Finland till Ryssland.' },

    { nr: 16, rum: 3, namn: 'Karl XIII', fran: 1809, till: 1818, film: 424, bild: '16-karl-xiii',
      plats: 'Soffan', pa: 'i soffan',
      regel: 'Otur, *Karl*! Han har satt sig på sitt lördagsgodis så att det har smält under honom. Och otursnumret är ju *tretton*.',
      fakta: 'Gustav III:s lillebror. Han hade inga barn som överlevde, så en fransk marskalk valdes till kronprins.' },
    { nr: 17, rum: 3, namn: 'Karl XIV Johan', fran: 1818, till: 1844, film: 450, bild: '17-karl-xiv-johan', rad: -1,
      plats: 'Fruktskålen', pa: 'i fruktskålen',
      regel: 'En stor *Karl Johan*svamp växer upp ur fruktskålen, med *hjortron* runt om. Det rimmar ju på *fjorton*!',
      fakta: 'Det var han som var den franske marskalken, och från början hette han Jean Baptiste Bernadotte. Dagens kung är ättling till honom.' },
    { nr: 18, rum: 3, namn: 'Oskar I', fran: 1844, till: 1859, film: 480, bild: '18-oskar-i',
      plats: 'TV:n', pa: 'i TV:n',
      regel: 'Vi kollar på *Oscars*galan på TV:n, och där glittrar en *enda* statyett. Oskar den förste!',
      fakta: 'Napoleon ska ha valt namnet Oskar åt honom. 1845 fick döttrar rätt att ärva lika mycket som söner.' },
    { nr: 19, rum: 3, namn: 'Karl XV', fran: 1859, till: 1872, film: 493, bild: '19-karl-xv', rad: -1.2,
      plats: 'Bokhyllan', pa: 'på bokhyllan',
      regel: '*Karl* har fyllt *femton* och tagit moppekörkort. Nu kör han uppför kanten på bokhyllan!',
      fakta: 'Han målade tavlor och skrev dikter. Han hade ingen son när han dog, så hans lillebror tog över.' },
    { nr: 20, rum: 3, namn: 'Oskar II', fran: 1872, till: 1907, film: 508, bild: '20-oskar-ii', rad: -1,
      plats: 'Fönstret', pa: 'i fönstret',
      regel: 'I fönstret hänger *två* pepparkakor av märket Kung *Oscar*. De är uppkallade efter just den här kungen.',
      fakta: 'Karl XV:s lillebror. Han var kung i Norge också, tills unionen mellan länderna upplöstes 1905.' },

    { nr: 21, rum: 4, namn: 'Gustaf V', fran: 1907, till: 1950, film: 535, bild: '21-gustaf-v',
      plats: 'Toaletten', pa: 'på toaletten',
      regel: 'Katten *Gustav* sitter på toaletten och håller upp fingrarna i ett *V*. Det är femman med romerska siffror, och kungen kallades V-Gurra.',
      fakta: 'Han älskade tennis och tävlade under namnet Mr G.' },
    { nr: 22, rum: 4, namn: 'Gustaf VI Adolf', fran: 1950, till: 1973, film: 565, bild: '22-gustaf-vi-adolf',
      plats: 'Duschen', pa: 'i duschen',
      regel: 'Tre gånger två bakelser står i ett fint mönster nere i duschen. *Sex Gustav Adolfsbakelser*, alltså Gustaf VI Adolf!',
      fakta: 'Han blev kung först när han var 67 år, och på fritiden var han arkeolog.' },
    { nr: 23, rum: 4, namn: 'Carl XVI Gustaf', fran: 1973, till: null, film: 585, bild: '23-carl-xvi-gustaf',
      plats: 'Badrumsfönstret', pa: 'i badrumsfönstret',
      regel: 'Vår nuvarande kung kikar helt enkelt in genom badrumsfönstret. Tjena *kungen*, kul att du tittar förbi!',
      fakta: 'Gustaf VI Adolfs sonson, bara 27 år när han blev kung. Ingen annan har regerat Sverige så länge.' },
  ];
  const MATT = {
    // BILDMÅTT-START (skrivs av tools/make-kungar.mjs)
    1: { matt: [0, 36.5, 23.8, 53.8], yta: '2 34,9 15,54 1,61 0,93 3,97 8,90 54,64 96,63 97,22 96,15 94,2 63' },
    2: { matt: [20, 67.3, 45.5, 27.9], yta: '2 75,16 29,20 20,62 1,63 1,81 17,86 27,98 79,98 90,95 94,5 91,2 86' },
    3: { matt: [54.6, 30.9, 30.9, 46.8], yta: '5 10,15 6,44 1,56 1,62 3,93 18,98 37,73 93,71 95,25 96,20 95,2 18' },
    4: { matt: [80.4, 38.8, 19.5, 50.6], yta: '3 28,11 4,21 2,54 1,70 2,80 4,96 28,96 30,79 93,71 97,20 97,12 93' },
    5: { matt: [13.8, 41.4, 27.9, 45.8], yta: '5 9,16 1,35 2,81 15,88 19,94 35,97 76,93 95,91 96,49 96,5 29,3 23' },
    6: { matt: [32.1, 74.7, 39.1, 25.3], yta: '2 69,23 9,30 1,71 1,78 9,98 70,95 84,81 93,66 95,20 94,5 85,2 78' },
    7: { matt: [61.9, 44.8, 28.3, 34.3], yta: '3 39,15 5,33 1,58 3,79 7,97 59,97 65,88 91,19 95,14 94,5 68,2 47' },
    8: { matt: [40, 6.4, 38.5, 33.3], yta: '2 64,7 23,20 2,29 1,34 3,90 51,98 77,98 85,92 92,67 95,9 94,4 86' },
    9: { matt: [76.4, 9.8, 23.4, 28.5], yta: '3 73,7 19,13 6,21 2,51 1,53 2,89 31,97 57,95 86,81 94,71 94,5 93' },
    10: { matt: [1.1, 34.2, 19.6, 59.8], yta: '4 44,16 11,27 3,44 0,69 2,90 9,96 50,87 97,86 97,12 97,11 96,4 49' },
    11: { matt: [19.4, 31.2, 29.8, 44.8], yta: '3 50,46 3,58 1,91 7,97 11,97 45,95 48,64 96,63 96,17 96,16 95,3 61' },
    12: { matt: [43.8, 66.3, 19.4, 33.8], yta: '4 93,15 3,17 1,73 1,82 1,85 3,96 93,94 98,63 99,36 99,14 99,6 98' },
    13: { matt: [51.4, 28.8, 24.8, 38.5], yta: '3 34,47 5,68 1,80 6,96 23,96 81,85 93,70 95,54 95,38 92,30 87,6 56' },
    14: { matt: [72.3, 33.3, 17.4, 33.8], yta: '4 61,24 3,26 1,72 1,90 6,95 62,95 77,86 92,67 95,32 95,13 92,4 77' },
    15: { matt: [85.8, 64.7, 14.2, 34.7], yta: '5 78,8 2,10 1,11 1,98 1,100 1,100 95,10 95,8 94,8 94,7 91,5 82' },
    16: { matt: [0.1, 31.2, 26.1, 54.3], yta: '3 53,18 13,42 3,55 0,73 2,96 11,97 14,94 73,88 96,86 97,28 97,5 71' },
    17: { matt: [23.8, 51.9, 24.6, 35], yta: '3 83,13 25,18 14,31 4,47 1,61 1,78 9,88 25,97 82,90 94,14 95,4 92' },
    18: { matt: [45.8, 40.7, 18.8, 27.5], yta: '4 27,5 25,47 1,52 1,94 25,96 27,96 82,94 84,71 94,28 94,7 85,4 82' },
    19: { matt: [63.5, 32.3, 26.8, 34.5], yta: '3 8,7 3,16 1,74 11,84 15,92 25,97 41,97 45,60 84,15 95,10 94,3 74' },
    20: { matt: [81, 12.5, 19, 17.2], yta: '4 43,25 2,27 1,74 1,76 2,97 43,97 51,94 85,76 90,25 90,7 85,6 81' },
    21: { matt: [8.6, 30.3, 28.2, 48.3], yta: '2 89,8 26,14 3,16 1,76 1,92 5,97 19,76 78,68 93,61 96,9 96,2 93' },
    22: { matt: [36.7, 66.3, 35.1, 32.4], yta: '2 64,7 23,14 6,19 1,81 1,86 6,93 23,98 64,97 92,95 95,5 95,3 92' },
    23: { matt: [76.9, 16.3, 23.1, 38.1], yta: '3 56,9 7,28 1,46 1,93 14,100 22,99 33,63 95,62 95,9 95,8 94,4 65' },
    // BILDMÅTT-SLUT
  };
  for (const r of REGENTER) Object.assign(r, MATT[r.nr], { ar: r.fran + '–' + (r.till || '') });
  const KUNGAR = { FILM, BILD_V, RUM, REGENTER };
  if (typeof window !== 'undefined') window.KUNGAR = KUNGAR;
  if (typeof module !== 'undefined') module.exports = KUNGAR;
})();
