// Compila le spec di authoring (data/authoring/<tipo>/<id>.spec.json) nelle animazioni con i giunti
// (data/poses/<tipo>/<id>.json). Qui c'e' SOLO il lavoro sui file: leggere, scrivere, stampare. Che cosa
// voglia dire compilare e che cosa non vada in una tecnica sta in src/rig/build.js, perche' la stessa
// pipeline serve anche al server di sviluppo e alla Function del sito pubblicato, dove un filesystem non
// c'e'.
// Uso: node scripts/build-poses.mjs [--force]
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSpec, buildLog } from '../src/rig/build.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const authoring = join(root, 'authoring');
const force = process.argv.includes('--force');

let problems = 0;
for (const kind of readdirSync(authoring)) {
  const dir = join(authoring, kind);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.spec.json'))) {
    const spec = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    // Correzioni manuali dell'editor del viewer (<id>.edits.json): si applicano sopra la spec generata,
    // cosi' rigenerare la spec non le cancella. Vedi src/rig/edits.js.
    const editsFile = join(dir, file.replace('.spec.json', '.edits.json'));
    const edits = existsSync(editsFile) ? JSON.parse(readFileSync(editsFile, 'utf8')) : null;

    const out = buildSpec(spec, { edits });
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
      if (!force) continue;
    }
    const outDir = join(root, 'poses', kind);
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, file.replace('.spec.json', '.json'));
    writeFileSync(outFile, JSON.stringify(out.anim, null, 2) + '\n');
    console.log(`OK ${spec.id} -> ${outFile}`);
  }
}
process.exit(problems ? 1 : 0);
