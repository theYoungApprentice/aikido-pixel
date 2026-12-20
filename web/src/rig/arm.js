// Braccio con vincoli anatomici: gradi di liberta' e limiti di spalla, gomito, avambraccio e polso.
// Funzioni pure (niente Three.js): usate in authoring (compile), nell'interpolazione e dal rig.
//
// Catena e gradi di liberta':
//   spalla      3 gdl: direzione dell'omero (con limiti: niente omero dentro il busto o troppo dietro)
//               + rotazione dell'omero sul proprio asse ("twist", limitata)
//   gomito      1 gdl: cerniera, solo flessione 0..145 gradi (niente iperestensione, niente piega al contrario)
//   avambraccio 1 gdl: prono-supinazione (limitata)
//   polso       2 gdl: flessione/estensione e deviazione radiale/ulnare (limitate)
//
// Dati spalla e polso, il gomito sta su un cerchio (angolo di "swivel"): si sceglie il punto del cerchio
// che rispetta i limiti e resta piu' vicino alla posa naturale (o al gomito del fotogramma precedente).
//
// Rotazione dell'omero: riferimento = braccio in fuori orizzontale (T-pose) con il gomito che flette
// in avanti; il riferimento viene "trasportato" con la rotazione minima sulla direzione dell'omero.
//   twist 0 = l'avambraccio flette in avanti (braccio lungo il fianco: avambraccio avanti);
//   twist + = rotazione esterna (avambraccio verso l'esterno / verso l'alto);
//   twist - = rotazione interna (avambraccio verso la pancia / verso il basso).
//
// Compenetrazioni: braccio (meta' verso il gomito) e avambraccio non entrano nelle capsule del proprio corpo
// (busto, testa, gambe, l'altro braccio: collision.js).

import { bodyCapsules, segSegDist, TOLERANCE, BODY_RADII as BODY_R } from './collision.js';

const DEG = Math.PI / 180;
// Peso della compenetrazione (per cm^2), come per il busto in armCost. Piu' alto non serve: quando la posa
// richiesta non lascia spazio, il solutore storce polso e spalla e la compenetrazione resta (provato con 40).
const PEN_W = 6;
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
const angle = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(norm(a), norm(b)))));

/**
 * Limiti articolari del braccio (gradi). Stato di ogni valore rispetto alle fonti raccolte in
 * refs/spalla_braccio/ (medie di campioni, non limiti individuali: sono confronti, non validazioni):
 *  - elbowFlex[1] 145: coerente con la flessione attiva di Zwerus 2019 (medie 143-148); il passivo e' piu'
 *    ampio (147-153). elbowFlex[0] 8 NON e' anatomico: tiene definito il piano di flessione (vedi sotto).
 *  - pronation 180: arco totale dalla supinazione completa. E' il FONDO CORSA indicato dall'istruttore
 *    (regola 13 di refs/ikkyo_descrizioni.md): palmo parallelo al pavimento con il pollice all'interno, una
 *    posa che si raggiunge. Misurato su wristAngles, quella posa vale esattamente 180. Il valore sta dentro
 *    l'intervallo della fonte: somma dei passivi di Zwerus (pronazione 82-87 + supinazione 88-93 = 170-180,
 *    derivata da noi), sopra l'attivo (163-170). Era 175, cioe' il modello si fermava 5 gradi prima del
 *    palmo piatto che l'istruttore indica come raggiungibile.
 *  - wristFlex: flessione 70 al centro delle medie di Fan 2019 (62-80); estensione -60 al limite basso delle
 *    medie di Fan (60-76), sotto i passivi di Schiefer 2015 (76-86): piu' stretto dei dati. Provato -70: il
 *    risolutore delle prese sceglie allora un braccio peggiore a 4.7 s (audit da 5 a 8 problemi, salto di 57
 *    gradi e gomito nel busto), quindi resta -60 finche' non si risolve la presa lunga di tori sul polso.
 *  - wristDev: ulnare 35 e radiale 20 dentro le medie di Fan (28-45 / 15-26) e Schiefer (32-37 / 19-27).
 *  - humeralTwist e shoulderBack: NESSUNA fonte utilizzabile (pose e zero dell'omero non allineati
 *    al rig, refs/spalla_braccio/lacune.md). Restano stime nostre.
 * Le soglie delle gambe (limits.js) vengono da una fonte misurata (Roaas 1982).
 */
export const ARM_LIMITS = {
  elbowFlex: [8, 145], // un braccio vero non si blocca mai del tutto: il piano di flessione resta definito
  humeralTwist: [-95, 90], // STIMA, nessuna fonte
  pronation: [-5, 180], // 0 = palmo supinato (in avanti con il braccio lungo il fianco), 180 = prono
  wristFlex: [-60, 70], // estensione - / flessione + (verso il palmo)
  wristDev: [-35, 20], // deviazione ulnare - / radiale + (verso il pollice)
  shoulderBack: 40, // STIMA, nessuna fonte: omero al massimo 40 gradi dietro il piano frontale
};

/** Rotazione minima che porta il versore a su b, applicata a v. */
function swingApply(a, b, v) {
  const k = cross(a, b);
  const s = len(k);
  const c = dot(a, b);
  if (s < 1e-6) {
    if (c > 0) return v;
    // 180 gradi: asse qualsiasi perpendicolare ad a.
    let ax = norm(ortho([0, 1, 0], a));
    if (len(ax) < 0.5) ax = norm(ortho([1, 0, 0], a));
    return sub(mul(ax, 2 * dot(ax, v)), v);
  }
  const kn = mul(k, 1 / s);
  return add(add(mul(v, c), mul(cross(kn, v), s)), mul(kn, dot(kn, v) * (1 - c)));
}

/** Riferimento del busto da giunti: { lat (verso sinistra), up, fwd }. */
export function torsoFrame(J) {
  const lat = norm(sub(J.lShoulder, J.rShoulder));
  const up = norm(ortho(sub(J.neck, J.spine), lat));
  return { lat, up, fwd: cross(lat, up) };
}

/** Riferimenti trasportati sull'omero `u`: r = direzione di flessione a twist 0, e = verso twist +. */
function twistRefs(u, frame, side) {
  const out = side === 'l' ? frame.lat : mul(frame.lat, -1);
  // Un solo trasporto, dalla direzione base `b` (in fuori e un po' avanti): continuo ovunque tranne che
  // per l'omero rivolto verso -b (dentro il busto, verso la schiena dal lato opposto), irraggiungibile.
  // Riferimento in b: gomito che flette in avanti (twist 0), verso l'alto = twist positivo (esterno).
  const b = norm(add(out, mul(frame.fwd, 0.58)));
  const r0 = norm(ortho(frame.fwd, b));
  const e0 = norm(ortho(frame.up, b));
  return { r: norm(ortho(swingApply(b, u, r0), u)), e: norm(ortho(swingApply(b, u, e0), u)) };
}

const rawTwist = (u, d, frame, side) => {
  const { r, e } = twistRefs(u, frame, side);
  return Math.atan2(dot(d, e), dot(d, r)) / DEG;
};
const wrapDeg = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
/** Zero anatomico: braccio lungo il fianco con l'avambraccio che flette in avanti. */
const twistZero = (frame, side) => rawTwist(mul(frame.up, -1), frame.fwd, frame, side);

/** Twist dell'omero (gradi) per una direzione di flessione `d` (perpendicolare a u). */
export function humeralTwist(u, d, frame, side) {
  return wrapDeg(rawTwist(u, d, frame, side) - twistZero(frame, side));
}

/** Direzione di flessione per un dato twist (gradi). */
export function bendDirForTwist(u, twist, frame, side) {
  const { r, e } = twistRefs(u, frame, side);
  const a = (twist + twistZero(frame, side)) * DEG;
  return norm(add(mul(r, Math.cos(a)), mul(e, Math.sin(a))));
}

/**
 * Angoli dell'avambraccio e del polso per una mano con direzione `aim` e normale del palmo `palm`
 * (uscente), dato l'avambraccio `fore` e l'asse della cerniera del gomito `hinge` = cross(omero, dir. flessione).
 */
export function wristAngles(fore, hinge, aim, palm, side) {
  const F = norm(fore);
  const sup = norm(cross(hinge, F)); // palmo in supinazione
  // Si "raddrizza" il polso (rotazione minima aim -> F) e si misura la rotazione del palmo attorno a F.
  const pu = norm(ortho(swingApply(norm(aim), F, palm), F));
  const phi = Math.atan2(dot(cross(sup, pu), F), dot(sup, pu)) / DEG;
  const pronation = side === 'r' ? -phi : phi;
  const thumb = side === 'r' ? cross(F, pu) : cross(pu, F);
  const flex = Math.atan2(dot(aim, pu), dot(aim, F)) / DEG;
  const dev = Math.atan2(dot(aim, thumb), dot(aim, F)) / DEG;
  return { pronation, flex, dev };
}

const over = (v, [lo, hi]) => (v < lo ? lo - v : v > hi ? v - hi : 0);

/** Distanza (m) di un punto dentro il busto (ellisse sul piano orizzontale del busto), 0 se fuori. */
function torsoPenetration(p, J, frame) {
  const base = J.pelvis;
  const top = J.neck;
  const axis = norm(sub(top, base));
  const h = dot(sub(p, base), axis);
  if (h < -0.05 || h > len(sub(top, base)) + 0.02) return 0;
  const c = add(base, mul(axis, h));
  const rel = sub(p, c);
  const x = dot(rel, frame.lat) / 0.16;
  const z = dot(rel, frame.fwd) / 0.11;
  const rr = Math.hypot(x, z);
  return rr < 1 ? (1 - rr) * 0.11 : 0;
}

/**
 * Costo anatomico di una configurazione del braccio (0 = tutto nei limiti).
 * `hand` = { aim, palm } opzionale (orientamento richiesto della mano).
 * Restituisce { cost, twist, flex, wrist } .
 */
export function armCost(J, side, S, E, W, frame, hand = null, bend = null) {
  const L = ARM_LIMITS;
  const u = norm(sub(E, S));
  const fore = norm(sub(W, E));
  const flex = angle(u, fore) / DEG;
  let d = norm(ortho(fore, u));
  if (flex < 3 || len(d) < 1e-6) d = bend ?? [0, 0, 0]; // braccio teso: piano di flessione non definito
  let cost = 0;
  const ex = { elbowFlex: over(flex, L.elbowFlex) };
  cost += ex.elbowFlex ** 2 * 4;
  let twist = 0;
  if (len(d) > 0.5) {
    twist = humeralTwist(u, d, frame, side);
    ex.humeralTwist = over(twist, L.humeralTwist);
    cost += ex.humeralTwist ** 2 * 4;
  }
  // Omero troppo dietro il piano frontale.
  const back = Math.asin(Math.max(-1, Math.min(1, -dot(u, frame.fwd)))) / DEG;
  ex.shoulderBack = over(back, [-90, L.shoulderBack]);
  cost += ex.shoulderBack ** 2 * 2;
  // Gomito e avambraccio fuori dal busto.
  for (const p of [E, add(E, mul(sub(W, E), 0.5)), W]) cost += (torsoPenetration(p, J, frame) * 100) ** 2 * 6;
  let wrist = null;
  if (hand && len(d) > 0.5) {
    const hinge = norm(cross(u, d));
    // Mano libera (solo palmo indicato): polso neutro, la mano prosegue l'avambraccio.
    wrist = wristAngles(fore, hinge, hand.aim ?? fore, hand.palm, side);
    // La prono-supinazione gira: -180 e +180 sono la stessa posa. Senza riportarla nell'intervallo utile,
    // una mano a 180 risultava fuori di 175 gradi invece che di 5.
    const pron = wrist.pronation < -90 ? wrist.pronation + 360 : wrist.pronation;
    ex.pronation = over(pron, L.pronation);
    ex.wristFlex = over(wrist.flex, L.wristFlex);
    ex.wristDev = over(wrist.dev, L.wristDev);
    cost += (ex.pronation ** 2 + ex.wristFlex ** 2 + ex.wristDev ** 2) * 4;
    // Preferenza leggera per il polso neutro e la prono-supinazione a meta' corsa.
    cost += (wrist.flex ** 2 + wrist.dev ** 2) * 0.02 + ((wrist.pronation - 85) / 3) ** 2 * 0.02;
  }
  // Quanti gradi fuori dai limiti, nel peggiore dei giunti: serve a SCARTARE le pose impossibili invece di
  // penalizzarle soltanto (con il solo costo, il solutore preferiva il contatto del palmo a un polso nei limiti
  // e produceva flessioni di 102 gradi su un massimo di 70).
  const exceed = Math.max(0, ...Object.values(ex));
  return { cost, twist, flex, wrist, exceed, exceedBy: ex };
}

/**
 * Piano di flessione per un braccio (quasi) teso, dove la cerniera non e' definita dai giunti:
 * il twist dell'omero nei limiti che lascia la prono-supinazione piu' comoda per il palmo richiesto.
 */
export function straightArmBend(J, side, palm = null) {
  const frame = torsoFrame(J);
  const S = J[`${side}Shoulder`];
  const E = J[`${side}Elbow`];
  const W = J[`${side}Wrist`];
  const u = norm(sub(E, S));
  const fore = norm(sub(W, E));
  let best = null;
  for (let tw = ARM_LIMITS.humeralTwist[0]; tw <= ARM_LIMITS.humeralTwist[1]; tw += 5) {
    const d = bendDirForTwist(u, tw, frame, side);
    let c = (tw / 40) ** 2 * 0.1;
    if (palm) {
      const w = wristAngles(fore, norm(cross(u, d)), fore, palm, side);
      c += over(w.pronation, ARM_LIMITS.pronation) ** 2 + ((w.pronation - 85) / 10) ** 2;
    }
    if (!best || c < best.c) best = { c, d };
  }
  return best.d;
}

/** Direzione naturale del gomito (dalla linea spalla-polso): in basso, un po' in fuori e indietro. */
export function naturalPole(frame, side) {
  const out = side === 'l' ? frame.lat : mul(frame.lat, -1);
  return norm(add(add(mul(frame.up, -1), mul(out, 0.35)), mul(frame.fwd, -0.25)));
}

/**
 * Risolve il braccio `side` con i vincoli: gomito sul cerchio di swivel che minimizza il costo anatomico.
 * opts: { wrist, hand?: {aim, palm}, pole?: direzione preferita del gomito, prevElbow?: continuita',
 *         lengths: [l1, l2] }
 * Restituisce { elbow, wrist, cost, twist, flex, bend }.
 */
export function solveArm(J, side, opts) {
  const frame = torsoFrame(J);
  const S = J[`${side}Shoulder`];
  const [l1, l2] = opts.lengths;
  const target = opts.wrist;
  const toT = sub(target, S);
  const d0 = len(toT);
  const dir = d0 > 1e-6 ? mul(toT, 1 / d0) : [0, -1, 0];
  const pole = norm(opts.pole ?? naturalPole(frame, side));
  // Portata massima con il gomito almeno a elbowFlex[0]: oltre, il braccio si allunga verso il bersaglio
  // senza bloccarsi teso (il polso resta un poco corto).
  const fmin = ARM_LIMITS.elbowFlex[0] * DEG;
  const reachMax = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(fmin));
  const d = Math.min(Math.max(d0, Math.abs(l1 - l2) * 1.001 + 1e-6), reachMax);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(l1 * l1 - a * a, 0));
  const C = add(S, mul(dir, a));
  let e1 = norm(ortho(pole, dir));
  if (len(e1) < 0.5) e1 = norm(ortho([0, -1, 0], dir));
  if (len(e1) < 0.5) e1 = norm(ortho([0, 0, 1], dir));
  const e2 = cross(dir, e1);
  const W = add(S, mul(dir, d));
  const prefDir = opts.prefDir ? norm(ortho(opts.prefDir, dir)) : null;
  const scale = 1 / (l1 * l1);
  // Capsule del proprio corpo da non attraversare (non il braccio stesso). L'altro attore no: provato, nelle
  // pose in cui la compenetrazione non si evita con il gomito il solutore ribaltava il braccio (salti di 148°).
  const solids = bodyCapsules(J).filter((c) => !(c.side === side && (c.part === 'upperArm' || c.part === 'forearm' || c.part === 'hand')));
  const { upperArm: rU, forearm: rF } = BODY_R;
  const mid = (a, b) => add(a, mul(sub(b, a), 0.5));
  const collide = (E) => {
    let c = 0;
    for (const o of solids) {
      const dU = rU + o.r - segSegDist(mid(S, E), E, o.a, o.b) - TOLERANCE / 2;
      const dF = rF + o.r - segSegDist(E, W, o.a, o.b) - TOLERANCE / 2;
      if (dU > 0) c += (dU * 100) ** 2 * PEN_W;
      if (dF > 0) c += (dF * 100) ** 2 * PEN_W;
    }
    return c;
  };
  const evalPsi = (psi) => {
    const off = add(mul(e1, Math.cos(psi)), mul(e2, Math.sin(psi)));
    const E = add(C, mul(off, h));
    const r = armCost(J, side, S, E, W, frame, opts.hand ?? null);
    const pen = collide(E);
    // Preferenze: posa naturale (o polo indicato) e continuita' (swivel di riferimento o gomito precedente).
    let c = r.cost + pen + (1 - dot(off, e1)) * 3;
    if (prefDir && len(prefDir) > 0.5) {
      const cosA = dot(off, prefDir);
      c += (1 - cosA) * 300;
      // Il gomito non si RIBALTA attorno all'asse del braccio fra due fotogrammi: con il braccio ripiegato ha
      // molta liberta' di ruotarci attorno e il costo di continuita' non bastava (misurato: la punta del gomito
      // di uke saltava da 1,07 a 1,35 m in 0,09 s, con l'omero che girava di 56 gradi). Oltre 40 gradi dalla
      // posizione precedente la soluzione viene scartata, a meno che non ce ne siano altre.
      if (cosA < Math.cos(40 * DEG)) c += 1e4 + (1 - cosA) * 1e3;
    }
    else if (opts.prevElbow) c += len(sub(E, opts.prevElbow)) ** 2 * scale * 60;
    return { ...r, cost: c, pen, E };
  };
  let best = null;
  for (let k = 0; k < 36; k++) {
    const r = evalPsi((k / 36) * 2 * Math.PI);
    if (!best || r.cost < best.cost) best = { ...r, psi: (k / 36) * 2 * Math.PI };
  }
  // Raffinamento locale.
  let step = (2 * Math.PI) / 36 / 2;
  for (let it = 0; it < 6; it++) {
    for (const s of [-step, step]) {
      const r = evalPsi(best.psi + s);
      if (r.cost < best.cost) best = { ...r, psi: best.psi + s };
    }
    step /= 2;
  }
  return { elbow: best.E, wrist: W, cost: best.cost, pen: best.pen, twist: best.twist, flex: best.flex, wristAngles: best.wrist, exceed: best.exceed ?? 0 };
}

/** Direzione dello swivel del gomito: dalla linea spalla-polso verso il gomito (versore). */
export function elbowSwivel(J, side) {
  const S = J[`${side}Shoulder`];
  const dir = norm(sub(J[`${side}Wrist`], S));
  return norm(ortho(sub(J[`${side}Elbow`], S), dir));
}
