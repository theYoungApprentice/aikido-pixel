// Palette fissa del progetto (sRGB). Il pass pixelart mappa ogni pixel sul colore
// piu' vicino di questa lista: qualunque output usa solo questi colori.

export const PALETTE = {
  // Sfondo e contorno
  outline: '#0b0c12',
  background: '#14161c',
  // Tatami (4 toni)
  tatami: ['#46522a', '#5d6b3a', '#8a9a5b', '#a3b36e'],
  // Gi bianco (4 toni, dall'ombra alla luce)
  giWhite: ['#45485a', '#6b6f7a', '#9a9eaa', '#c9ccd6', '#f1f2f6'],
  // Gi blu (4 toni)
  giBlue: ['#1f2f55', '#2c4378', '#3a5a9a', '#5679bd'],
  // Pelle (3 toni)
  skin: ['#6e4634', '#a87456', '#c98f6c', '#e8b894'],
  // Cintura e dettagli
  belt: '#2a2a33',
  accent: '#ffd23f', // punti di contatto
};

/**
 * Il gi dei due attori, preso dalla palette e non scritto a mano: un colore fuori palette verrebbe
 * comunque riportato al piu' vicino dal pass pixelart, e si finirebbe per guardare un colore diverso da
 * quello scritto nel codice.
 *
 * Tori in blu, uke in bianco. Prima era il contrario, e la pagina di presentazione raccontava gia' questa
 * versione («tori in blu tiene il polso di uke in bianco»): delle due descrizioni una era sbagliata da
 * mesi e nessuno se ne accorgeva, perche' niente le confrontava. Per scambiarli di nuovo bastano queste
 * due righe. `ombra` e' lo stesso gi un tono piu' scuro, per il risvolto del giaccone.
 */
export const GI_ATTORI = {
  tori: { gi: PALETTE.giBlue[2], ombra: PALETTE.giBlue[1] },
  uke: { gi: PALETTE.giWhite[4], ombra: PALETTE.giWhite[3] },
};

/** Elenco piatto dei colori esadecimali, in ordine stabile. */
export const PALETTE_HEX = [
  PALETTE.outline,
  PALETTE.background,
  ...PALETTE.tatami,
  ...PALETTE.giWhite,
  ...PALETTE.giBlue,
  ...PALETTE.skin,
  PALETTE.belt,
  PALETTE.accent,
];

export function hexToRgb255(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`Colore non valido: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const PALETTE_RGB = PALETTE_HEX.map(hexToRgb255);

/** Indice del colore di palette piu' vicino a [r, g, b] (0-255). Distanza pesata sulla luminanza. */
export function nearestPaletteIndex(rgb) {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < PALETTE_RGB.length; i++) {
    const p = PALETTE_RGB[i];
    const dr = rgb[0] - p[0];
    const dg = rgb[1] - p[1];
    const db = rgb[2] - p[2];
    const d = 0.3 * dr * dr + 0.59 * dg * dg + 0.11 * db * db;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/** Vero se [r, g, b] (0-255) e' esattamente un colore di palette (tolleranza in livelli per canale). */
export function isPaletteColor(rgb, tolerance = 0) {
  return PALETTE_RGB.some((p) => p.every((v, i) => Math.abs(v - rgb[i]) <= tolerance));
}
