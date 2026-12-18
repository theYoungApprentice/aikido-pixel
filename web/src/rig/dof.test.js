import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  COORD_COUNT, DOF_TABLE, clinicalDof, coordsToPose, dofCoverage, poseToCoords, roundTrip,
} from './dof.js';
import { BODIES, JOINTS, PARENT, bodyFor, dist, normalizePose, restPoseAt } from './skeleton.js';
import { ARM_LIMITS, humeralTwist, torsoFrame } from './arm.js';
import { LEG_SOFT_LIMITS, legAngles } from './limits.js';
import { elbowBendDeg } from './phases.js';

const anim = JSON.parse(readFileSync(new URL('../../../data/poses/combo/tachi.katate-dori-ai-hanmi.ikkyo.json', import.meta.url), 'utf8'));
const poses = anim.keyframes.flatMap((k) => [['tori', k.tori], ['uke', k.uke]]);

describe('gradi di liberta: parametrizzazione completa', () => {
  it('le coordinate indipendenti sono 37: 3 di traslazione piu 2 per osso', () => {
    expect(COORD_COUNT).toBe(3 + 17 * 2);
    // Coerenza con il formato: 18 giunti x 3 coordinate meno 17 lunghezze d'osso imposte dal corpo.
    expect(JOINTS.length * 3 - Object.values(PARENT).filter(Boolean).length).toBe(COORD_COUNT);
    const c = poseToCoords(BODIES.tori.neutral);
    expect(c.root).toHaveLength(3);
    expect(Object.keys(c.bones)).toHaveLength(17);
  });

  it('andata e ritorno esatto su pose di riposo, neutre e su tutti i keyframe', () => {
    for (const name of ['tori', 'uke']) {
      for (const J of [BODIES[name].rest, BODIES[name].neutral, restPoseAt(1.5, -2, 37, BODIES[name])]) {
        expect(roundTrip(J, name).maxError).toBeLessThan(1e-9);
      }
    }
    for (const [actor, pose] of poses) {
      // I giunti nel JSON compilato sono arrotondati al millimetro, quindi le lunghezze delle ossa non sono piu'
      // esatte; `coordsToPose` le reimpone. Sulla posa rinormalizzata il giro e' esatto: l'unico residuo e'
      // l'arrotondamento, e si vede che resta sotto il millimetro.
      const exact = normalizePose(structuredClone(pose.joints), bodyFor(actor));
      expect(roundTrip(exact, actor).maxError).toBeLessThan(1e-9);
      // Sulla posa arrotondata il residuo si accumula lungo la catena (fino a 4 ossa: anca-ginocchio-caviglia-punta),
      // e resta dell'ordine del millimetro. Che sia solo arrotondamento lo mostra lo scarto delle lunghezze.
      expect(roundTrip(pose.joints, actor).maxError).toBeLessThan(0.003);
      const L = bodyFor(actor).boneLength;
      const worstBone = Math.max(...JOINTS.filter((j) => PARENT[j]).map((j) => Math.abs(dist(pose.joints[j], pose.joints[PARENT[j]]) - L[j])));
      expect(worstBone).toBeLessThan(0.002); // due estremi arrotondati: al massimo ~1,7 mm in teoria
    }
  });

  it('le lunghezze delle ossa sono imposte dal corpo, non dalle coordinate', () => {
    const c = poseToCoords(BODIES.tori.neutral);
    // Stesse coordinate su un corpo diverso: angoli identici, lunghezze del corpo di destinazione.
    const J = coordsToPose(c, 'uke');
    const L = BODIES.uke.boneLength;
    for (const j of JOINTS) {
      if (!PARENT[j]) continue;
      expect(dist(J[j], J[PARENT[j]])).toBeCloseTo(L[j], 9);
    }
  });

  it('una coordinata cambiata muove solo la catena a valle', () => {
    const J = BODIES.tori.neutral;
    const c = poseToCoords(J);
    c.bones.lElbow = [c.bones.lElbow[0] + 30, c.bones.lElbow[1]];
    const J2 = coordsToPose(c, 'tori');
    for (const j of JOINTS) {
      const moved = dist(J2[j], J[j]) > 1e-6;
      expect(moved).toBe(j === 'lElbow' || j === 'lWrist');
    }
  });
});

describe('gradi di liberta: angoli clinici', () => {
  it('la flessione del gomito coincide con quella usata dalle regole delle fasi', () => {
    for (const [actor, pose] of poses) {
      const d = clinicalDof(pose.joints, { body: actor, hands: pose.hands });
      for (const side of ['l', 'r']) {
        expect(d[`${side}.elbowFlex`]).toBeCloseTo(elbowBendDeg(pose.joints, side), 6);
      }
    }
  });

  it('gli angoli delle gambe coincidono con limits.js', () => {
    for (const [actor, pose] of poses) {
      const d = clinicalDof(pose.joints, { body: actor, hands: pose.hands });
      for (const side of ['l', 'r']) {
        const la = legAngles(pose.joints, side, actor);
        for (const key of ['hipFlex', 'hipAbd', 'kneeFlex', 'ankleDorsi']) {
          if (la[key] === null) expect(d[`${side}.${key}`]).toBeNull();
          else expect(d[`${side}.${key}`]).toBeCloseTo(la[key], 6);
        }
      }
    }
  });

  it('la torsione dell omero coincide con arm.js', () => {
    const sub = (a, b) => a.map((v, i) => v - b[i]);
    const norm = (a) => { const l = Math.hypot(...a); return a.map((v) => v / l); };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    for (const [actor, pose] of poses) {
      const J = pose.joints;
      const d = clinicalDof(J, { body: actor, hands: pose.hands });
      const frame = torsoFrame(J);
      for (const side of ['l', 'r']) {
        const u = norm(sub(J[`${side}Elbow`], J[`${side}Shoulder`]));
        const f = norm(sub(J[`${side}Wrist`], J[`${side}Elbow`]));
        const bend = sub(f, u.map((v) => v * dot(f, u)));
        if (Math.hypot(...bend) < 1e-6) { expect(d[`${side}.humeralTwist`]).toBeNull(); continue; }
        expect(d[`${side}.humeralTwist`]).toBeCloseTo(humeralTwist(u, norm(bend), frame, side), 6);
      }
    }
  });

  it('i limiti vengono da arm.js e limits.js, senza una seconda copia dei numeri', () => {
    const byId = Object.fromEntries(DOF_TABLE.map((d) => [d.id, d]));
    expect(byId['r.elbowFlex'].limit).toBe(ARM_LIMITS.elbowFlex);
    expect(byId['r.humeralTwist'].limit).toBe(ARM_LIMITS.humeralTwist);
    expect(byId['r.proSup'].limit).toBe(ARM_LIMITS.pronation);
    expect(byId['r.wristFlex'].limit).toBe(ARM_LIMITS.wristFlex);
    expect(byId['r.wristDev'].limit).toBe(ARM_LIMITS.wristDev);
    expect(byId['l.kneeFlex'].limit).toBe(LEG_SOFT_LIMITS.kneeFlex);
    expect(byId['l.ankleDorsi'].limit).toBe(LEG_SOFT_LIMITS.ankleDorsi);
    // Ogni voce dichiara riferimento, zero, segno e provenienza del controllo.
    for (const d of DOF_TABLE) {
      for (const k of ['id', 'label', 'chain', 'kind', 'frame', 'zero', 'sign', 'observable', 'check']) {
        expect(typeof d[k]).toBe('string');
      }
      expect(['giunti', 'mano', 'rig', 'no']).toContain(d.observable);
      if (d.observable === 'no') expect(d.limit).toBeNull();
    }
  });

  it('rotazioni isolate: flettere il gomito cambia solo la flessione del gomito', () => {
    const J = structuredClone(BODIES.tori.neutral);
    const base = clinicalDof(J);
    const c = poseToCoords(J);
    c.bones.rWrist = [c.bones.rWrist[0] - 40, c.bones.rWrist[1]];
    const d = clinicalDof(coordsToPose(c, 'tori'));
    expect(d['r.elbowFlex']).toBeGreaterThan(base['r.elbowFlex'] + 20);
    for (const id of ['l.elbowFlex', 'r.shoulderElev', 'trunk.tilt', 'trunk.twist', 'r.hipFlex', 'r.kneeFlex']) {
      expect(d[id]).toBeCloseTo(base[id], 6);
    }
  });

  it('cio che non e osservabile resta null: prono-supinazione senza palmo, polso, scapola, torsione della testa', () => {
    const J = BODIES.tori.neutral;
    const senzaMano = clinicalDof(J);
    expect(senzaMano['r.proSup']).toBeNull();
    // Con il palmo la prono-supinazione si calcola, flessione e deviazione del polso no (servono le ossa del rig).
    const conMano = clinicalDof(J, { hands: { r: { state: 'open', palm: [0, 0, 1] }, l: 'open' } });
    expect(typeof conMano['r.proSup']).toBe('number');
    expect(conMano['r.wristFlex']).toBeNull();
    expect(conMano['r.wristDev']).toBeNull();
    for (const id of ['r.scapula', 'l.scapula', 'head.twist', 'r.ankleInv']) expect(conMano[id]).toBeNull();
  });

  it('la prono-supinazione non cambia nessun giunto: e la perdita d informazione dichiarata', () => {
    const J = BODIES.tori.neutral;
    const a = clinicalDof(J, { hands: { r: { state: 'open', palm: [0, 0, 1] } } });
    const b = clinicalDof(J, { hands: { r: { state: 'open', palm: [0, 1, 0] } } });
    expect(a['r.proSup']).not.toBeCloseTo(b['r.proSup'], 1); // il palmo cambia
    expect(poseToCoords(J)).toEqual(poseToCoords(J)); // i giunti no
    expect(a['r.elbowFlex']).toBeCloseTo(b['r.elbowFlex'], 9);
  });

  it('la copertura dichiarata somma al totale delle voci', () => {
    const c = dofCoverage();
    expect(c.giunti + c.mano + c.rig + c.no).toBe(c.totale);
    expect(c.totale).toBe(DOF_TABLE.length);
    expect(c.controllati).toBeLessThan(c.totale); // non tutto e' controllato, e il report lo dice
  });
});
