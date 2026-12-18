// Angoli delle gambe ricavati dai giunti e soglie di avviso (non limiti duri).
//
// Fonte delle soglie: Roaas A, Andersson GBJ (1982), Acta Orthop Scand 53(2):205-208, DOI 10.3109/17453678208992202.
// Range PASSIVI di fondo corsa, uomini sani di 30-40 anni (anca 105 soggetti, ginocchio 90, caviglia 96).
// Si usa il MASSIMO osservato nel campione per ogni direzione: oltre quel valore la posa e' fuori da tutto
// cio' che il campione ha mostrato, ma non e' una prova di impossibilita' (campione piccolo, solo uomini,
// misure con goniometro e pose di misura specifiche). Per questo sono avvisi, non errori.
// I valori sono in refs/limiti.csv (righe `massimo_end_range_osservato_nel_campione`); un test verifica
// che questa tabella coincida con il CSV.
//
// Cosa NON e' coperto: inversione/eversione della caviglia, colonna, spalla. Vedi docs nel README.
//
// Convenzioni (riferimento del bacino: lat = verso sinistra, up = asse del busto, fwd = lat x up):
//   hipFlex    angolo tra coscia e busto nel piano sagittale, + flessione (coscia in avanti), - estensione.
//              E' l'angolo coscia-busto: include l'eventuale flessione lombare, non c'e' un bacino a parte.
//   hipAbd     angolo della coscia fuori dal piano sagittale, + abduzione (verso l'esterno), - adduzione.
//   kneeFlex   angolo tra coscia e gamba, + flessione (tallone verso il gluteo), - iperestensione.
//   ankleDorsi angolo tra gamba e piede rispetto alla posa di riposo del corpo, + dorsiflessione.
//   hipRot     rotazione della gamba attorno all'asse della coscia, + esterna (punta del piede in fuori),
//              - interna. E' l'angolo tra la direzione laterale del bacino (trasportata sulla coscia) e il
//              piano della gamba, cioe' la cerniera del ginocchio: proprio quello che il rig usa per
//              orientare la coscia (rigged.js, _legHinge), quindi e' la torsione che si VEDE sulla mesh.
//              Sul rig il ginocchio e' una cerniera pura: non esiste un giunto di rotazione della tibia, e
//              tutta la rotazione assiale della gamba ricade sulla coscia. In un corpo vero una parte la
//              darebbe la tibia (a ginocchio flesso), quindi questa misura SOVRASTIMA la rotazione
//              dell'anca: e' una soglia prudente, ed e' l'unica che il rig permette di misurare.

import { restPoseAt } from './skeleton.js';

export const LEG_SOFT_LIMITS = {
  hipFlex: [-35, 150], // estensione max 35 (prono), flessione max 150 (supino, anca opposta flessa)
  hipAbd: [-45, 55], // adduzione max 45, abduzione max 55 (supino, ginocchio esteso)
  kneeFlex: [-10, 160], // iperestensione max 10, flessione max 160 (supino)
  ankleDorsi: [-55, 40], // flessione plantare max 55, dorsiflessione max 40 (ginocchio flesso ~45 gradi)
  hipRot: [-50, 55], // rotazione interna max 50, esterna max 55 (prono, ginocchio flesso 90 gradi)
};

export const LEG_LABELS = {
  hipFlex: 'anca flessione/estensione',
  hipAbd: 'anca abduzione/adduzione',
  kneeFlex: 'ginocchio flessione/iperestensione',
  ankleDorsi: 'caviglia dorsiflessione/plantare',
  hipRot: 'gamba rotazione esterna/interna',
};

const DEG = 180 / Math.PI;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => {
  const l = len(a);
  return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
};
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angleBetween = (a, b) => Math.acos(Math.min(1, Math.max(-1, dot(a, b)))) * DEG;

/** Riferimento del bacino dai giunti: lat (verso sinistra), up (asse del busto), fwd. */
export function pelvisFrame(J) {
  const lat = norm(sub(J.lHip, J.rHip));
  const trunk = sub(J.spine, J.pelvis);
  const up = norm(sub(trunk, lat.map((v) => v * dot(trunk, lat))));
  return { lat, up, fwd: cross(lat, up) };
}

const DEG_R = Math.PI / 180;
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const addV = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const orthoTo = (v, ax) => sub(v, mul(ax, dot(v, ax)));

/**
 * Cerniera del ginocchio (versore): il piano della gamba, nel verso in cui il ginocchio flette.
 * A ginocchio flesso la da' il piano coscia-gamba (cross(coscia, gamba): il suo verso dice gia' da che
 * parte flette); a ginocchio teso, dove quel piano non e' definito, la da' il piede.
 * Il rig (rigged.js, _legHinge) usa la stessa costruzione ma orienta sempre il piano come il piede: quando i
 * due sono in disaccordo (gamba ripiegata e punta del piede girata dall'altra parte) quell'orientamento
 * ribalta la coscia di 180 gradi. Qui si misura la cerniera della flessione, cosi' il disaccordo si vede
 * come torsione fuori dai limiti invece di sparire.
 */
export function kneeHinge(J, side) {
  const thigh = norm(sub(J[`${side}Knee`], J[`${side}Hip`]));
  const shank = norm(sub(J[`${side}Ankle`], J[`${side}Knee`]));
  const footv = sub(J[`${side}Toe`], J[`${side}Ankle`]);
  const fb = norm(cross(thigh, mul(footv, -1)));
  const cn = norm(cross(thigh, shank));
  const w = smoothstep(4 * DEG_R, 14 * DEG_R, Math.acos(Math.min(1, Math.max(-1, dot(thigh, shank)))));
  const mix = addV(mul(fb, 1 - w), mul(cn, w));
  if (len(mix) > 0.3) return norm(mix);
  return w >= 0.5 ? cn : fb; // piede e piano della gamba quasi opposti: vale il piu' affidabile dei due
}

/** Rotazione minima che porta il versore a su b, applicata a v (Rodrigues). */
function swingApply(a, b, v) {
  const k = cross(a, b);
  const s = len(k);
  const c = dot(a, b);
  if (s < 1e-9) return c > 0 ? v : mul(v, -1);
  const kn = mul(k, 1 / s);
  const th = Math.atan2(s, c);
  const kv = cross(kn, v);
  const kd = dot(kn, v);
  return v.map((x, i) => x * Math.cos(th) + kv[i] * Math.sin(th) + kn[i] * kd * (1 - Math.cos(th)));
}

const neutralAnkle = {};
/** Angolo gamba-piede nella posa di riposo del corpo: lo zero della dorsiflessione. */
function ankleNeutral(body, side) {
  const key = `${body}.${side}`;
  if (!(key in neutralAnkle)) {
    const R = restPoseAt(0, 0, 0, body);
    neutralAnkle[key] = angleBetween(norm(sub(R[`${side}Ankle`], R[`${side}Knee`])), norm(sub(R[`${side}Toe`], R[`${side}Ankle`])));
  }
  return neutralAnkle[key];
}

/**
 * Angoli della gamba `side` ('l' | 'r') in gradi. Un angolo e' null quando i giunti non lo definiscono
 * (per esempio coscia quasi orizzontale di lato: la flessione nel piano sagittale non ha senso).
 */
export function legAngles(J, side, body = 'tori') {
  const f = pelvisFrame(J);
  const hip = J[`${side}Hip`];
  const knee = J[`${side}Knee`];
  const ankle = J[`${side}Ankle`];
  const toe = J[`${side}Toe`];
  const thigh = norm(sub(knee, hip));
  const shank = norm(sub(ankle, knee));
  const out = { hipFlex: null, hipAbd: null, kneeFlex: null, ankleDorsi: null, hipRot: null };

  const tl = dot(thigh, f.lat);
  const sideSign = side === 'l' ? 1 : -1;
  out.hipAbd = Math.asin(Math.max(-1, Math.min(1, sideSign * tl))) * DEG;
  if (Math.abs(tl) < 0.9) out.hipFlex = Math.atan2(dot(thigh, f.fwd), -dot(thigh, f.up)) * DEG;

  const a = angleBetween(thigh, shank);
  // La flessione del ginocchio ruota la gamba attorno all'asse laterale, con il tallone verso dietro.
  out.kneeFlex = dot(cross(thigh, shank), f.lat) >= 0 ? a : -a;

  out.ankleDorsi = angleBetween(shank, norm(sub(toe, ankle))) - ankleNeutral(body, side);

  // Rotazione assiale della gamba: angolo, attorno all'asse della coscia, tra la direzione laterale del
  // bacino trasportata sulla coscia (zero = ginocchio che flette nel piano sagittale) e la cerniera del
  // ginocchio. Il segno e' reso positivo verso l'ESTERNO per entrambe le gambe.
  const hingeV = kneeHinge(J, side);
  const ref = norm(orthoTo(swingApply(mul(f.up, -1), thigh, f.lat), thigh));
  const hp = norm(orthoTo(hingeV, thigh));
  if (len(ref) > 0.5 && len(hp) > 0.5) {
    const ang = Math.atan2(dot(cross(ref, hp), thigh), dot(ref, hp)) * DEG;
    out.hipRot = (side === 'l' ? -1 : 1) * ang;
  }
  return out;
}

/** Angoli fuori dalle soglie di avviso: [{ key, label, value, limit }]. */
export function legExceedances(J, side, body = 'tori') {
  const angles = legAngles(J, side, body);
  const out = [];
  for (const [key, [lo, hi]] of Object.entries(LEG_SOFT_LIMITS)) {
    const v = angles[key];
    if (v === null) continue;
    if (v < lo) out.push({ key, label: LEG_LABELS[key], value: v, limit: lo });
    else if (v > hi) out.push({ key, label: LEG_LABELS[key], value: v, limit: hi });
  }
  return out;
}
