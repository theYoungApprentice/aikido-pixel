// Costruttore di pose ad alto livello: da pochi parametri (bacino, piedi, ginocchia, polsi,
// busto) calcola i 18 giunti con IK a due ossa, sulle proporzioni del corpo dell'attore.
//
// Spec di un attore (coordinate mondo, metri, Y su; yaw 0 = guarda verso +Z):
// {
//   root: [x, z],             posizione a terra del bacino
//   yaw: 0,                   gradi, direzione del bacino
//   hip: 0.9,                 altezza del bacino
//   lean: [avanti, lato],     gradi di inclinazione del busto (lato positivo = verso sinistra)
//   pelvisTilt: [avanti, lato],  gradi di inclinazione del BACINO (opzionale). Senza, il bacino e'
//                             orizzontale e le due anche stanno alla stessa quota: va bene in piedi, non
//                             in una caduta, dove il bacino rotola e le anche finiscono una verso la testa
//                             e una verso i piedi. Misurato con il campo assente: anche a 21,8 cm l'una
//                             dall'altra e dislivello 0,0 cm in ogni posa, anche con il busto coricato a 90°.
//                             Il nome non e' `tilt` perche' in dof.js `trunk.tilt` e' gia' l'angolo del
//                             tronco: un termine per concetto. `lean` resta RELATIVO al bacino, quindi una
//                             spec senza questo campo compila esattamente come prima.
//   twist: 0,                 gradi di rotazione delle spalle rispetto al bacino (positivo = verso sinistra)
//   feet: { l: [x, z, lift?, yaw?], r: ... }   caviglie a terra (lift = sollevamento)
//   toe: { l: [dx, dy, dz], r: ... }           direzione caviglia -> punta (opzionale). Senza, il piede ha
//                             un grado di liberta' solo, l'imbardata di `feet`, e un dislivello verticale
//                             fisso: in piedi non si nota, con una gamba in aria il piede resta puntato
//                             dove guardava prima. Il limite della caviglia (`ankleDorsi` in limits.js) si
//                             controlla con `npm run audit:joints`, non in compilazione.
//   kneel: { l: [x, z, yaw?], r: ... }         ginocchio a terra in (x, z); il piede va dietro, in punta
//   knee: { l: [dx, dy, dz], r: ... }          direzione verso cui si piega il ginocchio (opzionale)
//   head: [dx, dy, dz],       direzione dal collo alla testa (opzionale: dove guarda). Senza, la testa
//                             prosegue il busto con la piccola inclinazione in avanti di riposo.
//   hands: { l: [x, y, z] | null, r: ... }     polsi (null = braccio rilassato)
//   elbow: { l: [x, y, z], r: ... }            direzione verso cui punta il gomito (opzionale)
//   hand: { l: <mano>, r: <mano> }             stato mano, vedi handposes.js; in piu':
//         on: [attore, giunto, lato?, peso?, modo?]   appoggia la mano sull'arto di un altro attore; il polso
//                                              viene calcolato in modo che il palmo appoggi sull'arto,
//                                              dal lato indicato (es. [0, 1, 0] = da sopra); peso = quanto
//                                              conta il lato; modo = 'edge' (di taglio, bordo del mignolo
//                                              sull'arto) | 'flat' (di palmo), entrambi lungo l'arto con le dita
//                                              verso il corpo; senza modo, presa di traverso (vedi grip.js)
// }

import { bodyFor, normalizePose } from './skeleton.js';
import { handSpec } from './handposes.js';
import { carryGrip, gripHandFrame, limbFrame, resolveGrip, solveGripArm, twoBoneIK } from './grip.js';
import { elbowSwivel, solveArm } from './arm.js';

export { twoBoneIK };

const DEG = Math.PI / 180;
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-9 ? mul(a, 1 / l) : [0, 1, 0];
};

const frame = (a) => ({ f: [Math.sin(a), 0, Math.cos(a)], l: [Math.cos(a), 0, -Math.sin(a)] });

/**
 * Ruota `v` di `ang` radianti attorno all'asse unitario `k` (Rodrigues). Serve per inclinare la terna del
 * bacino: `frame()` da' solo assi orizzontali, perche' finora il bacino girava e basta.
 */
const rotAround = (v, k, ang) => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const kv = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
  const kxv = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
  return [
    v[0] * c + kxv[0] * s + k[0] * kv * (1 - c),
    v[1] * c + kxv[1] * s + k[1] * kv * (1 - c),
    v[2] * c + kxv[2] * s + k[2] * kv * (1 - c),
  ];
};
const UP = [0, 1, 0];

/** Costruisce { joints, hands } da una spec. `body` = corpo o nome attore. */
export function buildActorPose(spec, body) {
  const b = bodyFor(spec.body ?? body);
  const L = b.boneLength;
  const N = b.neutral;
  const root = spec.root ?? [0, 0];
  const yaw = (spec.yaw ?? 0) * DEG;
  const hip = spec.hip ?? N.pelvis[1] - 0.03;
  const [leanF = 0, leanS = 0] = spec.lean ?? [0, 0];
  const [tiltF = 0, tiltS = 0] = spec.pelvisTilt ?? [0, 0];
  const twist = (spec.twist ?? 0) * DEG;
  const hipFrame = frame(yaw);
  const shFrame = frame(yaw + twist);

  // Terna del bacino. Senza `pelvisTilt` sono ESATTAMENTE i valori di prima (stessi oggetti, non ricalcoli):
  // una spec esistente deve compilare identica, e un giro in piu' di seno e coseno basterebbe a spostare
  // l'ultimo millimetro. Con il tilt, la verticale del bacino si inclina e tutto quello che era appeso alla
  // verticale del mondo (anche, busto, polo del ginocchio) la segue.
  const tilted = tiltF !== 0 || tiltS !== 0;
  let pUp = UP;
  let pF = hipFrame.f;
  let pL = hipFrame.l;
  let shF = shFrame.f;
  let shL = shFrame.l;
  if (tilted) {
    // Primo l'inclinazione avanti/indietro attorno all'asse laterale, poi quella di lato attorno all'asse
    // del corpo gia' inclinato: l'ordine conta, e questo e' lo stesso di `lean` (avanti, poi lato).
    pUp = rotAround(UP, hipFrame.l, tiltF * DEG);
    pF = rotAround(hipFrame.f, hipFrame.l, tiltF * DEG);
    if (tiltS) {
      // Segno: attorno a `f`, una rotazione positiva porta la verticale verso -l (destra). Qui si vuole che
      // `lato` positivo la porti verso sinistra, come in `lean`, quindi l'angolo va invertito.
      pUp = rotAround(pUp, pF, -tiltS * DEG);
      pL = rotAround(pL, pF, -tiltS * DEG);
    }
    shF = rotAround(pF, pUp, twist);
    shL = rotAround(pL, pUp, twist);
  }

  const pelvis = [root[0], hip, root[1]];
  const up = norm(add(add(mul(pUp, Math.cos(leanF * DEG) * Math.cos(leanS * DEG)), mul(shF, Math.sin(leanF * DEG))),
    mul(shL, Math.sin(leanS * DEG))));
  // Busto: offset di riposo (piccola curvatura) ruotati sull'asse inclinato.
  const spine = add(pelvis, mul(up, L.spine));
  const neck = add(spine, mul(up, L.neck));
  // Testa: senza indicazioni prosegue il busto, piegata in avanti quanto nella posa di riposo. Con
  // `head` guarda dove dice la spec (direzione nel mondo dal collo alla testa): e' l'unico modo per
  // avere una maniglia della testa che comandi qualcosa, perche' prima la sua direzione era scritta qui
  // e basta. L'assenza del campo da' esattamente la stessa posa di prima.
  const head = add(neck, mul(spec.head ? norm(spec.head) : norm(add(up, mul(shF, 0.25))), L.head));

  // Spalle: stessa posizione relativa al busto del corpo di riposo (avanti/alto/lato).
  const restSh = sub(N.lShoulder, N.spine);
  const shoulder = (s) => add(add(add(spine, mul(shL, restSh[0] * s)), mul(up, restSh[1])), mul(shF, restSh[2]));
  const lShoulder = shoulder(1);
  const rShoulder = shoulder(-1);

  const arm = (s, sh) => {
    const key = s > 0 ? 'l' : 'r';
    const target = spec.hands?.[key];
    const l1 = L[`${key}Elbow`];
    const l2 = L[`${key}Wrist`];
    if (target) return { target, hint: spec.elbow?.[key] ?? null, l1, l2 };
    // Braccio rilassato: pende per gravita' (non lungo l'asse del busto, che piegato in avanti lo manderebbe
    // dentro le cosce), appena in fuori e in avanti.
    const down = [0, -1, 0];
    const elbow = add(sh, add(add(mul(down, l1 * 0.99), mul(shL, 0.03 * s)), mul(shF, -0.01)));
    const wrist = add(elbow, add(mul(down, l2 * 0.99), mul(shF, 0.06)));
    return { elbow, wrist };
  };
  const lArm = arm(1, lShoulder);
  const rArm = arm(-1, rShoulder);

  const restHip = sub(N.lHip, N.pelvis);
  const hipJoint = (s) => add(add(pelvis, mul(pL, restHip[0] * s)), mul(pUp, restHip[1]));
  const leg = (s) => {
    const key = s > 0 ? 'l' : 'r';
    const hj = hipJoint(s);
    const l1 = L[`${key}Knee`];
    const l2 = L[`${key}Ankle`];
    const lt = L[`${key}Toe`];
    const kn = spec.kneel?.[key];
    if (kn) {
      // Ginocchio a terra; tibia appoggiata all'indietro; piede in punta (dita flesse).
      const fy = (kn[2] ?? (spec.yaw ?? 0)) * DEG;
      const fwd = [Math.sin(fy), 0, Math.cos(fy)];
      const knee = [kn[0], 0.06, kn[1]];
      const ankle = add(knee, add(mul(fwd, -l2 * 0.93), [0, 0.12, 0]));
      const toe = [ankle[0] - fwd[0] * 0.02, 0.02, ankle[2] - fwd[2] * 0.02];
      const toeDir = norm(sub(toe, ankle));
      return { hip: hj, knee: add(hj, mul(norm(sub(knee, hj)), l1)), ankle, toe: add(ankle, mul(toeDir, lt)) };
    }
    const f = spec.feet?.[key] ?? [hj[0], hj[2]];
    const lift = f[2] ?? 0;
    const fy = (f[3] ?? spec.yaw ?? 0) * DEG;
    const ankleY = N[`${key}Ankle`][1];
    const ankle = [f[0], ankleY + lift, f[1]];
    const pole = spec.knee?.[key] ?? add(mul(pF, 1), mul(pUp, 0.05));
    const knee = twoBoneIK(hj, ankle, pole, l1, l2);
    // Punta del piede. Senza `toe` la direzione e' quella di sempre: imbardata `fy` e un dislivello
    // VERTICALE FISSO, preso dalla posa di riposo. Vuol dire che il piede ha un grado di liberta' solo,
    // l'imbardata, e la sua pendenza non e' esprimibile: misurato su ushiro-ukemi, la direzione
    // caviglia->punta era identica in tutti e 9 i keyframe mentre la gamba si alzava fino a 45 gradi, e
    // la caviglia finiva a -59 gradi contro i -55 del massimo osservato (LEG_SOFT_LIMITS). In piedi non
    // si nota, con una gamba in aria si', ed e' il primo difetto che si vede in una caduta.
    // Con `toe` la direzione la dice la spec, come fa gia' `head` per la testa: assente, posa identica.
    const toeH = N[`${key}Toe`][1] - N[`${key}Ankle`][1];
    const horiz = Math.sqrt(Math.max(lt * lt - toeH * toeH, 0));
    const toe = spec.toe?.[key]
      ? add(ankle, mul(norm(spec.toe[key]), lt))
      : [ankle[0] + Math.sin(fy) * horiz, ankle[1] + toeH, ankle[2] + Math.cos(fy) * horiz];
    return { hip: hj, knee, ankle, toe };
  };
  const lLeg = leg(1);
  const rLeg = leg(-1);

  const raw = {
    pelvis, spine, neck, head,
    lShoulder, lElbow: lArm.elbow ?? lShoulder, lWrist: lArm.wrist ?? lShoulder,
    rShoulder, rElbow: rArm.elbow ?? rShoulder, rWrist: rArm.wrist ?? rShoulder,
    lHip: lLeg.hip, lKnee: lLeg.knee, lAnkle: lLeg.ankle, lToe: lLeg.toe,
    rHip: rLeg.hip, rKnee: rLeg.knee, rAnkle: rLeg.ankle, rToe: rLeg.toe,
  };
  // Braccia con il polso indicato: gomito scelto rispettando i limiti articolari (arm.js);
  // l'eventuale `elbow` della spec e' la direzione preferita, non un obbligo.
  for (const [key, a] of [['l', lArm], ['r', rArm]]) {
    if (!a.target) continue;
    const h = handSpec((spec.hand ?? {})[key]);
    const r = solveArm(raw, key, { wrist: a.target, lengths: [a.l1, a.l2], pole: a.hint, hand: h.palm ? { aim: null, palm: h.palm } : null });
    raw[`${key}Elbow`] = r.elbow;
    raw[`${key}Wrist`] = r.wrist;
  }
  return { joints: normalizePose(raw, b), hands: { l: outHand(spec, 'l'), r: outHand(spec, 'r') } };
}

const round = (joints) => {
  for (const j of Object.keys(joints)) joints[j] = joints[j].map((n) => Math.round(n * 1000) / 1000);
  return joints;
};

/** Stato mano per il JSON compilato: stringa se basta, altrimenti oggetto. */
function outHand(spec, side) {
  const h = handSpec((spec.hand ?? {})[side]);
  const out = { state: h.state };
  if (h.palm) out.palm = h.palm;
  if (h.fingers) out.fingers = h.fingers;
  if (h.on) out.grip = { actor: h.on[0], joint: h.on[1], ...(h.on[2] ? { side: h.on[2] } : {}), ...(h.on[4] ? { mode: h.on[4] } : {}) };
  else if (h.grip) out.grip = h.grip;
  return Object.keys(out).length === 1 ? out.state : out;
}

/** Prese da risolvere in una spec attore: solo quelle senza polso esplicito. */
function onGrips(spec) {
  const out = [];
  for (const side of ['l', 'r']) {
    const h = handSpec((spec.hand ?? {})[side]);
    if (h.on && !spec.hands?.[side]) out.push({ side, ref: { actor: h.on[0], joint: h.on[1], ...(h.on[4] ? { mode: h.on[4] } : {}) }, palmSide: h.on[2] ?? null, palmWeight: h.on[3] ?? 1 });
  }
  return out;
}

/**
 * Compila una "spec animazione" in un'animazione valida per lo schema.
 * Gli attori senza prese da risolvere vengono costruiti per primi; gli altri appoggiano le mani su di loro.
 */
export function compileAnimation(spec) {
  const out = { ...spec };
  out.schemaVersion = spec.schemaVersion ?? 1;
  out.keyframes = compileKeyframes(spec).keyframes;
  return out;
}

/**
 * Compila i keyframe da `from` in avanti (al massimo `count`), ripartendo dallo stato di continuita'
 * lasciato dal keyframe precedente (`state`). Restituisce { keyframes, states }, dove `states[k]` e' lo
 * stato DOPO `keyframes[k]`.
 *
 * Lo stato di continuita' e' cio' che lega un keyframe al precedente: per ogni presa, l'orientamento
 * della mano e la direzione del gomito scelti li', da cui il keyframe dopo riparte (senza, due keyframe
 * vicini possono scegliere soluzioni opposte e la mano gira di 180 gradi). Siccome dipende solo dal
 * passato, un keyframe si puo' ricompilare da solo: misurato sull'ikkyo, 0,17 s invece di 4,5 s per
 * tutte e 27 le pose. Serve all'editor manuale (src/editor/), che ricompila a ogni correzione.
 */
export function compileKeyframes(spec, { from = 0, count = Infinity, state = null } = {}) {
  // Prese coerenti nel tempo: ogni keyframe parte dalla presa del precedente (stesso verso della mano,
  // rotazione vicina), altrimenti due keyframe vicini possono scegliere soluzioni opposte e la mano
  // girerebbe di 180 gradi tra l'uno e l'altro.
  const prevRel = state ? structuredClone(state) : {};
  const keyframes = [];
  const states = [];
  const last = Math.min(spec.keyframes.length, from + count);
  for (let index = from; index < last; index++) {
    const kf = spec.keyframes[index];
    const compiled = { t: kf.t, label: kf.label };
    if (kf.note) compiled.note = kf.note;
    if (kf.minor) compiled.minor = true;
    const poses = {};
    const dependent = spec.actors.filter((a) => onGrips(kf[a]).length);
    for (const actor of spec.actors) poses[actor] = buildActorPose(kf[actor], actor);
    for (const actor of dependent) {
      let joints = poses[actor].joints;
      const gripSign = {};
      for (const g of onGrips(kf[actor])) {
        const grip = resolveGrip(g.ref, poses);
        if (!grip) throw new Error(`${spec.id} t=${kf.t}: presa non risolvibile ${g.ref.actor}.${g.ref.joint}`);
        const key = `${actor}.${g.side}:${g.ref.actor}.${g.ref.joint}`;
        // Continuita' con la presa del keyframe precedente, nello spazio: la mano di chi afferra cambia
        // orientamento con gradualita' (e' l'arto afferrato che ruota dentro la mano), non si rigira.
        const prev = prevRel[key];
        let ref = null;
        const limbNow = limbFrame(g.ref, poses);
        if (prev) ref = { side: prev.frame.side, aim: prev.frame.aim, weight: 0 };
        // Anche il gomito resta vicino a dove era nel keyframe precedente (se e' ancora fattibile).
        const prefDir = prev?.swivel ?? null;
        const solved = solveGripArm(joints, g.side, grip, actor, g.palmSide, { rel: prev?.rel ?? null, ref, prefDir, palmWeight: g.palmWeight });
        const rel = solved._grip;
        delete solved._grip;
        joints = solved;
        const fr = gripHandFrame(normalizePose(joints, actor), g.side, grip, actor, g.palmSide, rel.sign);
        prevRel[key] = { rel, frame: fr, limb: limbNow, swivel: elbowSwivel(joints, g.side) };
        // Verso dell'arto scelto qui: il player lo rilegge invece di ricavarlo di nuovo dai giunti, cosi'
        // non "riprende" la presa (mano che si apre e gira attorno all'arto) dove il solutore non lo voleva.
        gripSign[g.side] = rel.sign;
      }
      poses[actor] = { ...poses[actor], joints: normalizePose(joints, actor), gripSign };
    }
    for (const actor of spec.actors) {
      compiled[actor] = { ...poses[actor], joints: round(poses[actor].joints) };
      if (kf[actor].slide) compiled[actor].slide = kf[actor].slide;
    }
    compiled.contacts = kf.contacts ?? [];
    keyframes.push(compiled);
    states.push(structuredClone(prevRel));
  }
  return { keyframes, states };
}

/** Distanza tra il polso richiesto e quello ottenuto (portata del braccio). */
export function reachError(spec, pose, side) {
  const target = spec.hands?.[side];
  if (!target) return 0;
  const w = pose.joints[side === 'l' ? 'lWrist' : 'rWrist'];
  return len(sub(w, target));
}
