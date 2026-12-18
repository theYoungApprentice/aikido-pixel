// Gradi di liberta' del rig: giro di andata e ritorno della parametrizzazione e copertura della tabella.
// Non modifica nulla: misura e basta.
// Uso: node scripts/audit-dof.mjs [anim ...]
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { COORD_COUNT, DOF_TABLE, clinicalDof, dofCoverage, roundTrip } from '../src/rig/dof.js';
import { BODIES } from '../src/rig/skeleton.js';
import { sample } from '../src/anim/player.js';
import { handSpec } from '../src/rig/handposes.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'poses');
const args = process.argv.slice(2);
const anims = args.length ? args : readdirSync(join(root, 'combo')).filter((f) => f.endsWith('.json')).map((f) => `combo/${f.replace('.json', '')}`);

const cov = dofCoverage();
console.log(`Tabella DOF: ${cov.totale} voci — ${cov.giunti} osservabili dai giunti, ${cov.mano} con la direzione del palmo, `
  + `${cov.rig} solo sulle ossa del rig, ${cov.no} non rappresentate; ${cov.controllati} hanno un controllo attivo.`);
console.log(`Coordinate indipendenti del formato: ${COORD_COUNT} (3 di traslazione + 2 per ciascuno dei 17 ossi).`);
console.log('Non valutati qui: collisioni, dinamica, sicurezza clinica. Nessun backend biomeccanico esterno (licenza non compatibile).\n');

console.log('DOF non rappresentati o non osservabili dai giunti:');
for (const d of DOF_TABLE.filter((x) => x.observable !== 'giunti')) {
  const how = { no: 'non rappresentato', mano: 'serve il palmo    ', rig: 'solo sul rig      ' }[d.observable];
  console.log(`  ${d.id.padEnd(18)} ${how}  ${d.note}`);
}

// Posa di riposo e posa neutra dei due corpi.
console.log('\nGiro di andata e ritorno (posa -> 37 coordinate -> posa), errore massimo per giunto:');
for (const name of Object.keys(BODIES)) {
  for (const [label, J] of [['riposo', BODIES[name].rest], ['neutra', BODIES[name].neutral]]) {
    const r = roundTrip(J, name);
    console.log(`  ${name} ${label.padEnd(7)} ${(r.maxError * 1000).toExponential(2)} mm (${r.worstJoint})`);
  }
}

for (const id of anims) {
  const anim = JSON.parse(readFileSync(join(root, `${id}.json`), 'utf8'));
  const end = anim.keyframes.at(-1).t;
  let worst = { e: 0, t: 0, actor: null, joint: null };
  const missing = new Map();
  for (let k = 0; k * 0.02 <= end + 1e-9; k++) {
    const t = Math.round(k * 0.02 * 1000) / 1000;
    const s = sample(anim, t);
    for (const actor of anim.actors) {
      const r = roundTrip(s[actor].joints, actor);
      if (r.maxError > worst.e) worst = { e: r.maxError, t, actor, joint: r.worstJoint };
      const dof = clinicalDof(s[actor].joints, { body: actor, hands: s[actor].hands });
      for (const d of DOF_TABLE) {
        if (d.observable !== 'giunti' && d.observable !== 'mano') continue;
        if (dof[d.id] !== null) continue;
        // Perche' manca: mano in presa (il palmo lo stabilisce la presa, e servirebbe anche la posa dell'altro
        // attore), palmo non indicato dall'autore, oppure la posa non definisce l'angolo (arto teso).
        const side = d.id[0];
        const h = handSpec(s[actor].hands?.[side]);
        const why = d.observable === 'mano' ? (h.grip ? 'mano in presa' : 'palmo non indicato') : 'arto teso o angolo indefinito';
        const key = `${actor}.${d.id} (${why})`;
        missing.set(key, (missing.get(key) ?? 0) + 1);
      }
    }
  }
  console.log(`\n${id}`);
  console.log(`  andata e ritorno: errore massimo ${(worst.e * 1000).toExponential(2)} mm (${worst.actor}.${worst.joint} a t=${worst.t})`);
  if (missing.size) {
    console.log('  DOF osservabili non calcolati in qualche fotogramma, con il motivo:');
    for (const [k, n] of [...missing].sort((a, b) => b[1] - a[1])) console.log(`    ${k.padEnd(26)} ${n} fotogrammi`);
  } else {
    console.log('  tutti i DOF osservabili sono stati calcolati in ogni fotogramma');
  }
}
