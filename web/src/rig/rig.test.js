import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BODIES, BONE_LENGTH, JOINTS, PARENT, REST_POSE, dist, normalizePose, restPoseAt } from './skeleton.js';
import { validateAnimation, validatePoseActor } from './schema.js';

const example = JSON.parse(
  readFileSync(new URL('../../../data/examples/two-poses.json', import.meta.url), 'utf8'),
);

describe('skeleton', () => {
  it('ogni giunto ha un padre noto (tranne la radice)', () => {
    for (const j of JOINTS) {
      if (j === 'pelvis') expect(PARENT[j]).toBeNull();
      else expect(JOINTS).toContain(PARENT[j]);
    }
  });

  it('normalizePose impone le lunghezze delle ossa', () => {
    const stretched = structuredClone(REST_POSE);
    stretched.lWrist = [2, 2, 2]; // polso lontanissimo
    const n = normalizePose(stretched);
    for (const j of JOINTS) {
      if (PARENT[j]) expect(dist(n[j], n[PARENT[j]])).toBeCloseTo(BONE_LENGTH[j], 6);
    }
  });

  it('normalizePose e idempotente sulla posa di riposo', () => {
    const n = normalizePose(REST_POSE);
    for (const j of JOINTS) {
      n[j].forEach((v, i) => expect(v).toBeCloseTo(REST_POSE[j][i], 6));
    }
  });

  it('giunti mancanti ripiegano sulla posa di riposo', () => {
    const n = normalizePose({ pelvis: [1, 0.95, 1] });
    expect(n.head[0]).toBeCloseTo(1, 6);
    expect(n.head[1]).toBeGreaterThan(1.5);
  });

  it('restPoseAt ruota di 180 gradi invertendo destra e sinistra', () => {
    const p = restPoseAt(0, 0.45, 180);
    expect(p.lShoulder[0]).toBeLessThan(-0.15); // la spalla sinistra passa sul lato -X
    expect(p.lToe[2]).toBeLessThan(p.lAnkle[2]); // guarda verso -Z
  });

  it('i due corpi hanno proporzioni proprie e ricavate dai modelli', () => {
    expect(BODIES.tori.height).toBeGreaterThan(1.6);
    expect(BODIES.uke.height).toBeGreaterThan(1.6);
    for (const b of [BODIES.tori, BODIES.uke]) {
      const n = normalizePose(b.neutral, b);
      for (const j of JOINTS) n[j].forEach((v, i) => expect(v).toBeCloseTo(b.neutral[j][i], 6));
    }
    expect(BODIES.tori.boneLength.lKnee).not.toBeCloseTo(BODIES.uke.boneLength.lKnee, 4);
  });
});

describe('schema', () => {
  it('accetta le pose di esempio', () => {
    expect(validateAnimation(example)).toEqual([]);
  });

  it('segnala giunti mancanti e stati mano non validi', () => {
    const bad = structuredClone(example.keyframes[0].tori);
    delete bad.joints.head;
    bad.hands = { l: 'pugno' };
    const errs = validatePoseActor(bad);
    expect(errs.some((e) => e.includes('head'))).toBe(true);
    expect(errs.some((e) => e.includes('hands.l'))).toBe(true);
  });

  it('segnala tempi non crescenti e contatti non validi', () => {
    const bad = structuredClone(example);
    bad.keyframes[1].t = 0;
    bad.keyframes[1].contacts[0].to.joint = 'ala';
    const errs = validateAnimation(bad);
    expect(errs.some((e) => e.includes('deve crescere'))).toBe(true);
    expect(errs.some((e) => e.includes('contacts'))).toBe(true);
  });
});
