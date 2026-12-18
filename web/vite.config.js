import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

// I dati (tassonomia e pose) vivono in ../data e sono importati come JSON.
const dataDir = fileURLToPath(new URL('../data', import.meta.url));

export default defineConfig({
  server: { fs: { allow: ['..'] } },
  resolve: { alias: { '@data': dataDir } },
  test: { environment: 'node', include: ['src/**/*.test.js'] },
});
