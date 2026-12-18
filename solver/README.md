# solver — risolutore di traiettoria (prototipo)

Esperimento per decidere se sostituire il builder a keyframe (che risolve **un fotogramma per volta**) con un
risolutore che tratta **l'intera traiettoria come un unico problema vincolato**. Il motivo sta in
`../refs/problemi_e_soluzioni.md`: con la risoluzione per fotogramma ogni correzione ne sposta un'altra, e i
difetti di continuita' (la mano che gira a 3652 gradi/s, la gamba che si avvita di 100 gradi in 0,12 s) non
sono nemmeno rappresentabili come vincoli, perche' `sample(t)` non sa nulla di `t - dt`.

Riferimenti del formalismo in `../refs/registro_fonti.csv`: collocazione diretta con vincoli di percorso
(OpenSim Moco, DOI 10.1371/journal.pcbi.1008493), IK a priorita' (Baerlocher & Boulic 2004), limiti dei
giunti sferici come reach cone (Baerlocher & Boulic 2001; Herda 2005).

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
4. *(da fare, se il gate passa)* traiettoria intera: stesse variabili su una griglia temporale, continuita'
   come vincolo fra nodi vicini, limiti come vincoli di percorso validi in ogni nodo; export della traccia
   densa per il viewer (riconversione a Y-alto).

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
