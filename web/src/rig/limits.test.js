import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LEG_SOFT_LIMITS, legAngles, legExceedances, pelvisFrame } from './limits.js';
import { restPoseAt } from './skeleton.js';

const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const add = (p, d, s) => p.map((v, i) => v + d[i] * s);
const rad = (d) => (d * Math.PI) / 180;

/**
 * Posa di riposo con la gamba `side` piegata: coscia a `hip` gradi in avanti, ginocchio flesso di `knee`,
 * abduzione `abd`; il piede segue la gamba rigidamente, poi la punta si alza di `toeUp` gradi.
 */
function legPose({ side = 'r', hip = 0, knee = 0, abd = 0, toeUp = 0, yaw = 0, body = 'tori' }) {
  const R = restPoseAt(0, 0, yaw, body);
  const J = structuredClone(R);
  const f = pelvisFrame(J);
  const out = side === 'l' ? f.lat : f.lat.map((v) => -v);
  const L1 = len(J[`${side}Hip`], J[`${side}Knee`]);
  const L2 = len(J[`${side}Knee`], J[`${side}Ankle`]);
  const comp = (v, axis) => v.reduce((q, w, i) => q + w * axis[i], 0);
  const dirIn = (a) => f.up.map((u, i) => -u * Math.cos(rad(a)) + f.fwd[i] * Math.sin(rad(a)));
  const thigh = dirIn(hip).map((v, i) => v * Math.cos(rad(abd)) + out[i] * Math.sin(rad(abd)));
  J[`${side}Knee`] = add(J[`${side}Hip`], thigh, L1);
  J[`${side}Ankle`] = add(J[`${side}Knee`], dirIn(hip - knee), L2);
  // Rotazione del piede attorno all'asse laterale: positiva = punta verso l'alto.
  const rot = (v, a) => {
    const c = Math.cos(rad(a));
    const s = Math.sin(rad(a));
    const x = comp(v, f.up);
    const z = comp(v, f.fwd);
    const y = comp(v, f.lat);
    return f.up.map((u, i) => u * (x * c + z * s) + f.fwd[i] * (-x * s + z * c) + f.lat[i] * y);
  };
  const shankRest = [0, 1, 2].map((i) => R[`${side}Ankle`][i] - R[`${side}Knee`][i]);
  const restAngle = (Math.atan2(comp(shankRest, f.fwd), -comp(shankRest, f.up)) * 180) / Math.PI;
  const foot = [0, 1, 2].map((i) => R[`${side}Toe`][i] - R[`${side}Ankle`][i]);
  J[`${side}Toe`] = add(J[`${side}Ankle`], rot(foot, hip - knee - restAngle + toeUp), 1);
  return J;
}

describe('angoli delle gambe', () => {
  it('in piedi tutti gli angoli sono vicini a zero, per entrambi i corpi e i due lati', () => {
    for (const body of ['tori', 'uke']) {
      for (const side of ['l', 'r']) {
        const a = legAngles(restPoseAt(0, 0, 0, body), side, body);
        expect(Math.abs(a.hipFlex)).toBeLessThan(8);
        expect(Math.abs(a.hipAbd)).toBeLessThan(8);
        // Il corpo di riposo non e' perfettamente neutro: ginocchio ~6 gradi flesso, busto ~8 inclinato indietro.
        expect(Math.abs(a.kneeFlex)).toBeLessThan(8);
        expect(Math.abs(a.ankleDorsi)).toBeLessThan(1e-6);
      }
    }
  });

  it('flessione di anca e ginocchio con il segno giusto, a qualsiasi orientamento nel mondo', () => {
    for (const yaw of [0, 90, 205]) {
      for (const side of ['l', 'r']) {
        const a = legAngles(legPose({ side, hip: 90, knee: 90, yaw }), side);
        expect(a.hipFlex).toBeCloseTo(90, 0);
        expect(a.kneeFlex).toBeCloseTo(90, 0);
        const e = legAngles(legPose({ side, hip: -20, knee: -5, yaw }), side);
        expect(e.hipFlex).toBeCloseTo(-20, 0);
        expect(e.kneeFlex).toBeCloseTo(-5, 0);
      }
    }
  });

  it('abduzione positiva verso l\'esterno su entrambi i lati, adduzione negativa', () => {
    for (const side of ['l', 'r']) {
      expect(legAngles(legPose({ side, abd: 30 }), side).hipAbd).toBeCloseTo(30, 0);
      expect(legAngles(legPose({ side, abd: -20 }), side).hipAbd).toBeCloseTo(-20, 0);
    }
  });

  it('dorsiflessione positiva con la punta del piede verso la gamba', () => {
    expect(legAngles(legPose({ toeUp: 20 }), 'r').ankleDorsi).toBeCloseTo(20, 0);
    expect(legAngles(legPose({ toeUp: -30 }), 'r').ankleDorsi).toBeCloseTo(-30, 0);
  });

  it('segnala solo gli angoli oltre il massimo osservato', () => {
    expect(legExceedances(legPose({ hip: 90, knee: 120 }), 'r')).toEqual([]);
    const ex = legExceedances(legPose({ hip: 90, knee: 170 }), 'r');
    expect(ex.map((e) => e.key)).toEqual(['kneeFlex']);
    expect(ex[0].limit).toBe(160);
    expect(legExceedances(legPose({ side: 'l', knee: -15 }), 'l').map((e) => e.key)).toContain('kneeFlex');
  });

  it('rotazione della gamba: positiva verso l\'esterno, per entrambi i lati e a qualsiasi orientamento', () => {
    // Gamba ripiegata, poi tutta la gamba sotto l'anca (ginocchio, caviglia, punta) ruota attorno all'asse
    // della coscia: e' esattamente la rotazione assiale, e la misura deve restituire quell'angolo.
    const turnLeg = (J, side, degOut) => {
      const f = pelvisFrame(J);
      const hip = J[`${side}Hip`];
      const axis = [0, 1, 2].map((i) => J[`${side}Knee`][i] - hip[i]);
      const al = Math.hypot(...axis);
      const u = axis.map((v) => v / al);
      // Verso esterno: per la gamba destra la punta va verso -lat, per la sinistra verso +lat.
      const a = rad(degOut) * (side === 'l' ? -1 : 1) * Math.sign(-u.reduce((q, w, i) => q + w * f.up[i], 0) || 1);
      const K = structuredClone(J);
      for (const j of ['Ankle', 'Toe', 'Knee']) {
        const p = [0, 1, 2].map((i) => J[`${side}${j}`][i] - hip[i]);
        const d = p.reduce((q, w, i) => q + w * u[i], 0);
        const par = u.map((v) => v * d);
        const perp = p.map((v, i) => v - par[i]);
        const cr = [u[1] * perp[2] - u[2] * perp[1], u[2] * perp[0] - u[0] * perp[2], u[0] * perp[1] - u[1] * perp[0]];
        K[`${side}${j}`] = hip.map((v, i) => v + par[i] + perp[i] * Math.cos(a) + cr[i] * Math.sin(a));
      }
      return K;
    };
    for (const yaw of [0, 205]) {
      for (const side of ['l', 'r']) {
        const base = legPose({ side, hip: 20, knee: 60, yaw });
        expect(Math.abs(legAngles(base, side).hipRot)).toBeLessThan(6);
        expect(legAngles(turnLeg(base, side, 40), side).hipRot).toBeCloseTo(40, 0);
        expect(legAngles(turnLeg(base, side, -30), side).hipRot).toBeCloseTo(-30, 0);
      }
    }
  });

  it('segnala la rotazione della gamba oltre il massimo osservato (Roaas: esterna 55, interna 50)', () => {
    const R = restPoseAt(0, 0, 0, 'tori');
    const J = structuredClone(R);
    const f = pelvisFrame(J);
    // Punta del piede destro ruotata di 100 gradi verso l'esterno, gamba dritta: rotazione impossibile.
    const d = Math.hypot(...[0, 1, 2].map((i) => R.rToe[i] - R.rAnkle[i]));
    J.rToe = R.rAnkle.map((v, i) => v + (-f.lat[i]) * d * Math.sin(rad(100)) + f.fwd[i] * d * Math.cos(rad(100)));
    expect(legExceedances(J, 'r').map((e) => e.key)).toContain('hipRot');
  });

  it('non da un angolo che i giunti non definiscono (coscia quasi orizzontale di lato)', () => {
    expect(legAngles(legPose({ side: 'l', abd: 85 }), 'l').hipFlex).toBeNull();
  });
});

describe('soglie delle gambe e fonte', () => {
  it('la tabella nel codice coincide con i massimi osservati in refs/limiti.csv (Roaas 1982)', () => {
    const lines = readFileSync(new URL('../../../refs/limiti.csv', import.meta.url), 'utf8').split('\n');
    // CSV con campi quotati: si cerca per giunto, grado di liberta e statistica, poi il primo numero dopo il tipo.
    const max = (giunto, dof) => {
      const row = lines.find((l) => l.startsWith(`${giunto},${dof},`) && l.includes('massimo_end_range_osservato_nel_campione'));
      expect(row, `${giunto}/${dof}`).toBeTruthy();
      return Number(row.match(/^[^,]+,[^,]+,(?:"[^"]*"|[^,]*),(?:[^,]*),([\d.]+),/)[1]);
    };
    expect(LEG_SOFT_LIMITS.hipFlex).toEqual([-max('anca_bilaterale', 'estensione'), max('anca_bilaterale', 'flessione')]);
    expect(LEG_SOFT_LIMITS.hipAbd).toEqual([-max('anca_bilaterale', 'adduzione'), max('anca_bilaterale', 'abduzione')]);
    expect(LEG_SOFT_LIMITS.kneeFlex).toEqual([-max('ginocchio_bilaterale', 'iperestensione'), max('ginocchio_bilaterale', 'flessione')]);
    expect(LEG_SOFT_LIMITS.ankleDorsi).toEqual([-max('caviglia_bilaterale', 'flessione_plantare'), max('caviglia_bilaterale', 'dorsiflessione')]);
    expect(LEG_SOFT_LIMITS.hipRot).toEqual([-max('anca_bilaterale', 'rotazione_interna'), max('anca_bilaterale', 'rotazione_esterna')]);
  });
});
