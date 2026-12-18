# Convenzioni, zeri, segni e metodi

## Stato della verifica
**Non è una mappatura ISB completa e non è una configurazione pronta per il validatore.** Non sono stati recuperati il corpo dei testi Wu 2002/2005 e le loro figure degli assi: assi, sequenze, zeri e segni ISB sono quindi **non verificati sul testo**. La pagina ISB e i metadati degli articoli sono stati aperti, ma non dimostrano le convenzioni dettagliate.

Riferimenti identificati: Wu G, et al. ISB recommendation on definitions of joint coordinate system of various joints for the reporting of human joint motion—part I: ankle, hip, and spine. *Journal of Biomechanics*. 2002; volume/pagine non verificati sul testo. [DOI](https://doi.org/10.1016/S0021-9290(01)00222-6); Wu G, et al. ISB recommendation on definitions of joint coordinate systems of various joints for the reporting of human joint motion—Part II: shoulder, elbow, wrist and hand. *Journal of Biomechanics*. 2005; volume/pagine non verificati sul testo. [DOI](https://doi.org/10.1016/j.jbiomech.2004.05.042). Pagine bibliografiche identificate, NON figure/convenzioni verificate.

## Come leggere limiti.csv
- Ogni riga numerica riguarda **una direzione clinica** e **una statistica di fondo corsa**: media, minimo osservato tra soggetti o massimo osservato tra soggetti. Non è l’intervallo completo di una coordinata e non è un limite anatomico universale.
- `massimo_gradi` contiene quella statistica di fondo corsa; `minimo_gradi = non trovato` (eccetto il ginocchio, zero esplicitamente definito) evita di inventare lo zero o il bordo opposto. I campi non devono essere passati direttamente a un controllo `min <= q <= max`.
- `direzione_positiva` significa solo “misura positiva della direzione nominata”. Flessione ed estensione sono righe diverse e NON condividono automaticamente il segno del rig.
- Per l’iperestensione del ginocchio la fonte usa segni negativi: nel CSV è riportata la **magnitudine positiva derivata invertendo il segno**, esplicitamente nelle note.
- Le righe senza numeri sono segnaposto per il **tipo cercato** (attivo o passivo), non classificazioni di una misura trovata.
- `bilaterale` significa dati testuali aggregati sui due lati. Non sono due campioni indipendenti né limiti specifici destri/sinistri. Roaas non rileva differenze statisticamente significative fra i lati.

## 1. Roaas & Andersson 1982 — misure passive
Tutti i movimenti sono misurati con goniometro ordinario, una volta per lato, da un unico esaminatore, arrotondando ai 5°. La fonte richiama nomenclatura e tecniche AAOS 1965, ma non riproduce gli assi goniometrici completi: non li ricostruisco dal richiamo. Campioni: 105 uomini per l’anca, 90 per il ginocchio, 96 per la caviglia; età 30–40 anni, selezione casuale da Göteborg, senza lesione/malattia precedente delle articolazioni incluse.

- **Anca, flessione:** supino; anca opposta flessa sull’addome e trattenuta dal soggetto. Posizione del ginocchio omolaterale, zero preciso, asse e segno matematico: **non trovato** nel testo.
- **Anca, estensione, rotazione interna/esterna:** prono, ginocchio flesso. Angolo esatto del ginocchio, zero e assi matematici: **non trovato**. Non applicare a una misura con anca flessa o ginocchio esteso senza verifica.
- **Anca, abduzione/adduzione:** supino, ginocchio esteso; zero e assi esatti: **non trovato**.
- **Ginocchio, flessione/estensione:** supino; estensione completa = 0°; flessione a partire da questo zero; iperestensione negativa. Asse anatomico dettagliato e posa dell’anca: **non trovato**.
- **Caviglia tibiotalare, dorsiflessione/flessione plantare:** supino, ginocchio leggermente flesso, circa 45°. La fonte chiama dorsiflessione “extension” e flessione plantare “flexion”: non confonderle con l’estensione della punta del piede. Zero e asse goniometrico esatto: **non trovato**.
- **Piede, valgus/varus:** valgus combina eversione, pronazione, abduzione e dorsiflessione; varus combina inversione, supinazione, adduzione e flessione plantare. Non sono valori di inversione/eversione isolata.

## 2. Modelli Arnold 2010 e Rajagopal 2016
### Arnold
Assi dei segmenti in posizione anatomica: x anteriore, y superiore, z verso destra; origine del bacino fra le ASIS, ASIS e tubercoli pubici nel piano frontale yz. Metatarsofalangea e sottotalare sono cerniere; l’asse MTP è ruotato di 8° rispetto alla descrizione Inman. Si tratta di definizioni del MODELLO, non di una conferma della convenzione ISB.

- **Anca:** tre coordinate; flessione/estensione, abduzione/adduzione, rotazione interna/esterna. Nel CSV modelli si assume positività per flessione, adduzione, rotazione interna, traducendo i nomi delle direzioni in intervalli firmati: **trasformazione dichiarata, non lettura del segno XML**.
- **Ginocchio:** una coordinata indipendente; 0° = estensione completa. Traslazioni e rotazioni assiali/varo-valgo derivate dalla flessione con equazioni Walker: non sono DOF indipendenti.
- **Caviglia:** cerniera tibia–talus, una coordinata dorsiflessione/flessione plantare. **Sottotalare** e **MTP** sono coordinate diverse. Il modello non autorizza a far ruotare lo stesso giunto liberamente sui tre assi.

### Rajagopal
Assi anatomici x anteriore, y superiore, z verso destra; orientamento del bacino ZXY fisso al bacino, con zero quando ASIS e tubercoli pubici sono nel piano yz. Anca: ZXY fisso al femore (flessione, adduzione, rotazione). Ginocchio: flessione principalmente intorno a Z fisso al femore, con traslazioni e rotazioni accoppiate.

- **Colonna del modello:** testa e torso sono **un unico segmento rigido**, con rotazioni torso-fixed ZXY denominate estensione lombare, bending e rotazione. Non rappresenta separatamente lombare, toracica, cervicale e testa.
- **Spalla:** ZXY fisso all’omero, denominate flessione, adduzione e rotazione. Il modello non cattura la cinematica scapolare dettagliata; non va interpretato come una gleno-omerale isolata con scapola mobile misurata. Zeri clinici e segni XML non estratti: **non trovato**.
- **Gomito:** cerniera ulna–omero. **Pronosupinazione:** cerniera radio–ulna denominata pronazione. Zero goniometrico, segni XML e range superiori verificati: **non trovato**.
- **Polso:** universale a due DOF, ZX fisso alla mano: flessione e deviazione ulnare. La seconda coordinata è chiamata ulnare, non radiale; non ricavare il segno da una tabella diversa.
- **Punta del piede:** cerniera MTP per flessione/estensione; non è la flessione plantare tibiotalare.
- **Mano e dita:** nessun limite di posa articolata verificato. La mano è un segmento del modello, non una tabella completa MCP/PIP/DIP/pollice.

## 3. Colonna cervicale — Zhou et al.
Misure volontarie attive agli estremi confortevoli, quasi statiche in piedi; CT per geometria e doppia fluoroscopia per posa, registrazione 2D/3D. Sono **ampiezze tra due estremi**: non sono disponibili nel contenuto recuperato i due limiti relativi a una posa neutra per tutte le direzioni.

- **C0–C1/C1–C2:** origini al punto medio dei centroidi delle superfici articolari destra/sinistra. Direzione superiore C0 perpendicolare al forame magno; C1 parallela alla superficie articolare dell’arco anteriore; C2 parallela all’asse dell’odontoide.
- **C2–T1:** origini ai centroidi delle impronte discali superiori/inferiori; direzione anteriore tangente al profilo convesso dell’endplate nel sagittale. Sequenza di decomposizione completa e segni per un rig: **non trovato** nel testo letto.
- **Cervicale intera:** C0–T1 non equivale necessariamente a testa rispetto al torso: Zhou segnala esplicitamente questa differenza nelle tabelle comparative Anderst.

## 4. Colonna toracica — Morita et al.
ROM sagittale T1–L1 e segmenti T1/T2 fino a T12/L1. CT supina con cuscini per flessione/estensione; angoli cifotici riferiti al bordo superiore di ciascun corpo vertebrale, metodo tipo Cobb; ROM = angolo in flessione − angolo in estensione. Non è la rotazione del giunto “colonna” rispetto al bacino né un limite da neutro.

La classificazione `passivo` in `ampiezze_colonna.csv` è **inferita dal protocollo di posizionamento mediante cuscini**, non da un’esplicita etichetta AROM/PROM. Il campione è clinico; la fonte dice che la posa supina non permetteva necessariamente la massima flessione/estensione.

Lombare: Ng et al. descrive inclinometro per flessione, estensione e flessione laterale, rotametro per rotazione assiale e vincolo del bacino in piedi; i valori normativi non sono stati recuperati. Bible et al. misura ROM attiva con elettrogoniometro/torsiometro, ma l’abstract riporta soprattutto ROM nelle attività quotidiane: non trasformate in limiti anatomici.

## 5. Accoppiamenti e dipendenze verificati
1. **Posa omero → configurazioni ammesse avambraccio:** Akhter & Black campionano movimenti dell’avambraccio mantenendo fisso il braccio in varie posizioni orizzontali/verticali. Il prior dipende dalla posizione dell’osso padre. È un vincolo appreso, non un insieme di soglie passive dell’omero.
2. **Posizione gomito → posizione endpoint polso:** in Akhter & Black “wrist position” è la posizione dell’endpoint scheletrico; non significa ROM di flessione/estensione del carpo. La rappresentazione con sole posizioni ossee non misura la rotazione non osservata intorno all’asse dell’osso.
3. **Flessione ginocchio → rotazioni/traslazioni tibia e cinematica patella:** vincoli nei modelli Arnold e Rajagopal, non DOF liberi indipendenti.
4. **Anca–ginocchio/biarticolari:** Arnold e Rajagopal descrivono problemi delle fibre/passività muscolari, dipendenti dalla combinazione di pose; Rajagopal esplicita flessione anca con ginocchio esteso nel semimembranoso. Non fornisce una soglia di ROM da convertire in limite condizionale.
5. **Protocollo caviglia ↔ ginocchio:** Roaas misura con circa 45° di flessione del ginocchio; è una condizione di misura, non la prova di una funzione numerica di dipendenza.
6. **Accoppiamenti cervicali:** Zhou misura movimenti principali e accoppiati in FE/LB/AT; non trasformo la loro presenza in una formula per limiti passivi.

Scapola ↔ elevazione/rotazione dell’omero e curva quantitativa anca ↔ flessione del ginocchio: **limiti numerici affidabili non trovati**. Non ho aggiunto un rapporto scapolo-omerale o una soglia mnemonica.

## 6. Copertura del rig di 18 giunti — interpretazione progettuale, non fonte
- Bacino globale: posizione/orientamento rispetto al mondo non ha un “limite articolare” identico a quello di un’anca.
- Un solo giunto “colonna” non permette di verificare separatamente lombare e toracica; serve una definizione della rotazione aggregata o segmenti aggiuntivi.
- “Collo” e “testa” non devono ricevere entrambi la ROM C0–T1: sarebbe un doppio conteggio.
- Spalla: distinguere omero/torso da omero/scapola; il rig senza scapola richiede una convenzione esplicita.
- Avambraccio: distinguere rotazione radio–ulna da rotazione assiale dell’omero e dalla rotazione del polso.
- Caviglia e punta: distinguere tibiotalare, sottotalare e MTP; mano rigida non valida la posa delle dita.
- Per destra/sinistra: usare trasformazioni speculari dei sistemi locali, non semplicemente copiare il segno Euler.

Nessuna di queste scelte è stata applicata al progetto o ai suoi file.
