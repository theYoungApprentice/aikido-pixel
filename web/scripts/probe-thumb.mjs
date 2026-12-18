// Effetto dei parametri del pollice sul rig, nel riferimento della mano:
// A = polso->nocche, P = normale del palmo (uscente), T = verso il pollice (perpendicolare ad A nel piano del palmo).
// Uso: node scripts/probe-thumb.mjs [r|l]
import * as THREE from 'three';
import { loadActor } from './probe-grip-lib.mjs';
import { FINGERS } from '../src/rig/bodymap.js';

const side = process.argv[2] ?? 'r';
const A = await loadActor('tori');
const H = A.hand[side];
const wp = (n) => A.bones[n].getWorldPosition(new THREE.Vector3());
const hand = wp(`hand_${side}`);
const aim = H.restAim.clone();
const palm = H.restPalm.clone();
const t0 = wp(`thumb_01_${side}`).sub(wp(`middle_01_${side}`));
const T = t0.clone().addScaledVector(aim, -t0.dot(aim)).addScaledVector(palm, -t0.clone().dot(palm)).normalize();
const loc = (p) => {
  const r = p.clone().sub(hand);
  return `A ${(r.dot(aim) * 100).toFixed(1).padStart(5)}  P ${(r.dot(palm) * 100).toFixed(1).padStart(5)}  T ${(r.dot(T) * 100).toFixed(1).padStart(5)} cm`;
};
const tip = () => {
  const b3 = wp(`thumb_03_${side}`);
  const b2 = wp(`thumb_02_${side}`);
  return b3.clone().add(b3.clone().sub(b2).normalize().multiplyScalar(0.025));
};
console.log('controllo destrimano: (A x P) . T =', new THREE.Vector3().crossVectors(aim, palm).dot(T).toFixed(2), '(destra: atteso T = P x A ?)', new THREE.Vector3().crossVectors(palm, aim).dot(T).toFixed(2));
for (const f of FINGERS) console.log(`${f.padEnd(7)} base`, loc(wp(`${f}_01_${side}`)));
console.log('pollice riposo  tip', loc(tip()));
const F = H.fingers.thumb;
const setThumb = ([abd, opp, mcp, ip]) => {
  F.segs.forEach((b, k) => {
    const q = b.userData.restLocal.clone();
    if (k === 0) {
      q.multiply(new THREE.Quaternion().setFromAxisAngle(F.abdAxis, abd * Math.PI / 180));
      q.multiply(new THREE.Quaternion().setFromAxisAngle(F.flex[0], opp * Math.PI / 180));
    } else q.multiply(new THREE.Quaternion().setFromAxisAngle(F.flex[k], [mcp, ip][k - 1] * Math.PI / 180));
    b.quaternion.copy(q);
  });
  F.segs[0].updateMatrixWorld(true);
};
for (const a of [[40, 0, 0, 0], [-40, 0, 0, 0], [0, 40, 0, 0], [0, -40, 0, 0], [0, 0, 40, 0], [0, 0, 0, 40]]) {
  setThumb(a);
  console.log(`pollice ${JSON.stringify(a).padEnd(16)} tip`, loc(tip()), ' mcp', loc(wp(`thumb_02_${side}`)));
}
