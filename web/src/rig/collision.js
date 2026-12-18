// Compenetrazioni tra parti del corpo, sui giunti (engine-agnostic): ogni parte e' una capsula
// (segmento + raggio). Si controllano:
//  - tra attori diversi: tutte le parti (tranne la mano che ha un contatto dichiarato su quell'attore:
//    appoggiare o afferrare e' un contatto voluto);
//  - nello stesso attore: braccio (meta' verso il gomito), avambraccio e mano contro busto, testa,
//    gambe e l'altro braccio (il braccio non deve passare dentro il proprio corpo).
// Raggi misurati sulla mesh MPFB dei due attori (scripts/measure-body-radii.mjs): 75esimo percentile della
// distanza dei vertici dall'osso (tori e uke differiscono di < 3 mm; coscia: tra 50esimo e 75esimo, perche' si
// assottiglia verso il ginocchio). Il busto e' piu' largo che profondo:
// due capsule affiancate per tratto (raggio = meta' profondita', centro avanzato come nella mesh).
// Una sovrapposizione sotto TOLERANCE (tessuti e stoffa che si comprimono) non conta.

import { handSpec } from './handposes.js';

export const BODY_RADII = {
  upperArm: 0.054, forearm: 0.037, hand: 0.035, thigh: 0.09, shin: 0.065, head: 0.091,
  torsoDepth: 0.105, // meta' profondita' del busto
  torsoFwd: 0.025, // il centro del busto e' davanti alla linea dei giunti della colonna
  // Scostamento laterale delle due capsule del busto (meta' larghezza - raggio). Il petto e la coscia sono
  // tarati sulla posa neutra (braccia lungo i fianchi): li' braccio e mano toccano appena busto e coscia
  // (circa 0 cm di sovrapposizione), che e' un contatto, non una compenetrazione.
  abdomenSide: 0.035, chestSide: 0.045,
};
export const TOLERANCE = 0.02; // m
// Un arto appoggiato al PROPRIO busto e' un contatto, non una compenetrazione: stoffa e tessuti si comprimono e il
// braccio che tiene il gomito dell'altro preme contro il petto. Soglia piu' larga solo per questo caso, dentro lo
// stesso corpo. E' provvisoria: con la geometria presa dalla mesh (non capsule a mano) si potra' misurare davvero.
export const SELF_TORSO_TOLERANCE = 0.05; // m
// Chi tiene un arto ci appoggia contro anche l'avambraccio, e le due braccia che tengono lo stesso arto si toccano
// fra loro: anche questo e' contatto. Vale SOLO fra l'avambraccio della mano che ha un contatto dichiarato e l'arto
// che tiene (o l'altro avambraccio che tiene lo stesso arto). Provvisoria come SELF_TORSO_TOLERANCE.
export const HOLD_TOLERANCE = 0.04; // m
const HAND_LEN = 0.09; // dal polso verso le nocche (la mano prosegue l'avambraccio, in prima approssimazione)

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return mul(a, 1 / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lerp = (a, b, t) => add(a, mul(sub(b, a), t));

/** Distanza minima tra i segmenti p1-q1 e p2-q2 (Ericson, Real-Time Collision Detection 5.1.9). */
export function segSegDist(p1, q1, p2, q2) {
  const d1 = sub(q1, p1);
  const d2 = sub(q2, p2);
  const r = sub(p1, p2);
  const a = dot(d1, d1);
  const e = dot(d2, d2);
  const f = dot(d2, r);
  let s;
  let t;
  if (a < 1e-12 && e < 1e-12) return len(r);
  if (a < 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)); } else {
    const c = dot(d1, r);
    if (e < 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else {
      const b = dot(d1, d2);
      const den = a * e - b * b;
      s = den > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / den)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  return len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}

/** Capsule di un corpo dai giunti: { name, part, side, a, b, r }. Le parti con giunti mancanti si saltano. */
export function bodyCapsules(J) {
  const R = BODY_RADII;
  if (!J.pelvis || !J.neck || !J.spine || !J.lShoulder || !J.rShoulder) return [];
  const up = norm(sub(J.neck, J.pelvis));
  const latRaw = J.lHip && J.rHip ? sub(add(J.lShoulder, J.lHip), add(J.rShoulder, J.rHip)) : sub(J.lShoulder, J.rShoulder);
  const lat = norm(sub(latRaw, mul(up, dot(latRaw, up))));
  const fwd = cross(lat, up);
  const off = (side, k) => add(mul(lat, side * k), mul(fwd, R.torsoFwd));
  const caps = [];
  const torsoLow = add(J.pelvis, mul(up, 0.03));
  const torsoTop = sub(J.neck, mul(up, 0.07));
  for (const s of [1, -1]) {
    caps.push({ name: `addome_${s > 0 ? 'l' : 'r'}`, part: 'torso', a: add(torsoLow, off(s, R.abdomenSide)), b: add(J.spine, off(s, R.abdomenSide)), r: R.torsoDepth });
    caps.push({ name: `petto_${s > 0 ? 'l' : 'r'}`, part: 'torso', a: add(J.spine, off(s, R.chestSide)), b: add(torsoTop, off(s, R.chestSide)), r: R.torsoDepth });
  }
  if (J.head) {
    const hc = add(add(J.head, mul(up, 0.02)), mul(fwd, 0.06));
    caps.push({ name: 'testa', part: 'head', a: hc, b: hc, r: R.head });
  }
  const seg = (name, part, side, a, b, r) => { if (a && b) caps.push({ name, part, side, a, b, r }); };
  for (const side of ['l', 'r']) {
    const S = J[`${side}Shoulder`];
    const E = J[`${side}Elbow`];
    const W = J[`${side}Wrist`];
    seg(`braccio_${side}`, 'upperArm', side, S, E, R.upperArm);
    seg(`avambraccio_${side}`, 'forearm', side, E, W, R.forearm);
    if (E && W) seg(`mano_${side}`, 'hand', side, W, add(W, mul(norm(sub(W, E)), HAND_LEN)), R.hand);
    seg(`coscia_${side}`, 'thigh', side, J[`${side}Hip`], J[`${side}Knee`], R.thigh);
    seg(`gamba_${side}`, 'shin', side, J[`${side}Knee`], J[`${side}Ankle`], R.shin);
  }
  return caps;
}

const ARM = new Set(['upperArm', 'forearm', 'hand']);

/** Coppie nello stesso corpo da controllare: un segmento del braccio contro il resto (non contro se stesso). */
function selfPairs(caps) {
  const out = [];
  for (const c of caps) {
    if (!ARM.has(c.part)) continue;
    // Il braccio parte dalla spalla, che sta sul bordo del busto: conta solo la meta' verso il gomito.
    const a = c.part === 'upperArm' ? { ...c, a: lerp(c.a, c.b, 0.5) } : c;
    for (const o of caps) {
      if (o === c) continue;
      if (o.side === c.side && ARM.has(o.part)) continue; // stesso braccio: segmenti attaccati
      if (ARM.has(o.part) && o.side !== c.side && c.side > o.side) continue; // coppia tra le braccia una volta sola
      out.push([a, o]);
    }
  }
  return out;
}

/** Mani con un contatto dichiarato: { r: { actor, limb } } con limb = lato dell'arto tenuto ('l' | 'r'). */
function contactHands(pose) {
  const out = {};
  for (const side of ['l', 'r']) {
    const h = handSpec(pose.hands?.[side]);
    if (h.grip?.actor) out[side] = { actor: h.grip.actor, limb: h.grip.joint?.[0] === 'l' ? 'l' : 'r' };
  }
  return out;
}

/**
 * Compenetrazioni in un fotogramma `s` (come da player.sample: { attore: { joints, hands } }).
 * Restituisce [{ a: 'tori.avambraccio_r', b: 'uke.petto_l', depth }] con depth > tol.
 */
export function framePenetrations(s, actors, tol = TOLERANCE) {
  const caps = {};
  for (const a of actors) caps[a] = bodyCapsules(s[a].joints);
  const out = [];
  const test = (an, c, bn, o, extra = 0) => {
    const depth = c.r + o.r - segSegDist(c.a, c.b, o.a, o.b);
    const selfTorso = an === bn && ((c.part === 'torso' && ARM.has(o.part)) || (o.part === 'torso' && ARM.has(c.part)));
    if (depth > Math.max(tol, extra, selfTorso ? SELF_TORSO_TOLERANCE : 0)) out.push({ a: `${an}.${c.name}`, b: `${bn}.${o.name}`, depth });
  };
  // Avambracci che tengono lo stesso arto: si toccano, non si compenetrano.
  const holds = {};
  for (const a of actors) holds[a] = contactHands(s[a]);
  const bothHold = (a) => {
    const h = holds[a];
    return h.l && h.r && h.l.actor === h.r.actor && h.l.limb === h.r.limb;
  };
  for (const a of actors) {
    for (const [c, o] of selfPairs(caps[a])) {
      const forearms = c.part === 'forearm' && o.part === 'forearm' && bothHold(a);
      test(a, c, a, o, forearms ? HOLD_TOLERANCE : 0);
    }
  }
  for (let i = 0; i < actors.length; i++) {
    for (let j = i + 1; j < actors.length; j++) {
      const [A, B] = [actors[i], actors[j]];
      const ha = holds[A];
      const hb = holds[B];
      const held = (h, c, o) => h[c.side]?.actor && ARM.has(o.part) && o.side === h[c.side].limb;
      for (const c of caps[A]) {
        if (c.part === 'hand' && ha[c.side]?.actor === B) continue;
        for (const o of caps[B]) {
          if (o.part === 'hand' && hb[o.side]?.actor === A) continue;
          // L'avambraccio di chi tiene appoggia sull'arto tenuto.
          const touching = (c.part === 'forearm' && held(ha, c, o)) || (o.part === 'forearm' && held(hb, o, c));
          test(A, c, B, o, touching ? HOLD_TOLERANCE : 0);
        }
      }
    }
  }
  return out;
}

/**
 * Compenetrazioni lungo tutta l'animazione, raggruppate per coppia di parti:
 * [{ a, b, from, to, frames, worst, at }]. `sampleFn(anim, t)` = player.sample.
 */
export function animationPenetrations(anim, sampleFn, { step = 0.02, tol = TOLERANCE } = {}) {
  const end = anim.keyframes.at(-1).t;
  const groups = new Map();
  for (let k = 0; k * step <= end + 1e-9; k++) {
    const t = Math.round(k * step * 1000) / 1000;
    for (const p of framePenetrations(sampleFn(anim, t), anim.actors, tol)) {
      const key = `${p.a}|${p.b}`;
      const g = groups.get(key);
      if (!g) groups.set(key, { a: p.a, b: p.b, from: t, to: t, frames: 1, worst: p.depth, at: t });
      else {
        g.to = t;
        g.frames++;
        if (p.depth > g.worst) { g.worst = p.depth; g.at = t; }
      }
    }
  }
  return [...groups.values()].sort((x, y) => x.from - y.from);
}
