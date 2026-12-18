// Schema delle pose e delle animazioni (JSON engine-agnostic, riusabile da Godot).
//
// Animazione:
// {
//   "schemaVersion": 1,
//   "id": "tachi.katate-dori-ai-hanmi.ikkyo", "kind": "combo|move|attack",
//   "variant": "omote|ura|null", "status": "draft|reviewed",
//   "title": "...", "actors": ["tori", "uke"],
//   "keyframes": [ {
//       "t": 0.0, "label": "...",
//       "tori": { "joints": { pelvis:[x,y,z], ... }, "hands": { "l": "open", "r": { "state": "katana", "grip": {"actor":"uke","joint":"rWrist"} } } },
//       "uke":  { ... },
//       "contacts": [ { "from": {"actor":"uke","joint":"rWrist"}, "to": {"actor":"tori","joint":"lWrist"}, "type": "grab" } ]
//   } ],
//   "phases": [ ... ]   // facoltativo: fasi e regole verificabili, vedi phases.js
// }

import { JOINTS } from './skeleton.js';
import { HAND_STATES, HAND_STATE_ALIASES } from './handposes.js';
import { validatePhases } from './phases.js';
import { CONTACT_MODES } from './grip.js';

export const SCHEMA_VERSION = 1;
export const KINDS = ['combo', 'move', 'attack'];
export const STATUSES = ['draft', 'reviewed'];
export const CONTACT_TYPES = ['grab', 'hold', 'push', 'strike'];

const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n));

/** Valida una posa di un attore. Restituisce la lista di errori (vuota se valida). */
export function validatePoseActor(pose, path = 'pose') {
  const errors = [];
  if (!pose || typeof pose !== 'object') return [`${path}: posa mancante`];
  const joints = pose.joints;
  if (!joints || typeof joints !== 'object') return [`${path}.joints: mancante`];
  for (const j of JOINTS) {
    if (!(j in joints)) errors.push(`${path}.joints.${j}: giunto mancante`);
    else if (!isVec3(joints[j])) errors.push(`${path}.joints.${j}: deve essere [x, y, z] numerico`);
  }
  for (const j of Object.keys(joints)) {
    if (!JOINTS.includes(j)) errors.push(`${path}.joints.${j}: giunto sconosciuto`);
  }
  const hands = pose.hands ?? {};
  for (const side of ['l', 'r']) {
    if (!(side in hands)) continue;
    const h = hands[side];
    const state = typeof h === 'string' ? h : h?.state;
    const canonical = HAND_STATE_ALIASES[state] ?? state;
    if (!HAND_STATES.includes(canonical)) {
      errors.push(`${path}.hands.${side}: stato non valido '${state}'`);
    }
    if (h && typeof h === 'object') {
      if (h.palm !== undefined && !isVec3(h.palm)) errors.push(`${path}.hands.${side}.palm: deve essere [x, y, z]`);
      if (h.grip !== undefined && (typeof h.grip.actor !== 'string' || typeof h.grip.joint !== 'string')) {
        errors.push(`${path}.hands.${side}.grip: deve essere { actor, joint }`);
      }
      if (h.grip?.mode !== undefined && !CONTACT_MODES.includes(h.grip.mode)) {
        errors.push(`${path}.hands.${side}.grip.mode: atteso ${CONTACT_MODES.join(' | ')}`);
      }
    }
  }
  return errors;
}

/** Valida un'animazione completa. */
export function validateAnimation(anim) {
  const errors = [];
  if (!anim || typeof anim !== 'object') return ['animazione non valida'];
  if (anim.schemaVersion !== SCHEMA_VERSION) errors.push(`schemaVersion deve essere ${SCHEMA_VERSION}`);
  if (typeof anim.id !== 'string' || !anim.id) errors.push('id mancante');
  if (!KINDS.includes(anim.kind)) errors.push(`kind non valido '${anim.kind}'`);
  if (!STATUSES.includes(anim.status)) errors.push(`status non valido '${anim.status}'`);
  if (!Array.isArray(anim.actors) || anim.actors.length === 0) {
    errors.push('actors mancante');
    return errors;
  }
  if (!Array.isArray(anim.keyframes) || anim.keyframes.length === 0) {
    errors.push('keyframes mancanti');
    return errors;
  }
  let prevT = -Infinity;
  anim.keyframes.forEach((kf, i) => {
    const p = `keyframes[${i}]`;
    if (kf.minor !== undefined && typeof kf.minor !== 'boolean') errors.push(`${p}.minor deve essere booleano`);
    if (!Number.isFinite(kf.t)) errors.push(`${p}.t non numerico`);
    else if (kf.t <= prevT) errors.push(`${p}.t deve crescere (${kf.t} <= ${prevT})`);
    else prevT = kf.t;
    for (const actor of anim.actors) {
      errors.push(...validatePoseActor(kf[actor], `${p}.${actor}`));
    }
    for (const [ci, c] of (kf.contacts ?? []).entries()) {
      const cp = `${p}.contacts[${ci}]`;
      if (!CONTACT_TYPES.includes(c.type)) errors.push(`${cp}.type non valido '${c.type}'`);
      for (const end of ['from', 'to']) {
        const e = c[end];
        if (!e || !anim.actors.includes(e.actor) || !JOINTS.includes(e.joint)) {
          errors.push(`${cp}.${end}: attore o giunto non valido`);
        }
      }
    }
  });
  if (anim.keyframes[0]?.t !== 0) errors.push('il primo keyframe deve avere t = 0');
  errors.push(...validatePhases(anim));
  return errors;
}
