# Flaggbildernas källfiler (vektor)

Här ligger originalen till Jonas minnesbilder för flaggorna: en SVG per bild,
202 stycken. Spelet visar dem som `assets/flaggbilder/<namn>.webp` (800x450).
Den här mappen skickas inte upp till webbplatsen (`kallfiler/**` står i
`ignore` i `firebase.json`). Den finns för den som vill animera eller rita om bilderna.

## Filerna

- `kallfiler/flaggbilder/<namn>.svg`: källbilden. Den heter exakt som webp-filen
  i `assets/flaggbilder/`, så `afghanistan.svg` hör till `afghanistan.webp`.
- `kallfiler/flaggbilder/regioner.json`: vilken världsdel varje bild ritades för
  (europa, afrika, asien, sydamerika, nordamerika, vastindien, oceanien).
- `assets/flaggbilder.json`: kopplar land till bild och innehåller minnesreglerna.
  Fält per land:
  - `land`: landets namn i spelet.
  - `bild`: sökvägen till webp-bilden. Byt `assets/flaggbilder/` mot
    `kallfiler/flaggbilder/` och `.webp` mot `.svg` för att få källfilen.
  - `text`: Jonas egen minnesregel. Ord i VERSALER är ljudlånen som pekar på
    landets namn. Fem länder har ingen text än (`null`): Franska Guyana, Indien,
    Japan, Kanada och Nigeria. I Kubas text är en anteckning till illustratören
    borttagen.
  - `h`: en hash av bildens innehåll. Spelet lägger den på bildens adress så att
    webbläsaren hämtar en ny bild bara när bilden ändrats.
  - `not` (1 land): en rad till under texten. Nordirland säger att landet
    använder Storbritanniens flagga.
  - `dolj` och `ledtrad`: rester från en tidigare version av quizet. Spelet läser
    dem inte längre.
- `assets/flaggor/<iso>.svg`: de riktiga flaggorna (202 st, källor och licens i
  `assets/flaggor/LICENSE`). Landets kod står i `FLAGG_ISO` i `glob-spel.js`.

Nordirland har ingen egen minnesbild utan använder `storbritannien.svg`.

## Hur en SVG är byggd

- Storleken är 1920x1080 (`viewBox="0 0 1920 1080"`) med genomskinlig bakgrund.
- Överst i varje fil står en kommentar som beskriver scenen och vilken del av
  bilden som är vilket fält i flaggan. Kommentarer delar sedan in ritningen i avsnitt.
- 156 av bilderna har hela teckningen i `<g id="<namn>-art">` inuti `<defs>`.
  Den ritas två gånger med `<use>`: en förskjuten kopia med filtret
  `<namn>-shadow` blir skuggan, och sedan själva bilden ovanpå.
- De andra 46 (de flesta i Europa, och de fyra första: Indien, Japan, Kanada och
  Nigeria) är ritade rakt i filen. Där är skuggan, om bilden har en, egna
  halvgenomskinliga former, och delarna är grupper med kommentarer framför.
- Alla id börjar med bildens namn, och inget id finns i två filer, så flera
  bilder kan ligga i samma dokument. I 11 filer används en äldre stavning av
  namnet, till exempel `eciador-` i `ecuador.svg` och `swaziland-` i `eswatini.svg`.
- Bilderna innehåller ingen text och inga inbäddade eller externa bilder,
  bara vektorformer.
- Alla filer är giltig XML och kan öppnas i Illustrator, Inkscape, Figma eller
  ett animationsverktyg.

`burma.svg` hör till Burma, som spelet visar som MYANMAR.

## Var reglerna finns i spelet

- `flaggtavla.js` är flaggtavlan i Bildquiz, Klassiskt quiz och Utforska.
  - En hittad flagga vänds när man klickar på den igen.
  - Nästan likadana flaggor räknas inte som fel (`flaggTvilling`): Indonesien och
    Monaco, Tchad och Rumänien.
- `flaggblixt.js` är Flaggblixt, ett röstprov på en minut där man säger landets namn.
- `glob-spel.js` innehåller `FLAGG_ISO`, `laddaFlaggbilder` och `flaggbildFor`, som
  läser `assets/flaggbilder.json`.
