// Misura una presa sul rig vero (headless): per ogni dito, angolo attorno all'arto afferrato
// (0 = lato del palmo, 180 = lato opposto) e distanza della punta dalla superficie.
// Uso: node scripts/probe-grip.mjs <t> <attore> <l|r> [anim]
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { loadActor } from './probe-grip-lib.mjs';
import { sample } from '../src/anim/player.js';
import { gripHandFrame } from '../src/rig/grip.js';
import { FINGERS } from '../src/rig/bodymap.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [t = '0', actor = 'uke', side = 'r', animId = 'combo/tachi.katate-dori-ai-hanmi.ikkyo'] = process.argv.slice(2);

const anim = JSON.parse(readFileSync(join(root, '..', 'data', 'poses', `${animId}.json`), 'utf8'));
const s = sample(anim, Number(t));
const actors = { tori: await loadActor('tori'), uke: await loadActor('uke') };
for (const a of anim.actors) actors[a].applyPose(s[a], s);
const A = actors[actor];
const hd = A.handData[side];
if (!hd.grip) {
  console.log('nessuna presa su', actor, side);
  process.exit(0);
}
const g = hd.grip;
const c = new THREE.Vector3(...g.center);
const ax = new THREE.Vector3(...g.axis);
const fr = gripHandFrame(s[actor].joints, side, g, actor, s[actor].hands[side].grip?.side ?? null);
const sv = new THREE.Vector3(...fr.side);
console.log('dita', JSON.stringify(A.fingerAngles));
console.log('candidato presa: rotazione contatto', fr.sweep, 'gradi, scarto polso', (fr.gap * 100).toFixed(1), 'cm; pollice', A.thumbAngles);
const tv = new THREE.Vector3().crossVectors(ax, sv);
const wp = (n) => A.bones[n].getWorldPosition(new THREE.Vector3());
const report = (label, p) => {
  const rel = p.clone().sub(c);
  const along = rel.dot(ax);
  const radial = rel.clone().addScaledVector(ax, -along);
  const ang = Math.atan2(radial.dot(tv), radial.dot(sv)) / Math.PI * 180;
  console.log(`${label.padEnd(10)} angolo ${ang.toFixed(0).padStart(5)}°  dist.superficie ${((radial.length() - g.radius) * 100).toFixed(1).padStart(5)} cm  lungo l'arto ${(along * 100).toFixed(1).padStart(5)} cm`);
};
report('polso', wp(`hand_${side}`));
report('palmo', A.handPosition(side));
for (const f of FINGERS) {
  report(f + '_02', wp(`${f}_02_${side}`));
  report(f + '_03', wp(`${f}_03_${side}`));
  report(f + ' tip', A.fingerTip(side, f));
}
