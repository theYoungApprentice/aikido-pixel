// Scheletro engine-agnostic a 18 giunti, con proporzioni prese dai corpi reali
// (data/bodies/<nome>.json, estratti dai modelli MPFB).
// Una posa e' una mappa giunto -> [x, y, z] in metri (Y su, X a sinistra di chi guarda +Z, Z avanti).
// Le lunghezze delle ossa NON sono salvate nella posa: il corpo le impone (normalizePose).

import toriBody from '../../../data/bodies/tori.json' with { type: 'json' };
import ukeBody from '../../../data/bodies/uke.json' with { type: 'json' };

export const JOINTS = [
  'pelvis', 'spine', 'neck', 'head',
  'lShoulder', 'lElbow', 'lWrist',
  'rShoulder', 'rElbow', 'rWrist',
  'lHip', 'lKnee', 'lAnkle', 'lToe',
  'rHip', 'rKnee', 'rAnkle', 'rToe',
];

export const PARENT = {
  pelvis: null,
  spine: 'pelvis',
  neck: 'spine',
  head: 'neck',
  lShoulder: 'spine', lElbow: 'lShoulder', lWrist: 'lElbow',
  rShoulder: 'spine', rElbow: 'rShoulder', rWrist: 'rElbow',
  lHip: 'pelvis', lKnee: 'lHip', lAnkle: 'lKnee', lToe: 'lAnkle',
  rHip: 'pelvis', rKnee: 'rHip', rAnkle: 'rKnee', rToe: 'rAnkle',
};

export const ORDER = JOINTS.slice();

export function dist(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

export function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Prepara un corpo: posa di riposo "neutra" (braccia lungo i fianchi) e lunghezze delle ossa. */
export function makeBody(raw) {
  const rest = {};
  for (const j of JOINTS) rest[j] = [...raw.rest[j]];
  const boneLength = {};
  for (const j of JOINTS) if (PARENT[j]) boneLength[j] = dist(rest[j], rest[PARENT[j]]);
  // Il modello e' in A-pose: per la posa neutra le braccia scendono lungo i fianchi.
  const neutral = structuredClone(rest);
  for (const s of ['l', 'r']) {
    const sh = neutral[`${s}Shoulder`];
    const out = s === 'l' ? 1 : -1;
    neutral[`${s}Elbow`] = [sh[0] + 0.03 * out, sh[1] - boneLength[`${s}Elbow`], sh[2] - 0.01];
    const el = neutral[`${s}Elbow`];
    neutral[`${s}Wrist`] = [el[0] + 0.01 * out, el[1] - boneLength[`${s}Wrist`] * 0.995, el[2] + 0.04];
  }
  const body = { name: raw.name, height: raw.height, hand: raw.hand, rest, boneLength };
  body.neutral = normalizePose(neutral, { ...body, neutral });
  return body;
}

export const BODIES = { tori: makeBody(toriBody), uke: makeBody(ukeBody) };
export const DEFAULT_BODY = BODIES.tori;

/** Corpo associato a un attore (per nome) o il corpo di default. */
export function bodyFor(actorOrBody) {
  if (actorOrBody && typeof actorOrBody === 'object') return actorOrBody;
  return BODIES[actorOrBody] ?? DEFAULT_BODY;
}

// Compatibilita': posa e lunghezze del corpo di default.
export const REST_POSE = DEFAULT_BODY.neutral;
export const BONE_LENGTH = DEFAULT_BODY.boneLength;

/**
 * Impone le lunghezze delle ossa del corpo mantenendo la direzione di ogni osso.
 * La radice (pelvis) resta dov'e'. Giunti mancanti ereditano la direzione dalla posa neutra.
 */
export function normalizePose(joints, body = DEFAULT_BODY) {
  const b = bodyFor(body);
  const root = joints.pelvis ?? b.neutral.pelvis;
  const out = { pelvis: [...root] };
  for (const j of ORDER) {
    if (j === 'pelvis') continue;
    const parent = PARENT[j];
    const rawChild = joints[j];
    const rawParent = joints[parent];
    let dir;
    if (rawChild && rawParent) {
      dir = [rawChild[0] - rawParent[0], rawChild[1] - rawParent[1], rawChild[2] - rawParent[2]];
    } else {
      const rc = b.neutral[j];
      const rp = b.neutral[parent];
      dir = [rc[0] - rp[0], rc[1] - rp[1], rc[2] - rp[2]];
    }
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    const target = b.boneLength[j];
    const pp = out[parent];
    out[j] = len > 1e-9
      ? [pp[0] + (dir[0] * target) / len, pp[1] + (dir[1] * target) / len, pp[2] + (dir[2] * target) / len]
      : [pp[0], pp[1] + target, pp[2]];
  }
  return out;
}

/** Posa neutra traslata e ruotata (yaw in gradi attorno a Y, 0 = guarda verso +Z). */
export function restPoseAt(x, z, yawDeg = 0, body = DEFAULT_BODY) {
  const b = bodyFor(body);
  const a = (yawDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const out = {};
  for (const j of JOINTS) {
    const [px, py, pz] = b.neutral[j];
    out[j] = [px * c + pz * s + x, py, -px * s + pz * c + z];
  }
  return out;
}
