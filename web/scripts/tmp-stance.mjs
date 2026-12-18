// Misura provvisoria: uscita senza arretrare col sinistro + bacino che ruota di 48 gradi,
// sinistro fermo (posizione e orientamento), destro che ruota di 90 sul posto.
import { r3, frame, at, foot, pivot } from './authoring/lib.mjs';
import { buildActorPose } from '../src/rig/builder.js';
import { bodyFor } from '../src/rig/skeleton.js';

const LEG = (() => { const l = bodyFor('tori').boneLength; return l.rKnee + l.rAnkle; })();
const stand = (fr, extra = {}) => ({ root: fr.root, yaw: fr.yaw, hip: 0.85, lean: [5, 0], twist: 0, ...extra });
const T_START = frame([0, -0.45], 30);
const tR0 = foot(T_START, -0.2, 0.25, -20);
const tL0 = foot(T_START, 0.22, -0.26, 50);

const probe = (fwdStep, latStep, exitYaw, rLat, rFwd, turn) => {
  const root = [r3(T_START.f[0] * fwdStep + T_START.l[0] * latStep), r3(-0.45 + T_START.f[1] * fwdStep + T_START.l[1] * latStep)];
  const T2 = frame(root, exitYaw);
  const tR2 = foot(T2, rLat, rFwd, -20);
  console.log(`\nuscita: ${fwdStep} avanti + ${latStep} lato, yaw ${exitYaw}, destro a (${rLat}, ${rFwd})`);
  console.log(`  passo destro: ${(Math.hypot(tR2[0] - tR0[0], tR2[1] - tR0[1]) * 100).toFixed(0)} cm | sinistro fermo in ${tL0.slice(0, 2)}`);
  for (const d of [0, turn]) {
    const T = frame(root, exitYaw + d);
    const fr = pivot(tR2, tR2[3] + Math.round((d / turn || 0) * -90) + (d === 0 ? 0 : 0));
    const frY = tR2[3] + (d === 0 ? 0 : -90);
    const J = buildActorPose(stand(T, { feet: { r: [tR2[0], tR2[1], 0, frY], l: tL0 } }), 'tori').joints;
    const bear = (p) => Math.round((Math.atan2((p[0] - T.root[0]) * T.l[0] + (p[1] - T.root[1]) * T.l[1],
      (p[0] - T.root[0]) * T.f[0] + (p[1] - T.root[1]) * T.f[1]) * 180) / Math.PI);
    const legLen = (s, f) => Math.hypot(J[`${s}Hip`][0] - f[0], J[`${s}Hip`][1] - 0.08, J[`${s}Hip`][2] - f[1]);
    const latOf = (p) => (p[0] - T.root[0]) * T.l[0] + (p[1] - T.root[1]) * T.l[1];
    const cross = Math.max(0, latOf(tR2)) + Math.max(0, -latOf(tL0));
    console.log(`  bacino ${String(d).padStart(4)}: thetaR ${String(bear(tR2)).padStart(4)} thetaL ${String(bear(tL0)).padStart(4)}`
      + ` | gambe ${legLen('r', tR2).toFixed(2)}/${legLen('l', tL0).toFixed(2)} (max ${LEG.toFixed(2)}) | incrocio ${(cross * 100).toFixed(0)} cm`
      + ` | piede destro yaw ${frY}`);
    void fr;
  }
};

probe(0.08, 0.08, 16, -0.2, 0.3, -48);
probe(0.05, 0.12, 18, -0.18, 0.32, -48);
probe(0.12, 0.04, 14, -0.22, 0.28, -48);
probe(0, 0.1, 20, -0.18, 0.33, -48);
