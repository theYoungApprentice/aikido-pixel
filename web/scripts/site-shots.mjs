// Immagini per la pagina di presentazione (docs/): le fa il browser vero, non sono mockup.
// Uso: node scripts/site-shots.mjs [cartella]   (default: ../docs/img)
//
// Ogni scatto dichiara che cosa mostra e con quali parametri: se un'immagine non corrisponde piu' a
// quello che l'app fa, si rifa' da qui invece di ritoccarla.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ?? join(here, '..', '..', 'docs', 'img');
mkdirSync(out, { recursive: true });
const base = join(homedir(), '.cache', 'ms-playwright');
const exe = join(base, readdirSync(base).find((d) => d.startsWith('chromium-')), 'chrome-linux64', 'chrome');

const IKKYO = 'combo/tachi.katate-dori-ai-hanmi.ikkyo';
const SCATTI = [
  {
    file: 'pixelart.png', w: 1200, h: 720,
    query: `?anim=${encodeURIComponent(IKKYO)}&t=2.72&fig=80&ui=0`,
    cosa: 'la tecnica in pixelart, al termine della rotazione del bacino',
    // Ritaglio invece di zoom: lo zoom della camera fa coprire alla figura piu' pixel del render target,
    // cioe' toglie la grana che e' il punto della pixelart. Qui si rende a camera piena (griglia vera) e
    // si ritaglia attorno ai corpi, calcolando il riquadro dai giunti proiettati sullo schermo.
    ritaglio: true,
  },
  {
    file: 'viewer.png', w: 1200, h: 820,
    query: `?anim=${encodeURIComponent(IKKYO)}&t=1.69&pixel=0`,
    cosa: 'il viewer: selettori, trasporto, keyframe principali e scheda della tecnica',
  },
  {
    file: 'tai-sabaki.png', w: 1100, h: 700,
    query: '?anim=move%2Ftenkan&t=0.75&pixel=0',
    cosa: 'un movimento base a soggetto singolo (tenkan)',
  },
  {
    file: 'editor.png', w: 1400, h: 900,
    query: `?edit=1&anim=${encodeURIComponent(IKKYO)}&t=1.69`,
    cosa: 'l\'editor: maniglie nella scena, campi della spec, controlli',
    prima: () => {
      const ed = window.__app.editor;
      ed.handles.select('hand.r.palm');
      ed.selectHandle('hand.r.palm');
      window.__app.stage.camera.zoom = 1.7;
      window.__app.stage.camera.updateProjectionMatrix();
    },
  },
  {
    file: 'editor-controlli.png', w: 1400, h: 900,
    query: `?edit=1&anim=${encodeURIComponent(IKKYO)}&t=1.69`,
    cosa: 'i controlli del pannello: scarto fra palmo chiesto e ottenuto, portata, regole',
    prima: () => { document.querySelector('#editor').scrollTop = 1e4; },
  },
];

const server = await createServer({ logLevel: 'error', server: { port: 0 } });
await server.listen();
const browser = await chromium.launch({
  executablePath: exe,
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
});
try {
  for (const s of SCATTI) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2 });
    page.on('pageerror', (e) => console.log('  [errore pagina]', e.message));
    await page.goto(server.resolvedUrls.local[0] + s.query);
    // Con l'editor si aspetta che la spec sia compilata tutta, se no si fotografa un pannello a meta'.
    if (s.query.includes('edit=1')) {
      await page.waitForFunction(
        () => window.__app?.editor?.spec && !window.__app.editor.pending
          && window.__app.editor.compiled?.keyframes.every(Boolean),
        null, { timeout: 180000 },
      );
    } else {
      await page.waitForTimeout(2500);
    }
    if (s.prima) await page.evaluate(s.prima);
    await page.waitForTimeout(900);
    let clip;
    if (s.ritaglio) {
      // Riquadro dei due corpi sullo schermo, con un margine: calcolato dai giunti proiettati, non a occhio.
      clip = await page.evaluate(() => {
        const { stage, player, tori, uke } = window.__app;
        const r = stage.renderer.domElement.getBoundingClientRect();
        let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
        for (const [nome, attore] of [['tori', tori], ['uke', uke]]) {
          if (!player.anim.actors.includes(nome)) continue;
          for (const bone of Object.values(attore.bones)) {
            const v = bone.getWorldPosition(new bone.position.constructor()).project(stage.camera);
            const px = r.left + ((v.x + 1) / 2) * r.width;
            const py = r.top + ((1 - v.y) / 2) * r.height;
            x0 = Math.min(x0, px); x1 = Math.max(x1, px);
            y0 = Math.min(y0, py); y1 = Math.max(y1, py);
          }
        }
        const m = 28;
        return {
          x: Math.max(0, Math.floor(x0 - m)), y: Math.max(0, Math.floor(y0 - m)),
          width: Math.ceil(x1 - x0 + 2 * m), height: Math.ceil(y1 - y0 + 2 * m),
        };
      });
    }
    await page.screenshot({ path: join(out, s.file), ...(clip ? { clip } : {}) });
    console.log(`${s.file}  ${clip ? `${clip.width}x${clip.height} ritagliato` : `${s.w}x${s.h}`}@2x  ${s.cosa}`);
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
