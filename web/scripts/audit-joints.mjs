// Verifica articolare di un'animazione sul rig vero (headless), fotogramma per fotogramma:
//  - gomito: flessione nei limiti, niente iperestensione;
//  - omero: rotazione (twist) nei limiti;
//  - gomito/avambraccio fuori dal busto;
//  - polso in presa: prono-supinazione, flessione e deviazione nei limiti;
//  - continuita': salti di rotazione delle ossa del braccio tra fotogrammi vicini ("porta girevole").
// Avvisi (non cambiano il codice di uscita): gambe oltre il massimo osservato da Roaas & Andersson 1982
// (limits.js): sono soglie di campione, non limiti anatomici certi.
// Uso: node scripts/audit-joints.mjs [anim] [passo-s]
// Esce con codice 1 se trova violazioni.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { loadActor } from './probe-grip-lib.mjs';
import { sample, duration } from '../src/anim/player.js';
import { ARM_LIMITS, armCost, humeralTwist, torsoFrame, wristAngles } from '../src/rig/arm.js';
import { legExceedances } from '../src/rig/limits.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [animId = 'combo/tachi.katate-dori-ai-hanmi.ikkyo', stepArg = '0.02'] = process.argv.slice(2);
const anim = JSON.parse(readFileSync(join(root, '..', 'data', 'poses', `${animId}.json`), 'utf8'));
const actors = { tori: await loadActor('tori'), uke: await loadActor('uke') };
const step = Number(stepArg);
const JUMP_DEG = 25; // rotazione massima plausibile di un osso del braccio in `step` secondi

const fmt = (n) => n.toFixed(0).padStart(4);
const issues = new Map();
const note = (key, t, msg) => {
  const e = issues.get(key);
  if (!e) issues.set(key, { from: t, to: t, msg, n: 1 });
  else { e.to = t; e.n++; if (msg.length) e.msg = e.msg || msg; }
};
const soft = new Map(); // avvisi sulle gambe
const noteSoft = (key, t, msg) => {
  const e = soft.get(key);
  if (!e) soft.set(key, { from: t, to: t, msg, n: 1, worst: msg });
  else { e.to = t; e.n++; e.worst = Math.abs(parseFloat(msg)) > Math.abs(parseFloat(e.worst)) ? msg : e.worst; }
};
const prevQ = {};
const end = duration(anim);
for (let t = 0; t <= end + 1e-9; t += step) {
  const s = sample(anim, t);
  for (const a of anim.actors) actors[a].applyPose(s[a], s);
  for (const a of anim.actors) {
    const A = actors[a];
    const J = s[a].joints;
    const frame = torsoFrame(J);
    for (const side of ['l', 'r']) {
      for (const x of legExceedances(J, side, a)) noteSoft(`${a}.${side} ${x.label}`, t, `${x.value.toFixed(0)}° (soglia ${x.limit}°)`);
    }
    for (const side of ['l', 'r']) {
      // Tutto misurato sulle ossa del rig (quello che si vede), non sui giunti ideali.
      const wp = (n) => A.bones[n].getWorldPosition(new THREE.Vector3());
      const rot = (n) => A.bones[n].getWorldQuaternion(new THREE.Quaternion()).multiply(A.bones[n].userData.restWorld.clone().invert());
      const S = wp(`upperarm_${side}`);
      const E = wp(`lowerarm_${side}`);
      const W = wp(`hand_${side}`);
      const R = A.rest;
      const restHinge = new THREE.Vector3().crossVectors(R[`${side}Elbow`].clone().sub(R[`${side}Shoulder`]), R[`${side}Wrist`].clone().sub(R[`${side}Elbow`])).normalize();
      const hinge = restHinge.clone().applyQuaternion(rot(`upperarm_${side}`));
      const u = E.clone().sub(S).normalize();
      const fore = W.clone().sub(E).normalize();
      const L = ARM_LIMITS;
      const tag = `${a}.${side}`;
      const flex = u.angleTo(fore) * 180 / Math.PI;
      // Verso della piega: il gomito si piega solo dal lato della cerniera (niente iperestensione).
      const bendSign = new THREE.Vector3().crossVectors(u, fore).dot(hinge);
      if (flex > 5 && bendSign < 0) note(`${tag} gomito piegato al contrario`, t, `${fmt(flex)}°`);
      if (flex > L.elbowFlex[1] + 1) note(`${tag} flessione gomito`, t, `${fmt(flex)}°`);
      const d = new THREE.Vector3().crossVectors(hinge, u).normalize(); // direzione di flessione
      const twist = humeralTwist(u.toArray(), d.toArray(), frame, side);
      if (twist < L.humeralTwist[0] - 3 || twist > L.humeralTwist[1] + 3) note(`${tag} rotazione omero`, t, `${fmt(twist)}°`);
      const aim = A.hand[side].restAim.clone().applyQuaternion(rot(`hand_${side}`));
      const palm = A.hand[side].restPalm.clone().applyQuaternion(rot(`hand_${side}`));
      const w = wristAngles(fore.toArray(), hinge.toArray(), aim.toArray(), palm.toArray(), side);
      if (w.pronation < L.pronation[0] - 3 || w.pronation > L.pronation[1] + 3) note(`${tag} prono-supinazione`, t, `${fmt(w.pronation)}°`);
      if (w.flex < L.wristFlex[0] - 3 || w.flex > L.wristFlex[1] + 3) note(`${tag} flessione polso`, t, `${fmt(w.flex)}°`);
      if (w.dev < L.wristDev[0] - 3 || w.dev > L.wristDev[1] + 3) note(`${tag} deviazione polso`, t, `${fmt(w.dev)}°`);
      const r = armCost(J, side, S.toArray(), E.toArray(), W.toArray(), frame, null);
      if (r.cost > 30) note(`${tag} busto/spalla (gomito nel busto o omero troppo dietro)`, t, r.cost.toFixed(0));
      for (const bone of [`upperarm_${side}`, `lowerarm_${side}`, `hand_${side}`]) {
        const q = A.bones[bone].getWorldQuaternion(new THREE.Quaternion());
        const key = `${a}.${bone}`;
        if (prevQ[key]) {
          const ang = (2 * Math.acos(Math.min(1, Math.abs(prevQ[key].dot(q))))) * 180 / Math.PI;
          if (ang > JUMP_DEG) note(`${a}.${bone} salto di rotazione`, t, `${fmt(ang)}° in ${step}s`);
        }
        prevQ[key] = q;
      }
    }
  }
}
if (soft.size) {
  console.log('Avvisi gambe (oltre il massimo osservato nel campione di Roaas 1982, non errori):');
  for (const [k, e] of soft) console.log(`  ${k.padEnd(44)} t=${e.from.toFixed(2)}..${e.to.toFixed(2)}  (${e.n} fotogrammi) peggiore ${e.worst}`);
}
if (!issues.size) {
  console.log(`OK ${animId}: nessuna violazione articolare (passo ${step}s)`);
} else {
  for (const [k, e] of issues) console.log(`  ${k.padEnd(34)} t=${e.from.toFixed(2)}..${e.to.toFixed(2)}  (${e.n} fotogrammi) ${e.msg}`);
  console.log(`${issues.size} problemi`);
}
process.exit(issues.size ? 1 : 0);
