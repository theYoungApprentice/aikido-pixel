// Che cosa si puo' correggere di un keyframe, e come: i campi numerici del pannello e le maniglie
// trascinabili nella scena. Tutto e' espresso come percorsi dentro la spec dell'attore (vedi
// builder.js per il significato dei campi), cosi' l'editor non ha una sua idea di posa: scrive la spec.

import { bodyFor } from '../rig/skeleton.js';
import { getPath, round } from './specpath.js';

const KNEE_GROUND_Y = 0.06; // altezza del ginocchio appoggiato (builder.js, ramo `kneel`)

/** Campi numerici dell'attore, nell'ordine in cui compaiono nel pannello. */
export const ACTOR_FIELDS = [
  { path: 'root', label: 'bacino a terra', comps: ['x', 'z'], step: 0.01, unit: 'm' },
  { path: 'hip', label: 'altezza bacino', step: 0.01, unit: 'm' },
  { path: 'yaw', label: 'bacino: direzione', step: 1, unit: '°' },
  { path: 'lean', label: 'busto inclinato', comps: ['avanti', 'lato'], step: 1, unit: '°' },
  { path: 'twist', label: 'spalle ruotate', step: 1, unit: '°' },
  { path: 'feet.r', label: 'piede destro', comps: ['x', 'z', 'alzata', 'yaw'], step: 0.01 },
  { path: 'feet.l', label: 'piede sinistro', comps: ['x', 'z', 'alzata', 'yaw'], step: 0.01 },
  { path: 'kneel.r', label: 'ginocchio destro a terra', comps: ['x', 'z', 'yaw'], step: 0.01 },
  { path: 'kneel.l', label: 'ginocchio sinistro a terra', comps: ['x', 'z', 'yaw'], step: 0.01 },
  { path: 'hands.r', label: 'polso destro (bersaglio)', comps: ['x', 'y', 'z'], step: 0.01, unit: 'm' },
  { path: 'hands.l', label: 'polso sinistro (bersaglio)', comps: ['x', 'y', 'z'], step: 0.01, unit: 'm' },
  { path: 'elbow.r', label: 'gomito destro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'elbow.l', label: 'gomito sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'knee.r', label: 'ginocchio destro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'knee.l', label: 'ginocchio sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.r.palm', label: 'palmo destro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.l.palm', label: 'palmo sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.r.on.2', label: 'appoggio destro: lato dell\'arto', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.l.on.2', label: 'appoggio sinistro: lato dell\'arto', comps: ['x', 'y', 'z'], step: 0.05 },
];

/** Bersagli che si possono creare quando mancano (braccio rilassato, palmo libero). */
export const CREATABLE = [
  { path: 'hands.r', label: 'bersaglio polso destro', from: (j) => j.rWrist },
  { path: 'hands.l', label: 'bersaglio polso sinistro', from: (j) => j.lWrist },
  { path: 'elbow.r', label: 'verso del gomito destro', from: (j) => unit(sub(j.rElbow, j.rShoulder)) },
  { path: 'elbow.l', label: 'verso del gomito sinistro', from: (j) => unit(sub(j.lElbow, j.lShoulder)) },
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addMul = (a, d, s) => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [round(v[0] / l), round(v[1] / l), round(v[2] / l)];
};

const DIR_LEN = 0.22; // quanto lontano dall'ancora sta la maniglia di una direzione (m)

/**
 * Maniglie trascinabili per un attore in un keyframe.
 * `spec` = spec dell'attore nel keyframe, `kf` = il keyframe COMPILATO (serve anche l'altro attore: il
 * lato su cui appoggia il palmo e' ancorato all'arto afferrato, che e' suo), `actor` = di chi sono.
 * Ogni maniglia sa dove sta nel mondo (`pos`) e che cosa scrivere quando la si sposta (`write`):
 * una lista di { path, value }, cioe' le stesse scritture che farebbe il pannello numerico.
 */
export function handlesFor(spec, kf, actor) {
  const joints = kf[actor].joints;
  const body = bodyFor(actor);
  const out = [];
  const has = (p) => getPath(spec, p) !== undefined && getPath(spec, p) !== null;

  out.push({
    id: 'pelvis', label: 'bacino', color: 0xffd23f,
    pos: [spec.root?.[0] ?? 0, spec.hip ?? body.neutral.pelvis[1] - 0.03, spec.root?.[1] ?? 0],
    write: (p) => [
      { path: 'root', value: [round(p[0]), round(p[2])] },
      { path: 'hip', value: round(p[1]) },
    ],
  });

  for (const side of ['r', 'l']) {
    const f = getPath(spec, `feet.${side}`);
    if (f) {
      const ankleY = body.neutral[`${side}Ankle`][1];
      out.push({
        id: `feet.${side}`, label: `piede ${side === 'r' ? 'destro' : 'sinistro'}`, color: 0x7ddc8a,
        pos: [f[0], ankleY + (f[2] ?? 0), f[1]],
        write: (p) => [{ path: `feet.${side}`, value: [round(p[0]), round(p[2]), round(Math.max(0, p[1] - ankleY)), f[3] ?? 0] }],
      });
    }
    const kn = getPath(spec, `kneel.${side}`);
    if (kn) {
      out.push({
        id: `kneel.${side}`, label: `ginocchio ${side === 'r' ? 'destro' : 'sinistro'} a terra`, color: 0x7ddc8a,
        pos: [kn[0], KNEE_GROUND_Y, kn[1]],
        write: (p) => [{ path: `kneel.${side}`, value: [round(p[0]), round(p[2]), kn[2] ?? 0] }],
      });
    }
    if (has(`hands.${side}`)) {
      out.push({
        id: `hands.${side}`, label: `polso ${side === 'r' ? 'destro' : 'sinistro'}`, color: 0x6ec6ff,
        pos: [...getPath(spec, `hands.${side}`)],
        write: (p) => [{ path: `hands.${side}`, value: [round(p[0]), round(p[1]), round(p[2])] }],
      });
    }
    if (has(`elbow.${side}`)) {
      const anchor = joints[`${side}Shoulder`];
      out.push({
        id: `elbow.${side}`, label: `verso del gomito ${side === 'r' ? 'destro' : 'sinistro'}`, color: 0xff8f6e,
        anchor, pos: addMul(anchor, unit(getPath(spec, `elbow.${side}`)), DIR_LEN),
        write: (p) => [{ path: `elbow.${side}`, value: unit(sub(p, anchor)) }],
      });
    }
    if (has(`hand.${side}.palm`)) {
      const anchor = joints[`${side}Wrist`];
      out.push({
        id: `hand.${side}.palm`, label: `verso del palmo ${side === 'r' ? 'destro' : 'sinistro'}`, color: 0xff6ec6,
        anchor, pos: addMul(anchor, unit(getPath(spec, `hand.${side}.palm`)), DIR_LEN),
        write: (p) => [{ path: `hand.${side}.palm`, value: unit(sub(p, anchor)) }],
      });
    }
    // Lato dell'arto su cui appoggia la mano (`on: [attore, giunto, lato, ...]`, vedi grip.js): e' la
    // direzione, nel mondo, da cui la mano arriva sull'arto — [0, 1, 0] = da sopra. Si tira dal giunto
    // afferrato, che sta nell'altro attore: per questo serve il keyframe intero e non i soli giunti.
    const on = getPath(spec, `hand.${side}.on`);
    if (Array.isArray(on) && Array.isArray(on[2]) && kf[on[0]]?.joints?.[on[1]]) {
      const anchor = kf[on[0]].joints[on[1]];
      out.push({
        id: `hand.${side}.on.2`, label: `appoggio ${side === 'r' ? 'destro' : 'sinistro'}: lato dell'arto`, color: 0xffd23f,
        anchor, pos: addMul(anchor, unit(on[2]), DIR_LEN),
        write: (p) => [{ path: `hand.${side}.on.2`, value: unit(sub(p, anchor)) }],
      });
    }
  }
  return out;
}
