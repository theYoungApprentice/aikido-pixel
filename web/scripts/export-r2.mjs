// Riporta in git quello che è stato corretto dal sito pubblicato.
//
// L'editor su Cloudflare scrive su R2: le correzioni a mano (`*.edits.json`), le spec cominciate lì e le
// pose ricompilate. In git invece sta la versione che conta. Questo script legge l'archivio attraverso
// `GET /api/export` (sola lettura, nessuna credenziale di Cloudflare) e rimette ogni cosa al suo posto
// dentro `data/`, dove i file hanno già un nome e un significato:
//
//   authoring/<tipo>/<id>.edits.json  ->  data/authoring/<tipo>/<id>.edits.json
//   authoring/<tipo>/<id>.spec.json   ->  data/authoring/<tipo>/<id>.spec.json
//   poses/<tipo>/<id>.json            ->  data/poses/<tipo>/<id>.json
//
// Non commette niente e non cancella niente: scrive i file e dice che cosa è cambiato. Il commit lo fa chi
// guarda il diff, perché è lì che si decide se una correzione va tenuta.
//
// Uso:
//   node scripts/export-r2.mjs                      # dal sito pubblicato
//   node scripts/export-r2.mjs --da http://localhost:8794   # da un wrangler locale
//   node scripts/export-r2.mjs --secco              # dice cosa farebbe, senza scrivere
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dataDir = join(here, '..', '..', 'data');
const argv = process.argv.slice(2);
const sito = argv.includes('--da') ? argv[argv.indexOf('--da') + 1] : 'https://aikido-pixel.pages.dev';
const secco = argv.includes('--secco');

/** Dove va, in `data/`, un oggetto del bucket. Null se non lo sappiamo: meglio fermarsi che indovinare. */
function destinazione(chiave) {
  const m = /^(authoring|poses)\/(combo|move|attack)\/([a-z0-9][a-z0-9.-]*\.json)$/i.exec(chiave);
  if (!m) return null;
  return join(dataDir, m[1], m[2], m[3]);
}

const res = await fetch(`${sito}/api/export`, { headers: { accept: 'application/json' } });
if (!res.ok) {
  console.error(`L'elenco non arriva: HTTP ${res.status} da ${sito}/api/export`);
  process.exit(1);
}
const { oggetti, error } = await res.json();
if (error) {
  console.error(`Il sito risponde: ${error}`);
  process.exit(1);
}
if (!oggetti.length) {
  console.log('Niente da portare via: su R2 non c\'e\' ancora nessuna correzione.');
  process.exit(0);
}

let nuovi = 0;
let cambiati = 0;
let uguali = 0;
const saltati = [];

for (const { chiave, byte } of oggetti) {
  const dove = destinazione(chiave);
  if (!dove) {
    saltati.push(chiave);
    continue;
  }
  const r = await fetch(`${sito}/api/export/${chiave.split('/').map(encodeURIComponent).join('/')}`);
  if (!r.ok) {
    console.error(`NO  ${chiave}: HTTP ${r.status}`);
    process.exitCode = 1;
    continue;
  }
  const testo = await r.text();
  const prima = existsSync(dove) ? readFileSync(dove, 'utf8') : null;
  const stato = prima === null ? 'nuovo' : (prima === testo ? 'uguale' : 'cambiato');
  if (stato === 'uguale') {
    uguali++;
    continue;
  }
  if (stato === 'nuovo') nuovi++;
  else cambiati++;
  const rel = dove.slice(dove.indexOf('/data/') + 1);
  console.log(`${secco ? 'farei' : 'scrivo'}  ${stato.padEnd(8)} ${rel}  (${byte ?? testo.length} byte)`);
  if (secco) continue;
  mkdirSync(dirname(dove), { recursive: true });
  writeFileSync(dove, testo);
}

console.log(`\n${oggetti.length} oggetti su R2: ${nuovi} nuovi, ${cambiati} cambiati, ${uguali} gia' uguali.`);
if (saltati.length) {
  console.log(`Non so dove mettere, quindi lasciati dove sono: ${saltati.join(', ')}`);
}
if (!secco && (nuovi || cambiati)) {
  console.log('Ora guarda il diff e decidi: `git status`, `git diff data/`. Il commit non lo faccio io.');
}
