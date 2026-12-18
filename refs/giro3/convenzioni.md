# Giro 3 — convenzioni e misure in vivo

Consultazione: 2026-12-15. File dei due giri precedenti letti e non modificati. Questo giro aggiunge evidenze, non sostituisce le stime o rifà le tabelle precedenti. Nessun PDF salvato, nessun aggiramento di paywall.

## A. Wu 2005 Part II: testo integrale non recuperato

Riferimento richiesto: Wu G, van der Helm FCT, Veeger HEJ, et al. ISB recommendation on definitions of joint coordinate systems of various joints for the reporting of human joint motion—Part II: shoulder, elbow, wrist and hand. J Biomech. 2005;38(5):981–992. DOI 10.1016/j.jbiomech.2004.05.042.
URL: https://doi.org/10.1016/j.jbiomech.2004.05.042

Sono stati aperti il sito ISB, il DOI, OpenAlex e record dei repository VU/UTwente/handle istituzionale. I record non hanno fornito il corpo integrale. Le ricerche pubbliche Google/Bing e i tentativi sulla pagina dell’autore Karduna non hanno prodotto una copia leggibile. OpenAlex non ha un contenuto PDF/XML disponibile per Wu nel record consultato. Non considero un flag di disponibilità o un record istituzionale equivalente alla lettura.

| Elemento richiesto sul testo originale Wu | Spalla: torace/clavicola/scapola/omero | Gomito: omero/avambraccio | Pronosupinazione: radio/ulna | Polso/mano |
|---|---|---|---|---|
| Origine di ogni frame | non trovato | non trovato | non trovato | non trovato |
| Assi e landmark completi | non trovato | non trovato | non trovato | non trovato |
| Sequenza di rotazioni | non trovato | non trovato | non trovato | non trovato |
| Posizione neutra/zero | non trovato | non trovato | non trovato | non trovato |
| Versi positivi lato destro | non trovato | non trovato | non trovato | non trovato |
| Versi positivi lato sinistro | non trovato | non trovato | non trovato | non trovato |

Nessuna convenzione del rig è completata da memoria. I dettagli seguenti sono descrizioni di fonti secondarie effettivamente lette, non estrazione diretta da Wu.

## Fonte secondaria letta: van den Hoorn 2024

van den Hoorn W, Lavaill M, Cutbush K, Gupta A, Kerr G. Comparison of Shoulder Range of Motion Quantified with Mobile Phone Video-Based Skeletal Tracking and 3D Motion Capture—Preliminary Study. Sensors. 2024;24(2):534. doi:10.3390/s24020534.
URL: https://pmc.ncbi.nlm.nih.gov/articles/PMC10818695/
Localizzazione: Materials and Methods 2.2/2.4; figura 2 e relativa didascalia.

* Landmark toracici: C7, T8, incisura sternale, xifoide. Nel frame rinominato degli autori, Z congiunge il punto medio xifoide/T8 al punto medio incisura/C7. Y è normale al piano definito dal punto medio xifoide/T8, incisura e C7. X è normale al piano Y/Z. Origine esplicita completa del frame toracico: non trovato nel testo consultato.
* Landmark omerali: epicondilo mediale, epicondilo laterale, centro glenoomerale stimato. Z congiunge punto medio degli epicondili al centro GH; X è normale al piano degli epicondili e centro GH; Y è normale al piano Z/X. Origine esplicita del frame omerale: non trovato nel testo.
* Il centro GH è stimato con un pivot funzionale: non è un’origine anatomica direttamente palpata. Questo dettaglio non viene presentato come prescrizione originale ISB.
* Gli autori rinominano/scambiano Y e Z rispetto a ISB per il sistema Vicon: frame globale destrogiro con Z verso l’alto, X avanti, Y a sinistra; assicurano Y a sinistra per torace e omero. La didascalia descrive un braccio sinistro; lo studio include spalle di entrambi i lati. Non deriva da questo una tabella completa di segni clinici destra/sinistra.
* Gli autori riferiscono a ISB una decomposizione Y–X–Y; con i loro assi la usano come Z–X–Z. Primo angolo: piano di elevazione; secondo: elevazione; terzo: rotazione interna/esterna. È un’affermazione della fonte secondaria, non verificata sul corpo originale Wu.
* Zero articolare, verso positivo preciso del terzo angolo per ciascun lato e sistemi completi di scapola/clavicola/radio/ulna/mano: non trovato in questa fonte. Le sequenze Cardan alternative ZYX/ZXY usate per il confronto della misura non sono sostituite alla raccomandazione originale.

Le stime 2D di pose e i valori ricavati da regressioni/modelli di correzione non diventano dati normativi nel CSV.

## B. Convenzioni cliniche dei dati aggiunti

* GRASP, https://doi.org/10.1186/s40634-021-00352-z: seduto, passivo, goniometro. Abduzione nel piano coronale. Rotazioni a 45° di abduzione e gomito a 90°; avambraccio parallelo al pavimento = rotazione 0. GH operativo con scapular pinch; FS è complesso intero. Fermarsi a stop fermo e avvio del movimento scapolare nella misura GH. Mantenimento attivo della posa alla lettura non riclassifica la misura come aROM.
* Lobbos, https://pmc.ncbi.nlm.nih.gov/articles/PMC11740702/: attivo, in piedi, goniometro digitale; abduzione frontale; IR/ER a 90° di abduzione e gomito a 90°. Bacino neutro/tilt evocati sono condizioni differenti; angolo dei tilt non misurato. Nessun isolamento GH. La flesso-estensione in tabella è aggregata: non ricaviamo un endpoint di estensione sottraendo valori di altre fonti.
* Lim, https://pmc.ncbi.nlm.nih.gov/articles/PMC4668148/: pROM di adduzione orizzontale, iPhone/inclinometro; spalla e gomito flessi 90° costituiscono SHA 0°. Supino con stabilizzazione manuale oppure lato testato sul lettino con stabilizzazione dal peso. Stop alla prima resistenza. Questo zero è clinico, non Euler ISB, e l’ampiezza non è misurata dalla posa di abduzione frontale.
* Toyoda 2025, https://pmc.ncbi.nlm.nih.gov/articles/PMC12208691/: ImageJ, supino, nove pose; attivo/passivo non esplicitato. Angolo scapolare non misurato. Le etichette 1st/2nd restano tali: non assegniamo 0°/90° da conoscenza convenzionale. 3rd è esplicitamente 90° di flessione; abd30/abd60, hf30/hf60 e flex30/flex60 sono pose, non endpoint di abduzione/adduzione/flessione.
* Toyoda 2021, https://www.jstage.jst.go.jp/article/rika/36/3/36_403/_pdf: titolo/abstract inglese dicono passivo; tabella 1 p.406 leggibile. Corpo giapponese estratto incompletamente: non dichiarato letto per intero, stabilizzazione/zero/posa completa restano non verificati. Questi dati non vengono assimilati a quelli 2025.

## Ritmo scapolo-omerale misurato in vivo

I rapporti sono adimensionali; non sono inseriti nelle colonne minimo_gradi/massimo_gradi. Distinguiamo acquisizione sperimentale in vivo da limiti prescritti o simulati da modelli. La geometria soggetto-specifica CT di Kwon è utilizzata per registrare immagini fluoroscopiche del movimento realmente eseguito, non per prevedere un ROM anatomico. Se “escludere modelli” viene inteso come esclusione di qualunque ricostruzione geometrica, usare solo Ludewig e non Kwon.

### Ludewig 2009: misura ossea diretta

Ludewig PM, Phadke V, Braman JP, Hassett DR, Cieminski CJ, LaPrade RF. Motion of the Shoulder Complex During Multiplanar Humeral Elevation. J Bone Joint Surg Am. 2009;91(2):378–389. doi:10.2106/JBJS.G.01483.
URL: https://pmc.ncbi.nlm.nih.gov/articles/PMC2657311/
Localizzazione: Materials and Methods; Results: Scapulohumeral Rhythm; Discussione. Corpo letto; appendice esterna non aperta.

Popolazione: 12 adulti sani (7 uomini/5 donne), età 29.3 ±6.8 anni, range 22–41; 7 spalle dominanti e 5 non dominanti. Esclusi dolore/patologia/trauma pertinente. Sensori elettromagnetici su pin ossei di clavicola, scapola e omero, più sensore sternale. Elevazione attiva e abbassamento nei piani frontale, scapolare (40° anteriore al frontale) e sagittale; gomito esteso e pollice in alto; movimento sotto controllo di velocità.

Rapporto GH-elevazione / rotazione scapolo-toracica verso l’alto, calcolato dalla variazione tra riposo e massimo considerato:

| Piano | Salita, rapporto pubblicato | Discesa, rapporto pubblicato | DS del rapporto |
|---|---|---|---|
| Frontale/abduzione | 2.1:1 | 2.1:1 | non trovato |
| Scapolare | 2.2:1 | 2.2:1 | non trovato |
| Sagittale/flessione | 2.4:1 | 2.3:1 | non trovato |

Le medie di elevazione GH riportate sono 36° a 30° toraco-omerali e 101° a 120° toraco-omerali; fra piani le differenze arrivano a 7°. Questi sono angoli a livelli di traiettoria, non massimi individuali di abduzione. Non stimiamo una scaption massima o un rapporto costante per tutta la traiettoria.

### Kwon 2021: fluoroscopia in vivo con registrazione CT

Kwon KY, Kim DS, Baik SH, Lee JW. Comparison of In Vivo Three-Dimensional Glenohumeral Positions and Scapular Kinematics between Young and Older Male Groups. Clin Orthop Surg. 2021;13(3):376–384. doi:10.4055/cios20238.
URL: https://pmc.ncbi.nlm.nih.gov/articles/PMC8380533/
Localizzazione: Methods, Acquisition of Fluoroscopic Images and 3D Bone Modeling; Results, Scapulohumeral Rhythm e Scapular Kinematics.

Popolazione: 20 uomini sani, 10 giovani (età media 27, range 20–32) e 10 anziani (61.2, range 55–65); spalla dominante. Esclusi sintomi/disordini e anomalie a visita, radiografia e ultrasuoni; esclusi lavori pesanti/gesti di lancio regolari. Seduti, elevazione attiva sul piano scapolare; fluoroscopia monoplanare 30 Hz e registrazione 3D–2D su geometria ossea individuale CT. Torace non incluso nella misura: possibile influenza della postura.

Formula pubblicata: SHR = (H−S)/S, con H incremento di elevazione omerale e S incremento di rotazione scapolare verso l’alto; incrementi H di 10°.

| Gruppo | SHR complessivo, media ± DS | SHR a 30–60°, media | DS a 30–60° |
|---|---|---|---|
| Giovani, n=10 | 2.622 ±0.931 | 2.237 | non trovato |
| Anziani, n=10 | 2.298 ±0.964 | 5.16 | non trovato |

Escursione media dal riposo al massimo raggiunto: rotazione scapolare verso l’alto 37.74° giovani / 41.44° anziani; tilt posteriore 16.79° giovani / 26.68° anziani. DS delle escursioni: non trovato. Angolo massimo toraco-omerale individuale: non trovato in tabella/testo numerico. Non digitalizziamo grafici e non imponiamo un rapporto universale 2:1.

## Interpretazione del CSV

Le colonne originali sono conservate nello stesso ordine e si aggiunge dev_std, in gradi. massimo_gradi contiene la statistica dell’endpoint della direzione nominata, non il massimo universale ammesso di un DOF; minimo_gradi rimane non trovato senza un estremo verificato. Ogni riga specifica media, DS, popolazione, posa, metodo e fonte. Nessun minimo è impostato automaticamente a 0 e nessun segno è trasferito al rig.

Misurato: goniometria/immagini di endpoint reali, statistiche pubblicate. Derivato: nessun endpoint ottenuto per sottrazione o trasformazione di coordinate. Prescritto/modellato: nessun limite di modello importato. Tutte le righe hanno uso_automatico=no. Le medie non sono limiti individuali; campioni piccoli o criteri di salute incompleti restano espliciti.
