// Verifica del rendering pixelart con Chromium headless:
//  1. ogni pixel del frame appartiene alla palette fissa;
//  2. il frame coincide con lo snapshot di riferimento (hash SHA-256 dei pixel).
// Uso: node scripts/check-pixel.mjs [--update]
// Nota: lo snapshot dipende dal rasterizzatore (SwiftShader); se cambia ambiente,
// rigenerarlo con --update dopo aver controllato a occhio l'immagine salvata in tests/.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PALETTE_RGB } from '../src/pixel/palette.js';

const update = process.argv.includes('--update');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const snapFile = join(root, 'tests', 'pixel-snapshots.json');

// Casi: [nome, query]. Frame deterministici (camera ferma, nessuna animazione).
const IKKYO = 'combo/tachi.katate-dori-ai-hanmi.ikkyo';
const CASES = [
  ['ikkyo-t0-fig64', `?anim=${IKKYO}&t=0&fig=64`],
  ['ikkyo-t2.4-fig80', `?anim=${IKKYO}&t=2.4&fig=80`],
  ['ikkyo-t3.6-fig96', `?anim=${IKKYO}&t=3.6&fig=96`],
  ['ikkyo-t4.8-fig80', `?anim=${IKKYO}&t=4.8&fig=80`],
];
const VIEWPORT = { width: 1100, height: 760 };

const base = join(homedir(), '.cache', 'ms-playwright');
const dir = readdirSync(base).find((d) => d.startsWith('chromium-'));
const exe = join(base, dir, 'chrome-linux64', 'chrome');

const server = await createServer({ root, logLevel: 'error', server: { port: 0 } });
await server.listen();
const baseUrl = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});

const paletteKeys = new Set(PALETTE_RGB.map((c) => c.join(',')));
const snapshots = existsSync(snapFile) ? JSON.parse(readFileSync(snapFile, 'utf8')) : {};
let failures = 0;

try {
  for (const [name, query] of CASES) {
    const page = await browser.newPage({ viewport: VIEWPORT });
    await page.goto(baseUrl + query);
    await page.waitForFunction(() => window.__app, null, { timeout: 15000 });
    await page.waitForTimeout(500);
    const frame = await page.evaluate(() => window.__app.readFrame());
    await page.close();

    const data = new Uint8Array(Buffer.from(frame.b64, 'base64'));
    const outside = new Map();
    for (let i = 0; i < data.length; i += 4) {
      const key = `${data[i]},${data[i + 1]},${data[i + 2]}`;
      if (!paletteKeys.has(key)) outside.set(key, (outside.get(key) ?? 0) + 1);
    }
    const hash = createHash('sha256').update(data).digest('hex');
    const used = new Set();
    for (let i = 0; i < data.length; i += 4) used.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);

    let ok = outside.size === 0;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}: ${frame.w}x${frame.h}, ${used.size} colori usati`);
    if (!ok) {
      console.log('     colori fuori palette:', [...outside.entries()].slice(0, 5));
      failures++;
    }

    if (update) {
      snapshots[name] = { w: frame.w, h: frame.h, sha256: hash };
    } else if (!snapshots[name]) {
      console.log(`FAIL ${name}: nessuno snapshot di riferimento (usa --update)`);
      failures++;
    } else if (snapshots[name].sha256 !== hash) {
      console.log(`FAIL ${name}: snapshot diverso dal riferimento`);
      failures++;
    }
  }
  if (update) {
    mkdirSync(dirname(snapFile), { recursive: true });
    writeFileSync(snapFile, JSON.stringify(snapshots, null, 2) + '\n');
    console.log('Snapshot aggiornati:', snapFile);
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failures ? 1 : 0);
