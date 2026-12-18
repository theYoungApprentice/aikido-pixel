// Libreria delle pose della mano (dita), indipendente dal motore grafico.
//
// Una mano nella posa puo' essere una stringa (solo stato) o un oggetto:
//   {
//     state: 'katana',
//     palm?: [x, y, z],            // direzione verso cui guarda il palmo (mani libere)
//     grip?: { actor, joint, side? },  // arto afferrato; side = lato dell'arto su cui appoggia il palmo
//     fingers?: { index: [mcp, pip, dip], thumb: [abd, opp, mcp, ip], spread: n }  // ritocchi per tecnica
//   }
//
// Angoli in gradi rispetto alla posa di riposo del modello:
//   dita lunghe [mcp, pip, dip]  flessione verso il palmo
//   pollice     [abduzione, opposizione, mcp, ip]
//   spread      divaricazione tra dita adiacenti
// Gli stati "wrap" (katana, hold) chiudono le dita attorno all'arto afferrato: gli angoli sono
// il massimo, il viewer li riduce finche' i polpastrelli toccano l'arto.

export const HAND_STATES = ['open', 'tegatana', 'katana', 'hold', 'fist'];
export const HAND_STATE_ALIASES = { grip: 'katana' };
export const WRAP_STATES = new Set(['katana', 'hold']);
// Stati con cui una mano puo' appoggiarsi a un arto (con `grip`): il palmo sta sull'arto e l'orientamento
// e' quello del solutore delle prese; solo gli stati "wrap" chiudono anche le dita (le altre restano
// aperte: in aikido tori guida con la mano aperta, non afferra).
export const CONTACT_STATES = new Set(['katana', 'hold', 'tegatana', 'open']);
export const LONG_FINGERS = ['index', 'middle', 'ring', 'pinky'];

export const HAND_POSES = {
  // Mano rilassata, dita appena flesse e leggermente divaricate.
  open: { index: [6, 8, 4], middle: [6, 8, 4], ring: [8, 10, 5], pinky: [10, 12, 6], thumb: [12, 8, 4, 4], spread: 5 },
  // Mano a lama: dita tese e unite, pollice accostato.
  tegatana: { index: [-4, 0, 0], middle: [-4, 0, 0], ring: [-4, 0, 0], pinky: [-4, 0, 0], thumb: [-6, 12, 0, 0], spread: -1 },
  // Presa "come sulla tsuka": tutte le dita avvolgono, mignolo e anulare stringono di piu',
  // il pollice chiude dal lato opposto e blocca insieme al mignolo. Nelle prese il pollice viene
  // comunque risolto dal rig (rigged.js, _solveThumb): questi angoli sono solo il punto di partenza.
  katana: { index: [80, 95, 60], middle: [85, 100, 65], ring: [90, 105, 70], pinky: [90, 105, 75], thumb: [30, 0, 10, 20], spread: 0, wrap: true },
  // Presa sul gomito: mano a coppa che sostiene/spinge, dita meno chiuse.
  hold: { index: [35, 40, 25], middle: [38, 42, 26], ring: [40, 45, 28], pinky: [42, 48, 30], thumb: [18, 40, 10, 10], spread: 2, wrap: true },
  // Pugno.
  fist: { index: [88, 100, 70], middle: [90, 100, 70], ring: [92, 100, 70], pinky: [94, 100, 70], thumb: [0, 65, 40, 50], spread: 0 },
};

export function handSpec(h) {
  if (!h) return { state: 'open' };
  const raw = typeof h === 'string' ? { state: h } : h;
  const state = HAND_STATE_ALIASES[raw.state] ?? raw.state ?? 'open';
  return { ...raw, state };
}

/** Pose della mano con eventuali ritocchi per tecnica applicati sopra al preset. */
export function resolveHandPose(spec) {
  const s = handSpec(spec);
  const base = HAND_POSES[s.state] ?? HAND_POSES.open;
  const out = structuredClone(base);
  for (const [k, v] of Object.entries(s.fingers ?? {})) out[k] = Array.isArray(v) ? [...v] : v;
  return out;
}
