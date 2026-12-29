# Problemi trovati, misurati e risolti nel builder a keyframe

Documento di **riciclo**: raccoglie quello che il builder attuale (compilazione per fotogramma, `web/src/rig/`
e `web/scripts/authoring/`) ha fatto emergere sulla tecnica e sul modello del corpo. Serve a non riscoprire
le stesse cose in una eventuale riscrittura: ogni voce dice *come si manifestava*, *la misura*, *la causa* e
*come si traduce in un vincolo* se il movimento viene risolto come traiettoria invece che fotogramma per
fotogramma.

La descrizione della tecnica e le regole dell'istruttore stanno in `ikkyo_descrizioni.md` (sezione E): quello
e' il capitolato e vale per qualunque implementazione. Le soglie articolari con le fonti stanno in
`limiti.csv`, `limiti_osim_estratti.csv`, `spalla_braccio/`. Le fonti consultate, con lo stato di lettura di
ciascuna, in `registro_fonti.csv`.

## 1. Difetti di CONTINUITA' (il fotogramma e' corretto, il passaggio no)

Classe di difetti che un solutore per fotogramma non puo' escludere per costruzione, perche' `sample(t)` e'
senza stato: ricalcola ogni fotogramma da zero. Sono stati tutti trovati misurando le derivate.

| difetto | misura | causa | vincolo equivalente |
|---|---|---|---|
| palmo che gira attorno all'avambraccio | **3652 gradi/s** (170 gradi in 0,08 s) | la mano passa da "libera" (direzione lungo il proprio avambraccio) ad "appoggiata" (direzione lungo l'arto dell'altro) in un segmento di 0,09 s | velocita' di prono-supinazione limitata (`handTwistRate`, 360 gradi/s) || mano che si teletrasporta | **7,4 m/s** (34 cm in 40 ms) | la presa veniva dichiarata in un keyframe in cui la mano era ancora a 54 cm dal punto di presa | velocita' di un giunto limitata (`jointSpeed`, 2,5 m/s) |
| gomito che si ribalta | punta del gomito da 1,07 a 1,36 m in 0,09 s, omero 56 gradi in un fotogramma | con il braccio ripiegato il gomito ha molta liberta' di ruotare attorno all'asse: il costo di continuita' non bastava | divieto di ribaltamento oltre 40 gradi rispetto al fotogramma precedente (`solveArm`) |
| gamba che si avvita | da 0 a **100 gradi** di rotazione d'anca in 0,12 s | il "polo" del ginocchio cambiava di colpo al confine fra due fasi | rotazione assiale della gamba limitata in valore e in velocita' (`legRotation`) |
| bacino a scatti | velocita' fra 22 e 73 gradi/s **con il periodo dei keyframe** | lo smoothstep era applicato DENTRO ogni segmento: ogni keyframe era un arresto | addolcimento sui tratti fra keyframe maggiori (`easedTime`), piu' `turnRate` con un minimo |
| mano che "riprende" senza motivo | mano che si apre e gira, 7 cm di sollevamento | il verso della presa lungo l'arto veniva ricalcolato dal viewer e usciva opposto a quello scelto in compilazione | il verso e' un dato salvato dal build (`gripSign`), non ricavato di nuovo |

**Lezione per la riscrittura.** Questi sei difetti sono lo stesso difetto: lo stato al tempo *t* non sa nulla
dello stato a *t-dt*. Le regole aggiunte li *verificano* (e bloccano il build) ma non li *impediscono*: la
prevenzione richiede o un passaggio sequenziale con memoria, o la traiettoria intera come unico problema.

**Esito (dicembre, `solver/fit_trajectory.py`).** La traiettoria intera li impedisce per costruzione, e il
passaggio sequenziale no. Misurato sulla fase di raccolta (1,69-2,72 s, 30 Hz, due attori):

| | per fotogramma, con warm start | traiettoria intera |
|---|---|---|
| salto massimo di un angolo fra due fotogrammi | 64,3 gradi (**1928 gradi/s**) | 12,0 gradi (360 gradi/s, il tetto imposto) |
| rotazione del bacino di tori | fino a **513 gradi/s** | 14-110 gradi/s (tetto 110) |
| scarto medio dai bersagli | 3,8 cm | 3,8 cm |
| regole delle fasi violate | 6 | nessuna |

Il warm start dal fotogramma precedente non basta perche' non e' un vincolo: suggerisce da dove partire, non
dove si puo' arrivare. Nella traiettoria intera la continuita' e' una disuguaglianza fra nodi vicini, quindi
la velocita' eccessiva non e' una soluzione peggiore, e' una soluzione **non ammessa**. L'aderenza non ne
soffre: resta 3,8 cm. Dettaglio, provenienza dei limiti e tabella completa in `../solver/README.md`.

**Il palmo (regola 13, fondo corsa della prono-supinazione).** Con il bersaglio sull'orientamento della mano
il difetto si chiude e l'accoppiamento previsto dall'istruttore compare da se', senza modellarlo:

| | senza bersaglio sul palmo | con bersaglio |
|---|---|---|
| palmo della destra di tori, scarto dal richiesto | **99 gradi medi, 153 peggiore** | 15 medi, 32 peggiore |
| palmo di tori.l / uke.r | 48 / 60 medi | 4,0 / 5,7 medi |
| prono-supinazione della destra di tori | ferma a **0 gradi**, mai usata | 127,8-180, **16 fotogrammi su 31 a fondo corsa** |
| aderenza alle posizioni | 3,8 cm | 4,3 cm |

**La causa vera, trovata dopo** (2026-12-18). Per giorni il palmo ha continuato a ruotare in modi impossibili
nonostante i vincoli, e il motivo non erano i vincoli ma il **modello**. L'asse della prono-supinazione era
scritto a mano come `z`, mentre l'avambraccio a riposo non e' verticale: **disallineamento di 61,3 gradi in
ogni posa**, compresa quella di riposo. Cioe' `forearm_pron` non ha mai fatto ruotare il palmo *attorno
all'avambraccio*, ma attorno a un asse obliquo. In piu' la capsula della mano era scritta come `[0,0,-L]`,
quindi la mano era storta rispetto al proprio avambraccio e ne' l'aim ne' la normale del palmo coincidevano
con un asse del link. Nessun costo e nessun vincolo sul palmo poteva funzionare: si riferivano a direzioni
che sul modello non erano quelle.

Corretto ricavando tutto dalla geometria (asse della pronazione lungo l'avambraccio, mano in linea con
l'avambraccio, assi del polso perpendicolari). Gli assi della mano sono ora **esportati** in `handAxes` dentro
`<attore>.jointmap.json`, e il risolutore li legge invece di tenerli scritti a mano.

| | assi assunti | assi ricavati |
|---|---|---|
| disallineamento asse pronazione / avambraccio | **61,3 gradi** | **0,0** |
| test della regola 13 (palmo in giu', pollice interno) | non riproducibile | **prono-supinazione 180**, il fondo corsa |
| palmo destro di tori, scarto dal bersaglio | 39 medi, **148 peggiore** | **6,0 medi, 11,4 peggiore** |
| aim destro di tori | 26 medi, 51 peggiore | **5,7 medi, 12,0 peggiore** |

A 2,09 s - il fotogramma segnalato dall'istruttore - il palmo e' a 4,7 gradi dal bersaglio e la
prono-supinazione sta a 172, e scende con continuita' fino a 126 nei fotogrammi successivi: la mano *supina*
mentre scorre sul polso, cioe' il pollice ruota verso l'alto, l'unico verso che la regola 13 consente dal
fondo corsa. Nessun salto e nessuna rotazione verso l'esterno.

Resta aperto, nuovo: la prono-supinazione della destra di **uke** sta a -5 (il fondo corsa opposto) in 31
fotogrammi su 31, con il palmo a 27 gradi medi dal bersaglio. La presa di uke sul polso di tori chiede piu'
supinazione di quanta il modello ne conceda.

Due cose imparate, utili a chiunque rifaccia questo pezzo:
- l'asse del palmo nel modello non si deduce dalle posizioni dei giunti (le torsioni non le spostano): va
  ancorato a una posa riconoscibile. Il test di accettazione della regola 13 (braccio avanti, palmo parallelo
  al pavimento, pollice all'interno -> prono-supinazione 175-180) lo decide in un colpo solo; sul nostro
  modello da' **180** con la normale del palmo a -X del link della mano;
- il costo dell'orientamento `c*(1-cos(theta))` ha gradiente **nullo** a 180 gradi: se il palmo parte
  capovolto il risolutore non sa da che parte girare e si ferma a 68 gradi di errore. I tre angoli del polso
  vanno messi prima per enumerazione (`warm_start_wrists`, 1 secondo per 93 mani).

## 2. Difetti di VINCOLO NON IMPOSTO (il modello permetteva pose impossibili)

| difetto | misura | stato |
|---|---|---|
| angoli del polso mai verificati nel build | deviazione a **75 gradi** su un massimo di 20 | risolto: `handorient.js` ricava l'orientamento della mano dalla posa (verificato contro le ossa del rig, scarto max 13 gradi) e `wristLimits` lo verifica |
| limiti verificati solo su tori | il braccio manipolato e' quello di **uke**, cioe' proprio dove i limiti contano | risolto: `jointLimits` esteso a entrambi |
| rotazione d'anca dichiarata "non misurabile" | 97-100 gradi su un massimo osservato di 55 | risolto: si misura dalla cerniera del ginocchio, che e' cio' che il rig usa per orientare la coscia |
| limiti del gomito/spalla come costo, non come esclusione | il solutore preferiva il contatto del palmo a un polso nei limiti: flessione 102 su un massimo di 70 | risolto: le pose fuori dai limiti vengono scartate (`JOINT_TOLERANCE`) |
| limiti indipendenti per angolo | `humeralTwist` in [-95, 90] **a prescindere** dalla direzione dell'omero | **aperto**: in una spalla vera il range di rotazione assiale dipende dall'elevazione. Formalismo noto: reach cone sferico (Baerlocher & Boulic 2001) o superfici implicite nello spazio dei quaternioni (Herda 2005), vedi `registro_fonti.csv` |
| convenzioni di misura fatte in casa | per `humeralTwist` e `shoulderBack` non sappiamo allineare lo zero ai dati pubblicati (`spalla_braccio/lacune.md`) | **aperto**: lo standard esiste (ISB, Wu et al. 2002/2005) |

## 3. Difetti di GEOMETRIA DELLA TECNICA (il corpo era possibile, la tecnica sbagliata)

Questi sono il contenuto tecnico vero e proprio: valgono per qualunque implementazione.

- **L'hara di partenza era girato di 30 gradi** rispetto alla linea verso uke (e uke di 25 dall'altra parte).
  Conseguenza: la rotazione del bacino, che deve andare «da dritto a circa 50 gradi», attraversava la linea
  invece di partirci, ed era poco visibile. Con l'hara dritto la rotazione porta da se' la mano sinistra
  sopra il gomito di uke: distanza mano-gomito da **49 a 10 cm senza che la mano lo vada a cercare**.
- **Il braccio di uke si accartocciava**: spalla-polso da 40 a **21 cm** su 52, gomito flesso fino a 132
  gradi, punta del gomito **16 cm sopra il polso** — il contrario di quanto dicono le fonti. Causa: la mano
  di tori veniva messa dove stava comoda a tori, senza che l'estensione del braccio di uke fosse un vincolo.
  La posizione della mano di tori va **scelta** imponendo insieme: braccio di uke esteso, mano dentro la
  finestra delle spalle, continuita' fra keyframe, avambracci in linea (musubi), appoggio possibile per il
  polso. Con questi cinque criteri insieme il braccio resta a 38-44 cm e il gomito a 63-84 gradi.
- **Il perno sotto il piede non esiste**: nessuna delle quattro fonti lo menziona, il bacino ruota sul
  proprio asse (regola dell'istruttore).
- **Il piede dietro "fermo" e la rotazione di 50 gradi sono incompatibili** se "fermo" include
  l'orientamento: l'anca sinistra arriverebbe a 97 gradi di rotazione esterna. Nella versione attuale il
  piede dietro non fa passi ma ruota sul posto con il bacino. **Da confermare con l'istruttore.**
- **Alzare il braccio durante l'uscita viola l'ordine delle fasi**: l'uscita non fa nulla al braccio, la
  salita appartiene alla raccolta (regola aurea 2).

## 4. Punti ancora aperti alla data di questo documento

Del builder a keyframe (la via sostituita dal risolutore di traiettoria):

- Pronazione della destra di tori a -117 gradi a fine raccolta (t=2,68).
- Polso sinistro di tori fuori dalla finestra delle spalle di 8 cm (t=2,72).
- Rotazione del gomito di uke ferma a 26 gradi contro i 30 richiesti dalla regola.
- Ultimo terzo della tecnica (irimi, caduta, osae) con la geometria precedente e ora disallineato dal nuovo
  orientamento: il contatto fra i polsi si rompe (18,7 cm) e la coscia di tori entra nel petto di uke.
- Compenetrazioni dall'appoggio in poi: tori sta in piedi dove uke atterra.
- `src/rig/phases.test.js`: sei test riflettono indicazioni superate (braccio che si alza nell'uscita,
  piede dietro immobile, piega del gomito bloccata) e le regole che la tecnica oggi viola. **Falliscono
  tuttora** e sono l'unico rosso di `npm test` (6 su 134): dicono il contrario di quanto ha chiesto
  l'istruttore, quindi vanno riscritti, non "fatti passare".
- `data/poses/combo/...ikkyo.json` **puo' restare indietro rispetto alla sua spec senza dirlo**:
  `build:poses` non riscrive il file quando una regola e' violata, e le violazioni ci sono (14). Chi
  guarda il viewer senza compilare con `--force` puo' quindi vedere una versione precedente della
  tecnica. Controllato il 21 dicembre ricompilando con `--force`: la geometria era **identica**, l'unica
  differenza era il testo della nota. Il rischio resta, il disallineamento in quel momento no.

Del risolutore di traiettoria:

- **Limiti di spalla ancora per asse** (manca il reach cone), come alla voce corrispondente della sezione 2.
  **Tentato e non praticabile con i dati che abbiamo**: il reach cone e' un poligono sferico, cioe'
  un'intersezione di semispazi, e un insieme del genere e' convesso, quindi al massimo un emisfero. Gli archi
  che abbiamo sono massimi PER ASSE (anca: flessione 185 gradi di arco, abduzione 100; spalla: 270 e 210) e
  descrivono un insieme largo quasi quanto un emisfero: costruendo il quadrilatero sferico sulle quattro
  direzioni estreme, due vertici risultano a **168 gradi** l'uno dall'altro (anca) e il poligono degenera in
  una striscia, tanto da tagliare un proprio vertice (150 gradi di flessione risultavano fuori). Il poligono
  vero richiede l'INVILUPPO, che e' esattamente il dato contenuto nei testi non letti di Baerlocher & Boulic
  2001 e Herda 2005. Finche' non ci sono, i limiti per asse restano l'approssimazione onesta.
  Da sapere comunque: il cono non avrebbe risolto le saturazioni rimaste, che sono sul TERZO asse (la
  rotazione assiale), mentre il cono ritaglia il prodotto flessione x abduzione.
- Solo la fase di raccolta e' risolta come traiettoria (1,69-2,72 s). L'ultimo terzo (irimi, caduta, osae) ha
  i bersagli esportati in `solver/targets/2.72-6.31.json` ma **senza i campi di orientamento della mano**:
  vanno riesportati con `export-targets.mjs` aggiornato prima di risolverli.
- L'`aim` della mano (polso -> nocche) resta piu' impreciso del palmo: 27 gradi medi sulla destra di tori
  contro 15 del palmo. L'aim e' quasi deciso dalle posizioni di gomito e polso, quindi il costo puo' poco.
- Lo scarto peggiore dai bersagli resta sui ginocchi (14-17 cm): il modello ha il ginocchio come cerniera a
  un asse, il rig lo posiziona con un polo. Le due pose non coincidono per costruzione, non per errore.
- Il `Time limit` di SNOPT **non viene applicato** (una passata dichiarata a 30 s ha girato oltre 600 s, e in
  un'occasione ha tenuto la macchina occupata fino a farla piantare). Le passate escono per limite di
  iterazioni, quindi la soluzione va **sempre** rimisurata con `measure()`/`verdict()` invece di fidarsi
  dell'esito dichiarato dal risolutore.

### La caviglia e' il collo di bottiglia della gamba (misurato, non ancora risolto)

I bersagli chiedono un ginocchio piegato di **34-52 gradi**; il risolutore ne produce **0-7** sulla gamba
dietro, e il bacino finisce **5 cm piu' in alto**. Non sono l'anca ne' il ginocchio a cedere: nessuno dei due
tocca i limiti. E' la **caviglia**, a fondo corsa (-55 gradi) in **19 fotogrammi su 31**.

Causa: il modello ha una sola coordinata di caviglia (dorsiflessione) e **non ha la sottoastragalica**, che
`convenzioni.md` elenca come coordinata separata e reale. Vincolando in quota sia la caviglia sia la punta
(per impedire al piede di inclinarsi, indicazione dell'istruttore) l'orientamento del piede resta determinato,
e con un solo grado di liberta' a servirlo la gamba perde la possibilita' di piegarsi.

Due rimedi provati, **entrambi scartati per ora**, con la misura:

| tentativo | esito |
|---|---|
| aggiungere la sottoastragalica (±20 gradi, Rajagopal2016) | il gate per fotogramma crolla: uke intero fuori di 87 cm, mezza gamba a fondo corsa. Il grado di liberta' in piu' sposta il minimo in cui finisce il risolutore, e l'inizializzazione per fotogramma non regge |
| vincolare in quota la sola caviglia, punta libera di alzarsi | la gamba si sblocca (caviglia a fondo corsa **0/31**, ginocchio **0-52**, aderenza da 6,0 a 4,8 cm) ma la mano destra peggiora: palmo da 11 a 14 gradi medi e **aim ribaltato a 143 gradi** in qualche fotogramma del giro |

Il secondo e' la strada giusta ma va completata: liberando la punta cambia il bacino di attrazione del
braccio, e i bersagli di orientamento della mano (che sono costi) non bastano a tenerlo. Tentativi falliti
anche su questo: imporre il lato del palmo su tutti i fotogrammi invece che sui soli appoggi sovravincola
(aderenza da 9,6 a 28,5), e lo stesso per il verso della mano (compare una violazione di `jointSpeed`).
Prossima idea non ancora provata: dopo l'avvio analitico del polso, **vincolare i tre angoli del polso a
restare in una fascia attorno a quei valori**, invece di aggiungere altri vincoli angolari nel mondo.

Nota per chi ci torna: la rotazione della tibia **non** e' la risposta. `convenzioni.md` dice che nei modelli
Arnold e Rajagopal e' un vincolo dipendente dalla flessione del ginocchio, non un grado di liberta'
indipendente.

Correzione di misura trovata strada facendo: la compenetrazione si misura con la **distanza con segno** fra le
capsule (distanza fra i segmenti meno la somma dei raggi, la definizione di `collision.js`), non con
`ComputePointPairPenetration`, che per due capsule sghembe riporta una profondita' lungo la normale di
contatto e numeri piu' grandi (1,9 cm dove la distanza con segno dice 1,0). Il numero "1,9 cm" del primo
resoconto del gate va letto cosi'.

## 5. Cosa si riusa in una riscrittura

| pezzo | destino |
|---|---|
| `refs/ikkyo_descrizioni.md` (tecnica + regole auree) | capitolato, invariato |
| regole di fase (`phases.js`) | diventano i vincoli: sono gia' dichiarative |
| limiti articolari e fonti (`limits.js`, `arm.js`, `refs/*.csv`) | invariati |
| keyframe generati (`scripts/authoring/*.mjs`) | termine di aderenza e inizializzazione della traiettoria |
| audit (`audit-joints`, `audit-collisions`, `audit-dof`) | test di accettazione sulla traccia densa |
| viewer, rig, formato di output | invariati: il confine e' il file delle pose |
| solutore per fotogramma (`solveArm`, `solveGripArm`, ri-appoggio delle prese nel player) | sostituito (~900 righe) |

## 6. La famiglia di difetti: parametri assunti invece che ricavati dal corpo

Tutti i difetti del modello trovati finora sono lo stesso difetto. Un limite articolare vincola l'angolo di
un grado di liberta': vale quindi **solo se quel grado di liberta' fa davvero il movimento che il suo nome
dichiara**, e solo se il suo zero e' lo zero da cui il limite e' misurato. Quando una delle due cose non
regge, il risolutore rispetta il vincolo alla lettera e produce lo stesso una posa impossibile, senza che
niente lo segnali: sta vincolando un'altra grandezza.

Il controllo che lo trova e' `solver/audit_axes.py`: muove un grado di liberta' per volta e misura cosa
succede al corpo. Una cerniera deve avere l'asse perpendicolare all'osso e muovere nel piano dichiarato
(per gomito, ginocchio e caviglia: nel piano dei due segmenti che collega, non in quello del corpo); una
torsione deve avere l'asse parallelo all'osso e non spostare il punto distale. Confronta poi il limite
anatomico EFFETTIVO con quello dichiarato dal generatore in `<attore>.jointmap.json`, cosi' non riscrive i
numeri a mano.

| grado di liberta' | cosa dichiarava | cosa faceva | effetto |
|---|---|---|---|
| caviglia | dorsiflessione | asse quasi parallelo al piede | tutto l'arco cambiava l'angolo gamba-piede solo da 64,8 a 75,5 gradi: a fondo corsa in 31/31 |
| anca, spalla | flessione e abduzione | i due assi scambiati | la flessione d'anca limitata a [-45, 55] invece che a [-35, 150] |
| prono-supinazione | rotazione attorno all'avambraccio | asse a 61 gradi dall'avambraccio | la mano ruotava attorno a un asse obliquo |
| rotazione dell'omero | torsione dell'omero | asse a 41 gradi dall'omero | ruotandola il gomito si spostava del 23% dell'osso: era un'altra cerniera |
| flessione della spalla | cerniera perpendicolare all'omero | asse a 49 gradi | |
| flessione del gomito | cerniera nel piano omero-avambraccio | asse a 59,8 gradi dall'avambraccio | la flessione usciva dal piano dei due segmenti |
| normale del palmo | il lato del palmo | costruita come perpendicolare all'asse di flessione | **93 gradi** dal palmo vero: i bersagli dell'orientamento erano imposti a un asse che non e' il palmo |

E una seconda meta', scoperta dopo: lo **zero** del giunto non e' lo zero anatomico, perche' la posa di
riposo di questi modelli non ha gli arti lungo il corpo ne' gomito e polso neutri.

| giunto | angolo vero a q=0 | limite dichiarato | limite che valeva davvero |
|---|---|---|---|
| gomito | 46,6 gradi di flessione | [0, 150] | [47, 197]: non poteva stendersi, poteva iperflettersi di 47 oltre il massimo |
| abduzione della spalla | 41,0 | [-120, 90] | [-79, 131] |
| prono-supinazione | 63,3 | [-5, 175] | [58, 238]: la destra di tori arrivava a 253 gradi senza che il risolutore segnalasse niente |
| flessione del polso | 4,9 | [-60, 70] | [-55, 75] |
| deviazione del polso | 2,1 | [-35, 20] | [-33, 22] |
| anca (flessione, abduzione) | 4,5-5,7 | | |
| ginocchio | 6,3 | [-10, 160] | [-4, 166] |

Correzione: in `make-urdf.mjs` gli assi si ricavano dall'osso che muovono (`limbAxes`, `chainHinge`,
`handRestAxes`) e il verso si verifica ruotando l'osso invece di assumerlo; i limiti si traslano
dell'offset dello zero (`shifted`), calcolato per il polso con la **stessa** `wristAngles` di `arm.js` con
cui l'animazione viene poi verificata. I limiti del polso vengono importati da `ARM_LIMITS` invece di
essere riscritti: erano 180 nel modello e 175 nella verifica, cioe' il modello concedeva 5 gradi che il
controllo contava come violazione.

### Il corollario: due misure della stessa cosa sono un difetto in attesa

Il caso del palmo lo mostra bene. Il risolutore riportava il palmo di tori a 6,0 gradi medi dal bersaglio
mentre il controllo articolare sul rig trovava la prono-supinazione a 253 gradi, e per due sessioni i due
numeri sono stati letti come se parlassero della stessa grandezza. Non era vero, e finche' non si e'
misurato il passaggio intermedio (`audit-handframe.mjs`: cosa il player passa al rig contro cosa le ossa
assumono) ogni correzione e' stata alla cieca.

Regola pratica che ne esce: una grandezza su cui si impone un vincolo deve avere **un solo** posto in cui
e' definita, e il controllo deve misurarla dove la si vede, cioe' sul rig e sul file delle pose, non nelle
variabili del risolutore.

### Difetto gemello fuori dal modello: il player rifaceva il lavoro del risolutore

Non e' un problema di assi, ma ha la stessa forma. Il player ricalcolava il braccio con `solveArm` e
`solveGripArm` anche quando i giunti arrivavano gia' da una traccia risolta, cioe' da un risolutore che su
ogni fotogramma aveva imposto insieme i limiti del polso, del gomito e della spalla. Misurato sui keyframe
esatti (u = 0, nessuna interpolazione di mezzo): il gomito si spostava fino a 8,7 cm e il polso fino a
14,5 cm. L'orientamento della mano arrivava al rig giusto ma montato su un avambraccio diverso da quello
per cui era stato calcolato.

## 7. Difetti trovati costruendo l'editor manuale (dicembre, `web/src/editor/`)

L'editor dal browser (`?edit=1`) ha fatto emergere una seconda famiglia di difetti: non errori di posa, ma
**cose che il sistema faceva senza dirlo**. Chi correggeva a vista si trovava davanti un risultato che non
corrispondeva a quello che aveva chiesto e non aveva modo di sapere perche'. Sono le stesse che rendevano
sterile la correzione a distanza: l'istruttore chiedeva una cosa, ne vedeva un'altra, e nessuno dei due
numeri era davanti agli occhi.

| difetto | misura | causa | come si e' chiuso |
|---|---|---|---|
| **il palmo chiesto non e' il palmo ottenuto** | scarti di **2, 12, 27, 61 e 84 gradi** su tre direzioni in due keyframe, misurati sulle ossa del rig | `palm` nella spec e' una PREFERENZA che `solveArm` pesa insieme ai limiti di polso, gomito e spalla: dove non ci sta, la mano resta dov'e' | il pannello misura lo scarto a ogni modifica e lo dichiara (`palmGaps`), invece di lasciar credere che il palmo sia un obbligo |
| fermarsi su un keyframe non mostra quel keyframe | strutturale: `easedTime` addolcisce il tempo sui tratti fra keyframe MAGGIORI | sul tempo di un keyframe `minor` si vede la posa addolcita del tratto, non la posa del keyframe | `player.seekKeyframe` + `sample(..., { eased: false })`: finche' si resta fermi li', niente addolcimento |
| correggere e non vedere niente cambiare | `build:poses` **non riscrive** `data/poses` quando una regola e' violata, e le violazioni ci sono | il file delle pose resta indietro rispetto alla spec, in silenzio | il tasto "Compila" dell'editor usa `--force` e mostra il log con le violazioni: la correzione arriva al viewer, le violazioni restano scritte |
| ricompilare blocca il lavoro | **4,5 s** per le 27 pose dell'ikkyo; profilato: 1010 ms in `collision.sub`, 767 in `arm.len`, 358 in `segSegDist` | `solveArm` valuta le capsule del corpo per ogni gomito candidato | `compileKeyframes({from, count, state})`: **0,12 s** per una posa, risultato identico al completo (test in `grip.test.js`) |
| palline che comparivano e sparivano | — | le maniglie esistevano solo dove la spec aveva gia' quel campo scritto | ci sono sempre tutte: la pallina parte da dov'e' il corpo e la prima trascinata scrive il campo |
| la scena copriva i comandi | canvas 1280 px dentro una colonna da 920 | Three scrive la misura nello stile del canvas e la aggiorna solo sul resize della finestra | `Stage` segue il contenitore con un `ResizeObserver` |
| la pagina si ricaricava a meta' lavoro | — | Vite osserva `data/poses`, che `build:poses` riscrive: ricarica interrompeva la richiesta di compilazione e il log non arrivava mai | `server.watch.ignored` su `data/poses`; dopo una compilazione si ricarica a mano |
| il pannello mostrava la spec di una voce e il nome di un'altra | — | all'avvio il viewer chiama `select()` due volte (primo elemento della lista, poi la voce dell'URL) e le due aperture si accavallavano: vinceva quella che rispondeva per ultima | numero d'ordine sull'apertura, come gia' sulle compilazioni |

**Pose impossibili che le maniglie nuove possono produrre.** Spalla e testa non hanno limiti misurati nelle
fonti del progetto (c'e' solo la colonna cervicale, cioe' il collo): trascinando una spalla si arriva a
**66 gradi** di torsione fra spalle e bacino, che nessuno fa. Non vengono bloccate di nascosto: il pannello
le segnala dichiarando che le soglie (45 gradi per il busto, 60 per la testa) sono **nostre**, non misurate.
La stessa onesta' delle soglie delle gambe in `build:poses`.

### La testa non aveva un grado di liberta'

La direzione della testa era scritta dentro il builder (`up` piu' un quarto di avanti) e nessun campo della
spec la governava: una maniglia li' sarebbe stata una pallina morta. Ora `head` e' un campo facoltativo,
direzione dal collo alla testa come lo sono gia' `elbow`, `knee` e `palm`. **Senza il campo la posa e'
identica al byte**: verificato compilando la tecnica con il builder di prima e con quello di dopo.

### Sui tai sabaki: due errori di geometria, trovati dai controlli e non a occhio

I cinque movimenti base (`scripts/authoring/tai-sabaki.mjs`) sono bozze, ma i due errori che contenevano
valgono per qualunque pedana si scriva:

- **piedi legati al ruolo invece che al lato.** Scrivendo "il piede davanti" e "il piede dietro" invece di
  "destro" e "sinistro", appena un piede passa davanti all'altro le gambe si incrociano: misurato, caviglie
  a **-31 cm** sul lato, cioe' la sinistra a destra della destra.
- **polo del ginocchio fisso nel mondo.** `knee` e' una direzione nel mondo: con un valore fisso, dopo mezzo
  giro il ginocchio si piega all'indietro. Va girato insieme al bacino.

E un terzo che e' una smentita, non un difetto: una **rotazione rigida attorno al piede piantato lascia
davanti lo stesso piede**, perche' la guardia gira tutta insieme al corpo. Le note che avevo scritto dicevano
il contrario; le ho corrette sulla misura delle caviglie, non viceversa. Il piede davanti cambia solo dove un
piede fa davvero un passo (ushiro-tenkan), e per ottenerlo il bacino va ricavato DAL piede fermo (`place`)
invece che da un arretramento a occhio.

### Il corollario della sezione 6, ancora una volta

"Due misure della stessa cosa sono un difetto in attesa": la guardia di partenza era definita due volte, nel
generatore dei tai sabaki e (implicitamente) nella posa iniziale dell'ikkyo. Ora sta in `src/rig/stance.js`,
una sola, usata dai generatori e dall'editor quando crea una spec nuova. Verificato che lo spostamento non
muove niente: ikkyo, resistenza e i cinque tai sabaki si rigenerano identici al byte.

### Il controllo che sporcava il progetto

`npm run check:editor` scrive davvero nei file del progetto (e' il suo scopo: verificare che la correzione
arrivi fino a `data/poses`) e li rimette a posto alla fine. Leggendone l'output con `| head` la pipe si
chiude, node prende EPIPE alla prima stampa successiva e muore **senza passare dal `finally`**: ha lasciato
in giro un file di correzioni e una tecnica ricompilata. Il ripristino ora sta anche su `exit`, sui segnali e
sulle eccezioni non gestite, ed e' idempotente. Regola pratica: uno script di verifica che tocca i file del
progetto deve ripulire anche quando lo uccidono.

## 8. Il rilascio della presa non lo verificava niente

La regola 14 dell'istruttore («uke quando la mano si mette di taglio molla ovviamente la presa») era
**implementata ma non dichiarata**: stava nei keyframe, come stato della mano di uke che da `katana` con
`grip` diventa `open`, e si poteva vedere solo leggendo le pose una per una. Nessuna regola di fase diceva
che a quel punto uke deve aver mollato, quindi una posa in cui uke continuava a tenere sarebbe passata, e il
passaggio di consegne (uke molla, tori appoggia di taglio) — che e' proprio il punto in cui il contatto fra i
polsi si rompeva — non aveva un controllo suo.

Le tre dichiarazioni che c'erano (`holds` la presa, `rests` l'appoggio, `contact` la distanza) erano la
stessa cosa vista da tre lati: chi tocca, come tocca, quanto dista. Adesso sono **una sola**, `contact` con
uno **stato** (`approaching`, `engaged`, `released`, `sliding`, `ground_contact`), vocabolario preso dalla
specifica UISP. Nel taglio la stessa coppia di polsi porta due voci: `released` per la mano di uke e
`engaged` + `mode: edge` per quella di tori.

Due cose imparate scrivendolo:

- **Il giunto tenuto non va imposto con l'ordine di `a` e `b`.** Il primo tentativo diceva «`by` tiene `b`», e
  per dichiarare la presa di uke bisognava scrivere la coppia dei polsi al contrario (`a: uke.rWrist`). Il
  musubi e' una coppia geometrica, non ha un verso: scritta al rovescio ha fatto cadere il test che verifica
  che ogni fase dalla presa in poi dichiari il contatto fra i due polsi. Ora il giunto tenuto si **ricava**
  (e' l'estremo che non e' il polso della mano che tiene) e la validazione rifiuta una voce in cui nessuno
  dei due estremi e' quel polso: la coppia resta sempre nello stesso ordine.
- **Uno stato senza controllo e' peggio di nessuno stato.** `sliding` (il punto di appoggio che scorre lungo
  l'arto) non e' rappresentabile: il contatto si dichiara su un giunto con un nome, non su una posizione che
  scorre. Dichiararlo e' un **errore di validazione** con scritto perche', non un controllo che non verifica
  niente.

Controprova, prima di crederci: dichiarando `released` nell'uscita (dove uke tiene davvero), `engaged` nel
taglio (dove ha gia' mollato), il modo di appoggio sbagliato e un giunto a terra che sta a 17,5 cm da terra,
tutti e quattro i controlli falliscono con il messaggio giusto. Le 14 violazioni della tecnica restano le
stesse di prima, nomi e numeri compresi: il passaggio da tre regole a una non ha cambiato nessuna misura.

## 9. Il pavimento non lo guardava nessuno

`noPenetration` confronta i corpi fra loro. Il tatami non e' un corpo, quindi nessun controllo lo guardava, e
infatti:

| dove | misura |
|---|---|
| caduta dell'ikkyo, t=4,9 | le ginocchia di uke a **11,9 e 11,1 cm SOTTO il pavimento** |
| caduta dell'ikkyo, t=4,16 e t=3,2 | le punte dei piedi di uke a 6,4 e 5,0 cm sotto |
| perni dei tai sabaki (4 su 5) | la punta del piede sprofonda di **1,8-1,9 cm** mentre il piede gira |
| ikkyo con resistenza, t=3,78 | la punta sinistra di tori a 4,9 cm sotto |

Trovato cercando quali giunti di uke toccassero terra nella caduta, per il punto `ground_contact` della
sequenza dell'ukemi: la risposta e' stata "alcuni la attraversano".

Scelta di forma, per non bloccare il lavoro con una regola nuova: lo stesso trattamento delle compenetrazioni
fra corpi, che il progetto si era gia' dato. **Avviso** in `build:poses` per ogni attore (`floorDips`), e
**violazione** dove una fase dichiara `noPenetration`: li' il tatami e' l'altro corpo. Nell'ikkyo le fasi che
sprofondano (irimi e caduta) non dichiarano `noPenetration`, quindi le 14 violazioni restano 14 e i cinque tai
sabaki continuano a compilare: il difetto si vede nel log senza fermare niente.

### L'equilibrio: una misura che non puo' ancora diventare una regola

Per dire `stable` / `balance_lost` serve la base d'appoggio, e la base d'appoggio e' l'involucro dei GIUNTI che
toccano terra. Lo scheletro non ha il calcagno: in piedi i punti sono le due caviglie e le due punte, la base
finisce dove sta la caviglia e il tallone vero - cinque o sei centimetri piu' indietro - manca. Misurato: nel
kihon tori risulta **fuori di 5,2 cm gia' nella guardia iniziale**, che non vuol dire sbilanciato.

E a corpo disteso la misura non vuol dire niente lo stesso: la base e' presa fra i giunti entro 8 cm dal piu'
basso, cioe' fra gli arti, mentre un corpo a faccia in giu' appoggia col bacino e col petto, che per lo
spessore del corpo stanno piu' in alto e restano fuori dal conto (uke nell'osae misura -39 cm).

Quindi `balanceMargin` resta una **misura** (`node scripts/audit-balance.mjs`, con i suoi limiti scritti in
testa al file) e non diventa un controllo. Per farla diventare un controllo serve la sagoma del piede ricavata
dal rig, come si e' fatto per gli assi della mano in `src/rig/handaxes.js`: la stessa famiglia di difetti della
sezione 6, parametri ricavati dal corpo invece che assunti. Inventare la lunghezza del tallone per far tornare
i numeri sarebbe il difetto, non la soluzione.

## 10. Il deploy fallito che lascia il sito di prima, e non lo dice

Primo tentativo di pubblicare l'editor su Cloudflare Pages. Il sito si vedeva, il bottone dell'editor no, e
dalla pagina non c'era un solo indizio del perche': **il deploy era fallito e Pages continuava a servire la
pubblicazione precedente**, quella in cui l'editor non c'era proprio. Mezz'ora passata a cercare nel codice
una cosa che nel codice non c'era.

Il guasto vero, nel log del deploy:

    functions/api/authoring/[[path]].js
      -> ../src/rig/skeleton.js:6:54: Expected ";" but found "with"
         import toriBody from '../../../data/bodies/tori.json' with { type: 'json' };

**Pages compila le Functions con un bundler diverso da quello del sito.** Il sito lo fa Vite; le Functions le
fa il bundler dentro wrangler (3.114.17 al momento), il cui esbuild non conosce ancora gli import attributes.
La stessa riga che Vite, Node 22 e vitest accettano senza fiatare, li' e' un errore di sintassi.

L'attributo non si poteva togliere: senza `with { type: 'json' }` Node si rifiuta di importare un JSON, e
`skeleton.js` lo usano il viewer, gli script da riga di comando e i test. Quindi non si e' toccato il
sorgente: la pipeline la impacchetta **Vite**, che quella sintassi la capisce, e alla Function arriva un
modulo ESM gia' risolto (`pipeline.generated.js`, 116 kB, zero import di JSON). E' la stessa forma delle spec
dentro la Function: quello che il secondo bundler non puo' risolvere da solo glielo si mette dentro prima.

Verificato come si deve, cioe' **con il bundler vero e la sua versione**, non per analogia:

    npx wrangler@3.114.17 pages functions build --outfile /tmp/worker.js
    -> Compiled Worker successfully

Due cose imparate, buone anche fuori di qui:

- **Due toolchain sullo stesso repository sono due compilatori diversi**, e il piu' vecchio decide. Se un
  pezzo di codice attraversa il confine, va provato con tutti e due.
- **Un deploy fallito non e' una pagina rotta: e' una pagina vecchia.** Quando una modifica pubblicata non si
  vede, il primo posto da guardare e' il log del deploy, non il codice. Una cosa che sembra viva ed e' ferma
  e' peggio di una cosa che non c'e', ed era gia' scritto in questo file a proposito del file delle pose che
  `build:poses` non riscriveva.

## 11. La meta' pubblicata che nessun controllo guardava

L'editor sul sito pubblicato si apriva, le maniglie si muovevano, e **Salva e Compila non facevano niente**.
In silenzio: nessun errore a schermo, nessun 4xx nel log del server, il pannello scriveva `Salvo…` e restava
li'. Due giorni persi, e tre diagnosi sbagliate date per risolutive prima di averle verificate — l'AUD di
Access, la cache del browser, la porta dell'editor non protetta. Erano tutte cose vere da sistemare, nessuna
era **la** causa.

La causa, trovata appena il sito **costruito** e' stato riprodotto in locale (`wrangler pages dev dist`) e
aperto con un browser vero:

    [pageerror] ((intermediate value) ?? []).map is not a function
    --- dopo il clic su Salva: Salvo…

La rotta `list` rispondeva `keyframes: spec?.keyframes?.length` dalla Function — un **numero** — e l'elenco
`{i, t, label}` dal server di sviluppo. L'editor fa `.map` su quel campo per costruire il menu «importa da»
(`editor.js`, riga ~1107), quindi ogni `drawPanel()` sollevava un'eccezione; e siccome `save()` e `build()`
cominciano entrambe con `this.draw(...)`, morivano sulla **prima riga**, prima di mandare qualunque cosa in
rete. Da fuori: due bottoni che non fanno niente.

Rimedi, in ordine di importanza:

- `list` nella Function applica `applyEdits` e restituisce la **stessa forma** del server di sviluppo.
- `drawPanel()` sta dentro un `try/catch`: una vista rotta mostra l'errore in un pannello minimo invece di
  spegnere i bottoni. Il disegno non deve poter fermare il lavoro.
- `npm run check:pubblicato`: 11 controlli sul sito **costruito** (`dist` + le Function, con wrangler e un
  browser vero), provati anche al contrario, cioe' rimettendo il difetto per vedere se diventano rossi.
  Erano verdi 92 controlli dell'editor, ma tutti contro il server di sviluppo.

Tre cose imparate:

- **Stesse rotte non vuol dire stesse risposte.** Il contratto fra due implementazioni e' la *forma* del
  dato, non l'elenco degli indirizzi. Qui le due meta' rispondevano 200 tutte e due, con dentro due cose
  diverse, e nessun test guardava la seconda.
- **Un errore nel disegno non deve poter disabilitare le azioni.** Un'eccezione dentro il rendering del
  pannello ha spento funzioni che col pannello non c'entravano niente.
- **Riprodurre prima di spiegare.** Le tre diagnosi sbagliate sono costate piu' dei venti minuti che ci sono
  voluti a far girare il sito costruito con un browser e leggere la console. Una causa annunciata senza una
  riproduzione e' un'ipotesi, e va detta come tale.

Nota di contorno, dalla stessa indagine: compilare l'ikkyo costa **44 s di CPU** (misurati: `POST /build` ->
42085 ms e 43905 ms), che una Function non ha. Ora "Compila" gira nel browser, che le pose le ha gia'
compilate per l'anteprima, e le manda fatte con `PUT .../poses` (**99 ms**); `POST /build` risponde 410 in
tutti e due i server. Il prezzo e' dichiarato in fondo al log del pannello: li' non ci sono piu' gli avvisi
geometrici, che restano in `npm run build:poses`.

## 12. Una definizione della guardia, e tre modi di perderla

Misurato prima di toccare niente: nelle 7 spec di authoring ci sono **62 keyframe**, e in ognuno il blocco
"guardia" (`hip`, `lean`, `feet`, `knee`, `hands`, `elbow`, `hand`) e' riscritto per intero, anche dove il
corpo sta semplicemente in guardia. Peggio: `src/rig/stance.js` e `scripts/authoring/ikkyo-omote.mjs`
contenevano **due definizioni indipendenti della stessa guardia** (`hip 0.86`, `lean [4, 0]`, geometria delle
braccia), e solo `tai-sabaki.mjs` importava quella canonica (riga 27). Correggere la guardia voleva dire
toccare due file e rigenerare due famiglie di spec.

Il rimedio e' il riferimento per nome: `"tori": { "posa": "guardia-migi", "root": [...], "yaw": 0 }`, risolto
in compilazione contro `POSE_BASE`. Il modello non e' nuovo nel progetto — `handposes.js` lo fa da sempre per
le dita (`state: 'tegatana'`, risolto da `resolveHandPose`) — era solo l'unica cosa che lo faceva.

Le tre trappole, tutte trovate scrivendo i controlli e non usando l'editor:

- **`null` non riaggancia: cancella.** L'azzeramento col doppio clic scriveva il valore di riposo nel campo.
  Con una posa base questo e' sbagliato due volte: riscrivere lo stesso numero lascia il campo *staccato*
  per sempre con il valore di oggi, e scriverci `null` lo toglie anche alla posa base. Serviva una terza
  operazione che non c'era, cancellare la foglia dalle correzioni (`clearPath`), e con lei la distinzione
  fra «questo campo non c'e'» e «non lo correggo piu'». Effetto collaterale buono: una correzione che
  riporta un campo al valore generato ora sparisce dal file invece di restarci a non correggere niente.
- **Duplicare un keyframe perdeva il riferimento.** `addKeyframe` clonava da `this.spec`, che e' la spec
  *espansa*: la copia si portava via i numeri e smetteva di ereditare. Ora l'editor tiene due viste della
  stessa spec, `rawSpec` com'e' scritta e `spec` con i riferimenti risolti, e si copia la prima. Duplicare
  un keyframe e' la prima cosa che si fa: era il modo piu' facile di perdere l'eredita' senza accorgersene.
- **`replaceActorPose` azzerava quello che la posa base doveva dare.** Sostituire una posa mette a `null` i
  campi che la posa nuova non ha, ed e' giusto; ma una posa nuova fatta di solo `posa` + `root` + `yaw` non
  "ha" i piedi, quindi li azzerava, e l'attore restava senza. Ora guarda la posa nuova **una volta espansa**.

Un limite che va detto e non aggirato: su un keyframe **generato** il riferimento non cambia niente, perche'
il generatore scrive tutti i campi e i campi scritti vincono. Le correzioni sanno aggiungere e sovrascrivere,
non togliere. Il pannello lo scrive («tutti i campi sono scritti in questo keyframe, quindi per ora non cambia
niente») invece di lasciar credere di aver fatto qualcosa: un comando che non fa nulla e non lo dice e' il
difetto del capitolo 11 in formato piccolo.

La cosa imparata: **un riferimento simbolico non e' solo una lettura in piu', e' un'operazione in meno che
diventa necessaria.** Finche' i valori erano tutti scritti, «annulla la correzione» e «scrivi il valore di
prima» erano la stessa cosa. Con l'eredita' non lo sono piu', e il posto dove si vede e' il doppio clic su
un cursore.

## 13. La copia peggiore stava nel posto che si chiamava canonico

Seguito del capitolo 12. Tolto il meccanismo per ereditare, restava da usarlo: far ereditare all'ikkyo la
guardia di `src/rig/stance.js`. Prima di farlo, il confronto campo per campo fra le due:

    kf0 tori, ikkyo contro stance.js:  3 campi su 8 uguali (hip, lean, twist)
      feet.r   ikkyo [-0.163, -0.175, 0, 0]   stance [-0.119, -0.15, 0, 8]
      knee     ikkyo r [0, 0.05, 1] l [0.799, …]   stance tutti e due [0.139, …]
      hands.r  ikkyo [-0.047, 1.04, -0.069]   stance [-0.08, 1.06, -0.015]
      hand     ikkyo state 'open'             stance state 'tegatana'

Quattro, cinque centimetri e otto gradi: non arrotondamenti. E la misura decisiva, la flessione del gomito
destro sulla posa compilata:

    ikkyo      74,5°   (il generatore DICHIARA GUARD_FLEX = 75°)
    stance.js  67,8°   (non dichiarato da nessuna parte)

Le due pose erano tutte e due sane — il polso arriva al bersaglio a 2 mm, il gomito sta 24 cm sotto la
spalla in tutte e due. Ma una **deriva da una quantità dichiarata** e l'altra no: `ikkyo-omote.mjs` mette
la mano su una sfera attorno alla spalla il cui raggio viene dai 75 gradi di piega, e accanto ha trascritta
l'indicazione dell'istruttore (mano fra cintura e ombelico, due palmi dal corpo, gomito a 100-110 gradi di
angolo interno, piede dietro aperto 45 e non 90, ginocchio verso dove guarda il piede). `stance.js` fissava
la posizione della mano con questo commento: «Le mani stanno avanti di 40 cm: più vicine al corpo il
solutore del braccio infila il gomito nel petto (misurato: braccio dentro il petto per 12 cm durante un
giro)». Cioè un numero scelto per schivare un difetto del solutore, non per dire come si sta in guardia.

**Stavo per far ereditare la copia peggiore**, e l'avevo anche annunciato. Ha salvato la giornata l'aver
guardato *come* l'ikkyo costruisce la sua guardia invece che *quali numeri* contiene.

Due cose da correggere in quello che avevo scritto nel capitolo 12 e detto prima di misurare:

- «Due definizioni indipendenti della **stessa** guardia» era troppo forte. Vero per i tre scalari
  (`hip 0.86`, `lean [4, 0]`, `twist`), che erano copiati davvero; falso per braccia e piedi, che erano
  **due pose diverse**. Avevo dedotto la duplicazione dal fatto che tre numeri comparivano identici, e
  avevo esteso la conclusione al resto senza confrontarlo: un'ipotesi presentata come misura.
- «L'ikkyo ha deviato dalla guardia canonica» era rovesciato. Era la guardia detta canonica ad aver
  deviato, o meglio a non essere mai stata derivata da niente.

Come è andata a finire: la costruzione dell'ikkyo è salita in `stance.js` (`GUARD_FLEX`, `guardRadius`
per attore, `kneeOverFoot`, `palmDir`, `POSTO` con i 45 gradi dell'istruttore), il generatore la importa
invece di riscriverla, e i tre keyframe in cui tori è in guardia dicono `posa: 'guardia-migi'`.

La verifica, in due passi separati apposta:

1. **Spostamento senza cambio di comportamento**: spostate le definizioni e fatte importare dal generatore,
   la spec rigenerata è risultata **identica byte per byte** a quella di prima. Finché il diff non era
   vuoto, non si passava al punto 2.
2. **Passaggio al riferimento**: la spec perde 226 righe e ne guadagna 7, e l'animazione **compilata resta
   identica byte per byte**, con le stesse 14 violazioni di prima. Nei tai sabaki, che la guardia la
   ereditano sul serio, il gomito passa da 67,8 a 74,5 gradi e i polsi si spostano di 6,6-7,1 cm, sempre
   con 14 violazioni e senza avvisi nuovi (l'unica differenza nel log: un dito del piede che sfonda il
   tatami di 1,9 cm invece di 1,8, su un difetto già in elenco al capitolo 4).

Difetto trovato per strada, che non c'entrava con la deduplicazione: in `stance.js` il palmo della guardia
era una direzione **fissa nel mondo** (`[0.99, 0, -0.139]`), non girata col bacino. Uke, che sta a yaw 180,
aveva quindi il palmo rivolto come quello di tori invece che specchiato. Ora viene da `palmDir(fr, …)`, e
un test lo verifica girando la guardia di mezzo giro.

Le due cose imparate:

- **«Canonico» è un nome, non una proprietà.** Il file che si chiama `stance.js` e sta in `src/` sembrava
  per forza la fonte, e il numero dentro il generatore di una tecnica sembrava per forza la copia. Era il
  contrario. Prima di deduplicare due definizioni, bisogna guardare **da che cosa derivano**, non dove
  stanno.
- **Deduplicare è due modifiche, non una.** Spostare le definizioni e cambiare il comportamento vanno
  fatti in due passi, con un diff vuoto in mezzo. Mescolati, un numero che cambia non si sa più se è
  l'effetto voluto o uno scivolone nel trasporto.

## 14. Il piede dichiarato piantato che se ne va per aria

Tirando fuori l'`irimi` come movimento a se' — sono i primi due keyframe dell'`irimi-tenkan`, che lo
dichiara gia' tale nella sua nota — e' saltato fuori un difetto che nell'irimi-tenkan c'era da sempre e
che nessuno vedeva, perche' nel movimento intero il passo e' seguito da un giro che distrae.

Misurato sulla posa compilata (le due pose dell'`irimi` sono IDENTICHE ai primi due keyframe
dell'`irimi-tenkan`, quindi il difetto e' suo, non del nuovo movimento):

    gamba di tori (coscia + gamba):  85,6 cm
    kf0  t=0    anca-caviglia sinistra 80,2 cm   caviglia a  7,1 cm da terra (in piedi: 7,1)
    kf1  t=0.6  anca-caviglia sinistra 85,5 cm   caviglia a 20,2 cm da terra

Il bacino avanza di **51,4 cm** mentre la spec dichiara il piede sinistro **piantato** (alzata 0 in tutti e
due i keyframe). A quella distanza la gamba dietro e' tesa al limite — 85,5 contro 85,6 cm — e il solutore
se la cava nell'unico modo che gli resta: **alza la caviglia di 13 cm**. Il piede che la spec dice fermo a
terra finisce per aria.

Niente lo segnala. `build:poses` controlla la portata dei POLSI, le gambe incrociate, i giunti sotto il
tatami e le compenetrazioni; un piede dichiarato piantato che il solutore solleva per far arrivare la gamba
non e' fra i suoi controlli. La regola `planted` delle fasi lo prenderebbe, ma i cinque tai sabaki non hanno
fasi, quindi su di loro non c'e' niente che guardi.

Due cose da fare, nessuna delle quali e' codice:

- decidere con l'istruttore se l'entrata e' davvero di mezzo metro con il piede dietro fermo (e allora il
  piede dietro **scivola**, e va dichiarato), oppure se il passo e' piu' corto di cosi';
- aggiungere il controllo che manca: alzata dichiarata 0 contro altezza della caviglia ottenuta. E' la
  stessa forma degli avvisi gia' esistenti (chiesto contro ottenuto) e vale per tutte le spec, non solo
  per quelle con le fasi.

La cosa imparata: **isolare un pezzo lo mette alla prova.** Dentro un movimento piu' lungo, mezzo metro di
entrata con la gamba dietro tesa al millimetro passava inosservato; da solo, su due keyframe, salta
all'occhio alla prima misura. Vale come argomento a favore dello spezzare i movimenti composti nei loro
pezzi nominabili, al di la' del riuso.

## 15. Scegliere un grado svuotava il menu degli attacchi, e nessuno se n'era accorto

Allargando la tassonomia a tutto il programma d'esame (dal 4° kyu al 4° dan) serviva un controllo che
provasse il giro vero: scegli il livello, vedi l'elenco delle sue tecniche. Il controllo nuovo ha trovato
subito una cosa che con l'allargamento non c'entrava niente.

`web/src/catalog.js` costruisce le voci del viewer con `entry()`, che copiava `grade` (il grado) ma **non**
`grades` (l'elenco dei gradi in cui la voce compare). E `fillAttacks()` in `main.js` filtrava così:

    combos.some((c) => `${c.position}.${c.attackId}` === a.key && c.grades.includes(grade))

`c.grades` era `undefined`, quindi `undefined.includes(...)` sollevava un `TypeError` **ogni volta che si
sceglieva un grado**. L'eccezione moriva dentro il gestore dell'evento — niente in pagina, nessun errore
visibile — e il gestore si fermava lì: il menu degli attacchi restava vuoto e `fillItems()` non veniva
nemmeno chiamata. Da sempre, e anche con i tre gradi di prima.

Perché nessuno l'aveva visto: il viewer si apre su «tutti i gradi», dove `grade` è stringa vuota e il
cortocircuito `!grade ||` non arriva mai a valutare `c.grades`. Bastava non toccare quel menu. E
`fillItems()` usava una forma difensiva diversa per la stessa cosa (`e.grades?.includes(grade) ||
e.grade === grade`), quindi li' non scoppiava: **due letture dello stesso campo scritte in due modi
diversi**, una delle quali sbagliata.

Rimedio: `grades` c'e' sempre sull'entry (`raw.grades ?? (raw.grade ? [raw.grade] : [])`), e i due filtri
ora leggono quel campo allo stesso modo. Il controllo che lo ha trovato e' nei 141 di `check:editor`, e
confronta i conteggi con un'invariante invece che con numeri scritti a mano: ogni combinazione sta in un
grado e in uno solo, quindi la somma delle tecniche elencate grado per grado deve fare il programma intero
(52 su 52). Scritto con i numeri a mano, sarebbe da riscrivere a ogni cambio del programma del dojo — e un
controllo invecchiato direbbe che va tutto bene guardando i numeri sbagliati.

Tre cose, le prime due gia' viste in altra forma nei capitoli 11 e 12:

- **Un'eccezione dentro un gestore di evento non si vede.** Nel capitolo 11 era `drawPanel()` che moriva e
  spegneva due bottoni; qui e' `fillAttacks()` che muore e svuota un menu. Stessa forma: la funzione si
  ferma, l'interfaccia resta a meta', e da fuori sembra solo che «non ci sia niente».
- **Due letture dello stesso dato scritte in due modi sono un difetto in attesa.** Una delle due e'
  sbagliata e l'altra la copre, finche' non si passa dalla strada sbagliata.
- **Un campo "a volte lista, a volte no" e' una trappola.** `grade` singolo e `grades` lista descrivono la
  stessa cosa: tenerne due, di cui uno facoltativo, garantisce che prima o poi qualcuno legga quello che
  non c'e'. Ora la lista c'e' sempre, anche quando contiene un elemento solo.

## 16. Il piede piantato che se ne va per aria, misurato su tutto: lo fanno 5 spec su 8

La sezione 14 chiudeva con «aggiungere il controllo che manca: alzata dichiarata 0 contro altezza della
caviglia ottenuta». Aggiunto. La prima cosa che ha detto e' che l'irimi non era un caso isolato.

Misurate tutte le 194 caviglie delle 8 spec, confrontando `feet[lato][2]` (l'alzata dichiarata, zero di
default) con l'altezza a cui la caviglia finisce davvero:

| spec | peggiore | il bacino chiede | la gamba ha |
|---|---|---|---|
| `tenshin` | **15,7 cm** | 106,8 cm | 85,6 cm |
| `irimi-tenkan` | 13,1 cm | 103,1 cm | 85,6 cm |
| `irimi` | 13,1 cm | 103,1 cm | 85,6 cm |
| `...ikkyo` | 10,7 cm (uke al kf1) | 98,5 cm | 84,8 cm |
| `...ikkyo.resistenza` | 3,0 cm | 89,0 cm | 84,8 cm |
| `tenkan`, `kaiten`, `ushiro-tenkan` | zero esatto | — | — |

Il peggiore non e' l'irimi da cui era partita la storia: e' il **tenshin**, che al kf2 dichiara il piede
destro piantato a 83 cm di distanza orizzontale dal bacino. La gamba non ci arriva e la caviglia va a 15,7 cm.

**La causa e' una sola e si dimostra.** `buildActorPose` mette la caviglia dove dice la spec
(`ankle = [f[0], ankleY + lift, f[1]]`), ma poi `normalizePose` rifa' la catena con le lunghezze vere del
corpo: quando la caviglia chiesta sta piu' lontana dall'anca di quanto la gamba sia lunga, viene riportata a
distanza di gamba, e l'unico posto dove puo' andare e' **piu' in alto**. Verificato su tutti i casi trovati:
l'eccesso anca-caviglia e' sempre positivo e cresce con l'alzata.

Per questo l'avviso porta la causa insieme al sintomo:

    piede tenshin kf2 tori.r: dichiarato a 0.0 cm da terra, la caviglia finisce a 15.7 cm.
    Il bacino chiede 106.8 cm fra anca e caviglia destro, la gamba ne ha 85.6:
    o il passo e' troppo lungo, o il piede scivola e va dichiarato

Senza la seconda riga l'avviso dice che qualcosa non va e lascia la persona a cercare cosa. Con la seconda
riga dice **quali sono le due uscite**, e sono davvero due: accorciare il passo, oppure ammettere che il
piede scivola e dichiararlo (la spec ha gia' `slide`, usato nell'uscita dell'ikkyo).

La soglia e' **nostra**, 1 cm, e scelta sulla misura e non a occhio: gli scarti trovati sono 0,2 / 0,6 / 0,6
/ 0,8, poi 1,5 / 3,0 / 4,6 / 9,1 / 10,7 / 13,0 / 13,1 / 15,7 cm, e il resto zero esatto. Il taglio sta nel
**vuoto fra 0,8 e 1,5**: sotto, la gamba e' al proprio limite per qualche millimetro e il piede resta
appoggiato a vederlo; sopra, e' in aria. Non e' un limite fisico, e' il punto in cui la cosa si legge.

Due scelte di perimetro, scritte nel codice perche' si sappia che sono scelte:

- **Solo nei keyframe**, non nei fotogrammi in mezzo. Li' un piede che si alza puo' essere
  l'interpolazione, che e' un altro difetto e ha una sezione sua (la 17).
- **Il ramo `kneel` resta fuori.** In ginocchio la caviglia la piazza il ginocchio, non `feet`: non c'e'
  nessuna alzata dichiarata da confrontare, e confrontarla con zero darebbe un avviso a ogni osae.

La cosa imparata, che ripete la 14 da un altro lato: **un difetto trovato su un caso va misurato su tutti i
casi prima di crederlo un caso**. L'irimi sembrava un incidente dell'irimi; era il comportamento di cinque
spec su otto, e la piu' sbagliata non era quella da cui si era partiti.

## 17. Il dito del piede sotto il tatami: non sette pose sbagliate, un'interpolazione

Negli avvisi di `build:poses` compariva da sempre un dito del piede sotto il tatami in quasi tutte le
animazioni, sempre di 1,8-1,9 cm. Sembrava una serie di pose storte. Campionando tutte le animazioni ogni
10 ms:

- succede **sempre fra due keyframe**, mai in uno (`su un keyframe: false` in tutti i casi);
- sempre a **meta' segmento**, u = 0,48-0,51;
- nei keyframe la punta sta **0,8 cm sopra** il tatami, mai sotto.

Quindi non sono sette pose: e' un meccanismo solo, e sta nell'interpolazione. Scomposto lungo la gamba che
perna, a meta' del segmento del tenkan (confronto con la media dei due keyframe):

| giunto | ottenuto | media dei keyframe | differenza |
|---|---|---|---|
| anca | 85,3 cm | 85,4 cm | −0,1 |
| ginocchio | 49,0 cm | 50,5 cm | **−1,5** |
| caviglia | 5,5 cm | 7,1 cm | −1,6 |
| punta | **−1,8 cm** | 0,8 cm | −2,6 |

La catena si legge dall'alto: l'anca sta ferma, il **ginocchio** perde 1,5 cm, la caviglia eredita quel
cedimento, la punta lo eredita a sua volta e ci aggiunge il proprio.

Il motivo e' la stessa cosa a ogni osso. I giunti si interpolano **linearmente fra due posizioni**
(`interpActor`: `lerp3`), poi `normalizePose` rimette le lunghezze giuste. Quando un osso **ruota** fra i
due keyframe, la retta fra le due posizioni taglia l'arco: il vettore a meta' strada e' piu' corto del
vero, e riportarlo a lunghezza d'osso lo **allunga in tutte le componenti, compresa quella verticale**. Per
la punta il conto si chiude: l'osso e' 14,1 cm, le due direzioni sono a 61,8 gradi, la componente verticale
passa da −6,30 a −7,36 cm, cioe' 1,06 cm in piu' verso il basso. Il resto dei 2,6 cm arriva dal ginocchio,
che fa la stessa cosa su un osso quattro volte piu' lungo.

Il corollario che conta per chi legge gli avvisi: **un avviso di geometria che compare solo fra i keyframe
non e' un difetto delle pose**, e correggere le pose non lo toglie. Lo si e' quasi fatto.

### Il rimedio: la gamba si ricostruisce, non si raddrizza

Capito il meccanismo, il rimedio e' quello che le braccia avevano gia': fra due keyframe le braccia non si
interpolano e basta, vengono **ri-risolte** con i limiti articolari (`solveArm` dentro `sample`). Per le
gambe non lo faceva nessuno. Ora `relaxLeg` ricostruisce la gamba come la costruisce il builder in un
keyframe: la caviglia va dove la porta l'interpolazione delle **posizioni** (che fra due appoggi alla stessa
quota non scende), il ginocchio si risolve con l'IK a due ossa, e la punta si ricava dalla caviglia con la
direzione **ruotata** invece che tagliata.

Due cose sono venute fuori solo provando, e sono le piu' interessanti.

**Lo slerp era la scelta ovvia ed era sbagliata.** Interpolare la direzione anca→punta come rotazione fra
due versori sembra la cosa giusta, e ha portato la punta da −1,8 cm a −0,2/−0,3: meglio, ma non zero. Il
motivo e' geometrico: lo slerp segue un **cerchio massimo**, e fra due direzioni alla stessa "latitudine"
l'arco piega verso il polo — qui verso il basso. Ma un piede non gira cosi': gira **attorno alla verticale**.
Interpolando l'angolo di imbardata e tenendo la componente verticale — che e' esattamente la formula con cui
il builder costruisce la punta (`sin(fy)*horiz`, `toeH`, `cos(fy)*horiz`) — i restanti 2-3 mm spariscono.
Morale: la primitiva di interpolazione va scelta sul **movimento che l'oggetto fa**, non su quella che
sembra piu' generale.

**La correzione deve valere zero agli estremi del segmento.** Alla prima versione i keyframe si spostavano
fino a **10,7 mm**, sul ginocchio. Non era un difetto dell'idea: nei keyframe le coordinate sono arrotondate
al millimetro e dove la gamba e' quasi tesa — nel `tenshin` il kf2 la tende al **99,88%**, che e' l'altra
faccia del difetto della sezione 16 — ricostruire il ginocchio da anca e caviglia e' **mal condizionato**:
tre decimi di millimetro sulla distanza diventano sei millimetri sul ginocchio. Con la dissolvenza `4u(1-u)`
(la stessa forma dell'arco del passo) agli estremi non si corregge niente e il keyframe resta il keyframe:
scarto massimo **1,5 mm**, e quel che resta viene dal ricostruire la punta a lunghezza d'osso esatta invece
che arrotondata.

Risultato misurato, campionando tutte le animazioni ogni 10 ms:

| animazione | punta piu' bassa prima | dopo |
|---|---|---|
| tenkan, kaiten, tenshin, irimi, irimi-tenkan, ushiro-tenkan | −1,8 / −1,9 cm | **niente sotto il tatami** |
| `...ikkyo` | −6,7 cm | −1,1 cm |
| `...ikkyo.resistenza` | −4,9 cm | −0,7 cm |
| `...ikkyo.solved` | niente | niente |
| `...ikkyo.cleanup` | −21,1 cm | −20,3 cm |

Le ossa restano esatte a ogni fotogramma (errore massimo misurato: **0,000 mm**).

Due cose che il risultato **non** dice, e vanno dette:

- Nel `cleanup` non cambia quasi niente perche' li' il difetto e' nei keyframe: la punta di uke sta a
  **−21,3 cm dentro un keyframe**. Ed e' giusto cosi': la correzione lavora fra i keyframe, non sulle pose.
  Serve anche come controprova — se avesse "sistemato" anche quello, starebbe nascondendo un dato.
- Nei due ikkyo resta qualcosa vicino agli estremi dei segmenti (−1,1 e −0,7 cm, a u ≈ 0,15), dove la
  dissolvenza riduce la correzione. E' il prezzo scelto: **i keyframe sono il riferimento** e il player non
  deve cambiarli, altrimenti il viewer mostrerebbe una cosa e l'editor e i controlli ne misurerebbero
  un'altra. Un centimetro di punta in una tecnica che ha gia' 14 violazioni dichiarate costa meno.

### Quanto cambia il movimento, e dove il modello non vale

Confrontando i due percorsi fotogramma per fotogramma su tutte le animazioni (stesso `sample`, con e senza
la correzione), lo spostamento massimo per giunto e':

| giunti | spostamento massimo |
|---|---|
| bacino, busto, collo, testa, spalle, anche | **invariati** (zero esatto) |
| polsi e gomiti | 0,3 - 4,2 mm |
| ginocchia, caviglie, punte | 12,8 - 21,6 cm, sempre a u ≈ 0,5 |

Cioe': dal bacino in su non cambia niente, le braccia si muovono di millimetri (seguono la presa, che segue
il corpo) e il cambiamento sta tutto nelle gambe, nei fotogrammi di mezzo. Era quello che si voleva.

Ma il massimo, 21,6 cm, sta sulla punta di uke **a meta' della caduta**, e li' va detto chiaro: il modello
che sta dietro all'interpolazione dell'imbardata e' «il piede gira attorno alla verticale», che e' vero per
chi sta in piedi e gira, e **non** e' vero per una gamba in aria durante un ukemi. Verificato che non rompa
niente — le compenetrazioni dell'ikkyo restano 64 e la peggiore passa da 18,4 a 18,8 cm (e' la coscia di
tori nel petto di uke, un difetto noto che con i piedi non c'entra), i giunti sotto il tatami scendono da 5
a 3 — ma non e' verificato che sia *giusto*. Quando la caduta si fara' sul serio, questo e' il punto da
rivedere per primo.

La controprova: disattivando la ricostruzione, due test diventano rossi (la punta sotto il tatami nel perno,
e gli avvisi del tenkan che tornano a essere uno invece di zero). E gli snapshot del rendering, che sono
un'impronta dell'immagine, sono cambiati per i due fotogrammi presi **fra** i keyframe (t=2,4 e t=3,6) e non
per i due presi **su** un keyframe (t=0 e t=4,8): e' esattamente la firma che la correzione doveva avere.

## 18. Un avviso che invecchia e' peggio di nessun avviso

Nel viewer, scegliendo una voce senza animazione, compariva: «Animazione non ancora disponibile (verra'
prodotta nel Task 8)». Scritto quando le voci erano poche e il Task 8 era un pezzo di piano vivo. Oggi:

- il «Task 8» non esiste in nessun documento del progetto, quindi la riga manda a cercare una cosa che non
  c'e';
- con il programma d'esame intero in catalogo la riga la vedono **89 voci su 95** (misurato), cioe' quasi
  tutto quello che si puo' scegliere;
- e metteva nello stesso sacco tre situazioni diverse: una tecnica non ancora costruita, un **attacco** (che
  non si anima da solo per come e' fatto il catalogo, non perche' manchi qualcosa) e una voce con le **armi**
  (che non e' rappresentabile come animazione per scelta, e la scheda accanto lo spiega gia').

Ora sono tre risposte diverse, e sulla voce con le armi l'avviso **tace**, perche' ripetere quello che la
scheda dice gia' e' rumore. Il controllo nuovo in `check:editor` verifica il testo dei tre casi e, in
particolare, che la parola «Task» non compaia: un rimando a un piano interno invecchia da solo, e nessuno
se ne accorge finche' non lo legge un estraneo.

La cosa imparata: **un testo dell'interfaccia che nomina un pezzo di piano e' una scadenza non dichiarata.**
Il piano cambia, il testo resta. Se un avviso deve nominare qualcosa, che nomini una cosa che l'utente puo'
vedere — una voce del programma, un comando, un file — non un numero di task.

## 19. La pipeline che mentiva per omissione, e il primo caso che ha trovato

Il rischio era gia' scritto in questo diario (sezione 2, e poi la tabella della 11): quando una regola e'
violata `build:poses` **non riscrive** il file delle pose — e' voluto, perche' i bersagli del risolutore si
esportano da quel file — quindi `data/poses` puo' restare indietro rispetto alla sua spec **in silenzio**.
Chi apre il viewer senza compilare con `--force` vede una versione precedente e non ha modo di accorgersene.

Era scritto e basta. Ora c'e' un modo per chiederlo:

    npm run build:poses -- --check

Non scrive niente: ricompila tutto in memoria e confronta con quello che c'e' su disco. Niente impronte
dentro i file, niente formato nuovo, niente da toccare in `data/`.

Alla prima esecuzione ha trovato subito un caso vero, ed era proprio l'ikkyo:

    INDIETRO tachi.katate-dori-ai-hanmi.ikkyo: ... non e' quello che la spec produce oggi
    (la spec ha 14 violazioni: senza --force non viene riscritto)

Misurata la differenza prima di toccare niente: **geometria identica, scarto massimo 0,000 mm**, e una
sola riga di testo diversa — l'etichetta del primo keyframe, che la spec aveva aggiornato da «destra avanti
di taglio» a «destra avanti aperta» e che il file non aveva mai ricevuto. Innocua, ma e' esattamente la
forma del difetto temuto: la spec dice una cosa, il viewer ne mostra un'altra, e nessuno lo sa. Allineata
con `--force`; ora il controllo dice «8 allineati, 0 indietro».

Due cose imparate:

- **Un rischio documentato non e' un rischio gestito.** Stava scritto in due posti da settimane. Finche' non
  c'e' stato un comando che rispondesse «si'» o «no», nessuno ha potuto sapere se fosse successo.
- **Il confronto migliore e' rifare il lavoro e guardare il risultato**, non registrare un'impronta di
  quando lo si e' fatto. L'impronta sarebbe stata un secondo dato da tenere allineato — cioe' lo stesso
  difetto un piano piu' in la'.
