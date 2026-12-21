// Mette le spec generate dentro la Function, come un modulo solo.
//
// Le spec sono CODICE GENERATO e versionato (scripts/authoring/*.mjs -> data/authoring/*.spec.json), quindi
// appartengono al deploy, non all'archivio mutabile: su R2 ci vanno le correzioni fatte a mano e le pose
// ricompilate, non quello che un generatore rifa' identico a ogni commit. Una Function pero' non ha un
// filesystem e non ha `import.meta.glob`, quindi le spec vanno messe dentro al momento del build.
//
// Lo esegue `npm run build` prima di Vite. Il file prodotto e' generato: sta in .gitignore.
// Uso: node scripts/bundle-specs.mjs
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const authoring = join(here, '..', '..', 'data', 'authoring');
const outFile = join(here, '..', 'functions', 'api', 'authoring', 'specs.generated.json');

const out = {};
for (const kind of readdirSync(authoring)) {
  for (const f of readdirSync(join(authoring, kind)).filter((x) => x.endsWith('.spec.json'))) {
    const id = f.replace('.spec.json', '');
    out[`${kind}/${id}`] = JSON.parse(readFileSync(join(authoring, kind, f), 'utf8'));
  }
}
if (!existsSync(dirname(outFile))) mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, `${JSON.stringify(out)}\n`);
const kb = (JSON.stringify(out).length / 1024).toFixed(0);
console.log(`spec nella Function: ${Object.keys(out).length} voci, ${kb} kB -> ${outFile}`);
