// Logica di riproduzione di un'animazione a keyframe. Nessuna dipendenza da Three.js,
// quindi testabile e riusabile (es. quiz, porting Godot).

import { JOINTS, bodyFor, lerp3, normalizePose } from '../rig/skeleton.js';
import { elbowSwivel, solveArm } from '../rig/arm.js';
import { handSpec, CONTACT_STATES } from '../rig/handposes.js';
import { GRIP_CONTACT, carryGrip, contactOffset, gripHandFrame, limbFrame, resolveGrip, solveGripArm, twoBoneIK } from '../rig/grip.js';

export const SPEEDS = [0.25, 0.5, 1, 2];

/** Easing smoothstep: partenza e arrivo morbidi tra due keyframe. */
export const smooth = (u) => u * u * (3 - 2 * u);

export function duration(anim) {
  return anim.keyframes[anim.keyframes.length - 1].t;
}

/**
 * Tempo "addolcito": l'easing si applica ai tratti tra keyframe MAGGIORI, non a ogni segmento.
 * I keyframe `minor` sono passaggi intermedi dentro un movimento (nell'ikkyo la rotazione del bacino ne ha
 * otto): con lo smoothstep per segmento il movimento si fermava e ripartiva a ognuno di essi, e la
 * rotazione del bacino, che e' una sola, risultava a scatti (misurato: velocita' fra 22 e 73 gradi/s con il
 * periodo dei keyframe). Qui il tempo viene addolcito una volta sola sul tratto, e dentro il tratto i
 * keyframe intermedi sono attraversati senza fermarsi.
 */
export function easedTime(anim, t) {
  const kfs = anim.keyframes;
  let lo = 0;
  let hi = kfs.length - 1;
  for (let i = 0; i < kfs.length; i++) {
    if (kfs[i].minor) continue;
    if (kfs[i].t <= t + 1e-9) lo = i;
    else { hi = i; break; }
  }
  const t0 = kfs[lo].t;
  const t1 = kfs[hi].t;
  if (!(t1 > t0)) return t;
  return t0 + smooth(Math.min(Math.max((t - t0) / (t1 - t0), 0), 1)) * (t1 - t0);
}

/** Indice del keyframe di partenza del segmento che contiene t (l'ultimo se t e' alla fine). */
export function segmentIndex(anim, t) {
  const kfs = anim.keyframes;
  if (t >= kfs[kfs.length - 1].t) return kfs.length - 1;
  let i = 0;
  while (i + 1 < kfs.length && kfs[i + 1].t <= t) i++;
  return i;
}

const STEP_MIN = 0.06; // spostamento orizzontale minimo (m) perche' un piede conti come "passo"
const STEP_HEIGHT = 0.1; // quota massima del piede in volo (m)

function horizontalDistance(p, q) {
  return Math.hypot(p[0] - q[0], p[2] - q[2]);
}

/**
 * La gamba rimessa in piedi dopo l'interpolazione lineare.
 *
 * Fra due keyframe i giunti si interpolano fra due POSIZIONI, poi `normalizePose` rimette le lunghezze
 * giuste. Quando un osso ruota, pero', la retta fra le due posizioni taglia l'arco: il vettore a meta'
 * strada e' piu' corto del vero, e riportarlo a lunghezza d'osso lo allunga in tutte le componenti,
 * compresa quella verticale. Risultato misurato nel perno del tenkan, a meta' segmento: l'anca sta ferma,
 * il ginocchio perde 1,5 cm, la caviglia eredita 1,6, la punta arriva a 2,6 e finisce 1,8 cm SOTTO il
 * tatami, mentre nei due keyframe sta 0,8 cm sopra. Succedeva in quasi tutte le animazioni, sempre a
 * u = 0,5, e sembravano pose sbagliate.
 *
 * Qui la gamba si ricostruisce come la costruisce il builder in un keyframe: la caviglia va dove la
 * porta l'interpolazione delle POSIZIONI (che fra due appoggi alla stessa quota non scende), il ginocchio
 * si risolve con l'IK a due ossa usando come direzione preferita il ginocchio interpolato, e la punta si
 * ricava dalla caviglia con la direzione RUOTATA invece che tagliata. E' lo stesso trattamento che le
 * braccia hanno gia' (vedi `solveArm` piu' sotto): la differenza e' che li' era stato fatto per i limiti
 * articolari, qui per il pavimento.
 *
 * Fuori portata la gamba resta tesa invece di allungarsi: la caviglia si mette a lunghezza d'osso dal
 * ginocchio verso il bersaglio, cioe' si comporta come nei keyframe (dove e' `normalizePose` a farlo).
 */
function relaxLeg(out, lerped, a, b, u, side, body) {
  // La correzione serve IN MEZZO al segmento e deve valere zero agli estremi, dove il fotogramma e' il
  // keyframe e la posa non deve cambiare di niente. Non e' una cautela generica: nei keyframe le coordinate
  // sono arrotondate al millimetro, e dove la gamba e' quasi tesa (nel tenshin il kf2 la tende al 99,88%)
  // ricostruire il ginocchio da anca e caviglia e' mal condizionato — tre decimi di millimetro sulla
  // distanza diventano 6-10 mm sul ginocchio. Misurato: senza questa dissolvenza lo scarto nei keyframe
  // arrivava a 10,7 mm, con la dissolvenza e' zero. La forma `4u(1-u)` e' la stessa dell'arco del passo.
  const w = 4 * u * (1 - u);
  if (w < 1e-9) return;
  const hip = out[`${side}Hip`];
  const l1 = body.boneLength[`${side}Knee`];
  const l2 = body.boneLength[`${side}Ankle`];
  const lt = body.boneLength[`${side}Toe`];
  const ankleTarget = lerped[`${side}Ankle`];
  const kneeHint = lerped[`${side}Knee`];
  const dirHA = norm3([ankleTarget[0] - hip[0], ankleTarget[1] - hip[1], ankleTarget[2] - hip[2]]);
  const off = ortho3([kneeHint[0] - hip[0], kneeHint[1] - hip[1], kneeHint[2] - hip[2]], dirHA);
  // Gamba tesa: il ginocchio sta sulla retta anca-caviglia e da che parte sporga non e' determinato;
  // l'IK a due ossa li' sceglie un piano a caso (`ortho(pole, dir)` degenera). Si tiene quello che c'e'.
  const kneeFix = Math.hypot(off[0], off[1], off[2]) > 0.01
    ? twoBoneIK(hip, ankleTarget, off, l1, l2)
    : out[`${side}Knee`];
  const toAnkleFix = norm3([ankleTarget[0] - kneeFix[0], ankleTarget[1] - kneeFix[1], ankleTarget[2] - kneeFix[2]]);
  // Il piede gira ATTORNO ALLA VERTICALE, quindi si interpola l'angolo di imbardata e si tiene la
  // componente verticale: e' la stessa formula con cui il builder costruisce la punta in un keyframe
  // (`toe = [ankle.x + sin(fy)*horiz, ankle.y + toeH, ankle.z + cos(fy)*horiz]`).
  // Lo slerp, che qui sarebbe la scelta ovvia, segue un cerchio massimo: fra due direzioni alla stessa
  // "latitudine" l'arco piega verso il polo, cioe' verso il basso, e lasciava la punta 0,2-0,3 cm sotto il
  // tatami invece dei suoi 0,8 sopra. Misurato: e' bastato questo a toglierli.
  const dirOf = (kf) => norm3([
    kf.joints[`${side}Toe`][0] - kf.joints[`${side}Ankle`][0],
    kf.joints[`${side}Toe`][1] - kf.joints[`${side}Ankle`][1],
    kf.joints[`${side}Toe`][2] - kf.joints[`${side}Ankle`][2],
  ]);
  const da = dirOf(a);
  const db = dirOf(b);
  const yawA = Math.atan2(da[0], da[2]);
  let delta = Math.atan2(db[0], db[2]) - yawA;
  delta = Math.atan2(Math.sin(delta), Math.cos(delta)); // la strada piu' corta, non il giro lungo
  const yaw = yawA + delta * u;
  const vy = da[1] + (db[1] - da[1]) * u;
  const horiz = Math.sqrt(Math.max(1 - vy * vy, 0));
  const dirToeFix = [Math.sin(yaw) * horiz, vy, Math.cos(yaw) * horiz];
  // Si fondono le DIREZIONI delle tre ossa, non le posizioni, e la catena si ricostruisce a lunghezza
  // esatta: fondere due posizioni valide darebbe ossa piu' corte del vero.
  const mix = (from, to) => norm3([
    from[0] + (to[0] - from[0]) * w,
    from[1] + (to[1] - from[1]) * w,
    from[2] + (to[2] - from[2]) * w,
  ]);
  const dirToe = mix(norm3([
    out[`${side}Toe`][0] - out[`${side}Ankle`][0],
    out[`${side}Toe`][1] - out[`${side}Ankle`][1],
    out[`${side}Toe`][2] - out[`${side}Ankle`][2],
  ]), dirToeFix);
  const dirKnee = mix(norm3([
    out[`${side}Knee`][0] - hip[0],
    out[`${side}Knee`][1] - hip[1],
    out[`${side}Knee`][2] - hip[2],
  ]), norm3([kneeFix[0] - hip[0], kneeFix[1] - hip[1], kneeFix[2] - hip[2]]));
  const knee = [hip[0] + dirKnee[0] * l1, hip[1] + dirKnee[1] * l1, hip[2] + dirKnee[2] * l1];
  const dirAnkle = mix(norm3([
    out[`${side}Ankle`][0] - out[`${side}Knee`][0],
    out[`${side}Ankle`][1] - out[`${side}Knee`][1],
    out[`${side}Ankle`][2] - out[`${side}Knee`][2],
  ]), toAnkleFix);
  const ankle = [knee[0] + dirAnkle[0] * l2, knee[1] + dirAnkle[1] * l2, knee[2] + dirAnkle[2] * l2];
  out[`${side}Knee`] = knee;
  out[`${side}Ankle`] = ankle;
  out[`${side}Toe`] = [ankle[0] + dirToe[0] * lt, ankle[1] + dirToe[1] * lt, ankle[2] + dirToe[2] * lt];
}

function interpActor(a, b, u, body) {
  const joints = {};
  for (const j of JOINTS) joints[j] = lerp3(a.joints[j], b.joints[j], u);
  // Passi: un piede che si sposta tra due keyframe si solleva ad arco (parabola), cosi'
  // si vede il movimento dei piedi invece di uno scivolamento sul tatami.
  // Piedi marcati `slide` (es. l'uscita, che e' una traslazione orizzontale): niente arco, scivolano a terra.
  const slide = new Set(b.slide ?? a.slide ?? []);
  for (const side of ['l', 'r']) {
    const d = horizontalDistance(a.joints[`${side}Ankle`], b.joints[`${side}Ankle`]);
    if (d > STEP_MIN && !slide.has(side)) {
      const h = Math.min(STEP_HEIGHT, 0.3 * d) * 4 * u * (1 - u);
      joints[`${side}Ankle`] = [joints[`${side}Ankle`][0], joints[`${side}Ankle`][1] + h, joints[`${side}Ankle`][2]];
      joints[`${side}Toe`] = [joints[`${side}Toe`][0], joints[`${side}Toe`][1] + h, joints[`${side}Toe`][2]];
      joints[`${side}Knee`] = [joints[`${side}Knee`][0], joints[`${side}Knee`][1] + h * 0.6, joints[`${side}Knee`][2]];
    }
  }
  // Le lunghezze delle ossa vanno rimesse a posto dopo l'interpolazione lineare.
  const norm = normalizePose(joints, body);
  // ...ma sulle gambe non basta: rimetterle a lunghezza lungo una direzione tagliata spinge il piede sotto
  // il tatami (vedi relaxLeg). Si ricostruiscono dalla caviglia, come fa il builder in un keyframe.
  const bb = bodyFor(body);
  for (const side of ['l', 'r']) relaxLeg(norm, joints, a, b, u, side, bb);
  // Mani: se una presa inizia o finisce nel segmento, la mano non "scatta" a meta': si avvicina
  // all'arto e si chiude per tutto il segmento (peso `blend` 0 -> 1 in presa, 1 -> 0 in rilascio).
  const hands = {};
  for (const side of ['l', 'r']) {
    const ha = a.hands?.[side] ?? 'open';
    const hb = b.hands?.[side] ?? 'open';
    const ga = isGrip(ha);
    const gb = isGrip(hb);
    if (ga && gb && sameGrip(ha, hb)) hands[side] = u < 0.5 ? ha : hb;
    else if (gb && !ga) hands[side] = { ...handSpec(hb), blend: u, from: ha };
    else if (ga && !gb) hands[side] = { ...handSpec(ha), blend: 1 - u, from: hb };
    else {
      // Mani libere: palmo e dita passano con continuita' da un keyframe all'altro.
      const sa = handSpec(ha);
      const sb = handSpec(hb);
      const differ = sa.state !== sb.state || JSON.stringify(sa.palm ?? null) !== JSON.stringify(sb.palm ?? null) || !!sa.fingers || !!sb.fingers;
      hands[side] = differ ? { ...(u < 0.5 ? sa : sb), mix: { from: sa, to: sb, w: u } } : (u < 0.5 ? ha : hb);
    }
  }
  return { joints: norm, hands };
}

/**
 * Swivel di riferimento del gomito: quello dell'interpolazione lineare dei giunti (nei keyframe coincide
 * con il keyframe); se il gomito interpolato cade sulla linea spalla-polso (swivel non definito, e' li'
 * che un gomito potrebbe ribaltarsi) si usa l'interpolazione degli swivel dei due keyframe.
 */
function swivelRef(J, ja, jb, side, u) {
  const S = J[`${side}Shoulder`];
  const W = J[`${side}Wrist`];
  const E = J[`${side}Elbow`];
  const d = [W[0] - S[0], W[1] - S[1], W[2] - S[2]];
  const dl = Math.hypot(...d) || 1;
  const e = [E[0] - S[0], E[1] - S[1], E[2] - S[2]];
  const along = (e[0] * d[0] + e[1] * d[1] + e[2] * d[2]) / dl;
  const off = Math.sqrt(Math.max(e[0] ** 2 + e[1] ** 2 + e[2] ** 2 - along * along, 0));
  const kf = nlerp(elbowSwivel(ja, side), elbowSwivel(jb, side), u);
  const w = smooth(Math.min(Math.max((off - 0.01) / 0.04, 0), 1));
  return w > 0 ? nlerp(kf, elbowSwivel(J, side), w) : kf;
}

/** Interpolazione sferica tra due versori (rotazione uniforme). */
function slerp3(p, q, u) {
  const d = Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  const th = Math.acos(d);
  if (th < 1e-4) return nlerp(p, q, u);
  const s0 = Math.sin((1 - u) * th) / Math.sin(th);
  const s1 = Math.sin(u * th) / Math.sin(th);
  return [p[0] * s0 + q[0] * s1, p[1] * s0 + q[1] * s1, p[2] * s0 + q[2] * s1];
}

function nlerp(p, q, u) {
  const v = lerp3(p, q, u);
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Orientamento della presa in un keyframe (ricavato dai suoi giunti), con cache. */
const kfFrameCache = new WeakMap();
function keyframeGripFrame(kf, actor, side) {
  let c = kfFrameCache.get(kf);
  if (!c) kfFrameCache.set(kf, (c = {}));
  const key = actor + side;
  if (!(key in c)) {
    const h = handSpec(kf[actor].hands?.[side]);
    const g = resolveGrip(h.grip, kf);
    // Orientamento della mano scelto dal RISOLUTORE, se il keyframe lo porta (`handFrame`): va usato invece
    // di ricavarlo di nuovo, per lo stesso motivo per cui si usa `gripSign` salvato. Il risolutore lavora
    // con la prono-supinazione come grado di liberta' vero, con il suo fondo corsa e i suoi limiti;
    // gripHandFrame invece ricostruisce l'orientamento dalla sola geometria della presa e non sa niente
    // dell'arco disponibile, per cui puo' chiedere al palmo rotazioni che un avambraccio non fa.
    const solved = kf[actor].handFrame?.[side];
    if (solved?.aim && solved?.palm) {
      c[key] = { ...(g ? { grip: g } : {}), aim: solved.aim, palm: solved.palm,
                 side: solved.side ?? null, sign: solved.sign ?? null, oblique: solved.oblique ?? 0 };
    } else {
      // Il verso dell'arto e' quello scelto dal solutore in compilazione (kf[actor].gripSign), non uno
      // ricavato di nuovo: altrimenti due keyframe consecutivi potevano risultare di verso opposto e il
      // segmento veniva trattato come una "ripresa" (la mano si apriva e girava attorno all'arto).
      c[key] = g ? gripHandFrame(kf[actor].joints, side, g, actor, h.grip.side ?? null, kf[actor].gripSign?.[side] ?? null) : null;
    }
  }
  return c[key];
}

/** Stessa presa tenuta nei due keyframe con lo stesso verso della mano: i dati per l'interpolazione. */
function heldFrames(a, b, actor, side, ref, out) {
  if (!isGrip(a[actor].hands?.[side]) || !isGrip(b[actor].hands?.[side])) return null;
  if (!sameGrip(a[actor].hands[side], b[actor].hands[side])) return null;
  const fa = keyframeGripFrame(a, actor, side);
  const fb = keyframeGripFrame(b, actor, side);
  if (!fa || !fb || fa.sign !== fb.sign) return null;
  const limbA = limbFrame(handSpec(a[actor].hands[side]).grip, a);
  const limbB = limbFrame(handSpec(b[actor].hands[side]).grip, b);
  const limbN = limbFrame(ref, out);
  if (!limbA || !limbB || !limbN) return null;
  return { fa, fb, limbA, limbB, limbN };
}

const dot3 = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const ortho3 = (v, ax) => { const d = dot3(v, ax); return [v[0] - ax[0] * d, v[1] - ax[1] * d, v[2] - ax[2] * d]; };
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** Se tra due keyframe la stessa presa cambia verso della mano lungo l'arto: i dati per la ripresa. */
function regripFrames(a, b, actor, side, ref, out) {
  if (!isGrip(a[actor].hands?.[side]) || !isGrip(b[actor].hands?.[side])) return null;
  const fa = keyframeGripFrame(a, actor, side);
  const fb = keyframeGripFrame(b, actor, side);
  if (!fa || !fb || fa.sign === fb.sign) return null;
  const limbA = limbFrame(handSpec(a[actor].hands[side]).grip, a);
  const limbB = limbFrame(handSpec(b[actor].hands[side]).grip, b);
  const limbN = limbFrame(ref, out);
  if (!limbA || !limbB || !limbN) return null;
  return { fa, fb, limbA, limbB, limbN };
}

function isGrip(h) {
  const s = handSpec(h);
  return CONTACT_STATES.has(s.state) && !!s.grip;
}

function sameGrip(x, y) {
  const a = handSpec(x).grip;
  const b = handSpec(y).grip;
  return a.actor === b.actor && a.joint === b.joint;
}

/**
 * Stato dell'animazione al tempo t (secondi).
 * Restituisce { <attore>: {joints, hands}, contacts, segment, u, keyframe }.
 * `keyframe` e' l'indice del keyframe piu' vicino (per le etichette).
 * `eased: false` toglie l'addolcimento del tempo: serve all'editor, che deve mostrare il keyframe che
 * si sta correggendo. Con l'addolcimento il tempo di un keyframe `minor` NON da' quel keyframe (l'easing
 * lavora sui tratti fra keyframe maggiori), quindi si correggerebbe una posa guardandone un'altra.
 */
export function sample(anim, t, { eased = true } = {}) {
  const kfs = anim.keyframes;
  const end = duration(anim);
  const clamped = Math.min(Math.max(t, 0), end);
  const tt = eased ? easedTime(anim, clamped) : clamped;
  const i = segmentIndex(anim, tt);
  const a = kfs[i];
  const b = kfs[Math.min(i + 1, kfs.length - 1)];
  const span = b.t - a.t;
  // Dentro il tratto l'avanzamento e' LINEARE: l'addolcimento e' gia' nel tempo (easedTime), applicarlo di
  // nuovo qui rimetterebbe un arresto a ogni keyframe intermedio.
  const u = span > 0 ? Math.min(Math.max((tt - a.t) / span, 0), 1) : 0;
  const out = { segment: i, u };
  for (const actor of anim.actors) out[actor] = interpActor(a[actor], b[actor], u, actor);
  // Prese: tra due keyframe le mani resterebbero "staccate" (interpolazione lineare dei giunti):
  // si riappoggia il palmo sull'arto afferrato. Prima chi non afferra, poi chi afferra.
  const grips = (actor) => ['l', 'r']
    .map((side) => ({ side, h: handSpec(out[actor].hands[side]) }))
    .filter(({ h }) => CONTACT_STATES.has(h.state) && h.grip);
  // Anche le braccia libere vengono riposizionate con i vincoli articolari: l'interpolazione lineare
  // dei giunti puo' far passare il gomito per pose impossibili (piega al contrario, gomito nel busto).
  const order = [...anim.actors].sort((x, y) => grips(x).length - grips(y).length);
  for (const actor of order) {
    let joints = out[actor].joints;
    const gripped = new Set();
    // Braccio gia' RISOLTO: i suoi giunti vengono da un risolutore che su OGNI fotogramma ha imposto i
    // limiti del polso, del gomito e della spalla insieme ai contatti, quindi non si ricalcolano. Senza
    // questo, solveArm/solveGripArm rifacevano il braccio da capo ignorando quei limiti: misurato sui
    // keyframe esatti (u = 0, nessuna interpolazione di mezzo), spostavano il gomito fino a 8,7 cm e il
    // polso fino a 14,5 cm. L'orientamento della mano arrivava al rig giusto ma montato su un avambraccio
    // diverso da quello per cui era stato calcolato, e la deviazione del polso usciva dai limiti fino a 49
    // gradi: e' questo che si vede come mani che girano senza rispettare le regole.
    // Fra due fotogrammi vicini resta l'interpolazione lineare dei giunti, che su una traccia densa (30 Hz)
    // sposta i punti di frazioni di millimetro, non per pose impossibili come fra due keyframe lontani.
    for (const side of ['l', 'r']) {
      const sa = a[actor].handFrame?.[side];
      const sb = b[actor].handFrame?.[side];
      if (!(sa?.aim && sa?.palm && sb?.aim && sb?.palm)) continue;
      const h = handSpec(out[actor].hands[side]);
      const frame = { aim: norm3(slerp3(sa.aim, sb.aim, u)), palm: norm3(slerp3(sa.palm, sb.palm, u)) };
      if (sa.side && sb.side) {
        frame.side = norm3(slerp3(sa.side, sb.side, u));
      } else if (CONTACT_STATES.has(h.state) && h.grip) {
        // Il versore `side` (dall'asse dell'arto afferrato verso la mano) serve alle dita; quando la
        // traccia non lo porta si ricava dal polso risolto, che e' un dato geometrico e non una scelta.
        const g = resolveGrip(h.grip, out);
        const w = joints[`${side}Wrist`];
        if (g) frame.side = norm3(ortho3([w[0] - g.center[0], w[1] - g.center[1], w[2] - g.center[2]], g.axis));
      }
      out[actor].hands[side] = { ...h, frame };
      gripped.add(side);
    }
    for (const { side, h } of grips(actor)) {
      const grip = resolveGrip(h.grip, out);
      if (!grip) continue;
      const free = joints;
      if (h.blend !== undefined && h.blend < 1) {
        // Presa che inizia/finisce: la mano va verso la presa del keyframe in cui esiste, portata
        // rigidamente insieme all'arto afferrato (niente ri-soluzione a ogni fotogramma, che sull'arto
        // ancora in movimento puo' cambiare soluzione di colpo). Il gomito resta continuo.
        const kfg = isGrip(b[actor].hands?.[side]) ? b : a;
        const fk = keyframeGripFrame(kfg, actor, side);
        const limbK = limbFrame(handSpec(kfg[actor].hands[side]).grip, kfg);
        const limbN = limbFrame(h.grip, out);
        if (fk && limbK && limbN) {
          const target = carryGrip(fk, limbK, limbN, actor, side);
          const w = h.blend;
          const body = bodyFor(actor);
          const r = solveArm(free, side, {
            wrist: lerp3(free[`${side}Wrist`], target.wrist, w),
            lengths: [body.boneLength[`${side}Elbow`], body.boneLength[`${side}Wrist`]],
            prefDir: swivelRef(free, a[actor].joints, b[actor].joints, side, u),
          });
          joints = { ...free, [`${side}Elbow`]: r.elbow, [`${side}Wrist`]: r.wrist };
          // Se i keyframe portano l'orientamento RISOLTO, si interpola quello invece di usare il frame
          // della presa trasportato rigidamente sull'arto: trasportandolo, il palmo segue la rotazione
          // dell'arto afferrato (il polso di uke) e non la propria, e nel segmento in cui la presa inizia
          // faceva un gradino. Misurato: 797 gradi/s fra 2,14 e 2,15, con il limite della regola a 360.
          const sa = a[actor].handFrame?.[side];
          const sb = b[actor].handFrame?.[side];
          const solvedFrame = sa?.palm && sb?.palm
            ? { aim: norm3(slerp3(sa.aim, sb.aim, u)), palm: norm3(slerp3(sa.palm, sb.palm, u)) }
            : { aim: target.aim, palm: target.palm };
          out[actor].hands[side] = { ...h, frame: solvedFrame };
        }
        gripped.add(side);
        continue;
      }
      // Ripresa: stessa presa nei due keyframe ma con la mano girata dall'altra parte lungo l'arto
      // (es. da sotto il gomito a sopra): una mano vera non ci arriva ruotando sul posto, lascia per un
      // istante e riprende. La mano si apre a meta' segmento e passa fuori dall'arto, con continuita'.
      const regrip = regripFrames(a, b, actor, side, h.grip, out);
      if (regrip) {
        const { fa, fb, limbA, limbB, limbN } = regrip;
        const ta = carryGrip(fa, limbA, limbN, actor, side);
        const tb = carryGrip(fb, limbB, limbN, actor, side);
        const k = smooth(u);
        const lift = Math.sin(Math.PI * u) * 0.07;
        const mid = nlerp(ta.side, tb.side, 0.5);
        const wrist = lerp3(ta.wrist, tb.wrist, k).map((v, i) => v + mid[i] * lift);
        const body = bodyFor(actor);
        // Il gomito ruota in modo uniforme dalla posizione del primo keyframe a quella del secondo.
        const r = solveArm(free, side, {
          wrist, lengths: [body.boneLength[`${side}Elbow`], body.boneLength[`${side}Wrist`]],
          prefDir: slerp3(elbowSwivel(a[actor].joints, side), elbowSwivel(b[actor].joints, side), k),
        });
        joints = { ...free, [`${side}Elbow`]: r.elbow, [`${side}Wrist`]: r.wrist };
        const w = Math.abs(1 - 2 * u); // 1 ai keyframe (presa), 0 a meta' (mano aperta)
        const fr = u < 0.5 ? ta : tb;
        out[actor].hands[side] = { ...h, blend: w, from: 'open', frame: { aim: fr.aim, palm: fr.palm } };
        gripped.add(side);
        continue;
      }
      // Presa tenuta: l'orientamento della mano viene interpolato nello spazio tra i due keyframe e
      // appoggiato sull'arto afferrato nella posizione attuale; il polso ne segue esattamente; il gomito
      // ruota in modo uniforme tra i due keyframe. Continuo per costruzione (niente salti tra soluzioni).
      const held = heldFrames(a, b, actor, side, h.grip, out);
      if (held) {
        const { fa, fb, limbA, limbB, limbN } = held;
        // Orientamento della mano interpolato nello spazio tra i due keyframe e appoggiato sull'arto attuale.
        void limbA; void limbB;
        const g = limbN.grip;
        const sideNow = norm3(ortho3(slerp3(fa.side, fb.side, u), g.axis));
        const aimNow = norm3(ortho3(slerp3(fa.aim, fb.aim, u), sideNow));
        const palmNow = norm3(slerp3(fa.palm, fb.palm, u));
        const body = bodyFor(actor);
        const hh = body.hand[side].wristToKnuckles * GRIP_CONTACT;
        const contact = g.center.map((c, i) => c + sideNow[i] * (g.radius + contactOffset(g)));
        const wrist = contact.map((c, i) => c - aimNow[i] * hh);
        const r = solveArm(free, side, {
          wrist, lengths: [body.boneLength[`${side}Elbow`], body.boneLength[`${side}Wrist`]],
          prefDir: slerp3(elbowSwivel(a[actor].joints, side), elbowSwivel(b[actor].joints, side), u),
        });
        joints = { ...free, [`${side}Elbow`]: r.elbow, [`${side}Wrist`]: r.wrist };
        out[actor].hands[side] = { ...h, frame: { aim: aimNow, palm: palmNow, side: sideNow } };
      } else {
        const sol = solveGripArm(joints, side, grip, actor, h.grip.side ?? null, { prevElbow: joints[`${side}Elbow`] });
        delete sol._grip;
        joints = sol;
      }
      gripped.add(side);
    }
    {
      // Anche nei keyframe (u = 0/1) si usa lo stesso solutore: cosi' prima e dopo un keyframe il braccio
      // e' calcolato allo stesso modo e non "scatta" al passaggio.
      const body = bodyFor(actor);
      for (const side of ['l', 'r']) {
        if (gripped.has(side)) continue;
        const h = handSpec(out[actor].hands[side]);
        // Il vincolo sul palmo vale solo se i due keyframe sono d'accordo, altrimenti comparirebbe
        // a meta' segmento facendo ruotare il braccio di colpo (il palmo viene mescolato dal rig).
        const samePalm = !h.mix || JSON.stringify(h.mix.from.palm ?? null) === JSON.stringify(h.mix.to.palm ?? null);
        const r = solveArm(joints, side, {
          wrist: joints[`${side}Wrist`], lengths: [body.boneLength[`${side}Elbow`], body.boneLength[`${side}Wrist`]],
          prefDir: swivelRef(joints, a[actor].joints, b[actor].joints, side, u),
          hand: h.palm && samePalm ? { aim: null, palm: h.palm } : null,
        });
        joints = { ...joints, [`${side}Elbow`]: r.elbow, [`${side}Wrist`]: r.wrist };
      }
    }
    out[actor].joints = normalizePose(joints, actor);
  }
  const nearest = u < 0.5 ? a : b;
  out.contacts = nearest.contacts ?? [];
  // Indice del keyframe maggiore piu' recente (i keyframe "minor" sono solo passaggi intermedi).
  let k = u < 0.5 ? i : Math.min(i + 1, kfs.length - 1);
  while (k > 0 && kfs[k].minor) k--;
  out.keyframe = k;
  return out;
}

/** Riproduttore con stato: play/pausa, velocita', loop, passo-passo. */
export class Player {
  constructor(anim) {
    this.speed = 1;
    this.loop = false;
    this.playing = false;
    this.time = 0;
    this.listeners = new Set();
    this.setAnimation(anim);
  }

  setAnimation(anim) {
    this.anim = anim;
    this.time = 0;
    this.playing = false;
    this.pinned = false;
    this.emit();
  }

  get duration() { return duration(this.anim); }

  onChange(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  emit() { for (const cb of this.listeners) cb(this); }

  play() {
    if (this.time >= this.duration) this.time = 0;
    this.playing = true;
    this.pinned = false;
    this.emit();
  }
  pause() { this.playing = false; this.emit(); }
  toggle() { this.playing ? this.pause() : this.play(); }

  setSpeed(s) { this.speed = s; this.emit(); }
  setLoop(on) { this.loop = on; this.emit(); }

  seek(t) {
    this.time = Math.min(Math.max(t, 0), this.duration);
    this.pinned = false;
    this.emit();
  }

  /**
   * Si ferma ESATTAMENTE su un keyframe: `sample` non addolcisce il tempo finche' si resta fermi li'.
   * Senza, fermandosi sul tempo di un keyframe `minor` si vedrebbe la posa addolcita del tratto e non
   * quella del keyframe, cioe' si correggerebbe una posa guardandone un'altra. Lo usa l'editor;
   * play, seek e il caricamento di un'altra animazione tolgono il fermo.
   */
  seekKeyframe(t) {
    this.playing = false;
    this.time = Math.min(Math.max(t, 0), this.duration);
    this.pinned = true;
    this.emit();
  }

  /** Avanza di dt secondi reali. Restituisce true se lo stato e' cambiato. */
  update(dt) {
    if (!this.playing) return false;
    this.pinned = false;
    this.time += dt * this.speed;
    if (this.time >= this.duration) {
      if (this.loop) this.time %= this.duration || 1;
      else { this.time = this.duration; this.playing = false; }
    }
    this.emit();
    return true;
  }

  /** Salta al keyframe successivo (+1) o precedente (-1) e mette in pausa. */
  step(direction) {
    this.playing = false;
    this.pinned = false;
    const kfs = this.anim.keyframes.filter((k) => !k.minor);
    const eps = 1e-6;
    if (direction > 0) {
      const next = kfs.find((k) => k.t > this.time + eps);
      this.time = next ? next.t : this.duration;
    } else {
      const prev = [...kfs].reverse().find((k) => k.t < this.time - eps);
      this.time = prev ? prev.t : 0;
    }
    this.emit();
  }

  sample() { return sample(this.anim, this.time, { eased: !this.pinned }); }
}
