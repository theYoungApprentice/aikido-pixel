import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { authoringServer } from './scripts/authoring-server.mjs';

// I dati (tassonomia e pose) vivono in ../data e sono importati come JSON.
const dataDir = fileURLToPath(new URL('../data', import.meta.url));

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
