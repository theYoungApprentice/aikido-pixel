import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { BODIES, BONE_LENGTH, JOINTS, PARENT, REST_POSE, dist, normalizePose, restPoseAt } from './skeleton.js';
import { validateAnimation, validatePoseActor } from './schema.js';
import { buildActorPose } from './builder.js';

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

// `pelvisTilt`: l'inclinazione del bacino, che serve alle cadute. Finora il bacino girava soltanto
// (`frame(yaw)` da' assi orizzontali) e le anche stavano per forza alla stessa quota: in piedi va bene,
// in un ukemi no. I numeri qui sotto sono misurati con scripts/tmp-probe-ukemi.mjs sul corpo di tori.
describe('pelvisTilt', () => {
  const base = {
    root: [0, 0], yaw: 0, hip: 0.5,
    feet: { r: [-0.2, 0.1, 0, 0], l: [0.2, 0.1, 0, 0] },
  };
  const poseOf = (extra) => buildActorPose({ ...base, ...extra }, 'tori').joints;

  it('senza il campo la posa e identica a com era: nessuna spec esistente si sposta', () => {
    const senza = poseOf({ hip: 0.86, lean: [4, 0] });
    const zero = poseOf({ hip: 0.86, lean: [4, 0], pelvisTilt: [0, 0] });
    for (const j of JOINTS) expect(zero[j]).toEqual(senza[j]);
  });

  it('inclinato indietro corica il busto e lascia le anche alla stessa quota', () => {
    // Il pitch ruota attorno all'asse laterale, che e' l'asse stesso della rotazione: le due anche
    // restano pari (e' il roll a farle salire e scendere, vedi il test dopo). Quello che cambia e'
    // dove va il busto, che eredita la verticale del bacino.
    const dritto = poseOf({});
    const indietro = poseOf({ pelvisTilt: [-90, 0] });
    expect(indietro.lHip[1]).toBeCloseTo(indietro.rHip[1], 6);
    // Busto coricato: il collo finisce dietro al bacino invece che sopra.
    expect(indietro.neck[1]).toBeLessThan(dritto.neck[1] - 0.3);
    expect(indietro.neck[2]).toBeLessThan(indietro.pelvis[2] - 0.3);
  });

  it('inclinato di lato porta le anche a quote diverse, verso sinistra se positivo', () => {
    const p = poseOf({ pelvisTilt: [0, 30] });
    // Misurato: anca sinistra 44,1 cm, destra 55,0 cm. Con il bacino orizzontale il dislivello e' 0.
    expect(p.rHip[1] - p.lHip[1]).toBeGreaterThan(0.08);
    expect(poseOf({}).lHip[1] - poseOf({}).rHip[1]).toBeCloseTo(0, 9);
  });

  it('le ossa restano della loro lunghezza anche con il bacino coricato', () => {
    const p = normalizePose(poseOf({ hip: 0.14, pelvisTilt: [-90, 20] }));
    for (const j of JOINTS) {
      if (PARENT[j]) expect(dist(p[j], p[PARENT[j]])).toBeCloseTo(BONE_LENGTH[j], 6);
    }
  });
});

// `toe`: la direzione del piede. Senza, il piede ha l'imbardata e basta, e la sua pendenza e' un
// dislivello fisso preso dalla posa di riposo: misurato su ushiro-ukemi, la direzione caviglia->punta era
// identica in tutti e 9 i keyframe mentre la gamba si alzava, e la caviglia usciva dal massimo osservato
// (-59 gradi contro -55). Qui si verifica che il campo faccia quello che dice e che assente non cambi nulla.
describe('toe', () => {
  const base = {
    root: [0, 0], yaw: 0, hip: 0.3,
    feet: { r: [-0.12, 0.3, 0.25, 0], l: [0.12, 0.3, 0.25, 0] },
    knee: { r: [0, 1, 0], l: [0, 1, 0] },
  };
  const poseOf = (extra) => buildActorPose({ ...base, ...extra }, 'tori').joints;
  const dir = (a, b) => {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const n = Math.hypot(...d);
    return d.map((v) => v / n);
  };

  it('senza il campo la posa e identica a com era', () => {
    const senza = poseOf({});
    const vuoto = buildActorPose({ ...base, toe: {} }, 'tori').joints;
    for (const j of JOINTS) expect(vuoto[j]).toEqual(senza[j]);
  });

  it('la punta va dove dice la spec, e l osso resta della sua lunghezza', () => {
    const giu = poseOf({ toe: { r: [0, -1, 0], l: [0, -1, 0] } });
    expect(dir(giu.rAnkle, giu.rToe)[1]).toBeCloseTo(-1, 6);
    expect(dist(giu.rToe, giu.rAnkle)).toBeCloseTo(BONE_LENGTH.rToe, 6);
  });

  it('senza il campo la punta NON segue la gamba: e il difetto che il campo serve a correggere', () => {
    // Stessa posa con la caviglia a due quote diverse: la direzione del piede non cambia. Il confronto e'
    // a 12 decimali e non esatto perche' le due pose passano per conti diversi, e l'ultimo bit del double
    // non coincide: dire `toEqual` qui faceva fallire un test che invece descrive la cosa giusta.
    const bassa = poseOf({ feet: { r: [-0.12, 0.3, 0, 0], l: [0.12, 0.3, 0, 0] } });
    const alta = poseOf({ feet: { r: [-0.12, 0.3, 0.5, 0], l: [0.12, 0.3, 0.5, 0] } });
    dir(alta.rAnkle, alta.rToe).forEach((v, i) => expect(v).toBeCloseTo(dir(bassa.rAnkle, bassa.rToe)[i], 12));
  });
});
