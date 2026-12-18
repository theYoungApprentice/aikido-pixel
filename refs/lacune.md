# Lacune e limiti della consegna

## Non utilizzare questi file come certificazione anatomica
La raccolta è **parziale**. Una media di ROM o un massimo osservato in un piccolo campione non dimostra l’impossibilità anatomica di una posa al di fuori del valore. I limiti prescritti di un modello non sono misure passive; Rajagopal dichiara la loro modificabilità e la mancata validazione fuori dal range studiato.

`non trovato` significa “nessuna evidenza pertinente verificata in questa ricerca”, **non** che la letteratura non contenga quel dato.

## 1. Estremi direzionali richiesti non trovati
Per ciascuna voce, il CSV contiene segnaposto attivo/passivo ove necessario.

- **Spalla:** flessione/estensione, abduzione/adduzione, rotazione interna/esterna a braccio basso ed elevato, abduzione/adduzione orizzontale; range scapola-dipendenti e limiti passivi: **non trovato**.
- **Gomito:** flessione/estensione attive e passive: **non trovato**. “Wrist position” in Akhter non equivale a una tabella del gomito in gradi clinici.
- **Avambraccio:** pronazione/supinazione attive/passive, con zero e posa misurati: **non trovato**.
- **Polso:** flessione/estensione, deviazione radiale/ulnare attive/passive: **non trovato**.
- **Mano:** MCP/PIP/DIP e opposizione pollice, pose articolate durante prese: **non trovato**.
- **Anca:** misure passive per le sei direzioni recuperate; valori attivi primari e funzione quantitativa dei limiti rispetto al ginocchio: **non trovato**. Per il passivo non è stato completato il mapping a una coordinata firmata del rig.
- **Ginocchio:** flessione e iperestensione passive recuperate; estensione attiva, misure attive primarie e rotazione assiale passiva indipendente in flessione: **non trovato**.
- **Caviglia:** dorsiflessione/flessione plantare passive recuperate con ginocchio a circa 45°; attivo primario, inversione/eversione isolate attive/passive e curva rispetto al ginocchio: **non trovato**. Valgus/varus compositi sono conservati con nomi distinti.
- **Punta del piede:** MTP attiva/passiva misurata: **non trovato**; trovati soltanto limiti prescritti dei modelli.
- **Lombare:** sei estremi direzionali attivi/passivi: **non trovato** nei testi accessibili. Ng: protocollo ma non risultati numerici; Bible: valori ADL non accettati come limiti.
- **Toracica:** trovato solo arco sagittale T1–L1 in campione clinico, con posizionamento supino; flessione/estensione da neutro, flessione laterale e rotazione assiale, norme sane attive/passive: **non trovato**.
- **Cervicale:** ampiezze attive primarie C0–T1 e segmentali nelle tre famiglie di movimento recuperate; estremi separati rispetto a neutro, lateralità degli estremi e PROM: **non trovato**.
- **Testa:** ampiezze attive C0–C1 recuperate; limiti separati da neutro/passivi e mapping del giunto del rig: **non trovato**.
- **Bacino:** limiti anatomici dell’orientamento globale non definiti dalla richiesta; non assegnati arbitrariamente.

## 2. Fonti prioritarie incomplete
- **Wu 2002/2005:** aperti metadati e pagina ufficiale ISB; testo delle raccomandazioni, figure e assi: **non verificato sul testo**. Nessuna convenzione dettagliata attribuita a ISB.
- **AAOS / Norkin & White:** non recuperate tabelle originali e protocollo; non citati numeri mnemonici. Norkin & White: edizione, pagine e testo non verificati.
- **Boone & Azen 1979:** abstract e riferimenti recuperati; tabelle originali non recuperate. Roaas li confronta e descrive il diverso protocollo, ma quei dati non sono trattati come letti nell’originale.
- **Soucie et al. 2011:** abstract/metadati accessibili, tabelle originali non recuperate; include bambini oltre agli adulti, quindi non è stato adottato l’intero campione come adulto.
- **Roaas & Andersson 1982:** testo recuperato, ma riguarda **anca, ginocchio e caviglia**, non la colonna. Colonne della tabella 1 appiattite e ambigue: usati soltanto numeri espliciti nella sezione RESULTS; valori per lato della tabella non trascritti.

## 3. Modelli OpenSim
- **Arnold 2010:** letti metodi e range prescritti nell’articolo. `.osim` originale/repository ufficiale specifico: **non recuperato**. I numeri in `limiti_modelli.csv` non sono estratti dal file.
- **Holzbaur 2005:** riferimento/abstract aperti; file `.osim`, limiti coordinate, convenzioni della spalla e licenza specifica: **non recuperati/verificati**.
- **Rajagopal 2016:** repository e articolo aperti; pagina GitHub del file senza XML, tentativo byte non riuscito; endpoint raw senza testo utile. Nessun `.osim` salvato e nessuna estrazione coordinate dichiarata. Range inferiori letti dall’articolo, range superiori: **non trovato**.
- Range del modello non hanno tipo attivo/passivo: sono in un CSV separato invece di falsificare l’enumerazione `tipo` del CSV richiesto.
- Non sono state verificate le proprietà XML `range`, `clamped`, `locked`, le funzioni degli assi e le coordinate dipendenti; quindi non si può certificare la validità di un’estrazione completa.

## 4. Limiti dipendenti dalla posa / arti marziali
**Akhter & Black 2015 trovato e letto nel testo del PDF via lettore**, sito ufficiale PosePrior aperto. Include persone flessibili come ginnasti e praticanti di arti marziali, un protocollo di stretching e campionamento condizionato dalla posa; non distingue un campione aikido/judo né pubblica una tabella clinica AROM/PROM completa. Numero, età, sesso dei partecipanti e soglie passive per i DOF del rig: **non trovato** nel contenuto verificato.

Dati/binari e modello appreso non scaricati: il testo dice disponibili per ricerca e la licenza di ridistribuzione non è stata verificata. Non sono stati ricavati limiti assiali da sole posizioni degli endpoint.

Fonti normative specifiche aikido/judo: **non trovato**. Questa parte facoltativa non è stata completata.

## 5. Accesso e file
Sono state possibili letture di URL pubblici, non un download generalizzato di repository/PDF. Il lettore di `.osim` non ha fornito byte originali. Non sono stati aggirati paywall o accessi riservati. File sorgente scaricati in `files/`: **nessuno**.

La cartella è generata come `/home/user/output/refs/`: non era presente un repository di progetto identificabile nel percorso di lavoro. È pronta da copiare come `./refs/`; non affermo di aver modificato il tuo repository.
