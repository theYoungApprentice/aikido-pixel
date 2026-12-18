# Convenzioni — spalla, gomito, avambraccio e polso

Consultazione: 2026-12-15. Questa è un’integrazione autonoma: nessun file preesistente in `refs/` è modificato. Non è una configurazione pronta per un validatore 3D.

## Come leggere limiti.csv

* Le colonne coincidono con quelle del CSV padre. `massimo_gradi` ospita la statistica di fondo corsa della direzione nominata, non necessariamente il massimo ammesso di una coordinata. `minimo_gradi=non trovato` evita di inventare un secondo estremo.
* Le direzioni sono ampiezze cliniche, positive nel verso nominato. Non costituiscono una prescrizione del segno del rig. Per l’estensione del gomito il segno originale non è recuperabile con certezza dalla tabella testuale: le cifre visibili sono conservate con avvertenza, non firmate arbitrariamente.
* `tipo`: attivo, passivo, non specificato. Nessuna attribuzione attivo/passivo per analogia. Ogni riga dichiara misura, statistica, posa e popolazione nelle note.
* Media, SD e percentile non sono limiti anatomici individuali. P5 e P95 sono registrati come due statistiche di fondo corsa, non come minimo e massimo della coordinata.
* Tutte le righe hanno `uso_automatico=no`. Le righe Schiefer sono supplementari e non soddisfano un criterio rigoroso di campione sano senza deficit. Le righe mancanti restano `non trovato`.

## Misurato, derivato e prescritto

* Misurato: endpoint clinici e loro statistiche pubblicate nelle tabelle aperte.
* Derivato: eventuali somme, differenze o cambio di segno/offset devono essere etichettati, con formula e origine. Non sono inserite coordinate derivate nel CSV. Gli archi IR+ER di Vairo non diventano un singolo endpoint.
* Prescritto da un modello: i cinque intervalli attuali sono stime del progetto, conservate solo in `conflitti.md`. Nessun `.osim` o limite di Holzbaur è stato estratto; nessuna stima del progetto è promossa a misura biologica.

## Protocolli e zero

### Gomito e avambraccio: Zwerus

[Goniometria e tabella 2 di Zwerus](https://pmc.ncbi.nlm.nih.gov/articles/PMC6555111/?report=xml): flessione con spalla a 0° anteflessione/abduzione e avambraccio massimamente supinato; estensione con spalla a 90° anteflessione e 0° abduzione, medesima supinazione. Pronazione/supinazione con gomito a 90° e braccio fissato manualmente al tronco. aROM volontario, pROM con supporto dell’esaminatore. Il testo dice che il pROM è più negativo in estensione; la conversione firmata non è verificata perché il rendering perde i segni meno. Non interpretare “8” come deficit di estensione positivo.

### Spalla: Vairo e Roy

[Tabella 1 di Vairo](https://pmc.ncbi.nlm.nih.gov/articles/PMC3475119/): supino, ginocchia flesse; ER0 con omero lungo tronco e gomito a 90°; IR90/ER90 con omero abdotto a 90° e gomito a 90°. Le misure riguardano il complesso della spalla, non una gleno-omerale isolata. La stabilizzazione scapolare non è esplicitata; il contributo scapolare non è quantificato. La CAD è una distanza in cm tra epicondilo laterale e acromion controlaterale: non esiste conversione verificata in gradi.

[Roy, Range of Motion](https://pmc.ncbi.nlm.nih.gov/articles/PMC2663552/): ER0 attivo da seduto, omero a 0° abduzione e gomito a 90°. IR90/ER90 passivi da supino, abduzione frontale 90° e gomito 90°, stop alla prima resistenza. Scapola stabilizzata per IR, non per ER. IR stabilizzato è più controllato ma non dimostra da solo isolamento perfetto della gleno-omerale. Il sottocampione della tabella 3 è di 130 soggetti, non l’intera coorte di 294.

### Polso: Fan e Schiefer

[Fan, metodi e tabella 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC6692155/): spalla neutra, gomito a 90°, misure in supinazione completa, neutro e pronazione completa. Flesso-estensione riferita ad avambraccio/terzo metacarpo; deviazioni riferite al neutro con capitato quale centro approssimato. Non specifica attivo/passivo. È ROM del polso complessivo, non radiocarpica isolata.

[Schiefer](https://pmc.ncbi.nlm.nih.gov/articles/PMC4433057/): pROM degli arti, IMU CUELA e tre valutazioni cliniche simultanee; neutral-zero inizializzato sulla posa di partenza. Riportiamo separatamente Meas1, Meas2 e Meas3: non le fondiamo e non usiamo le colonne di riferimento bibliografico come dati primari. Il campione ammette deficit minori. Il testo segnala effetti dell’esaminatore, artefatti cutanei e errori di inizializzazione, soprattutto al gomito. Posa articolare quantitativa completa per ciascun movimento: non trovata nel testo.

## ISB Wu 2005 Part II: verifica incompleta

[ISB Standards](https://isbweb.org/activities/standards) e [DOI Wu 2005](https://doi.org/10.1016/j.jbiomech.2004.05.042): corpo delle raccomandazioni non recuperato integralmente nei tentativi documentati. Assi locali, landmark completi, sequenza Euler e zero ISB: non trovato/verifica non completata. Non presentiamo una convenzione presunta come verificata su Wu.

Per un confronto firmato con il rig occorrono separatamente: segmenti e frame locali, neutral pose, sequenza e ordine delle rotazioni, verso positivo di ciascun lato, offset/unwrapping della pronosupinazione, trattamento della scapola e rotazioni dipendenti dalla posa. Questa è una lista di requisiti tecnici, non una trascrizione dello standard ISB.

## File e licenze

Nessun PDF, dataset o file sorgente di modello è scaricato o redistribuito. Vairo e Roy dichiarano CC BY 2.0; Schiefer CC BY 4.0. Per Fan e Zwerus non è stata verificata una licenza di redistribuzione del PDF. Le fonti sono consultate in testo, non copiate nella consegna. Il registro distingue integralità della fonte pertinente da mero accesso a metadati.
