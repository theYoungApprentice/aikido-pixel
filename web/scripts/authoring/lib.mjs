// Helper comuni ai generatori di spec (scripts/authoring/*.mjs).
//
// Le posizioni si scrivono nel riferimento del bacino ("lat" = verso sinistra, "fwd" = avanti) e si
// convertono in coordinate mondo una volta sola, nel keyframe in cui il piede si appoggia: i piedi
// restano fermi nel mondo finche' non fanno un passo.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildActorPose } from '../../src/rig/builder.js';

const DEG = Math.PI / 180;
export const r3 = (n) => Math.round(n * 1000) / 1000;

/** Riferimento del bacino: root [x, z] e yaw in gradi. */
export const frame = (root, yaw) => {
  const a = yaw * DEG;
  return { root, yaw, f: [Math.sin(a), Math.cos(a)], l: [Math.cos(a), -Math.sin(a)] };
};
/** Punto a terra [x, z] da coordinate del bacino. */
export const at = (fr, lat, fwd) => [r3(fr.root[0] + fr.l[0] * lat + fr.f[0] * fwd), r3(fr.root[1] + fr.l[1] * lat + fr.f[1] * fwd)];
/** Punto 3D [x, y, z] da coordinate del bacino. */
export const at3 = (fr, lat, fwd, y) => {
  const [x, z] = at(fr, lat, fwd);
  return [x, r3(y), z];
};
/** Piede: [x, z, sollevamento, yaw] con yaw relativo al bacino. */
export const foot = (fr, lat, fwd, relYaw = 0) => [...at(fr, lat, fwd), 0, Math.round(fr.yaw + relYaw)];
/** Lo stesso piede (posizione invariata) con un altro orientamento: rotazione sull'avampiede. */
export const pivot = (f, yaw) => [f[0], f[1], f[2] ?? 0, Math.round(yaw)];
/** Piede in volo: a meta' strada tra due appoggi, sollevato di `lift`. */
export const midStep = (a, b, lift = 0.06, k = 0.5) => [r3(a[0] + (b[0] - a[0]) * k), r3(a[1] + (b[1] - a[1]) * k), lift, Math.round(a[3] + (b[3] - a[3]) * k)];
export const add2 = (p, d) => [r3(p[0] + d[0]), r3(p[1] + d[1])];
export const lerp2 = (p, q, k) => [r3(p[0] + (q[0] - p[0]) * k), r3(p[1] + (q[1] - p[1]) * k)];

// ------------------------------------------------------------------ prese
// Tori afferra il polso di uke (mai la mano) e il gomito.
export const toriR_onUkeWrist = { state: 'katana', on: ['uke', 'rWrist', [0, 1, 0]] };
export const toriL_underElbow = { state: 'hold', on: ['uke', 'rElbow', [0, -1, 0]] };
export const toriL_onElbow = { state: 'hold', on: ['uke', 'rElbow', [0, 1, 0]] };
export const ukeR_onToriWrist = { state: 'katana', on: ['tori', 'rWrist'] };

/** Raccolta di keyframe con gli helper che lavorano sull'ultimo inserito. */
export function timeline() {
  const kfs = [];
  const kf = (t, label, tori, uke, extra = {}) => kfs.push({ t, ...extra, label, tori, uke });
  /**
   * Polso destro di uke davanti a tori (riferimento del bacino di tori: lat, fwd, altezza y), dove la
   * mano destra di tori lo tiene da sopra con il polso comodo. Se uke non ci arriva, il suo corpo viene
   * tirato verso il punto (bacino e piedi liberi seguono): e' tori che guida, uke segue.
   */
  const leadWrist = (lat, fwd, y, reach = 0.5, exact = false) => {
    const k = kfs.at(-1);
    const T0 = frame([k.tori.root[0], k.tori.root[1]], k.tori.yaw);
    const target = at3(T0, lat, fwd, y);
    for (let it = 0; it < 6; it++) {
      const us = buildActorPose(k.uke, 'uke').joints.rShoulder;
      const d = [target[0] - us[0], target[1] - us[1], target[2] - us[2]];
      const l = Math.hypot(...d);
      // `exact`: la spalla di uke va proprio a distanza `reach` dal polso (braccio piegato quanto serve,
      // anche avvicinando uke); altrimenti uke viene solo tirato quando non ci arriva.
      if (exact ? Math.abs(l - reach) < 0.005 : l <= reach) break;
      const m = (l - reach) / Math.hypot(d[0], d[2]);
      k.uke.root = [r3(k.uke.root[0] + d[0] * m), r3(k.uke.root[1] + d[2] * m)];
    }
    k.uke.hands = { ...(k.uke.hands ?? {}), r: target };
  };
  /**
   * Avvicina il bacino di uke (solo in orizzontale) finche' la sua spalla destra e' a distanza `reach` da `point`:
   * per i keyframe in cui uke afferra la mano di tori e la segue (il polso di uke non e' un bersaglio esplicito).
   */
  const pullUke = (point, reach = 0.45) => {
    const k = kfs.at(-1);
    for (let it = 0; it < 6; it++) {
      const us = buildActorPose(k.uke, 'uke').joints.rShoulder;
      const d = [point[0] - us[0], point[1] - us[1], point[2] - us[2]];
      const hz = Math.hypot(d[0], d[2]);
      if (Math.hypot(...d) <= reach || hz < 1e-6) break;
      const m = (Math.hypot(...d) - reach) / hz;
      k.uke.root = [r3(k.uke.root[0] + d[0] * m), r3(k.uke.root[1] + d[2] * m)];
    }
  };
  /**
   * Polso destro di uke a braccio disteso dalla sua spalla (posa effettiva dell'ultimo keyframe) verso
   * la direzione `dir` (mondo, [x, y, z], normalizzata qui), alla distanza `len`.
   */
  const armFromShoulder = (dir, len = 0.5) => {
    const k = kfs.at(-1);
    const sh = buildActorPose(k.uke, 'uke').joints.rShoulder;
    const l = Math.hypot(...dir);
    k.uke.hands = { ...(k.uke.hands ?? {}), r: sh.map((v, i) => r3(v + (dir[i] / l) * len)) };
  };
  /**
   * Fase della tecnica (vedi src/rig/phases.js): `time` = [inizio, fine] su keyframe esistenti.
   * Le regole (holds, planted, pelvisShift, footTurn, limbRoll) sono controllate da build:poses.
   */
  const phases = [];
  const phase = (id, time, props) => phases.push({ id, actors: ['tori', 'uke'], time, ...props });
  return { kfs, kf, leadWrist, armFromShoulder, pullUke, phases, phase };
}

/** Scrive la spec in data/authoring/combo/<file>. */
export function writeSpec(file, spec) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'authoring', 'combo', file);
  writeFileSync(out, JSON.stringify(spec, null, 2) + '\n');
  console.log('spec:', out, spec.keyframes.length, 'keyframe');
}
