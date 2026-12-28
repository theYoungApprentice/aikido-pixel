# Istruzioni per un agente che lavora su questo progetto

Manuale d'uso per chi arriva qui — persona o programma — e deve mettere le mani nel codice senza
rompere quello che c'è. È **neutro rispetto allo strumento**: non dipende da Kiro, da Antigravity o da
altro. Se lo strumento che stai usando legge un file con un altro nome (`CLAUDE.md`, `GEMINI.md`,
`.cursor/rules`, …), **verifica quale** e fallo puntare qui invece di copiarne il contenuto: due copie
della stessa cosa divergono, ed è un difetto che questo progetto ha già pagato due volte.

Nel repository non c'è configurazione legata a un assistente: niente `.kiro/`, niente hook, niente
prompt. Tutto quello che serve sta nei documenti elencati qui sotto.

## Che cos'è

Le tecniche di aikido del dojo Musubi, ricostruite in 3D su corpi riggati e rese in pixelart. Il
movimento **non è animato a mano**: è dichiarato come posizioni (una *spec*) più **regole che il codice
verifica**, e si corregge dal browser con un editor delle pose.

La cosa da non dimenticare mai, e da non far dimenticare a chi legge: **le animazioni sono bozze**. Non
sono materiale didattico verificato. Il progetto dichiara i propri errori invece di nasconderli, e
questa è una scelta, non una mancanza.

## Dove sta la verità

| documento | risponde a |
|---|---|
| `README.md` (670 righe) | com'è fatto tutto: pipeline dei corpi, mani, editor, fasi e regole, gradi di libertà, comandi, stato |
| `docs/deploy.md` | il sito pubblicato su Cloudflare Pages: autorizzazione, R2, che cosa fare quando «non salva» |
| `refs/problemi_e_soluzioni.md` (502 righe) | **i difetti già trovati e perché**. Leggilo prima di «scoprire» qualcosa |
| `refs/README.md` + `refs/*.csv` | la raccolta bibliografica dei limiti articolari: che cos'è misurato, che cosa è prescritto da un modello, che cosa è `non trovato` |
| `refs/convenzioni.md` | convenzioni ISB dei sistemi di riferimento articolari, e quali di esse **non** sono verificate sul testo |
| `refs/conflitti.md` | dove due fonti danno numeri diversi, affiancati, **senza** sceglierne una giusta |
| `refs/lacune.md` | che cosa la ricerca bibliografica non ha trovato, e perché `non trovato` non vuol dire «non esiste» |
| `refs/ikkyo_descrizioni.md` | le indicazioni dell'istruttore, citate, con la provenienza |
| `solver/README.md` | il risolutore di traiettoria (Drake) |
| `LICENSES.md` | licenza file per file. Un asset con provenienza incerta **non entra** |

## Ambiente

```bash
export PATH=$HOME/.local/node/bin:$PATH   # senza questo `node` non si trova
cd web && npm install                     # Node 22.24, Vite 8, vitest 5
```

Python per il risolutore: `solver/.venv` (Drake). I corpi si rigenerano con Blender 4.5 headless +
estensione MPFB 2.0.18 (`tools/blender/make_humans.py`), ma serve raramente: i `.glb` sono nel repo.

## Comandi, e quanto costano davvero

Le durate sono misurate su questa macchina, non stimate.

| comando (da `web/`) | cosa fa | quanto |
|---|---|---|
| `npx vite` | server di sviluppo: viewer su `/`, editor con `?edit=1`, API di authoring inclusa | — |
| `npm test` | 188 test unitari | **~5 min**, 6 rossi **noti** (vedi sotto) |
| `npm run check:editor` | 141 controlli dell'editor e del viewer in Chromium headless | **~3 min** |
| `npm run check:pixel` | palette + snapshot del rendering; `--update` per rigenerarli | ~1 min |
| `npm run check:pubblicato` | il sito **costruito** (dist + Function) con wrangler e un browser vero, 11 controlli | ~2 min |
| `npm run build:poses` | compila le spec in `data/poses/` (avvisi di geometria) | minuti |
| `npm run export:r2` | riporta in `data/` quello che si corregge dal sito pubblicato | secondi |
| `npm run shots:site` | rifà le immagini di `docs/img` | ~1 min |
| `solver/.venv/bin/python solver/fit_trajectory.py` | risolve la traiettoria | **oltre 15 min** |

**I 6 test rossi sono attesi** e non vanno «aggiustati» a caso: stanno in `src/rig/phases.test.js` e
verificano indicazioni dell'istruttore poi superate, più un keyframe che non esiste più. Vanno riscritti
sulle regole attuali, non silenziati. Un settimo (`un giunto sotto il pavimento`) va in timeout a 5 s
quando gira insieme agli altri e passa da solo in 4,4 s: è lento, non rotto.

## Come si lavora qui

Non è stile: ognuna di queste regole è stata pagata con tempo perso, e la lezione sta in
`refs/problemi_e_soluzioni.md`.

1. **I numeri si misurano.** Mai scrivere una cifra che non si è calcolata o letta da uno strumento. Se
   una soglia non viene da una fonte, va dichiarata **nostra** nel codice e nella documentazione, con
   scritto perché. Nel progetto ce ne sono diverse così, e lo dicono tutte.
2. **I parametri si ricavano dal corpo, non si assumono.** Lunghezze, portate, altezze: dal rig
   (`skeleton.js`, `data/bodies/`). È una famiglia di difetti con una sezione tutta sua (la 6).
3. **Una correzione si verifica riproducendo, non spiegando.** Una causa annunciata senza una
   riproduzione è un'ipotesi e va detta come tale. Tre diagnosi «certe» di fila sono costate due giorni:
   sezione 11.
4. **Un controllo nuovo si prova anche al contrario.** Rimetti il difetto e guarda che diventi rosso.
   Un controllo che non ha mai fallito non si sa se guarda qualcosa.
5. **Guarda il risultato, non solo l'uscita del comando.** Un comando che esce con 0 non vuol dire che
   la cosa funzioni. Per l'interfaccia: `node scripts/check-editor.mjs --shot fuori.png` e **apri
   l'immagine**. Difetti di impaginazione li ha trovati così, non ragionando.
6. **Le due metà devono rispondere la stessa forma.** Il server di sviluppo
   (`scripts/authoring-server.mjs`) e la Pages Function (`functions/api/authoring/`) sono due
   implementazioni della stessa API: il contratto è la **forma del dato**, non l'elenco degli indirizzi.
7. **L'editor scrive la spec, non le pose.** Le correzioni a mano finiscono in
   `data/authoring/<tipo>/<id>.edits.json` e `build:poses` le applica sopra la spec generata. Fasi,
   regole e invarianti stanno nei **generatori** (`web/scripts/authoring/`), non nell'editor: sono
   dichiarazioni sulla tecnica, non posizioni.
8. **Il commit dice il perché e i numeri.** Non «sistemato il layout», ma che cosa non andava, come lo
   si è misurato e quanto è cambiato. I messaggi di questo repository sono lunghi apposta: sono il
   registro di quello che si è capito.
9. **Il push lo fa la persona.** L'agente committa; spingere su `origin/master` è una decisione di chi
   possiede il repository.
10. **Non toccare `data/` per sbaglio.** Se `git status` mostra modifiche in `data/` che non hai fatto
    tu, **chiedi** invece di scegliere: potrebbero essere correzioni fatte a mano dal browser.

## Trappole già pagate (non ripagarle)

- **Due bundler sullo stesso repository.** Il sito lo compila Vite, le Pages Functions le compila il
  bundler dentro wrangler, che non conosce gli import attributes. Prima di spingere una modifica alla
  Function: `npx wrangler@3.114.17 pages functions build --outfile /tmp/worker.js`. Sezione 10.
- **Un deploy fallito non è una pagina rotta: è una pagina vecchia.** Se una modifica pubblicata non si
  vede, guarda il log del deploy prima del codice.
- **Coordinate locali e coordinate del mondo.** Gli attributi della mesh sono **locali**; le posizioni
  delle ossa lette con `getWorldPosition()` cambiano quando l'attore va in posa. Mischiarle produce
  numeri plausibili e sbagliati: è successo in `_colorize` e in una misura di controllo, nello stesso
  pomeriggio. I riferimenti geometrici si prendono **una volta sola**, nella posa di riposo.
- **Il pannello dell'editor si ricostruisce da zero a ogni ridisegno.** Qualunque cosa dipenda
  dall'identità di un nodo del DOM (fuoco, doppio clic, trascinamento) va legata a una **chiave**, non al
  nodo. Un `dblclick` sul pannello non arriva quasi mai.
- **`extract-bodies.mjs` prende l'ultima mesh skinnata che trova.** Aggiungere una seconda mesh ai
  `.glb` (un vestito) gli farebbe leggere le misure dalla mesh sbagliata, senza errori.
- **Un colore fuori palette non è il colore che vedi.** Il pass pixelart riporta ogni pixel al colore di
  palette più vicino: le tinte nuove si aggiungono in `src/pixel/palette.js` guardando le distanze (un
  gi nero, per dire, cadrebbe addosso al colore della cintura).
- **I controlli toccano i file di `data/`** e li rimettono a posto anche se il processo muore
  (`process.on('exit', restore)`). Se interrompi un controllo a metà, verifica `git status`.
- **Un riferimento simbolico aggiunge un'operazione, non solo una lettura.** Le pose base
  (`posa: 'guardia-migi'`, `POSE_BASE` in `src/rig/stance.js`) hanno reso diverse due cose che prima erano
  la stessa: «scrivi il valore di prima» e «smetti di correggere». La seconda non esisteva e ha richiesto
  `clearPath`. Chi tocca l'editor tenga presente che `null` su un campo non lo fa tornare alla posa base:
  lo toglie a tutti e due. Sezione 12.
- **Due viste della stessa spec.** `editor.rawSpec` è la spec come è scritta (i riferimenti ancora per
  nome), `editor.spec` è quella con i riferimenti risolti. Il pannello e il compilatore usano la seconda;
  chiunque **copi** un keyframe deve usare la prima, o la copia smette di ereditare.
- **La guardia sta in un posto solo: `src/rig/stance.js`.** Ha una flessione del gomito dichiarata
  (`GUARD_FLEX = 75°`) da cui deriva la posizione della mano, e si calcola **per attore** (tori e uke
  hanno ossa diverse). Non riscriverla dentro un generatore: è già successo, e la copia che stava nel file
  dal nome più autorevole era la peggiore delle due. Sezione 13.
- **Il programma d'esame è un documento di registrazione, non un nostro catalogo.** `data/taxonomy.json`
  lo genera `tools/build_taxonomy.py` dal `criteria.txt` del dojo: scriverci dentro dall'applicazione vuol
  dire perdere la modifica alla prima rigenerazione. Copre tutto, dal 6° kyu al 4° dan; le voci che non
  sappiamo animare (armi, pratica libera) ci stanno lo stesso, segnate «non disponibile».
- **Un'eccezione dentro un gestore di evento non si vede.** È successo due volte: `drawPanel()` che
  spegneva due bottoni (sezione 11) e `fillAttacks()` che svuotava un menu a ogni scelta di grado
  (sezione 15). La funzione si ferma, l'interfaccia resta a metà, e da fuori sembra che non ci sia niente.
- **Deduplicare va fatto in due passi, con un diff vuoto in mezzo.** Prima si spostano le definizioni e si
  verifica che la spec rigenerata sia **identica byte per byte**; solo dopo si cambia il comportamento.
  Mescolati, un numero che cambia non si sa più se è l'effetto voluto o uno scivolone nel trasporto.

## Stato e prossimi passi

In fondo al `README.md`, sezione **Stato**: cosa è fatto, cosa è bozza, e l'elenco dei prossimi passi con
i numeri misurati. È la sezione da aggiornare quando si chiude un pezzo di lavoro — insieme ai conteggi
dei controlli, che nel README e in `docs/index.html` sono scritti in chiaro.

Una parte del lavoro è ferma per mancanza di **informazioni**, non di codice: servono due risposte
dell'istruttore sulla mano di taglio (dove finisce il palmo nel ventaglio di ~90°, e se al punto 5 il
polso di tori sta sopra quello di uke — oggi sta 2,6-3,0 cm sotto). Stanno scritte nel «Prossimo» del
README. Nessun agente può inventarle: la tecnica la dice chi la insegna.

## Una cosa da non fare mai

Non presentare come fatto quello che non si è verificato. Scrivendo questo file ho descritto due
documenti di `refs/` senza aprirli e li ho descritti sbagliati: `convenzioni.md` non parla delle
convenzioni del progetto ma di quelle ISB, e `lacune.md` non è l'elenco del lavoro fermo ma di quello che
la ricerca bibliografica non ha trovato. Me ne sono accorto rileggendo prima di committare. È lo stesso
errore del gi bianco e blu, che è rimasto sbagliato per mesi: **due testi che si descrivono a vicenda, e
nessuno che li confronti**.
