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

## Risultato del punto 4 (fase di raccolta, 1,69-2,72 s, 30 Hz)

Entrambe le passate convergono (SNOPT: successo) in 70 s e 111 s, circa tre minuti in tutto.

| misura | per fotogramma (il gate) | traiettoria intera | vincolo imposto |
|---|---|---|---|
| salto massimo di un angolo fra due fotogrammi | **64,3 gradi (1928 gradi/s)** | **12,0 gradi (360 gradi/s)** | 360 gradi/s |
| rotazione del bacino di tori | fino a **513 gradi/s** | 14-110 gradi/s | 110 gradi/s |
| scarto medio dai bersagli del builder | 3,8 cm | 3,8 cm | (costo, non vincolo) |
| contatto fra i polsi | 7,1-8,9 cm | 6,6-9,0 cm | [5, 13] cm |
| compenetrazione peggiore | 1,0 cm | 1,0 cm | 1,0 cm |
| piedi, scarto massimo su un asse | 2,0 cm | 2,0 cm | 2 cm |
| regole delle fasi violate | 6 (turnRate, legRotation) | **nessuna** | — |

La continuita' si ottiene **senza perdere aderenza**: lo scarto medio resta 3,8 cm. Il salto residuo di 12
gradi non e' un difetto, e' il vincolo che lavora: e' esattamente il tetto imposto, raggiunto dalla spalla
destra di tori durante il taglio. Lo scarto peggiore resta sui ginocchi (14-18 cm) per il motivo gia' noto:
il modello ha il ginocchio come cerniera a un asse, il rig lo posiziona con un polo.

**Correzione di misura.** Il gate riportava 1,9 cm di compenetrazione perche' la misurava con
`ComputePointPairPenetration`, che per due capsule sghembe da' una profondita' lungo la normale di contatto.
La compenetrazione come la definisce `collision.js` (distanza fra i segmenti meno la somma dei raggi) e' la
**distanza con segno**, ed e' anche la grandezza che il vincolo di Drake limita: sulla stessa soluzione per
fotogramma dice 1,0 cm invece di 1,9. Senza la correzione il resoconto contraddiceva il risolutore, che
dichiarava successo con il vincolo soddisfatto. Ora entrambi gli script usano `worst_overlap()`.

## Cosa il risolutore ancora non decide

L'orientamento della mano. Flessione, deviazione e prono-supinazione non spostano nessuno dei 18 giunti
anatomici (un osso senza figli e' un segmento: vedi la tabella dei DOF nel README principale), quindi il
modello non ha un bersaglio per il palmo e la traccia densa tiene le dichiarazioni dell'authoring
(`hands`: stato e prese). I gradi di liberta' del polso restano variabili perche' muovono la capsula della
mano, quindi contano per le collisioni, ma dove punta il palmo non lo decide questo problema. E' il pezzo
che manca per rispondere a «il palmo rivolto verso il viso di uke continua a ruotare verso l'esterno»: serve
un bersaglio di orientamento (`aim`/`palm` di `handorient.js`) fra i vincoli, non solo di posizione.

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
