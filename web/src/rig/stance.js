// Guardia di partenza e spec vuote: da qui nascono i movimenti e le tecniche che ancora non esistono.
//
// Perche' sta in `src/` e non fra i generatori: la usano tutti e due. I generatori
// (scripts/authoring/*.mjs) ci costruiscono sopra i loro keyframe, e l'editor nel browser la usa per
// CREARE una spec che non c'e' ancora — senza, l'editor saprebbe solo correggere quello che un
// generatore ha gia' prodotto, e le voci del programma d'esame ancora da fare resterebbero fuori.
//
// Le posizioni si scrivono nel riferimento del bacino ("lat" = verso sinistra, "fwd" = avanti) e
// diventano coordinate del mondo qui dentro: nei keyframe la spec porta sempre coordinate del mondo,
// perche' un piede fermo deve restare fermo anche quando il bacino si sposta.

const DEG = Math.PI / 180;
export const r3 = (n) => (Math.round(n * 1000) / 1000) || 0;

/** Riferimento del bacino: root [x, z] e yaw in gradi. */
export const frame = (root, yaw) => {
  const a = yaw * DEG;
  return { root, yaw, f: [Math.sin(a), Math.cos(a)], l: [Math.cos(a), -Math.sin(a)] };
};
/** Punto a terra [x, z] da coordinate del bacino. */
export const at = (fr, lat, fwd) => [r3(fr.root[0] + fr.l[0] * lat + fr.f[0] * fwd), r3(fr.root[1] + fr.l[1] * lat + fr.f[1] * fwd)];
/** Punto 3D [x, y, z] da coordinate del bacino. */
export const at3 = (fr, lat, fwd, y) => {
  const [x, z] = at(fr, lat, fwd);
  return [x, r3(y), z];
};
/** Piede: [x, z, sollevamento, yaw] con yaw relativo al bacino. */
export const foot = (fr, lat, fwd, relYaw = 0) => [...at(fr, lat, fwd), 0, Math.round(fr.yaw + relYaw)];
/** Lo stesso piede (posizione invariata) con un altro orientamento: rotazione sull'avampiede. */
export const pivot = (f, yaw) => [f[0], f[1], f[2] ?? 0, Math.round(yaw)];

export const HIP = 0.86; // altezza del bacino in guardia (m)
export const LEAN = [4, 0]; // busto appena avanti

// Posto dei piedi nella guardia, nel riferimento del bacino. Sono PER PIEDE, non per ruolo: il destro
// sta a destra del bacino (lat negativo) sia quando e' davanti sia quando e' dietro. Legarle al ruolo
// ("davanti"/"dietro") fa incrociare le gambe appena un piede passa davanti all'altro.
export const POSTO = {
  avanti: { r: { lat: -0.16, fwd: 0.28, yaw: 0 }, l: { lat: 0.16, fwd: 0.28, yaw: 0 } },
  dietro: { r: { lat: -0.2, fwd: -0.16, yaw: -53 }, l: { lat: 0.2, fwd: -0.16, yaw: 53 } },
};
/** Il piede `f` al suo posto (`avanti` o `dietro`) nella guardia, nel riferimento `fr`. */
export const passo = (f, ruolo) => ({ foot: f, ...POSTO[ruolo][f] });

/**
 * Braccia in guardia (tegatana), nel riferimento del bacino.
 * Le mani stanno avanti di 40 cm: piu' vicine al corpo il solutore del braccio infila il gomito nel
 * petto (misurato: braccio dentro il petto per 12 cm durante un giro).
 */
export const guardia = (fr) => ({
  hands: {
    r: at3(fr, -0.14, 0.42, 1.06),
    l: at3(fr, 0.1, 0.3, 0.99),
  },
  elbow: { r: [-0.3, -1, 0.1], l: [0.3, -1, 0.1] },
  hand: {
    r: { state: 'tegatana', palm: [0.99, 0, -0.139] },
    l: { state: 'tegatana', palm: [-0.99, 0, 0.139] },
  },
});

/**
 * Spec di un attore in guardia: in piedi nel punto `root` ([x, z]) guardando `yaw`, con il piede
 * `avanti` ('r' = migi-hanmi, 'l' = hidari-hanmi) davanti.
 */
export function guardActorSpec({ root = [0, 0], yaw = 0, avanti = 'r' } = {}) {
  const fr = frame(root, yaw);
  const dietro = avanti === 'r' ? 'l' : 'r';
  const feet = {};
  feet[avanti] = foot(fr, POSTO.avanti[avanti].lat, POSTO.avanti[avanti].fwd, POSTO.avanti[avanti].yaw);
  feet[dietro] = foot(fr, POSTO.dietro[dietro].lat, POSTO.dietro[dietro].fwd, POSTO.dietro[dietro].yaw);
  return {
    root: [r3(root[0]), r3(root[1])],
    yaw,
    hip: HIP,
    lean: LEAN,
    twist: 0,
    feet: { r: feet.r, l: feet.l },
    knee: { r: [fr.f[0], 0.05, fr.f[1]], l: [fr.f[0], 0.05, fr.f[1]] },
    ...guardia(fr),
  };
}

/** Distanza fra i due bacini nella posizione di partenza di una tecnica (ma-ai, m). */
export const MAAI = 1.45;

/**
 * Spec nuova di zecca, valida e gia' compilabile: un keyframe con gli attori in guardia. Con due attori
 * si guardano in faccia a distanza di ma-ai, in ai-hanmi (stesso piede avanti).
 * Da qui si aggiungono i keyframe e si correggono le pose nell'editor.
 */
export function blankSpec({ id, kind = 'move', actors = ['tori'], title = id, note = '' }) {
  const due = actors.length > 1;
  const kf = { t: 0, id: 'start', label: due ? 'Ma-ai: i due in guardia, uno di fronte all\'altro' : 'Guardia (migi-hanmi)' };
  kf[actors[0]] = guardActorSpec({ root: [0, due ? -MAAI / 2 : 0], yaw: 0, avanti: 'r' });
  if (due) kf[actors[1]] = guardActorSpec({ root: [0, MAAI / 2], yaw: 180, avanti: 'r' });
  return {
    schemaVersion: 1,
    id,
    kind,
    variant: null,
    status: 'draft',
    title,
    note: note || 'Creata dall\'editor del viewer: un solo keyframe con la guardia di partenza, da costruire.',
    actors: [...actors],
    keyframes: [kf],
    camera: [3.6, 2.3, 3.2],
  };
}
