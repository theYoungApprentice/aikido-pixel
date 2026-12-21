# Licenze, file per file

**La MIT in `LICENSE` copre il CODICE.** Dentro questo repository ci sono anche dati, testi e modelli 3D
con condizioni diverse, elencati qui sotto. In breve:

| cosa | licenza |
|---|---|
| codice (`web/`, `tools/`, `solver/`) | MIT, vedi `LICENSE` |
| dati e documentazione prodotti qui (`data/`, `README.md`, `refs/*.md`) | CC BY 4.0 |
| programma d'esame e glossario (`data/source/`) | materiale del dojo Musubi |
| corpi 3D (`web/public/models/*.glb`) | MakeHuman/MPFB2, asset CC0 |
| misure da articoli scientifici (`refs/*.csv`) | dati fattuali, con la citazione riga per riga |

Non c'e' una licenza sola perche' non c'e' una cosa sola: c'e' del codice, dei dati generati dal codice,
del materiale didattico di un dojo, due modelli 3D fatti con uno strumento di terzi e delle misure copiate
da articoli scientifici. Ognuna di queste cose ha condizioni diverse, e metterle tutte sotto la stessa riga
sarebbe comodo e falso.

## 1. Codice — MIT (vedi `LICENSE`)

`web/src/`, `web/scripts/`, `tools/`, `solver/`, `web/index.html`, i file di configurazione.
Si usa, si modifica, si ridistribuisce, anche in un prodotto commerciale, tenendo l'avviso di copyright.

Dipendenze, non incluse qui ma necessarie per eseguirlo: Three.js (MIT), Vite (MIT), Vitest (MIT),
playwright-core (Apache-2.0), e per il risolutore Drake (BSD-3-Clause) e i suoi requisiti Python. Blender e
l'estensione MPFB sono strumenti usati per generare i corpi (GPL): non sono inclusi nell'app e non la
contaminano, come non la contamina un compilatore.

## 2. Dati e documentazione prodotti qui — CC BY 4.0

`data/taxonomy.json`, `data/authoring/`, `data/poses/`, `data/bodies/`, `data/examples/`, `README.md`,
`solver/README.md`, `refs/problemi_e_soluzioni.md`, `refs/ikkyo_descrizioni.md`, `refs/convenzioni.md`,
`refs/conflitti.md`, `refs/lacune.md`.

Creative Commons Attribuzione 4.0 Internazionale (<https://creativecommons.org/licenses/by/4.0/deed.it>):
si riusano citando la fonte. Sono il lavoro fatto in questo progetto — le animazioni compilate, le misure
sul modello, le note su cosa e' stato trovato e come.

**Avvertenza che vale piu' della licenza**: le animazioni sono **bozze**. Descrivono la tecnica come e'
stata ricostruita qui, con gli errori che il README e `refs/problemi_e_soluzioni.md` dichiarano apertamente.
Non sono materiale didattico verificato e non vanno usate per imparare o insegnare una tecnica.

## 3. Programma d'esame e glossario — materiale del dojo

`data/source/criteria.txt`, `data/source/glossario_aikido.json`, e tutto cio' che ne deriva direttamente
(i nomi e i gradi dentro `data/taxonomy.json`).

E' il programma d'esame dal 6° al 4° kyu del **dojo Musubi** e il glossario dei termini. L'elenco delle
tecniche di un programma kyu e' informazione pubblica, come lo sono i nomi giapponesi delle tecniche: qui
sono inclusi perche' il progetto possa rigenerare i propri dati senza dipendere da una cartella esterna.
Restano materiale del dojo: chi li riusa in un altro contesto ne citi la provenienza.

## 4. Corpi 3D — MakeHuman / MPFB2, asset CC0

`web/public/models/tori.glb`, `web/public/models/uke.glb`.

Generati con MakeHuman Plugin for Blender 2 (MPFB 2.0.18) a partire dai suoi asset di base, che sono
rilasciati CC0 (nessun diritto riservato). Lo script che li produce e' `tools/blender/make_humans.py`.

## 5. Misure da articoli scientifici — dati fattuali, con la fonte

`refs/limiti.csv`, `refs/limiti_modelli.csv`, `refs/limiti_osim_estratti.csv`, `refs/ampiezze_colonna.csv`,
`refs/vincoli_osim_estratti.csv`, `refs/registro_fonti.csv`, `refs/spalla_braccio/`, `refs/giro3/`.

Sono valori numerici (ampiezze articolari) ripresi da articoli pubblicati, ciascuno con autore, DOI,
tabella e metodo nella riga accanto. Nessun PDF o file originale e' incluso (`refs/files/` e' vuota
intenzionalmente, `refs/download.csv` non ha righe). I diritti sugli articoli restano degli editori; qui
ci sono i dati e la citazione per risalirci, non il testo.

Da `opensim-org/opensim-models` vengono i range dei modelli OpenSim: quel repository **non dichiara una
licenza**, quindi i file `.osim` non sono stati copiati, solo letti e citati.

## 6. Riferimenti consultati e non riprodotti

Il disegno "Aikido ikkyo omote ura" (Wikimedia Commons, CC BY-SA 3.0) e' stato consultato come riferimento
visivo e **non e' riprodotto** qui, in nessuna forma.

Tempi e altezze della tecnica vengono da un video di kihon del dojo, usato come riferimento di lavoro:
**non e' incluso nel repository, non e' ridistribuito e non identifica nessuno**. Serve a dire da dove
vengono i numeri, non chi li esegue. L'obiettivo dichiarato del progetto e' arrivare a non dipenderne.

SKEL/BSM e' stato **valutato e scartato per licenza** (uso consentito solo per ricerca, didattica o
progetti artistici non commerciali, ridistribuzione vietata): nessun asset e' stato scaricato. Vedi il
README, sezione "Perche' non usiamo un modello biomeccanico esterno".
