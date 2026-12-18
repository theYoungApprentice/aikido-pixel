import { describe, expect, it } from 'vitest';
import { analyze, circularMean, cleanupCandidate, compare, findContacts, measure } from './cleanup.js';
import { coordsToPose, poseToCoords } from '../rig/dof.js';
import { BODIES, JOINTS, PARENT, dist, restPoseAt } from '../rig/skeleton.js';
import { validateAnimation } from '../rig/schema.js';

// Animazione sintetica: tori fermo in piedi, uke accanto. `tweak(i, coords)` altera il fotogramma i.
const build = (times, tweak = null, hands = null) => {
  const kf = times.map((t, i) => {
    const out = { t, label: `k${i}`, minor: i !== 0 && i !== times.length - 1, contacts: [] };
    for (const [actor, x] of [['tori', 0], ['uke', 1.2]]) {
      const c = poseToCoords(restPoseAt(x, 0, actor === 'uke' ? 180 : 0, BODIES[actor]));
      if (tweak) tweak(i, c, actor);
      out[actor] = { joints: coordsToPose(c, actor), hands: hands?.(i, actor) ?? { l: 'open', r: 'open' } };
    }
    return out;
  });
  return { schemaVersion: 1, id: 'test', kind: 'combo', status: 'draft', title: 'test', actors: ['tori', 'uke'], keyframes: kf };
};

describe('cleanup temporale: contratto e vincoli rigidi', () => {
  it('non modifica l\'animazione di partenza: il candidato e un oggetto nuovo', () => {
    const anim = build([0, 0.2, 0.4]);
    const copy = structuredClone(anim);
    const cand = cleanupCandidate(anim, { step: 0.1 });
    expect(anim).toEqual(copy);
    expect(cand).not.toBe(anim);
    expect(validateAnimation(cand)).toEqual([]);
  });

  it('le ancore restano identiche al bit, non "quasi"', () => {
    const anim = build([0, 0.2, 0.4], (i, c) => { if (i === 1) c.bones.rElbow[0] += 50; });
    const cand = cleanupCandidate(anim, { step: 0.05 });
    const cmp = compare(anim, cand, [], { step: 0.05 });
    expect(cmp.anchorError).toBe(0);
    for (const t of [0, 0.4]) {
      const a = anim.keyframes.find((k) => k.t === t);
      const b = cand.keyframes.find((k) => k.t === t);
      expect(b.tori.joints).toEqual(a.tori.joints);
    }
  });

  it('un picco spurio fra due ancore viene ridotto senza spostare le ancore', () => {
    const anim = build([0, 0.1, 0.2, 0.3, 0.4], (i, c, actor) => {
      if (i === 2 && actor === 'tori') c.bones.rElbow[1] += 60; // scatto solo a meta'
    });
    const before = measure(anim, [], { step: 0.05 }).jerk.tori.worst;
    const cand = cleanupCandidate(anim, { step: 0.05 });
    const after = measure(cand, [], { step: 0.05 }).jerk.tori.worst;
    expect(after).toBeLessThan(before);
    expect(compare(anim, cand, [], { step: 0.05 }).anchorError).toBe(0);
  });

  it('conserva lunghezze delle ossa e gerarchia', () => {
    const anim = build([0, 0.1, 0.2], (i, c) => { if (i === 1) c.bones.lKnee[0] += 25; });
    const cand = cleanupCandidate(anim, { step: 0.05 });
    for (const k of cand.keyframes) {
      for (const actor of ['tori', 'uke']) {
        const L = BODIES[actor].boneLength;
        for (const j of JOINTS) {
          if (!PARENT[j]) continue;
          expect(dist(k[actor].joints[j], k[actor].joints[PARENT[j]])).toBeCloseTo(L[j], 6);
        }
      }
    }
  });

  it('niente rotazione lunga artificiale a cavallo di +-180 gradi', () => {
    // Media circolare: fra 170 e -170 la via breve passa per 180, non per 0.
    expect(Math.abs(circularMean([170, -170]))).toBeCloseTo(180, 6);
    expect(circularMean([10, -10])).toBeCloseTo(0, 6);
    const anim = build([0, 0.1, 0.2], (i, c) => { c.bones.rElbow[1] = [170, 178, -170][i]; });
    const cand = cleanupCandidate(anim, { step: 0.05 });
    for (const k of cand.keyframes) {
      const az = poseToCoords(k.tori.joints).bones.rElbow[1];
      expect(Math.abs(az)).toBeGreaterThan(150); // resta vicino a 180: non ha fatto il giro da 0
    }
  });

  it('una sequenza gia coerente non peggiora in modo significativo', () => {
    const anim = build([0, 0.1, 0.2, 0.3], (i, c) => { c.bones.rElbow[0] += i * 5; }); // rampa regolare
    const before = measure(anim, [], { step: 0.05 });
    const cand = cleanupCandidate(anim, { step: 0.05 });
    const after = measure(cand, [], { step: 0.05 });
    expect(after.jerk.tori.worst).toBeLessThanOrEqual(before.jerk.tori.worst + 1);
    expect(compare(anim, cand, [], { step: 0.05 }).deviation).toBeLessThan(0.02); // meno di 2 cm
  });

  it('i contatti dichiarati si riconoscono, quelli dei piedi restano provvisori, la vicinanza non diventa presa', () => {
    const grab = (i, actor) => (actor === 'uke' && i > 0
      ? { l: 'open', r: { state: 'katana', grip: { actor: 'tori', joint: 'rWrist' } } }
      : { l: 'open', r: 'open' });
    const contacts = findContacts(build([0, 0.1, 0.2, 0.3], null, grab), { step: 0.05 });
    const mani = contacts.filter((c) => c.kind === 'mano');
    expect(mani).toHaveLength(1);
    expect(mani[0]).toMatchObject({ actor: 'uke', status: 'dichiarato', confidence: 1 });
    expect(mani[0].target).toMatchObject({ actor: 'tori', joint: 'rWrist' });
    // I piedi fermi a terra: inferiti, quindi provvisori e con confidenza < 1.
    const piedi = contacts.filter((c) => c.kind === 'piede');
    expect(piedi.length).toBeGreaterThan(0);
    for (const c of piedi) expect(c.status).toBe('provvisorio');
    // Senza dichiarazione, due mani vicine NON generano un contatto.
    const vicino = findContacts(build([0, 0.1, 0.2]), { step: 0.05 });
    expect(vicino.some((c) => c.kind === 'mano')).toBe(false);
  });

  it('vincoli incompatibili: esito non applicabile e originale intatto', () => {
    // Appoggio del piede dichiarato su tutto l'intervallo, ma le ancore spostano il corpo: non si puo' soddisfare.
    const anim = build([0, 0.2, 0.4]);
    for (const [i, dx] of [[2, 0.5]]) {
      for (const j of JOINTS) anim.keyframes[i].tori.joints[j] = anim.keyframes[i].tori.joints[j].map((v, k) => (k === 0 ? v + dx : v));
    }
    const copy = structuredClone(anim);
    const contacts = [{ actor: 'tori', effector: 'rAnkle', kind: 'piede', target: null, from: 0, to: 0.4, status: 'dichiarato', confidence: 1, anchor: [...anim.keyframes[0].tori.joints.rAnkle] }];
    const cand = cleanupCandidate(anim, { step: 0.1, contacts });
    const cmp = compare(anim, cand, contacts, { step: 0.1 });
    expect(cmp.ok).toBe(false); // lo scivolamento resta oltre la tolleranza: niente falso successo
    expect(anim).toEqual(copy); // e l'originale non e' stato toccato
  });

  it('analyze non modifica nulla e riporta ancore e contatti', () => {
    const anim = build([0, 0.1, 0.2]);
    const copy = structuredClone(anim);
    const a = analyze(anim, { step: 0.05 });
    expect(anim).toEqual(copy);
    expect(a.anchors).toEqual([0, 0.2]); // i `minor` non sono ancore
    expect(a.before).toHaveProperty('footSlip');
  });
});
