// La pipeline di compilazione, impacchettata per la Function.
//
// Perche' esiste questo file. Pages compila le Functions con il bundler di wrangler, che NON e' quello del
// sito: e' un esbuild piu' vecchio, che non conosce gli import attributes. `src/rig/skeleton.js` importa le
// misure dei corpi cosi':
//
//   import toriBody from '../../../data/bodies/tori.json' with { type: 'json' };
//
// e l'attributo non si puo' togliere: senza, Node si rifiuta di importare un JSON, e skeleton.js lo usano il
// viewer, gli script da riga di comando e i test. Il deploy del 23 dicembre e' fallito proprio li'
// («Expected ";" but found "with"»), lasciando pubblicata la versione precedente.
//
// Allora la pipeline la impacchetta Vite, che quella sintassi la capisce, e alla Function arriva un modulo
// ESM gia' risolto: niente JSON da importare, niente sintassi da negoziare con un secondo bundler. Stessa
// forma delle spec (scripts/bundle-specs.mjs): quello che la Function non puo' risolvere da sola glielo si
// mette dentro al momento del build.
//
// Uso: vite build --config vite.function.config.js  (dentro `npm run generate`)
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  build: {
    outDir: fileURLToPath(new URL('./functions/api/authoring', import.meta.url)),
    emptyOutDir: false, // nella stessa cartella ci sono la Function e le spec: non si svuota niente
    copyPublicDir: false, // senno' i due modelli .glb finiscono dentro le Functions, e li' non c'entrano
    // Leggibile di proposito: se un giorno un errore arriva da qui, lo stack deve dire qualcosa.
    minify: false,
    target: 'es2022',
    lib: {
      entry: fileURLToPath(new URL('./src/rig/build.js', import.meta.url)),
      formats: ['es'],
      fileName: () => 'pipeline.generated.js',
    },
  },
});
