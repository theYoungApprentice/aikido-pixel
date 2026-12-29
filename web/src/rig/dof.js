// Gradi di liberta' del rig: tabella dichiarata, parametrizzazione completa e angoli clinici derivati.
//
// PERCHE'. Il formato posa (schema.js) descrive 18 giunti come POSIZIONI, non come angoli: i gradi di liberta'
// esistevano solo dentro le funzioni di misura (arm.js, limits.js), senza un elenco unico che dicesse quali sono,
// in che riferimento, con quale zero e segno, quali sono osservabili e quali no. Qui c'e' quell'elenco.
//
// DUE STRATI, da non confondere.
//  A) Coordinate (`poseToCoords` / `coordsToPose`): parametrizzazione COMPLETA e INVERTIBILE di tutto cio' che il
//     formato puo' esprimere. Sono 37 numeri: 3 di traslazione del bacino e 2 per ciascuno dei 17 ossi (direzione
//     dell'osso; la lunghezza la impone il corpo, vedi normalizePose). 18 x 3 = 54 coordinate meno 17 lunghezze = 37.
//     Il giro di andata e ritorno posa -> coordinate -> posa e' esatto a meno dell'errore numerico: serve a provare
//     che la parametrizzazione non perde nulla, non a dare angoli clinici.
//  B) Angoli clinici (`clinicalDof`): flessione del gomito, torsione dell'omero, flessione dell'anca e cosi' via.
//     Sono DERIVATI dalla posa, alcuni non sono osservabili dalle sole posizioni, e la trasformazione verso le
//     coordinate dello strato A non e' invertibile in generale. Dove un angolo non e' osservabile il valore e' null:
//     non si inventa un numero.
//
// COSA NON E' OSSERVABILE DALLE POSIZIONI, e perche'. Un osso senza figli e' un segmento: la sua direzione sono 2
// numeri e la rotazione attorno al proprio asse non sposta nessun giunto. Quindi la prono-supinazione
// dell'avambraccio, la torsione della testa e l'inversione del piede NON si leggono dai giunti; la torsione
// dell'omero e la rotazione dell'anca invece si leggono, perche' il figlio (gomito, ginocchio) ruota con esse.
// Prono-supinazione, flessione e deviazione del polso diventano osservabili solo aggiungendo l'orientamento della
// mano, che nel formato sta in `hands[lato].palm` o nella presa: per questo sono marcate `mano`, non `giunti`.
//
// COSA NON E' RAPPRESENTATO. Il formato non ha la scapola: il movimento del complesso della spalla e quello
// gleno-omerale non sono distinguibili, e la spalla e' rigida rispetto al busto (builder.js la piazza dalla posa di
// riposo). Ha un solo giunto `spine` fra bacino e collo, quindi lombare e toracico non sono separabili. Le dita non
// sono giunti del formato (stati di mano, handposes.js). Queste sono approssimazioni dichiarate, non conversioni.
//
// I LIMITI NON SONO DEFINITI QUI. Vengono importati da arm.js e limits.js perche' ci sia una sola copia dei numeri;
// `source` dice da dove vengono e cosa valgono. Restano stime nostre dove tali: vedi README e refs/.

import { JOINTS, PARENT, bodyFor } from './skeleton.js';
import { ARM_LIMITS, torsoFrame, humeralTwist } from './arm.js';
import { LEG_SOFT_LIMITS, legAngles, pelvisFrame } from './limits.js';

const DEG = 180 / Math.PI;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : [0, 0, 0];
};
const ortho = (v, axis) => sub(v, mul(axis, dot(v, axis)));
const clamp1 = (v) => Math.min(1, Math.max(-1, v));
const angleBetween = (a, b) => Math.acos(clamp1(dot(a, b))) * DEG;

// ------------------------------------------------------------------ A. coordinate complete

// Ordine di ricostruzione: ogni osso usa un riferimento che dipende solo da giunti gia' posati.
// 1) figli del bacino nel riferimento del mondo; 2) con bacino, colonna e anche si costruisce il riferimento del
// bacino, usato per collo, spalle e gambe; 3) con collo e spalle si costruisce quello del busto, usato per
// testa e braccia.
const WORLD = { axis: [0, 1, 0], ref: [0, 0, 1] };
const ORDER = [
  ['spine', 'mondo'], ['lHip', 'mondo'], ['rHip', 'mondo'],
  ['neck', 'bacino'], ['lShoulder', 'bacino'], ['rShoulder', 'bacino'],
  ['lKnee', 'bacino'], ['lAnkle', 'bacino'], ['lToe', 'bacino'],
  ['rKnee', 'bacino'], ['rAnkle', 'bacino'], ['rToe', 'bacino'],
  ['head', 'busto'],
  ['lElbow', 'busto'], ['lWrist', 'busto'], ['rElbow', 'busto'], ['rWrist', 'busto'],
];

/** Riferimento in cui e' espressa la direzione di un osso: asse di elevazione e riferimento dell'azimut. */
function frameFor(kind, J) {
  if (kind === 'mondo') return WORLD;
  if (kind === 'bacino') {
    const f = pelvisFrame(J);
    return { axis: f.up, ref: f.fwd };
  }
  const f = torsoFrame(J);
  return { axis: f.up, ref: f.fwd };
}

/** Direzione -> [elevazione, azimut] in gradi: elevazione dall'asse (0..180), azimut attorno all'asse da `ref`. */
function dirToAngles(dir, { axis, ref }) {
  const elev = Math.acos(clamp1(dot(dir, axis))) * DEG;
  const side = cross(axis, ref);
  const p = ortho(dir, axis);
  const az = len(p) < 1e-12 ? 0 : Math.atan2(dot(p, side), dot(p, ref)) * DEG;
  return [elev, az];
}

/** Inversa di dirToAngles. */
function anglesToDir([elev, az], { axis, ref }) {
  const side = cross(axis, ref);
  const e = elev / DEG;
  const a = az / DEG;
  const radial = add(mul(ref, Math.cos(a)), mul(side, Math.sin(a)));
  return norm(add(mul(axis, Math.cos(e)), mul(radial, Math.sin(e))));
}

/**
 * Posa -> coordinate complete: { root: [x,y,z], bones: { <giunto>: [elevazione, azimut] } }.
 * 37 numeri in tutto. Non sono angoli clinici: vedi `clinicalDof`.
 */
export function poseToCoords(J) {
  const bones = {};
  for (const [joint, kind] of ORDER) {
    const dir = norm(sub(J[joint], J[PARENT[joint]]));
    bones[joint] = dirToAngles(dir, frameFor(kind, J));
  }
  return { root: [...J.pelvis], bones };
}

/** Coordinate complete -> posa, con le lunghezze delle ossa del corpo indicato. Inversa esatta di poseToCoords. */
export function coordsToPose(coords, body = 'tori') {
  const L = bodyFor(body).boneLength;
  const J = { pelvis: [...coords.root] };
  for (const [joint, kind] of ORDER) {
    const dir = anglesToDir(coords.bones[joint], frameFor(kind, J));
    J[joint] = add(J[PARENT[joint]], mul(dir, L[joint]));
  }
  return J;
}

/** Numero di coordinate indipendenti del formato: 3 di traslazione + 2 per osso. */
export const COORD_COUNT = 3 + ORDER.length * 2;

/**
 * Giro di andata e ritorno posa -> coordinate -> posa.
 * Restituisce { joints, maxError, worstJoint }: l'errore e' solo numerico se la parametrizzazione e' completa.
 */
export function roundTrip(J, body = 'tori') {
  const back = coordsToPose(poseToCoords(J), body);
  let maxError = 0;
  let worstJoint = null;
  for (const j of JOINTS) {
    const e = len(sub(back[j], J[j]));
    if (e > maxError) { maxError = e; worstJoint = j; }
  }
  return { joints: back, maxError, worstJoint };
}

// ------------------------------------------------------------------ B. gradi di liberta' clinici

// `observable`: 'giunti' = si ricava dalle posizioni; 'mano' = serve anche la direzione del palmo (hands[lato].palm);
// 'rig' = si misura solo sulle ossa della mano del rig renderizzato (lo fa audit-joints.mjs), perche' serve
// l'orientamento completo della mano e il formato posa non lo contiene; 'no' = non rappresentato, sempre null.
// `limit`: [min, max] in gradi, importato da arm.js / limits.js. null = nessun limite controllato.
// `check`: dove viene effettivamente controllato oggi, '-' se non lo e'.
const arm = (side) => [
  {
    id: `${side}.shoulderElev`,
    label: `spalla ${side}: elevazione dell'omero`,
    chain: `${side}Shoulder -> ${side}Elbow`,
    kind: 'swing',
    frame: 'busto (lat verso sinistra, up asse del busto, fwd = lat x up)',
    zero: 'omero lungo il fianco (verso -up)',
    sign: '+ = omero allontanato dal fianco',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: 'Comprende il movimento della scapola, che il formato non rappresenta: non e\' elevazione gleno-omerale.',
  },
  {
    id: `${side}.shoulderPlane`,
    label: `spalla ${side}: piano di elevazione`,
    chain: `${side}Shoulder -> ${side}Elbow`,
    kind: 'swing',
    frame: 'busto',
    zero: 'piano frontale, omero verso l\'esterno',
    sign: '+ = verso avanti',
    observable: 'giunti',
    limit: null,
    check: 'armCost: shoulderBack (omero troppo dietro, stima nostra)',
    note: 'Con shoulderElev sono i 2 numeri della direzione dell\'omero.',
  },
  {
    id: `${side}.humeralTwist`,
    label: `omero ${side}: rotazione sul proprio asse`,
    chain: `${side}Shoulder -> ${side}Elbow (letta sul piano di flessione del gomito)`,
    kind: 'twist',
    frame: 'busto, riferimento trasportato sull\'omero (arm.js twistRefs)',
    zero: 'braccio lungo il fianco con l\'avambraccio che flette in avanti',
    sign: '+ = rotazione esterna',
    observable: 'giunti',
    limit: ARM_LIMITS.humeralTwist,
    check: 'audit-joints, armCost',
    note: 'STIMA nostra, nessuna fonte (refs/spalla_braccio/lacune.md). Dipende dall\'elevazione: un solo intervallo e\' una semplificazione.',
  },
  {
    id: `${side}.elbowFlex`,
    label: `gomito ${side}: flessione`,
    chain: `${side}Shoulder -> ${side}Elbow -> ${side}Wrist`,
    kind: 'hinge',
    frame: 'piano dei tre giunti',
    zero: 'braccio teso',
    sign: '+ = flessione',
    observable: 'giunti',
    limit: ARM_LIMITS.elbowFlex,
    check: 'audit-joints, armCost, regola elbowBend delle fasi',
    note: 'Il minimo 8 non e\' anatomico: tiene definito il piano di flessione.',
  },
  {
    id: `${side}.proSup`,
    label: `avambraccio ${side}: prono-supinazione`,
    chain: `${side}Elbow -> ${side}Wrist, rotazione attorno all'asse`,
    kind: 'twist',
    frame: 'avambraccio + orientamento della mano',
    zero: '0 = palmo supinato (in avanti con il braccio lungo il fianco)',
    sign: '+ = pronazione',
    observable: 'mano',
    limit: ARM_LIMITS.pronation,
    check: 'audit-joints (sul rig), solveArm',
    note: 'Invisibile nelle posizioni dei giunti: l\'avambraccio non ha figli nel formato.',
  },
  {
    id: `${side}.wristFlex`,
    label: `polso ${side}: flesso-estensione`,
    chain: `${side}Wrist + orientamento della mano`,
    kind: 'swing',
    frame: 'avambraccio',
    zero: 'mano in prolungamento dell\'avambraccio',
    sign: '+ = flessione (verso il palmo)',
    observable: 'rig',
    limit: ARM_LIMITS.wristFlex,
    check: 'audit-joints (sul rig), solveArm',
    note: 'Serve la direzione in cui punta la mano, non solo il palmo: nel formato posa non c\'e\'. Estensione -60 piu\' stretta dei passivi di Schiefer, vedi arm.js.',
  },
  {
    id: `${side}.wristDev`,
    label: `polso ${side}: deviazione radiale/ulnare`,
    chain: `${side}Wrist + orientamento della mano`,
    kind: 'swing',
    frame: 'avambraccio',
    zero: 'mano in prolungamento dell\'avambraccio',
    sign: '+ = radiale (verso il pollice)',
    observable: 'rig',
    limit: ARM_LIMITS.wristDev,
    check: 'audit-joints (sul rig), solveArm',
    note: 'Come wristFlex: serve l\'orientamento completo della mano.',
  },
  {
    id: `${side}.scapula`,
    label: `scapola ${side}: abduzione, elevazione, rotazione`,
    chain: 'non rappresentata',
    kind: 'swing',
    frame: '-',
    zero: '-',
    sign: '-',
    observable: 'no',
    limit: null,
    check: '-',
    note: 'Il formato non ha la scapola: la spalla e\' rigida rispetto al busto. Approssimazione dichiarata.',
  },
];

const leg = (side) => [
  {
    id: `${side}.hipFlex`,
    label: `anca ${side}: flessione/estensione`,
    chain: `${side}Hip -> ${side}Knee`,
    kind: 'swing',
    frame: 'bacino (limits.pelvisFrame)',
    zero: 'coscia lungo l\'asse del busto',
    sign: '+ = flessione (coscia in avanti)',
    observable: 'giunti',
    limit: LEG_SOFT_LIMITS.hipFlex,
    check: 'audit-joints (avviso)',
    note: 'E\' l\'angolo coscia-busto: include la flessione lombare, non c\'e\' un bacino separato. Soglia = massimo osservato (Roaas 1982).',
  },
  {
    id: `${side}.hipAbd`,
    label: `anca ${side}: abduzione/adduzione`,
    chain: `${side}Hip -> ${side}Knee`,
    kind: 'swing',
    frame: 'bacino',
    zero: 'piano sagittale',
    sign: '+ = abduzione',
    observable: 'giunti',
    limit: LEG_SOFT_LIMITS.hipAbd,
    check: 'audit-joints (avviso)',
    note: 'Soglia = massimo osservato (Roaas 1982).',
  },
  {
    id: `${side}.hipRot`,
    label: `anca ${side}: rotazione interna/esterna`,
    chain: `${side}Hip -> ${side}Knee (letta sul piano di flessione del ginocchio)`,
    kind: 'twist',
    frame: 'bacino, riferimento trasportato sulla coscia',
    zero: 'ginocchio che flette all\'indietro con la coscia in basso',
    sign: '+ = rotazione esterna',
    observable: 'giunti',
    limit: LEG_SOFT_LIMITS.hipRot,
    check: 'audit-joints, build:poses (avviso)',
    note: 'Questa riga diceva «nessun limite, NON controllata» mentre `legExceedances` cicla su tutto '
      + 'LEG_SOFT_LIMITS, hipRot compresa, e la segnalava davvero: due testi che si descrivono a vicenda e '
      + 'nessuno che li confronti. Misurata prima di sceglere quale avesse ragione: la guardia canonica '
      + 'segna 7 e 44 gradi, i sette movimenti base stanno dentro in tutte le 62 misure, e fuori ci va 1 '
      + 'keyframe su 108 nell\'ikkyo (83 gradi). La soglia non grida sulle pose normali, quindi il limite '
      + 'resta e la tabella si corregge. Soglia = massimo osservato (Roaas 1982), come le altre tre.',
  },
  {
    id: `${side}.kneeFlex`,
    label: `ginocchio ${side}: flessione/iperestensione`,
    chain: `${side}Hip -> ${side}Knee -> ${side}Ankle`,
    kind: 'hinge',
    frame: 'piano dei tre giunti, segno dall\'asse laterale del bacino',
    zero: 'gamba estesa',
    sign: '+ = flessione',
    observable: 'giunti',
    limit: LEG_SOFT_LIMITS.kneeFlex,
    check: 'audit-joints (avviso)',
    note: 'Soglia = massimo osservato (Roaas 1982).',
  },
  {
    id: `${side}.ankleDorsi`,
    label: `caviglia ${side}: dorsiflessione/plantare`,
    chain: `${side}Knee -> ${side}Ankle -> ${side}Toe`,
    kind: 'swing',
    frame: 'piano dei tre giunti',
    zero: 'angolo gamba-piede della posa di riposo del corpo',
    sign: '+ = dorsiflessione',
    observable: 'giunti',
    limit: LEG_SOFT_LIMITS.ankleDorsi,
    check: 'audit-joints (avviso)',
    note: 'Lo zero e\' il riposo del nostro corpo (`ankleNeutral`, calcolato PER ATTORE), e nella posa di '
      + 'riposo il piede e\' appoggiato in posizione neutra: caviglia a 7,1 cm, punta a 0,8, tibia a 7 gradi '
      + 'dalla verticale. Misurato: la guardia canonica segna -5 e +20 gradi e i sette movimenti base stanno '
      + 'dentro in tutte le 62 misure, quindi la soglia non grida sulle pose normali. Il segmento '
      + 'caviglia-punta non e\' pero\' l\'asse clinico del piede (va alla base delle dita, 27 gradi sotto '
      + 'l\'orizzontale): per confronti con la letteratura la differenza va tenuta presente.',
  },
  {
    id: `${side}.ankleInv`,
    label: `caviglia ${side}: inversione/eversione`,
    chain: `${side}Ankle -> ${side}Toe, rotazione attorno all'asse`,
    kind: 'twist',
    frame: '-',
    zero: '-',
    sign: '-',
    observable: 'no',
    limit: null,
    check: '-',
    note: 'Il piede e\' un solo segmento caviglia-punta: la rotazione attorno al suo asse non sposta giunti.',
  },
];

/** Tabella dei gradi di liberta' clinici: una riga per DOF, con riferimento, zero, segno, limite e provenienza. */
export const DOF_TABLE = [
  {
    id: 'root.translation',
    label: 'bacino: posizione nel mondo',
    chain: 'pelvis',
    kind: 'translation',
    frame: 'mondo (metri, Y in alto)',
    zero: 'origine del mondo',
    sign: '-',
    observable: 'giunti',
    limit: null,
    check: 'regole planted e pelvisShift delle fasi',
    note: '3 numeri.',
  },
  {
    id: 'trunk.tilt',
    label: 'busto: inclinazione avanti/indietro',
    chain: 'pelvis -> spine',
    kind: 'swing',
    frame: 'bacino',
    zero: 'busto allineato all\'asse del bacino',
    sign: '+ = in avanti',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: 'Un solo giunto fra bacino e collo: lombare e toracico non sono separabili (SKEL/BSM ne hanno due).',
  },
  {
    id: 'trunk.side',
    label: 'busto: inclinazione laterale',
    chain: 'pelvis -> spine',
    kind: 'swing',
    frame: 'bacino',
    zero: 'piano sagittale',
    sign: '+ = verso sinistra',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: '',
  },
  {
    id: 'trunk.twist',
    label: 'busto: rotazione delle spalle sul bacino',
    chain: 'linea delle spalle rispetto alla linea delle anche',
    kind: 'twist',
    frame: 'bacino',
    zero: 'spalle parallele alle anche',
    sign: '+ = spalle verso sinistra',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: 'Osservabile perche\' le spalle sono giunti: e\' la torsione del tronco, non una coordinata vertebrale.',
  },
  {
    id: 'neck.tilt',
    label: 'collo: inclinazione avanti/indietro',
    chain: 'spine -> neck',
    kind: 'swing',
    frame: 'busto',
    zero: 'collo allineato all\'asse del busto',
    sign: '+ = in avanti',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: '',
  },
  {
    id: 'neck.side',
    label: 'collo: inclinazione laterale',
    chain: 'spine -> neck',
    kind: 'swing',
    frame: 'busto',
    zero: 'piano sagittale',
    sign: '+ = verso sinistra',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: '',
  },
  {
    id: 'head.tilt',
    label: 'testa: inclinazione',
    chain: 'neck -> head',
    kind: 'swing',
    frame: 'busto',
    zero: 'testa allineata al collo',
    sign: '+ = in avanti',
    observable: 'giunti',
    limit: null,
    check: '-',
    note: '',
  },
  {
    id: 'head.twist',
    label: 'testa: rotazione (guardare di lato)',
    chain: 'neck -> head, rotazione attorno all\'asse',
    kind: 'twist',
    frame: '-',
    zero: '-',
    sign: '-',
    observable: 'no',
    limit: null,
    check: '-',
    note: 'La testa e\' un segmento senza figli: dove guarda non e\' nei giunti.',
  },
  ...arm('l'), ...arm('r'), ...leg('l'), ...leg('r'),
];

/** Direzione di flessione (perpendicolare all'asse) di una catena a-b-c: null se tesa. */
function bendDir(a, b, c) {
  const u = norm(sub(b, a));
  const f = norm(sub(c, b));
  const d = ortho(f, u);
  return len(d) < 1e-6 ? null : norm(d);
}

/** Torsione di un segmento con figlio, letta sul piano di flessione: generalizzazione di humeralTwist. */
function limbTwist(a, b, c, frame, sign) {
  const d = bendDir(a, b, c);
  if (!d) return null;
  const u = norm(sub(b, a));
  const ref = norm(ortho(mul(frame.fwd, -1), u));
  if (len(ref) < 1e-6) return null;
  const side = cross(u, ref);
  return Math.atan2(dot(d, side) * sign, dot(d, ref)) * DEG;
}

/**
 * Angoli clinici dalla posa. `hands` (facoltativo, da pose.hands) serve ai DOF marcati 'mano'; senza, restano null.
 * Restituisce { <id>: numero | null }: null = non osservabile con i dati forniti, mai un valore inventato.
 */
export function clinicalDof(J, { body = 'tori', hands = null } = {}) {
  const out = {};
  for (const d of DOF_TABLE) out[d.id] = null;
  out['root.translation'] = [...J.pelvis];

  const pf = pelvisFrame(J);
  const tf = torsoFrame(J);
  const trunk = norm(sub(J.spine, J.pelvis));
  out['trunk.tilt'] = Math.atan2(dot(trunk, pf.fwd), dot(trunk, pf.up)) * DEG;
  out['trunk.side'] = Math.asin(clamp1(dot(trunk, pf.lat))) * DEG;
  out['trunk.twist'] = Math.atan2(dot(tf.lat, pf.fwd), dot(tf.lat, pf.lat)) * DEG;

  const neck = norm(sub(J.neck, J.spine));
  out['neck.tilt'] = Math.atan2(dot(neck, tf.fwd), dot(neck, tf.up)) * DEG;
  out['neck.side'] = Math.asin(clamp1(dot(neck, tf.lat))) * DEG;
  const head = norm(sub(J.head, J.neck));
  out['head.tilt'] = Math.atan2(dot(head, tf.fwd), dot(head, tf.up)) * DEG;

  for (const side of ['l', 'r']) {
    const S = J[`${side}Shoulder`];
    const E = J[`${side}Elbow`];
    const W = J[`${side}Wrist`];
    const u = norm(sub(E, S));
    const outward = side === 'l' ? tf.lat : mul(tf.lat, -1);
    out[`${side}.shoulderElev`] = angleBetween(u, mul(tf.up, -1));
    const p = ortho(u, tf.up);
    out[`${side}.shoulderPlane`] = len(p) < 1e-9 ? 0 : Math.atan2(dot(p, tf.fwd), dot(p, outward)) * DEG;
    const d = bendDir(S, E, W);
    if (d) out[`${side}.humeralTwist`] = humeralTwist(u, d, tf, side);
    out[`${side}.elbowFlex`] = angleBetween(u, norm(sub(W, E)));

    const h = hands?.[side];
    const palm = Array.isArray(h?.palm) ? h.palm : null;
    if (palm && d) {
      // Dal palmo si ricava la prono-supinazione. Flessione e deviazione del polso no: servono anche la direzione
      // in cui punta la mano, che sta solo nel rig renderizzato (DOF marcati 'rig').
      const fore = norm(sub(W, E));
      const hinge = norm(cross(u, d));
      const pu = norm(ortho(palm, fore));
      if (len(pu) > 1e-6) {
        const ref = norm(ortho(hinge, fore));
        const sgn = side === 'l' ? 1 : -1;
        out[`${side}.proSup`] = Math.atan2(dot(pu, cross(fore, ref)) * sgn, dot(pu, ref)) * DEG;
      }
    }

    const la = legAngles(J, side, body);
    out[`${side}.hipFlex`] = la.hipFlex;
    out[`${side}.hipAbd`] = la.hipAbd;
    out[`${side}.kneeFlex`] = la.kneeFlex;
    out[`${side}.ankleDorsi`] = la.ankleDorsi;
    out[`${side}.hipRot`] = limbTwist(J[`${side}Hip`], J[`${side}Knee`], J[`${side}Ankle`], pf, side === 'l' ? 1 : -1);
  }
  return out;
}

/** Riepilogo della copertura: quanti DOF sono osservabili, quanti controllati, quanti non rappresentati. */
export function dofCoverage() {
  const counts = { giunti: 0, mano: 0, rig: 0, no: 0, controllati: 0, totale: DOF_TABLE.length };
  for (const d of DOF_TABLE) {
    counts[d.observable]++;
    if (d.check !== '-') counts.controllati++;
  }
  return counts;
}
