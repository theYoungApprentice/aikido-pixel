import { describe, expect, it } from 'vitest';
import { ARM_LIMITS, armCost, humeralTwist, solveArm, torsoFrame, wristAngles } from './arm.js';

// Busto eretto rivolto verso +Z: sinistra = +X, su = +Y.
const J = {
  pelvis: [0, 0.95, 0], spine: [0, 1.25, 0], neck: [0, 1.45, 0],
  lShoulder: [0.18, 1.4, 0], rShoulder: [-0.18, 1.4, 0],
};
const frame = torsoFrame(J);
const norm = (a) => {
  const l = Math.hypot(...a);
  return a.map((x) => x / l);
};
const down = [0, -1, 0];

describe('rotazione dell omero (twist)', () => {
  it('braccio lungo il fianco: avambraccio avanti = 0, in fuori = esterna, sulla pancia = interna', () => {
    for (const side of ['l', 'r']) {
      const out = side === 'l' ? [1, 0, 0] : [-1, 0, 0];
      expect(Math.abs(humeralTwist(down, [0, 0, 1], frame, side))).toBeLessThan(20);
      expect(humeralTwist(down, out, frame, side)).toBeGreaterThan(60);
      expect(humeralTwist(down, out.map((x) => -x), frame, side)).toBeLessThan(-60);
      // Avambraccio all'indietro con il braccio lungo il fianco: impossibile.
      const back = Math.abs(humeralTwist(down, [0, 0, -1], frame, side));
      expect(back).toBeGreaterThan(150);
    }
  });

  it('braccio avanti orizzontale: avambraccio in alto = esterna, verso il centro = ~0, in basso = interna', () => {
    const u = [0, 0, 1];
    expect(humeralTwist(u, [0, 1, 0], frame, 'l')).toBeGreaterThan(50);
    expect(Math.abs(humeralTwist(u, [-1, 0, 0], frame, 'l'))).toBeLessThan(35);
    expect(humeralTwist(u, [0, -1, 0], frame, 'l')).toBeLessThan(-50);
  });

  it('e continuo: piccoli spostamenti dell omero danno piccole variazioni (niente salti)', () => {
    let prev = null;
    // Omero che passa da avanti a in fuori, a verso il centro davanti al petto, con avambraccio in basso.
    for (let a = -60; a <= 120; a += 2) {
      const r = (a * Math.PI) / 180;
      const u = norm([Math.sin(r) * 0.9, -0.3, Math.cos(r) * 0.9]);
      const d = norm(down.map((x, i) => x - u[i] * -u[1])); // avambraccio verso il basso, perpendicolare all omero
      const tw = humeralTwist(u, d, frame, 'l');
      if (prev !== null) expect(Math.abs(tw - prev)).toBeLessThan(10);
      prev = tw;
    }
  });
});

describe('polso e avambraccio', () => {
  it('posizione anatomica: palmo in avanti = supinazione (0), palmo indietro = pronazione completa', () => {
    // Braccio destro lungo il fianco, gomito appena flesso in avanti.
    const fore = down;
    const hinge = [-1, 0, 0];
    expect(Math.abs(wristAngles(fore, hinge, fore, [0, 0, 1], 'r').pronation)).toBeLessThan(1);
    expect(Math.abs(wristAngles(fore, hinge, fore, [0, 0, -1], 'r').pronation)).toBeGreaterThan(170);
    // Pollice in avanti (posizione neutra): palmo verso il fianco = meta' corsa.
    const p = wristAngles(fore, hinge, fore, [1, 0, 0], 'r').pronation;
    expect(p).toBeGreaterThan(70);
    expect(p).toBeLessThan(110);
  });
});

describe('solutore del braccio', () => {
  const lengths = [0.29, 0.25];
  it('raggiunge il bersaglio con il gomito nei limiti e mai teso del tutto', () => {
    for (const side of ['l', 'r']) {
      const s = side === 'l' ? 1 : -1;
      for (const target of [[0.25 * s, 1.1, 0.4], [0.05 * s, 1.0, 0.35], [0.3 * s, 1.5, 0.35], [0.1 * s, 1.35, 0.7]]) {
        const r = solveArm(J, side, { wrist: target, lengths });
        const c = armCost(J, side, J[`${side}Shoulder`], r.elbow, r.wrist, frame, null);
        expect(c.cost).toBeLessThan(1);
        expect(c.flex).toBeGreaterThanOrEqual(ARM_LIMITS.elbowFlex[0] - 0.5);
        expect(c.twist).toBeGreaterThan(ARM_LIMITS.humeralTwist[0]);
        expect(c.twist).toBeLessThan(ARM_LIMITS.humeralTwist[1]);
      }
    }
  });

  it('il gomito non entra nel busto con la mano davanti al petto dal lato opposto', () => {
    const r = solveArm(J, 'r', { wrist: [0.12, 1.25, 0.25], lengths });
    const c = armCost(J, 'r', J.rShoulder, r.elbow, r.wrist, frame, null);
    expect(c.cost).toBeLessThan(5);
  });
});
