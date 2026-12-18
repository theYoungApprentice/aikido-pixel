# Brief per agente — PoC di animazioni 3D da video e specifiche di movimento

Sei un agente di sviluppo software. Realizza una prova di concetto locale, gratuita e riproducibile che trasformi una reference video in un'animazione scheletrica 3D, la descriva come una sequenza di fasi e consenta di modificarne una variante tramite una specifica testuale. Non limitarti a progettare: implementa, esegui test e consegna risultati verificabili.

## Obiettivo e perimetro

Il caso d'uso è la rappresentazione di tecniche di movimento, potenzialmente con due persone, in stili visivi diversi: uno stick figure o personaggio low-poly con rendering a bassa risoluzione è sufficiente. Il movimento deve essere il dato principale; l'aspetto grafico deve poter cambiare senza riscrivere la tecnica.

La reference concettuale è [questa animazione di aikido](https://www.youtube.com/watch?v=vbtbHeReN4g). Il link non costituisce un file di input né autorizza automaticamente a scaricarlo, modificarlo o ridistribuirlo. Non attribuire al video fasi o tecniche specifiche senza averne esaminato i fotogrammi. Se non è disponibile un video locale utilizzabile legittimamente, crea un breve input sintetico o una sequenza di pose disegnate dall'agente e segnala esplicitamente che il test non dimostra la ricostruzione del video indicato.

Definisci un MVP verificabile con un personaggio e una variante; aggiungi la coppia di personaggi come estensione se tempo, input e qualità della stima lo consentono. Il risultato minimo deve poter essere prodotto su CPU con pose/waypoint sintetici: la disponibilità di GPU o pesi di modelli non deve bloccare il PoC.

## Principi architetturali non negoziabili

* Separa quattro livelli: input video/pose, movimento canonico, descrizione semantica per fasi, rendering/retargeting. Non incorporare le regole della tecnica nel mesh o in coordinate di schermo.
* La specifica delle fasi deve essere leggibile, modificabile e validabile. Includi almeno: intervallo temporale, ruolo dell'attore, appoggi, contatti/intenzioni, vincoli spaziali e provenienza/affidabilità delle osservazioni. Distingui chiaramente osservazione nel video da ipotesi o intervento manuale.
* Il testo libero è un'interfaccia di authoring, non un simulatore fisico. Per il PoC accetta una grammatica ristretta o una conversione esplicita da testo a YAML/JSON; valida prima di applicare. Una frase non interpretabile deve produrre un errore, non un movimento inventato.
* Le varianti devono modificare solo parametri/fasi esplicitamente selezionati, lasciando invariati i contatti e le fasi non interessate, salvo incompatibilità rilevata e riportata.
* Tratta occlusioni, profondità monoculare e contatti tra persone come incertezze. Non dichiarare «fedele», «fisicamente corretto» o «ricostruzione 3D» sulla base di una sola vista 2D senza verifica.
* Niente servizi a pagamento, API cloud obbligatorie, interfacce 3D complesse o dipendenze da asset proprietari per il percorso minimo. Usa CLI, script e rendering headless.

## Stack da valutare e scelta operativa

* Rendering: Python e [Blender](https://www.blender.org/) in modalità background tramite script `bpy`, con rig minimale procedurale, camera ortografica e output low-poly/stick figure. Per effetto pixelato, esegui un render a bassa risoluzione e ingrandiscilo con interpolazione nearest-neighbor. Blender può essere una dipendenza di rendering, non una UI da usare manualmente.
* Pose 2D da riprese disegnate: valuta [rtmlib](https://github.com/Tau-J/rtmlib) con modelli addestrati su HumanArt. Consenti correzione di keyframe a mano; non assumere che il rilevamento 2D fornisca profondità 3D accurata.
* Video di esseri umani ripresi: valuta [GVHMR](https://github.com/zju3dv/GVHMR) e [mixamo-llm-mocap](https://github.com/squall01337/mixamo-llm-mocap) come backend opzionali. Quest'ultimo fornisce un esempio concreto di specifiche JSON, confronto con il riferimento, retarget e rendering headless. Non copiarne le affermazioni di qualità come risultati del tuo PoC.
* [ExMR](https://github.com/twehrbein/ExMR) è un'alternativa opzionale per mani e piedi: richiede più setup e non è necessaria per il percorso minimo.
* Ricontrolla prima dell'installazione licenze di codice, pesi, dataset, modelli corporei e asset. La licenza MIT del repository di integrazione non elimina le restrizioni dei componenti: [GVHMR limita il codice a usi educativi, di ricerca e non profit](https://github.com/zju3dv/GVHMR/blob/main/LICENSE); [ExMR eredita restrizioni analoghe](https://github.com/twehrbein/ExMR/blob/main/LICENSE). Documenta le dipendenze scelte e i rispettivi limiti. Evita di richiedere un personaggio Mixamo per l'MVP.

## Interfaccia dati proposta

Progetta uno schema versionato, per esempio `technique.v1`, indipendente dal rig. Questa è una proposta per il PoC, non il formato nativo di mixamo-llm-mocap. Rappresenta il movimento continuo come traslazione/orientamento della radice e rotazioni locali delle articolazioni a tempi campionati; rappresenta la tecnica separatamente come fasi e vincoli. Fissa unità, assi, spazio di riferimento, convenzioni destra/sinistra e FPS. Mantieni metadati `observed`, `inferred`, `authored` per i dati incerti.

Esempio di forma da raffinare e validare:

```yaml
schema: technique.v1
name: demo_ingresso
fps: 24
coordinates: {up: z, forward: y, units: m}
actors:
  - {id: a, role: esecutore, rig: humanoid_v1}
  - {id: b, role: partner, rig: humanoid_v1}
phases:
  - id: ingresso
    time: [0.00, 0.25] # normalizzato sul clip
    actor: a
    intent: avvicinamento
    support: [left_foot]
    source: authored
  - id: contatto
    time: [0.25, 0.50]
    actor: a
    intent: mantenere_presa
    contacts:
      - {from: a.right_hand, to: b.left_wrist, state: engaged}
    source: authored
  - id: sbilanciamento
    time: [0.50, 0.80]
    actor: b
    intent: spostamento_equilibrio
    source: inferred
  - id: uscita
    time: [0.80, 1.00]
    actor: a
    intent: separazione
    parameters: {amplitude: 1.0}
    source: authored
```

Se nell'MVP è disponibile soltanto un attore, mantieni lo schema capace di descriverne due, ma marca il secondo `not_implemented`; non presentare un duello fittizio come motion capture di due persone. I nomi delle fasi qui sopra sono esemplificativi e non descrivono necessariamente la reference YouTube.

## Piano di implementazione, in ordine

1. Ispeziona repository, ambiente, Python, disponibilità di Blender/ffmpeg e GPU. Registra versioni, licenze e limitazioni. Crea un progetto isolato con README e installazione ripetibile; se non hai rete, usa ciò che è già installato senza simulare download riusciti.
2. Implementa parser e validatore dello schema: intervalli ordinati in `[0,1]`, attori e articolazioni esistenti, contatti coerenti, coordinate e unità esplicite, errori chiari. Fornisci esempi validi e non validi.
3. Implementa un generatore deterministico di pose canoniche per l'MVP: un rig articolato semplice e una breve sequenza con ingresso, contatto simulato, spostamento e uscita. Aggiungi interpolazione temporale senza salti grossolani; non spacciare la sequenza sintetica per estratta da un video.
4. Implementa `edit` per almeno due comandi ristretti, ad esempio `rallenta fase ingresso del 20%` e `aumenta ampiezza fase uscita del 15%`. Genera una nuova versione della specifica, senza alterare l'originale, e produci un diff leggibile dei parametri/fasi cambiati. Conserva invarianti dei contatti oppure segnala un conflitto.
5. Genera un'anteprima da riga di comando, preferibilmente MP4 o GIF, e salva anche movimento canonico, specifica, manifesto delle dipendenze e report di validazione. Se Blender non è disponibile, crea un fallback minimale per verificare dati e frame senza sostenere di avere prodotto un render 3D completo.
6. Solo dopo l'MVP integra un input video locale: estrai frame e pose 2D con rtmlib per video disegnati; su video reale valuta GVHMR se GPU/licenze/asset lo permettono. Stabilisci soglie di confidenza; esponi i keyframe dubbi da correggere. Per la profondità monoculare, implementa un fitting guidato da vincoli o marca esplicitamente le coordinate inferite.
7. Se affronti due attori, conserva identità e coordinate di scena distinte; testa distanze, presa, intersezioni e appoggi. Non basarti sulla sola distinzione sinistra/destra dello schermo se i soggetti si incrociano: il percorso a due personaggi del repository citato assume che non si scambino lato. Non dichiarare supporto generale a proiezioni o prese ravvicinate senza test.

Puoi definire una CLI simile a `validate`, `build`, `edit`, `render`, `compare`; specifica i comandi reali nel README. Non implementare comandi vuoti che fingano completamento. Mantieni le dipendenze opzionali separate dal percorso CPU.

## Test di accettazione

* Test automatici: lo schema valido passa; intervalli sovrapposti, articolazioni sconosciute o contatti con attori inesistenti falliscono con messaggi utili.
* Test delle varianti: una modifica all'uscita cambia il solo intervallo/parametro pertinente; le fasi di ingresso e contatto restano identiche nei dati e i file originali non vengono sovrascritti.
* Test numerici: nessun frame mancante, NaN o salto macroscopico della radice; lunghezze ossee costanti nel rig; controlli espliciti di piede fermo durante il supporto e distanza dei punti di contatto. Definisci soglie e motivale nel report invece di assumerle universali.
* Test visivi: salva almeno un'anteprima originale e una variante con stessa camera, durata annotata e colori distinti per attore. Se hai un video locale, crea un confronto sincronizzato e annota quali fasi divergono; in assenza di input non dichiarare questo test superato.
* Test di portabilità: mostra che la stessa specifica produce almeno due visualizzazioni, per esempio stick figure e low-poly/pixelato, senza cambiare la definizione della tecnica.

## Consegna richiesta

Consegna repository o directory del PoC, README con istruzioni esatte, specifica d'esempio, codice, test e output di anteprima. In un resoconto finale indica: cosa è stato eseguito davvero; comandi/test e relativo esito; se il movimento deriva da video reale, disegno o dati sintetici; dipendenze hardware e licenze; limiti osservati; differenza effettiva tra originale e variante; passi necessari per estendere il PoC a due attori e a un video disegnato come la reference. Se la fase video o 3D non è stata eseguita, dichiaralo chiaramente.

### Fonti tecniche da leggere prima di integrare backend esterni

* [mixamo-llm-mocap: pipeline e vincoli per due personaggi](https://github.com/squall01337/mixamo-llm-mocap/blob/main/docs/PIPELINE.md)
* [rtmlib: modelli, API e note sulle licenze dei pesi](https://github.com/Tau-J/rtmlib)
* [GVHMR: demo e codice](https://github.com/zju3dv/GVHMR)
* [ExMR: demo, esportazioni e requisiti](https://github.com/twehrbein/ExMR)

