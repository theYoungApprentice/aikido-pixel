// Guardia di partenza, pose base riusabili e spec vuote: da qui nascono i movimenti e le tecniche che
// ancora non esistono.
//
// Perche' sta in `src/` e non fra i generatori: la usano tutti e due. I generatori
// (scripts/authoring/*.mjs) ci costruiscono sopra i loro keyframe, e l'editor nel browser la usa per
// CREARE una spec che non c'e' ancora — senza, l'editor saprebbe solo correggere quello che un
// generatore ha gia' prodotto, e le voci del programma d'esame ancora da fare resterebbero fuori.
//
// Le posizioni si scrivono nel riferimento del bacino ("lat" = verso sinistra, "fwd" = avanti) e
// diventano coordinate del mondo qui dentro: nei keyframe la spec porta sempre coordinate del mondo,
// perche' un piede fermo deve restare fermo anche quando il bacino si sposta.
//
// Da qui viene anche il riferimento per nome: un keyframe puo' dire `posa: 'guardia-migi'` invece di
// riscrivere i numeri della guardia, e li riceve in compilazione (vedi POSE_BASE piu' sotto). E' lo
// stesso meccanismo che handposes.js ha sempre avuto per le dita (`state: 'tegatana'`), portato alle
// pose del corpo: una definizione sola, e chi la usa eredita le correzioni invece di ricopiarle.

import { deepMerge } from './edits.js';
import { bodyFor } from './skeleton.js';
import { buildActorPose } from './builder.js';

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
//
// I numeri vengono dall'INDICAZIONE DELL'ISTRUTTORE, prima scritta solo dentro il generatore dell'ikkyo:
// il piede dietro e' aperto di 45 gradi, non 90 (a 90 la gamba dietro fa una torsione irreale, segnalato
// dopo aver visto i 90: i «circa 90 gradi» indicati sono la rotazione del piede DAVANTI durante il giro),
// e non sta troppo indietro.
export const POSTO = {
  avanti: { r: { lat: -0.2, fwd: 0.25, yaw: -8 }, l: { lat: 0.2, fwd: 0.25, yaw: 8 } },
  dietro: { r: { lat: -0.22, fwd: -0.13, yaw: -45 }, l: { lat: 0.22, fwd: -0.13, yaw: 45 } },
};
/** Il piede `f` al suo posto (`avanti` o `dietro`) nella guardia, nel riferimento `fr`. */
export const passo = (f, ruolo) => ({ foot: f, ...POSTO[ruolo][f] });

/**
 * GUARDIA (ai-hanmi). Indicazione dell'istruttore, con la geometria che ne segue.
 *
 *   - mano davanti: fra cintura e ombelico, a due palmi dal corpo, gomito piegato di 100-110 gradi
 *     (angolo interno), cioe' 70-80 gradi di FLESSIONE;
 *   - mano dietro: davanti al centro (hara), a un palmo dal corpo;
 *   - gomiti in basso: quello davanti sotto la mano (avambraccio dritto in avanti), quello dietro appena
 *     in fuori, mai verso il corpo;
 *   - ginocchia verso dove guarda il piede: la gamba ruota come CONSEGUENZA della rotazione del bacino.
 *
 * La differenza che conta rispetto a come era scritta prima qui dentro: la distanza in avanti della mano
 * NON e' un numero scelto a occhio, viene dalla piega del gomito. Prima stava scritto «le mani stanno
 * avanti di 40 cm» con la spiegazione che piu' vicine il solutore infilava il gomito nel petto: una misura
 * presa per schivare un difetto del solutore, non per dire come si sta in guardia. Misurato, quella
 * guardia dava 67,8 gradi di flessione del gomito destro, che nessuno aveva scelto.
 */
export const GUARD_FLEX = 75; // gradi di flessione del gomito in guardia (0 = teso): angolo interno 105

/**
 * Distanza spalla-polso con il gomito piegato di GUARD_FLEX, per il corpo di `actor`.
 * Va per attore e non una volta sola: tori e uke hanno corpi diversi (misurato: avambraccio 0,2507 contro
 * 0,2490 m, spalla a 1,379 contro 1,365), e un raggio preso dal corpo sbagliato manda il polso dove il
 * braccio non arriva.
 */
export const guardRadius = (actor = 'tori') => {
  const l = bodyFor(actor).boneLength;
  const a = l.rElbow;
  const b = l.rWrist;
  return Math.sqrt(a * a + b * b + 2 * a * b * Math.cos(GUARD_FLEX * DEG));
};

/**
 * Direzione verso cui punta il ginocchio: quella in cui GUARDA IL PIEDE. Il ginocchio segue il piede,
 * altrimenti la gamba si avvita (con il ginocchio puntato di lato mentre il piede ruotava, la coscia
 * destra risultava ruotata sul proprio asse di 100 gradi, contro i 55 del massimo osservato in
 * refs/limiti.csv, Roaas 1982). `share` = quanta parte dell'orientamento del piede il ginocchio segue.
 */
export const kneeOverFoot = (f, fr, share = 1, up = 0.05) => {
  const a = (fr.yaw + ((f[3] ?? 0) - fr.yaw) * share) * DEG;
  return [r3(Math.sin(a)), up, r3(Math.cos(a))];
};

/** Direzione nel mondo da una direzione nel riferimento del bacino: `a` = [lat, su, avanti]. */
export const palmDir = (fr, a) => [r3(fr.l[0] * a[0] + fr.f[0] * a[2]), a[1], r3(fr.l[1] * a[0] + fr.f[1] * a[2])];

/**
 * Braccia e mani in guardia, nel riferimento del bacino. `avanti` dice quale mano sta davanti.
 * `hip` serve perche' la mano segue l'altezza del bacino: abbassandosi, la guardia non resta appesa.
 */
export const guardia = (fr, { actor = 'tori', avanti = 'r', hip = HIP } = {}) => {
  const dietro = avanti === 'r' ? 'l' : 'r';
  const R = guardRadius(actor);
  // Spalla nella posa della guardia, da cui si misura: la mano davanti sta sulla sfera di raggio R.
  const sh = buildActorPose({ root: fr.root, yaw: fr.yaw, hip, lean: LEAN, twist: 0 }, actor)
    .joints[`${avanti}Shoulder`];
  const sLat = (sh[0] - fr.root[0]) * fr.l[0] + (sh[2] - fr.root[1]) * fr.l[1];
  const sFwd = (sh[0] - fr.root[0]) * fr.f[0] + (sh[2] - fr.root[1]) * fr.f[1];
  const lat = avanti === 'r' ? -0.1 : 0.1; // la mano davanti sta dalla sua parte, non sulla linea di mezzo
  const y = r3(1.04 + (hip - HIP)); // fra cintura e ombelico
  const fwd = sFwd + Math.sqrt(Math.max(R ** 2 - (lat - sLat) ** 2 - (y - sh[1]) ** 2, 0));
  const hands = {};
  hands[avanti] = at3(fr, lat, fwd, y);
  // Mano dietro: davanti al centro (hara), a un palmo dal corpo.
  hands[dietro] = at3(fr, avanti === 'r' ? 0.05 : -0.05, 0.25, r3(0.98 + (hip - HIP)));
  const elbow = {};
  elbow[avanti] = [r3(fr.f[0] * 0.15), -1, r3(fr.f[1] * 0.15)]; // sotto la mano, avambraccio in avanti
  const fuori = dietro === 'l' ? 0.3 : -0.3; // appena in fuori, mai verso il corpo
  elbow[dietro] = [r3(fr.l[0] * fuori), -1, r3(fr.l[1] * fuori)];
  return {
    hands: { r: hands.r, l: hands.l },
    elbow: { r: elbow.r, l: elbow.l },
    // Mani APERTE, non di taglio: al ma-ai il polso di tori sta per essere afferrato. Deciso cosi' su
    // indicazione, ma da riguardare: la nota dell'istruttore trascritta in ikkyo-omote.mjs (riga ~166)
    // dice «mano parallela al pavimento e di taglio», e l'etichetta del primo keyframe diceva lo stesso.
    hand: {
      r: { state: 'open', palm: palmDir(fr, [1, 0, 0]) },
      l: { state: 'open', palm: palmDir(fr, [-1, 0, 0]) },
    },
  };
};

/**
 * Spec di un attore in guardia: in piedi nel punto `root` ([x, z]) guardando `yaw`, con il piede
 * `avanti` ('r' = migi-hanmi, 'l' = hidari-hanmi) davanti.
 */
export function guardActorSpec({ root = [0, 0], yaw = 0, avanti = 'r', actor = 'tori' } = {}) {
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
    twist: 0, // spalle in linea con il bacino: in hanmi la spalla davanti non resta indietro
    feet: { r: feet.r, l: feet.l },
    knee: { r: kneeOverFoot(feet.r, fr), l: kneeOverFoot(feet.l, fr) },
    ...guardia(fr, { actor, avanti }),
  };
}

/** Distanza fra i due bacini nella posizione di partenza di una tecnica (ma-ai, m). */
export const MAAI = 1.45;

/**
 * Pose base a cui un keyframe puo' fare riferimento per NOME, invece di riscriverne i numeri.
 *
 * Nel keyframe si scrive cosi':
 *   "tori": { "posa": "guardia-migi", "root": [0, -0.725], "yaw": 0 }
 * e in compilazione il riferimento diventa i campi della posa (`expandActorSpec` qui sotto).
 *
 * `root` e `yaw` restano SEMPRE espliciti e non vengono dalla posa base: la guardia e' una figura
 * relativa al bacino, ma il bacino sta in un punto preciso del tatami, e quel punto lo decide il
 * keyframe. La posa base dice com'e' fatta la guardia, non dove si trova.
 *
 * Quello che il keyframe scrive per conto suo VINCE, campo per campo: e' la stessa regola delle
 * correzioni manuali (`deepMerge` in edits.js, un'unica definizione di "cosa vince"). Scrivere un campo
 * lo stacca dalla posa base e basta quello: tutti gli altri continuano a seguirla. Scrivere `null` lo
 * toglie del tutto, e a quel punto lo decide il builder come per qualunque campo assente.
 *
 * Perche' due nomi invece di un parametro `avanti`: la guardia destra e la guardia sinistra sono due
 * cose che in aikido hanno un nome proprio (migi-hanmi, hidari-hanmi), si nominano a voce in quel modo,
 * e un nome per ciascuna si legge nella spec senza doverlo interpretare.
 */
export const POSE_BASE = {
  'guardia-migi': {
    label: 'Guardia migi-hanmi (destro avanti)',
    campi: ({ root, yaw, actor }) => guardActorSpec({ root, yaw, actor, avanti: 'r' }),
  },
  'guardia-hidari': {
    label: 'Guardia hidari-hanmi (sinistro avanti)',
    campi: ({ root, yaw, actor }) => guardActorSpec({ root, yaw, actor, avanti: 'l' }),
  },
};

/** I nomi delle pose base, nell'ordine in cui vanno mostrati. */
export const POSE_BASE_NOMI = Object.keys(POSE_BASE);

/**
 * La spec di un attore con il riferimento alla posa base risolto. Senza `posa` torna l'oggetto com'e',
 * senza copiarlo: l'espansione passa su tutti i keyframe a ogni ricompilazione, e la stragrande
 * maggioranza non ha niente da espandere.
 *
 * `actor` serve davvero: la guardia dipende dalle ossa di chi la fa (vedi `guardRadius`), quindi la
 * stessa posa base da' numeri diversi per tori e per uke.
 *
 * Un nome che non esiste e' un ERRORE, non un riferimento ignorato: un refuso in `posa` darebbe una posa
 * a caso (quella che il builder mette quando i campi non ci sono) e nessuno se ne accorgerebbe.
 */
export function expandActorSpec(aSpec, { actor = 'tori', dove = 'posa' } = {}) {
  if (!aSpec || typeof aSpec !== 'object' || aSpec.posa === undefined || aSpec.posa === null) return aSpec;
  const base = POSE_BASE[aSpec.posa];
  if (!base) {
    throw new Error(`${dove}: posa base sconosciuta '${aSpec.posa}' (ci sono: ${POSE_BASE_NOMI.join(', ')})`);
  }
  const { posa, ...esplicito } = aSpec;
  const campi = base.campi({ root: esplicito.root ?? [0, 0], yaw: esplicito.yaw ?? 0, actor });
  return deepMerge(campi, esplicito);
}

// La spec espansa di un keyframe si rifa' una volta sola per oggetto: `generatedKeyframe()` nell'editor
// la chiede una volta per ogni riga del pannello (una ventina a ridisegno), e rifare i conti della
// guardia venti volte per niente e' lavoro buttato. Stessa cache di `kfFrameCache` in player.js.
const espansi = new WeakMap();

/** Il keyframe con le pose base dei suoi attori risolte. Torna lo stesso oggetto se non c'e' niente da fare. */
export function expandKeyframe(kf, actors, dove = '') {
  if (!kf) return kf;
  const got = espansi.get(kf);
  if (got) return got;
  let out = kf;
  for (const actor of actors ?? []) {
    const a = kf[actor];
    if (!a || a.posa === undefined || a.posa === null) continue;
    if (out === kf) out = { ...kf };
    out[actor] = expandActorSpec(a, { actor, dove: `${dove}${dove ? ' ' : ''}${actor}` });
  }
  if (out !== kf) espansi.set(kf, out);
  return out;
}

/**
 * La spec con tutti i riferimenti alle pose base risolti: e' questa che va al compilatore e al pannello
 * dell'editor, cosi' da li' in giu' nessuno deve sapere che le pose base esistono.
 */
export function expandSpec(spec) {
  if (!spec?.keyframes?.length) return spec;
  let cambiato = false;
  const keyframes = spec.keyframes.map((kf, i) => {
    const out = expandKeyframe(kf, spec.actors, `${spec.id ?? ''} kf${i}`);
    if (out !== kf) cambiato = true;
    return out;
  });
  return cambiato ? { ...spec, keyframes } : spec;
}

/**
 * Spec nuova di zecca, valida e gia' compilabile: un keyframe con gli attori in guardia. Con due attori
 * si guardano in faccia a distanza di ma-ai, in ai-hanmi (stesso piede avanti).
 * Da qui si aggiungono i keyframe e si correggono le pose nell'editor.
 *
 * La guardia entra per NOME (`posa: 'guardia-migi'`), non copiata: una spec che nasce oggi eredita le
 * correzioni che la guardia riceve domani, invece di portarsi dietro per sempre i numeri di oggi.
 */
export function blankSpec({ id, kind = 'move', actors = ['tori'], title = id, note = '' }) {
  const due = actors.length > 1;
  const kf = { t: 0, id: 'start', label: due ? 'Ma-ai: i due in guardia, uno di fronte all\'altro' : 'Guardia (migi-hanmi)' };
  kf[actors[0]] = { posa: 'guardia-migi', root: [0, due ? r3(-MAAI / 2) : 0], yaw: 0 };
  if (due) kf[actors[1]] = { posa: 'guardia-migi', root: [0, r3(MAAI / 2)], yaw: 180 };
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
