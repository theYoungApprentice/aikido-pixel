import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { authoringServer } from './scripts/authoring-server.mjs';

// I dati (tassonomia e pose) vivono in ../data e sono importati come JSON.
const dataDir = fileURLToPath(new URL('../data', import.meta.url));

/**
 * Quale versione del programma sta girando nel browser, scritta dentro il bundle.
 *
 * Serve per una ragione pratica: il client e il server si parlano, e quando qualcosa non torna la prima
 * domanda e' «sta eseguendo il codice che credo?». Senza una risposta si cerca il guasto nel codice nuovo
 * mentre il browser esegue quello vecchio. Il numero viaggia nelle chiamate all'API (`?v=`) e finisce nella
 * traccia, quindi si legge da fuori senza chiedere niente a chi ha il browser davanti.
 *
 * Su Pages c'e' gia' `CF_PAGES_COMMIT_SHA`; in locale lo si chiede a git; se git non c'e', pazienza.
 */
function versione() {
  if (process.env.CF_PAGES_COMMIT_SHA) return process.env.CF_PAGES_COMMIT_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'ignota';
  }
}

export default defineConfig({
  // L'editor manuale delle pose (?edit=1) scrive in data/authoring tramite il server di sviluppo.
  plugins: [authoringServer()],
  server: {
    fs: { allow: ['..'] },
    // Le animazioni compilate (data/poses) sono importate da catalog.js, quindi ogni volta che
    // build:poses le riscrive Vite ricaricherebbe la pagina. In mezzo a una sessione di editing questo
    // butta via keyframe scelto, selezione e inquadratura, e interrompe la richiesta di compilazione
    // mentre e' in corso (il log non arriva mai). Dopo una compilazione, per vederla nel viewer
    // normale, si ricarica a mano.
    watch: { ignored: ['**/data/poses/**'] },
  },
  resolve: { alias: { '@data': dataDir } },
  define: { __VERSIONE__: JSON.stringify(versione()) },
  // Due porte: `index.html` e' il viewer, pubblico e in sola lettura; `edit.html` e' la porta dell'editor,
  // che su Cloudflare sta dietro Access (vedi il commento dentro quel file). Senza dichiararla qui il build
  // di produzione non la includerebbe, e il bottone "Editor pose" porterebbe a un 404.
  build: {
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        edit: fileURLToPath(new URL('./edit.html', import.meta.url)),
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.js'] },
});
