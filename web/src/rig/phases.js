// Fasi di una tecnica: livello semantico sopra i keyframe, con regole verificabili.
//
// Una fase e' un intervallo di tempo (che inizia e finisce su due keyframe) con un'intenzione e,
// se serve, vincoli che il movimento compilato deve rispettare. Serve a trasformare le indicazioni
// dell'istruttore ("prima il taglio, poi l'irimi", "il piede destro ruota senza avanzare",
// "il gomito ruota") in controlli, invece di lasciarle in un commento.
//
// "phases": [ {
//   "id": "taglio", "actors": ["tori", "uke"], "time": [2.61, 3.13],
//   "intent": "il braccio di uke scende al fianco di tori, a piedi fermi",
//   "evidence": { "level": "source_explicit", "note": "indicazione dell'istruttore" },  // vedi EVIDENCE_LEVELS
//   "after": ["salita"],                 // fasi che devono essere finite prima
//   // vincoli verificati sul movimento compilato (tutti facoltativi):
//   // contatto fra due corpi: CHI tocca COSA, in che STATO, e a che distanza. Un'unica dichiarazione per
//   // coppia e per fase (vedi "Stati di contatto" sotto).
//   "contact":    [ { "a": "tori.rWrist", "b": "uke.rWrist", "state": "engaged", "by": "uke.r", "grip": true, "min": 0.05, "max": 0.13 } ],
//   "elbowBend":  [ { "actor": "tori", "limb": "r", "minDeg": 65, "maxDeg": 85 } ],   // "braccio di gesso": la piega del gomito resta in [minDeg, maxDeg] (0 = teso; minDeg facoltativo)
//   "elbowBelow": [ { "actor": "tori", "limb": "r", "minDrop": 0.10 } ],               // il gomito resta VERSO IL BASSO: almeno minDrop metri sotto la spalla (default 0,10)
//   "planted":    [ "tori.r" ],           // il piede non trasla (ruotare e' lecito)
//   "pelvisShift":[ { "actor": "tori", "min": 0.3 } ],   // spostamento orizzontale del bacino (m), inizio -> fine
//   "footTurn":   [ { "actor": "tori", "foot": "r", "minDeg": 35 } ],   // rotazione del piede nel mondo, inizio -> fine
//   "limbRoll":   [ { "actor": "uke", "limb": "r", "minDeg": 120 } ],   // rotazione del braccio attorno al proprio asse
//   "wristLimits":[ { "actor": "tori", "limb": "r", "tol": 15 } ],  // prono-supinazione, flessione e deviazione del
//                                         // POLSO nei limiti di arm.js, misurate dall'orientamento della mano
//   "handTwistRate": [ { "actor": "tori", "limb": "r", "maxDegPerSec": 360 } ],  // quanto in fretta il palmo puo'
//                                         // girare attorno all'asse dell'avambraccio (prono-supinazione)
//   "legRotation":[ { "actor": "tori", "leg": "r", "maxRateDeg": 200 } ],  // rotazione assiale della gamba nei
//                                         // massimi osservati (limits.js) e, se dato, non piu' veloce di tanto
//   "turnRate":   [ { "actor": "tori", "min": 15, "max": 90 } ],   // rotazione del bacino in gradi/s: un minimo
//                                         // impedisce che si fermi e riparta a ogni keyframe ("scatti")
//   "jointSpeed": [ { "actor": "tori", "joint": "lWrist", "max": 2.5 } ],  // velocita' massima di un giunto (m/s)
//   "contact":    [ { "a": "tori.rWrist", "b": "uke.rWrist", "state": "released", "by": "uke.r", "min": 0.05, "max": 0.13 } ],
//                                         // (vedi sopra: una sola voce per coppia e per fase)
//   "withinShoulders": [ { "actor": "tori", "side": "r", "margin": 0.05 } ],  // il polso non esce lateralmente dalla
//                                         // sagoma tra le spalle (meta' larghezza delle spalle + margine, in metri):
//                                         // per portare la mano a destra ruota il bacino, non esce il braccio
//   "noPenetration": true                // nessuna compenetrazione tra parti del corpo (capsule, collision.js) oltre
//                                         // la tolleranza (true = 2 cm, oppure un numero in metri), campionata ogni 0,02 s
// } ]
//
// Regole valide per tutta l'animazione, con o senza fasi: nessuna presa reciproca (due mani che si
// afferrano a vicenda nello stesso keyframe) e, se l'animazione ha `invariants.noGrip` (es. ["tori.r"]),
// quella mano non afferra mai: nessun keyframe in cui ha una presa con le dita che avvolgono.
//
// Per i tempi: i confini di ogni fase coincidono con keyframe (cosi' "dentro la fase" non e' ambiguo);
// un vincolo sui keyframe vale su quelli con inizio < t <= fine (il keyframe di inizio e' la fine della fase prima).
//
// ---------------------------------------------------------------------------------------------------
// Stati di contatto
//
// Un contatto non e' solo una distanza: ha uno stato, e lo stato cambia nel tempo. Che uke molli la presa
// quando la mano di tori si mette di taglio (regola 14 dell'istruttore) prima era IMPLICITO nei keyframe -
// si vedeva solo guardando lo stato della mano posa per posa - e quindi non era verificato da niente. Il
// vocabolario viene dalla specifica UISP (`approaching`, `engaged`, `sliding`, `released`,
// `ground_contact`); qui ogni stato e' un controllo.
//
//   approaching   i due giunti si avvicinano e la presa non c'e' ancora: la distanza a fine fase e' minore
//                 che a inizio fase, e nei keyframe interni `by` non tiene ancora (la fase si CHIUDE sul
//                 contatto, quindi il keyframe di chiusura puo' gia' averlo).
//   engaged       contatto mantenuto: la distanza resta in [min, max] per tutta la fase e, se c'e' `by`,
//                 quella mano tocca in ogni keyframe l'estremo che non e' il suo polso. Con `grip: true` le
//                 dita avvolgono (presa vera); con `mode: edge|flat` la mano e' APPOGGIATA senza afferrare
//                 (edge = di taglio, bordo del mignolo; flat = di palmo, vedi grip.js); senza nessuno dei
//                 due basta che il contatto ci sia. Senza `by` si misura solo la distanza: e' il musubi fra
//                 i polsi, che non dipende da chi tiene chi. E' lo stato per difetto.
//   released      `by` NON tiene piu' in nessun keyframe della fase. La distanza, se dichiarata, vale
//                 lo stesso: mollare la presa non vuol dire staccarsi (in ikkyo i polsi restano uniti).
//   sliding       riconosciuto ma NON verificabile oggi: il punto di appoggio e' un giunto con un nome, non
//                 una posizione che scorre lungo l'arto. Dichiararlo e' un errore, non un controllo muto.
//   ground_contact  il giunto `a` resta a terra: altezza non oltre `max` (default 5 cm). Senza `b`.
//
// Una fase dichiara una voce per ogni contatto che le interessa. Due voci sulla stessa coppia sono normali
// quando le mani in gioco sono due: nel taglio uke ha mollato (`released`, by uke.r) e insieme la destra di
// tori appoggia di taglio sullo stesso polso (`engaged`, by tori.r, mode edge).

import { JOINTS } from './skeleton.js';
import { handSpec, WRAP_STATES } from './handposes.js';
import { ARM_LIMITS, armCost, torsoFrame, wristAngles } from './arm.js';
import { handOrientation } from './handorient.js';
import { LEG_LABELS, LEG_SOFT_LIMITS, legAngles } from './limits.js';
import { JOINT_TOLERANCE } from './grip.js';
import { CONTACT_MODES } from './grip.js';
import { framePenetrations, TOLERANCE } from './collision.js';
import { sample } from '../anim/player.js';

/**
 * Livello di evidenza di una fase: da dove viene quello che la fase dichiara. Il vocabolario viene dalla
 * specifica UISP, con i nomi adattati al progetto (non abbiamo un manuale unico: abbiamo l'istruttore, dei
 * testi e un video di kihon del dojo).
 *
 *   source_explicit   una fonte lo dice esplicitamente: istruttore o testo, citato in `note`
 *   source_derived    astrazione prudente da un principio di una fonte (il principio e' suo, i numeri no)
 *   video_observed    misurato sul video di kihon del dojo
 *   authored_demo     inventato per far stare in piedi la scena: nessuna fonte, e va detto
 *   needs_reference   dichiarato ma non ancora ricostruibile: manca la fonte per una cinematica fedele
 *
 * Prima erano tre (`observed | inferred | authored`) con una `evidence` in testo libero, e i due livelli che
 * servono di piu' non c'erano: "questo me lo sono inventato" e "questo non so ancora ricostruirlo".
 */
export const EVIDENCE_LEVELS = ['source_explicit', 'source_derived', 'video_observed', 'authored_demo', 'needs_reference'];
/** Stati di un contatto (vocabolario della specifica UISP). `sliding` non e' ancora verificabile: vedi sopra. */
export const CONTACT_STATES = ['approaching', 'engaged', 'sliding', 'released', 'ground_contact'];
const GROUND_MAX = 0.05; // m: oltre questo un giunto non e' piu' "a terra"
const FLOOR_TOL = 0.01; // m: sotto questo un giunto e' dentro il tatami, non sopra
const PHASE_KEYS = ['id', 'actors', 'time', 'intent', 'evidence', 'after', 'elbowBend', 'elbowBelow', 'planted', 'pelvisShift', 'footTurn', 'limbRoll', 'contact', 'withinShoulders', 'jointAbove', 'jointLimits', 'wristLimits', 'handTwistRate', 'legRotation', 'turnRate', 'jointSpeed', 'noPenetration'];
const EPS = 1e-6;
const PLANT_TOL = 0.03; // m: oltre, il piede "scivola"
const SAMPLE_STEP = 0.05; // s
const PEN_STEP = 0.02; // s: le compenetrazioni durano poco, campionamento piu' fitto
const RATE_STEP = 0.02; // s: passo per le velocita' (uno scatto dura meno di un decimo di secondo)
/**
 * Scarto ammesso fra la misura del polso fatta qui (dall'orientamento della mano nella posa) e quella
 * dell'audit sulle ossa del rig: misurato 13 gradi sul caso peggiore dell'ikkyo (la spalla del rig si
 * scosta di qualche centimetro dal giunto per clavicola e vertebre, e l'avambraccio si prende meta' della
 * prono-supinazione). Oltre questo margine la differenza non e' piu' spiegabile con la misura.
 */
export const WRIST_TOLERANCE = 15;

const isNum = (n) => Number.isFinite(n);
const isStr = (s) => typeof s === 'string' && s.length > 0;
const isFoot = (s) => s === 'l' || s === 'r';

function parseRef(ref, actors) {
  if (!isStr(ref)) return null;
  const [actor, joint, extra] = ref.split('.');
  if (extra !== undefined || !actors.includes(actor) || !JOINTS.includes(joint)) return null;
  return { actor, joint };
}

/** 'uke.r' -> { actor: 'uke', side: 'r' }: la MANO che tiene, non il giunto che viene tenuto. */
function parseHand(ref, actors) {
  if (!isStr(ref)) return null;
  const [actor, side, extra] = ref.split('.');
  if (extra !== undefined || !actors.includes(actor) || !isFoot(side)) return null;
  return { actor, side };
}

/**
 * Il giunto tenuto da `by` in una voce di `contact`: l'estremo che NON e' il polso di quella mano.
 * null se nessuno dei due lo e' (la voce non dice che cosa viene tenuto) o se lo sono tutti e due.
 */
function heldEnd(r, hand) {
  const self = `${hand.actor}.${hand.side}Wrist`;
  if (r.a === self && r.b !== self) return r.b;
  if (r.b === self && r.a !== self) return r.a;
  return null;
}

/**
 * Errore di forma di una voce di `contact`, o null. Separata perche' e' l'unica regola con cinque forme
 * diverse (una per stato) e scriverla in linea la rendeva illeggibile.
 */
function contactError(r, actors) {
  if (!r || typeof r !== 'object') return 'voce non valida';
  const state = r.state ?? 'engaged';
  if (!CONTACT_STATES.includes(state)) return `state deve essere ${CONTACT_STATES.join(' | ')}`;
  if (state === 'sliding') {
    return "stato 'sliding' riconosciuto ma non ancora verificabile: il punto di appoggio e' un giunto con un "
      + 'nome, non una posizione che scorre lungo l\'arto (needs_reference). Non dichiararlo finche\' non si misura';
  }
  if (!parseRef(r.a, actors)) return "a deve essere 'attore.giunto'";
  for (const k of Object.keys(r)) {
    if (!['a', 'b', 'state', 'by', 'grip', 'mode', 'min', 'max'].includes(k)) return `campo sconosciuto '${k}'`;
  }
  if (state === 'ground_contact') {
    if (r.b !== undefined || r.by !== undefined || r.grip !== undefined || r.mode !== undefined || r.min !== undefined) {
      return 'ground_contact vuole solo { a, max? }: il suolo non e\' un attore';
    }
    if (r.max !== undefined && !(isNum(r.max) && r.max >= 0)) return 'max deve essere un\'altezza in metri';
    return null;
  }
  if (!parseRef(r.b, actors)) return "b deve essere 'attore.giunto'";
  if (r.by !== undefined) {
    const hand = parseHand(r.by, actors);
    if (!hand) return "by deve essere la mano che tiene, 'attore.l|r'";
    // Il giunto TENUTO si ricava, non si impone con l'ordine: e' l'estremo che non e' il polso della mano
    // che tiene. Cosi' `a` e `b` restano la coppia geometrica (il musubi fra i due polsi si scrive sempre
    // nello stesso ordine) e `by` dice solo chi tiene chi.
    if (heldEnd(r, hand) === null) {
      return `by: uno dei due estremi dev'essere il polso di ${r.by} (${hand.actor}.${hand.side}Wrist), altrimenti non si sa che cosa tiene`;
    }
  }
  if (state === 'released' && r.by === undefined) return "released vuole `by`: dice CHI ha mollato";
  if (r.grip !== undefined && typeof r.grip !== 'boolean') return 'grip deve essere true o false';
  if (r.mode !== undefined && !CONTACT_MODES.includes(r.mode)) return `mode deve essere ${CONTACT_MODES.join(' | ')}`;
  if (r.grip === true && r.mode !== undefined) return 'grip e mode si escludono: o le dita avvolgono, o la mano appoggia';
  if ((r.grip !== undefined || r.mode !== undefined) && r.by === undefined) return 'grip e mode vogliono `by`';
  if (state === 'engaged' && r.by === undefined && !isNum(r.max)) {
    return 'engaged vuole `by` (chi tocca) oppure `max` (quanto possono distare i due giunti, in metri)';
  }
  if (r.max !== undefined && !isNum(r.max)) return 'max deve essere una distanza in metri';
  if (r.min !== undefined && !(isNum(r.min) && (r.max === undefined || r.min <= r.max))) return 'min deve essere <= max';
  return null;
}

// ------------------------------------------------------------------ struttura

/** Errori di forma delle fasi (lista vuota se valide o assenti). Non guarda il movimento. */
export function validatePhases(anim) {
  const errors = [];
  if (anim.invariants !== undefined) {
    const inv = anim.invariants;
    for (const k of Object.keys(inv ?? {})) if (k !== 'noGrip') errors.push(`invariants: campo sconosciuto '${k}'`);
    for (const [j, f] of (inv?.noGrip ?? []).entries()) {
      const [a, side, extra] = String(f).split('.');
      if (!(anim.actors ?? []).includes(a) || !isFoot(side) || extra !== undefined) errors.push(`invariants.noGrip[${j}]: atteso 'attore.l|r'`);
    }
  }
  if (anim.phases === undefined) return errors;
  if (!Array.isArray(anim.phases)) return [...errors, 'phases deve essere un array'];
  const actors = anim.actors ?? [];
  const times = (anim.keyframes ?? []).map((k) => k.t);
  const onKeyframe = (t) => times.some((x) => Math.abs(x - t) < EPS);
  const seen = new Map();
  let prevEnd = -Infinity;

  anim.phases.forEach((ph, i) => {
    const p = `phases[${i}]${ph?.id ? ` (${ph.id})` : ''}`;
    if (!ph || typeof ph !== 'object') { errors.push(`${p}: fase non valida`); return; }
    for (const k of Object.keys(ph)) if (!PHASE_KEYS.includes(k)) errors.push(`${p}: campo sconosciuto '${k}'`);

    if (!isStr(ph.id)) errors.push(`${p}.id mancante`);
    else if (seen.has(ph.id)) errors.push(`${p}.id duplicato`);
    if (!isStr(ph.intent)) errors.push(`${p}.intent mancante`);
    const ev = ph.evidence;
    if (!ev || typeof ev !== 'object' || Array.isArray(ev)) {
      errors.push(`${p}.evidence: atteso { level: ${EVIDENCE_LEVELS.join(' | ')}, note? }`);
    } else {
      for (const k of Object.keys(ev)) if (!['level', 'note'].includes(k)) errors.push(`${p}.evidence: campo sconosciuto '${k}'`);
      if (!EVIDENCE_LEVELS.includes(ev.level)) errors.push(`${p}.evidence.level deve essere ${EVIDENCE_LEVELS.join(' | ')}`);
      // Chi dichiara una fonte deve dire quale, e chi dichiara che manca deve dire che cosa manca. Solo
      // authored_demo puo' tacere: li' la risposta e' gia' nel livello (nessuna fonte, l'ho inventato io).
      if (ev.note !== undefined && !isStr(ev.note)) errors.push(`${p}.evidence.note deve essere testo`);
      else if (ev.level !== 'authored_demo' && !isStr(ev.note)) errors.push(`${p}.evidence.note mancante: con '${ev.level}' va detto quale fonte (o che cosa manca)`);
    }
    if (!Array.isArray(ph.actors) || !ph.actors.length || !ph.actors.every((a) => actors.includes(a))) {
      errors.push(`${p}.actors: attori mancanti o sconosciuti (attesi: ${actors.join(', ')})`);
    }

    const [t0, t1] = Array.isArray(ph.time) ? ph.time : [];
    if (!isNum(t0) || !isNum(t1)) errors.push(`${p}.time deve essere [inizio, fine] in secondi`);
    else {
      if (t1 <= t0) errors.push(`${p}.time: la fine (${t1}) deve seguire l'inizio (${t0})`);
      if (!onKeyframe(t0)) errors.push(`${p}.time: l'inizio ${t0} non coincide con un keyframe`);
      if (!onKeyframe(t1)) errors.push(`${p}.time: la fine ${t1} non coincide con un keyframe`);
      if (t0 < prevEnd - EPS) errors.push(`${p}.time: si sovrappone alla fase precedente (finisce a ${prevEnd})`);
      prevEnd = Math.max(prevEnd, t1);
    }
    if (isStr(ph.id)) seen.set(ph.id, ph);

    for (const a of ph.after ?? []) {
      const dep = seen.get(a);
      if (!dep) errors.push(`${p}.after: '${a}' non e' una fase precedente`);
      else if (isNum(t0) && dep.time?.[1] > t0 + EPS) errors.push(`${p}.after: '${a}' non e' finita quando inizia questa fase`);
    }

    for (const [j, f] of (ph.planted ?? []).entries()) {
      const [a, s, extra] = String(f).split('.');
      if (!actors.includes(a) || !isFoot(s) || extra !== undefined) errors.push(`${p}.planted[${j}]: atteso 'attore.l|r'`);
    }
    for (const [j, r] of (ph.pelvisShift ?? []).entries()) {
      if (!actors.includes(r?.actor) || (r.min === undefined && r.max === undefined) || ![r.min, r.max].every((v) => v === undefined || isNum(v))) {
        errors.push(`${p}.pelvisShift[${j}]: atteso { actor, min?, max? } in metri`);
      }
    }
    for (const [j, r] of (ph.elbowBend ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.limb) || !isNum(r?.maxDeg) || (r.minDeg !== undefined && !(isNum(r.minDeg) && r.minDeg <= r.maxDeg))) {
        errors.push(`${p}.elbowBend[${j}]: atteso { actor, limb: l|r, maxDeg, minDeg? <= maxDeg }`);
      }
    }
    for (const [j, r] of (ph.elbowBelow ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.limb) || (r.minDrop !== undefined && !isNum(r.minDrop))) {
        errors.push(`${p}.elbowBelow[${j}]: atteso { actor, limb: l|r, minDrop? in metri }`);
      }
    }
    for (const [j, r] of (ph.footTurn ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.foot) || !isNum(r?.minDeg)) errors.push(`${p}.footTurn[${j}]: atteso { actor, foot: l|r, minDeg }`);
    }
    for (const [j, r] of (ph.limbRoll ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.limb) || !isNum(r?.minDeg)) errors.push(`${p}.limbRoll[${j}]: atteso { actor, limb: l|r, minDeg }`);
    }
    for (const [j, r] of (ph.contact ?? []).entries()) {
      const err = contactError(r, actors);
      if (err) errors.push(`${p}.contact[${j}]: ${err}`);
    }
    for (const [j, r] of (ph.withinShoulders ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.side) || (r.margin !== undefined && !isNum(r.margin))) {
        errors.push(`${p}.withinShoulders[${j}]: atteso { actor, side: l|r, margin? }`);
      }
    }
    for (const [j, r] of (ph.jointLimits ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.limb) || (r.tol !== undefined && !isNum(r.tol))) {
        errors.push(`${p}.jointLimits[${j}]: atteso { actor, limb: l|r, tol? }`);
      }
    }
    for (const [j, r] of (ph.wristLimits ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.limb) || (r.tol !== undefined && !isNum(r.tol))) {
        errors.push(`${p}.wristLimits[${j}]: atteso { actor, limb: l|r, tol? }`);
      }
    }
    for (const [j, r] of (ph.handTwistRate ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.limb) || !isNum(r?.maxDegPerSec) || r.maxDegPerSec <= 0) {
        errors.push(`${p}.handTwistRate[${j}]: atteso { actor, limb: l|r, maxDegPerSec > 0 }`);
      }
    }
    for (const [j, r] of (ph.legRotation ?? []).entries()) {
      if (!actors.includes(r?.actor) || !isFoot(r?.leg) || (r.maxRateDeg !== undefined && !isNum(r.maxRateDeg))
        || (r.tol !== undefined && !isNum(r.tol))) {
        errors.push(`${p}.legRotation[${j}]: atteso { actor, leg: l|r, maxRateDeg?, tol? }`);
      }
    }
    for (const [j, r] of (ph.turnRate ?? []).entries()) {
      if (!actors.includes(r?.actor) || (r.min === undefined && r.max === undefined)
        || ![r.min, r.max].every((v) => v === undefined || isNum(v))) {
        errors.push(`${p}.turnRate[${j}]: atteso { actor, min?, max? } in gradi al secondo`);
      }
    }
    for (const [j, r] of (ph.jointSpeed ?? []).entries()) {
      if (!actors.includes(r?.actor) || !JOINTS.includes(r?.joint) || !isNum(r?.max) || r.max <= 0) {
        errors.push(`${p}.jointSpeed[${j}]: atteso { actor, joint: giunto, max > 0 } in m/s`);
      }
    }
    for (const [j, r] of (ph.jointAbove ?? []).entries()) {
      const bad = !actors.includes(r?.actor) || !JOINTS.includes(r?.above) || !JOINTS.includes(r?.below)
        || (r.min !== undefined && !isNum(r.min));
      if (bad) errors.push(`${p}.jointAbove[${j}]: atteso { actor, above: giunto, below: giunto, min? }`);
    }
    if (ph.noPenetration !== undefined && ph.noPenetration !== true && !(isNum(ph.noPenetration) && ph.noPenetration >= 0 && ph.noPenetration <= 0.05)) {
      errors.push(`${p}.noPenetration: atteso true o una tolleranza in metri (0..0,05)`);
    }
  });
  return errors;
}

// ------------------------------------------------------------------ misure sul movimento

const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const horiz = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrapDeg = (d) => ((((d + 180) % 360) + 360) % 360) - 180;

/** Direzione del piede nel mondo (gradi): dalla caviglia alla punta. */
/**
 * Base d'appoggio: l'involucro convesso (sul piano orizzontale) dei giunti che toccano terra, cioe' quelli
 * che stanno entro `tol` dal piu' basso dell'attore. La soglia si calibra da sola sulla posa: in piedi
 * prende caviglie e punte, in ginocchio ginocchia e caviglie, a quattro zampe mani e ginocchia. `tol` = 8 cm
 * perche' tanto misura il rig fra la punta (0,8 cm da terra) e la caviglia (7,1 cm): sotto quel valore un
 * piede appoggiato non verrebbe contato per intero.
 */
const SUPPORT_TOL = 0.08;
export function supportBase(joints, tol = SUPPORT_TOL) {
  const low = Math.min(...JOINTS.map((j) => joints[j][1]));
  const pts = JOINTS.filter((j) => joints[j][1] <= low + tol).map((j) => [joints[j][0], joints[j][2]]);
  // Involucro convesso (monotone chain): i punti sono pochi, la semplicita' conta piu' della velocita'.
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  if (pts.length < 3) return pts;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  return hull.length >= 3 ? hull : pts;
}

/**
 * Quanto la verticale del BACINO cade dentro la base d'appoggio, in metri (negativo = fuori). Il bacino non
 * e' il baricentro - per il baricentro servirebbero le masse dei segmenti, che non abbiamo - ma e' il punto
 * che si puo' misurare, e va chiamato col suo nome. Su una base degenere (meno di tre punti: appoggio su una
 * linea) la distanza e' sempre negativa, perche' su una linea non si sta in equilibrio.
 */
export function balanceMargin(joints, tol = SUPPORT_TOL) {
  const hull = supportBase(joints, tol);
  const p = [joints.pelvis[0], joints.pelvis[2]];
  if (hull.length < 3) {
    if (!hull.length) return -Infinity;
    if (hull.length === 1) return -Math.hypot(p[0] - hull[0][0], p[1] - hull[0][1]);
    const [a, b] = hull;
    const vx = b[0] - a[0];
    const vz = b[1] - a[1];
    const l2 = vx * vx + vz * vz;
    const u = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / l2)) : 0;
    return -Math.hypot(p[0] - (a[0] + u * vx), p[1] - (a[1] + u * vz));
  }
  let inside = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const vx = b[0] - a[0];
    const vz = b[1] - a[1];
    const len = Math.hypot(vx, vz) || 1;
    // L'involucro gira in senso antiorario: la normale interna e' (-vz, vx) normalizzata.
    const d = ((p[0] - a[0]) * -vz + (p[1] - a[1]) * vx) / len;
    if (d < inside) inside = d;
  }
  return inside;
}

/**
 * Giunti che finiscono SOTTO il tatami, i peggiori per giunto: `[{ joint, depth, t }]`, in metri.
 *
 * Il pavimento non lo guardava nessuno: `noPenetration` confronta i corpi fra loro, non il corpo col suolo.
 * Trovato misurando la caduta dell'ikkyo: le ginocchia di uke passano 11 cm sotto il pavimento mentre
 * scende, e le punte dei piedi sprofondano di 1,8 cm nei perni di quattro tai sabaki su cinque. La
 * tolleranza e' 1 cm: i giunti stanno sull'osso e il piu' basso che il rig abbia in piedi e' la punta a
 * 0,8 cm, quindi un centro di giunto sotto lo zero e' un difetto, non rumore numerico.
 *
 * Come le compenetrazioni fra corpi: avviso globale in build:poses, errore dove una fase dichiara
 * `noPenetration` (li' sprofondare nel tatami e' una compenetrazione come le altre).
 */
export function floorDips(anim, actor, t0 = 0, t1 = anim.keyframes.at(-1).t) {
  const worst = new Map();
  for (let t = t0; t <= t1 + EPS; t += PEN_STEP) {
    const tt = Math.round(t * 1000) / 1000;
    const j = sample(anim, tt)[actor].joints;
    for (const name of JOINTS) {
      const h = j[name][1];
      if (h >= -FLOOR_TOL) continue;
      if (!worst.has(name) || h < worst.get(name).h) worst.set(name, { h, t: tt });
    }
  }
  return [...worst].map(([joint, w]) => ({ joint, depth: -w.h, t: w.t })).sort((a, b) => b.depth - a.depth);
}

export function footYaw(joints, foot) {
  const a = joints[`${foot}Ankle`];
  const t = joints[`${foot}Toe`];
  return (Math.atan2(t[0] - a[0], t[2] - a[2]) * 180) / Math.PI;
}

/** Direzione in cui punta il gomito: componente della spalla->gomito perpendicolare all'asse spalla->polso. */
/** Quanto il gomito e' piegato, in gradi: 0 = braccio teso (spalla-gomito e gomito-polso allineati). */
export function elbowBendDeg(joints, limb) {
  const u = sub(joints[`${limb}Elbow`], joints[`${limb}Shoulder`]);
  const w = sub(joints[`${limb}Wrist`], joints[`${limb}Elbow`]);
  return angleDeg(u.map((v) => v / len(u)), w.map((v) => v / len(w)));
}

export function elbowPole(joints, limb) {
  const sh = joints[`${limb}Shoulder`];
  const ax = sub(joints[`${limb}Wrist`], sh);
  const l = len(ax);
  if (l < 1e-6) return null;
  const u = ax.map((v) => v / l);
  const e = sub(joints[`${limb}Elbow`], sh);
  const perp = sub(e, u.map((v) => v * dot(e, u)));
  const pl = len(perp);
  return pl < 0.01 ? null : perp.map((v) => v / pl); // braccio quasi teso: direzione indefinita
}

/** Scostamento laterale del polso dalla mezzeria delle spalle (positivo = verso la spalla sinistra) e meta' larghezza. */
export function shoulderLateral(joints, side) {
  const [l, r] = [joints.lShoulder, joints.rShoulder];
  const lat = [l[0] - r[0], l[2] - r[2]];
  const w = Math.hypot(...lat) || 1;
  const mid = [(l[0] + r[0]) / 2, (l[2] + r[2]) / 2];
  const p = joints[`${side}Wrist`];
  return { lat: ((p[0] - mid[0]) * lat[0] + (p[2] - mid[1]) * lat[1]) / w, half: w / 2 };
}

const angleDeg = (a, b) => (Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) * 180) / Math.PI;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Rotazione minima che porta il versore `a` su `b`, applicata al vettore `v` (Rodrigues). */
function rotateTo(a, b, v) {
  const ax = cross(a, b);
  const s = len(ax);
  const c = dot(a, b);
  if (s < 1e-9) return c > 0 ? v : v.map((x) => -x);
  const k = ax.map((x) => x / s);
  const th = Math.atan2(s, c);
  const kv = cross(k, v);
  const kd = dot(k, v);
  return v.map((x, i) => x * Math.cos(th) + kv[i] * Math.sin(th) + k[i] * kd * (1 - Math.cos(th)));
}
/** Asse dell'arto (spalla -> polso), normalizzato. */
function limbAxis(joints, limb) {
  const a = sub(joints[`${limb}Wrist`], joints[`${limb}Shoulder`]);
  const l = len(a);
  return l < 1e-6 ? null : a.map((v) => v / l);
}

const unit = (v) => { const l = len(v); return l > 1e-9 ? v.map((x) => x / l) : null; };

/**
 * Angoli del polso (prono-supinazione, flessione, deviazione) di una mano in un fotogramma, misurati
 * dall'orientamento che la mano ha nella posa (handorient.js) e dai giunti del braccio.
 * null se l'orientamento non e' definito dalla posa o se il braccio e' cosi' teso da non avere un piano
 * di flessione (senza quello la cerniera del gomito, e quindi lo zero del polso, non esistono).
 */
function wristOf(s, actor, limb) {
  const pose = s[actor];
  const J = pose.joints;
  const o = handOrientation(pose, limb, actor, s);
  if (!o) return null;
  const u = unit(sub(J[`${limb}Elbow`], J[`${limb}Shoulder`]));
  const f = unit(sub(J[`${limb}Wrist`], J[`${limb}Elbow`]));
  if (!u || !f) return null;
  const hinge = unit(cross(u, f));
  if (!hinge || angleDeg(u, f) < 3) return null;
  return wristAngles(f, hinge, o.aim, o.palm, limb);
}
/**
 * Rotazione dell'arto attorno al PROPRIO asse (gradi) lungo una sequenza di pose: da un fotogramma al
 * successivo la direzione del gomito viene trasportata parallelamente (l'asse spalla-polso si muove) e si
 * somma solo la rotazione residua attorno all'asse. Confrontare le direzioni nel mondo, come si faceva
 * prima, contava come rotazione anche il semplice spostamento del braccio nello spazio: con uke che si
 * piega in avanti la regola risultava soddisfatta senza che il gomito girasse davvero.
 */
export function limbTwistDeg(poses, limb) {
  let ref = null;
  let axis = null;
  let acc = 0;
  let best = 0;
  for (const j of poses) {
    const p = elbowPole(j, limb);
    const u = limbAxis(j, limb);
    if (!p || !u) continue;
    if (!ref) { ref = p; axis = u; continue; }
    const t = rotateTo(axis, u, ref);
    const tp = sub(t, u.map((v) => v * dot(t, u)));
    const pp = sub(p, u.map((v) => v * dot(p, u)));
    const ln = len(tp) * len(pp);
    if (ln > 1e-9) {
      acc += (Math.atan2(dot(cross(tp, pp), u) / ln, Math.min(1, Math.max(-1, dot(tp, pp) / ln))) * 180) / Math.PI;
      best = Math.max(best, Math.abs(acc));
    }
    ref = p;
    axis = u;
  }
  return best;
}

/** Tempi in cui controllare una fase: tutti i keyframe interni e un campionamento regolare. */
function phaseTimes(t0, t1) {
  const out = [];
  for (let t = t0; t < t1 - EPS; t += SAMPLE_STEP) out.push(Math.round(t * 1000) / 1000);
  out.push(t1);
  return out;
}

// ------------------------------------------------------------------ controlli

/**
 * Verifica le regole sul movimento compilato. Restituisce le violazioni:
 * { phase, rule, message } (phase = null per le regole globali). Lista vuota = tutto rispettato.
 */
export function checkInvariants(anim) {
  const out = [];
  const fail = (phase, rule, message) => out.push({ phase, rule, message });

  // Globale: nessuna presa reciproca. Impossibile e' il ciclo chiuso fra le STESSE due braccia (la mano di A tiene
  // il braccio di B, e proprio quella mano di B tiene il braccio di A a cui appartiene la prima). Che i due si
  // tengano a vicenda braccia diverse e' invece normale: in katate-dori uke tiene il polso destro di tori mentre
  // tori tiene il gomito di uke.
  const gripOf = (kf, actor, side) => {
    const g = handSpec(kf[actor].hands?.[side]);
    return WRAP_STATES.has(g.state) && g.grip ? g.grip : null;
  };
  anim.keyframes.forEach((kf, i) => {
    for (const a of anim.actors) {
      for (const side of ['l', 'r']) {
        const g = gripOf(kf, a, side);
        if (!g || !anim.actors.includes(g.actor)) continue;
        const held = g.joint[0]; // braccio di g.actor tenuto da a.side
        {
          const s2 = held;
          const g2 = gripOf(kf, g.actor, s2);
          if (g2?.actor === a && g2.joint[0] === side) fail(null, 'presa-reciproca', `kf${i} (t=${kf.t}): ${a}.${side} e ${g.actor}.${s2} si afferrano a vicenda`);
        }
      }
    }
  });

  // Globale: mani che non afferrano mai.
  for (const f of anim.invariants?.noGrip ?? []) {
    const [actor, side] = f.split('.');
    anim.keyframes.forEach((kf, i) => {
      const g = handSpec(kf[actor].hands?.[side]);
      if (WRAP_STATES.has(g.state) && g.grip) fail(null, 'noGrip', `kf${i} (t=${kf.t}): ${f} afferra ${g.grip.actor}.${g.grip.joint}, ma non deve mai afferrare`);
    });
  }

  for (const ph of anim.phases ?? []) {
    const [t0, t1] = ph.time;
    const id = ph.id;
    const frames = phaseTimes(t0, t1).map((t) => ({ t, s: sample(anim, t) }));
    const first = frames[0].s;
    const last = frames.at(-1).s;

    for (const f of ph.planted ?? []) {
      const [actor, foot] = f.split('.');
      let worst = 0;
      let at = t0;
      for (const { t, s } of frames) {
        const d = horiz(s[actor].joints[`${foot}Ankle`], first[actor].joints[`${foot}Ankle`]);
        if (d > worst) { worst = d; at = t; }
      }
      if (worst > PLANT_TOL) fail(id, 'planted', `${f}: il piede trasla di ${(worst * 100).toFixed(1)} cm (t=${at}), limite ${PLANT_TOL * 100} cm`);
    }

    for (const r of ph.elbowBend ?? []) {
      let worst = -Infinity;
      let least = Infinity;
      let at = t0;
      let atMin = t0;
      for (const { t, s } of frames) {
        const b = elbowBendDeg(s[r.actor].joints, r.limb);
        if (b > worst) { worst = b; at = t; }
        if (b < least) { least = b; atMin = t; }
      }
      if (worst > r.maxDeg) fail(id, 'elbowBend', `${r.actor}.${r.limb}: il gomito si piega di ${worst.toFixed(0)}° (t=${at}), massimo ${r.maxDeg}°`);
      if (r.minDeg !== undefined && least < r.minDeg) fail(id, 'elbowBend', `${r.actor}.${r.limb}: il gomito si distende a ${least.toFixed(0)}° (t=${atMin}), minimo ${r.minDeg}°`);
    }

    // Il gomito di tori resta VERSO IL BASSO (istruttore, regola 1 del braccio): dopo l'uscita vale per
    // entrambe le braccia. Si misura come altezza del gomito rispetto alla spalla dello stesso lato,
    // perche' e' quello che si vede: un gomito all'altezza della spalla "punta di lato", non in basso.
    // Perche' questa regola esiste. La posizione del gomito sul suo cerchio (lo swivel) non la sceglie il
    // builder: la sceglie il solutore delle prese, minimizzando un costo che include i limiti del polso.
    // Quando l'orientamento richiesto alla mano e' irraggiungibile con il gomito basso, il solutore lo
    // ALZA, perche' e' l'unico modo di rendere la mano possibile. E' successo e non se n'e' accorto
    // nessuno per giorni: il gomito destro stava a 4 cm sotto la spalla invece di 24, come conseguenza di
    // un bersaglio del palmo che chiedeva 243 gradi di prono-supinazione (fondo corsa 180). Senza una
    // regola che guardi il gomito, un difetto del PALMO si manifesta come un gomito alzato e non viene
    // collegato alla sua causa.
    for (const r of ph.elbowBelow ?? []) {
      let worst = -Infinity;
      let at = t0;
      for (const { t, s } of frames) {
        const J = s[r.actor].joints;
        const d = J[`${r.limb}Elbow`][1] - J[`${r.limb}Shoulder`][1];
        if (d > worst) { worst = d; at = t; }
      }
      const minDrop = r.minDrop ?? 0.10; // quanto il gomito deve stare sotto la spalla, in metri
      if (worst > -minDrop) {
        fail(id, 'elbowBelow', `${r.actor}.${r.limb}: il gomito e' a ${(-worst * 100).toFixed(0)} cm sotto la `
          + `spalla (t=${at}), ne servono almeno ${(minDrop * 100).toFixed(0)}`);
      }
    }

    for (const r of ph.pelvisShift ?? []) {
      const d = horiz(last[r.actor].joints.pelvis, first[r.actor].joints.pelvis);
      if (r.min !== undefined && d < r.min) fail(id, 'pelvisShift', `${r.actor}: il bacino si sposta di ${(d * 100).toFixed(0)} cm, minimo ${(r.min * 100).toFixed(0)} cm`);
      if (r.max !== undefined && d > r.max) fail(id, 'pelvisShift', `${r.actor}: il bacino si sposta di ${(d * 100).toFixed(0)} cm, massimo ${(r.max * 100).toFixed(0)} cm`);
    }

    for (const r of ph.footTurn ?? []) {
      const turn = Math.abs(wrapDeg(footYaw(last[r.actor].joints, r.foot) - footYaw(first[r.actor].joints, r.foot)));
      if (turn < r.minDeg) fail(id, 'footTurn', `${r.actor}.${r.foot}: il piede ruota di ${turn.toFixed(0)}°, minimo ${r.minDeg}°`);
    }

    for (const r of ph.limbRoll ?? []) {
      if (!elbowPole(first[r.actor].joints, r.limb)) { fail(id, 'limbRoll', `${r.actor}.${r.limb}: braccio teso all'inizio, direzione del gomito indefinita`); continue; }
      const best = limbTwistDeg([first[r.actor].joints, ...frames.map(({ s }) => s[r.actor].joints)], r.limb);
      if (best < r.minDeg) fail(id, 'limbRoll', `${r.actor}.${r.limb}: il gomito ruota di ${best.toFixed(0)}°, minimo ${r.minDeg}°`);
    }

    // Limiti articolari. Qui si verificano solo i giunti che dipendono dalle sole posizioni dei giunti
    // (flessione del gomito, rotazione dell'omero, omero dietro il piano frontale): per questi la misura
    // coincide con quella di scripts/audit-joints.mjs. I tre angoli del POLSO (flessione, deviazione,
    // prono-supinazione) richiedono l'orientamento vero della mano, che si ottiene dalle quaternioni del rig
    // posato: misurarlo qui dalla sola specifica della mano dava risultati diversi dall'audit (deviazione
    // fuori di 93 gradi su un intervallo ampio 55, cioe' una misura sbagliata, non una posa sbagliata).
    // Finche' la misura del polso non e' condivisa fra audit e build, quei tre restano nell'audit.
    for (const r of ph.jointLimits ?? []) {
      const tol = r.tol ?? JOINT_TOLERANCE;
      let worst = { by: 0, t: t0, which: '' };
      for (let t = t0; t <= t1 + EPS; t += SAMPLE_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const J = sample(anim, tt)[r.actor].joints;
        const c = armCost(J, r.limb, J[`${r.limb}Shoulder`], J[`${r.limb}Elbow`], J[`${r.limb}Wrist`], torsoFrame(J), null);
        for (const [name, by] of Object.entries(c.exceedBy ?? {})) {
          if (by > worst.by) worst = { by, t: tt, which: name };
        }
      }
      if (worst.by > tol) {
        fail(id, 'jointLimits', `${r.actor}.${r.limb}: ${worst.which} fuori dai limiti di ${worst.by.toFixed(0)}° (t=${worst.t})`);
      }
    }

    // Angoli del POLSO (prono-supinazione, flessione, deviazione): ora si misurano anche qui, perche'
    // l'orientamento della mano si ricava dalla posa senza il rig (handorient.js). Prima vivevano solo in
    // scripts/audit-joints.mjs, cioe' fuori dal build: una mano con 75 gradi di deviazione su un massimo di
    // 20 passava senza che nessuna regola se ne accorgesse.
    // Dove l'orientamento non e' definito dalla posa (mano libera senza palmo indicato: lo porta
    // l'avambraccio) il campione non e' misurabile e viene contato a parte, non dato per buono.
    for (const r of ph.wristLimits ?? []) {
      const tol = r.tol ?? WRIST_TOLERANCE;
      let worst = { by: 0, t: t0, which: '', value: 0 };
      let unknown = 0;
      let total = 0;
      for (let t = t0; t <= t1 + EPS; t += SAMPLE_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const s = sample(anim, tt);
        total++;
        const w = wristOf(s, r.actor, r.limb);
        if (!w) { unknown++; continue; }
        for (const [name, limit] of [['pronation', ARM_LIMITS.pronation], ['wristFlex', ARM_LIMITS.wristFlex], ['wristDev', ARM_LIMITS.wristDev]]) {
          const v = name === 'pronation' ? (w.pronation < -90 ? w.pronation + 360 : w.pronation) : w[name === 'wristFlex' ? 'flex' : 'dev'];
          const by = v < limit[0] ? limit[0] - v : v > limit[1] ? v - limit[1] : 0;
          if (by > worst.by) worst = { by, t: tt, which: name, value: v };
        }
      }
      if (worst.by > tol) {
        fail(id, 'wristLimits', `${r.actor}.${r.limb}: ${worst.which} a ${worst.value.toFixed(0)}° (t=${worst.t}), fuori dai limiti di ${worst.by.toFixed(0)}°`);
      }
      if (unknown > total / 2) {
        fail(id, 'wristLimits', `${r.actor}.${r.limb}: orientamento della mano non definito dalla posa in ${unknown} campioni su ${total} (manca il palmo): il polso non e' verificabile`);
      }
    }

    // Quanto in fretta il palmo gira attorno all'asse dell'avambraccio (prono-supinazione). Una mano non
    // ruota su se stessa come una vite: e' il difetto piu' visibile quando una presa cambia soluzione fra
    // due keyframe (misurati 3652 gradi/s nell'ikkyo, cioe' dieci giri al secondo).
    for (const r of ph.handTwistRate ?? []) {
      let worst = { rate: 0, t: t0 };
      let prev = null;
      for (let t = t0; t <= t1 + EPS; t += RATE_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const s = sample(anim, tt);
        const o = handOrientation(s[r.actor], r.limb, r.actor, s);
        const J = s[r.actor].joints;
        const ax = unit(sub(J[`${r.limb}Wrist`], J[`${r.limb}Elbow`]));
        if (!o || !ax) { prev = null; continue; }
        if (prev) {
          // L'avambraccio si muove: il palmo di prima viene trasportato sul nuovo asse, poi si misura la
          // rotazione residua attorno all'asse (quella che una mano vera fa con la prono-supinazione).
          const moved = rotateTo(prev.ax, ax, prev.palm);
          const a = unit(sub(moved, ax.map((v) => v * dot(moved, ax))));
          const b = unit(sub(o.palm, ax.map((v) => v * dot(o.palm, ax))));
          if (a && b) {
            const ang = Math.abs((Math.atan2(dot(cross(a, b), ax), Math.min(1, Math.max(-1, dot(a, b)))) * 180) / Math.PI);
            const rate = ang / RATE_STEP;
            if (rate > worst.rate) worst = { rate, t: tt };
          }
        }
        prev = { ax, palm: o.palm };
      }
      if (worst.rate > r.maxDegPerSec) {
        fail(id, 'handTwistRate', `${r.actor}.${r.limb}: il palmo gira attorno all'avambraccio a ${worst.rate.toFixed(0)}°/s (t=${worst.t}), massimo ${r.maxDegPerSec}°/s`);
      }
    }

    // Rotazione assiale della gamba (limits.js): la coscia non si avvita. Il massimo viene dalla fonte
    // misurata (Roaas 1982, massimi osservati nel campione); `maxRateDeg` limita anche quanto in fretta.
    for (const r of ph.legRotation ?? []) {
      const [lo, hi] = LEG_SOFT_LIMITS.hipRot;
      const tol = r.tol ?? 0;
      let worst = { by: 0, t: t0, value: 0 };
      let fastest = { rate: 0, t: t0 };
      let prev = null;
      for (let t = t0; t <= t1 + EPS; t += RATE_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const v = legAngles(sample(anim, tt)[r.actor].joints, r.leg, r.actor).hipRot;
        if (v === null) { prev = null; continue; }
        const by = v < lo ? lo - v : v > hi ? v - hi : 0;
        if (by > worst.by) worst = { by, t: tt, value: v };
        if (prev !== null) {
          const rate = Math.abs(v - prev) / RATE_STEP;
          if (rate > fastest.rate) fastest = { rate, t: tt };
        }
        prev = v;
      }
      if (worst.by > tol) {
        fail(id, 'legRotation', `${r.actor}.${r.leg}: ${LEG_LABELS.hipRot} a ${worst.value.toFixed(0)}° (t=${worst.t}), oltre il massimo osservato di ${(worst.value > 0 ? hi : lo)}°`);
      }
      if (r.maxRateDeg !== undefined && fastest.rate > r.maxRateDeg) {
        fail(id, 'legRotation', `${r.actor}.${r.leg}: la gamba si avvita a ${fastest.rate.toFixed(0)}°/s (t=${fastest.t}), massimo ${r.maxRateDeg}°/s`);
      }
    }

    // Rotazione del bacino: non solo quanto, ma COME. Un minimo di velocita' angolare impedisce che il
    // bacino si fermi e riparta a ogni keyframe (l'effetto "a scatti" che si vede subito). I bordi della
    // fase (primo e ultimo quinto) non si contano: li' il movimento parte e finisce davvero, ed e' giusto
    // che acceleri e deceleri.
    for (const r of ph.turnRate ?? []) {
      const skip = (t1 - t0) * 0.2;
      let slow = { rate: Infinity, t: t0 };
      let fast = { rate: 0, t: t0 };
      let prev = null;
      for (let t = t0; t <= t1 + EPS; t += RATE_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const J = sample(anim, tt)[r.actor].joints;
        const yaw = (Math.atan2(J.lHip[0] - J.rHip[0], J.lHip[2] - J.rHip[2]) * 180) / Math.PI;
        if (prev !== null && tt >= t0 + skip - EPS && tt <= t1 - skip + EPS) {
          const rate = Math.abs(wrapDeg(yaw - prev)) / RATE_STEP;
          if (rate < slow.rate) slow = { rate, t: tt };
          if (rate > fast.rate) fast = { rate, t: tt };
        }
        prev = yaw;
      }
      if (r.min !== undefined && slow.rate < r.min) {
        fail(id, 'turnRate', `${r.actor}: il bacino rallenta a ${slow.rate.toFixed(0)}°/s (t=${slow.t}), minimo ${r.min}°/s: la rotazione va a scatti`);
      }
      if (r.max !== undefined && fast.rate > r.max) {
        fail(id, 'turnRate', `${r.actor}: il bacino ruota a ${fast.rate.toFixed(0)}°/s (t=${fast.t}), massimo ${r.max}°/s`);
      }
    }

    // Velocita' di un giunto: niente teletrasporti (una mano che cambia soluzione fra due keyframe puo'
    // attraversare mezzo metro in pochi centesimi).
    for (const r of ph.jointSpeed ?? []) {
      let worst = { v: 0, t: t0 };
      let prev = null;
      for (let t = t0; t <= t1 + EPS; t += RATE_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const p = sample(anim, tt)[r.actor].joints[r.joint];
        if (prev) {
          const v = len(sub(p, prev)) / RATE_STEP;
          if (v > worst.v) worst = { v, t: tt };
        }
        prev = p;
      }
      if (worst.v > r.max) {
        fail(id, 'jointSpeed', `${r.actor}.${r.joint}: ${worst.v.toFixed(1)} m/s (t=${worst.t}), massimo ${r.max} m/s`);
      }
    }

    // Struttura di uke: un giunto deve restare piu' in alto di un altro per tutta la fase. Serve ai due criteri    // delle fonti: la spalla di uke sotto il suo polso (Yurusu/Nishio: se risale sopra la linea del polso «the
    // power transfer breaks instantly») e il suo polso sopra il gomito (PDF, passaggio 4).
    for (const r of ph.jointAbove ?? []) {
      const min = r.min ?? 0;
      // Si verifica a FINE fase: la fonte dice «the uke's shoulder must END UP lower than their own wrist»,
      // cioe' com'e' la struttura quando la fase si chiude. Durante la raccolta, con la mano di tori che non
      // supera il petto e uke ancora eretto, il suo polso sta necessariamente sotto la spalla.
      const worst = (() => {
        const j = sample(anim, Math.round(t1 * 1000) / 1000)[r.actor].joints;
        return { gap: j[r.above][1] - j[r.below][1], t: Math.round(t1 * 1000) / 1000 };
      })();
      if (worst.gap < min) {
        fail(id, 'jointAbove', `${r.actor}: ${r.above} sta ${(-worst.gap * 100).toFixed(0)} cm sotto ${r.below} (t=${worst.t})`
          + `, dovrebbe stare sopra${min > 0 ? ` di almeno ${(min * 100).toFixed(0)} cm` : ''}`);
      }
    }

    // Contatto fra due corpi: lo stato dice che cosa verificare (vedi "Stati di contatto" in testa al file).
    // La parte geometrica e' campionata fitta come le compenetrazioni, perche' il contatto si rompe TRA un
    // keyframe e l'altro (i giunti sono interpolati in linea retta, le prese valgono sui keyframe); la parte
    // sulle mani si legge sui keyframe, che sono gli unici istanti in cui una presa e' dichiarata.
    for (const r of ph.contact ?? []) {
      const state = r.state ?? 'engaged';
      const [a1, j1] = r.a.split('.');

      if (state === 'ground_contact') {
        const max = r.max ?? GROUND_MAX;
        let worst = { h: -Infinity, t: t0 };
        for (let t = t0; t <= t1 + EPS; t += PEN_STEP) {
          const tt = Math.round(t * 1000) / 1000;
          const h = sample(anim, tt)[a1].joints[j1][1];
          if (h > worst.h) worst = { h, t: tt };
        }
        if (worst.h > max) {
          fail(id, 'contact', `${r.a}: a ${(worst.h * 100).toFixed(1)} cm da terra (t=${worst.t}), massimo ${(max * 100).toFixed(0)} cm: non e' appoggiato`);
        }
        continue;
      }

      const [a2, j2] = r.b.split('.');
      const dist = (tt) => {
        const s = sample(anim, tt);
        return len(sub(s[a1].joints[j1], s[a2].joints[j2]));
      };
      let far = { d: -Infinity, t: t0 };
      let near = { d: Infinity, t: t0 };
      for (let t = t0; t <= t1 + EPS; t += PEN_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        const dd = dist(tt);
        if (dd > far.d) far = { d: dd, t: tt };
        if (dd < near.d) near = { d: dd, t: tt };
      }
      if (r.max !== undefined && far.d > r.max) {
        fail(id, 'contact', `${r.a}-${r.b}: distanza ${(far.d * 100).toFixed(1)} cm (t=${far.t}), massimo ${(r.max * 100).toFixed(0)} cm: il contatto si e' rotto`);
      }
      if (r.min !== undefined && near.d < r.min) {
        fail(id, 'contact', `${r.a}-${r.b}: distanza ${(near.d * 100).toFixed(1)} cm (t=${near.t}), minimo ${(r.min * 100).toFixed(0)} cm: compenetrazione`);
      }

      if (state === 'approaching') {
        const d0 = dist(Math.round(t0 * 1000) / 1000);
        const d1 = dist(Math.round(t1 * 1000) / 1000);
        if (d1 >= d0) {
          fail(id, 'contact', `${r.a}-${r.b}: non si avvicinano, da ${(d0 * 100).toFixed(1)} a ${(d1 * 100).toFixed(1)} cm`);
        }
      }

      if (r.by === undefined) continue;
      const hand = parseHand(r.by, anim.actors);
      const held = heldEnd(r, hand); // 'attore.giunto' tenuto da `by`, ricavato dagli estremi
      const [hActor, hJoint] = held.split('.');
      // I keyframe su cui vale lo stato. `approaching` si CHIUDE sul contatto, quindi il keyframe finale
      // (dove la presa c'e' gia') non si conta; gli altri stati valgono fino alla fine compresa.
      const kfs = anim.keyframes.filter((k) => k.t > t0 + EPS && (state === 'approaching' ? k.t < t1 - EPS : k.t <= t1 + EPS));
      for (const kf of kfs) {
        const g = handSpec(kf[hand.actor].hands?.[hand.side]);
        const touches = !!g.grip && g.grip.actor === hActor && g.grip.joint === hJoint;
        const wraps = WRAP_STATES.has(g.state);
        if (state === 'released') {
          if (touches) fail(id, 'contact', `t=${kf.t}: ${r.by} tiene ancora ${held}, ma qui la presa e' gia' mollata`);
          continue;
        }
        if (state === 'approaching') {
          if (touches) fail(id, 'contact', `t=${kf.t}: ${r.by} tiene gia' ${held}, ma qui si sta ancora avvicinando`);
          continue;
        }
        // engaged
        if (!touches) { fail(id, 'contact', `t=${kf.t}: ${r.by} non tocca ${held}`); continue; }
        if (r.grip === true && !wraps) fail(id, 'contact', `t=${kf.t}: ${r.by} appoggia su ${held} ma non afferra (le dita non avvolgono)`);
        if (r.grip === false && wraps) fail(id, 'contact', `t=${kf.t}: ${r.by} afferra ${held}, ma qui deve solo appoggiare`);
        if (r.mode !== undefined && (wraps || g.grip.mode !== r.mode)) {
          fail(id, 'contact', `t=${kf.t}: ${r.by} non appoggia ${held} in modo '${r.mode}' (senza afferrare)`);
        }
      }
    }

    // Le braccia non escono dalla sagoma tra le spalle: a destra ci va il bacino, ruotando.
    for (const r of ph.withinShoulders ?? []) {
      let worst = { over: 0, t: t0, lat: 0 };
      for (const { t, s } of frames) {
        const { lat, half } = shoulderLateral(s[r.actor].joints, r.side);
        const over = Math.abs(lat) - (half + (r.margin ?? 0));
        if (over > worst.over) worst = { over, t, lat };
      }
      if (worst.over > 0) {
        fail(id, 'withinShoulders', `${r.actor}.${r.side}: il polso esce di ${(worst.over * 100).toFixed(0)} cm dalla sagoma delle spalle (t=${worst.t}, scostamento ${(worst.lat * 100).toFixed(0)} cm)`);
      }
    }

    if (ph.noPenetration !== undefined) {
      const tol = ph.noPenetration === true ? TOLERANCE : ph.noPenetration;
      const worst = new Map();
      for (let t = t0; t <= t1 + EPS; t += PEN_STEP) {
        const tt = Math.round(t * 1000) / 1000;
        for (const q of framePenetrations(sample(anim, tt), anim.actors, tol)) {
          const key = `${q.a} dentro ${q.b}`;
          if (!worst.has(key) || q.depth > worst.get(key).depth) worst.set(key, { depth: q.depth, t: tt });
        }
      }
      for (const [k, w] of worst) fail(id, 'noPenetration', `${k}: ${(w.depth * 100).toFixed(1)} cm (t=${w.t}), tolleranza ${(tol * 100).toFixed(0)} cm`);
      // Il tatami e' l'altro corpo che nessuno guardava: un giunto sotto lo zero e' una compenetrazione
      // come le altre, dove la fase ha dichiarato di non volerne.
      for (const a of ph.actors) {
        for (const d of floorDips(anim, a, t0, t1)) {
          fail(id, 'noPenetration', `${a}.${d.joint}: ${(d.depth * 100).toFixed(1)} cm sotto il tatami (t=${d.t})`);
        }
      }
    }
  }
  return out;
}
