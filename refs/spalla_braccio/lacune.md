# Lacune — arto superiore

Consultazione: 2026-12-15. “Non trovato” significa non verificato nelle fonti effettivamente aperte, non inesistenza di dati in letteratura.

## Copertura raggiunta

* Gomito flessione/estensione e avambraccio pronazione/supinazione: attivo e passivo, [Zwerus](https://pmc.ncbi.nlm.nih.gov/articles/PMC6555111/?report=xml), adulti sani 18–79 anni. Segno dell’estensione da verificare sull’originale leggibile; nessuna ricostruzione firmata accettata.
* Spalla: flessione, ER0, IR90 e ER90 attive/passive in [Vairo](https://pmc.ncbi.nlm.nih.gov/articles/PMC3475119/), giovani cadetti fisicamente attivi. Età minima individuale non riportata: non verificata restrizione rigorosa a soli ≥18 anni. Percentili attivi P5/P95 trascritti; le tabelle passive di percentili sono presenti nella fonte ma non interamente trascritte nel CSV.
* Spalla: ER0 attiva e IR90/ER90 passive in [Roy](https://pmc.ncbi.nlm.nih.gov/articles/PMC2663552/), sottocampione tabella 3 n=130. La fonte non valuta elevazione/flessione/scaption/abduzione.
* Polso: flessione, estensione, deviazioni radiale/ulnare in tre pose dell’avambraccio in [Fan](https://pmc.ncbi.nlm.nih.gov/articles/PMC6692155/), n=30 sani 23–30 anni; attivo/passivo non specificato.
* Passivo supplementare per spalla, gomito, avambraccio e polso in [Schiefer](https://pmc.ncbi.nlm.nih.gov/articles/PMC4433057/), n=20, campione che ammette deficit minori. Non usato come norma rigorosamente sana.

## Mancanze che bloccano una configurazione automatica

1. Wu 2005 Part II integrale: assi, landmark, sequenza delle rotazioni, segni e zero non verificati sul testo originale.
2. Spalla: endpoint angolari adulti sani di estensione, abduzione/adduzione e abduzione/adduzione orizzontali, attivi e passivi, non trovati nelle fonti integrali selezionate. La CAD in centimetri di Vairo non è convertita in angolo. L’abduzione a 90° nei protocolli è una posa, non il massimo di abduzione.
3. Polso: normativa esplicitamente attiva e normativa passiva in campione rigorosamente sano senza deficit non trovate in questa selezione. Fan non è riclassificato per inferenza; Schiefer resta supplementare.
4. Gleno-omerale isolata rispetto al complesso della spalla: nessuna decomposizione completa verificata; nessun ritmo scapolo-omerale numerico applicato.
5. Coordinate del rig: zero/segni/offset, frame locali, sequenza Euler e mapping destro/sinistro non disponibili. Gli endpoint non sono direttamente trasferibili.
6. Range prescritti `.osim` Holzbaur e conversione Xu: non estratti/verificati. Nessun valore del modello adottato.
7. Limiti condizionati dalla posa, contatto aikido/judo, carico, velocità, compensi del tronco, covarianza fra gradi di libertà e tolleranza clinica: non verificati.
   **Cercato nei modelli OpenSim pubblici e NON trovato** (2026-12-18, `estrai_osim_vincoli.py`,
   `vincoli_osim_estratti.csv`): su 47 modelli del repository `opensim-org/opensim-models` ci sono 18
   `CoordinateCouplerConstraint`, e **nessuno riguarda spalla o anca**. Sono 14 sul ginocchio (traslazioni di
   tibia e rotula in funzione della flessione, con spline a 6-12 punti) e 4 su corpi ausiliari del modello di
   polso. La dipendenza della rotazione assiale dall'elevazione — il dato che serve per `shoulder_3` e
   `hip_3` — in questo repository non c'è. Restano: gli articoli che la misurano (Haering 2014, Wang 1998,
   Engin & Chen), il modello Holzbaur dell'arto superiore che è distribuito altrove (simtk.org, non in questo
   repository), oppure una misura nostra con goniometro.
   **Pista individuata, non adottata** (2026-12-18, righe nuove in `registro_fonti.csv`): **McCully et al.
   2005** (PMID 16337527) misura la rotazione assiale **passiva a coppia nota** a 0° e 90° di elevazione nei
   piani coronale, scapolare e sagittale, n=16, convenzione ISB. È la forma esatta del dato che serve, ed è
   *passiva*, quindi omogenea con Roaas e Zwerus; riporta inoltre i valori **omero-toracici**, che sono il
   livello di astrazione giusto per un modello senza scapola come il nostro. Dall'abstract sono verificati
   disegno, campione e andamenti (effetto del piano significativo sulla rotazione interna P<.001 ma non
   sull'esterna P=.584; passivo > attivo; omero-toracico > gleno-omerale). **I numeri della Tabella I no**:
   l'articolo non è in PubMed Central (verificato con idconv) ed è a pagamento.
   Humphries, Cirovic & Shaheen 2017 (PMID 28777666) copre 60/90/120° su tre piani ma misura la gleno-omerale
   *isolata*: per noi è il livello sbagliato, utile come confronto.

   Perché conta, misurato sul nostro caso: `right_shoulder_3` va a fondo corsa (±90, da Rajagopal `arm_rot`)
   in 17 fotogrammi su 31, e in quei fotogrammi il braccio destro di tori sta a **75-90° di elevazione** —
   proprio la regione dove, secondo l'andamento di McCully, l'arco reale è *più ampio*. Il tetto costante
   morde dove un braccio vero è più mobile: non ci blocca un limite anatomico, ci blocca l'assenza
   dell'accoppiamento.

   Cautela sulla provenienza: la segnalazione che ha portato a queste due fonti attribuiva il secondo
   articolo a «Kolz / Lawrence», mentre gli autori verificati sono Humphries, Cirovic, Shaheen. Un errore su
   due articoli citati: è il motivo per cui questo registro distingue «aperto» da «citato».
8. Non trascritti tutti gli strati di età/BMI Zwerus, tutte le classi di età Roy, né tutti i percentili Vairo. La selezione di medie e percentili attivi è esplicita, non una tabella esaustiva della letteratura.

## Fonti parziali e non aperte integralmente

* Conte, Handedness influences passive shoulder range of motion in nonathlete adult women: identificato nel risultato PubMed; risultati numerici originali non aperti integralmente, nessun numero adottato.
* Macedo/Magee: abstract/riferimento nella ricerca precedente; identità DOI discordante con Conte, nessun numero adottato e nessun DOI ricostruito.
* Wu/Boone/Soucie/Holzbaur/Norkin-White: lo stato dell’artefatto padre aggiornato è mantenuto; non dichiarati recuperati per questa integrazione.

## Priorità successive

* Ottenere una copia autorizzata e leggibile di Wu Part II e della tabella Zwerus con segni preservati, senza aggirare paywall.
* Reperire tabelle primarie aperte per movimenti mancanti di spalla e polso, con attivo/passivo esplicito.
* Solo dopo il mapping del rig, costruire coordinate derivate firmate con formule tracciabili e test separati da questi riferimenti.
