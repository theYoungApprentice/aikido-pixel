# Come è affrontato il problema, e quali strade esistono

Documento di **valutazione dell'approccio**, non di documentazione del codice. Il codice lo descrive il
`README.md`, i difetti già pagati `problemi_e_soluzioni.md`. Qui c'è l'esame del metodo (come si scrivono le
tecniche, da dove vengono i numeri, come si verifica che somiglino alla realtà) con le alternative che
esistono e il costo di ciascuna.

Nasce da una domanda posta il 29 dicembre 2026: *come è affrontato il problema, c'erano metodi più efficaci o
complementari, che cosa cambieresti anche strutturalmente?* Le risposte sono state in parte eseguite lo stesso
giorno (vedi "Che cosa è già stato fatto"), in parte restano proposte.

**Avvertenza sulla provenienza.** Quello che è misurato è segnato come misurato, con il numero. Tutto il resto
(le stime di costo, i punteggi di confronto, l'ordine di priorità) è **giudizio di chi scrive**, non un dato.
I nomi di strumenti esterni citati qui sotto vengono da conoscenza generale e dal brief iniziale del progetto, e
**non** da una verifica fatta sul posto: licenze, requisiti e stato di manutenzione vanno ricontrollati alla
fonte prima di adottarli, come la regola 1 di `AGENTS.md` impone.

## 1. Il giudizio in breve

L'impianto concettuale regge ed è più maturo del solito per un progetto di questo tipo: la tecnica è dichiarata
come fasi e regole verificabili invece che animata, ogni fase dichiara quanto è attestata (`evidence`), le
correzioni a mano stanno in un file a parte e sopravvivono alla rigenerazione. Questa parte va difesa, non
cambiata.

Il punto debole è il **ciclo di verità**. Il progetto verifica con cura che il corpo sia *possibile* (limiti
articolari, compenetrazioni, continuità, suolo) e quasi per nulla che la tecnica sia *quella giusta*. Il video
di riferimento è entrato una volta sola, a mano, ridotto a tempi e altezze scritti in un commento. Non esiste
una misura che dica quanto un'animazione dista dal riferimento, e `video_observed` è quindi una dichiarazione,
non un esito.

Il secondo punto debole è la **scala**: 7 voci su 61 animabili hanno un file di pose, 0 riviste
dall'istruttore (`tools/validate.py`, eseguito). Una tecnica costa 956 righe di generatore. Con questo metodo
il programma d'esame non si copre.

## 2. Che cosa è già stato fatto (29 dicembre)

Chiuso, con i numeri, e descritto nel README:

- **`pelvisTilt`**: il bacino non si inclinava, quindi una caduta non era scrivibile. Misurato prima: con il
  busto coricato a 90° il dislivello fra le due anche restava 0,0 cm in ogni posa.
- **`toe`**: il piede aveva la sola imbardata, e la direzione caviglia-punta era identica in tutti e 9 i
  keyframe dell'ukemi mentre la gamba si alzava di 45°.
- **Limiti articolari in compilazione** (`build:poses`), non più solo in `audit:joints`: 23 avvisi, tutti
  nell'ikkyo e nella sua variante.
- **`hipRot`**: la tabella dei gradi di libertà diceva «non controllata» mentre il controllo c'era.
- **Il commit sulla pagina pubblicata**, perché «la modifica non si vede» e «il deploy non è finito» erano
  indistinguibili da fuori.
- **La prima caduta**, `ushiro-ukemi` da seduto, dichiarata `authored_demo`.

## 3. Difetti di metodo, e quali restano aperti

| # | problema | stato |
|---|---|---|
| P1 | **Il riferimento reale non è nel ciclo.** Nessun confronto fra animazione e video, nessuno scarto per fase. `video_observed` è dichiarato, non misurato | **aperto** |
| P2 | **Il formato è fatto di posizioni, non di rotazioni**: 18 punti per attore, quindi le torsioni vanno ricostruite da assi stimati. Il progetto ha pagato sette volte su questo (sezione 6) | **mitigato**: `handFrame` porta l'orientamento della mano risolto, `toe` la direzione del piede, `pelvisTilt` l'inclinazione del bacino. Restano tronco e omero |
| P3 | **Tre meccanismi di continuità in parallelo**: interpolazione del player, `cleanup.js`, solver Drake. Nessuno è dichiarato canonico | **aperto** |
| P4 | **Scrivere una tecnica è scrivere un programma**: 956 righe per l'ikkyo, con costanti tarate a mano | **aperto** |
| P5 | **Uke è scritto come secondo protagonista**, mentre in aikido il suo movimento è in gran parte conseguenza del contatto. La caduta resta `needs_reference` | **aperto** |
| P6 | **Verifica sbilanciata**: molti controlli su geometria e interfaccia, nessuno sulla somiglianza alla tecnica | **in parte**: i limiti articolari ora si vedono in compilazione; la somiglianza no |
| P7 | **L'istruttore è il collo di bottiglia e il canale è testo.** Due domande sulla mano di taglio fermano il lavoro, e sono domande visive | **aperto**: bastano due foto |
| P8 | **Due modelli del corpo** (rig JS e URDF del solver) che divergono per costruzione: 14-17 cm sui ginocchi | **aperto** |
| P9 | **Sproporzione sulle fonti articolari** rispetto al rischio vero, che è una tecnica sbagliata | **aperto**: il reach cone è dichiarato non costruibile, va chiuso come deciso |
| P10 | **Riproducibilità del riferimento**: `video/` è fuori da git, chi clona non può rifare l'analisi | **aperto** |

## 4. L'anello di verifica che manca (P1)

Il pezzo più economico e quello che cambierebbe di più, perché rende onesto il livello di evidenza.

`video/rep3.analysis.json` contiene già 161 righe con `hip_x`, `hip_y`, `sh_y`, `wrL_y`, `wrR_y`, `ankA_x`,
`pan_m`, **in metri**, e `tools/video/analyze.py` ricava la scala proprio da `data/bodies/tori.json`. Stesse
unità e stesso corpo del progetto: il primo confronto non richiede di calibrare una camera né di riproiettare
in pixel.

1. Comando `compare`: campiona la posa compilata agli istanti del riferimento, calcola le stesse grandezze,
   stampa lo scarto raggruppato per fase.
2. Prova inversa obbligatoria: spostare un giunto di 10 cm nella spec e verificare che lo scarto salga.
3. `evidence.level` scritto dal tool e non a mano: `video_observed` solo sotto una soglia dichiarata.
4. Manifest del riferimento (hash, intervallo, comando, versione del modello, licenza) e `analysis.json`
   versionato: 80 KB, derivato, nessuna immagine. Serve per rendere il confronto ripetibile da chi clona.

## 5. Cattura da prove reali

Il limite di oggi: una sola vista 2D, due persone che si coprono, profondità stimata da un modello. In un
ikkyo il contatto fra i polsi è esattamente il momento in cui questo fallisce.

| opzione | che cos'è | serve | rischi da verificare |
|---|---|---|---|
| **C0** oggi | MediaPipe, 1 vista, "world" monoculare | niente | occlusione, profondità ambigua, niente mani |
| **C1** detector più forte | famiglia RTMPose/RTMW o ViTPose, whole-body con mani | CPU o GPU piccola | licenze dei pesi; resta 2D |
| **C2** mesh da video | GVHMR, WHAM, 4DHumans | GPU, modelli corporei | **licenze non commerciali** (SKEL è già stato scartato per questo); due persone a contatto è il caso peggiore. Da usare come schizzo, non come dato |
| **C3** multi-vista con telefoni | 2-3 telefoni fermi, sincronizzati con un battito di mani, triangolazione (FreeMoCap, Pose2Sim) | treppiedi, scacchiera di calibrazione | sincronizzazione e calibrazione sono disciplina, non software. Pose2Sim usa OpenSim, coerente con i CSV già in `refs/` |
| **C4** foto a due viste per posizione chiave | il kihon è una sequenza di posizioni nominabili: si fotografa ciascuna, frontale e laterale | un telefono, 5 minuti per posa | servono due persone per le pose di contatto |
| **C5** webcam in tempo reale | il rig segue chi si mette in posa davanti allo schermo, si "scatta" un keyframe | una webcam | una persona sola, precisione da bozza |
| **C6** sensori inerziali o marker | hardware dedicato | costoso | non necessario per lo scopo didattico |

**Indicazione:** C4 subito, perché chiude le due domande aperte all'istruttore in un pomeriggio. C3 come
investimento medio, e l'**ukemi è il banco di prova giusto**: una persona sola, nessun contatto fra corpi,
nessuna occlusione reciproca. C1 come sostituto del detector dentro C3. C2 solo come schizzo.

## 6. Redazione delle tecniche

| opzione | idea | riuso |
|---|---|---|
| **R0** oggi | un generatore JS per tecnica | - |
| **R1** primitive parametriche | pezzi riusabili (`irimi`, `tenkan`, `kuzushi`, `taglio`, `osae`), già in embrione nei tai sabaki; `mirror.js` dà omote/ura e destra/sinistra | alto |
| **R2** strato dichiarativo sopra R1 | la tecnica diventa un file leggibile dall'istruttore; il codice resta nelle primitive | alto: `phases.js` è già dichiarativo |
| **R3** uke reattivo | si scrive solo tori, uke è guidato dai contatti e dall'equilibrio; la caduta diventa un parametro | medio |
| **R4** LLM come traduttore | dalle descrizioni testuali a una bozza R2, **validata dalle regole** e mai movimento libero | medio, solo dopo R2 |

## 7. Editing

| id | miglioria | perché |
|---|---|---|
| E1 | riferimento (video o foto) dietro la scena, sincronizzato col cursore del tempo | oggi si corregge senza vedere il riferimento nello stesso istante |
| E2 | mappa dello scarto per fase accanto ai keyframe | dice dove intervenire invece di ispezionare tutto |
| E3 | trascinamento con vincoli: i contatti dichiarati restano | il solutore esiste già (`grip.js`, `arm.js`) |
| E4 | keyframe da cattura (C4/C5) come bozza da correggere | un minuto contro dieci |
| E5 | modifica per intento ("più lento l'irimi") con diff leggibile | lo chiedeva il brief iniziale |
| E6 | scheda di revisione per l'istruttore: frame chiave, domanda precisa, ok/no | sblocca il conteggio «0 riviste», che è la metrica che conta |
| E7 | **modalità didattica dei limiti**: per il keyframe corrente, ogni articolazione con valore, margine e **provenienza** | fattibile (`clinicalDof` + `DOF_TABLE` esistono). Vedi l'avvertenza qui sotto |

**Avvertenza su E7**, che è anche il motivo per cui non è stata fatta subito: delle 22 articolazioni distinte
della tabella, **sette** hanno un limite con una fonte, **sei** una stima nostra dichiarata tale, **nove** non
hanno niente. Un pannello che mostra «gomito 120 gradi su 145» insegna un numero inventato come se fosse anatomia.
Ha senso solo se accanto a ogni valore c'è da dove viene, e se le nove senza vincolo compaiono comunque, dette
«non controllata»: così insegna insieme i margini del corpo e i limiti del modello.

## 8. Cambi strutturali

| id | cambio | risolve | rischio |
|---|---|---|---|
| S1 | portare le torsioni mancanti nel formato come campi opzionali (tronco, omero), con la convenzione di `handFrame`, `toe`, `pelvisTilt` | P2 | basso |
| S2 | dichiarare canonico **un** motore di continuità e scrivere il ruolo degli altri | P3 | medio |
| S3 | grafo dei contatti come oggetto di prima classe | P5 | medio |
| S4 | scorecard per tecnica: scarto dal riferimento, violazioni, evidenza, revisione | P1, P6 | basso |
| S5 | manifest del riferimento | P10 | basso |
| S6 | compilazione incrementale, al posto dei 44 s monolitici | attrito di editing | medio |
| S7 | un solo modello del corpo, con un test di coincidenza **sui punti** e non sui dati di partenza | P8 | medio |
| S8 | chiudere la ricerca del reach cone come decisa, non come aperta | P9 | nullo |

## 9. Ukemi: la matrice

Tre assi: direzione (mae, ushiro), modo (rotolata o battuta), altezza di partenza. I numeri contano i pezzi
mancanti per casella, **dopo** l'aggiunta di `pelvisTilt` e `toe`.

| caduta | da seduto | accosciato | in ginocchio | in piedi | proiettato |
|---|---|---|---|---|---|
| mae, rotolata | 1: colonna | 1: colonna | 1: colonna | 2: + diagonale | 3: + volo |
| mae, battuta | 2: + superficie | 2: + superficie | 2: + superficie | 3: + volo | 3: + volo |
| ushiro, rotolata | **fatta** (bozza) | 1: colonna | 1: colonna | 2: + diagonale | 3: + volo |
| ushiro, battuta | 2: + superficie | 2: + superficie | 2: + superficie | 3: + volo | 3: + volo |

I pezzi, tutti verificati nel codice:

- **Colonna**: fra bacino e collo c'è un segmento solo, quindi la schiena non si arrotonda e il rotolamento
  non è rappresentabile. È il tetto, e si alza solo aggiungendo un giunto a `JOINTS`: tocca formato, `.glb`,
  capsule, player, corpi e ogni file di pose. Da fare quando le cadute diventano una famiglia, non per una.
- **Superficie**: la battuta dell'avambraccio tocca con una superficie, i contatti del progetto sono fra
  giunti con un nome.
- **Volo**: le inerzie dell'URDF sono segnaposto (`mass=1`, inerzia 0,01 per ogni link), quindi nessuno dei
  due motori può simulare una fase balistica. O si cattura la traiettoria, o si mettono masse vere.
- **Diagonale**: il rotolamento gira attorno alla diagonale spalla-anca opposta; la torsione del tronco è fra
  le voci non rappresentate.

**La sicurezza cambia il peso dell'avvertenza.** Per una tecnica una bozza sbagliata insegna male; per una
caduta, imitata, può far male al collo o alla clavicola. Finché l'evidenza non è almeno `video_observed`,
l'avviso nel viewer va reso più forte dell'arancione usato per `needs_reference`, e un controllo sulla
distanza testa-tatami durante la rotolata vale più di tre controlli articolari.

## 10. Tre percorsi

- **A, ritocco** (S4, S5, E1, E2, E6, C4): sforzo piccolo, rischio basso. Non cambia la velocità con cui si
  aggiungono tecniche.
- **B, cattura guidata** (A + C3 o C1 + S1 + S2 + R1 + R2 + E3/E4/E5): sforzo medio-grande in tranche con
  uscite verificabili, rischio medio. **Consigliato**: fa entrare il riferimento nel ciclo e abbassa il costo
  per tecnica.
- **C, riscrittura relazionale** (B + R3 + S3 + S7 + S6): sforzo grande, rischio alto, perché comporta scelte
  didattiche su come uke si comporta. Scala meglio di tutti sul programma intero.

## 11. Decisioni ancora da prendere

1. Percorso A, B o C. Il confronto con il riferimento (sezione 4) va fatto comunque.
2. Cattura: si parte da C4 (foto), da C3 (telefoni) o da C1 (solo detector migliore)?
3. Versionare `video/rep3.analysis.json` con un'eccezione in `.gitignore`, oppure tenere tutto il riferimento
   fuori dal repository?
4. Uke reattivo (R3): esperimento confinato alla caduta, o fuori ambito?
5. Lingua delle chiavi della specifica: italiano come ora, o inglese per interoperabilità? Da decidere prima
   di R2.
6. Modalità didattica dei limiti (E7): con quale rigore si mostra la provenienza?

## 12. Che cosa non è stato verificato scrivendo questo

Non sono stati eseguiti i test né aperto il viewer mentre lo si scriveva; non sono stati letti per intero
`editor.js`, `phases.js`, `player.js` né `problemi_e_soluzioni.md`; il video non è stato guardato. La
classificazione delle sedici caselle dell'ukemi per difficoltà è un giudizio basato sui pezzi mancanti
verificati nel codice, non una prova che una casella riesca al primo tentativo.

Due rischi da tenere presenti per qualsiasi cattura nuova: **le immagini di persone** richiedono consenso e
una scelta su che cosa si conserva (il progetto oggi non identifica nessuno, e il manifest dovrebbe dire che
si tengono solo le pose, non i fotogrammi); e **le licenze**, dove vale la stessa prudenza che ha portato a
scartare SKEL.
