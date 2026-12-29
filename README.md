# aikido-pixel – dojo Musubi

Visualizzatore pixelart delle tecniche di aikido (tori + uke), in 3D → pixelart con Three.js.
Il programma del dojo e' lungo: si e' partiti dall'inizio e si va avanti. **Ambito coperto finora**:
programma 6°–4° kyu di `../my-dojo/criteria.txt` (vedi "Stato" in fondo per il dettaglio).

Chi mette le mani nel codice — persona o agente — parta da [`AGENTS.md`](AGENTS.md): ambiente, comandi con
quanto costano davvero, come si verifica una modifica qui dentro e le trappole gia' pagate.

## Struttura

- `data/source/` – copia archiviata del programma d'esame (`criteria.txt`) e del glossario del dojo
  Musubi: gli originali stanno in `../my-dojo`, che non viaggia con questo repository. Senza la copia, chi
  clona il progetto non puo' rigenerare la tassonomia (e i test dei `tools/` non partono).
- `data/taxonomy.json` – tassonomia generata (attacchi, tecniche, movimenti base, combinazioni, voci con
  le armi e di pratica libera) con link al glossario.
- `data/bodies/<tori|uke>.json` – misure di riposo dei due corpi (18 giunti, mano), estratte dai modelli.
- `data/authoring/<tipo>/<id>.spec.json` – sorgente compatta delle animazioni (bacino, piedi, ginocchia, polsi, prese).
  Ikkyo omote e' generato da `web/scripts/authoring/ikkyo-omote.mjs` (piedi scritti nel riferimento del bacino): modificare li'.
- `data/authoring/<tipo>/<id>.edits.json` – correzioni fatte a mano con l'editor del viewer, applicate SOPRA la spec
  generata (vedi "Editor manuale delle pose"): rigenerare la spec non le cancella.
- `data/poses/<tipo>/<id>.json` – animazioni compilate (giunti 3D per keyframe), formato engine-agnostic.
  `<tipo>` = `combo` | `move` | `attack`; stato `draft` o `reviewed`.
- `tools/` – Python: `build_taxonomy.py`, `validate.py` (coverage report), test;
  `tools/blender/make_humans.py` genera i corpi.
- `refs/` – la raccolta bibliografica dei limiti articolari (che cos'è misurato, che cosa è prescritto da un
  modello, che cosa è `non trovato`), i difetti già pagati (`problemi_e_soluzioni.md`) e
  **`approccio_e_alternative.md`**: l'esame del *metodo*, non del codice. Risponde a «come è affrontato il
  problema, e quali strade esistono»: dove il ciclo di verifica è incompleto, le opzioni per catturare il
  movimento da prove reali (da una vista sola ai telefoni sincronizzati) con licenze e rischi, le alternative
  per scrivere le tecniche e per l'editor, la matrice delle cadute con i pezzi mancanti, e le decisioni ancora
  da prendere. Serve a non ridiscutere da zero scelte già valutate, e dice per ognuna se è misurata o se è un
  giudizio.
- `solver/` – risolutore di traiettoria (Drake): la tecnica come un unico problema vincolato invece che un
  fotogramma per volta, con la continuita' fra fotogrammi come vincolo. Vedi `solver/README.md`.
- `web/` – Vite + Three.js: viewer (retargeting sul rig, mani, pass pixelart, player, UI) e
  `web/src/editor/` (editor manuale delle pose, `?edit=1`). `web/src/rig/build.js` è la pipeline di
  compilazione **senza file**: compila una spec e dice che cosa non va. La usano tutt'e tre i posti in cui
  serve — `npm run build:poses`, il server di sviluppo e la Function del sito pubblicato — perché due di
  quei tre un filesystem non ce l'hanno, e riscriverla sarebbero due copie della stessa cosa.
- `web/public/models/<tori|uke>.glb` – corpi MakeHuman/MPFB2 (asset CC0) con rig "game_engine" (53 ossa, 15 per mano).

## Pipeline dei corpi

1. `tools/blender/make_humans.py` (Blender 4.5 headless + estensione MPFB 2.0.18) genera tori e uke
   con fisici leggermente diversi, rig `game_engine` e pesi di skinning, ed esporta i `.glb`.
2. `web/scripts/extract-bodies.mjs` estrae da quei modelli le misure dello scheletro in `data/bodies/`.
3. Authoring e viewer usano le stesse misure: i giunti compilati combaciano con le ossa del modello.

Il viewer orienta ogni osso a partire dai 18 giunti: torsione del busto distribuita sulle vertebre
(la rotazione dei fianchi si vede), cerniera di gomito e ginocchio, palmo orientato (libero o
sull'arto afferrato) con parte della pronazione sull'avambraccio.

### Il gi è vernice, non un vestito

Non c'è nessun indumento nei `.glb`: il gi è la pelle colorata **per vertice** dai pesi di skinning
(`_colorize` in `src/rig/rigged.js`). Alla risoluzione del viewer — figura da 80 px su 1,729 m di
statura, cioè **2,16 cm per pixel** — un vestito modellato darebbe da uno a tre pixel di sagoma in più e
niente altro: risvolti, pieghe e orli starebbero sotto il pixel. Quello che si può far leggere è **dove
finisce la stoffa**, e sono quattro confini, tre presi dalle ossa e non dai pesi:

| confine | come | dichiarato in |
|---|---|---|
| pelle di testa, mani, dita, piedi | l'osso intero | `rigged.js`, elenco dei nomi |
| manica | frazione dell'avambraccio, lungo gomito → polso | `MANICA = 0.55` |
| pantalone | frazione della gamba, lungo ginocchio → caviglia | `PANTALONE = 0.45` |
| colletto | quanto scende la pelle del collo sotto `neck_01` | `COLLETTO = 0.03` |
| scollatura | la V color pelle, dalla gola fino a 6 cm sotto la linea delle spalle | `SCOLLATURA`, `SCOLLATURA_GIU` |

Le frazioni sono **scelte nostre**, non misure, e il codice lo dice. Il davanti del corpo, che serve a
mettere la V sul petto e non sulla schiena, si ricava dal rig (dalla caviglia alla punta del piede):
un modello esportato girato finirebbe altrimenti dipinto dietro senza dirlo. Verificato in
`check:editor` contando i vertici di pelle che stanno sulle ossa del torace — pelle lì può esserci solo
per la scollatura: 52 su tori e 55 su uke, **tutti davanti**.

Tre versioni scartate, tutte perché a schermo non reggevano: la V un tono più scura dello stesso gi (una
macchia e basta), la V che partiva dalla cintura, e quella che partiva dall'osso `spine_02` — che sembra
il petto e invece sta a 1,03 m, cioè alla pancia: era lunga **45 cm**. Ancorata alla linea delle spalle
(1,379 m) è lunga **16 cm**, e il petto comincia davvero lì. I vertici bassi del collo stanno dentro la V
e vanno trattati come il torace, se no restano del colore del gi e fanno due macchie sulla gola.

Il gi dei due attori si **sceglie dal viewer**, un menu per attore, e la scelta resta nel browser. I
colori stanno in `GI_COLORI` (`src/pixel/palette.js`) e sono quelli della palette: si sceglie fra quelli,
non una tinta nuova. Un colore fuori palette verrebbe riportato al più vicino dal pass pixelart, quindi
si finirebbe per guardare altro. Di partenza: **tori in blu, uke in bianco** (`GI_ATTORI`); fino al
28/12/2026 era il contrario, e la pagina di presentazione raccontava già questa versione — delle due
descrizioni una era sbagliata da mesi e nessuno se ne accorgeva, perché niente le confrontava.

I riferimenti geometrici (altezza della cintura, punto del petto, direzione del davanti) si prendono
**una volta sola**, nella posa di riposo. `_colorize` viene richiamata quando si cambia colore, cioè a
corpo già in posa, e un osso letto in quel momento darebbe un'altezza qualunque: è successo, e il
controllo della scollatura l'ha preso cinque minuti dopo essere stato scritto — 115 vertici finiti sulla
schiena di tori e la scollatura di uke sparita del tutto.

## Mani

`web/src/rig/handposes.js` è la libreria delle pose: `open`, `tegatana`, `katana` (presa sulla tsuka:
mignolo e anulare chiudono di più, il pollice blocca dal lato opposto), `hold` (gomito), `fist`.
Gli angoli sono per articolazione e si possono ritoccare per tecnica:

```json
"hand": { "r": { "state": "katana", "on": ["uke", "rWrist", [0, 1, 0]], "fingers": { "index": [40, 55, 35] } } }
```

`on` = arto afferrato e lato su cui appoggia il palmo (qui: da sopra). In compilazione il braccio viene
portato con IK a far appoggiare il palmo; nel viewer la mano resta sull'arto anche tra due keyframe e
le dita si chiudono finché toccano l'arto.

## Movimenti base: lavorare con un soggetto solo

Una spec puo' avere **un attore solo** (`actors: ['tori']`): nel viewer compare un corpo e l'altro resta
nascosto, nell'editor si corregge come una tecnica a due. Serve per i movimenti base, che si fanno da
soli, e per costruire una posizione una volta e riusarla.

I cinque tai sabaki finora coperti ci sono gia', generati da `web/scripts/authoring/tai-sabaki.mjs`
(`npm run build:poses` per compilarli): **Tenkan, Kaiten, Tenshin, Irimi-tenkan, Ushiro-tenkan**. Dal
dicembre c'e' anche **Irimi** da solo, che sono i primi due keyframe dell'irimi-tenkan — gli stessi numeri,
non una copia rifatta a occhio (un test lo verifica). Non e' una voce del programma d'esame del dojo, e la
tassonomia la genera `tools/build_taxonomy.py` dal `criteria.txt` del dojo, non noi: quindi l'irimi compare
nel viewer fra le **varianti** e non fra i movimenti. Serve come pezzo da innestare nelle tecniche.

Dal 29 dicembre c'e' anche la prima **caduta**: `ushiro-ukemi` da seduto, generata da
`web/scripts/authoring/ukemi.mjs`. E' una voce del programma (5° kyu, con `mae-ukemi` che manca ancora), ed
e' il primo gradino di una progressione che sale per altezza di partenza: da seduto, accosciato, in
ginocchio, in piedi, proiettato. Da seduto e' l'unico gradino che non chiede nessuno dei pezzi mancanti —
niente volo, niente battuta dell'avambraccio, niente rotolamento sopra la spalla — e per contro e' anche
l'unica parte del programma che si potrebbe **riprendere da soli**, senza partner e senza due corpi che si
coprono a vicenda. Dettagli e limiti: "La caduta (ukemi)" qui sotto.

Isolarlo lo ha messo alla prova, e un difetto e' saltato fuori: l'entrata avanza di **51,4 cm** con il
piede dietro dichiarato piantato, ma la gamba e' lunga 85,6 cm e all'arrivo anca-caviglia misura 85,5 — al
limite — quindi il solutore **alza la caviglia a 20,2 cm** invece dei 7,1 di quando si sta in piedi. Il
difetto e' dell'irimi-tenkan e c'era da sempre. Vedi `refs/problemi_e_soluzioni.md`, sezione 14.

Il controllo che mancava ora c'e', e ha detto che l'irimi non era un caso isolato: **cinque spec su otto**
dichiarano almeno un piede piantato che finisce per aria, e la peggiore non e' l'irimi ma il **tenshin**,
che al kf2 chiede il piede destro a terra a 83 cm dal bacino e se lo ritrova a **15,7 cm**. L'avviso dice
sintomo e causa insieme, perche' il sintomo da solo non dice cosa fare:

    piede tenshin kf2 tori.r: dichiarato a 0.0 cm da terra, la caviglia finisce a 15.7 cm.
    Il bacino chiede 106.8 cm fra anca e caviglia destro, la gamba ne ha 85.6:
    o il passo e' troppo lungo, o il piede scivola e va dichiarato

Le due uscite sono davvero due, e la scelta e' dell'istruttore, non del codice: accorciare il passo, oppure
ammettere che il piede scivola e dichiararlo (la spec ha gia' `slide`, usato nell'uscita dell'ikkyo). La
soglia dell'avviso e' **nostra**, 1 cm, scelta nel vuoto fra gli scarti misurati (0,8 cm il piu' grande dei
trascurabili, 1,5 cm il piu' piccolo dei veri). Sezione 16.

Ogni movimento e' una tabella di passi — quale piede si muove, dove arriva, di quanto gira il bacino —
con due primitive che evitano di indovinare dove finisce il corpo:

- `about: 'r' | 'l'` — il giro e' una **rotazione rigida attorno al piede piantato**, che e' quello che un
  tenkan fa. Conseguenza misurata sulle caviglie: una rotazione rigida lascia davanti **lo stesso piede**,
  perche' la guardia gira tutta insieme al corpo. Scritto a mano con uno spostamento indovinato del
  bacino, invece, le gambe si incrociavano (misurato: caviglie a −31 cm sul lato).
- `place: { foot, ruolo }` — il bacino si ricava **dal piede fermo**, in modo che quel piede risulti
  davanti o dietro. Serve quando il movimento e' definito da come finisce ("il destro passa dietro, quindi
  davanti resta il sinistro"), come in ushiro-tenkan.

**Sono bozze, e la pedana non viene ne' da un video ne' da una lezione**: e' quella che conosco io,
scritta per essere corretta in mezzo minuto. Da rivedere con l'istruttore. Dove le scuole divergono di
piu': kaiten e ushiro-tenkan (qui il primo e' il giro attorno al piede dietro, il secondo il passo
indietro del destro; diverse scuole chiamano kaiten il secondo).

Verificato sulle pose compilate: bacino 0° → 180° (45° per tenshin), nessuna gamba incrociata, nessuna
compenetrazione, nessun polso fuori portata; il piede davanti resta il destro in tutti tranne
ushiro-tenkan, dove passa al sinistro come dichiarato.

### Riusarli in una tecnica a due

Nell'editor, sezione **"importa una posa su &lt;attore&gt;"**: si sceglie il file (i movimenti base sono
marcati "solo"), il keyframe, e si importa sull'attore selezionato in due modi.

- **"qui dov'è"**: la posa viene portata dove l'attore si trova adesso — stesso punto e stesso verso del
  bacino, il resto ruotato e traslato di conseguenza (`rotation` + `move` in `mirror.js`). E' il modo
  normale: dai a uke la pedana del tenkan senza spostarlo dal suo posto.
- **"com'era"**: la posa nel punto del tatami in cui stava nel suo file.

L'import **sostituisce** la posa dell'attore (i campi che aveva e la posa nuova no vanno a null) e
rinomina gli attori citati negli appoggi, cosi' una mano appoggiata non finisce appoggiata a se stessa.

## Il programma d'esame, tutto

Dal dicembre la tassonomia copre il programma **intero del dojo, dal 6° kyu al 4° dan**: 10 gradi, 52
combinazioni, 14 attacchi, 14 tecniche, 9 movimenti base, più 20 voci con le armi o di pratica libera.
Prima si fermava al 4° kyu con 10 combinazioni, e la restrizione stava in una riga sola di
`tools/build_taxonomy.py` (`SCOPE`, commentata «gradi inclusi nel prototipo»): il `criteria.txt` del dojo
conteneva già tutto il resto.

Nel viewer si sceglie il **livello** e si ottiene l'elenco delle sue tecniche. L'attacco ha una voce
**«tutti gli attacchi»**, che è il modo di vedere tutto un livello in un colpo solo: prima bisognava
passare gli attacchi a uno a uno per sapere cosa c'era dentro. Il grado ha la voce «tutti i gradi».

| grado | tecniche | | grado | tecniche |
|---|---|---|---|---|
| 6° kyu | 2 | | 1° kyu | 15 |
| 5° kyu | 5 | | 1° dan | 4 |
| 4° kyu | 3 | | 2° dan | 5 |
| 3° kyu | 7 | | 3° dan | 0 (solo armi e pratica libera) |
| 2° kyu | 11 | | 4° dan | 0 (idem) |

### Le voci che non sono una tecnica fra due persone

Armi (`buki-waza`), pratica libera (`jiyu-waza`) e difesa da coltello (`tanto-dori`) stanno **in elenco**,
sotto il tipo «Armi e pratica libera», e sono sempre marcate «non disponibile». Il perché: il viewer mostra
il programma d'esame, e un programma a cui mancano le voci che non sappiamo animare non è il programma, è
quello che sappiamo fare.

Di ciascuna si mostra il **contenuto come sta nel file del dojo**, dicendo che è testo riportato e non
interpretato. Non è pigrizia: le righe delle armi mescolano l'arma (`JO`, `KEN`), il nome della forma
(`TSUKI GOHON`, `SUBURI`) e i singoli movimenti, su più righe e con i trattini usati in tre modi diversi.
Spezzarle in voci strutturate darebbe un elenco plausibile e sbagliato — e qui un elenco sbagliato sul
programma d'esame è peggio di nessun elenco.

L'editor non si apre su queste voci: `practice` non è un tipo di spec (`schema.js`: `combo`, `move`,
`attack`), quindi offrire «crea la spec» finirebbe in un rifiuto del server a cose fatte.

### Che cosa dice una voce senza animazione

Sono **89 voci su 95**: quasi tutto quello che si può scegliere, perché il catalogo è il programma d'esame
intero e le animazioni costruite sono sei. Finché la riga diceva «Animazione non ancora disponibile (verrà
prodotta nel Task 8)» non diceva niente di utile a nessuna delle tre situazioni, e rimandava a un task che
non esiste in nessun documento. Ora:

- **una tecnica non ancora costruita** dice da dove viene la voce (il programma del dojo) e che dall'editor
  se ne può creare la spec;
- **un attacco** dice che non si anima da solo, perché è una parte delle tecniche che lo usano: è in catalogo
  per filtrarle, non perché manchi qualcosa;
- **una voce con le armi** non dice niente, perché la scheda accanto lo spiega già col testo del programma.

`check:editor` verifica il testo dei tre casi, e in particolare che non compaia la parola «Task»: un rimando
a un pezzo di piano interno invecchia da solo. Sezione 18 di `refs/problemi_e_soluzioni.md`.

Due voci restano fuori anche dall'elenco, in `skipped` con la ragione scritta: `REISHIKI` (norme di
comportamento) e `TEORIA` (prova orale del 4° dan). Non sono movimenti in nessun senso.

### Allargare ancora, o riallineare al dojo

Il programma è un **documento di registrazione**: lo genera `tools/build_taxonomy.py` dal `criteria.txt`
del dojo, non lo scriviamo noi. Quando il dojo lo cambia, si rigenera (`--criteria ../my-dojo/criteria.txt`)
e `warn_if_stale` avvisa se la copia in `data/source/` è invecchiata.

Quello che rende sicuro allargare è che il parser **rifiuta ad alta voce**: `lookup` solleva `ParseError`
su qualunque nome non conosca, invece di indovinarlo o saltarlo. Allarghi, lanci, leggi che cosa non sa,
lo nomini nelle tabelle (`TECHNIQUES`, `ATTACKS`), rilanci. Un giro per lacuna, e non ci si ritrova con un
programma a cui mancano voci senza accorgersene. Arrivare dal 4° kyu al 4° dan è costato 5 nomi di tecnica,
5 di attacco e tre forme di sezione nuove (la terza posizione `hanmi-handachi`, `SUWARI-WAZA` con attacco e
tecnica nella stessa voce, e le sezioni non modellabili).

**Creare una voce che nel programma non c'è** non si fa dall'editor, e non è una svista: scriverebbe in
`taxonomy.json`, che la prima rigenerazione cancellerebbe — lo stesso rapporto che c'è fra una spec generata
e le sue correzioni. La via è quella usata per l'irimi: una spec con il suo id, che compare fra le
**varianti**. Se l'id segue la convenzione del generatore (`posizione.attacco.tecnica`), il giorno che la
voce entra nel programma la trova già fatta, senza spostare niente.

## Editor manuale delle pose (dal browser)

`npx vite` e poi il bottone **Editor pose** nella riga delle opzioni del viewer, che porta alla **porta**
`edit.html` tenendo tecnica e istante che si stanno guardando; `?edit=1` continua a funzionare. Si apre un
pannello a destra per correggere le pose **guardandole**, invece di indovinare numeri in un generatore. Serve
il server di authoring, perché il browser da solo non scrive in `data/` (`web/scripts/authoring-server.mjs`).

### Due porte: pubblica in sola lettura, editor su autorizzazione

- `index.html` è il viewer: **pubblico e in sola lettura**. Le pose stanno nel bundle, quindi funziona senza
  nessuna API. Se l'API c'è, le pose compilate dopo il build prendono il posto di quelle del bundle
  (`refreshAnimation`): dopo "Compila" la correzione si vede **senza ricaricare la pagina**.
- `edit.html` è la porta dell'editor: una pagina di tre righe il cui unico lavoro è **farsi autenticare** e
  poi passare la mano al viewer con `edit=1`. Non è una seconda copia del viewer, che divergerebbe.
  Su Cloudflare ci va davanti Access: chi passa prende il cookie, e da lì le chiamate a `/api/authoring/*`
  (protette anche loro) arrivano a destinazione.
- Dove non c'è dove salvare — versione statica senza Function, oppure Access che non ti fa passare — l'editor
  **non si apre e lo dice**: il viewer resta in sola lettura. Verificato in `npm run check:editor`
  bloccando l'API con il browser.
- **"Compila" gira nel browser**, non sul server: compilare l'ikkyo costa **44 s di CPU** (misurati sul sito
  costruito, `POST /build` → 42085 ms e 43905 ms), e una Function non li ha. L'anteprima dell'editor le pose
  ce le ha già in mano, quindi le manda fatte con `PUT /api/authoring/poses` (**99 ms**) e la Function le
  valida e le scrive su R2; `POST /build` risponde **410** in tutti e due i server. Il prezzo è dichiarato in
  fondo al log del pannello: lì non compaiono più gli avvisi geometrici (portata, prese, piedi piantati,
  gambe incrociate, tatami, compenetrazioni), che restano in `npm run build:poses`.
- Le due metà devono rispondere **la stessa forma**, non solo gli stessi indirizzi: `list` tornava il *numero*
  dei keyframe dalla Function e il loro *elenco* dal server di sviluppo, e l'editor moriva su `.map` a ogni
  disegno del pannello — Salva e Compila non partivano nemmeno, in silenzio, per due giorni. Ora `draw()` è
  dentro un `try/catch` (una vista rotta mostra l'errore invece di spegnere i bottoni) e c'è
  `npm run check:pubblicato`, che gira i controlli sul sito **costruito**.

Che cosa modifica: la **spec di authoring**, non i giunti compilati. Siccome le spec sono generate da
`scripts/authoring/*.mjs`, le correzioni non vanno dentro quel file (sparirebbero alla prima
rigenerazione): finiscono in `data/authoring/<tipo>/<id>.edits.json`, che `npm run build:poses` applica
sopra la spec appena letta (`src/rig/edits.js`). Dentro ci stanno solo i rami toccati:

```json
{ "patch": { "turn-end": { "tori": { "hand": { "r": { "on": ["uke", "rWrist", [0, 1, 0], 5, "edge"] } } } } },
  "insert": [ { "t": 2.15, "id": "nuovo-1", "label": "la mano si mette di taglio", "tori": { }, "uke": { } } ],
  "remove": [] }
```

La chiave di un keyframe e' il suo `id` (`start`, `grab`, `turn-end`, ...), o `@<t>` se non ne ha. Se il
generatore cambia quel keyframe sotto la correzione, la correzione **non** viene applicata a un altro:
`build:poses` la segnala come orfana ed esce con errore.

Nel pannello:

- **dov'e'**: una **fascia orizzontale sotto la scena**, alta quanto si decide trascinandone il bordo
  (doppio clic sul bordo: torna ai 280 px di partenza; la misura scelta resta nel browser). **Salva,
  Compila, Annulla e Verifica regole stanno sulla riga del titolo**, dove c'era posto vuoto, e quello che
  resta — keyframe, tempo, etichetta, `+ kf` / `− kf`, Azzera, Copia avanti, la scelta dell'attore — ci sta
  in **una riga sola** (31 px, misurati: prima erano 59, cioe' due). Sotto, i campi, che scorrono **a
  colonne**: cosi' i quattro cursori di un piede stanno accanto agli altri invece che in fila in una
  colonna stretta. La **scheda della tecnica** e' nella colonna a lato della scena, con la fase in corso e
  i passaggi: in editing non sparisce piu'. Il pannello
  e' una riga della griglia della pagina, non una finestra sopra la scena, quindi la scena si restringe da
  se' e non c'e' una seconda misura da tenere in pari a mano (prima erano due volte «400 px» in due punti
  del CSS, e il canvas copriva quello che aveva sotto appena una delle due sbagliava).
- **righe del viewer**: due, non tre. I tasti di vista e lo zoom stanno con i selettori delle tecniche (la
  vista e' una scelta su quello che si sta guardando), gli interruttori — pixelart, risoluzione, linee di
  contatto, scheda — con il trasporto, e la riga delle opzioni non esiste piu'.
- **si ripiega tutto quello che occupa spazio**, perche' ogni tanto serve guardare la scena e basta, e
  uscire dall'editor vorrebbe dire ricaricare la pagina e ricompilare 27 pose: il tasto `▾` nella testata
  riduce la fascia alla sola testata (37 px: la scena passa da 297 a 630 px), il bottone **Scheda** nelle
  opzioni del viewer chiude la colonna (la scena da 980 a 1280 px), e un **clic sul titolo** della tecnica
  ripiega la sola descrizione tenendo i passaggi — sono due cose con due usi, una da leggere e una da
  cliccare. Misure prese dai controlli, non a occhio. Ogni stato resta nel browser, come l'altezza della
  fascia: `localStorage`, non l'URL, perche' e' una preferenza di chi guarda e non una cosa da mandare a
  qualcuno in un link (nell'URL restano tecnica, istante e vista, che invece si condividono).

- **maniglie nella scena**: una pallina per bacino, **testa**, **spalle**, **ginocchia**, piedi (o
  ginocchio a terra), bersaglio dei polsi, verso del gomito, verso del palmo e lato dell'arto su cui
  appoggia la mano (`on`): quattordici per attore. **Ci sono sempre
  tutte**, anche dove la spec non ha ancora quel campo: la pallina parte da dov'e' il corpo adesso e la
  prima trascinata scrive il campo. Si prende con un clic — si vedono anche attraverso i corpi — oppure
  dal **tasto `◉` accanto al titolo del campo che governa**: pallina nella scena e numeri nel pannello
  sono la stessa cosa vista da due parti, e prima, con l'elenco delle maniglie staccato dai campi, per
  sapere quale pallina muovesse quali numeri bisognava provarle. Dove una maniglia ne governa due (quella
  del bacino scrive `root` e `hip`) il tasto sta sul primo; quelle il cui campo in quel keyframe non
  esiste ancora restano in fondo, elencate, perche' sono proprio quelle con cui il campo si scrive la
  prima volta. **Si trascina con il mouse** afferrando le frecce del gizmo: mentre si tira si aggiornano i numeri del
  pannello e la camera non orbita, e si ricompila quando si lascia (ricompilare a ogni pixel renderebbe
  il trascinamento a scatti). "Inquadra" porta la camera sulla maniglia scelta. Le direzioni hanno un
  filo che parte dalla loro ancora (spalla, polso, arto afferrato).

  Tre palline non possono fare tutto quello che un trascinamento suggerisce, e il nome lo dice:
  **spalla** scrive la torsione delle spalle rispetto al bacino, perche' il modello non ha la scapola e
  le spalle stanno in un punto fisso rispetto al busto (tirarla in su o in avanti non fa niente);
  **ginocchio** gira la gamba attorno alla linea anca-caviglia, perche' la sua posizione la decidono le
  lunghezze delle ossa (anca e caviglia restano dov'erano, verificato a 0,0 mm); **testa** sceglie dove
  guarda, non quanto e' lontana dal collo. Il ginocchio a terra non si crea da solo (cambierebbe il modo
  in cui la gamba e' costruita, inginocchiando l'attore per un trascinamento) e dove la mano appoggia su
  un arto senza un polso suo il palmo lo decide il solutore delle prese, quindi al suo posto c'e' la
  pallina del lato dell'arto, che li' e' il comando che funziona.
- **tasti rapidi**: `gomito giù` scrive la direzione preferita del gomito verso il basso (la regola
  numero uno di tori); `ruota palmo ±15° / ±30°` gira la mano attorno all'asse dell'avambraccio, cioe' la
  prono-supinazione, senza spostare il braccio; `gira piede ±15° / ±45°` ruota il piede sul posto (la
  caviglia resta dov'e', gira la punta); lo stato della mano (`open`, `tegatana`, `katana`, `hold`,
  `fist`) si cambia dal menu a tendina.
- **copia la posa sull'altro attore**: `ai-hanmi` lo mette davanti in guardia con lo stesso piede avanti
  (mezzo giro attorno al punto di mezzo fra i due bacini), `gyaku-hanmi` con il piede opposto
  (riflessione nel piano che li separa: destra e sinistra si scambiano, e con loro gli appoggi). La
  geometria sta in `src/editor/mirror.js`, funzione pura con i suoi test. Sostituisce la posa dell'altro,
  non la fonde, e gli appoggi cambiano attore (una mano appoggiata sul polso di uke, copiata su uke,
  appoggia su quello di tori: altrimenti l'attore si ritroverebbe appoggiato a se stesso).
- **cursori, non caselle**: ogni campo numerico (bacino, inclinazione, torsione, piedi, polsi, versi, e
  il tempo del keyframe) si corregge con **un cursore per componente**. Correggere una posa vuol dire
  cercare un valore guardando il corpo, non conoscerlo in anticipo, e un cursore quel valore lo fa
  trovare in un gesto solo. Tre cose che contano:
  - accanto al cursore c'e' il valore **vero della spec**, non la posizione del cursore. Le maniglie
    scrivono al millimetro e il passo del cursore e' il centimetro, quindi dove il piede sta a 0,325 m si
    continua a leggere 0,325 anche se il cursore puo' fermarsi solo su 0,32 — e la spec cambia **solo**
    quando si muove il cursore. Un valore fuori corsa lo dice (numero in arancione): il cursore sta a
    fondo, il numero resta quello giusto.
  - la **corsa** di ogni cursore e' ricavata dal corpo e dalla tecnica aperta (`uiRanges` in
    `src/editor/fields.js`): l'altezza del bacino arriva al bacino della posa neutra (tori: 0,926 m), il
    piede non si alza piu' della gamba (0,856 m), un polso arriva fino a spalla piu' braccio teso, e i
    punti sul tatami coprono l'estensione della tecnica allargata di un arto per lato. **Non sono limiti
    anatomici** — quelli stanno in `src/rig/limits.js`, hanno una fonte e li applica il builder — sono i
    limiti dell'interfaccia, e sono ricavati invece che fissati perche' un cursore con la corsa sbagliata
    taglierebbe in silenzio una posa valida.
  - **doppio clic su un cursore = azzeramento di quella componente**. Azzerare qui non vuol dire «metti
    zero»: la componente torna **a com'era nella spec generata**, cioe' annulla la correzione a mano senza
    cancellare il lavoro del generatore. Dove il generatore non aveva scritto niente torna al valore di
    riposo dichiarato nel builder (l'alzata del piede e' 0, il verso del piede segue il bacino); dove il
    riposo «non e' un numero» perche' lo decide il solutore — braccio rilassato, gomito, palmo, testa — il
    campo viene tolto, e il pannello lo scrive invece di far sparire tre numeri senza spiegazione. Un
    puntino accanto al nome della componente segna quelle corrette a mano, con dentro il valore a cui
    tornerebbero. Il primo dei due clic puo' aver gia' spostato il cursore: la sua voce di annullamento si
    fonde con l'azzeramento, cosi' un solo «Annulla» riporta al valore di partenza.

  Per tutto quello che non ha un cursore (`on`, `fingers`, `slide`) c'e' il **JSON dell'attore**.
- **step**: `+ keyframe` copia quello corrente a meta' strada verso il successivo, `− keyframe` lo
  toglie, e si cambiano tempo, etichetta e `minor`. Le frecce ← → scorrono i keyframe uno per uno,
  compresi i passaggi intermedi.
- **portare avanti una correzione**: "Copia correzioni al successivo" scrive gli stessi valori nel
  keyframe dopo e ci si sposta, per continuare da li'; accanto alla maniglia selezionata c'e' la
  versione ristretta, che porta avanti solo i campi di quella (la gamba, non tutto il resto). Copia i
  valori, non lo spostamento, e tempo ed etichetta del keyframe di destinazione restano i suoi. Premuto
  piu' volte, la correzione cammina di keyframe in keyframe: serve per un arto che non si muove
  (nell'uscita il piede resta piantato per otto keyframe intermedi). Il pannello elenca sempre i campi
  che viaggeranno.
- **controlli**: errori di schema, polsi che non arrivano al bersaglio, correzioni orfane, e a richiesta
  le regole delle fasi ("Verifica regole", campiona l'animazione intera). C'e' anche **quanto il palmo
  ottenuto si discosta da quello chiesto**, misurato sulle ossa del rig: il palmo della spec e' una
  preferenza che il solutore del braccio pesa insieme ai limiti di polso, gomito e spalla, e dove non ci
  sta la mano resta dov'e' (misurato sull'ikkyo: fino a 84 gradi). Senza quel numero si trascina la
  maniglia del palmo, la mano non si gira, e non si capisce perche'.
- **Salva** scrive il file delle correzioni; **Compila** compila *questa* voce e riscrive le sue pose, cioe'
  quello che il viewer legge, e ne mostra il log. Una voce sola, non tutte: e' quella che hai corretto, e
  ricompilarne nove mescolerebbe nel log avvisi che non c'entrano (`npm run build:poses` continua a farle
  tutte, perche' li' serve).

### Cominciare una voce che non esiste ancora

Le voci del programma d'esame senza spec (nel viewer: "non disponibile") si aprono lo stesso in editing:
il pannello offre **crea la spec**, a scelta **una persona** (un movimento che si fa da soli: tai sabaki,
ukemi) o **due persone** (una tecnica: tori e uke in guardia, uno di fronte all'altro a distanza di
ma-ai). Nasce con un keyframe in guardia — la stessa di `src/rig/stance.js` che usano i generatori,
richiamata **per nome** e non copiata (vedi sotto), cosi' una spec che nasce oggi eredita le correzioni che
la guardia riceve domani — ed e'
subito valida e compilabile: da li' si aggiungono gli step, si correggono le pose e si compila. Il server
non sovrascrive mai una spec che esiste gia' (risponde 409).

Senza questo l'editor sapeva solo correggere quello che un generatore aveva gia' prodotto.

### Pose base richiamate per nome: ereditare la guardia invece di ricopiarla

Un keyframe puo' dire **a quale posa base si appoggia**, invece di riscriverne i numeri:

```json
"tori": { "posa": "guardia-migi", "root": [0, -0.725], "yaw": 0 }
```

In compilazione il riferimento diventa i campi di quella posa (`POSE_BASE` in `src/rig/stance.js`), e
correggere la guardia li' dentro arriva a **tutti** i keyframe che la richiamano, senza rigenerare niente.
E' lo stesso meccanismo che `handposes.js` ha sempre avuto per le dita (`state: 'tegatana'`), portato alle
pose del corpo.

Le pose sono due, una per guardia, con il nome che hanno a voce: `guardia-migi` (destro avanti) e
`guardia-hidari` (sinistro avanti).

#### Com'è fatta la guardia canonica, e da dove vengono i numeri

Sta tutta in `POSE_BASE` / `guardActorSpec` (`src/rig/stance.js`), con accanto l'indicazione
dell'istruttore da cui viene:

- **mano davanti**: fra cintura e ombelico, a due palmi dal corpo, gomito piegato di 100-110° di angolo
  interno, cioè **`GUARD_FLEX = 75°` di flessione**. La distanza in avanti della mano **non è un numero
  scelto a occhio**: viene dalla piega del gomito, cioè la mano sta su una sfera attorno alla spalla di
  raggio `guardRadius(actor)`.
- **mano dietro**: davanti al centro (hara), a un palmo dal corpo.
- **gomiti in basso**: quello davanti sotto la mano (avambraccio dritto in avanti), quello dietro appena
  in fuori, mai verso il corpo.
- **piedi** (`POSTO`): piede dietro aperto di **45°, non 90** — a 90 la gamba dietro fa una torsione
  irreale, segnalato dall'istruttore dopo aver visto i 90 — e non troppo indietro.
- **ginocchia verso dove guarda il piede** (`kneeOverFoot`): la gamba ruota come *conseguenza* della
  rotazione del bacino. Con il ginocchio puntato di lato mentre il piede ruotava, la coscia risultava
  ruotata sul proprio asse di 100°, contro i 55 del massimo osservato (`refs/limiti.csv`, Roaas 1982).
- **mani aperte, non di taglio**: al ma-ai il polso di tori sta per essere afferrato. Da riguardare: la
  nota dell'istruttore trascritta nel generatore diceva «mano parallela al pavimento e di taglio».
- **per attore, non una volta sola**: tori e uke hanno corpi diversi (avambraccio 0,2507 contro 0,2490 m,
  spalla a 1,379 contro 1,365), quindi la stessa guardia dà numeri diversi per i due.

Questa definizione **era scritta due volte**: qui e dentro `scripts/authoring/ikkyo-omote.mjs`. Le due
copie erano già andate alla deriva — 3 campi su 8 uguali, e la guardia di `stance.js` dava **67,8°** di
flessione del gomito, che nessuno aveva scelto, perché fissava la posizione della mano e si teneva
l'angolo che ne usciva. Il commento lì ammetteva di avere messo le mani «avanti di 40 cm» per impedire al
solutore di infilare il gomito nel petto: una misura presa per schivare un difetto, non per dire come si
sta in guardia. Ora la definizione è una, è quella dell'ikkyo (la più fondata delle due), e i tre keyframe
in cui tori è in guardia la richiamano per nome. Quattro test in `stance.test.js` tengono insieme le due
cose, perché ridivergere è già successo.

Le regole, tutte verificate in `src/rig/stance.test.js`:

- **`root` e `yaw` restano sempre espliciti** e non vengono dalla posa base. La guardia dice com'e' fatta
  la figura, non dove si trova: il bacino sta in un punto preciso del tatami e quel punto lo decide il
  keyframe.
- **Quello che il keyframe scrive vince, campo per campo** — stessa regola delle correzioni manuali, con
  la stessa funzione (`deepMerge` di `edits.js`: una definizione sola di "cosa vince"). Muovere un cursore
  stacca **solo quel campo**; tutti gli altri continuano a seguire la posa base.
- **Doppio clic sul cursore lo riaggancia**: la correzione viene *cancellata*, non riscritta con lo stesso
  numero. Riscritta, il campo resterebbe staccato per sempre con il valore di oggi.
- **`null` e "cancellato" sono due cose diverse**: `null` vuol dire «questo campo non c'e'» e lo toglie
  anche alla posa base; cancellare la correzione vuol dire «non lo correggo piu'» e lo fa tornare a venire
  da dove veniva.
- **Un nome che non esiste e' un errore di compilazione**, non un riferimento ignorato: un refuso in `posa`
  darebbe la posa che il builder mette quando i campi non ci sono, e nessuno se ne accorgerebbe.

Nel pannello, sopra i campi, c'e' la riga **posa base** con il menu delle guardie, quanti campi stanno
ereditando, e il tasto **aggancia i campi uguali**, che toglie dal keyframe i campi che ripetono la posa
base perche' tornino a venire da lei.

Un limite dichiarato: su un keyframe **generato** il riferimento non cambia niente, perche' il generatore
scrive tutti i campi e i campi scritti vincono. Le correzioni sanno solo aggiungere e sovrascrivere, non
togliere: un campo scritto dal generatore si toglie nel generatore. Il riferimento morde dove il keyframe
sta per intero nelle correzioni — una spec creata dall'editor (`blankSpec` nasce cosi') o un keyframe
aggiunto a mano — e il pannello lo dice invece di far finta di aver fatto qualcosa.

#### Che cosa eredita oggi, e che cosa no

| | eredita | nota |
|---|---|---|
| spec create dall'editor (`blankSpec`) | **sì** | nascono col riferimento |
| keyframe aggiunti a mano | **sì** | stanno per intero nelle correzioni |
| ikkyo, tori ai keyframe 0, 1 e 2 | **sì** | il generatore emette `posa: 'guardia-migi'` |
| i 5 tai sabaki | **sì**, braccia e piedi | importano `guardia()` e `POSTO` da `stance.js` |
| ikkyo, uke al keyframe 0 | **no** | al ma-ai uke sta più largo e col busto più chiuso (`twist -8`): non è la guardia canonica, e cambiarlo cambierebbe l'attacco |
| i 5 tai sabaki, le ginocchia | **no** | le costruiscono dal bacino, non dal piede: va deciso movimento per movimento, non solo in guardia |

Il passaggio dell'ikkyo al riferimento è stato verificato in modo stretto: la spec perde **226 righe** e ne
guadagna 7, e l'animazione compilata è **identica byte per byte** — stesse 14 violazioni di prima, nessuna
nuova. Sui tai sabaki invece la geometria cambia davvero, ed è il punto: il gomito passa da 67,8° a 74,5°,
le caviglie si spostano di 3,6-5,0 cm e i polsi di 6,6-7,1 cm, sempre senza violazioni nuove.

Dettagli che contano:

- Quello che si vede e' la spec **ricompilata nel browser** con lo stesso `compileAnimation` di
  `build:poses`, e il player e' fermo esattamente sul keyframe scelto (`seekKeyframe`): non e'
  un'anteprima approssimata. Siccome una posa costa circa 0,12 s (IK, prese, limiti) e la tecnica intera
  cinque secondi, si ricompila un keyframe alla volta a partire da quello corretto, restituendo il
  controllo al browser fra uno e l'altro (`compileKeyframes`, in `builder.js`). Il pannello dice quante
  pose mancano.
- **Compila** scrive anche con le violazioni: altrimenti la correzione appena fatta non arriverebbe mai al
  viewer e si continuerebbe a vedere la versione vecchia senza capire perche'. Le violazioni restano scritte
  nel log. (Dalla riga di comando lo stesso comportamento si chiede con `--force`.)
- In editing la pixelart resta spenta: con il pass pixelart il canvas e' l'ingrandimento intero di un
  render target piu' piccolo, e il punto cliccato non corrisponderebbe piu' alla pallina.
- Dopo una compilazione il viewer si rifà mandare le pose e la correzione si vede **senza ricaricare**.
  Vite continua a non guardare `data/poses` (ricaricherebbe la pagina in mezzo al lavoro): a rimettere in
  pari il viewer è `refreshAnimation`, non un ricaricamento.
- Non si modificano da qui: fasi, regole e invarianti (stanno nel generatore, sono dichiarazioni sulla
  tecnica, non posizioni) e le tracce senza spec (`.solved`, `.cleanup`).
- Cambiare tecnica dal menu con correzioni non salvate le salva da se' (non cambia quello che si vede: al
  viewer arrivano solo con "Compila"); chiudere la pagina fa chiedere conferma al browser.

`npm run check:editor` verifica in Chromium headless tutto il giro — entra dal bottone, carica la spec,
corregge un campo, prende una maniglia con il puntatore, trascina, aggiunge e toglie uno step, salva,
compila e controlla che la correzione sia nel file che legge il viewer — e rimette i file com'erano.

### Riportare in git quello che si corregge dal sito

Correggendo dal sito pubblicato, i file finiscono su R2, non in git: `git` continua a vedere la versione
vecchia. A riportarli indietro è `npm run export:r2` (dalla cartella `web/`, `-- --secco` per vedere prima
che cosa porterebbe via senza scrivere niente):

| su R2 | in git |
|---|---|
| `authoring/<tipo>/<id>.edits.json` | `data/authoring/<tipo>/<id>.edits.json` |
| `authoring/<tipo>/<id>.spec.json` | `data/authoring/<tipo>/<id>.spec.json` |
| `poses/<tipo>/<id>.json` | `data/poses/<tipo>/<id>.json` |

Lo script legge `GET /api/export`, che sta **fuori** da `api/authoring/*` ed è di **sola lettura e aperta**:
non serve nessuna credenziale di Cloudflare perché da lì esce solo quello che sarebbe pubblico comunque (i
prefissi `authoring/` e `poses/`, mai la traccia di diagnostica), e qualunque scrittura prende 405. I file
arrivano **byte per byte** e si scrivono dove hanno già un nome in `data/`; una chiave che non si sa dove
mettere viene elencata e lasciata dov'è, invece di indovinare. Porta via tutto quello che è **salvato** su
R2 — non le modifiche aperte nel pannello, non le pose se non si è premuto "Compila" — e sovrascrive i file
locali che differiscono. **Non committa**: il commit lo fa chi guarda il diff. Non c'è un bottone che lo
faccia dall'editor, e la ragione è che servirebbe un token GitHub con permesso di scrittura sul repository
tenuto come secret su Pages: è una decisione da prendere, non da dare per scontata.

## Fasi e regole della tecnica

Sopra i keyframe, la spec ha un blocco `phases` (`web/src/rig/phases.js`): intervalli di tempo che iniziano e
finiscono su un keyframe, con intenzione, **livello di evidenza** (`evidence`, vedi sotto) e regole che il
movimento compilato deve rispettare. `npm run build:poses` **rifiuta** (non scrive il file) una tecnica che le
viola:

| regola | significato |
|---|---|
| `contact` | un contatto fra due corpi: chi tocca cosa, in che **stato**, e a che distanza. Vedi "Stati di contatto" qui sotto |
| `elbowBend` | "braccio di gesso": la piega del gomito resta tra `minDeg` (facoltativo) e `maxDeg` (0 = braccio teso) in ogni fotogramma della fase. Nel kihon: la piega della guardia (75° di flessione, cioè 100-110° di angolo interno) ±10° mentre la mano si libera |
| `planted` | il piede non trasla oltre 3 cm (ruotare è lecito) |
| `pelvisShift` | spostamento orizzontale del bacino inizio → fine, `min` / `max` in metri |
| `footTurn` | il piede ruota nel mondo di almeno `minDeg` |
| `limbRoll` | il braccio ruota attorno al proprio asse (direzione del gomito) di almeno `minDeg` |
| `noPenetration` | nessuna parte del corpo dentro un'altra (stesso attore o tra attori) oltre 2 cm, **né dentro il tatami**, ogni 0,02 s; vedi sotto |
| `after` | ordine: la fase indicata deve essere finita (es. l'irimi dopo il taglio) |

### Livello di evidenza: da dove viene quello che si vede

Ogni fase dichiara `evidence: { level, note }`: il livello dice **quanto è attestato** quello che la fase
mostra, la nota dice quale fonte (o che cosa manca). Prima i livelli erano tre (`observed` | `inferred` |
`authored`) con la fonte in testo libero, e mancavano proprio i due che servono di più.

| livello | significato |
|---|---|
| `source_explicit` | una fonte lo dice esplicitamente: istruttore o testo, citato in `note` |
| `source_derived` | astrazione prudente da un principio di una fonte (il principio è suo, i numeri no) |
| `video_observed` | misurato sul video di kihon del dojo |
| `authored_demo` | **inventato** per far stare in piedi la scena: nessuna fonte, e va detto |
| `needs_reference` | dichiarato ma **non ancora ricostruibile**: manca la fonte per una cinematica fedele |

Una fase ha un livello solo, e dev'essere quello dell'anello più debole: se la sequenza viene dalle fonti ma i
tempi dal video e qualche soglia è una nostra stima, il livello è `source_derived`. La `note` è obbligatoria
tranne che per `authored_demo`, dove la risposta è già nel livello. Il vocabolario viene dalla specifica UISP
(`refs/`), con i nomi adattati: non abbiamo un manuale unico, abbiamo l'istruttore, dei testi e un video.

Nell'ikkyo: `attacco` è `video_observed`; `uscita`, `giro`, `taglio` e `irimi` sono `source_derived`; `caduta`
e `osae` sono `needs_reference`, perché il passaggio del peso di uke a terra non è modellato e il contatto fra
i polsi si rompe. Il viewer scrive la fase in corso sotto i comandi, con il livello accanto: `needs_reference`
e `authored_demo` sono in arancione, così chi guarda sa quando non sta guardando una fonte.

### La caduta (ukemi): che cosa è verificabile e che cosa no

La specifica UISP propone una sequenza unica per tutte le cadute, da riusare in ogni proiezione:
`stable → balance_lost → protective_shape → ground_contact → energy_dissipation → recovery`. È la struttura
giusta — la fase `caduta` dell'ikkyo oggi non dice **come** il peso di uke passa a terra — ma delle sei tappe
una sola si verifica davvero. Meglio scriverlo che fingere sei controlli:

| tappa | stato oggi |
|---|---|
| `ground_contact` | **verificata**: `contact` con `state: ground_contact`, altezza del giunto non oltre `max` |
| `stable`, `balance_lost` | **misurate, non verificabili**: `balanceMargin` in `phases.js` e `node scripts/audit-balance.mjs` danno la distanza fra la verticale del bacino e la base d'appoggio, ma la base è l'involucro dei **giunti** che toccano terra e lo scheletro non ha il calcagno: una guardia corretta risulta fuori di 5 cm. Serve la sagoma del piede ricavata dal rig, come si è fatto per gli assi della mano |
| `protective_shape` | **non misurabile**: schiena arrotondata, mento raccolto, braccio che accompagna non sono ricavabili dalle posizioni dei giunti |
| `energy_dissipation` | **non misurabile** come tale: `jointSpeed` limita la velocità di un giunto, ma chiamarla dissipazione sarebbe rietichettare un controllo che esiste già |
| `recovery` | nell'ikkyo non c'è: la tecnica finisce in immobilizzazione |

Il bacino **non è il baricentro** (per il baricentro servirebbero le masse dei segmenti, che non abbiamo) e
nel codice si chiama bacino. I sottotipi del catalogo (`rolled`, `breakfall`, `cushioned`, `buffered` per
mae/yoko/ushiro ukemi) restano nomi: `needs_reference` finché non c'è una reference.

#### `pelvisTilt`: senza, una caduta non si può nemmeno scrivere

Il bacino nasceva dal solo yaw, quindi girava e basta: con `lean` si coricava il **busto** sopra un bacino
che restava orizzontale. Misurato allora, con il busto a 90° dalla verticale il dislivello fra le due anche
era ancora **0,0 cm in ogni posa**, e le braccia lasciate libere finivano **42,9 cm sotto il tatami** (pendono
per gravità, e con il corpo orizzontale la gravità punta nel pavimento). Ora `pelvisTilt: [avanti, lato]`
inclina la terna del bacino, e anche, busto e polo del ginocchio la seguono; `lean` resta relativo al bacino,
così una spec senza il campo compila identica (verificato sui 18 giunti e con `build:poses --check`).

Da sapere per chi scrive una caduta, perché è controintuitivo: il **pitch lascia le anche alla stessa quota**,
dato che ruota attorno all'asse laterale, che è l'asse di rotazione stesso — ed è anatomicamente giusto. Il
dislivello lo dà il **roll**: 10,9 cm con 30°. Quindi mae e ushiro ukemi vogliono il pitch, yoko ukemi il roll.

Due cose non sono codice ma disciplina di authoring, e si pagano subito: le **braccia** vanno scritte sempre
(lasciate libere finiscono nel pavimento), e braccia e testa vanno date **relative al corpo**, non al mondo —
dandole nel mondo restano puntate dove guarda il tatami mentre il corpo rotola, e nel primo tentativo
sembravano protese in avanti a spingere.

#### Quello che manca ancora, misurato

| pezzo | perché serve | dove si vede |
|---|---|---|
| colonna articolata | il rotolamento **è** la schiena che si arrotonda, e fra bacino e collo c'è un giunto solo: il tronco resta un'asse. È il tetto dell'animazione, e nessuna correzione di posa lo aggira | `ushiro-ukemi`, t=0,7-1,0 |
| contatto per superfici | oggi si può dire «il punto `spine` sta a 10,5 cm da terra», non «la schiena appoggia». Senza, la battuta dell'avambraccio non è dichiarabile | tutte le cadute battute |
| masse vere | le inerzie dell'URDF sono segnaposto (`mass=1`, inerzia 0,01 uguale per ogni link, `solver/make-urdf.mjs`): nessuno dei due motori può simulare una fase di volo | ogni caduta dall'alto |
| `relaxLeg` in caduta | ricostruisce la gamba fra due keyframe col modello «il piede gira attorno alla verticale», vero in piedi e **non** in una gamba in aria: sposta la punta fino a 21,6 cm. Da rivedere quando la caduta si fa sul serio | sezione 17 di `problemi_e_soluzioni.md` |
| sagoma del piede | serve all'equilibrio, cioè alle tappe `stable` e `balance_lost` | già nei prossimi passi |


Quello che il pavimento ha fatto emergere subito: **nessuno guardava il tatami**. `noPenetration` confronta i
corpi fra loro, non il corpo col suolo. Misurandolo (`floorDips`): nella caduta dell'ikkyo le ginocchia di uke
passano **11,9 cm sotto il pavimento** a t=4,9, le punte dei piedi 6,4 cm, e nei perni di quattro tai sabaki su
cinque la punta sprofonda di 1,8 cm. Ora `build:poses` lo scrive come avviso per ogni attore, e dove una fase
dichiara `noPenetration` è una violazione come le altre.

I due numeri però **non sono la stessa cosa**, e misurarli fotogramma per fotogramma lo ha mostrato. Le
ginocchia di uke a 11,9 cm sono nei keyframe: sono pose sbagliate. L'1,8 cm della punta nei tai sabaki no:
succedeva **solo fra due keyframe**, sempre a metà segmento, e nei keyframe la punta sta 0,8 cm *sopra* il
tatami. Era l'interpolazione. I giunti si interpolano fra due posizioni e poi si rimettono a lunghezza
d'osso; quando un osso ruota, la retta fra le due posizioni taglia l'arco e il riallungamento spinge il
giunto in basso. Scomposto sulla gamba che perna nel tenkan: l'anca sta ferma, il **ginocchio** perde 1,5
cm, la caviglia eredita 1,6, la punta arriva a 2,6.

Ora la gamba, fra due keyframe, si **ricostruisce** invece di raddrizzarsi: è lo stesso trattamento che le
braccia hanno già (`solveArm` dentro `sample`), applicato alle gambe. La caviglia va dove la porta
l'interpolazione delle posizioni, il ginocchio si risolve con l'IK a due ossa, la punta si ricava dalla
caviglia con la direzione **ruotata attorno alla verticale** — non con uno slerp, che seguendo un cerchio
massimo piega verso il basso e lasciava 2-3 mm. Nei cinque tai sabaki e nell'irimi **non c'è più niente sotto
il tatami**; nei due ikkyo il peggiore passa da −6,7 a −1,1 cm e da −4,9 a −0,7. I keyframe restano quelli
scritti (scarto massimo 1,5 mm) perché la correzione svanisce agli estremi del segmento, e le ossa restano
esatte (0,000 mm). Dal bacino in su non cambia niente (zero esatto), le braccia si spostano di 0,3-4,2 mm.
Il limite, dichiarato: «il piede gira attorno alla verticale» è vero per chi sta in piedi e gira, non per una
gamba in aria durante una caduta, dove la punta di uke si sposta fino a 22 cm — senza compenetrazioni nuove,
ma senza nemmeno la certezza che la nuova posizione sia quella giusta. Sezione 17.

### Stati di contatto

Un contatto non è solo una distanza: ha uno stato, e lo stato cambia nel tempo. Che uke molli la presa quando
la mano di tori si mette di taglio (regola 14 dell'istruttore) prima era **implicito** nei keyframe — si vedeva
solo leggendo lo stato della mano posa per posa — e quindi non lo verificava niente. Il vocabolario viene dalla
specifica UISP (`refs/`); qui ogni stato è un controllo:

| stato | che cosa verifica |
|---|---|
| `approaching` | i due giunti si avvicinano e la presa non c'è ancora: la distanza a fine fase è minore che a inizio fase, e nei keyframe interni `by` non tiene ancora (la fase si **chiude** sul contatto, quindi il keyframe di chiusura può già averlo) |
| `engaged` | contatto mantenuto: la distanza resta entro `min`/`max` per tutta la fase e, se c'è `by`, quella mano tocca in ogni keyframe l'estremo che non è il suo polso. Con `grip: true` le dita avvolgono; con `mode` `edge` (di taglio, bordo del mignolo) o `flat` (di palmo) la mano è **appoggiata** senza afferrare. Senza `by` misura solo la distanza: è il musubi fra i polsi, che non dipende da chi tiene chi. È lo stato per difetto |
| `released` | `by` non tiene più in nessun keyframe della fase. La distanza, se dichiarata, vale lo stesso: mollare la presa non vuol dire staccarsi |
| `sliding` | riconosciuto ma **non verificabile oggi**: il punto di appoggio è un giunto con un nome, non una posizione che scorre lungo l'arto. Dichiararlo è un errore, non un controllo muto |
| `ground_contact` | il giunto `a` resta a terra: altezza non oltre `max` (default 5 cm). Senza `b` |

Una fase dichiara una voce per contatto. Due voci sulla stessa coppia sono normali quando le mani in gioco sono
due: nel taglio uke ha mollato (`released`, `by: uke.r`) e insieme la destra di tori appoggia di taglio sullo
stesso polso (`engaged`, `by: tori.r`, `mode: edge`). Il giunto **tenuto** non si scrive: è l'estremo che non è
il polso della mano che tiene, così `a` e `b` restano la coppia geometrica, sempre nello stesso ordine.

Valgono sempre, anche senza fasi: nessuna presa reciproca (due mani che si afferrano a vicenda) e, con
`invariants.noGrip` (es. `["tori.r"]`), quella mano non afferra mai. Nell'ikkyo kihon la destra di tori non afferra:
si libera dalla presa di uke ruotando bacino e polso e si appoggia sul polso di uke, di taglio fino al taglio e
di palmo dopo (`on: [attore, giunto, lato, peso, 'edge' | 'flat']` in `hand`, vedi `grip.js`).

Dalla presa in poi i due polsi non si staccano mai (musubi): lo verifica `contact` sulla distanza tra
`tori.rWrist` e `uke.rWrist`, che resta tra 5 e 13 cm (fino al taglio, con la mano di uke o la mano di tori di
taglio in mezzo) e fino a 16 cm dall'irimi, dove la mano di tori sta di palmo e di traverso sul polso. Serve a
sorvegliare i fotogrammi tra un keyframe e l'altro: il player riappoggia il palmo solo dove la presa è
dichiarata, quindi è nei passaggi di consegne (uke molla, tori appoggia) che il contatto si rompeva. Quel
passaggio di consegne adesso è dichiarato: `released` per la mano di uke e `engaged` per quella di tori, nella
stessa fase e sulla stessa coppia di polsi.

Le braccia di tori non escono lateralmente dalla sagoma tra le spalle (`withinShoulders`, margine 3 cm sulla metà
della larghezza delle spalle): per portare il braccio di uke a destra ruota il bacino sull'asse verticale, e il
piede interno (il sinistro, dietro) fa un quarto di giro sul posto, con la gamba leggermente piegata che gira
tutta insieme. Senza questa regola il braccio usciva fino a 27 cm oltre la spalla.
Nei generatori: `phase('taglio', [t0, t1], { ... })` (vedi `ikkyo-omote.mjs`). I controlli hanno test che li
mettono alla prova modificando il movimento (`src/rig/phases.test.js`, richiede `npm run build:poses`).

Limiti: le regole controllano posizioni di giunti, non la geometria fine. Per esempio "tori afferra il polso
e non la mano" è garantito solo dal fatto che le prese ammesse sono polso e gomito, non da una misura sulla
mano. Le soglie (3 cm, 35°, 100°, 0,3 m) sono scelte nostre, non misurate sul video.

## Compenetrazioni

`src/rig/collision.js` approssima ogni parte del corpo con una capsula (segmento tra due giunti + raggio):
braccio, avambraccio, mano, coscia, gamba, testa e busto (due capsule affiancate per addome e petto, perché è
più largo che profondo). I raggi sono misurati sulla mesh MPFB di tori e uke (`scripts/measure-body-radii.mjs`,
75esimo percentile della distanza dei vertici dall'osso) e tarati sulla posa neutra, dove braccia e mani
toccano appena busto e cosce senza entrarci. Si controllano:

- tra attori: tutte le parti, tranne la mano che ha un contatto dichiarato (presa o appoggio) su quell'attore;
- nello stesso attore: braccio (metà verso il gomito), avambraccio e mano contro busto, testa, gambe e l'altro braccio.

Sotto 2 cm di sovrapposizione non conta (stoffa e tessuti). Il solutore del braccio (`solveArm`) sceglie il gomito
evitando il proprio corpo. L'altro attore no: provato, dove la posa non lascia spazio ribaltava il braccio.
`npm run build:poses` riassume le compenetrazioni di ogni animazione (avviso) e rifiuta quelle che ne hanno in una
fase con la regola `noPenetration` (nel kihon: dall'attacco al rilascio). Dettaglio fotogramma per fotogramma:
`node scripts/audit-collisions.mjs [anim]`.

Limiti: la mano è una capsula lungo l'avambraccio (le dita non sono modellate), il busto non ha spalle e glutei
precisi, i piedi non sono controllati.

## Gradi di libertà: la tabella

`src/rig/dof.js` elenca i gradi di libertà, perché i 18 giunti del formato sono **posizioni**, non angoli, e i DOF
esistevano solo dentro le funzioni di misura. Due strati, da non confondere:

- **Coordinate**, `poseToCoords` / `coordsToPose`: parametrizzazione completa e invertibile di tutto ciò che il
  formato può esprimere, cioè 37 numeri (3 di traslazione del bacino e 2 per ciascuno dei 17 ossi: 18×3 − 17
  lunghezze). Il giro posa → coordinate → posa è esatto, a meno dell'errore numerico: serve a provare che la
  parametrizzazione non perde nulla, non a dare angoli clinici.
- **Angoli clinici**, `clinicalDof`: flessione del gomito, torsione dell'omero, anca, ginocchio, caviglia, busto,
  collo. Sono derivati dalla posa e i limiti sono **importati** da `arm.js` e `limits.js`, non ricopiati: un test
  verifica che i valori coincidano con quelli usati dalle regole delle fasi e dall'audit.

Ogni voce dichiara catena, riferimento, zero, segno, limite con provenienza, dove è controllata, e soprattutto
**se è osservabile**: dai giunti (25 voci), solo con la direzione del palmo (2: la prono-supinazione), solo sulle
ossa del rig renderizzato (4: flessione e deviazione del polso), non rappresentata (5: scapola, torsione della
testa, inversione della caviglia). Il criterio è geometrico: un osso senza figli è un segmento, quindi la rotazione
attorno al suo asse non sposta nessun giunto; la torsione dell'omero e la rotazione dell'anca invece si leggono,
perché gomito e ginocchio ruotano con esse.

```bash
npm run audit:dof     # andata e ritorno della parametrizzazione e copertura della tabella
```

Approssimazioni dichiarate, non conversioni: niente scapola, quindi movimento del complesso della spalla e
gleno-omerale non sono distinguibili; un solo giunto fra bacino e collo, quindi lombare e toracico non separabili;
dita fuori dal formato. Collisioni, dinamica e sicurezza clinica restano **non valutate**.

### Perché non usiamo un modello biomeccanico esterno

SKEL/BSM (24 giunti, 46 parametri di posa) è stato valutato e **scartato per licenza**: il suo uso è consentito solo
per ricerca, didattica o progetti artistici non commerciali, vieta l'inclusione in un prodotto o servizio
commerciale e qualsiasi ridistribuzione, e scaricarne i pesi richiede account su `skel.is.tue.mpg.de` e
`smpl.is.tue.mpg.de`. Nessun asset è stato scaricato. Da notare, per il futuro: i `pose_limits` dentro SKEL sono
prior di modello incompleti (solo una parte dei DOF, un intervallo invertito, prono-supinazione asimmetrica fra i
lati), non ROM validati; e il repository non contiene nessun `.osim`. Anche `opensim-org/opensim-models`, da cui
vengono i range in `refs/limiti_modelli.csv`, non dichiara una licenza.

## Limiti articolari: cosa si controlla e con quale fonte

`npm run audit:joints` controlla, fotogramma per fotogramma, i gradi di libertà che i giunti permettono di ricavare:

| Parte | Controllo | Fonte dei valori | Esito |
|---|---|---|---|
| Braccio (gomito, omero, polso, pronosupinazione) | `ARM_LIMITS` in `arm.js` | **stime nostre**, senza fonte primaria | errore |
| Gamba (anca flessione/abduzione, ginocchio, caviglia) | `limits.js` | massimi osservati in Roaas & Andersson 1982 (passivi, uomini 30–40 anni), `refs/limiti.csv` | **avviso**, non errore |
| Gamba, **nei keyframe**: anca (flessione, abduzione, rotazione) e ginocchio | `limits.js`, dentro `build:poses` | come sopra | **avviso in compilazione** |
| Rotazione dell'anca | `limits.js` (`hipRot`), come le altre tre voci della gamba | massimi osservati in Roaas & Andersson 1982 | **avviso** |
| Inversione della caviglia, colonna, collo, dita | **nessuno** | non ricavabili dalle sole posizioni (torsioni) o senza fonte | non controllato |

Dal 29 dicembre le tre voci dell'anca e il ginocchio si guardano anche **in compilazione**, sui soli keyframe
(`build:poses`, avviso): prima stavano solo in `audit:joints`, che è un comando a parte, e una posa scritta a
mano poteva essere pubblicata con un'articolazione fuori scala senza che niente lo dicesse. È successo con la
prima caduta. Appena acceso ha trovato **4 avvisi**, tutti nella caduta dell'ikkyo: il peggiore è l'anca destra
di uke a **-179°** contro un massimo di -35 (keyframe 18), cioè una gamba rivoltata.

Anche la **caviglia** è controllata, dopo un giro a vuoto che vale la pena raccontare. Avendo visto 23 avvisi,
quasi tutti suoi, l'avevo esclusa dando per scontato che il suo zero (l'angolo tibia-piede della posa di
riposo, 65°) non reggesse il confronto con le soglie, che partono dallo zero clinico. La prova su cui mi ero
basato era però costruita male: avevo messo il bacino a 86 cm su un corpo che a riposo lo ha a 92, quindi la
gamba era piegata e la tibia inclinata in avanti di 23°, e con la tibia inclinata un piede orizzontale **è**
davvero in dorsiflessione. Rifatta la verifica sulle pose vere: la guardia canonica segna -5° e +20°, e i sette
movimenti base stanno dentro in **tutte le 62 misure**. I 23 avvisi erano legittimi e venivano dall'ikkyo (13
caviglie fuori su 108) e dalla sua variante (6 su 60), cioè dalla caduta di uke, dove i piedi sono messi male
davvero. Una decisione presa su una diagnosi non riprodotta, che è il difetto della regola 3 di `AGENTS.md`.

Le soglie delle gambe sono massimi di un campione piccolo e solo maschile: superarli non prova che la posa sia
impossibile, ma che è fuori da tutto ciò che il campione ha mostrato. Un test verifica che la tabella nel codice
coincida con il CSV. Gli angoli sono definiti in `limits.js` (zero e segni documentati lì).
Le fonti raccolte e le loro lacune sono in `refs/` (vedi `refs/README.md` e `refs/lacune.md`).

## Comandi

Node è in `~/.local/node`, Blender in `~/.local/blender` (aggiungere `~/.local/node/bin` al PATH).

```bash
# Tassonomia
python3 tools/build_taxonomy.py          # rigenera data/taxonomy.json dalla copia in data/source/
# Per riallinearla al dojo (e poi ricopiare i due file in data/source/ e committarli):
python3 tools/build_taxonomy.py --criteria ../my-dojo/criteria.txt \
                                --glossary ../my-dojo/docs/glossario_aikido.json
python3 tools/validate.py [--strict]     # validazione + i due conteggi di copertura (catalogo / animazioni)
# `validate.py` elenca per nome le voci SENZA glossario (oggi 13 su 37: morote-dori, chudan-tsuki,
# nikkyo, irimi-tenkan, ...). Si aggiungono nel glossario del DOJO e si rigenera: inventarle qui
# vorrebbe dire scrivere a nome dell'istruttore, e alla prima rigenerazione sparirebbero comunque.
python3 -m unittest discover -s tools

# Corpi (solo se si cambiano i fisici)
~/.local/blender/blender -b --python tools/blender/make_humans.py -- web/public/models
(cd web && node scripts/extract-bodies.mjs)

# Web (dalla cartella web/)
npm install
npx vite                                 # viewer in sviluppo
npm test                                 # unit test (scheletro, schema, prese, mani, player, palette)
node scripts/authoring/ikkyo-omote.mjs   # rigenera la spec di ikkyo omote
node scripts/authoring/tai-sabaki.mjs   # rigenera le spec dei cinque tai sabaki (un attore solo)
npm run build:poses                      # compila le spec (avvisa su portata, prese, piedi piantati, gambe incrociate, tatami)
npm run build:poses -- --check           # non scrive: dice se data/poses e' allineato alle spec
npm run build:poses -- --force           # scrive anche con violazioni (il codice di uscita resta 1)
npm run check:pixel                      # verifica palette + snapshot con Chromium headless
npm run check:editor                     # verifica l'editor manuale delle pose (?edit=1) in Chromium headless
npm run check:pubblicato                 # verifica il sito COSTRUITO (dist + Function) con wrangler e un browser vero
npm run export:r2 [-- --secco]           # riporta in data/ le correzioni salvate dall'editor sul sito pubblicato
npm run shots:site                       # rifa' le immagini della pagina di presentazione (docs/img)
node scripts/sheet.mjs out.png "&pixel=0" 3 [1]   # foglio con tutti i keyframe (1 = solo principali)
node scripts/closeup.mjs out.png 0 uke r 7       # primo piano di una mano da 4 angolazioni (DIRS=mano: macro)
npm run audit:joints                     # limiti articolari e continuita' sul rig vero, fotogramma per fotogramma
node scripts/audit-collisions.mjs [anim]  # compenetrazioni tra parti del corpo (capsule), fotogramma per fotogramma
node scripts/audit-balance.mjs [anim] [passo]  # verticale del bacino rispetto alla base d'appoggio (misura, non regola)
node scripts/probe-grip.mjs 0 uke r       # misura una presa: dita e pollice attorno all'arto
node scripts/shot.mjs out.png 1100 760 "" "?t=2.3&zoom=hands&z=6&ui=0"   # screenshot
```

```bash
# Risolutore di traiettoria (dalla radice del progetto, vedi solver/README.md)
solver/.venv/bin/python solver/fit_trajectory.py   # la traiettoria come problema unico
solver/.venv/bin/python solver/export_dense.py     # la traccia densa, per il viewer
```

Parametri URL del viewer: `anim`, `t`, `fig` (64/80/96), `pixel=0`, `view` (iso, front, side, top),
`zoom=hands`, `z` (ingrandimento), `ui=0` (solo la scena), `edit=1` (editor manuale delle pose).

## Pagina di presentazione

`docs/` e' la pagina pubblicata con GitHub Pages: <https://theyoungapprentice.github.io/aikido-pixel/>.
E' **solo presentazione**: racconto del progetto, immagini del viewer e dell'editor, e il bottone che porta
all'applicazione vera su Cloudflare Pages (<https://aikido-pixel.pages.dev/>). Non contiene piu' una copia
compilata del viewer: `docs/app/` e' stato tolto il 26/12/2026, perche' era ferma al suo ultimo build e
nessuno se ne accorgeva — e li' l'editor non poteva funzionare comunque, non avendo nessuna API davanti. Al
suo posto resta solo una paginetta che rimanda a Cloudflare, per non lasciare morto un indirizzo che qualcuno
puo' avere nei preferiti.

```bash
(cd web && npm run shots:site)   # rifa' le immagini di docs/img
```

Le immagini le genera il browser (`web/scripts/site-shots.mjs`), non sono montaggi: ogni scatto dichiara
che cosa mostra e con quali parametri dell'URL, e l'immagine di apertura viene ritagliata attorno ai
corpi calcolando il riquadro dai giunti proiettati, perche' zoomare la camera toglierebbe la grana dei
pixel. Se l'app cambia, le immagini si rifanno da li' invece di ritoccarle.

## Licenze

Il dettaglio completo, file per file, sta in [`LICENSES.md`](LICENSES.md). In breve:

| cosa | licenza |
|---|---|
| codice (`web/`, `tools/`, `solver/`) | MIT, vedi [`LICENSE`](LICENSE) |
| dati e documentazione prodotti qui (`data/`, `README.md`, `refs/*.md`) | CC BY 4.0 |
| programma d'esame e glossario (`data/source/`) | materiale del dojo Musubi |
| corpi 3D (`web/public/models/*.glb`) | MakeHuman/MPFB2, asset CC0 |
| misure da articoli (`refs/*.csv`) | dati fattuali, con la citazione riga per riga |

- Blender e MPFB (GPL) sono strumenti usati per generare i corpi, non inclusi nell'app.
- Riferimento consultato: disegno "Aikido ikkyo omote ura" (Wikimedia Commons, CC BY-SA 3.0), solo come
  riferimento, **non riprodotto**.
- Tempi e altezze della tecnica vengono da un video di kihon del dojo, **non incluso nel repository, non
  ridistribuito e che non identifica nessuno**: serve a dire da dove vengono i numeri. L'obiettivo e'
  arrivare a non dipenderne.
- Le animazioni sono **bozze**, con gli errori dichiarati qui e in `refs/problemi_e_soluzioni.md`: non
  sono materiale didattico verificato.

## Stato

- Task 1–4 completati; corpo e mani rifatti su modello riggato (MPFB) dopo la revisione dell'istruttore.
- **Copertura**, due conteggi separati (`python3 tools/validate.py`): 89 voci del programma d'esame
  (**dal 6° kyu al 4° dan**) trascritte nel catalogo, 7 su 61 animabili hanno un file di pose, 0 riviste
  dall'istruttore. Un catalogo pieno non è un repertorio animato, e un file di pose non è un movimento
  corretto.
- Cinque movimenti base (tai sabaki del 6° kyu) a soggetto singolo, bozze da rivedere: vedi "Movimenti base".
- **La prima caduta**: `ushiro-ukemi` da seduto (5° kyu, 9 keyframe, 4 fasi), con `pelvisTilt` aggiunto al
  builder perché senza, il bacino non si inclinava e una caduta non era scrivibile. È `authored_demo`, cioè
  **inventata**: nessuna fonte, né video né lezione. Per una tecnica una bozza insegna male, per una caduta
  può far male a chi la imita, quindi va rivista con l'istruttore prima di essere mostrata come esempio.
  Guardandola: il tronco resta un'asse (un giunto solo fra bacino e collo), la testa non legge il mento
  raccolto. Vedi "La caduta (ukemi)".
- **I limiti articolari si guardano in compilazione** (`build:poses`, avviso), non solo in `audit:joints`, che
  è un comando a parte: una posa scritta a mano poteva essere pubblicata con un'articolazione fuori scala e
  nessuno lo diceva. Acceso, ha trovato **23 avvisi**, tutti nella caduta dell'ikkyo e nella sua variante: anca
  destra di uke a **-179°** contro un massimo di -35 (keyframe 18), **13 caviglie fuori su 108** (peggiore 74°)
  e una rotazione d'anca a 83°. L'ultimo terzo della tecnica era già dichiarato disallineato in
  `refs/problemi_e_soluzioni.md`, ma senza misure: adesso le stampa ogni compilazione.
- **Il piede ha una direzione** (`toe` nel builder): prima aveva la sola imbardata e un dislivello verticale
  fisso, quindi la punta restava puntata dove guardava mentre la gamba si alzava (misurato: direzione identica
  in tutti e 9 i keyframe dell'ukemi). Serve alla gamba in aria; dove il piede appoggia il comportamento di
  prima era giusto e resta.
- **`hipRot` era controllata e la tabella diceva di no.** Misurata prima di scegliere: la soglia non grida
  sulle pose normali (guardia 7° e 44°, sette movimenti base dentro in 62 misure su 62), quindi il limite
  resta e la tabella è stata corretta. Ora `limit` e `check` puntano alla costante che il controllo usa.
- **La pagina pubblicata dice quale commit sta servendo** (`ⓘ <commit>` in fondo alla fascia, link a GitHub).
  Il numero c'era già nel bundle ma viveva solo nelle chiamate all'API: se una modifica non si vede, ora il
  confronto con l'ultimo commit dice subito se guardare il log del deploy invece del codice. Due controlli in
  `check:pubblicato` (da 11 a 13).
- Una tecnica, in due varianti: `tachi.katate-dori-ai-hanmi.ikkyo` (omote, kihon: 27 keyframe, di cui 9
  principali, con fasi e regole) e `...ikkyo.resistenza` (ancora senza fasi). **Bozze** secondo le indicazioni
  dell'istruttore, da rivedere.
- **Risolutore di traiettoria** (`solver/`, Drake): la fase di raccolta (1,69–2,72 s) e' risolta come un
  unico problema vincolato invece che un fotogramma per volta. Il salto massimo di un angolo fra due
  fotogrammi scende da 64 gradi (1928 gradi/s) a 9, e il palmo – che prima andava dove capitava, 99 gradi
  medi fuori dal richiesto – sta entro 15 gradi, con la prono-supinazione a fondo corsa in 16 fotogrammi su
  31 (da li' in poi si muove il braccio, come da regola 13 dell'istruttore). Nessuna regola delle fasi
  violata. La traccia densa sta in `data/poses/combo/tachi.katate-dori-ai-hanmi.ikkyo.solved.json`.
  Vedi `solver/README.md`.
- **Editor manuale delle pose** (Task 5): bottone "Editor pose" nel viewer (o `?edit=1`), maniglie
  trascinabili e correzioni salvate a parte dalla spec generata. `npm run check:editor`: 145 controlli in
  Chromium headless, tutti verdi.
- **Pubblicazione su Cloudflare Pages**: viewer pubblico in sola lettura, editor dietro Cloudflare Access,
  correzioni e pose su R2 (oppure, senza Zero Trust, una parola d'ordine in `EDIT_TOKEN`). La Function sta in
  `web/functions/api/authoring/`, con le stesse rotte del server
  di sviluppo e la verifica del token di Access davanti a chi scrive. Istruzioni: `docs/deploy.md`.
- **Salvare e compilare dal sito pubblicato: funziona** (26/12/2026). Per due giorni non funzionava e taceva:
  la Function rispondeva `keyframes` come *numero* dove il server di sviluppo risponde l'*elenco*, l'editor
  faceva `.map` su quel campo a ogni disegno del pannello e moriva prima di arrivare alla prima riga di
  "Salva". Trovato riproducendo il sito **costruito** (`wrangler pages dev dist`) con un browser vero. Da qui:
  `draw()` protetto, "Compila" spostato nel browser (44 s di CPU non ce li ha nessuna Function; `PUT
  .../poses` ci mette 99 ms), e `npm run check:pubblicato`, che guarda la metà che nessun controllo guardava.
- **Da R2 a git**: `npm run export:r2` riporta in `data/` quello che si corregge dal sito, in sola lettura e
  senza credenziali di Cloudflare. Già usato: la prima correzione fatta dal sito (il piede sinistro di tori in
  guardia, keyframe `start` e `@0.31`) è in git, commit `2074c3c`.
- **Una sola copia pubblicata**: la copia statica del viewer in `docs/app` è stata tolta (resta solo un
  rimando). GitHub Pages serve solo la pagina di presentazione e il suo bottone porta a
  <https://aikido-pixel.pages.dev/>; quella copia era ferma al suo ultimo build e dava per vivo del codice
  vecchio.
- `npm test`: **204 test su 208 passano**. I 4 rossi sono in `src/rig/phases.test.js`, ognuno preceduto da un
  commento `ROSSO ATTESO` che dice su quale domanda è fermo: tre aspettano una risposta dell'istruttore (il
  braccio che si alza nell'uscita, il piede interno che nel giro ruota o no, i 30 gradi di rotazione del gomito
  di uke), il quarto è il test di chiusura della tecnica e diventa verde quando spariscono le 14 violazioni.
  Erano sei: due erano guasti del test — una piega del gomito che nel taglio la tecnica dichiara apposta
  diversa, e un keyframe `t=2,54` sparito con la temporizzazione — e ora i keyframe si ricavano dalle fasi
  invece che per tempo. Vedi `refs/problemi_e_soluzioni.md` sezione 4.
- Prossimo: la **mano di taglio** con l'editor, appena arrivano due risposte dall'istruttore (dove finisce il
  palmo nel ventaglio di ~90°, e se al punto 5 il polso di tori sta sopra quello di uke — oggi sta 2,6-3,0 cm
  sotto); orientamento della mano come **vincolo** del risolutore e non preferenza (oggi scarta fino a 84-92°);
  la sagoma del piede ricavata dal rig (serve per l'equilibrio, vedi "La caduta"); i giunti che sprofondano nel
  tatami **nei keyframe** della caduta (ginocchia di uke a 11,8 cm a t=4,9: quelli restano pose da rifare, non
  interpolazione); i **cinque passi dichiarati piantati** che il nuovo controllo ha trovato (il peggiore è il
  `tenshin`, 15,7 cm: va deciso con l'istruttore se il passo è più corto o se il piede scivola); il modello del
  piede fra due keyframe **durante la caduta**, dove «gira attorno alla verticale» non vale (misurato: sposta
  la punta fino a 21,6 cm, e ora che una caduta esiste il punto è vivo); **l'ultimo terzo dell'ikkyo**, che gli
  avvisi articolari hanno quantificato (anca di uke a -179°, 13 caviglie fuori su 108: sono pose da rifare, non
  imprecisioni); i quattro difetti visibili dell'ukemi elencati in "La caduta", da correggere nell'editor
  guardandoli; poi il resto della tecnica; Task 6 (spike di estrazione pose da video).
