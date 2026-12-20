// Il rig riproduce l'orientamento della mano che gli viene CHIESTO?
//
// Perche' esiste. Il risolutore riporta il palmo di tori a 6,0 gradi medi dal bersaglio, ma il controllo
// articolare sul rig (audit-joints.mjs) trova la prono-supinazione fuori dai limiti per decine di
// fotogrammi. Finche' non si sa in quale passaggio l'orientamento si perde, ogni correzione del palmo e'
// alla cieca: il risolutore puo' essere perfetto e il rig girare la mano lo stesso.
//
// Cosa confronta, allo STESSO istante:
//   voluto    l'orientamento nello spec che il player passa al rig (hands[side].frame), cioe' l'ingresso
//   ottenuto  quello che le ossa assumono dopo applyPose, misurato come lo misura il controllo articolare
// Non confronta con il keyframe: il player deforma il tempo (easedTime), quindi al tempo t il campione non
// corrisponde al keyframe con quel t, e il confronto misurerebbe l'interpolazione invece del rig.
//
// Riporta anche la prono-supinazione effettiva con lo stesso wrap che usa arm.js (armCost): -176 gradi e
// +184 sono lo stesso orientamento, e senza il wrap un palmo a 9 gradi fuori limite sembra fuori di 181.
//
// Uso: node scripts/audit-handframe.mjs [anim] [passo-s]
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { loadActor } from './probe-grip-lib.mjs';
import { sample, duration } from '../src/anim/player.js';
import { ARM_LIMITS, wristAngles } from '../src/rig/arm.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [animId = 'combo/tachi.katate-dori-ai-hanmi.ikkyo.solved', stepArg = '0.02'] = process.argv.slice(2);
const anim = JSON.parse(readFileSync(join(root, '..', 'data', 'poses', `${animId}.json`), 'utf8'));
const actors = { tori: await loadActor('tori'), uke: await loadActor('uke') };
const step = Number(stepArg);

const deg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI;
// Stesso wrap di arm.js: la prono-supinazione e' definita a meno di un giro.
const wrap = (p) => (p < -90 ? p + 360 : p);
const over = (v, [lo, hi]) => (v < lo ? v - lo : (v > hi ? v - hi : 0));

const rows = [];
const end = duration(anim);
for (let t = 0; t <= end + 1e-9; t += step) {
  const s = sample(anim, t);
  for (const a of anim.actors) actors[a].applyPose(s[a], s);
  for (const a of anim.actors) {
    const A = actors[a];
    for (const side of ['l', 'r']) {
      const bone = A.bones[`hand_${side}`];
      const rot = bone.getWorldQuaternion(new THREE.Quaternion())
        .multiply(bone.userData.restWorld.clone().invert());
      const aim = A.hand[side].restAim.clone().applyQuaternion(rot);
      const palm = A.hand[side].restPalm.clone().applyQuaternion(rot);
      const E = A.bones[`lowerarm_${side}`].getWorldPosition(new THREE.Vector3());
      const W = bone.getWorldPosition(new THREE.Vector3());
      const R = A.rest;
      const restHinge = new THREE.Vector3().crossVectors(
        R[`${side}Elbow`].clone().sub(R[`${side}Shoulder`]),
        R[`${side}Wrist`].clone().sub(R[`${side}Elbow`])).normalize();
      const upBone = A.bones[`upperarm_${side}`];
      const hinge = restHinge.clone().applyQuaternion(upBone.getWorldQuaternion(new THREE.Quaternion())
        .multiply(upBone.userData.restWorld.clone().invert()));
      const fore = W.clone().sub(E).normalize();
      const w = wristAngles(fore.toArray(), hinge.toArray(), aim.toArray(), palm.toArray(), side);
      const want = s[a].hands?.[side]?.frame ?? null;
      rows.push({
        t, actor: a, side, state: s[a].hands?.[side]?.state ?? s[a].hands?.[side] ?? '?',
        pron: wrap(w.pronation), flex: w.flex, dev: w.dev,
        dAim: want?.aim ? deg(aim, new THREE.Vector3(...want.aim).normalize()) : null,
        dPalm: want?.palm ? deg(palm, new THREE.Vector3(...want.palm).normalize()) : null,
      });
    }
  }
}

const L = ARM_LIMITS;
console.log(`${animId}: ${rows.length / 4} istanti (passo ${step}s)\n`);
console.log('fedelta del rig all orientamento che il player gli passa, e limiti sull orientamento VERO:');
let bad = 0;
for (const key of ['tori.l', 'tori.r', 'uke.l', 'uke.r']) {
  const [a, side] = key.split('.');
  const rs = rows.filter((r) => r.actor === a && r.side === side);
  const withWant = rs.filter((r) => r.dAim !== null);
  const outP = rs.filter((r) => over(r.pron, L.pronation) !== 0);
  const outF = rs.filter((r) => over(r.flex, L.wristFlex) !== 0);
  const outD = rs.filter((r) => over(r.dev, L.wristDev) !== 0);
  const worstOf = (f, list) => (list.length ? Math.max(...list.map((r) => Math.abs(f(r)))) : 0);
  console.log(`\n  ${key}`);
  if (!withWant.length) {
    console.log('    il player non passa nessun orientamento: il rig se lo ricostruisce da solo');
  } else {
    const avg = (f) => withWant.reduce((s2, r) => s2 + f(r), 0) / withWant.length;
    console.log(`    orientamento passato in ${withWant.length}/${rs.length} istanti; scostamento del rig: `
      + `palmo medio ${avg((r) => r.dPalm).toFixed(1)}° peggiore ${Math.max(...withWant.map((r) => r.dPalm)).toFixed(1)}°, `
      + `aim medio ${avg((r) => r.dAim).toFixed(1)}° peggiore ${Math.max(...withWant.map((r) => r.dAim)).toFixed(1)}°`);
  }
  for (const [nm, list, lim, f] of [
    ['prono-supinazione', outP, L.pronation, (r) => over(r.pron, L.pronation)],
    ['flessione polso', outF, L.wristFlex, (r) => over(r.flex, L.wristFlex)],
    ['deviazione polso', outD, L.wristDev, (r) => over(r.dev, L.wristDev)],
  ]) {
    if (!list.length) continue;
    bad++;
    console.log(`    ${nm} fuori da [${lim}] in ${list.length}/${rs.length} istanti, `
      + `fino a ${worstOf(f, list).toFixed(0)}° oltre il limite `
      + `(t=${list[0].t.toFixed(2)}..${list[list.length - 1].t.toFixed(2)})`);
  }
}
console.log(bad ? `\n${bad} serie fuori dai limiti del polso` : '\nnessun limite del polso violato');
