import { describe, expect, it } from 'vitest';
import { PALETTE_HEX, PALETTE_RGB, hexToRgb255, isPaletteColor, nearestPaletteIndex } from './palette.js';

describe('palette', () => {
  it('ha colori unici e ben formati', () => {
    expect(new Set(PALETTE_HEX).size).toBe(PALETTE_HEX.length);
    for (const hex of PALETTE_HEX) expect(() => hexToRgb255(hex)).not.toThrow();
  });

  it('e ridotta (al massimo 32 colori)', () => {
    expect(PALETTE_RGB.length).toBeLessThanOrEqual(32);
  });

  it('un colore di palette mappa su se stesso', () => {
    PALETTE_RGB.forEach((c, i) => expect(nearestPaletteIndex(c)).toBe(i));
  });

  it('un colore vicino mappa sul colore di palette piu vicino', () => {
    const blue = hexToRgb255('#3a5a9a');
    const idx = nearestPaletteIndex([blue[0] + 3, blue[1] - 2, blue[2] + 1]);
    expect(PALETTE_RGB[idx]).toEqual(blue);
  });

  it('isPaletteColor distingue colori esterni', () => {
    expect(isPaletteColor(hexToRgb255('#ffd23f'))).toBe(true);
    expect(isPaletteColor([1, 2, 3])).toBe(false);
  });
});
