import { describe, expect, it } from 'vitest';
import { bodyCapsules, framePenetrations, segSegDist } from './collision.js';
import { BODIES, restPoseAt } from './skeleton.js';

const pose = (J) => ({ joints: J, hands: {} });

describe('compenetrazioni (capsule)', () => {
  it('distanza tra segmenti: paralleli, incrociati, punto-segmento', () => {
    expect(segSegDist([0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0])).toBeCloseTo(1, 6);
    expect(segSegDist([-1, 0, 0], [1, 0, 0], [0, -1, 0.3], [0, 1, 0.3])).toBeCloseTo(0.3, 6);
    expect(segSegDist([0, 0, 0], [0, 0, 0], [2, -1, 0], [2, 1, 0])).toBeCloseTo(2, 6);
    expect(segSegDist([0, 0, 0], [1, 0, 0], [3, 0, 0], [4, 0, 0])).toBeCloseTo(2, 6);
  });

  it('la posa neutra (braccia lungo i fianchi) non ha compenetrazioni: i raggi sono tarati li\'', () => {
    for (const a of ['tori', 'uke']) {
      expect(framePenetrations({ [a]: pose(BODIES[a].neutral) }, [a])).toEqual([]);
    }
  });

  it('due corpi lontani nessuna; un avambraccio dentro il petto dell\'altro si', () => {
    const tori = restPoseAt(0, 0, 0, BODIES.tori);
    const uke = restPoseAt(0, 2, 180, BODIES.uke);
    expect(framePenetrations({ tori: pose(tori), uke: pose(uke) }, ['tori', 'uke'])).toEqual([]);
    const near = structuredClone(uke);
    // Avambraccio destro di uke spostato dentro il petto di tori.
    const chest = tori.spine.map((v, i) => (v + tori.neck[i]) / 2);
    const d = chest.map((v, i) => v - near.rWrist[i]);
    for (const j of ['rElbow', 'rWrist']) near[j] = near[j].map((v, i) => v + d[i]);
    const hits = framePenetrations({ tori: pose(tori), uke: pose(near) }, ['tori', 'uke']);
    expect(hits.some((h) => h.a.startsWith('tori.petto') && h.b === 'uke.avambraccio_r')).toBe(true);
  });

  it('il braccio dentro il proprio busto viene segnalato; la mano che ha un contatto sull\'altro no', () => {
    const J = structuredClone(BODIES.tori.neutral);
    // Gomito sinistro portato al centro del petto.
    J.lElbow = J.spine.map((v, i) => (v + J.neck[i]) / 2);
    expect(framePenetrations({ tori: pose(J) }, ['tori']).some((h) => h.a === 'tori.braccio_l' || h.a === 'tori.avambraccio_l')).toBe(true);
    // La mano destra di tori appoggiata sul polso di uke, con la mano dentro l'avambraccio di uke: contatto voluto.
    const tori = restPoseAt(0, 0, 0, BODIES.tori);
    const uke = restPoseAt(0, 2, 180, BODIES.uke);
    const d = uke.rWrist.map((v, i) => tori.rWrist[i] + 0.03 - v);
    for (const j of ['rElbow', 'rWrist']) uke[j] = uke[j].map((v, i) => v + d[i]);
    const s = { tori: { joints: tori, hands: { r: { state: 'open', grip: { actor: 'uke', joint: 'rWrist' } } } }, uke: pose(uke) };
    expect(framePenetrations(s, ['tori', 'uke']).some((h) => h.a === 'tori.mano_r')).toBe(false);
  });

  it('capsule solo per le parti con i giunti presenti', () => {
    const caps = bodyCapsules({ pelvis: [0, 0.9, 0], spine: [0, 1.2, 0], neck: [0, 1.45, 0], lShoulder: [0.18, 1.4, 0], rShoulder: [-0.18, 1.4, 0] });
    expect(caps.every((c) => c.part === 'torso')).toBe(true);
  });
});
