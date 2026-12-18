// Katate-dori ai-hanmi – Ikkyo omote, VARIANTE CON RESISTENZA di uke (passo laterale e apertura).
// Genera data/authoring/combo/tachi.katate-dori-ai-hanmi.ikkyo.resistenza.spec.json (poi: npm run build:poses).
// Nel viewer: ?anim=combo/tachi.katate-dori-ai-hanmi.ikkyo.resistenza
// Uso: node scripts/authoring/ikkyo-omote-resistenza.mjs
//
// Perche' un generatore: i piedi restano fermi nel mondo da un keyframe all'altro, ma la loro
// posizione va pensata rispetto al bacino (destro a destra, sinistro a sinistra, chi e' avanti).
// Qui le posizioni si scrivono nel riferimento del bacino ("lat" = verso sinistra, "fwd" = avanti)
// e si convertono in coordinate mondo una volta sola, nel keyframe in cui il piede si appoggia.
//
// Sequenza (indicazioni dell'istruttore):
//  1. presa ai-hanmi (uke afferra il polso destro di tori, presa "come sulla tsuka");
//  2. uscita dalla linea verso sinistra: parte per primo il piede sinistro (dietro), poi il destro;
//  3. a piedi fermi la rotazione dei fianchi guida le mani: la destra ruota e prende il polso di uke,
//     la sinistra arriva a frusta sotto il gomito; il braccio di uke viene portato al fianco di tori;
//  4. SOLO DOPO, irimi: entra il destro, segue il sinistro, il braccio di uke sale verso il suo viso;
//  5. resistenza di uke;
//  6. passo LATERALE verso l'esterno (prima il sinistro), poi tenkan sul sinistro: si apre il vuoto
//     e uke cade in avanti;
//  7. uke a faccia in giu' con il braccio disteso, tori in ginocchio (chiusura da rivedere).
import {
  r3, frame, at, at3, foot, add2, timeline, writeSpec,
  toriR_onUkeWrist, toriL_underElbow, toriL_onElbow, ukeR_onToriWrist,
} from './lib.mjs';
import { buildActorPose } from '../../src/rig/builder.js';

const { kfs, kf, leadWrist } = timeline();
void buildActorPose;

// ------------------------------------------------------------------ 0. presa
// Tori in migi ai-hanmi (destro avanti), bacino girato a sinistra di ~30 gradi.
let T = frame([0, -0.45], 30);
const tR0 = foot(T, -0.2, 0.25, -20); // piede destro avanti, punta verso uke
const tL0 = foot(T, 0.22, -0.26, 50); // piede sinistro dietro, aperto
let U = frame([0, 0.38], 205);
const uR0 = foot(U, -0.2, 0.25, -20);
const uL0 = foot(U, 0.22, -0.26, 50);
const ukeStand = (fr, lean, twist, extra = {}) => ({ root: fr.root, yaw: fr.yaw, hip: 0.86, lean: [lean, 0], twist, ...extra });

kf(0, 'Ai-hanmi: uke afferra il polso destro di tori',
  { root: T.root, yaw: T.yaw, hip: 0.86, lean: [5, 0], twist: -10, feet: { r: tR0, l: tL0 },
    hands: { r: at3(T, -0.2, 0.42, 1.0) }, hand: { r: { state: 'open', palm: [0.3, -0.9, 0.1] }, l: 'open' } },
  ukeStand(U, 14, -10, { feet: { r: uR0, l: uL0 }, hand: { r: ukeR_onToriWrist, l: 'open' } }));

// ------------------------------------------------------------------ 1. uscita dalla linea (a sinistra)
// Prima il piede sinistro (dietro): e' il piede della direzione in cui si va.
const T2 = frame([0.36, -0.42], 12); // bacino a fine uscita
// Base larga: dopo la rotazione dei fianchi (piedi fermi) le gambe devono restare aperte.
const tL1 = foot(T2, 0.26, -0.2, 50);
const tR2 = foot(T2, -0.28, 0.17, -10);
T = frame([0.18, -0.46], 24);
kf(0.45, 'Uscita: parte il piede sinistro (dietro), verso sinistra',
  { root: T.root, yaw: T.yaw, hip: 0.85, lean: [5, 0], twist: -10, feet: { r: tR0, l: tL1 },
    hands: { r: at3(T, -0.2, 0.42, 1.0) }, hand: { r: { state: 'open', palm: [0.3, -0.9, 0.1] }, l: 'open' } },
  ukeStand(frame(U.root, 200), 15, -12, { feet: { r: uR0, l: uL0 }, hand: { r: ukeR_onToriWrist, l: 'open' } }),
  { minor: true });

T = T2;
U = frame([0, 0.38], 196);
kf(0.9, 'Uscita dalla linea: il destro segue',
  { root: T.root, yaw: T.yaw, hip: 0.85, lean: [5, 0], twist: -6, feet: { r: tR2, l: tL1 },
    hands: { r: at3(T, -0.18, 0.42, 1.0) }, hand: { r: { state: 'open', palm: [0.3, -0.9, 0.1] }, l: 'open' } },
  ukeStand(U, 16, -14, { feet: { r: uR0, l: uL0 }, hand: { r: ukeR_onToriWrist, l: 'open' } }));

// ------------------------------------------------------------------ 2. rotazione dei fianchi (piedi fermi)
// I fianchi ruotano verso destra; le spalle restano indietro (twist positivo) e poi recuperano:
// e' la frusta che porta la mano sinistra al gomito. I piedi ruotano sugli avampiedi.
T = frame(T2.root, 2);
kf(1.25, 'I fianchi iniziano a ruotare, le spalle restano indietro; la destra ruota (tegatana)',
  { root: T.root, yaw: T.yaw, hip: 0.84, lean: [5, 0], twist: 14, feet: { r: [...tR2.slice(0, 3), tR2[3] - 6], l: [...tL1.slice(0, 3), tL1[3] - 8] },
    hands: { r: at3(T, -0.16, 0.42, 1.03), l: at3(T, 0.16, 0.18, 0.95) },
    hand: { r: { state: 'tegatana', palm: [0.5, -0.5, 0.3] }, l: 'open' } },
  ukeStand(U, 16, -16, { feet: { r: uR0, l: uL0 }, hand: { r: ukeR_onToriWrist, l: 'open' } }),
  { minor: true });

// La destra di tori ha girato attorno al polso di uke e lo prende; uke lascia. La sinistra arriva
// a frusta sotto il gomito. Il polso di uke e' dove prima c'era la mano di tori: quasi alla stessa altezza.
T = frame(T2.root, -12);
U = frame([0.02, 0.36], 192);
kf(1.65, 'Fianchi ruotati: la destra prende il polso di uke, la sinistra arriva a frusta sotto il gomito',
  { root: T.root, yaw: T.yaw, hip: 0.84, lean: [7, 0], twist: 4, feet: { r: [...tR2.slice(0, 3), tR2[3] - 14], l: [...tL1.slice(0, 3), tL1[3] - 18] },
    hand: { r: toriR_onUkeWrist, l: toriL_underElbow } },
  ukeStand(U, 18, -18, { feet: { r: uR0, l: uL0 }, hands: { r: at3(T, -0.16, 0.44, 1.04) }, elbow: { r: [1, -0.8, 0.2] },
    hand: { r: 'open', l: 'open' } }));

// I fianchi finiscono la rotazione e portano il braccio di uke al fianco destro di tori.
T = frame(T2.root, -24);
U = frame([0.04, 0.33], 188);
kf(2.05, 'Il braccio di uke viene portato al fianco di tori (uke sbilanciato in avanti)',
  { root: T.root, yaw: T.yaw, hip: 0.83, lean: [8, 0], twist: -4, feet: { r: [...tR2.slice(0, 3), tR2[3] - 20], l: [...tL1.slice(0, 3), tL1[3] - 26] },
    hand: { r: toriR_onUkeWrist, l: toriL_underElbow } },
  ukeStand(U, 26, -18, { hip: 0.84, feet: { r: uR0, l: uL0 }, hands: { r: at3(T, -0.24, 0.36, 0.98) }, elbow: { r: [1, -1, 0.3] },
    hand: { r: 'open', l: 'open' } }));

// ------------------------------------------------------------------ 3. irimi (dopo la rotazione)
// Entra il destro (piede avanti, nella direzione di marcia), poi segue il sinistro.
// Uke arretra il piede destro e il bacino mentre il braccio gli sale davanti al viso: i corpi non si toccano.
const Ti = frame(T2.root, -24);
const stepIn = [r3(Ti.f[0] * 0.22), r3(Ti.f[1] * 0.22)];
const tR3 = [...add2(tR2, stepIn), 0, Ti.yaw - 8];
U = frame([0.04, 0.54], 192);
const uR3 = foot(U, -0.18, 0.1, -20);
T = frame(add2(Ti.root, [stepIn[0] * 0.55, stepIn[1] * 0.55]), -26);
kf(2.5, 'Irimi: entra il piede destro, il braccio di uke sale davanti al suo viso',
  { root: T.root, yaw: T.yaw, hip: 0.83, lean: [10, 0], twist: -2, feet: { r: tR3, l: [...tL1.slice(0, 3), tL1[3] - 26] },
    hand: { r: toriR_onUkeWrist, l: toriL_underElbow } },
  ukeStand(U, -6, -14, { hip: 0.87, feet: { r: uR3, l: uL0 }, hands: { r: at3(T, -0.12, 0.52, 1.34) }, elbow: { r: [1, -0.4, 0] },
    hand: { r: 'open', l: 'open' } }));

const tL3 = [...add2(tL1, stepIn), 0, Ti.yaw + 40];
T = frame(add2(Ti.root, stepIn), -26);
kf(2.85, 'Irimi: il sinistro segue, peso avanti',
  { root: T.root, yaw: T.yaw, hip: 0.83, lean: [12, 0], twist: -2, feet: { r: tR3, l: tL3 },
    hand: { r: toriR_onUkeWrist, l: toriL_underElbow } },
  ukeStand(frame([0.04, 0.56], 192), -8, -12, { hip: 0.87, feet: { r: uR3, l: uL0 }, hands: { r: at3(T, -0.1, 0.5, 1.4) }, elbow: { r: [1, -0.3, 0] },
    hand: { r: 'open', l: 'open' } }), { minor: true });

// ------------------------------------------------------------------ 4. resistenza
const Tr = frame(add2(Ti.root, [stepIn[0] * 0.85, stepIn[1] * 0.85]), -26);
U = frame([0.04, 0.5], 194);
kf(3.25, 'Resistenza di uke: spinge il braccio in avanti',
  { root: Tr.root, yaw: Tr.yaw, hip: 0.82, lean: [10, 0], twist: -2, feet: { r: tR3, l: tL3 },
    hand: { r: toriR_onUkeWrist, l: toriL_underElbow } },
  ukeStand(U, 14, -14, { hip: 0.86, feet: { r: uR3, l: uL0 }, hands: { r: at3(Tr, -0.12, 0.44, 1.3) }, elbow: { r: [1, -0.5, 0] },
    hand: { r: 'fist', l: 'open' } }));

// ------------------------------------------------------------------ 5. passo laterale e apertura: il vuoto
// Passo LATERALE verso l'esterno (a sinistra di tori, un po' indietro): parte il sinistro. Il bacino
// inizia a girare a destra, il braccio di uke viene accompagnato in basso: la spinta di uke lo porta
// in avanti, dove prima c'era tori.
const tL5 = [r3(tL3[0] + 0.28), r3(tL3[1] + 0.12), 0, -10];
T = frame([r3((tR3[0] + tL5[0]) / 2 + 0.02), r3((tR3[1] + tL5[1]) / 2 + 0.02)], -45);
U = frame([0.06, 0.46], 194);
kf(3.65, 'Passo laterale verso l\'esterno: prima il piede sinistro',
  { root: T.root, yaw: T.yaw, hip: 0.8, lean: [14, 0], twist: -6, feet: { r: tR3, l: tL5 },
    hand: { r: toriR_onUkeWrist, l: toriL_onElbow } },
  ukeStand(U, 18, -16, { hip: 0.84, feet: { r: uR3, l: uL0 }, hands: { r: at3(T, -0.24, 0.42, 1.0), l: [-0.12, 0.9, 0.3] }, elbow: { r: [0.3, -1, 0] },
    hand: { r: 'open', l: 'open' } }));

// Apertura: perno sul sinistro, il destro gira dietro (il bacino ruota a destra), si apre il vuoto.
// Posizione del bacino ricavata dal piede sinistro fermo (avanti a sinistra).
const around = (pivot, yaw, lat, fwd) => {
  const fr = frame([0, 0], yaw);
  return frame([r3(pivot[0] - fr.l[0] * lat - fr.f[0] * fwd), r3(pivot[1] - fr.l[1] * lat - fr.f[1] * fwd)], yaw);
};
// Il destro passa dietro al sinistro con un arco (keyframe intermedio), senza incrociare le gambe.
T = around(tL5, -78, 0.14, 0.1);
U = frame([0.08, 0.36], 192);
kf(3.85, 'Apertura: il destro passa dietro, in volo',
  { root: T.root, yaw: T.yaw, hip: 0.78, lean: [16, 0], twist: -6, feet: { r: [...foot(T, -0.16, -0.06, 0).slice(0, 2), 0.07, T.yaw], l: [...tL5.slice(0, 3), Math.round(T.yaw + 20)] },
    hand: { r: toriR_onUkeWrist, l: toriL_onElbow } },
  ukeStand(U, 40, -12, { hip: 0.78, feet: { r: uR3, l: uL0 }, hands: { r: [0.42, 0.9, -0.12], l: [-0.06, 0.75, 0.15] }, elbow: { r: [0.2, -1, 0] },
    hand: { r: 'open', l: 'open' } }), { minor: true });
leadWrist(-0.12, 0.42, 0.92);

T = around(tL5, -105, 0.14, 0.12);
const tR6 = foot(T, -0.16, -0.2, 0);
U = frame([0.1, 0.3], 190);
kf(4.1, 'Apertura: perno sul sinistro, il destro e\' girato dietro; si crea il vuoto e uke cade in avanti',
  { root: T.root, yaw: T.yaw, hip: 0.76, lean: [20, 0], twist: -4, feet: { r: tR6, l: [...tL5.slice(0, 3), Math.round(T.yaw + 10)] },
    hand: { r: toriR_onUkeWrist, l: toriL_onElbow } },
  ukeStand(U, 52, -10, { hip: 0.72, feet: { r: [r3(uR3[0] + 0.02), r3(uR3[1] - 0.1), 0, 186], l: uL0 },
    hands: { r: [0.56, 0.76, -0.28], l: [0.0, 0.55, 0.0] }, elbow: { r: [0, -1, 0] }, hand: { r: 'open', l: 'open' } }));
leadWrist(-0.14, 0.44, 0.78);

// Uke scende su un ginocchio, il braccio resta disteso verso tori. Tori si avvicina con il sinistro
// (verso sinistra: prima il piede della direzione) e continua a girare.
const tL7 = [0.44, -0.12, 0, -170];
T = frame([r3((tL7[0] + tR6[0]) / 2), r3((tL7[1] + tR6[1]) / 2 + 0.04)], -150);
kf(4.55, 'Uke scende su un ginocchio; tori si avvicina con il piede sinistro',
  { root: T.root, yaw: T.yaw, hip: 0.7, lean: [38, 0], twist: 0, feet: { r: tR6, l: tL7 },
    hand: { r: toriR_onUkeWrist, l: toriL_onElbow } },
  { root: [0.12, 0.24], yaw: 186, hip: 0.5, lean: [70, 0], twist: -6, kneel: { r: [0.2, 0.08, 186] }, feet: { l: [-0.06, 0.66, 0, 220] },
    hands: { r: [0.74, 0.42, -0.34], l: [0.0, 0.1, -0.2] }, elbow: { r: [0, -1, 0] },
    hand: { r: 'open', l: { state: 'open', palm: [0, -1, 0] } } }, { minor: true });
leadWrist(-0.14, 0.42, 0.5);

// ------------------------------------------------------------------ 6. uke a terra, tori in ginocchio
// (chiusura: da rivedere con l'istruttore; qui solo coerente con i passi precedenti)
// Uke a faccia in giu', testa verso -z, braccio destro disteso verso +x. Tori guarda nella stessa
// direzione della testa di uke, in ginocchio dal lato dei fianchi, accanto al braccio.
const Tk = frame([0.6, 0.14], 180);
const ukeDown = (wristY) => ({
  root: [0.12, 0.25], yaw: 180, hip: 0.16, lean: [88, 0], twist: 0,
  // A faccia in giu' (testa verso -z) le punte dei piedi guardano all'indietro (+z).
  feet: { r: [0.24, 1.08, 0, 0], l: [-0.02, 1.06, 0, 20] }, knee: { r: [0, -1, 0], l: [0, -1, 0] },
  hands: { r: [0.8, wristY, -0.34], l: [-0.1, 0.09, -0.48] }, elbow: { r: [0, 1, 0] },
  hand: { r: { state: 'open', palm: [0, -1, 0] }, l: { state: 'open', palm: [0, -1, 0] } },
});
kf(5.1, 'Uke a faccia in giu\', braccio disteso; tori scende con il ginocchio sinistro',
  { root: Tk.root, yaw: 180, hip: 0.48, lean: [58, 0], twist: 0, kneel: { l: at(Tk, 0.2, 0.24).concat([180]) },
    feet: { r: foot(Tk, -0.2, 0.0, 0) }, knee: { r: [-0.2, 0.3, -1] },
    hand: { r: toriR_onUkeWrist, l: toriL_onElbow } },
  ukeDown(0.16));

kf(5.7, 'Osae: ginocchio sinistro vicino all\'ascella, destro vicino al polso',
  { root: [0.6, 0.16], yaw: 180, hip: 0.4, lean: [64, 0], twist: 0,
    kneel: { l: at(Tk, 0.2, 0.26).concat([180]), r: at(Tk, -0.16, 0.26).concat([180]) },
    hand: { r: toriR_onUkeWrist, l: toriL_onElbow } },
  ukeDown(0.1));

writeSpec('tachi.katate-dori-ai-hanmi.ikkyo.resistenza.spec.json', {
  schemaVersion: 1,
  id: 'tachi.katate-dori-ai-hanmi.ikkyo.resistenza',
  kind: 'combo',
  variant: 'omote',
  status: 'draft',
  title: 'Katate-dori ai-hanmi – Ikkyo (omote), con resistenza di uke',
  note: 'Variante generata da web/scripts/authoring/ikkyo-omote-resistenza.mjs: sulla resistenza di uke passo laterale verso l\'esterno e tenkan che crea il vuoto. Chiusura da rivedere.',
  actors: ['tori', 'uke'],
  keyframes: kfs,
  camera: [4.2, 2.3, 0.8],
});
