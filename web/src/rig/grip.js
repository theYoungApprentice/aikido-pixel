// Prese: geometria dell'arto afferrato e posizionamento del braccio di chi afferra.
// Funzioni pure (niente Three.js): usate in authoring (compile) e a runtime (viewer).

import { bodyFor } from './skeleton.js';
import { armCost, solveArm, torsoFrame } from './arm.js';

// Quanti gradi di sforamento dei limiti articolari si tollerano prima di scartare una posa (arrotondamenti e
// differenze fra le convenzioni di misura). Oltre, la posa e' considerata impossibile.
export const JOINT_TOLERANCE = 3;

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : [0, 1, 0];
};
const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const ortho = (v, axis) => sub(v, mul(axis, dot(v, axis)));

/** Raggi tipici dell'arto afferrato (m). */
export const GRIP_RADIUS = { wrist: 0.028, elbow: 0.04 };
/** Distanza dell'asse dell'osso della mano dalla superficie dell'arto afferrato (spessore del palmo). */
export const PALM_OFFSET = 0.016;
/** Distanza dell'asse della mano dalla superficie dell'arto quando la mano appoggia di taglio (meta' della larghezza della mano). */
export const EDGE_OFFSET = 0.04;

/**
 * Modalita' di contatto di una mano che appoggia sull'arto senza afferrare (campo `mode` della presa):
 *   'edge' = di taglio: il bordo del mignolo sull'arto, il pollice verso l'esterno, palmo di lato; la mano e'
 *            lungo l'arto con le dita verso la parte vicina al corpo (gomito per il polso, spalla per il gomito),
 *            fino a 60 gradi di obliquita': con meno il polso di chi appoggia esce dai limiti durante il taglio
 *            (misurato nell'ikkyo: 30 gradi -> deviazione fino a 124, 60 -> dentro i limiti);
 *   'flat' = di palmo: il palmo disteso sull'arto, in qualsiasi direzione rispetto all'arto (0-90 gradi).
 * In nessuna le dita si chiudono (stati non "wrap").
 * Senza `mode` vale la presa classica: mano di traverso, palmo sull'arto, dita che avvolgono.
 */
export const CONTACT_MODES = ['edge', 'flat'];
const rad = (d) => (d * Math.PI) / 180;
const MODES = {
  edge: { signs: [-1], range: [0, rad(60)], obliques: [0, 20, 40, 60], offset: EDGE_OFFSET },
  flat: { signs: [1, -1], range: [0, rad(90)], obliques: [0, 30, 60, 85], offset: PALM_OFFSET },
};
const modeOf = (ref) => (ref?.mode ? { mode: ref.mode } : {});
export const contactOffset = (grip) => (grip.mode ? MODES[grip.mode].offset : PALM_OFFSET);
const obliqueRange = (grip) => (grip.mode ? MODES[grip.mode].range : OBLIQUE_RANGE);
const gripSigns = (grip) => (grip.mode ? MODES[grip.mode].signs : [1, -1]);
const gripObliques = (grip) => (grip.mode ? MODES[grip.mode].obliques : GRIP_OBLIQUES);

/**
 * `ref` = { actor, joint } con joint lWrist/rWrist (presa sul polso, appena prima dell'articolazione)
 * o lElbow/rElbow (presa sul gomito). `poses` = { <attore>: { joints } }.
 * Restituisce { center, axis, radius } oppure null.
 */
export function resolveGrip(ref, poses) {
  const j = poses?.[ref?.actor]?.joints;
  if (!j) return null;
  const side = ref.joint[0];
  if (ref.joint.endsWith('Wrist')) {
    const elbow = j[`${side}Elbow`];
    const wrist = j[`${side}Wrist`];
    return { center: lerp(elbow, wrist, 0.88), axis: norm(sub(wrist, elbow)), radius: GRIP_RADIUS.wrist, ...modeOf(ref) };
  }
  if (ref.joint.endsWith('Elbow')) {
    const shoulder = j[`${side}Shoulder`];
    const elbow = j[`${side}Elbow`];
    const wrist = j[`${side}Wrist`];
    // Poco sopra il gomito, tra gomito e tricipite (indicazione dell'istruttore): ~5 cm verso la spalla, asse del
    // braccio (con un po' dell'avambraccio, per continuita' quando il gomito si piega).
    const axis = norm(add(mul(sub(elbow, shoulder), 2), sub(wrist, elbow)));
    return { center: lerp(elbow, shoulder, 0.2), axis, radius: GRIP_RADIUS.elbow, ...modeOf(ref) };
  }
  return null;
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Angolo tra la direzione della mano (polso -> nocche) e l'arto afferrato. Come sulla tsuka:
 * l'arto attraversa il palmo in diagonale, dalla base dell'indice al lato del mignolo vicino al polso;
 * le dita girano attorno all'arto, il pollice chiude dal lato opposto.
 */
export const GRIP_OBLIQUE = 80 * Math.PI / 180;

/**
 * Lato dell'arto su cui appoggia il palmo (versore radiale, dall'arto verso il palmo).
 * `side` esplicito (es. [0,1,0] = da sopra) oppure, di default, sopra l'arto e un po' verso chi
 * afferra (mano prona, come su una spada; vedi le foto di katate-dori).
 */
export function gripSide(grip, shoulder, side) {
  let s;
  if (side) s = ortho(side, grip.axis);
  else {
    const toSh = norm(ortho(sub(shoulder, grip.center), grip.axis));
    s = ortho(add([0, 1, 0], mul(toSh, 0.45)), grip.axis);
  }
  return len(s) > 1e-6 ? norm(s) : norm(ortho([0, 1, 0], grip.axis));
}

/** Direzione della mano per un verso `u` dell'arto (verso della base dell'indice) e un'obliquita' (radianti). */
function aimFor(grip, side, hand, u, oblique = GRIP_OBLIQUE) {
  const w = cross(side, u);
  const c = Math.cos(oblique);
  const s = Math.sin(oblique);
  // Mano destra: pollice = lato x direzione; con la mano a `oblique` dall'arto la base
  // dell'indice sta verso `u` e il bordo del mignolo verso -u. Mano sinistra: speculare.
  return norm(hand === 'l' ? add(mul(u, c), mul(w, s)) : sub(mul(u, c), mul(w, s)));
}

/** Obliquita' della mano sull'arto provate dal solutore (gradi): dalla presa diagonale a quella trasversale. */
export const GRIP_OBLIQUES = [55, 70, 85];
const OBLIQUE_RANGE = [(45 * Math.PI) / 180, (90 * Math.PI) / 180];
/**
 * Inclinazione del palmo verso il lato ulnare nelle prese di forza (radianti): il bordo del mignolo
 * si avvicina all'arto. Fa parte dell'orientamento della mano (e quindi dei limiti del polso).
 */
export const PALM_TILT = (15 * Math.PI) / 180;

/**
 * Direzione della mano (polso -> nocche) in una presa, per la mano `hand` ('l' | 'r').
 * Perpendicolare al lato del palmo, inclinata di GRIP_OBLIQUE sull'arto; dei due versi possibili
 * (indice verso un capo o l'altro dell'arto) si sceglie quello che prosegue l'avambraccio di chi
 * afferra (polso neutro, niente mano ritorta): riferimento il gomito, in subordine la spalla.
 */
export function gripAim(grip, side, hand, shoulder, elbow = null) {
  const a1 = aimFor(grip, side, hand, grip.axis);
  const a2 = aimFor(grip, side, hand, mul(grip.axis, -1));
  const from = elbow ?? shoulder;
  let f = sub(grip.center, from);
  if (len(f) < 1e-6) f = sub(grip.center, shoulder);
  return dot(a1, f) >= dot(a2, f) ? a1 : a2;
}

/** Direzione del pollice per una mano con direzione `aim` e palmo sul lato `side` dell'arto. */
export function thumbDir(side, aim, hand) {
  const t = cross(side, aim);
  return hand === 'l' ? mul(t, -1) : t;
}

/**
 * IK a due ossa: posizione del giunto intermedio. Se il bersaglio e' fuori portata l'arto si estende.
 */
export function twoBoneIK(root, target, pole, l1, l2) {
  const toTarget = sub(target, root);
  const d0 = len(toTarget);
  const dir = norm(toTarget);
  const d = Math.min(Math.max(d0, Math.abs(l1 - l2) * 1.001 + 1e-6), (l1 + l2) * 0.999);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  let p = ortho(pole, dir);
  if (len(p) < 1e-6) p = ortho([0, -1, 0], dir);
  if (len(p) < 1e-6) p = ortho([0, 0, 1], dir);
  return add(add(root, mul(dir, a)), mul(norm(p), h));
}

/** Rotazione di v attorno all'asse unitario `axis` di `ang` radianti (Rodrigues). */
function rotAxis(v, axis, ang) {
  const c = Math.cos(ang);
  const sn = Math.sin(ang);
  return add(add(mul(v, c), mul(cross(axis, v), sn)), mul(axis, dot(axis, v) * (1 - c)));
}

/**
 * Mano su una presa per una rotazione `gamma` (radianti) del punto di contatto attorno all'arto, a partire
 * dal lato preferito `s0`, e un verso `sign` (+1/-1) dell'arto: { gamma, sign, side, aim, palm, wrist }.
 * Ruotare attorno all'arto sposta rigidamente lato del palmo, direzione della mano e polso.
 */
function gripCandidate(grip, hand, s0, gamma, sign, halfHand, obliqueDeg = 70) {
  const s = rotAxis(s0, grip.axis, gamma);
  const aim = aimFor(grip, s, hand, mul(grip.axis, sign), (obliqueDeg * Math.PI) / 180);
  const contact = add(grip.center, mul(s, grip.radius + contactOffset(grip)));
  // Normale del palmo (uscente): verso l'arto, inclinata verso il lato del pollice di PALM_TILT.
  const thumb = hand === 'r' ? cross(aim, mul(s, -1)) : cross(mul(s, -1), aim);
  let palm = norm(add(mul(s, -Math.cos(PALM_TILT)), mul(norm(thumb), Math.sin(PALM_TILT))));
  // Di palmo: disteso sull'arto, senza inclinazione. Di taglio: il pollice (aim x palmo, mano destra)
  // punta fuori dall'arto, quindi il bordo del mignolo sta sull'arto e il palmo guarda di lato.
  if (grip.mode === 'flat') palm = norm(mul(s, -1));
  else if (grip.mode === 'edge') palm = norm(hand === 'r' ? cross(s, aim) : cross(aim, s));
  return { gamma, sign, oblique: obliqueDeg, side: s, aim, palm, wrist: sub(contact, mul(aim, halfHand)) };
}

/** Candidati su una griglia di rotazioni attorno all'arto (tutto il giro) e per i due versi della mano. */
export function gripCandidates(grip, hand, shoulder, palmSide, halfHand, stepDeg = 20) {
  const s0 = gripSide(grip, shoulder, palmSide);
  const out = [];
  for (let g = -180; g < 180; g += stepDeg) {
    for (const sign of [1, -1]) for (const ob of GRIP_OBLIQUES) out.push(gripCandidate(grip, hand, s0, (g * Math.PI) / 180, sign, halfHand, ob));
  }
  return out;
}

const armLengths = (b, k) => [b.boneLength[`${k}Elbow`], b.boneLength[`${k}Wrist`]];
// Distanza polso -> linea di contatto nel palmo: l'arto passa alla base delle dita (piega palmare distale),
// non al centro del palmo, altrimenti anulare e mignolo si chiudono a vuoto e il pollice non ha dove avvolgere.
export const GRIP_CONTACT = 0.72;
const halfHandOf = (b, k) => b.hand[k].wristToKnuckles * GRIP_CONTACT;
const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Riposiziona il braccio `side` perche' il palmo appoggi sull'arto `grip`, rispettando i limiti
 * articolari (spalla, gomito, prono-supinazione, polso). Il punto di contatto puo' girare attorno
 * all'arto: il lato indicato (`palmSide`, o quello di default) e' una preferenza, non un obbligo,
 * perche' non sempre una mano vera puo' prendere da li'.
 * opts: { prevElbow?: continuita' del gomito, prefDir?: swivel del gomito di riferimento,
 *         ref?: { side, aim } orientamento di riferimento della mano nel mondo,
 *         rel?: { sign, side, oblique } presa di riferimento (keyframe precedente o
 *         interpolazione tra keyframe): si resta sullo stesso "ramo" (verso della mano) e vicino
 *         alla stessa rotazione, cosi' la mano non salta tra soluzioni equivalenti,
 *         palmWeight?: moltiplicatore della preferenza per il lato indicato (default 1) }.
 */
export function solveGripArm(joints, side, grip, body, palmSide = null, opts = {}) {
  const { prevElbow = null, ref = null, prefDir = null, rel = null, palmWeight = 1 } = opts;
  const b = bodyFor(body);
  const k = side;
  const shoulder = joints[`${k}Shoulder`];
  const lengths = armLengths(b, k);
  const hh = halfHandOf(b, k);
  const s0 = gripSide(grip, shoulder, palmSide);
  const evalC = (gamma, sign, ob) => {
    const c = gripCandidate(grip, k, s0, gamma, sign, hh, ob);
    const r = solveArm(joints, k, { wrist: c.wrist, hand: { aim: c.aim, palm: c.palm }, lengths, prefDir, prevElbow: prevElbow ?? joints[`${k}Elbow`] });
    const miss = len(sub(r.wrist, c.wrist));
    let cost = r.cost + (miss * 100) ** 2 * 2;
    // Pose fuori dai limiti articolari: scartate, non penalizzate. Il contatto del palmo non vale una mano
    // impossibile; se nessun candidato sta nei limiti vince il meno peggio, e la regola `jointLimits` del
    // build lo segnala invece di lasciarlo passare in silenzio.
    if ((r.exceed ?? 0) > JOINT_TOLERANCE) cost += 1e5 + (r.exceed - JOINT_TOLERANCE) ** 2;
    // Preferenza (morbida) per il lato indicato: piu' forte se esplicito.
    cost += ((gamma * 180) / Math.PI / 45) ** 2 * (palmSide ? 3 : 1.5) * palmWeight;
    if (!grip.mode) cost += ((ob - 70) / 15) ** 2 * 0.5; // obliquita' tipica
    if (ref) cost += ((1 - dot(c.side, ref.side)) * 60 + (1 - dot(c.aim, ref.aim)) * 60) * (ref.weight ?? 1);
    if (rel) {
      if (c.sign !== rel.sign) cost += 400; // cambiare verso = ripresa: solo se l'altra e' davvero impossibile
      // Lato del palmo di riferimento nel mondo (indipendente dal lato preferito della spec).
      cost += (1 - dot(c.side, rel.side)) * 120;
      cost += ((ob - rel.oblique) / 10) ** 2 * (rel.strict ? 20 : 1);
    }
    return { cost, r, c };
  };
  let best = null;
  for (let g = -180; g < 180; g += 20) {
    for (const sign of gripSigns(grip)) {
      for (const ob of gripObliques(grip)) {
        const e = evalC((g * Math.PI) / 180, sign, ob);
        if (!best || e.cost < best.cost) best = e;
      }
    }
  }
  // Raffinamento continuo della rotazione attorno all'arto.
  let step = (10 * Math.PI) / 180;
  let obStep = 8;
  for (let it = 0; it < 5; it++) {
    for (const d of [-step, step]) {
      const e = evalC(wrapAngle(best.c.gamma + d), best.c.sign, best.c.oblique);
      if (e.cost < best.cost) best = e;
    }
    for (const d of [-obStep, obStep]) {
      const ob = Math.min(Math.max(best.c.oblique + d, (grip.mode ? MODES[grip.mode].range : OBLIQUE_RANGE)[0] * 180 / Math.PI), (grip.mode ? MODES[grip.mode].range : OBLIQUE_RANGE)[1] * 180 / Math.PI);
      const e = evalC(best.c.gamma, best.c.sign, ob);
      if (e.cost < best.cost) best = e;
    }
    step /= 2;
    obStep /= 2;
  }
  return { ...joints, [`${k}Elbow`]: best.r.elbow, [`${k}Wrist`]: best.r.wrist, _grip: { sign: best.c.sign, side: best.c.side, oblique: best.c.oblique } };
}

/**
 * Orientamento della mano in presa ricavato dal polso effettivo (esatto e continuo): la rotazione attorno
 * all'arto che porta il polso del candidato di partenza su quello effettivo, per il verso con lo scarto minore.
 * Usato dal rig e dai controlli: l'orientamento e' lo stesso scelto dal solutore.
 * `wantSign` (+1/-1), se dato, impone il verso dell'arto scelto dal solutore: senza, il verso viene ricavato
 * di nuovo dai giunti e puo' risultare diverso da quello deciso in fase di compilazione (con la mano quasi
 * perpendicolare all'arto i due versi si equivalgono), facendo comparire "riprese" mai volute.
 */
export function gripHandFrame(joints, side, grip, body, palmSide = null, wantSign = null) {
  const b = bodyFor(body);
  const hh = halfHandOf(b, side);
  const W = joints[`${side}Wrist`];
  const s0 = gripSide(grip, joints[`${side}Shoulder`], palmSide);
  const rel = sub(W, grip.center);
  const relP = ortho(rel, grip.axis);
  let best = null;
  const range = obliqueRange(grip);
  const signs = gripSigns(grip).filter((s) => wantSign == null || s === wantSign);
  for (const sign of (signs.length ? signs : gripSigns(grip))) {
    // La componente del polso lungo l'arto fissa l'obliquita' (polso = contatto - aim * hh, con
    // aim . asse = sign * cos(obliquita')); la proiezione sul piano perpendicolare fissa la rotazione.
    const cosOb = Math.min(Math.max((-dot(rel, grip.axis) * sign) / hh, Math.cos(range[1])), Math.cos(range[0]));
    const ob = (Math.acos(cosOb) * 180) / Math.PI;
    const c0 = gripCandidate(grip, side, s0, 0, sign, hh, ob);
    const v0 = ortho(sub(c0.wrist, grip.center), grip.axis);
    const gamma = Math.atan2(dot(cross(v0, relP), grip.axis), dot(v0, relP));
    const c = gripCandidate(grip, side, s0, gamma, sign, hh, ob);
    const gap = len(sub(c.wrist, W));
    // Con la mano quasi perpendicolare all'arto i due versi portano il polso nello stesso punto:
    // decide l'avambraccio (la mano che il polso puo' davvero tenere).
    const fit = armCost(joints, side, joints[`${side}Shoulder`], joints[`${side}Elbow`], W, torsoFrame(joints), { aim: c.aim, palm: c.palm }).cost;
    const score = gap * 1000 + fit * 0.01;
    if (!best || score < best.score) best = { ...c, gap, score };
  }
  return best;
}

/**
 * Riferimento locale dell'arto afferrato: asse dell'arto e cerniera del gomito di quel braccio
 * (sempre definita: il gomito non e' mai del tutto teso). Serve a "portare" una presa insieme all'arto.
 */
export function limbFrame(ref, poses) {
  const g = resolveGrip(ref, poses);
  const j = poses?.[ref.actor]?.joints;
  if (!g || !j) return null;
  const k = ref.joint[0];
  const hinge = cross(sub(j[`${k}Elbow`], j[`${k}Shoulder`]), sub(j[`${k}Wrist`], j[`${k}Elbow`]));
  let n = norm(ortho(hinge, g.axis));
  if (len(n) < 0.5) n = norm(ortho([0, 1, 0], g.axis));
  return { grip: g, axis: g.axis, n, b: cross(g.axis, n) };
}

export const toLocal = (v, f) => [dot(v, f.axis), dot(v, f.n), dot(v, f.b)];
export const fromLocal = (v, f) => add(add(mul(f.axis, v[0]), mul(f.n, v[1])), mul(f.b, v[2]));

/**
 * Lato della presa tra due keyframe: il punto di contatto ruota attorno all'arto (riferimento locale
 * dell'arto) da `sideA` a `sideB`; se i lati sono quasi opposti si gira dalla parte di `outside`
 * (es. fuori dal corpo di chi viene afferrato), come una mano che scivola attorno al gomito.
 */
export function interpGripSide(sideA, limbA, sideB, limbB, limbN, u, outside = null) {
  // Lati non opposti: interpolazione nel mondo (la mano segue lo spazio, non l'arto che ruota),
  // riportata sulla superficie dell'arto attuale.
  if (dot(sideA, sideB) > -0.5) {
    const w = norm(add(mul(sideA, 1 - u), mul(sideB, u)));
    const o = ortho(w, limbN.axis);
    if (len(o) > 0.3) return norm(o);
  }
  const la = toLocal(sideA, limbA);
  const lb = toLocal(sideB, limbB);
  const aA = Math.atan2(la[2], la[1]);
  const aB = Math.atan2(lb[2], lb[1]);
  let d = Math.atan2(Math.sin(aB - aA), Math.cos(aB - aA));
  if (outside && Math.abs(d) > (120 * Math.PI) / 180) {
    const o = toLocal(outside, limbN);
    const alt = d - Math.sign(d) * 2 * Math.PI;
    const score = (dd) => Math.cos(aA + dd / 2) * o[1] + Math.sin(aA + dd / 2) * o[2];
    if (score(alt) > score(d)) d = alt;
  }
  const ang = aA + d * u;
  return norm(fromLocal([0, Math.cos(ang), Math.sin(ang)], limbN));
}

/**
 * Presa di un keyframe (orientamento della mano) riportata sull'arto nella posizione attuale:
 * { side, aim, palm, wrist } che seguono rigidamente l'arto afferrato.
 */
export function carryGrip(kfFrame, kfLimb, nowLimb, body, hand) {
  const b = bodyFor(body);
  const side = norm(fromLocal(toLocal(kfFrame.side, kfLimb), nowLimb));
  const aim = norm(fromLocal(toLocal(kfFrame.aim, kfLimb), nowLimb));
  const palm = norm(fromLocal(toLocal(kfFrame.palm, kfLimb), nowLimb));
  const g = nowLimb.grip;
  const contact = add(g.center, mul(side, g.radius + contactOffset(g)));
  return { side, aim, palm, wrist: sub(contact, mul(aim, halfHandOf(b, hand))) };
}

/** Distanza (m) tra il polso effettivo e quello che appoggia il palmo sull'arto (0 = appoggiato). */
export function gripGap(joints, side, grip, body, palmSide = null) {
  return gripHandFrame(joints, side, grip, body, palmSide).gap;
}
