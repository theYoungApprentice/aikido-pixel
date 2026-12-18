// Misura i raggi delle parti del corpo sulla mesh MPFB (tori, uke) per le capsule di src/rig/collision.js:
// per ogni osso, distanza dei vertici (assegnati all osso dal peso di skinning maggiore) dal segmento tra i
// giunti, sul tratto centrale (15-85%); per il busto, larghezza e profondita a fasce di altezza.
// Uso: node scripts/measure-body-radii.mjs
import * as THREE from 'three';
import { loadActor } from './probe-grip-lib.mjs';

for (const name of ['tori', 'uke']) {
  const A = await loadActor(name);
  const geo = A.mesh.geometry;
  const pos = geo.attributes.position;
  const si = geo.attributes.skinIndex;
  const sw = geo.attributes.skinWeight;
  const names = A.mesh.skeleton.bones.map((b) => b.name);
  const R = A.rest;
  const byBone = {};
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    let best = 0; let bw = -1;
    for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
    (byBone[names[best]] ??= []).push(p.fromBufferAttribute(pos, i).clone());
  }
  const pct = (arr, q) => { const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
  const segDist = (P, A0, B0) => {
    const ab = B0.clone().sub(A0); const t = Math.max(0, Math.min(1, P.clone().sub(A0).dot(ab) / ab.lengthSq()));
    return { d: P.distanceTo(A0.clone().add(ab.multiplyScalar(t))), t };
  };
  const seg = (bone, a, b) => {
    const ds = byBone[bone].map((v) => segDist(v, R[a], R[b])).filter((x) => x.t > 0.15 && x.t < 0.85).map((x) => x.d);
    return `${bone}: n=${ds.length} p50 ${pct(ds, 0.5).toFixed(3)} p75 ${pct(ds, 0.75).toFixed(3)} p95 ${pct(ds, 0.95).toFixed(3)}`;
  };
  console.log(name);
  console.log(' ', seg('upperarm_r', 'rShoulder', 'rElbow'));
  console.log(' ', seg('lowerarm_r', 'rElbow', 'rWrist'));
  console.log(' ', seg('thigh_r', 'rHip', 'rKnee'));
  console.log(' ', seg('calf_r', 'rKnee', 'rAnkle'));
  const head = byBone.head;
  const hc = head.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / head.length);
  console.log('  head center', hc.toArray().map((v) => v.toFixed(3)).join(','), 'r p75', pct(head.map((v) => v.distanceTo(hc)), 0.75).toFixed(3), 'p95', pct(head.map((v) => v.distanceTo(hc)), 0.95).toFixed(3));
  const hand = [...byBone.hand_r];
  const hcen = hand.reduce((s, v) => s.add(v), new THREE.Vector3()).multiplyScalar(1 / hand.length);
  console.log('  hand_r center', hcen.toArray().map((v) => v.toFixed(3)).join(','));
  const torso = ['pelvis', 'spine_01', 'spine_02', 'spine_03', 'clavicle_l', 'clavicle_r', 'neck_01'].flatMap((b) => byBone[b] ?? []);
  for (let y = 0.85; y <= 1.5; y += 0.05) {
    const band = torso.filter((v) => Math.abs(v.y - y) < 0.025 && Math.abs(v.x) < 0.25);
    if (!band.length) continue;
    const xs = band.map((v) => Math.abs(v.x)); const zs = band.map((v) => v.z);
    console.log(`  y=${y.toFixed(2)} n=${band.length} halfW p95 ${pct(xs, 0.95).toFixed(3)} z front p95 ${pct(zs, 0.95).toFixed(3)} back p05 ${pct(zs, 0.05).toFixed(3)}`);
  }
}
