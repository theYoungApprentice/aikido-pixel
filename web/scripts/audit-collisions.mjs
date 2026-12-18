// Compenetrazioni tra parti del corpo lungo un'animazione (capsule sui giunti, src/rig/collision.js).
// Uso: node scripts/audit-collisions.mjs [anim] [passo-s]
// Esce con codice 1 se ne trova.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sample } from '../src/anim/player.js';
import { animationPenetrations, TOLERANCE } from '../src/rig/collision.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [animId = 'combo/tachi.katate-dori-ai-hanmi.ikkyo', stepArg = '0.02'] = process.argv.slice(2);
const anim = JSON.parse(readFileSync(join(root, '..', 'data', 'poses', `${animId}.json`), 'utf8'));
const groups = animationPenetrations(anim, sample, { step: Number(stepArg) });
if (!groups.length) {
  console.log(`OK ${animId}: nessuna compenetrazione oltre ${TOLERANCE * 100} cm`);
} else {
  for (const g of groups) {
    console.log(`  ${g.a.padEnd(24)} dentro ${g.b.padEnd(24)} t=${g.from.toFixed(2)}..${g.to.toFixed(2)} (${g.frames} fotogrammi) peggiore ${(g.worst * 100).toFixed(1)} cm a t=${g.at.toFixed(2)}`);
  }
  console.log(`${groups.length} compenetrazioni (oltre ${TOLERANCE * 100} cm)`);
}
process.exit(groups.length ? 1 : 0);
