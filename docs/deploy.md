# Pubblicare su Cloudflare Pages

Il viewer è **pubblico e in sola lettura**; l'editor delle pose sta dietro Cloudflare Access. Chi non è
autorizzato vede l'animazione e basta: non c'è un pannello che non risponde, c'è un viewer.

## Com'è fatto

| pezzo | dove sta | perché lì |
|---|---|---|
| viewer e porta dell'editor | file statici (`web/dist`) | il viewer funziona senza nessuna API: le pose sono nel bundle |
| spec generate | dentro la Function (`specs.generated.json`) | sono codice generato e versionato: appartengono al deploy, non all'archivio |
| correzioni a mano (`*.edits.json`) | R2 | è quello che cambia mentre si lavora |
| pose ricompilate | R2 | idem, e il viewer se le fa mandare al posto di quelle del bundle |
| spec cominciate dall'editor | R2 | si **sovrappongono** a quelle del deploy, non le sostituiscono |

Tre volte la stessa forma: le correzioni sopra la spec generata, le pose di R2 sopra quelle del bundle, le
spec nuove sopra quelle del deploy. Dove si corregge a mano, si sovrappone.

## 1. Il progetto Pages

Impostazioni del build:

| campo | valore |
|---|---|
| Root directory | `web` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Variabile `NODE_VERSION` | `22` |

Il build legge anche `../data`, cioè fuori da `web/`: funziona perché Pages fa il checkout di tutto il
repository. Pubblicare solo la cartella `web` non funzionerebbe.

## 2. Il bucket R2

Bucket `aikido-pixel-authoring` (già creato). Nelle impostazioni del progetto Pages, R2 bucket binding:

| Variable name | R2 bucket |
|---|---|
| `AUTHORING` | `aikido-pixel-authoring` |

Senza il binding la Function risponde 503 dicendo che manca, invece di rompersi.

## 3. Cloudflare Access

In Zero Trust → Access → Applications, una applicazione **self-hosted** sul dominio del progetto, con un
percorso solo:

- `api/authoring/*` — gli endpoint che scrivono, **e la porta dell'editor**

La porta non è il file `edit.html`: quello è statico, e un file statico Access non lo guarda se non lo si
aggiunge a mano all'applicazione. `edit.html` rimbalza su `api/authoring/entra`, che sta dentro l'area
protetta e risponde con un salto al viewer in editing. Chi non ha la sessione finisce sul login e ci torna
subito dopo, col cookie in mano; chi ce l'ha non si accorge del giro. Così la porta autentica davvero senza
dipendere da una casella in più nella configurazione — che è esattamente quella che era rimasta vuota la
prima volta, lasciando `/edit` aperta e il salvataggio rifiutato senza un perché visibile.

Criterio: *Allow*, selettore *Emails*, con il tuo indirizzo. Tutto il resto del sito resta pubblico.

Poi, in Settings → Variables del progetto Pages, due variabili (non segrete, ma specifiche del progetto):

| variabile | dove si legge |
|---|---|
| `ACCESS_TEAM` | il nome del team Zero Trust, quello di `<team>.cloudflareaccess.com` |
| `ACCESS_AUD` | nell'applicazione Access, "Application Audience (AUD) Tag" |

**Finché non ci sono, ogni scrittura viene rifiutata con 503.** È voluto: una Function che scrive e che
funziona anche quando non sa chi la autorizza sembra protetta e non lo è. Le letture restano aperte — spec e
pose stanno in chiaro in un repository pubblico, proteggerle sarebbe teatro.

## 3-bis. Senza Zero Trust: una parola d'ordine

Zero Trust ha un piano gratuito e Access ci sta dentro, ma va comunque **attivato** sull'account, con un
nome di team e una procedura di iscrizione. Se non vuoi passarci, c'è una strada che non richiede nessuna
schermata nuova: un secret sul progetto Pages.

| variabile | valore |
|---|---|
| `EDIT_TOKEN` | una parola d'ordine lunga, come secret (non come variabile in chiaro) |

L'editor la chiede **dopo il primo rifiuto** (compare una casella accanto a "Salva") e la tiene nel browser.
La precedenza nella Function è: Access se è configurato, altrimenti la parola d'ordine, altrimenti si
rifiuta. Quindi il giorno che attivi Zero Trust e aggiungi `ACCESS_TEAM` e `ACCESS_AUD`, la parola d'ordine
**smette di contare da sola**, senza toccare una riga.

Che cosa è, e che cosa non è. È una serratura: tiene fuori chi passa, e per uno strumento che usa una persona
sola su animazioni già pubbliche basta. Non è autenticazione:

- è **una sola per tutti**: darla a un secondo istruttore e poi togliergliela vuol dire cambiarla a tutti;
- **sta nel browser** di chi la usa e viaggia a ogni scrittura, mentre con Access nel browser c'è un cookie
  di sessione che scade;
- **non lascia traccia** di chi ha fatto cosa;
- la porta `/edit` resta **aperta**: chi ci arriva vede il pannello, e si prende un 401 al primo salvataggio.

Il confronto nella Function è sui digest, non sulle stringhe: una `===` esce al primo carattere diverso, e il
tempo che ci mette racconta qualcosa.

## 4. Provare prima di pubblicare

```bash
cd web
npm run check:pubblicato   # il sito COSTRUITO: dist + le Function, con un browser vero
```

Questo è il controllo che per primo guarda la metà pubblicata. `check:editor` prova l'editor sul server di
sviluppo, dove le rotte le serve un plugin di Vite e le spec arrivano dai file del progetto; su Pages le
stesse rotte le serve una Function e le spec vengono da un JSON impacchettato. Quella metà non era provata
da niente, e ci si era nascosto dentro il difetto che ha tenuto fermo l'editor due giorni: `list` rispondeva
`keyframes: 27` dove il pannello si aspetta l'elenco dei keyframe, l'eccezione uccideva ogni ridisegno, e
`Salva` moriva sulla sua prima riga senza mandare niente e senza dire niente. Undici controlli, meno di due
minuti, e fra questi la **forma** della risposta di `list` — non solo che risponda.

Che il controllo serva è stato verificato rimettendo dentro il difetto di proposito: due controlli diventano
rossi.

```bash
npx wrangler pages dev dist          # a mano, se serve guardarci dentro
```

**Prima di spingere una modifica alla Function, ricompilala con il bundler vero:**

```bash
npx wrangler@3.114.17 pages functions build --outfile /tmp/worker.js
```

Pages compila le Functions con il bundler di wrangler, che **non è quello del sito**: è un esbuild più
vecchio, e non conosce tutto quello che Vite digerisce. Il deploy del 23 dicembre è fallito proprio lì, sugli
*import attributes* di `skeleton.js` (`with { type: 'json' }`), e la versione precedente è rimasta pubblicata
senza che il sito desse il minimo segno. Per questo la pipeline arriva alla Function **già impacchettata da
Vite** (`npm run generate` → `pipeline.generated.js`): così il secondo bundler non deve negoziare niente.

Una regola che vale oltre questo caso: *un deploy fallito lascia in piedi quello di prima, e il sito non te lo
dice*. Se dopo un push non vedi la modifica, il primo posto da guardare è il log del deploy, non il codice.

In locale Access non c'è: se non configuri né `ACCESS_*` né `EDIT_TOKEN`, le scritture vengono rifiutate, ed
è il comportamento giusto (il messaggio lo dice).  Per provare la parola d'ordine: `npx wrangler pages dev
dist --binding EDIT_TOKEN=prova`. Per correggere le pose davvero si usa `npx
vite`, che ha il server di authoring e scrive nei file del progetto.

La logica della Function è coperta dai test (`web/src/server/authoring.test.js`, dentro `npm test`): bucket
R2 finto e token di Access **firmati davvero**, con la verifica che un token di un'altra applicazione,
scaduto, di un altro team o manomesso non passa.

## 5. «L'editor si apre ma non salva e non compila»

Prima di tutto, chiedilo al server — risponde a chiunque, anche senza login:

```bash
curl -s https://aikido-pixel.pages.dev/api/stato
```

```json
{
  "r2": true,
  "accessTeam": "theyoungapprentice",
  "accessAud": "408e22ea…",
  "parolaDOrdine": false,
  "scrive": "access",
  "manca": []
}
```

`manca` elenca in chiaro quello che non è configurato, e `scrive` dice chi è autorizzato a scrivere secondo
la precedenza di `verifyWriter`: `nessuno` vuol dire che ogni salvataggio verrà rifiutato, qualunque cosa
faccia il browser. Il pannello dell'editor interroga lo stesso indirizzo dopo un rifiuto e attacca la frase
al messaggio, così la cosa da configurare si legge lì senza andarla a cercare.

Quello che l'indirizzo **non** può sapere è se `ACCESS_AUD` è l'AUD *giusto*: lo stampa e basta. Si confronta
con quello dell'applicazione che protegge davvero l'API, che si legge dall'URL di login (vedi sotto). Se
differiscono, il login riesce e la scrittura viene comunque rifiutata con `token di un'altra applicazione`:
è il caso più difficile da indovinare, perché tutto *sembra* funzionare.

Se invece la risposta non è JSON, le Function non sono su questo deploy: guarda il log del build.

`accessTeam` e `accessAud` sono esposti in chiaro di proposito: Cloudflare li mette già nell'URL di login di
qualunque visitatore. Di `EDIT_TOKEN` si vede solo che c'è, mai il valore.

Il pannello scrive comunque il motivo del rifiuto nella sua riga di stato, che è la risposta della Function
parola per parola:

| messaggio nel pannello | che cosa manca |
|---|---|
| `ACCESS_TEAM e ACCESS_AUD non configurate…` | le due variabili non ci sono sull'ambiente **Production** (metterle su Preview non basta: sono due ambienti distinti) |
| `token di un'altra applicazione` | `ACCESS_AUD` è l'AUD di un'altra applicazione Access |
| `token emesso da un altro team (…)` | `ACCESS_TEAM` sbagliato: va il **solo nome**, non `nome.cloudflareaccess.com` |
| `nessun token di Access: passa dalla porta /edit` | la richiesta non passa dal cancello: `api/authoring/*` non è fra i percorsi dell'applicazione |
| `Cloudflare Access ha mandato la richiesta al login…` | la sessione è scaduta: riapri `/edit` |
| `manca il binding R2 AUTHORING` | il binding del bucket |
| `il server ha risposto HTTP 404 ma non in JSON` | la Function non è su questo deploy: guarda il log del build |

Due controlli che si fanno da fuori, senza browser e senza cookie:

```bash
# il percorso dell'API è protetto? deve rispondere 302 verso <team>.cloudflareaccess.com
curl -sD- -o /dev/null https://aikido-pixel.pages.dev/api/authoring/list | grep -i '^location'
```

Nell'URL di login che compare in `location:`, il parametro `kid=` è **l'AUD dell'applicazione che protegge
quel percorso**: è il valore che deve stare in `ACCESS_AUD`, e si legge così senza entrare in Zero Trust.

```bash
# la porta porta al login? deve rispondere 302 verso <team>.cloudflareaccess.com
curl -sD- -o /dev/null https://aikido-pixel.pages.dev/api/authoring/entra | grep -i '^location'
```

Se risponde `302` verso `/?edit=1` invece che verso il login, Access non sta proteggendo `api/authoring/*`:
la porta lascia passare chiunque e il rifiuto arriverà al primo salvataggio.

## 6. Riportare in git quello che si è corretto dal sito

Le correzioni fatte dall'editor pubblicato vivono su R2: è l'archivio giusto mentre si lavora, perché
cambia spesso e non deve diventare venti commit per una mano di taglio. Ma la versione che conta è quella in
git, e senza una strada di ritorno quel lavoro resterebbe prigioniero del bucket.

```bash
cd web
node scripts/export-r2.mjs --secco     # dice che cosa porterebbe via, senza toccare niente
node scripts/export-r2.mjs             # scrive in data/authoring/ e data/poses/
git diff data/                         # il commit lo fai tu, dopo aver guardato
```

Lo script legge `GET /api/export`, che è **in sola lettura e aperta**, fuori da `api/authoring/*`: da lì
esce esattamente quello che fra un commit sarà pubblico comunque, e così l'esportazione non ha bisogno né
di un browser autenticato né delle credenziali di Cloudflare. Escono solo i prefissi `authoring/` e
`poses/`; la traccia di diagnostica no, e scrivere da lì non si può in nessun caso (405).

Il contenuto esce byte per byte come sta nel bucket: se l'esportazione riscrivesse il JSON a modo suo, ogni
giro sembrerebbe una modifica e il diff smetterebbe di dire qualcosa. Lo script non committa e non cancella:
scrive i file e dice che cosa è cambiato, perché è guardando il diff che si decide se una correzione va
tenuta.

Una spec **cominciata dall'editor** torna in git come file scritto a mano, mentre le altre in
`data/authoring/` sono prodotte dai generatori in `web/scripts/authoring/`. Lo script la scrive e la elenca:
sta a te decidere se tenerla così o darle un generatore.

## Che cosa succede a chi arriva

| chi | cosa vede |
|---|---|
| chiunque, su `/` | il viewer, con tutte le animazioni, in sola lettura |
| chiunque, che clicca "Editor pose" | con Access, la schermata di login; con la parola d'ordine, l'editor, che pero' al primo salvataggio da' 401 |
| tu, dopo il login (o con la parola d'ordine) | l'editor che salva su R2; "Compila" gira nel browser e manda su R2 le pose fatte |
| chiunque, se le Function non ci sono ancora | il viewer, e sulla porta «non c'è dove salvare le correzioni» |

## Una sola copia pubblicata

C'è un solo posto dove gira l'applicazione: Cloudflare Pages. GitHub Pages (`docs/`) resta come pagina di
presentazione e il suo bottone **punta a `https://aikido-pixel.pages.dev/`**. La copia statica del viewer che
stava in `docs/app` è stata tolta: era ferma al suo ultimo build, e una pagina vecchia che sembra viva è
peggio di una pagina che non c'è. Di quell'indirizzo resta solo un rimando a Cloudflare, perché un preferito
non deve finire su un 404. Se un giorno la copia si rimette, va rimesso anche qualcosa che la aggiorni.
