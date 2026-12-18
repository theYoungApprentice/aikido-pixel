// Esporta, per un intervallo della tecnica, i giunti calcolati dal builder a keyframe: servono al
// risolutore di traiettoria come bersaglio di aderenza e come inizializzazione.
// Uso: node solver/export-targets.mjs [t0] [t1] [hz]   ->  solver/targets/<t0>-<t1>.json
//
// I giunti sono in Y-alto (Three.js), come nel resto del progetto; la conversione a Z-alto (Drake) la fa
// chi li consuma, con la stessa formula di make-urdf.mjs: (x, y, z) -> (x, -z, y).
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileAnimation } from '../web/src/rig/builder.js';
import { sample } from '../web/src/anim/player.js';
import { handSpec } from '../web/src/rig/handposes.js';
import { handOrientation } from '../web/src/rig/handorient.js';

const here = dirname(fileURLToPath(import.meta.url));
const spec = JSON.parse(readFileSync(join(here, '..', 'data', 'authoring', 'combo', 'tachi.katate-dori-ai-hanmi.ikkyo.spec.json'), 'utf8'));
const anim = compileAnimation(spec);
const [t0 = 1.69, t1 = 2.72, hz = 30] = process.argv.slice(2).map(Number);

const frames = [];
const step = 1 / hz;
for (let t = t0; t <= t1 + 1e-9; t += step) {
  const tt = Math.round(t * 1000) / 1000;
  const s = sample(anim, tt);
  const hands = {};
  for (const a of anim.actors) {
    hands[a] = {};
    for (const side of ['l', 'r']) {
      const h = handSpec(s[a].hands?.[side]);
      // `aim` (polso -> nocche) e `palm` (normale uscente) con la STESSA funzione che usa il rig: dove
      // l'orientamento non e' ricavabile dalla posa, handOrientation restituisce null e il risolutore non
      // riceve un bersaglio inventato (vedi handorient.js, casi 4-5).
      const o = handOrientation(s[a], side, a, s);
      hands[a][side] = {
        state: h.state, grip: h.grip ?? null, palm: h.palm ?? null,
        aim: o?.aim ?? null, palmDir: o?.palm ?? null,
      };
    }
  }
  frames.push({ t: tt, tori: { joints: s.tori.joints }, uke: { joints: s.uke.joints }, hands });
}
// Le regole della fase che contiene l'intervallo: il capitolato per il risolutore.
const phases = (anim.phases ?? []).filter((p) => p.time[1] > t0 + 1e-9 && p.time[0] < t1 - 1e-9);
const out = join(here, 'targets');
mkdirSync(out, { recursive: true });
const file = join(out, `${t0}-${t1}.json`);
writeFileSync(file, JSON.stringify({
  id: spec.id, from: t0, to: t1, hz, frames, phases, actors: anim.actors,
}, null, 1) + '\n');
console.log(`${file}: ${frames.length} fotogrammi, fasi ${phases.map((p) => p.id).join(', ')}`);
