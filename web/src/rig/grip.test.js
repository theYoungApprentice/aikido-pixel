import { describe, expect, it } from 'vitest';
import { gripGap, gripHandFrame, gripSide, resolveGrip, solveGripArm, thumbDir } from './grip.js';
import { armCost, torsoFrame } from './arm.js';
import { buildActorPose, compileAnimation, compileKeyframes } from './builder.js';
import { HAND_POSES, resolveHandPose, handSpec } from './handposes.js';
import { sample } from '../anim/player.js';
import { dist } from './skeleton.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Tori con il braccio destro avanti; uke di fronte che afferra il polso destro di tori (ai-hanmi).
const toriSpec = { root: [0, -0.45], yaw: 25, hands: { r: [0.0, 1.0, -0.02] } };
const ukeSpec = { root: [0, 0.38], yaw: 205, lean: [16, 0], hand: { r: { state: 'katana', on: ['tori', 'rWrist'] } } };

describe('handposes', () => {
  it('i preset hanno tutte le dita e i ritocchi per tecnica sovrascrivono solo cio che indicano', () => {
    for (const p of Object.values(HAND_POSES)) {
      for (const f of ['index', 'middle', 'ring', 'pinky']) expect(p[f]).toHaveLength(3);
      expect(p.thumb).toHaveLength(4);
    }
    const r = resolveHandPose({ state: 'katana', fingers: { index: [10, 10, 10] } });
    expect(r.index).toEqual([10, 10, 10]);
    expect(r.pinky).toEqual(HAND_POSES.katana.pinky);
    expect(HAND_POSES.katana.index).not.toEqual([10, 10, 10]); // il preset non viene modificato
  });

  it('nella presa katana mignolo e anulare chiudono piu dell indice', () => {
    const k = HAND_POSES.katana;
    expect(k.pinky[0]).toBeGreaterThan(k.index[0]);
    expect(k.ring[0]).toBeGreaterThan(k.index[0]);
    expect(handSpec('grip').state).toBe('katana');
  });
});

describe('prese', () => {
  const tori = buildActorPose(toriSpec, 'tori');
  const poses = { tori };

  it('il palmo appoggia sull arto afferrato', () => {
    const uke = buildActorPose(ukeSpec, 'uke');
    const g = resolveGrip({ actor: 'tori', joint: 'rWrist' }, poses);
    const j = solveGripArm(uke.joints, 'r', g, 'uke');
    expect(gripGap(j, 'r', g, 'uke')).toBeLessThan(0.005);
  });

  it('presa come sulla tsuka: polso nei limiti, mano prona, pollice verso il gomito dell arto afferrato', () => {
    const uke = buildActorPose(ukeSpec, 'uke');
    const g = resolveGrip({ actor: 'tori', joint: 'rWrist' }, poses);
    const j = solveGripArm(uke.joints, 'r', g, 'uke');
    const fr = gripHandFrame(j, 'r', g, 'uke');
    const fr2 = gripHandFrame({ ...j }, 'r', g, 'uke');
    expect(fr.aim).toEqual(fr2.aim); // deterministico
    expect(fr.gap).toBeLessThan(0.002);
    expect(dot(fr.aim, fr.side)).toBeCloseTo(0, 6); // tangente, non verso l arto
    expect(fr.side[1]).toBeGreaterThan(0.15); // palmo dalla parte di sopra (mano prona), non da sotto
    // Polso, avambraccio e omero nei limiti anatomici.
    const c = armCost(j, 'r', j.rShoulder, j.rElbow, j.rWrist, torsoFrame(j), { aim: fr.aim, palm: fr.palm });
    expect(c.cost).toBeLessThan(30);
    // Pollice e base dell indice verso il gomito di tori, mignolo verso la sua mano.
    const toElbow = [kfElbow()[0] - g.center[0], kfElbow()[1] - g.center[1], kfElbow()[2] - g.center[2]];
    expect(dot(thumbDir(fr.side, fr.aim, 'r'), toElbow)).toBeGreaterThan(0);
  });
  const kfElbow = () => tori.joints.rElbow;

  it('presa dal lato indicato (da sopra)', () => {
    const g = resolveGrip({ actor: 'tori', joint: 'rWrist' }, poses);
    const s = gripSide(g, [0, 0, 0], [0, 1, 0]);
    expect(s[1]).toBeGreaterThan(0.8);
  });

  it('compile: la presa di uke appoggia sul polso di tori', () => {
    const anim = compileAnimation({
      id: 'test', kind: 'combo', status: 'draft', actors: ['tori', 'uke'],
      keyframes: [{ t: 0, label: 'presa', tori: toriSpec, uke: ukeSpec }],
    });
    const kf = anim.keyframes[0];
    const g = resolveGrip(kf.uke.hands.r.grip, kf);
    expect(gripGap(kf.uke.joints, 'r', g, 'uke')).toBeLessThan(0.01);
  });

  it('tra due keyframe la mano resta sull arto afferrato', () => {
    const tori2 = { ...toriSpec, root: [0.3, -0.4], hands: { r: [0.2, 1.05, 0.0] } };
    const anim = compileAnimation({
      id: 'test', kind: 'combo', status: 'draft', actors: ['tori', 'uke'],
      keyframes: [
        { t: 0, label: 'a', tori: toriSpec, uke: ukeSpec },
        { t: 1, label: 'b', tori: tori2, uke: ukeSpec },
      ],
    });
    const s = sample(anim, 0.5);
    const g = resolveGrip({ actor: 'tori', joint: 'rWrist' }, s);
    expect(gripGap(s.uke.joints, 'r', g, 'uke')).toBeLessThan(0.01);
  });

  it('ricompilare un keyframe solo, dallo stato del precedente, da\' lo stesso risultato', () => {
    // Su cui si regge l'editor manuale: corregge un keyframe e ricompila quello, non tutta la tecnica.
    const tori2 = { ...toriSpec, root: [0.3, -0.4], hands: { r: [0.2, 1.05, 0.0] } };
    const tori3 = { ...toriSpec, root: [0.4, -0.3], hands: { r: [0.25, 1.15, 0.05] } };
    const spec = {
      id: 'test', kind: 'combo', status: 'draft', actors: ['tori', 'uke'],
      keyframes: [
        { t: 0, label: 'a', tori: toriSpec, uke: ukeSpec },
        { t: 1, label: 'b', tori: tori2, uke: ukeSpec },
        { t: 2, label: 'c', tori: tori3, uke: ukeSpec },
      ],
    };
    const full = compileAnimation(structuredClone(spec));
    const prefix = compileKeyframes(spec, { count: 2 });
    const one = compileKeyframes(spec, { from: 2, count: 1, state: prefix.states[1] });
    expect(one.keyframes).toHaveLength(1);
    expect(one.keyframes[0]).toEqual(full.keyframes[2]);
    expect(prefix.keyframes).toEqual(full.keyframes.slice(0, 2));
  });
});

describe('builder: ginocchio a terra', () => {
  it('kneel porta il ginocchio a terra nel punto indicato', () => {
    const p = buildActorPose({ root: [0, 0.05], yaw: 180, hip: 0.42, lean: [40, 0], kneel: { l: [0.1, -0.15, 180] } }, 'tori');
    expect(p.joints.lKnee[1]).toBeLessThan(0.1);
    expect(dist([p.joints.lKnee[0], 0, p.joints.lKnee[2]], [0.1, 0, -0.15])).toBeLessThan(0.08);
  });
});

describe('builder: dove guarda la testa', () => {
  it('senza `head` la testa sta esattamente dove stava prima (nessuna posa si muove)', () => {
    // La direzione della testa era scritta dentro il builder: ora c'e' un campo, e il valore di default
    // deve dare lo stesso punto, se no ogni posa gia' fatta si sposterebbe.
    const spec = { root: [0, -0.45], yaw: 8, hip: 0.86, lean: [4, 0], twist: 0 };
    const p = buildActorPose(spec, 'tori');
    const neck = p.joints.neck;
    const dir = [p.joints.head[0] - neck[0], p.joints.head[1] - neck[1], p.joints.head[2] - neck[2]];
    const l = Math.hypot(...dir);
    // Ricostruita passando la stessa direzione: stessa testa.
    const q = buildActorPose({ ...spec, head: dir }, 'tori');
    expect(q.joints.head[0]).toBeCloseTo(p.joints.head[0], 6);
    expect(q.joints.head[1]).toBeCloseTo(p.joints.head[1], 6);
    expect(q.joints.head[2]).toBeCloseTo(p.joints.head[2], 6);
    expect(l).toBeGreaterThan(0.1); // il collo ha una lunghezza vera
  });

  it('con `head` la testa guarda dove dice la spec, restando attaccata al collo', () => {
    const spec = { root: [0, -0.45], yaw: 8, hip: 0.86, lean: [4, 0], twist: 0 };
    const base = buildActorPose(spec, 'tori');
    const lung = dist(base.joints.head, base.joints.neck);
    const p = buildActorPose({ ...spec, head: [0, 0.2, 1] }, 'tori'); // testa in avanti, quasi orizzontale
    const d = [p.joints.head[0] - p.joints.neck[0], p.joints.head[1] - p.joints.neck[1], p.joints.head[2] - p.joints.neck[2]];
    const l = Math.hypot(...d);
    expect(l).toBeCloseTo(lung, 6); // la distanza dal collo non cambia: e' un osso
    const want = [0, 0.2, 1];
    const wl = Math.hypot(...want);
    const cos = (d[0] * want[0] + d[1] * want[1] + d[2] * want[2]) / (l * wl);
    expect(Math.acos(cos) * 180 / Math.PI).toBeLessThan(0.5); // guarda dove le si e' detto
  });
});

describe('contatto senza presa: di taglio e di palmo', () => {
  const toriPose = buildActorPose(toriSpec, 'tori');
  const ukeArm = buildActorPose({ root: [0, 0.38], yaw: 205, hands: { r: [-0.1, 1.2, 0.0] }, elbow: { r: [0, -1, 0] } }, 'uke');
  const poses = { tori: toriPose, uke: ukeArm };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const solve = (mode) => {
    const grip = resolveGrip({ actor: 'uke', joint: 'rWrist', mode }, poses);
    const sol = solveGripArm(toriPose.joints, 'r', grip, 'tori', [0, 1, 0], { palmWeight: 40 });
    const fr = gripHandFrame(sol, 'r', grip, 'tori', [0, 1, 0]);
    return { grip, fr };
  };

  it('di taglio: dita verso il gomito, pollice fuori dall arto, bordo del mignolo sull arto', () => {
    const { grip, fr } = solve('edge');
    expect(grip.mode).toBe('edge');
    expect(fr.gap).toBeLessThan(0.02);
    expect(dot(fr.aim, grip.axis)).toBeLessThan(-0.45); // dita verso il gomito, entro 60 gradi (asse = gomito -> polso)
    const thumb = cross(fr.aim, fr.palm); // mano destra: pollice = aim x palmo
    const t = thumb.map((v) => v / Math.hypot(...thumb));
    expect(dot(t, fr.side)).toBeGreaterThan(0.95); // il pollice guarda fuori dall arto: sull arto sta il mignolo
    expect(Math.abs(dot(fr.palm, fr.side))).toBeLessThan(0.15); // palmo di lato, non sull arto
  });

  it('di palmo: palmo disteso sull arto, in qualsiasi direzione rispetto all arto', () => {
    const { fr } = solve('flat');
    expect(fr.gap).toBeLessThan(0.02);
    expect(dot(fr.palm, fr.side)).toBeLessThan(-0.98); // palmo verso l arto, senza inclinazione
  });

  it('senza modo la presa resta quella di traverso di prima', () => {
    const grip = resolveGrip({ actor: 'uke', joint: 'rWrist' }, poses);
    expect(grip.mode).toBeUndefined();
    const sol = solveGripArm(toriPose.joints, 'r', grip, 'tori', [0, 1, 0]);
    const fr = gripHandFrame(sol, 'r', grip, 'tori', [0, 1, 0]);
    expect(Math.abs(dot(fr.aim, grip.axis))).toBeLessThan(0.95);
  });
});
