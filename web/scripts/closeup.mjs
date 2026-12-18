// Primi piani di una mano da piu' angolazioni (3D, senza pixelart), in un'unica immagine 2x2.
// Uso: node scripts/closeup.mjs <out.png> <t> <attore> <l|r> [zoom] [anim]
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const [out, t = '0', actor = 'uke', side = 'r', zoom = '7', anim = 'combo/tachi.katate-dori-ai-hanmi.ikkyo'] = process.argv.slice(2);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const base = join(homedir(), '.cache', 'ms-playwright');
const dir = readdirSync(base).find((d) => d.startsWith('chromium-'));
const server = await createServer({ root, logLevel: 'error', server: { port: 0 } });
await server.listen();
const browser = await chromium.launch({
  executablePath: join(base, dir, 'chrome-linux64', 'chrome'),
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
const W = 480; const H = 400;
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on('pageerror', (e) => console.log('[pageerror]', e.stack ?? e.message));
await page.goto(`${server.resolvedUrls.local[0]}?anim=${anim}&ui=0&pixel=0&t=${t}`);
await page.waitForFunction(() => window.__app, null, { timeout: 20000 });
await page.waitForTimeout(400);
// Angolazioni: dall'alto, di lato (x+), di fronte (z+), da sotto-lato.
const DIRS = {
  std: [['alto', [0.15, 1, 0.1]], ['lato +x', [1, 0.35, 0]], ['lato -x', [-1, 0.35, 0]], ['fronte +z', [0, 0.35, 1]]],
  mano: [['dorso', [0, 1, 0.05]], ['sotto', [0.05, -1, 0]], ['lato +x', [1, 0.1, 0]], ['lato -x', [-1, 0.1, 0]]],
};
const dirs = DIRS[process.env.DIRS ?? 'std'];
const shots = [];
for (const [name, d] of dirs) {
  await page.evaluate(({ actor, side, d, zoom }) => {
    const a = window.__app;
    const p = a[actor].handPosition(side);
    const n = Math.hypot(...d);
    a.stage.controls.target.copy(p);
    a.stage.camera.position.set(p.x + (d[0] / n) * 3, p.y + (d[1] / n) * 3, p.z + (d[2] / n) * 3);
    a.stage.controls.maxZoom = Math.max(a.stage.controls.maxZoom, zoom); // solo per i primi piani
    a.stage.camera.zoom = zoom;
    a.stage.controls.update();
    a.stage.camera.updateProjectionMatrix();
  }, { actor, side, d, zoom: Number(zoom) });
  await page.waitForTimeout(250);
  shots.push({ png: (await page.screenshot()).toString('base64'), label: `${actor}.${side} t=${t} ${name}` });
}
await page.setViewportSize({ width: W * 2, height: (H + 22) * 2 });
await page.setContent('<canvas id="c"></canvas>');
const data = await page.evaluate(async ({ shots, W, H }) => {
  const c = document.getElementById('c');
  c.width = W * 2; c.height = (H + 22) * 2;
  const g = c.getContext('2d');
  g.fillStyle = '#14161c'; g.fillRect(0, 0, c.width, c.height);
  for (let i = 0; i < shots.length; i++) {
    const img = new Image();
    img.src = `data:image/png;base64,${shots[i].png}`;
    await img.decode();
    const x = (i % 2) * W; const y = Math.floor(i / 2) * (H + 22);
    g.drawImage(img, x, y + 22);
    g.fillStyle = '#ffd23f'; g.font = '13px sans-serif';
    g.fillText(shots[i].label, x + 6, y + 16);
  }
  return c.toDataURL('image/png').split(',')[1];
}, { shots, W, H });
writeFileSync(out, Buffer.from(data, 'base64'));
console.log('closeup:', out);
await browser.close();
await server.close();
