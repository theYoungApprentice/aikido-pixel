// Compila le spec di authoring (data/authoring/<tipo>/<id>.spec.json) nelle animazioni con i giunti
// (data/poses/<tipo>/<id>.json). Qui c'e' SOLO il lavoro sui file: leggere, scrivere, stampare. Che cosa
// voglia dire compilare e che cosa non vada in una tecnica sta in src/rig/build.js, perche' la stessa
// pipeline serve anche al server di sviluppo e alla Function del sito pubblicato, dove un filesystem non
// c'e'.
// Uso: node scripts/build-poses.mjs [--force] [--check]
//   --force  scrive anche quando una regola e' violata (il codice di uscita resta 1)
//   --check  non scrive NIENTE: dice soltanto se i file delle pose sono allineati alle spec
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSpec, buildLog } from '../src/rig/build.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const authoring = join(root, 'authoring');
const force = process.argv.includes('--force');
/**
 * Modo «dimmi solo se sono allineati».
 *
 * Senza, questo script puo' MENTIRE per omissione: quando una regola e' violata non riscrive il file delle
 * pose (vedi il commento piu' sotto, e' voluto), quindi `data/poses` resta indietro rispetto alla sua spec
 * **in silenzio**. Chi apre il viewer senza compilare con --force vede una versione precedente della
 * tecnica e non ha modo di accorgersene: e' successo, ed e' un difetto della pipeline, non di chi guarda.
 *
 * Il confronto non ha bisogno di impronte salvate dentro i file: si ricompila in memoria e si guarda se
 * quello che verrebbe scritto e' uguale a quello che c'e'. Cosi' non cambia il formato delle pose e non si
 * tocca niente in data/.
 */
const check = process.argv.includes('--check');

let problems = 0;
let indietro = 0;
let allineati = 0;
for (const kind of readdirSync(authoring)) {
  const dir = join(authoring, kind);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.spec.json'))) {
    const spec = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    // Correzioni manuali dell'editor del viewer (<id>.edits.json): si applicano sopra la spec generata,
    // cosi' rigenerare la spec non le cancella. Vedi src/rig/edits.js.
    const editsFile = join(dir, file.replace('.spec.json', '.edits.json'));
    const edits = existsSync(editsFile) ? JSON.parse(readFileSync(editsFile, 'utf8')) : null;

    const out = buildSpec(spec, { edits });
    const outDir = join(root, 'poses', kind);
    const outFile = join(outDir, file.replace('.spec.json', '.json'));

    if (check) {
      if (out.errors.length) {
        console.error(`ERRORE ${spec.id}: la spec non compila, ${out.errors.join('; ')}`);
        problems++;
        continue;
      }
      const atteso = JSON.stringify(out.anim, null, 2) + '\n';
      const presente = existsSync(outFile) ? readFileSync(outFile, 'utf8') : null;
      if (presente === null) {
        console.error(`MANCA  ${spec.id}: nessun file di pose (${outFile})`);
        indietro++;
      } else if (presente !== atteso) {
        console.error(`INDIETRO ${spec.id}: ${outFile} non e' quello che la spec produce oggi`
          + (out.violations.length ? ` (la spec ha ${out.violations.length} violazioni: senza --force non viene riscritto)` : ''));
        indietro++;
      } else {
        allineati++;
      }
      continue;
    }

    for (const line of buildLog(spec.id, out, { forced: force })) {
      (line.includes('VIOLAZIONE') || line.startsWith('ERRORE') ? console.error : console.warn)(line);
    }
    if (out.orphans.length) problems++;
    if (out.errors.length) { problems++; continue; }
    if (out.violations.length) {
      problems++;
      // Con --force il file si scrive lo stesso, ma le violazioni restano segnalate e il codice di uscita
      // resta 1. Serve perche' i bersagli del risolutore si esportano DA questo file: senza, una violazione
      // che tocca al risolutore chiudere (compenetrazioni, contatti nell'ultimo terzo) blocca anche la
      // produzione dei bersagli, e il viewer continua a mostrare una traccia vecchia senza dirlo. E'
      // successo: il file delle pose e' rimasto fermo un giorno intero mentre si correggeva il modello.
      // Per sapere se e' successo di nuovo: `npm run build:poses -- --check`.
      if (!force) continue;
    }
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    writeFileSync(outFile, JSON.stringify(out.anim, null, 2) + '\n');
    console.log(`OK ${spec.id} -> ${outFile}`);
  }
}

if (check) {
  console.log(`\n${allineati} allineati, ${indietro} indietro rispetto alla spec`
    + (problems ? `, ${problems} che non compilano` : ''));
  if (indietro) {
    console.log('Per allinearli: npm run build:poses -- --force (le violazioni restano segnalate).');
  }
  process.exit(indietro + problems ? 1 : 0);
}
process.exit(problems ? 1 : 0);
