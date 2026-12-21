# Riferimenti ROM — raccolta parziale, 15 dicembre 2026

## Risultato
Questa consegna non completa i limiti richiesti e non è pronta per un validatore anatomico. Conserva esclusivamente dati numerici rintracciati in contenuti effettivamente aperti, distingue dati misurati, derivati, prescritti e secondari, e segnala `non trovato` senza sostituirlo con stime.

## File
- `limiti.csv`: colonne richieste; 144 righe, di cui 36 con dati di fondo corsa passivo Roaas (12 direzioni × 3 statistiche), e 108 segnaposto. Non contiene intervalli firmati completi pronti all’uso.
- `conflitti.md`: valori affiancati e differenze, senza selezione di una fonte “giusta”.
- `convenzioni.md`: definizioni verificate e punti non verificati; mapping del rig non applicato.
- `lacune.md`: copertura incompleta per DOF, fonti e file originali.
- `limiti_modelli.csv`: 14 intervalli prescritti letti negli articoli Arnold/Rajagopal, NON estratti da `.osim`; separati perché non AROM/PROM.
- `ampiezze_colonna.csv`: 50 ampiezze, non limiti da neutro: 27 primarie cervicali Zhou, 13 toraciche Morita, 10 secondarie Anderst riportate da Zhou. Tipo passivo Morita inferito dal protocollo e dichiarato nelle note.
- `registro_fonti.csv`: URL effettivamente tentati, data di consultazione, stato di recupero, indicazioni di licenza e nessun file salvato.
- `download.csv`: manifest download, senza righe: nessun file originale scaricato.
- `scaricati_citati_non_aperti.md`: elenco richiesto, per riferimento, più rimando al registro URL completo.
- `verifica.py` e `verifica.json`: controllo ripetibile di schema, conteggi, valori attesi e differenze; non modificano file del progetto.
- `files/`: vuota, intenzionalmente. Non contiene copie di PDF o XML con licenze non verificate.

## Formato
CSV UTF-8, separatore virgola, punto decimale, campi testuali quotati quando necessario. Mancanti scritti esattamente `non trovato`; nessun valore nullo sostituito con 0. Le righe segnaposto con tipo attivo/passivo indicano il dato cercato, non una misura classificata.

Le medie non sono soglie di impossibilità. Gli estremi osservati nel campione non sono limiti universali. Le ampiezze bidirezionali non sono state divise per due. I limiti dei modelli non sono stati fusi con quelli misurati.

## Aggiunte dopo la consegna (15 dicembre 2026, fuori dalla ricerca)
- Rimossi i tag `<cite>` residui dai `.md` e i file `*:Zone.Identifier`. Contenuti invariati.
- `estrai_osim.py` + `limiti_osim_estratti.csv`: range delle coordinate dei modelli OpenSim Rajagopal 2016 e
  Rajagopal-Lai-Uhlrich 2023, letti dal file `.osim` fissato a un commit del repository `opensim-org/opensim-models`.
  I file `.osim` non sono salvati qui (licenza non verificata). Sono limiti prescritti dal modello per simulare
  cammino e corsa, non range anatomici: spalla e colonna a +-90 sono il valore predefinito, non un dato.

## Documenti del progetto che vivono qui, ma non fanno parte della ricerca ROM
- `ikkyo_descrizioni.md`: la tecnica e le regole dell'istruttore (sezione E). E' il capitolato: vale per
  qualunque implementazione e non si cambia per far passare il codice.
- `problemi_e_soluzioni.md`: i problemi trovati nel builder e nell'editor, con la misura, la causa e come
  sono stati chiusi. Documento di riciclo, da leggere prima di riscrivere qualcosa.
