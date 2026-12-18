// Cattura uno screenshot dell'app con Chromium headless (WebGL via SwiftShader).
// Avvia da solo il server Vite e lo chiude a fine scatto.
// Uso: node scripts/shot.mjs <out.png> [larghezza] [altezza] [codice JS da eseguire prima dello scatto] [query]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const [out, w = '900', h = '600', action = '', query = ''] = process.argv.slice(2);
const base = join(homedir(), '.cache', 'ms-playwright');
const dir = readdirSync(base).find((d) => d.startsWith('chromium-'));
const exe = join(base, dir, 'chrome-linux64', 'chrome');

const server = await createServer({ logLevel: 'error', server: { port: 0 } });
await server.listen();
const url = server.resolvedUrls.local[0] + (process.env.PAGE ?? '') + query;

const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
try {
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  page.on('console', (m) => console.log('[console]', m.type(), m.text()));
  page.on('pageerror', (e) => console.log('[pageerror]', e.stack ?? e.message));
  await page.goto(url);
  await page.waitForTimeout(1000);
  if (action) {
    await page.evaluate(action);
    await page.waitForTimeout(600);
  }
  await page.screenshot({ path: out });
  console.log('screenshot:', out);
} finally {
  await browser.close();
  await server.close();
}
