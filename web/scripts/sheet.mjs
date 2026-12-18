// Foglio di contatto: un fotogramma per ogni keyframe di un'animazione, in una sola immagine.
// Uso: node scripts/sheet.mjs <out.png> [query extra, es. "&view=side&pixel=0"] [colonne] [solo-maggiori 0|1]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [out, extra = '', colsArg = '3', majorsOnly = '0'] = process.argv.slice(2);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const animId = (/anim=([^&]+)/.exec(extra) || [])[1] ?? 'combo/tachi.katate-dori-ai-hanmi.ikkyo';
const anim = JSON.parse(readFileSync(join(root, '..', 'data', 'poses', `${animId}.json`), 'utf8'));
const kfs = anim.keyframes.filter((k) => majorsOnly !== '1' || !k.minor);
const base = join(homedir(), '.cache', 'ms-playwright');
const dir = readdirSync(base).find((d) => d.startsWith('chromium-'));
const server = await createServer({ root, logLevel: 'error', server: { port: 0 } });
await server.listen();
const browser = await chromium.launch({
  executablePath: join(base, dir, 'chrome-linux64', 'chrome'),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const W = 520; const H = 400; const cols = Number(colsArg);
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', e.stack ?? e.message));
const shots = [];
for (const kf of kfs) {
  await page.goto(`${server.resolvedUrls.local[0]}?anim=${animId}&ui=0&t=${kf.t}${extra}`);
  await page.waitForFunction(() => window.__app, null, { timeout: 20000 });
  await page.waitForTimeout(300);
  shots.push({ png: (await page.screenshot()).toString('base64'), label: `${kf.t}s ${kf.minor ? '· ' : ''}${kf.label}` });
}
// Composizione con un canvas nella pagina stessa.
const rows = Math.ceil(shots.length / cols);
await page.setViewportSize({ width: W * cols, height: (H + 22) * rows });
await page.setContent('<canvas id="c"></canvas>');
const data = await page.evaluate(async ({ shots, W, H, cols, rows }) => {
  const c = document.getElementById('c');
  c.width = W * cols; c.height = (H + 22) * rows;
  const g = c.getContext('2d');
  g.fillStyle = '#14161c'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < shots.length; i++) {
    const img = new Image();
    img.src = `data:image/png;base64,${shots[i].png}`;
    await img.decode();
    const x = (i % cols) * W; const y = Math.floor(i / cols) * (H + 22);
    g.drawImage(img, x, y + 22);
    g.fillStyle = '#ffd23f'; g.font = '13px sans-serif';
    g.fillText(shots[i].label.slice(0, 72), x + 6, y + 16);
  }
  return c.toDataURL('image/png').split(',')[1];
}, { shots, W, H, cols, rows });
const { writeFileSync } = await import('node:fs');
writeFileSync(out, Buffer.from(data, 'base64'));
console.log('sheet:', out, shots.length, 'fotogrammi');
await browser.close();
await server.close();
