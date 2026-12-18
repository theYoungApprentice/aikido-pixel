// Orientamento della mano (direzione polso -> nocche e normale del palmo) ricavato dalla POSA, senza il rig.
// Funzioni pure: servono a misurare gli angoli del POLSO (prono-supinazione, flessione, deviazione) dove
// prima non si potevano misurare, cioe' nei controlli del build (phases.js), e non solo nell'audit sul rig.
//
// Perche' esiste: il rig (rigged.js, _handTarget/_poseHand) ricava aim e palm con questa stessa logica, ma
// dalle quaternioni delle ossa; misurare il polso "a occhio" dalla sola specifica della mano dava risultati
// diversi dall'audit. Qui la logica e' una sola, e un test confronta i due numeri sul rig vero.
//
// Casi, nell'ordine in cui li tratta il rig:
//   1. presa gia' risolta dal player (`frame.aim` / `frame.palm` nella posa interpolata): si usa quella;
//   2. presa che inizia o finisce (`blend` < 1 con `frame`): orientamento mescolato fra mano libera e presa;
//   3. presa dichiarata in un keyframe: la risolve gripHandFrame (stessa funzione del rig);
//   4. mano libera con palmo indicato: la mano prosegue l'avambraccio, il palmo e' quello richiesto;
//   5. mano libera senza palmo (o con palmo quasi parallelo all'avambraccio): l'orientamento dipende da come
//      l'avambraccio e' arrivato li' (lo porta il rig, "mano rilassata"): non e' ricavabile dalla posa e la
//      funzione restituisce null, cosi' chi misura sa di non poterlo fare invece di misurare un numero falso.

import { handSpec, CONTACT_STATES } from './handposes.js';
import { gripHandFrame, resolveGrip } from './grip.js';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
const ortho = (v, ax) => { const d = dot(v, ax); return [v[0] - ax[0] * d, v[1] - ax[1] * d, v[2] - ax[2] * d]; };
const slerp = (p, q, u) => {
  const c = Math.min(1, Math.max(-1, dot(p, q)));
  const th = Math.acos(c);
  if (th < 1e-4) return norm([p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, p[2] + (q[2] - p[2]) * u]);
  const s0 = Math.sin((1 - u) * th) / Math.sin(th);
  const s1 = Math.sin(u * th) / Math.sin(th);
  return norm([p[0] * s0 + q[0] * s1, p[1] * s0 + q[1] * s1, p[2] * s0 + q[2] * s1]);
};
/** Palmo quasi parallelo all'avambraccio: la richiesta non definisce la rotazione (stessa soglia del rig). */
export const PALM_PARALLEL = 0.7;

/**
 * { aim, palm } della mano `side` di `actor`, oppure null se l'orientamento non e' definito dalla posa.
 * `pose` = { joints, hands }, `poses` = stato del fotogramma (serve per l'arto afferrato).
 */
export function handOrientation(pose, side, actor, poses = null) {
  const spec = handSpec(pose.hands?.[side]);
  const fore = norm(sub(pose.joints[`${side}Wrist`], pose.joints[`${side}Elbow`]));
  if (!fore) return null;

  const freeOrient = (palmSpec) => {
    if (!palmSpec) return null; // palmo portato dall'avambraccio: non ricavabile dalla posa
    const raw = norm(palmSpec);
    if (!raw || Math.abs(dot(raw, fore)) > PALM_PARALLEL) return null;
    const p = norm(ortho(raw, fore));
    return p ? { aim: fore, palm: p } : null;
  };

  // 1. presa gia' risolta dal player.
  if (spec.frame?.aim && spec.frame?.palm && spec.blend === undefined) {
    const aim = norm(spec.frame.aim);
    const palm = aim ? norm(ortho(spec.frame.palm, aim)) : null;
    return aim && palm ? { aim, palm } : null;
  }

  // 2. presa che inizia o finisce: il rig passa con continuita' dall'orientamento libero a quello della presa.
  if (spec.blend !== undefined && spec.blend < 1 && spec.frame?.aim) {
    const gAim = norm(spec.frame.aim);
    const gPalm = norm(spec.frame.palm);
    if (!gAim || !gPalm) return null;
    const free = freeOrient(handSpec(spec.from).palm ?? null);
    if (!free) return null; // da una mano il cui orientamento non e' definito non si misura nulla
    const aim = slerp(free.aim, gAim, spec.blend);
    const palm = aim ? norm(ortho(slerp(free.palm, gPalm, spec.blend), aim)) : null;
    return aim && palm ? { aim, palm } : null;
  }

  // 3. presa dichiarata nel keyframe: stessa soluzione che usa il rig.
  if (CONTACT_STATES.has(spec.state) && spec.grip && poses) {
    const grip = resolveGrip(spec.grip, poses);
    if (grip) {
      const fr = gripHandFrame(pose.joints, side, grip, actor, spec.grip.side ?? null, pose.gripSign?.[side] ?? null);
      const aim = norm(fr.aim);
      const palm = aim ? norm(ortho(fr.palm, aim)) : null;
      if (aim && palm) return { aim, palm };
    }
    return null;
  }

  // 4-5. mano libera. Fra due keyframe con palmi diversi il rig mescola le due richieste.
  if (spec.mix) {
    const pa = handSpec(spec.mix.from).palm;
    const pb = handSpec(spec.mix.to).palm;
    if (!pa || !pb) return null;
    const a = norm(pa);
    const b = norm(pb);
    if (!a || !b) return null;
    const raw = norm([a[0] + (b[0] - a[0]) * spec.mix.w, a[1] + (b[1] - a[1]) * spec.mix.w, a[2] + (b[2] - a[2]) * spec.mix.w]);
    return freeOrient(raw);
  }
  return freeOrient(spec.palm ?? null);
}
