import { describe, expect, it } from 'vitest';
import { getPath, parsePath, patchFor, setPath } from './specpath.js';

const kf = () => ({
  t: 1,
  tori: {
    root: [0.2, -0.5],
    hip: 0.86,
    feet: { r: [0.1, -0.2, 0, 15], l: [0.3, -0.6, 0, 53] },
    hand: { r: { state: 'tegatana', palm: [1, 0, 0] } },
  },
});

describe('percorsi dentro la spec', () => {
  it('legge campi, elementi di array e rami assenti', () => {
    expect(parsePath('tori.feet.r.2')).toEqual(['tori', 'feet', 'r', 2]);
    expect(getPath(kf(), 'tori.hip')).toBe(0.86);
    expect(getPath(kf(), 'tori.feet.r.3')).toBe(15);
    expect(getPath(kf(), 'tori.kneel.r')).toBeUndefined();
  });

  it('scrive senza modificare l\'originale e tenendo gli array array', () => {
    const base = kf();
    const out = setPath(base, 'tori.feet.r.2', 0.07);
    expect(out.tori.feet.r).toEqual([0.1, -0.2, 0.07, 15]);
    expect(Array.isArray(out.tori.feet.r)).toBe(true);
    expect(base.tori.feet.r[2]).toBe(0);
    expect(out.tori.feet.l).toBe(base.tori.feet.l); // i rami non toccati non si copiano
  });

  it('crea i rami mancanti', () => {
    const out = setPath(kf(), 'tori.hand.l.palm', [0, 1, 0]);
    expect(out.tori.hand.l.palm).toEqual([0, 1, 0]);
    expect(out.tori.hand.r.state).toBe('tegatana');
  });

  it('la patch porta solo il ramo toccato', () => {
    expect(patchFor(kf(), 'tori.hip', 0.9)).toEqual({ tori: { hip: 0.9 } });
    expect(patchFor(kf(), 'label', 'x')).toEqual({ label: 'x' });
  });

  it('dentro un array la patch porta l\'array intero, perche\' la fusione sostituisce gli array', () => {
    expect(patchFor(kf(), 'tori.feet.r.2', 0.07)).toEqual({ tori: { feet: { r: [0.1, -0.2, 0.07, 15] } } });
  });
});
