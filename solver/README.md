# solver — risolutore di traiettoria

Sostituisce il builder a keyframe (che risolve **un fotogramma per volta**) con un risolutore che tratta
**l'intera traiettoria come un unico problema vincolato**. Il motivo sta in
`../refs/problemi_e_soluzioni.md`: con la risoluzione per fotogramma ogni correzione ne sposta un'altra, e i
difetti di continuita' (la mano che gira a 3652 gradi/s, la gamba che si avvita di 100 gradi in 0,12 s) non
sono nemmeno rappresentabili come vincoli, perche' `sample(t)` non sa nulla di `t - dt`.

Riferimenti del formalismo in `../refs/registro_fonti.csv`: collocazione diretta con vincoli di percorso
(OpenSim Moco, DOI 10.1371/journal.pcbi.1008493), IK a priorita' (Baerlocher & Boulic 2004), limiti dei
giunti sferici come reach cone (Baerlocher & Boulic 2001; Herda 2005).

## Comandi

```bash
node solver/make-urdf.mjs solver/models        # il modello, dalle misure del progetto
node solver/export-targets.mjs 1.69 2.72 30    # bersagli e regole dell'intervallo
solver/.venv/bin/python solver/fit_frame.py 0        # un fotogramma (il gate)
solver/.venv/bin/python solver/fit_sequence.py       # tutti i fotogrammi, uno per volta
solver/.venv/bin/python solver/fit_trajectory.py     # la traiettoria come problema unico
solver/.venv/bin/python solver/export_dense.py       # la traccia densa, per il viewer
```

## Ambiente

```
python3 -m venv solver/.venv && solver/.venv/bin/pip install drake
```
Drake 1.60 (richiede Python >= 3.12; qui 3.12.6). Risolutori disponibili e abilitati: SNOPT, Ipopt, NLopt.
L'ambiente e' separato da `../.venv` (analisi video: OpenCV, MediaPipe) per non mescolare le dipendenze.

## Pipeline

1. **`make-urdf.mjs`** — genera `models/<attore>.urdf` e `models/<attore>.jointmap.json` dalle misure gia'
   nel progetto (`data/bodies/*.json`, `web/src/rig/collision.js`). Nessuna misura riscritta a mano: una
   sola fonte di verita'. 27 giunti per attore (tronco 3, braccia 7 per lato, gambe 5 per lato) piu' il
   bacino libero; capsule di collisione; limiti articolari con la provenienza annotata riga per riga.
   `jointmap.json` dice su quale link e con quale scostamento si trova ciascuno dei nostri 18 giunti
   anatomici, cosi' i vincoli si scrivono sui punti che gia' usiamo.
2. **`export-targets.mjs`** — compila la tecnica con il builder attuale ed esporta, per un intervallo,
   i giunti fotogramma per fotogramma piu' **le regole delle fasi che lo riguardano**. I keyframe diventano
   il bersaglio di aderenza e l'inizializzazione; le regole diventano il capitolato dei vincoli.
3. **`fit_frame.py`** — prototipo: adatta **un** fotogramma con tutti i vincoli imposti insieme (aderenza ai
   bersagli come costo; piedi a terra, contatti dichiarati e non compenetrazione come vincoli rigidi; limiti
   articolari dal modello). E' il gate: se un fotogramma non si mette in posa rispettando tutto insieme, non
   ha senso passare alla traiettoria.
4. **`fit_trajectory.py`** — la traiettoria intera come **un unico problema**: le variabili sono le pose di
   tutti i nodi insieme (31 x 68 = 2108 numeri), la continuita' e' un vincolo fra nodi vicini e i limiti sono
   vincoli di percorso validi in ogni nodo. Due passate come per il singolo fotogramma (prima senza il
   vincolo di non compenetrazione, poi tutto). Salva `targets/traj-<intervallo>.json`.
5. **`export_dense.py`** — riconverte la traiettoria a Y-alto e la scrive nel formato delle pose del
   progetto: `data/poses/combo/<id>.solved.json`, stessa convenzione di `<id>.resistenza.json`, cosi' il
   viewer e gli script la caricano senza modifiche.

## Continuita': da cosa arrivano i limiti

Il vincolo fra due nodi vicini e' una variazione massima per ciascuna variabile, ricavata dalle velocita'
che le regole delle fasi gia' dichiarano (sono il capitolato, e arrivano dal file dei bersagli):

| variabile | limite | provenienza |
|---|---|---|
| prono-supinazione dell'avambraccio | 360 gradi/s | `handTwistRate` della fase |
| terzo asse dell'anca (rotazione assiale della gamba) | 150 gradi/s | `legRotation` della fase |
| orientamento del bacino | 110 gradi/s | `turnRate` della fase |
| traslazione del bacino | 2,5 m/s | come `jointSpeed`, che le fasi dichiarano sui polsi |
| ogni altro giunto | 360 gradi/s | **scelta nostra**: la piu' permissiva fra le regole esistenti |

Il bacino ha due vincoli: uno lineare per componente del quaternione (tiene il quaternione sullo stesso
segno, perche' q e -q sono la stessa rotazione ma non la stessa differenza) e uno quadratico sulla norma
della differenza, che e' il limite esatto sull'angolo: fra due quaternioni unitari distanti theta,
||q1 - q0|| = 2 sin(theta/4).

Oltre al vincolo c'e' un costo di addolcimento sulla differenza seconda degli angoli, altrimenti la
velocita' rimbalza da un estremo all'altro del vincolo restando formalmente ammessa.

## Risultato (fase di raccolta, 1,69-2,72 s, 30 Hz)

Tre passate, ognuna avviata dalla precedente: posizioni (142 s), + orientamento della mano (175 s),
+ non compenetrazione (87 s). Circa sette minuti in tutto. **Nessuna regola delle fasi violata.**

| misura | per fotogramma (il gate) | traiettoria intera | vincolo imposto |
|---|---|---|---|
| salto massimo di un angolo fra due fotogrammi | **64,3 gradi (1928 gradi/s)** | **9,3 gradi (280 gradi/s)** | 360 gradi/s |
| rotazione del bacino di tori | fino a **513 gradi/s** | 20-110 gradi/s | 110 gradi/s |
| palmo, scarto dal bersaglio (destra di tori) | **99 gradi medi, 153 peggiore** | **15 medi, 32 peggiore** | (costo) |
| palmo (sinistra di tori / destra di uke) | 48 / 60 medi | **4,0 / 5,7 medi** | (costo) |
| scarto medio dai bersagli del builder | 3,8 cm | 4,3 cm | (costo, non vincolo) |
| contatto fra i polsi | 7,1-8,9 cm | 8,7-13,0 cm | [5, 13] cm |
| compenetrazione peggiore | 1,0 cm | 1,0 cm | 1,0 cm |
| piedi, scarto massimo su un asse | 2,0 cm | 2,0 cm | 2 cm |
| regole delle fasi violate | 6 (turnRate, legRotation) | **nessuna** | — |

Il prezzo del palmo si legge nelle due righe in fondo: l'aderenza alle posizioni passa da 3,8 a 4,3 cm e il
contatto fra i polsi arriva al suo estremo superiore (13,0 su 13). Non e' un peggioramento accidentale, e' la
catena che si muove: per mettere il palmo dove va, con la prono-supinazione a fondo corsa, il braccio deve
cedere qualcosa sulle posizioni. Lo scarto peggiore resta sui ginocchi (14-17 cm) per il motivo noto: il
modello ha il ginocchio come cerniera a un asse, il rig lo posiziona con un polo.

**Correzione di misura.** Il gate riportava 1,9 cm di compenetrazione perche' la misurava con
`ComputePointPairPenetration`, che per due capsule sghembe da' una profondita' lungo la normale di contatto.
La compenetrazione come la definisce `collision.js` (distanza fra i segmenti meno la somma dei raggi) e' la
**distanza con segno**, ed e' anche la grandezza che il vincolo di Drake limita: sulla stessa soluzione per
fotogramma dice 1,0 cm invece di 1,9. Senza la correzione il resoconto contraddiceva il risolutore, che
dichiarava successo con il vincolo soddisfatto. Ora entrambi gli script usano `worst_overlap()`.

**Limiti del risolutore, da sapere.** Il `Time limit` di SNOPT **non viene applicato** (verificato: una
passata dichiarata a 30 s ha girato oltre 600 s, ed e' cosi' che la macchina si e' piantata una volta).
L'unico tetto che morde e' `Major iterations limit`, tenuto a 120 senza collisioni e 60 con. Le passate
escono quindi per limite di iterazioni, non per ottimo raggiunto: per questo la soluzione **si rimisura
sempre** con `measure()` e `verdict()`, che e' il controllo che conta.

### Vincoli che vengono dalle indicazioni dell'istruttore

| regola | come e' imposta | misura prima -> dopo |
|---|---|---|
| mano di taglio «verticalmente sul polso, le dita come in preghiera» | polso neutro (`EDGE_WRIST_NEUTRAL_DEG`, 12 gradi) e piano della mano verticale (`EDGE_PALM_VERTICAL_DEG`, 15) dove la presa dichiara `mode: edge` | flessione del polso **-60 (a fondo corsa) -> -12/0**; piano della mano **43 -> 75-78 gradi dalla verticale** |
| «il piede non si inclina, rimane appoggiato a terra» | tolleranza in QUOTA dei piedi separata da quella orizzontale (`FOOT_TOL_UP`, 5 mm contro 2 cm) | sollevamento della punta **16 mm -> 5 mm** |

Con una sola scatola da 2 cm su tutti e tre gli assi il risolutore abbassava la caviglia di 15 mm e alzava la
punta di 16, cioe' inclinava il piede di circa 13 gradi pur restando "dentro il vincolo": la tolleranza
isotropa era il difetto.

## Cosa il risolutore decide, e cosa no

**L'orientamento della mano ora e' un bersaglio.** I bersagli `aim` (polso -> nocche) e `palmDir` (normale
del palmo) arrivano da `handOrientation()` in `export-targets.mjs`: la stessa funzione che usa il rig, cosi'
palmo e presa non si misurano in due modi diversi. Dove l'orientamento non e' ricavabile dalla posa la
funzione restituisce `null` e il risolutore non riceve un bersaglio inventato (31 mani su 124: la sinistra
libera di uke).

Senza questo bersaglio il palmo andava dove capitava, perche' flessione, deviazione e prono-supinazione non
spostano nessuno dei 18 giunti anatomici: misurato, la destra di tori stava a **99 gradi medi dal palmo
richiesto, fino a 153**, e la prono-supinazione non si muoveva mai da 0. Era questo il difetto visto a 2,1 s.

### Da dove viene l'asse del palmo

Nel riferimento del link `<lato>_hand`: `aim` = -Z (l'asse della capsula scritta da `make-urdf.mjs`),
normale del palmo = **-X**. Verificato in due modi indipendenti:

- sul modello: a angoli zero i riferimenti dei link sono allineati al mondo, e una flessione del polso di +70
  gradi (che per `arm.js` va *verso il palmo*) sposta le nocche di -7,5 cm lungo X;
- con il **test di accettazione** della regola 13 di `../refs/ikkyo_descrizioni.md`: braccio avanti,
  avambraccio orizzontale, palmo parallelo al pavimento verso il basso deve dare prono-supinazione 175-180.
  Misurato **180**, con il pollice verso l'interno; e la tabella della regola combacia riga per riga
  (pron 90 = palmo di lato, tegatana; pron 0 = palmo in su).

### L'accoppiamento polso -> gomito -> spalla non e' un vincolo in piu'

La regola 13 dice che dal fondo corsa della pronazione il palmo si gira solo «portandosi dietro il resto
delle articolazioni di gomito ed eventualmente spalla». Non serve modellarlo: basta che il bersaglio sia
l'orientamento della MANO e che i limiti del polso siano imposti, e un risolutore che lavora su tutta la
catena lo trova da se'. Si vede nel risultato: la destra di tori sta a prono-supinazione **127,8-180 gradi,
con 16 fotogrammi su 31 a fondo corsa** - cioe' la mano e' appoggiata di palmo al suo limite, e da li' in poi
e' il braccio a muoversi.

### Il costo dell'orientamento va avviato, non lasciato al risolutore

`c*(1-cos(theta))` ha gradiente **nullo** a theta = 180 gradi: con il palmo capovolto il risolutore parte su
un massimo piatto e non sa da che parte girare. Misurato: senza avvio il costo di orientamento si fermava a
29,1 e il palmo restava a 68 gradi medi. `warm_start_wrists()` cerca i tre angoli del polso per enumerazione
(arco noto, tre soli angoli: **1 secondo** per 93 mani, preferendo a parita' di errore la soluzione vicina al
fotogramma precedente, cosi' il punto di partenza e' gia' continuo) e porta il costo da 43,8 a 9,6; da li' il
risolutore chiude a **2,47**.

## Convenzioni

- Il progetto e il viewer usano **Y-alto** (Three.js); URDF e Drake usano **Z-alto**. La conversione e'
  `(x, y, z) -> (x, -z, y)`, scritta una volta in `make-urdf.mjs` e in `yup2z()` di `fit_frame.py`.
- I giunti sferici (spalla, anca, tronco) sono catene di tre `revolute` con link senza massa in mezzo:
  l'URDF non ha giunti sferici. L'ordine degli assi segue le convenzioni cliniche delle nostre fonti.
- **Limite noto del modello**: i limiti sono intervalli indipendenti per asse. In una spalla vera il range
  di rotazione assiale dipende dall'elevazione del braccio; quel vincolo accoppiato non e' esprimibile in
  URDF e va aggiunto come vincolo del problema (reach cone). Finche' non c'e', il modello permette ancora
  pose di spalla che un corpo vero non fa.

## Criterio di successo del gate

Un fotogramma della raccolta in posa con: tutti i limiti articolari rispettati, contatto fra i polsi entro
[5, 13] cm, nessuna compenetrazione oltre 5 mm, piedi entro 2 cm dalla loro posizione, e scarto dai bersagli
abbastanza piccolo da riconoscere la tecnica. Tempo di risoluzione sotto i due minuti per fotogramma (a 30 Hz
sono 31 fotogrammi per la sola raccolta: oltre quella soglia la traiettoria intera diventa impraticabile).
