// Katate-dori ai-hanmi – Ikkyo omote (kihon): versione principale del catalogo.
// Genera data/authoring/combo/tachi.katate-dori-ai-hanmi.ikkyo.spec.json (poi: npm run build:poses).
// Uso: node scripts/authoring/ikkyo-omote.mjs
//
// Tempi e altezze da un video di kihon del 6° kyu del dojo (aikido, dojo Musubi), analizzato con
// tools/video/*.py: riferimento di lavoro, non incluso nel repository e non ridistribuito. Nessuna
// persona e' identificata: la fonte serve a dire da dove vengono i numeri, non chi li esegue.
// I tempi sono allungati di ~1,15 per la lettura. Tempi dalla presa:
//   -0,5 s  uke entra con un passo lungo (~1 m) e prende il polso destro di tori, mano bassa (~0,8 m);
//   0 - 1,0 tori esce (passo ampio del piede sinistro) e arretra il bacino (~0,4 m): la mano presa resta bassa (~0,85 m) al suo fianco,
//           uke NON fa passi: resta sui piedi dell'attacco ed e' sbilanciato un poco in avanti;
//   ~1,1    la destra di tori si libera dalla presa (rotazione del bacino e del polso) e si posa di taglio
//           sul polso di uke, senza mai afferrare, e porta il braccio di uke a destra e in basso verso il proprio
//           fianco; la sinistra lo prende poco sopra il gomito;
//   1,2-1,4 il bacino di tori ruota di 90 gradi facendo pivot sul piede davanti (il destro): la mano destra non si
//           muove rispetto al corpo, e' l'anca a portare il braccio di uke. Uke resta sui piedi dell'attacco, non
//           gira e non fa passi: viene sbilanciato e finisce quasi chinato, con il braccio libero che cerca terra;
//   1,1-1,8 entrambe le mani portano il braccio di uke davanti al viso di tori (polso ~1,3 m) e la
//           sinistra ruota il gomito: la punta passa da sotto, all'esterno, a sopra;
//   1,9-2,2 taglio a piedi fermi, con il gomito di uke in alto: il braccio di uke al fianco destro, il bacino gira, il piede
//           destro ruota verso l'esterno senza avanzare;
//   2,2-2,7 solo dopo, irimi (~0,45 m): entra il destro, poi il sinistro;
//   ~2,4    uke cade in avanti sulle ginocchia, poi sulle mani, poi a terra;
//   ~3,7    tori scende in ginocchio (bacino 0,75 -> 0,5 m), controllo.
// Variante con resistenza di uke e passo laterale: ikkyo-omote-resistenza.mjs.
import {
  r3, frame, at, at3, foot, pivot, midStep, timeline, writeSpec, ukeR_onToriWrist,
} from './lib.mjs';
import { buildActorPose } from '../../src/rig/builder.js';
// La guardia NON si riscrive qui: sta in src/rig/stance.js, con accanto l'indicazione dell'istruttore da
// cui vengono questi numeri. Questo generatore la richiama per nome nei keyframe in cui l'attore e' in
// guardia, e ne importa i pezzi (raggio della sfera della guardia, ginocchio sul piede, posto dei piedi)
// per le pose che ci si costruiscono sopra - l'uscita e il giro partono dalla stessa piega di gomito.
import { GUARD_FLEX, POSTO, guardRadius, kneeOverFoot, palmDir } from '../../src/rig/stance.js';
import { gripHandFrame, resolveGrip } from '../../src/rig/grip.js';
import { wristAngles, ARM_LIMITS } from '../../src/rig/arm.js';
import { bodyFor } from '../../src/rig/skeleton.js';

const { kfs, kf, leadWrist, armFromShoulder, phases, phase } = timeline();
const S = 1.15; // fattore sui tempi del video
const T0 = 0.6; // istante della presa nell'animazione
// ORIENTAMENTI DI PARTENZA (indicazione dell'istruttore): l'hara di tori guarda uke e quello di uke guarda
// tori. Prima tori partiva a 30 gradi dalla linea e uke a 25 dall'altra parte: la rotazione del bacino, che
// deve andare "da dritto a circa 50 gradi", attraversava la linea invece di partirci, e si vedeva poco. Con
// l'hara dritto, la rotazione porta da se' la mano sinistra sopra il gomito destro di uke.
// L'obliquita' dell'hanmi la danno i PIEDI (uno avanti e uno aperto), non il bacino girato.
const HARA_YAW = 8;
const UKE_YAW = 180;
const UKE_START_YAW = 185;
// Dopo la liberazione della mano (arco piu' lento di quello del video, per non farlo scattare) i tempi slittano di LATE.
const LATE = 0.31;
const at_t = (videoSecFromGrip) => Math.round((T0 + videoSecFromGrip * S + (videoSecFromGrip >= 1.35 ? LATE : 0)) * 100) / 100;
// Arco della mano destra di tori: sale (A), verso la spalla sinistra (B), verso l'esterno (C, C2), si posa (FREE).
const T_A = 1.84, T_TURN = 1.92, T_B = 2.0, T_C = 2.14, T_C2 = 2.26, T_FREE = 2.38;

// Mani di tori sul braccio di uke.
// DESTRA: NON afferra mai (indicazione dell'istruttore). Se la mano e' bloccata dalla presa di uke, si
// libera per la rotazione del bacino e un po' del polso (come per guardarsi il palmo); poi, aperta, resta
// APPOGGIATA sul polso di uke: di taglio (bordo del mignolo sull'avambraccio, dita verso il gomito) fino
// al taglio, di palmo dopo. Mai le dita che avvolgono. Regola verificata: invariants.noGrip.
// SINISTRA: afferra il GOMITO e lo fa ruotare: il braccio di uke gira su se stesso e la punta del gomito
// passa da sotto, all'esterno (alla sinistra di tori), a sopra. `k` = avanzamento, 0 gomito in basso, 1 in alto.
// Peso della preferenza per il lato del palmo: alto, perche' le mani non scivolino attorno all'arto.
const PALM_W = 40;
// Destra di tori: lato del contatto quasi libero (peso basso): con il lato imposto il polso usciva dai limiti.
const PALM_W_R = 5;
/** Direzione della punta del gomito di uke per un avanzamento `k` della rotazione (riferimento di tori). */
const elbowRoll = (fr, k) => {
  const a = Math.PI * k;
  return [r3(fr.l[0] * Math.sin(a)), r3(-Math.cos(a)), r3(fr.l[1] * Math.sin(a))];
};
const toriHold = (k = 1, fr = null, mode = 'edge', up = 0.3, side = null, w = PALM_W_R) => ({
  r: { state: mode === 'edge' ? 'tegatana' : 'open', on: ['uke', 'rWrist', side ?? (fr ? [-fr.f[0] * up, 1, -fr.f[1] * up] : [0, 1, 0]), w, mode] },
  l: { state: 'hold', on: ['uke', 'rElbow', fr ? elbowRoll(fr, k) : [0, 1, 0], PALM_W] },
});
/**
 * Palmo che la destra di tori AVRA' appoggiata di taglio sul polso di uke, ricavato dal solo arto di uke:
 * di taglio il palmo e' perpendicolare sia al lato su cui appoggia sia all'arto, cioe' guarda di fianco
 * all'avambraccio di uke (con il braccio di uke alzato: verso il suo viso).
 * Si usa come palmo della mano ancora libera, cosi' al passaggio la mano non deve girare su se stessa; e
 * siccome dipende dall'arto di UKE e non dal bacino di tori, resta fermo mentre tori ruota: il palmo non
 * "continua a girare verso l'esterno" come faceva quando era espresso nel riferimento del bacino.
 */
const edgePalmGeom = (ukePose, fr, up = 0.3) => {
  const uj = buildActorPose(ukePose, 'uke').joints;
  const ax = unit([uj.rWrist[0] - uj.rElbow[0], uj.rWrist[1] - uj.rElbow[1], uj.rWrist[2] - uj.rElbow[2]]);
  const sRaw = edgeSide(fr, up);
  const d = sRaw[0] * ax[0] + sRaw[1] * ax[1] + sRaw[2] * ax[2];
  const s = unit([sRaw[0] - ax[0] * d, sRaw[1] - ax[1] * d, sRaw[2] - ax[2] * d]);
  // Mano destra di taglio: palmo = lato x direzione della mano. Il verso della mano lungo l'arto e' quello
  // che sceglie il solutore delle prese (grip.js, gripAim: prosegue l'avambraccio di chi appoggia); con il
  // verso sbagliato il palmo risulta ESATTAMENTE opposto e la mano si capovolge nel passaggio (misurato).
  const aim = ax;
  return unit([s[1] * aim[2] - s[2] * aim[1], s[2] * aim[0] - s[0] * aim[2], s[0] * aim[1] - s[1] * aim[0]]).map(r3);
};
/** Lato dell'arto su cui appoggia la destra di tori, nel riferimento del bacino di tori. */
const edgeSide = (fr, up = 0.3) => [-fr.f[0] * up, 1, -fr.f[1] * up];
/**
 * Direzione del gomito ruotata attorno all'asse spalla-polso (swivel), lasciando spalla, polso e
 * orientamento della mano dove sono: cambia solo DOVE sta il gomito sul suo cerchio.
 *
 * Serve per lo step del taglio (regola 14). Con il gomito dove lo mette la guardia, presentare il tegatana
 * sul polso di uke richiede 243 gradi di prono-supinazione, cioe' 63 oltre il fondo corsa: la mano non puo'
 * mettersi di taglio. Ruotando il gomito lo stesso tegatana diventa raggiungibile; misurato a t=2,66, la
 * finestra va da 120 a 280 gradi di rotazione, e dentro quella la prono-supinazione richiesta passa da 10 a
 * 174. Fuori dalla finestra non esiste posizione del gomito che renda la mano di taglio possibile.
 */
const elbowSwivelled = (J, side, dir, deg) => {
  const sb = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const ax = unit(sb(J[`${side}Wrist`], J[`${side}Shoulder`]));
  const a = (deg * Math.PI) / 180;
  const kv = cr(ax, dir);
  const kd = ax[0] * dir[0] + ax[1] * dir[1] + ax[2] * dir[2];
  return dir.map((x, i) => r3(x * Math.cos(a) + kv[i] * Math.sin(a) + ax[i] * kd * (1 - Math.cos(a))));
};
/**
 * Palmo che corrisponde a una PRONO-SUPINAZIONE voluta, nella posa data: e' l'inverso di wristAngles.
 * Il riferimento della supinazione e' cross(cerniera del gomito, avambraccio), e il palmo si ottiene
 * ruotandolo attorno all'avambraccio dell'angolo voluto (il segno e' speculare fra i due lati, come in
 * wristAngles).
 *
 * Perche' serve. Il movimento che l'istruttore descrive - «dovrebbe poi ruotare in senso opposto insieme
 * all'avambraccio portando la mano verticale di taglio sul polso di uke» - e' una rotazione ARTICOLARE, e
 * dichiararlo come direzione del palmo nel mondo non la controlla: a parita' di direzione la
 * prono-supinazione cambia con l'orientamento dell'avambraccio. Misurato sui keyframe della raccolta, il
 * palmo rivolto in basso [0,-1,0] vale 83 gradi a inizio giro, 57 a meta' e 169 a fine taglio. Per
 * descrivere "la mano arriva al fondo corsa e poi torna" serve dire l'angolo, non la direzione.
 */
const palmAtPronation = (J, side, pronDeg) => {
  const sb = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const fore = unit(sb(J[`${side}Wrist`], J[`${side}Elbow`]));
  const hinge = unit(cr(sb(J[`${side}Elbow`], J[`${side}Shoulder`]), sb(J[`${side}Wrist`], J[`${side}Elbow`])));
  const sup = unit(cr(hinge, fore));
  const a = (side === 'r' ? -pronDeg : pronDeg) * Math.PI / 180;
  // Rodrigues: sup ruotato attorno all'avambraccio.
  const kv = cr(fore, sup);
  const kd = fore[0] * sup[0] + fore[1] * sup[1] + fore[2] * sup[2];
  return unit(sup.map((x, i) => x * Math.cos(a) + kv[i] * Math.sin(a) + fore[i] * kd * (1 - Math.cos(a))))
    .map(r3);
};
/**
 * Palmo che la destra di tori AVRA' quando appoggera' di taglio sul polso di uke, calcolato nella posa di
 * questo keyframe (stessa funzione che usa il viewer). Serve come palmo della mano ancora LIBERA nei
 * keyframe precedenti: dichiarando un palmo qualsiasi e poi passando all'appoggio, la mano ruotava attorno
 * all'asse dell'avambraccio di ~170 gradi in 0,08 s (misurati 3308 gradi/s), che e' la prono-supinazione
 * piu' veloce di un trapano. Cosi' il palmo e' gia' quello giusto e non deve girare.
 */
const edgePalm = (toriPose, ukePose, fr, up = 0.3) => {
  const uj = buildActorPose(ukePose, 'uke').joints;
  const tj = buildActorPose(toriPose, 'tori').joints;
  const grip = resolveGrip({ actor: 'uke', joint: 'rWrist', mode: 'edge' }, { uke: { joints: uj } });
  const fr2 = gripHandFrame(tj, 'r', grip, 'tori', edgeSide(fr, up));
  return fr2.palm.map(r3);
};

// ------------------------------------------------------------------ 0. ma-ai, attacco, presa
// Tori in migi hanmi (destro avanti), bacino girato a sinistra di ~30 gradi; mano destra bassa, offerta.
let T = frame([0, -0.45], HARA_YAW);
// Il piede davanti punta quasi in avanti (in hanmi): se parte girato verso l'interno, i ~90 gradi di
// rotazione del giro portano la gamba oltre la rotazione d'anca possibile (misurato, vedi legRotation).
const tR0 = foot(T, POSTO.avanti.r.lat, POSTO.avanti.r.fwd, POSTO.avanti.r.yaw);
// Il piede dietro e' aperto di 45 gradi, non 90: a 90 la guardia e la gamba dietro risultano troppo aperte
// e la gamba fa una torsione irreale (indicazione dell'istruttore, dopo aver visto i 90). I «circa 90 gradi»
// che aveva indicato sono la ROTAZIONE del piede davanti e della gamba piegata durante il giro, non
// l'apertura del piede dietro in guardia.
const tL0 = foot(T, POSTO.dietro.l.lat, POSTO.dietro.l.fwd, POSTO.dietro.l.yaw);
// GUARDIA (ai-hanmi, indicazione dell'istruttore; esempio: aikidocaceres.wordpress.com/2014/02/15/kamae, ma piu' alta):
// - destra (avanti): mano tra cintura e ombelico, a due palmi dal corpo, gomito piegato 100-110 gradi (angolo
//   interno tra braccio e avambraccio, cioe' 70-80 di flessione), mano parallela al pavimento e di taglio:
//   indice in alto, mignolo verso il pavimento, palmo verso l'interno;
// - sinistra: davanti al centro (hara), a un palmo dal corpo.
// BRACCIO DI GESSO: durante la liberazione il gomito destro NON cambia piega rispetto alla guardia (il braccio non
// e' teso), punta in basso e non torna verso il corpo; il braccio si muove tutto insieme, trascinato dal bacino.
// Si dispone quindi il polso su una sfera attorno alla spalla destra, di raggio pari alla distanza spalla-polso della
// guardia, in una direzione d = [lat, su, avanti] nel riferimento del bacino (lat = verso sinistra).
// Raggio della sfera della guardia per il corpo di tori: la piega del gomito e' GUARD_FLEX, dichiarata in
// stance.js e usata anche come REGOLA della fase (il "braccio di gesso" piu' sotto la tiene a +-10 gradi).
const GUARD_R = guardRadius('tori');
const toriStand = (fr, extra = {}) => ({ root: fr.root, yaw: fr.yaw, hip: 0.86, lean: [4, 0], twist: -10, ...extra });
/**
 * Direzione verso cui punta il ginocchio: quella in cui GUARDA IL PIEDE (stessa forma del valore di default
 * del builder, che punta in avanti come il bacino). Il ginocchio segue il piede, altrimenti la gamba si
 * avvita: con il ginocchio puntato di lato mentre il piede ruotava, la coscia destra risultava ruotata sul
 * proprio asse di 100 gradi (massimo osservato nel campione: 55, refs/limiti.csv, Roaas 1982) e ci arrivava
 * in 0,12 s. Indicazione dell'istruttore: "la gamba ruota come CONSEGUENZA della rotazione del bacino".
 */
// `share` = quanta parte dell'orientamento del piede il ginocchio segue, rispetto alla direzione del bacino.
// Con il piede dietro a 45 gradi il ginocchio puo' seguirlo tutto (misurato: 46 gradi di rotazione assiale
// della gamba, dentro il massimo osservato di 55, Roaas 1982). Serviva dividerla solo con il piede a 90, che
// portava la torsione a 89 gradi; quella divisione faceva pero' apparire il ginocchio puntato verso l'esterno
// piu' del naturale, ed e' uno dei difetti che l'istruttore ha segnalato.
// `kneeOverFoot` sta in stance.js: il ginocchio segue il piede anche fuori dalla guardia.
const KNEE_SHARE_BACK = 1; // il ginocchio dietro segue il piede: con 45 gradi di apertura ci sta nei limiti
const toriKnees = (feet, fr) => ({ r: kneeOverFoot(feet.r, fr), l: kneeOverFoot(feet.l, fr, KNEE_SHARE_BACK) });
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
/** Polso destro sulla sfera della guardia; `k` scala il raggio (1 = stessa piega del gomito della guardia). */
const castPoint = (fr, extra, d, k = 1) => {
  const sh = buildActorPose(toriStand(fr, extra), 'tori').joints.rShoulder;
  const w = unit([fr.l[0] * d[0] + fr.f[0] * d[2], d[1], fr.l[1] * d[0] + fr.f[1] * d[2]]);
  return sh.map((v, i) => r3(v + w[i] * GUARD_R * k));
};
// Guardia: spalle in linea con il bacino (in hanmi la spalla destra non resta indietro).
const GUARD = { twist: 0 };
/** Polso destro della guardia: laterale `lat` e altezza `y` dati, la distanza in avanti viene dalla piega del gomito. */
const guardR = (fr, extra = {}, lat = -0.1, y = 1.04) => {
  const sh = buildActorPose(toriStand(fr, { ...GUARD, ...extra }), 'tori').joints.rShoulder;
  const sLat = (sh[0] - fr.root[0]) * fr.l[0] + (sh[2] - fr.root[1]) * fr.l[1];
  const sFwd = (sh[0] - fr.root[0]) * fr.f[0] + (sh[2] - fr.root[1]) * fr.f[1];
  const yy = y + ((extra.hip ?? 0.86) - 0.86);
  const fwd = sFwd + Math.sqrt(Math.max(GUARD_R ** 2 - (lat - sLat) ** 2 - (yy - sh[1]) ** 2, 0));
  return at3(fr, lat, fwd, yy);
};
/** Direzione del palmo nel riferimento del bacino: a = [lat, su, avanti]. */
/** Coordinate [lat, avanti, y] di un punto del mondo nel riferimento del bacino. */
const inPelvis = (fr, p) => [r3((p[0] - fr.root[0]) * fr.l[0] + (p[2] - fr.root[1]) * fr.l[1]), r3((p[0] - fr.root[0]) * fr.f[0] + (p[2] - fr.root[1]) * fr.f[1]), r3(p[1])];
/** Direzione del palmo nel riferimento del bacino: a = [lat, su, avanti]. */
// `palmDir` sta in stance.js.
// Direzioni del polso rispetto alla spalla destra [lat, su, avanti]: l'arco della mano che si libera.
// Arco della mano che si libera: direzioni del polso rispetto alla spalla destra [lat, su, avanti].
/** Interpolazione sferica tra due direzioni (niente scorciatoie in linea retta: la mano gira attorno). */
const slerp3 = (a, b, u) => {
  const [p, q] = [unit(a), unit(b)];
  const c = Math.min(1, Math.max(-1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]));
  const th = Math.acos(c);
  if (th < 1e-4) return p;
  const s1 = Math.sin((1 - u) * th) / Math.sin(th);
  const s2 = Math.sin(u * th) / Math.sin(th);
  return unit(p.map((v, i) => v * s1 + q[i] * s2));
};
void 0;
const D_LEFT = [0.85, 0.0, 0.55]; // verso la spalla sinistra di tori
const D_OUT = [0.1, -0.35, 0.93]; // poi davanti al petto, dentro la sagoma delle spalle (a destra ci va il bacino)
const D_LAND = [0.1, -0.8, 0.59]; // e scende davanti all'anca destra, come nella guardia: e' il bacino ad averlo portato a destra
// Mano destra della guardia: di taglio, palmo verso l'interno (verso sinistra), pollice e indice in alto.
const toriReadyHand = (fr) => ({ r: { state: 'open', palm: palmDir(fr, [1, 0, 0]) }, l: { state: 'open', palm: palmDir(fr, [-1, 0, 0]) } });
// Gomiti in basso: nella guardia sotto la mano (avambraccio dritto in avanti); poi appena in fuori, mai verso il corpo.
const toriGuardElbow = (fr) => ({ r: [r3(fr.f[0] * 0.15), -1, r3(fr.f[1] * 0.15)], l: [r3(fr.l[0] * 0.3), -1, r3(fr.l[1] * 0.3)] });
const toriReadyElbow = (fr) => ({ r: [r3(-fr.l[0] * 0.3), -1, r3(-fr.l[1] * 0.3)], l: [r3(fr.l[0] * 0.3), -1, r3(fr.l[1] * 0.3)] });
// Mano sinistra della guardia: davanti al centro (hara), a un palmo dal corpo.
const guardL = (fr, extra = {}) => at3(fr, 0.05, 0.25, r3(0.98 + ((extra.hip ?? 0.86) - 0.86)));


/**
 * Tori in guardia, per RIFERIMENTO: i campi vengono da `guardia-migi` in src/rig/stance.js, non da qui.
 * Verificato che e' la stessa posa fino all'ultimo millimetro (src/rig/stance.test.js): prima questi tre
 * keyframe la riscrivevano per esteso, dieci campi uguali a quelli della guardia canonica.
 */
const toriGuardia = (fr) => ({ posa: 'guardia-migi', root: fr.root, yaw: fr.yaw });

// Uke parte a distanza (ma-ai) e arriva con un passo lungo: prima il destro (avanti), poi il sinistro.
let U = frame([0.02, 1.0], UKE_START_YAW);
const uR_far = foot(U, -0.2, 0.25, -20);
const uL_far = foot(U, 0.22, -0.26, 50);
const ukeStand = (fr, lean, twist, extra = {}) => ({ root: fr.root, yaw: fr.yaw, hip: 0.86, lean: [lean, 0], twist, ...extra });

kf(0, 'Ma-ai: tori in guardia (ai-hanmi), destra avanti aperta, sinistra davanti al centro',
  toriGuardia(T),
  ukeStand(U, 4, -8, { feet: { r: uR_far, l: uL_far }, hand: { r: 'open', l: 'open' } }));

const Ug = frame([0, 0.4], UKE_START_YAW);
const uR0 = foot(Ug, -0.2, 0.25, -20);
const uL0 = foot(Ug, 0.22, -0.26, 50);
U = frame([0.01, 0.68], UKE_START_YAW);
kf(at_t(-0.25), 'Uke entra: il piede destro avanza',
  toriGuardia(T),
  ukeStand(U, 10, -8, { feet: { r: midStep(uR_far, uR0, 0.07, 0.6), l: uL_far }, hands: { r: at3(T, -0.12, 0.62, 0.9) },
    hand: { r: 'open', l: 'open' } }), { minor: true });

kf(T0, 'Presa: uke afferra il polso destro di tori',
  toriGuardia(T),
  ukeStand(Ug, 16, -10, { feet: { r: uR0, l: uL0 }, elbow: { r: [0, -1, 0] }, hand: { r: ukeR_onToriWrist, l: 'open' } }));

// ------------------------------------------------------------------ 1. uscita: taisabaki in avanti e di lato
// FONTI (sintesi in refs/ikkyo_descrizioni.md):
//  - Stenudd, aihanmi katatedori omote: «It's important to make the taisabaki movement FORWARD TO THE SIDE, at the
//    SAME TIME as you do the uke nagashi twist with the hand»; e «if you wait with the hand move, you will have
//    trouble bringing it with you in the big circular ikkyo movement». Quindi passo e torsione sono simultanei, e
//    la torsione della mano sta QUI, non a meta' tecnica.
//  - PDF (shomenuchi, nage inizia), passaggio 2: «Glide step forward at an angle and extend your lead arm out…
//    extending your energy forward into uke's face. The back hand reaches up and grabs uke's elbow of the lead arm.»
//  - Il braccio di uke va IN ALTO in questa fase (scelta dell'istruttore; Stenudd in gyakuhanmi: «Most aikidoka
//    bring the attacker down… but I go the opposite way — upward… in ikkyo you do anyway need to get the attacker's
//    arm up at first, and not down»).
// IL PIEDE SINISTRO PASSA AVANTI, a sinistra. Non e' una scelta di stile: e' l'unica postura che poi permette al
// bacino di ruotare di 90 gradi SUL PROPRIO ASSE senza che le gambe si incrocino. Misurato: con il sinistro
// indietro (versione precedente) a 90 gradi i due piedi si scambiano i lati, incrocio 44 cm; con il sinistro
// avanti a sinistra l'incrocio resta 0 sia a 0 sia a 90 gradi, e le gambe restano entro gli 0,856 m di gamba
// distesa. L'uscita e' soprattutto LATERALE (15 cm avanti, 40 di lato): avanzando di piu' la mano di tori
// finirebbe dentro uke (i due bacini restano a 0,95 m, e il braccio deve restare esteso).
const T_START = frame([0, -0.45], HARA_YAW);
const EXIT_YAW = HARA_YAW; // l'uscita e' una traslazione: non ruota il bacino
// REGOLA AUREA (istruttore): l'uscita e' una TRASLAZIONE ORIZZONTALE. Niente saliscendi del bacino e niente
// passi "da pattinaggio": il piede esterno (il sinistro, dal lato in cui ci si sposta) SCIVOLA leggermente e poi
// lo segue l'altro. Il piede dietro non arretra mai. La guardia non cambia: il braccio NON si alza qui.
// REGOLA AUREA (istruttore): prima si ESCE, poi si RACCOGLIE, poi si ENTRA, poi si CHIUDE. Alzare il braccio
// durante l'uscita violava il secondo passo: il braccio si raccoglie DOPO.
const EXIT_SHIFT = 0.28; // m di traslazione laterale del bacino
const T2 = frame([r3(T_START.l[0] * EXIT_SHIFT), r3(-0.45 + T_START.l[1] * EXIT_SHIFT)], EXIT_YAW);
const tL1 = [r3(tL0[0] + T_START.l[0] * EXIT_SHIFT), r3(tL0[1] + T_START.l[1] * EXIT_SHIFT), 0, tL0[3]];
const tR2 = [r3(tR0[0] + T_START.l[0] * EXIT_SHIFT), r3(tR0[1] + T_START.l[1] * EXIT_SHIFT), 0, tR0[3]]; // destro: avanti (poi ruota 90 gradi sul posto, senza spostarsi)
// Mano destra di tori durante l'uscita e il giro: davanti al centro, braccio esteso, mai fuori dalla sagoma delle
// spalle. Il polso sta sulla SFERA DELLA GUARDIA (raggio GUARD_R dalla spalla): cosi' il gomito mantiene per
// costruzione la piega della guardia (braccio "di gesso", indicazione dell'istruttore; con un raggio libero si
// piegava a 102 gradi e poi si distendeva a 54). `u` = avanzamento del giro, 0 a fine uscita, 1 a fine giro:
// la direzione dalla spalla passa da in alto-avanti a in basso-avanti, cioe' la mano scende tagliando.
// Il polso non supera l'altezza del PETTO (indicazione dell'istruttore): resta appena sotto la spalla.
const D_LEAD0 = [0.1, -0.16, 0.98]; // [lat, su, avanti] nel riferimento del bacino: braccio alto ed esteso
const D_LEAD1 = [0.12, -0.52, 0.85]; // fine del taglio: la mano e' scesa davanti al centro
// Nella RACCOLTA la mano sale dalla guardia (D_GUARD) in alto (D_LEAD0): il taglio verso il basso (D_LEAD1)
// appartiene alla CHIUSURA, che viene dopo l'ingresso (regola aurea dell'istruttore).
const leadHand = (fr, u, extra = {}) => castPoint(fr, { hip: 0.85, lean: [5, 0], twist: 0, ...extra }, slerp3(D_GUARD, D_LEAD0, Math.min(1, u * 1.8)), 0.985);
// Direzione del polso nella guardia (stessa sfera): da qui la mano sale fino a D_LEAD0 mentre tori esce.
const D_GUARD = [0.2, -0.6, 0.77];
const exitHand = (fr, v, extra = {}) => castPoint(fr, { hip: 0.85, lean: [5, 0], twist: 0, ...extra }, slerp3(D_GUARD, D_LEAD0, v));
/** Posa di tori a meta' uscita: bacino e orientamento interpolati fra la guardia e la fine dell'uscita. */
const exitFrame = (v) => frame(
  [r3(T_START.root[0] + (T2.root[0] - T_START.root[0]) * v), r3(T_START.root[1] + (T2.root[1] - T_START.root[1]) * v)],
  Math.round(HARA_YAW + (EXIT_YAW - HARA_YAW) * v),
);

T = T2;
// Uke NON fa passi dopo la presa (indicazione dell'istruttore): resta sui piedi dell'attacco e viene solo
// sbilanciato. Il bacino sta dove le gambe ci arrivano (UB, riferimento dei piedi); per raggiungere il polso che
// tori porta via si inclina il busto (ukeReach), non si sposta uke.
const uL1 = uL0;
const UB = (dLat = 0, dFwd = 0, yaw = UKE_YAW) => frame(at(Ug, dLat, dFwd), yaw);
const UKE_LEG = (() => { const l = bodyFor('uke').boneLength; return (l.rKnee + l.rAnkle) * 1.0; })(); // gamba distesa al massimo: il piede resta a terra (verificato da planted)
/**
 * Polso destro di uke in `target` (piedi fermi): l'inclinazione in avanti (0-40 gradi) resta vicina a quella del
 * keyframe e porta la spalla tra UKE_MIN_REACH e `reach` dal polso, se ci riesce (`exact`: proprio a `reach`).
 * Se uke non ci arriva, il bacino scivola verso il polso finche' le gambe arrivano ai piedi; non arretra mai.
 */
// Braccio di uke portato da tori: disteso verso di lui (spalla-polso ~0,47 m su 0,52), il busto poco inclinato.
const UKE_ARM = 0.47;
const UKE_MIN_REACH = 0.32; // spalla-polso: sotto, il gomito di uke si piega oltre ~105 gradi
const ukeReach = (target, reach = 0.5, exact = false, setHand = true, maxLean = 40) => {
  const k = kfs.at(-1);
  if (setHand) k.uke.hands = { ...(k.uke.hands ?? {}), r: target };
  const dist = () => { const s = buildActorPose(k.uke, 'uke').joints.rShoulder; return Math.hypot(target[0] - s[0], target[1] - s[1], target[2] - s[2]); };
  const ok = () => (exact ? Math.abs(dist() - reach) < 0.01 : dist() <= reach && dist() >= UKE_MIN_REACH);
  const legsOk = () => {
    const J = buildActorPose(k.uke, 'uke').joints;
    return ['l', 'r'].every((s) => { const f = k.uke.feet[s]; return Math.hypot(J[`${s}Hip`][0] - f[0], J[`${s}Hip`][1] - 0.08, J[`${s}Hip`][2] - f[1]) <= UKE_LEG; });
  };
  const lean0 = k.uke.lean[0];
  let best = { e: Infinity, lean: lean0 };
  for (let lean = 0; lean <= maxLean; lean += 1) { // "un poco in avanti" fino a 40 gradi; nel trasporto uke e' chinato (maxLean piu' alto)
    k.uke.lean = [lean, 0];
    const e = exact ? Math.abs(dist() - reach) : Math.max(0, dist() - reach) + Math.max(0, UKE_MIN_REACH - dist());
    // 1 grado di inclinazione vale 1 cm di portata: l'inclinazione resta vicina a quella scelta (niente scatti tra
    // keyframe), la differenza la assorbe il gomito di uke.
    const score = e * 100 + Math.abs(lean - lean0);
    if (score < best.e) best = { e: score, lean };
  }
  k.uke.lean = [best.lean, 0];
  for (let it = 0; it < 15 && !ok(); it++) {
    // Solo verso il polso (uke tirato): se il polso e' vicino uke piega il braccio, non arretra.
    if (dist() < (exact ? reach : UKE_MIN_REACH)) break;
    const s = buildActorPose(k.uke, 'uke').joints.rShoulder;
    const d = [target[0] - s[0], target[2] - s[2]];
    const h = Math.hypot(...d) || 1;
    const prev = k.uke.root;
    k.uke.root = [r3(prev[0] + (d[0] / h) * 0.02), r3(prev[1] + (d[1] / h) * 0.02)];
    if (!legsOk()) { k.uke.root = prev; break; }
  }
  // Piedi fermi: se una gamba non arriva al suo piede, il bacino rientra verso il centro dei piedi.
  const mid = [(k.uke.feet.l[0] + k.uke.feet.r[0]) / 2, (k.uke.feet.l[1] + k.uke.feet.r[1]) / 2];
  for (let it = 0; it < 30 && !legsOk(); it++) {
    const [x, z] = k.uke.root;
    const h = Math.hypot(mid[0] - x, mid[1] - z) || 1;
    k.uke.root = [r3(x + ((mid[0] - x) / h) * 0.01), r3(z + ((mid[1] - z) / h) * 0.01)];
  }
};
// Due keyframe nell'uscita: con uno solo la mano di tori entrava nell'avambraccio di uke (7,1 cm a t=0,82) e i
// due polsi arrivavano a 3,7 cm, cioe' compenetrati.
/**
 * Direzione sulla sfera della guardia (fra `dA` e `dB`) che mette il polso di tori a `target` dalla spalla destra
 * di uke. Serve perche' l'uscita ESTENDA il braccio di uke (Stenudd, katadori: «you should extend the attacker's
 * arm well, to make him or her lose balance and get the arm straightened»). Senza, interpolando la direzione a
 * mano, il braccio di uke si ripiegava a 27 cm su 52 a meta' uscita e il solutore gli ribaltava il gomito sopra
 * la spalla, con la presa che cambiava verso e la mano che si apriva a meta' segmento.
 */
const handAtReach = (fr, X, dA, dB, target, sh) => {
  let best = null;
  const ok = [];
  for (let v = 0; v <= 1.0001; v += 0.02) {
    const w = castPoint(fr, X, slerp3(dA, dB, v));
    const e = Math.abs(Math.hypot(w[0] - sh[0], w[1] - sh[1], w[2] - sh[2]) - target);
    if (!best || e < best.e) best = { e, v, w };
    if (e < 0.01) ok.push(w);
  }
  // Fra le direzioni che vanno bene si prende la PIU' ALTA: il braccio di uke va portato in alto (scelta
  // dell'istruttore), e il suo polso deve restare sopra la spalla (Yurusu/Nishio).
  return ok.length ? ok[ok.length - 1] : best.w;
};
// Palmo della destra di tori a fine uscita: gia' quello che avra' appoggiata di taglio sul polso di uke.
// Durante l'uscita la mano ci arriva ruotando (uke nagashi), e da li' in poi non deve piu' girare.
/** Giunti di tori in un keyframe dell'uscita: servono a calcolare il palmo da un angolo di pronazione. */
const exitJoints = (fr, X, wrist, feet) => buildActorPose(toriStand(fr, { ...X, slide: ['l', 'r'], feet,
  knee: toriKnees(feet, fr), hands: { r: wrist, l: guardL(fr, X) }, elbow: toriReadyElbow(fr) }), 'tori').joints;

const EXIT_PALM = edgePalmGeom(ukeStand(UB(0, 0, UKE_YAW), 8, -12, { hip: 0.84, feet: { r: uR0, l: uL1 }, elbow: { r: [0, -1, 0] } }), T2, 0);
for (const [t, v, reach] of [[0.7, 0.14, 0], [0.86, 0.36, 0], [at_t(0.4), 0.62, 0], [1.19, 0.73, 0], [1.42, 0.88, 0], [1.56, 0.96, 0]]) {
  const Te = exitFrame(v);
  const X = { hip: 0.85, lean: [4, 0], twist: 0 };
  const uFr = frame([r3(0.02 * v), r3(0.4 - 0.06 * v)], Math.round(UKE_START_YAW - 4 * v));
  const uPose = ukeStand(uFr, Math.round(8 + 8 * v), -10, { feet: { r: uR0, l: uL0 }, elbow: { r: [0, -1, 0] }, hand: { r: ukeR_onToriWrist, l: 'open' } });
  // Negli ultimi keyframe la mano va dove la vuole il giro (stessa formula), altrimenti fra uscita e giro
  // restava un salto e il contatto si rompeva: `reach` null = direzione finale, non piu' scelta sulla portata.
  void reach;
  // La mano resta nella guardia: stessa direzione dalla spalla, stessa piega del gomito. L'uscita la trasla, basta.
  const wr = castPoint(Te, X, D_GUARD);
  const feet = { r: midStep(tR0, tR2, 0, Math.max(0, (v - 0.35) * 1.6)), l: midStep(tL0, tL1, 0, Math.min(1, v * 1.5)) };
  kf(t, 'Uscita: il piede sinistro passa avanti e a sinistra, la mano presa gira e sale estendendo il braccio di uke',
    toriStand(Te, { ...X, slide: ['l', 'r'], feet, knee: toriKnees(feet, Te), // scivolano: prima l'esterno (sinistro), poi il destro
      hands: { r: wr, l: guardL(Te, X) }, elbow: toriReadyElbow(Te),
      // Prono-supinazione DICHIARATA (regola 15): durante l'uscita la mano presa gira dal palmo parallelo al
      // pavimento (180, fondo corsa) fino al palmo verticale rivolto al proprio volto (90). Prima puntava
      // all'orientamento che la mano avrebbe avuto APPOGGIATA sul polso di uke, dedotto dalla geometria
      // dell'appoggio: quell'orientamento chiede 243 gradi, non esiste, e per renderlo possibile il solutore
      // delle prese alzava il gomito fino all'altezza della spalla (misurato: 4 cm sotto invece di 24).
      hand: { r: { state: 'tegatana', palm: palmAtPronation(exitJoints(Te, X, wr, feet), 'r', Math.round(180 - 90 * Math.min(1, v * 1.2))) }, l: toriReadyHand(Te).l } }),
    uPose, { minor: true });
  ukeReach(wr, 0.47, false, false, 30);
}

const UKE_EXIT = ukeStand(UB(0, 0, UKE_YAW), 8, -12, { hip: 0.84, feet: { r: uR0, l: uL1 }, elbow: { r: [0, -1, 0] }, hand: { r: ukeR_onToriWrist, l: 'open' } });
// Il keyframe di fine uscita e' anche il primo del giro: la mano sta gia' dove il giro la vuole, altrimenti
// fra i due c'era un salto e il contatto si rompeva (16,3 cm).
const EXIT_WRIST = castPoint(T, { hip: 0.85, lean: [5, 0], twist: 0 }, D_GUARD);
kf(at_t(0.95), 'Fine uscita: il sinistro e\' avanti a sinistra; il braccio di uke e\' alto ed esteso',
  toriStand(T, { hip: 0.85, twist: 0, slide: ['l', 'r'], feet: { r: tR2, l: tL1 }, knee: toriKnees({ r: tR2, l: tL1 }, T), hands: { r: EXIT_WRIST, l: guardL(T, { hip: 0.85 }) },
    elbow: toriReadyElbow(T),
  // Fine uscita: la mano e' arrivata con il palmo verticale rivolto al proprio volto (regola 15).
  hand: { r: { state: 'tegatana', palm: palmAtPronation(exitJoints(T, { hip: 0.85, lean: [5, 0], twist: 0 },
    EXIT_WRIST, { r: tR2, l: tL1 }), 'r', 90) }, l: toriReadyHand(T).l } }),
  UKE_EXIT);
ukeReach(EXIT_WRIST, 0.47, false, false, 30); // uke afferra ancora: segue il polso che sale

// ------------------------------------------------------------------ 2. il bacino ruota di 90 gradi SUL PROPRIO ASSE
// FONTI (refs/ikkyo_descrizioni.md):
//  - PDF, passaggio 3: «TWIST YOUR HIPS strongly to the right, keeping your left arm in line with your center, and
//    cut uke's arm down with your right hand»; passaggio 4: «continue to twist your hips away from uke and lead his
//    arm out UNTIL HIS OPPOSITE HAND IS PLACED ON THE GROUND. At this time you have sufficiently taken his balance.»
//  - Yurusu (Nishio): la potenza viene dall'«untwisting» del tronco, «not the pushing power of your arms»; e le mani,
//    tenute sulla linea centrale, sembrano muoversi verticalmente mentre e' il corpo a percorrere l'arco.
//  - PDF, note: il braccio di uke resta «extended out and parallel to your hips», «away from your body»; «if you
//    allow uke's arm to come into your body you will be supporting him».
// NESSUNA delle quattro fonti parla di un perno sotto un piede. Il bacino gira sul proprio asse: il centro resta
// fermo e i due piedi ruotano sul posto; lo spostamento arriva dopo, con il passo dell'irimi (PDF 5).
// La mano destra NON ruota piu': ha gia' girato durante l'uscita (uke nagashi, simultaneo al passo). Qui scende
// soltanto, davanti al centro: e' il bacino a portarla in giro.
const TURN_DEG = -50; // bacino: 45-50 gradi, preso al massimo (l'istruttore ha chiesto di ruotare di piu')
// Il SOLO piede davanti (il destro) ruota "di circa 90 gradi" sul posto, con la gamba che si piega. Quanto
// esattamente lo decide l'anca: il piede ruota rispetto al bacino di FOOT_TURN - TURN_DEG = 35 gradi, e quella
// differenza e' tutta rotazione della gamba sul proprio asse (massimo osservato: 55, refs/limiti.csv).
const FOOT_TURN = -85;
const T_T0 = at_t(0.95); // la raccolta comincia dove finisce l'uscita: senza pausa la rotazione non "scatta"
const T_T1 = 2.72;
const T_MID = 2.08; // qui uke perde la presa (Stenudd: «about midway through the technique»)
// Lo step in cui la mano si mette di taglio (regola 14): il gomito ruota attorno all'asse spalla-polso e
// uke molla. La rotazione si completa a CUT_TURN_END, e il keyframe a 2.25 la descrive a meta' invece di
// lasciarla all'interpolazione.
const CUT_SWIVEL = 0;
const CUT_TURN_END = 2.25;
// Inclinazione e altezza del bacino di uke, inizio e fine del giro: la rampa e' quella che tiene la sua spalla
// fra 33 e 47 cm dal polso di tori per tutto il giro (misurato: fuori da li' nessuna posa a piedi fermi regge).
const UKE_BOW = [14, 16]; // nella raccolta uke non ha ancora il corpo in avanti (indicazione dell'istruttore) // nella raccolta uke viene esteso, non portato giu': la discesa e' nella chiusura
const UKE_HIP = [0.86, 0.85];
const lerpN = (a, b, u) => a + (b - a) * u;
const U_MID = (T_MID - T_T0) / (T_T1 - T_T0); // avanzamento del giro quando uke molla la presa
// Distanza richiesta fra il polso di TORI e la spalla destra di UKE durante la raccolta: braccio di uke
// esteso (UKE_ARM = 0,47 spalla-polso) piu' il contatto fra i due polsi (musubi, ~8 cm). Senza questo
// vincolo la rotazione del bacino portava la mano di tori verso uke e il braccio di uke si accartocciava
// (misurato: spalla-polso da 40 a 21 cm su 52, gomito flesso fino a 132 gradi, gomito 16 cm SOPRA il polso),
// mentre le fonti chiedono il contrario: «extend the attacker's arm well» (Stenudd) e «uke's wrist will be
// slightly higher than his elbow» (PDF, passaggio 4).
const LEAD_REACH = UKE_ARM + 0.08;
/**
 * Polso destro di tori sulla sfera della guardia, scelto imponendo INSIEME i vincoli che prima si
 * scoprivano solo dopo (il build li segnalava uno alla volta):
 *  - il braccio di uke resta esteso: il polso sta a LEAD_REACH dalla spalla destra di uke;
 *  - la mano non esce lateralmente dalla sagoma fra le spalle (regola withinShoulders, istruttore);
 *  - continuita': non salta da un keyframe all'altro (prima la mano arrivava a 3,6 m/s);
 *  - resta vicina alla direzione voluta dal taglio.
 * `prev` = direzione scelta al keyframe precedente (continuita'), null al primo.
 */
const leadHandExtended = (fr, u, X, ukeSh, prev = null, ukeFore = null, ukeGrip = null) => {
  const want = slerp3(D_GUARD, D_LEAD0, Math.min(1, u * 1.8));
  const pose = toriStand(fr, { hip: 0.85, lean: [5, 0], twist: 0, ...X });
  const J = buildActorPose(pose, 'tori').joints;
  const sh = J.rShoulder;
  const lat = [J.lShoulder[0] - J.rShoulder[0], J.lShoulder[2] - J.rShoulder[2]];
  const half = Math.hypot(...lat) / 2;
  const latN = [lat[0] / (half * 2), lat[1] / (half * 2)];
  const mid = [(J.lShoulder[0] + J.rShoulder[0]) / 2, (J.lShoulder[2] + J.rShoulder[2]) / 2];
  let best = null;
  const cands = [];
  for (let dLat = -0.4; dLat <= 0.4001; dLat += 0.05) {
    for (let dUp = -0.35; dUp <= 0.3501; dUp += 0.05) {
      const d = unit([want[0] + dLat, want[1] + dUp, want[2]]);
      const w = sh.map((v, i) => r3(v + d[i] * GUARD_R * 0.985));
      const reach = Math.abs(Math.hypot(w[0] - ukeSh[0], w[1] - ukeSh[1], w[2] - ukeSh[2]) - LEAD_REACH);
      const side = Math.abs((w[0] - mid[0]) * latN[0] + (w[2] - mid[1]) * latN[1]);
      const out = Math.max(0, side - (half + 0.03)); // fuori dalla sagoma delle spalle
      const away = Math.hypot(dLat, dUp);
      const jump = prev ? Math.hypot(d[0] - prev[0], d[1] - prev[1], d[2] - prev[2]) : 0;
      // Musubi: l'avambraccio di tori prosegue quello di uke invece di incontrarlo di traverso. Senza, al
      // momento in cui la mano passa da presa ad appoggiata deve girare di un quarto di giro in 0,09 s.
      const fore = unit([w[0] - J.rElbow[0], w[1] - J.rElbow[1], w[2] - J.rElbow[2]]);
      const align = ukeFore ? 1 - Math.abs(fore[0] * ukeFore[0] + fore[1] * ukeFore[1] + fore[2] * ukeFore[2]) : 0;
      const score = reach * 100 + out * 400 + away * 6 + jump * 25 + align * 8;
      cands.push({ score, d, w, reach, out });
    }
  }
  cands.sort((a, b) => a.score - b.score);
  // Seconda passata sui venti migliori: si verifica che l'APPOGGIO di taglio sia possibile per il polso
  // (prono-supinazione, flessione, deviazione). Senza questo criterio la ricerca sceglieva punti in cui
  // appoggiare richiede 100 gradi di supinazione, che non esistono, e il solutore prendeva il meno peggio.
  for (const c of cands.slice(0, 20)) {
    const extra = ukeGrip ? wristStrain(fr, X, c.w, ukeGrip) : 0;
    const score = c.score + extra * 4;
    if (!best || score < best.score) best = { ...c, score };
  }
  return { wrist: best.w, dir: best.d, miss: best.reach, outside: best.out };
};
/**
 * Quanti gradi fuori dai limiti finisce il polso di tori se appoggia di taglio sull'arto `grip` con il
 * polso in `wrist`. Stessa catena del viewer: gripHandFrame per l'orientamento, wristAngles per gli angoli.
 */
const wristStrain = (fr, X, wrist, grip) => {
  const J = buildActorPose(toriStand(fr, { hip: 0.85, lean: [5, 0], twist: 0, ...X, hands: { r: wrist } }), 'tori').joints;
  const f = gripHandFrame(J, 'r', grip, 'tori', null);
  const u = unit([J.rElbow[0] - J.rShoulder[0], J.rElbow[1] - J.rShoulder[1], J.rElbow[2] - J.rShoulder[2]]);
  const fo = unit([J.rWrist[0] - J.rElbow[0], J.rWrist[1] - J.rElbow[1], J.rWrist[2] - J.rElbow[2]]);
  const hinge = unit([u[1] * fo[2] - u[2] * fo[1], u[2] * fo[0] - u[0] * fo[2], u[0] * fo[1] - u[1] * fo[0]]);
  const w = wristAngles(fo, hinge, f.aim, f.palm, 'r');
  const pron = w.pronation < -90 ? w.pronation + 360 : w.pronation;
  const over = (v, [lo, hi]) => (v < lo ? lo - v : v > hi ? v - hi : 0);
  return over(pron, ARM_LIMITS.pronation) + over(w.flex, ARM_LIMITS.wristFlex) + over(w.dev, ARM_LIMITS.wristDev);
};
let ueRoot = null;
let ueYaw = 0;
let ueLean = 0;
let ueHip = 0;
let prevLead = null; // direzione del polso destro al keyframe precedente: continuita' della mano
// Mano libera di uke: mentre viene portato giu' va a cercare terra davanti a se' (PDF: fino ad appoggiarla).
const UKE_FREE0 = buildActorPose(ukeStand(UB(0, 0, UKE_YAW), UKE_BOW[0], -12, { hip: UKE_HIP[0], feet: { r: uR0, l: uL1 } }), 'uke').joints.lWrist.map(r3);

// Fra il keyframe in cui uke molla (T_MID) e quello in cui la destra di tori appoggia di taglio passa un
// terzo di secondo: e' li' che la mano, lasciata libera, si gira nell'orientamento dell'appoggio. Con i
// keyframe fitti (2,17 e 2,30) quel passaggio durava 0,09 s e la mano ruotava a 2181 gradi/s.
for (const t of [1.82, 1.95, T_MID, 2.25, 2.43, 2.57, T_T1]) { // T_T0 e' gia' il keyframe di fine uscita
  const u = (t - T_T0) / (T_T1 - T_T0);
  const turn = Math.round(lerpN(0, TURN_DEG, u));
  T = frame(T2.root, EXIT_YAW + turn); // centro del bacino FERMO: cambia solo l'orientamento
  const X = { hip: r3(lerpN(0.85, 0.8, u)), lean: [5, 0], twist: r3(lerpN(0, 8, u)) };
  const ukeLean0 = Math.round(lerpN(UKE_BOW[0], UKE_BOW[1], u));
  const ukeHip0 = r3(lerpN(UKE_HIP[0], UKE_HIP[1], u));
  const ukeShNow = buildActorPose(ukeStand(UB(0, 0, UKE_YAW), ukeLean0, -12, { hip: ukeHip0, feet: { r: uR0, l: uL1 } }), 'uke').joints.rShoulder;
  const ukeJ0 = buildActorPose(ukeStand(UB(0, 0, UKE_YAW), ukeLean0, -12, { hip: ukeHip0, feet: { r: uR0, l: uL1 }, elbow: { r: elbowRoll(T, r3(0.1 + 0.4 * u)) } }), 'uke').joints;
  const ukeFore = unit([ukeJ0.rWrist[0] - ukeJ0.rElbow[0], ukeJ0.rWrist[1] - ukeJ0.rElbow[1], ukeJ0.rWrist[2] - ukeJ0.rElbow[2]]);
  // Arto di uke su cui la destra di tori appoggia (serve per verificare che l'appoggio sia possibile).
  const ukeGripNow = resolveGrip({ actor: 'uke', joint: 'rWrist', mode: 'edge' }, { uke: { joints: ukeJ0 } });
  const lead = leadHandExtended(T, u, X, ukeShNow, prevLead, ukeFore, ukeGripNow);
  prevLead = lead.dir;
  const tw = lead.wrist;
  // La sinistra tiene SOPRA il gomito (Stenudd: «by the elbow — above it, not on or below it») e intanto lo
  // ruota: la punta passa da sotto, all'esterno, a sopra.
  // Rotazione del braccio di uke: la punta del gomito passa da sotto verso l'esterno, ma NON sopra. Oltre
  // meta' giro (roll > 0.5) il gomito finisce piu' in alto del polso, mentre il PDF (passaggio 4) dice
  // «uke's wrist will be slightly higher than his elbow»: misurato, con roll fino a 0,7 il gomito arrivava
  // 15 cm sopra il polso.
  const roll = r3(0.1 + 0.4 * u);
  // Il piede DIETRO (il sinistro) non fa passi, ma ruota sul posto insieme al bacino. Non e' una scelta di
  // stile: tenendolo fermo anche di orientamento, con il bacino che gira di 50 gradi dall'altra parte, l'anca
  // sinistra arriva a 97 gradi di rotazione esterna (massimo osservato nel campione: 55, refs/limiti.csv) ed
  // e' quella la gamba che "si arriccia su se stessa". Ruotando con il bacino, l'apertura del piede rispetto
  // al bacino resta quella dell'hanmi (45 gradi) per tutto il giro. DA CONFERMARE con l'istruttore.
  const tFeet = {
    r: pivot(tR2, Math.round(tR2[3] + FOOT_TURN * u ** 1.7)),
    l: pivot(tL1, Math.round(tL1[3] + TURN_DEG * u)),
  };
  const ukeLean = ukeLean0;
  const ukeHip = ukeHip0;
  const UP = UB(0, 0, UKE_YAW);
  const freeTo = at3(UP, 0.2, 0.52, r3(lerpN(0.78, 0.2, u * u)));
  const freeHand = UKE_FREE0.map((v, i) => r3(v + (freeTo[i] - v) * u * u));
  // Dalla meta' in poi uke ha mollato: il suo polso viene messo a contatto con quello di tori (musubi), nella
  // direzione in cui prosegue il suo braccio verso la spalla, a 10 cm fra i due giunti. Prima di cosi' la presa
  // reggeva da sola; dopo si staccava (misurati 16 cm), perche' a piedi fermi il braccio non ci arriva piu'.
  const held = t <= T_MID;
  // Mano sinistra durante la prima meta': sale verso il gomito di uke restando a portata del braccio di tori
  // (dichiarare la presa qui la lasciava a 29 cm dal gomito, cioe' staccata).
  const uElbowNow = buildActorPose(ukeStand(UB(0, 0, UKE_YAW), ukeLean, -12, { hip: ukeHip, feet: { r: uR0, l: uL1 }, elbow: { r: elbowRoll(T, roll) } }), 'uke').joints.rElbow;
  // La sinistra non parte a cercare il gomito (indicazione dell'istruttore): resta davanti al centro e ci
  // arriva PORTATA dalla rotazione, ma ci arriva in modo continuo, non di colpo. Senza questo avvicinamento la
  // mano restava a 54 cm dal gomito fino a meta' tecnica e poi lo raggiungeva in 40 ms (34 cm di salto).
  // Il punto di presa e' poco sopra il gomito (Stenudd: «by the elbow — above it, not on or below it»).
  const toElbow = [uElbowNow[0], r3(uElbowNow[1] - 0.08), uElbowNow[2]];
  const kL = Math.min(1, (u / U_MID) ** 1.5);
  const guardLeft = guardL(T, X);
  const toriLeftApproach = guardLeft.map((v, i) => r3(v + (toElbow[i] - v) * kL));
  let ukeWrist = null;
  if (!held) {
    const sh = buildActorPose(ukeStand(UB(0, 0, UKE_YAW), ukeLean, -12, { hip: ukeHip, feet: { r: uR0, l: uL1 } }), 'uke').joints.rShoulder;
    const d = [sh[0] - tw[0], sh[1] - tw[1], sh[2] - tw[2]];
    const l = Math.hypot(...d) || 1;
    ukeWrist = tw.map((v, i) => r3(v + (d[i] / l) * 0.08));
  }
  // Prono-supinazione della destra, dichiarata (regola 15, breakdown dell'istruttore): durante l'uscita e
  // il giro la mano arriva con il palmo rivolto al proprio volto, verticale, cioe' 90; quando la presa si
  // allenta ruota «a ventaglio verso l'interno circa 90 gradi», con il POLLICE verso l'interno e il MIGNOLO
  // verso l'esterno, cioe' pronando da 90 fino al fondo corsa 180, dove il palmo torna parallelo al
  // pavimento ed e' il lato del mignolo a toccare il polso di uke.
  // Prima il palmo veniva dedotto dalla geometria dell'appoggio (edgePalmGeom / gripHandFrame) e chiedeva
  // 243 gradi, 63 oltre il fondo corsa: una posa che non esiste. Da li' venivano sia la mano che girava
  // senza rispettare le regole sia il gomito alzato, perche' il solutore delle prese alza il gomito quando
  // e' l'unico modo di rendere raggiungibile l'orientamento chiesto alla mano.
  const pronNow = held ? 90 : Math.round(lerpN(90, 180, Math.min(1, (t - T_MID) / (CUT_TURN_END - T_MID))));
  const baseElbowR = toriReadyElbow(T).r;
  // La posa con il gomito di partenza serve solo a leggere i giunti del braccio, su cui si calcola il palmo:
  // la direzione del gomito non sposta spalla e polso.
  const tJ0 = buildActorPose(toriStand(T, { ...X, feet: tFeet, knee: toriKnees(tFeet, T),
    hands: { r: tw, ...(held ? { l: toriLeftApproach } : {}) },
    elbow: { r: baseElbowR, l: [r3(T.l[0] * 0.75), -0.6, r3(T.l[1] * 0.75)] } }), 'tori').joints;
  const rPalm = palmAtPronation(tJ0, 'r', pronNow);
  // Nota: passare al solutore delle prese il lato di appoggio che realizzerebbe il palmo voluto NON
  // funziona, provato e misurato. gripHandFrame lo prende come preferenza e poi lo RUOTA (gamma) per far
  // combaciare il polso con quello imposto dal keyframe, quindi l'orientamento finale lo decide la
  // posizione del polso, non il lato. E' il limite del builder a keyframe su questo punto: la posizione del
  // polso e l'orientamento della mano non si possono imporre tutti e due, e qui il polso vince.
  const rElbowDir = baseElbowR;
  kf(t, u === 0 ? 'Il bacino comincia a ruotare: il braccio di uke, alto, comincia a scendere'
    : u < 1 ? 'Il bacino ruota sul proprio asse: la mano scende tagliando, uke si sbilancia e cerca terra con la mano libera'
      : 'Il bacino ha ruotato di 90 gradi: uke e\' sbilanciato, la mano libera verso terra',
  toriStand(T, { ...X, feet: tFeet, knee: toriKnees(tFeet, T), // il piede segue il bacino, non lo precede
    hands: { r: tw, ...(held ? { l: toriLeftApproach } : {}) },
    elbow: { r: rElbowDir, l: [r3(T.l[0] * 0.75), -0.6, r3(T.l[1] * 0.75)] },
    // Finche' uke tiene, la destra di tori e' ancora la MANO PRESA, non una mano che appoggia: dichiarare qui
    // l'appoggio di taglio chiede al polso una prono-supinazione di 261 gradi (su un massimo di 175), cioe' una
    // posa che non esiste. Ha pero' gia' il palmo che avra' appoggiata (edgePalmGeom, ricavato dall'arto di
    // uke): il palmo quindi non ruota insieme al bacino, e al passaggio non deve girare su se stesso.
    // Mentre uke tiene, la destra non appoggia niente: il palmo e' DICHIARATO e segue il breakdown
    // (regola 15), cioe' arriva verticale rivolto al proprio volto. Quando uke molla, la mano appoggia di
    // taglio sul polso di uke e l'orientamento lo decide il solutore delle prese: li' il palmo dichiarato
    // non si puo' imporre senza rompere l'appoggio, perche' con il palmo parallelo al pavimento il bordo
    // del mignolo e' LATERALE e la mano non puo' stare sopra l'arto. Vedi la nota in fondo al file.
    hand: { r: held ? { state: 'tegatana', palm: rPalm } : toriHold(0, T, 'edge', -0.3).r, l: held
      ? { state: 'open', palm: palmDir(T, [0, 1, 0]) } // accoglie salendo: la presa si dichiara quando ci arriva
      : toriHold(roll, T).l } }),
  ukeStand(UP, ukeLean, -12, { hip: ukeHip, feet: { r: uR0, l: uL1 }, hands: { l: freeHand, ...(ukeWrist ? { r: ukeWrist } : {}) },
    elbow: { r: elbowRoll(T, roll) },
    // Dopo il rilascio la mano di uke resta aperta con il palmo in su (dichiararlo serve anche a poter
    // verificare il suo polso: senza palmo l'orientamento della mano non e' definito dalla posa).
    hand: { r: held ? ukeR_onToriWrist : { state: 'open', palm: [0, 1, 0] }, l: 'open' } }),
  t === T_T1 ? {} : { minor: true });
  ukeReach(tw, 0.47, false, false, 88);
  const k = kfs.at(-1);
  ueRoot = k.uke.root; ueYaw = k.uke.yaw; ueLean = k.uke.lean[0]; ueHip = k.uke.hip;
}

// Stato a fine giro: il bacino di tori ha ruotato di 90 gradi restando dov'era; uke e' sui piedi dell'attacco.
const CE_ROOT = T2.root;
const CE_YAW = EXIT_YAW + TURN_DEG;
const CE_R = pivot(tR2, tR2[3] + FOOT_TURN);
const CE_L = pivot(tL1, tL1[3] + TURN_DEG); // il piede dietro ha ruotato sul posto insieme al bacino
const UE = (dLat = 0, dFwd = 0, dYaw = 0) => frame(at(frame(ueRoot, ueYaw), dLat, dFwd), ueYaw + dYaw);
const ueFeet = () => ({ r: uR0, l: uL1 }); // uke non fa passi fino alla caduta
// ------------------------------------------------------------------ 4. taglio, poi irimi
// Dove finisce uke: a faccia in giu', con il bacino poco dietro a dove stava in piedi (le ginocchia
// restano li', il corpo si allunga in avanti scendendo); la testa arriva vicino ai piedi di tori; braccio
// destro disteso in diagonale (avanti e verso destra, ~135 gradi dal corpo), come nel video.
// Uke cade in avanti dai piedi dell'attacco, che non ha mai mosso: le ginocchia restano dov'erano i piedi e il
// corpo si allunga in avanti, nella direzione in cui era piegato.

// Il taglio va verso la destra di tori (-x): uke scende li', di lato rispetto a dove stava.
const Ud = frame([-0.32, 0.38], UKE_YAW);
const ukeDown = (wristY, armK = 1) => ({
  root: Ud.root, yaw: UKE_YAW, hip: 0.16, lean: [88, 0], twist: 0,
  // A faccia in giu' le punte dei piedi guardano all'indietro (lontano dalla testa): +180 rispetto al corpo.
  feet: { r: foot(Ud, -0.12, -0.83, 180), l: foot(Ud, 0.14, -0.81, 200) }, knee: { r: [0, -1, 0], l: [0, -1, 0] },
  hands: { r: at3(Ud, -0.18 - 0.39 * armK, 0.47 + 0.39 * armK, wristY), l: at3(Ud, 0.3, 0.62, 0.09) }, elbow: { r: [0, 1, 0] },
  hand: { r: { state: 'open', palm: [0, -1, 0] }, l: { state: 'open', palm: [0, -1, 0] } },
});
// Tori in ginocchio perpendicolare al braccio, dal lato dei fianchi di uke: ginocchio sinistro vicino
// all'ascella, destro verso il polso (riferimento di uke: braccio a = (-0.707, +0.707), lato tori n = (-0.707, -0.707)).
const kneeL = at(Ud, -0.35, 0.47);
const kneeR = at(Ud, -0.583, 0.703);
const Tk = frame(at(Ud, -0.65, 0.4), UKE_YAW + 45 - 360);

// Il taglio e' gia' avvenuto con la torsione del bacino (PDF 3-4): qui resta solo il passo verso uke.
// Dall'irimi in poi uke ha mollato la presa e la destra di tori si appoggia sul suo polso, di palmo, senza
// afferrare (PDF 4: «toward the end of the cut grab uke's wrist and elbow securely» - noi appoggiamo, non afferriamo:
// la destra di tori non afferra mai, indicazione dell'istruttore).
const tR2c = CE_R;
const tL1c = CE_L;
// SOLO DOPO, irimi: ~0,45 m in avanti verso uke; entra il destro (resta un po' aperto), poi il sinistro.
const IRIMI_YAW = CE_YAW + 6;
const Ti = frame(at(frame(CE_ROOT, CE_YAW), 0, 0.45), IRIMI_YAW); // irimi: 45 cm in avanti nella direzione raggiunta
const tR3 = foot(Ti, -0.26, 0.24, -30);
const tL3 = foot(Ti, 0.26, -0.22, 40);

// Uke resta sui piedi dell'attacco anche nell'irimi: continua a scendere (il bacino cala, il busto si piega) e
// il suo polso viene tenuto ALTO, sopra la spalla, come chiede il criterio Nishio. Prima questi due keyframe lo
// spostavano a mano e gli mettevano il polso 35 cm sotto la spalla: il contrario della tecnica.
for (const [t, k, lean, hip, wristY] of [[at_t(2.42), 0.5, 78, 0.52, 0.86], [at_t(2.62), 1, 84, 0.42, 0.74]]) {
  const Tr = frame([r3(CE_ROOT[0] + (Ti.root[0] - CE_ROOT[0]) * k), r3(CE_ROOT[1] + (Ti.root[1] - CE_ROOT[1]) * k)],
    Math.round(CE_YAW + (IRIMI_YAW - CE_YAW) * k));
  const UP = UB(0, 0, UKE_YAW);
  const uPose = ukeStand(UP, lean, -12, { hip, feet: ueFeet(), hands: { l: at3(UP, 0.2, 0.52, 0.12) },
    elbow: { r: elbowRoll(Tr, 0.7) }, hand: { r: 'open', l: 'open' } });
  const sh = buildActorPose(uPose, 'uke').joints.rShoulder;
  // Polso di uke davanti alla sua spalla e piu' in alto di essa; la mano di tori ci si appoggia sopra.
  const uw = [r3(sh[0] + Tr.f[0] * 0.3), r3(wristY), r3(sh[2] + Tr.f[1] * 0.3)];
  uPose.hands.r = uw;
  kf(t, k < 1 ? 'Irimi: il piede destro entra verso uke, che continua a scendere'
    : 'Irimi: tori e\' entrato; uke e\' sceso, il braccio resta alto ed esteso lontano dal corpo di tori',
  toriStand(Tr, { hip: r3(0.8 - 0.02 * k), lean: [Math.round(10 + 8 * k), 0], twist: 0,
    feet: { r: k < 1 ? midStep(tR2c, tR3, 0.06, 0.5) : tR3, l: tL1c },
    hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) }),
  uPose, k < 1 ? { minor: true } : {});
}

// ------------------------------------------------------------------ 5. uke a terra, tori gira e scende
// Uke sulle ginocchia, poi sulle mani, poi a faccia in giu'. Tori segue con il sinistro, poi ruota a
// destra sul piede destro (il sinistro gira dietro) per mettersi perpendicolare al braccio di uke.
T = Ti;
const ukeKneel = (k, lean, hip, wrist) => ({
  root: at(Ud, 0, -0.02 - 0.1 * (1 - k)), yaw: UKE_YAW, hip, lean: [lean, 0], twist: -6,
  kneel: { r: at(Ud, -0.12, -0.06 - 0.1 * (1 - k)).concat([UKE_YAW]), ...(k > 0.5 ? { l: at(Ud, 0.12, -0.08).concat([UKE_YAW]) } : {}) },
  ...(k > 0.5 ? {} : { feet: { l: foot(Ud, 0.16, -0.45, 30) } }),
  hands: { ...(wrist ? { r: wrist } : {}), l: at3(Ud, 0.2, 0.5, 0.06) }, elbow: { r: [0, 1, 0] },
  // Il gomito resta girato in alto (ikkyo): tori lo controlla da sopra.
  hand: { r: 'open', l: { state: 'open', palm: [0, -1, 0] } },
});
kf(at_t(2.85), 'Il sinistro segue; uke scende su un ginocchio',
  toriStand(T, { hip: 0.74, lean: [34, 0], twist: -6, feet: { r: tR3, l: tL3 }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) }),
  // La destra di tori resta appoggiata (di palmo) sul polso di uke, senza afferrare, per tutta la caduta.
  ukeKneel(0.3, 62, 0.5, at3(T, -0.26, 0.34, 0.66)), { minor: true });

// Meta' della discesa: anche qui senza un keyframe il polso di tori si staccava da quello di uke (14,5 cm).
kf(at_t(3.05), 'Uke scende sulle mani; tori comincia a ruotare sul piede destro',
  toriStand(T, { hip: 0.73, lean: [35, 0], twist: -4, feet: { r: pivot(tR3, -35), l: tL3 }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) }),
  ukeKneel(0.65, 70, 0.46, at3(T, -0.28, 0.32, 0.58)), { minor: true });

// Rotazione a meta': perno sul destro, il bacino guarda verso il braccio di uke.
const Tt = frame(at(frame(tR3, -75), 0.22, -0.24), -75);
const tL4 = foot(Tt, 0.24, -0.22, 20);
kf(at_t(3.25), 'Uke sulle mani e sulle ginocchia; tori ruota sul piede destro verso il braccio',
  { root: Tt.root, yaw: Tt.yaw, hip: 0.72, lean: [36, 0], twist: 0, feet: { r: pivot(tR3, -75), l: tL4 }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) },
  // Come nel video: il braccio destro di uke resta disteso, tirato in alto e verso tori (alla destra di uke).
  ukeKneel(1, 76, 0.42, at3(Ud, -0.4, 0.7, 0.7)));

// Meta' della discesa a terra: senza questi due keyframe i polsi, interpolati in linea retta su due archi diversi,
// arrivavano a 16,5 cm (contatto rotto). Tori e' ancora in piedi: scende dopo.
kf(at_t(3.35), 'Uke scende a terra, tori lo accompagna',
  { root: Tt.root, yaw: Tt.yaw, hip: 0.68, lean: [40, 0], twist: 0, feet: { r: pivot(tR3, -75), l: tL4 }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) },
  ukeKneel(1, 78, 0.38, at3(Ud, -0.42, 0.72, 0.64)), { minor: true });

kf(at_t(3.45), 'Uke si allunga a terra; tori lo segue ancora in piedi',
  { root: Tt.root, yaw: Tt.yaw, hip: 0.54, lean: [52, 0], twist: 0, feet: { r: pivot(tR3, -75), l: tL4 }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) },
  ukeKneel(1, 82, 0.3, at3(Ud, -0.45, 0.74, 0.5)), { minor: true });

// ------------------------------------------------------------------ 6. controllo (osae)
const tRk = foot(Tk, -0.2, 0.14, 0);
kf(at_t(3.7), 'Uke a faccia in giu\', braccio disteso; tori scende con il ginocchio sinistro',
  { root: Tk.root, yaw: Tk.yaw, hip: 0.46, lean: [60, 0], twist: 0, kneel: { l: kneeL.concat([Tk.yaw]) },
    feet: { r: tRk }, knee: { r: [Tk.f[0], 0.6, Tk.f[1]] }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) },
  ukeDown(0.24, 0.85));

kf(at_t(4.2), 'Osae: ginocchio sinistro vicino all\'ascella, destro vicino al polso',
  { root: Tk.root, yaw: Tk.yaw, hip: 0.4, lean: [62, 0], twist: 0,
    kneel: { l: kneeL.concat([Tk.yaw]), r: kneeR.concat([Tk.yaw]) }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) },
  ukeDown(0.1));

kf(at_t(4.7), 'Osae: controllo mantenuto',
  { root: Tk.root, yaw: Tk.yaw, hip: 0.39, lean: [64, 0], twist: 0,
    kneel: { l: kneeL.concat([Tk.yaw]), r: kneeR.concat([Tk.yaw]) }, hand: toriHold(1, null, 'flat', 0.3, [0, 1, 0], PALM_W) },
  ukeDown(0.1));

// ------------------------------------------------------------------ fasi e regole (verificate da build:poses)
// source: observed = misurato sul video, inferred = ricavato dal video con ipotesi (tempi x1,15),
// authored = indicazione dell'istruttore o scelta nostra. I confini coincidono con keyframe, trovati per istante.
// Livelli di evidenza delle fasi (vedi EVIDENCE_LEVELS in src/rig/phases.js). Una fase ha UN livello, e deve
// essere quello dell'anello piu' debole: se la sequenza viene dalle fonti ma i tempi dal video e qualche
// soglia e' una nostra stima, il livello e' source_derived, non source_explicit.
const DAL_VIDEO = { level: 'video_observed', note: 'video di kihon del 6° kyu del dojo, tempi x1,15 (riferimento di lavoro, non incluso)' };
const VIDEO = DAL_VIDEO.note;
const ISTRUTTORE = 'indicazione dell\'istruttore';
const idAt = (t, id) => { kfs.find((k) => k.t === t).id = id; };
[[0, 'start'], [T0, 'grab'], [at_t(0.95), 'exit-end'], [T_MID, 'turn-mid'], [T_T1, 'turn-end'], [at_t(2.62), 'irimi-end'],
  [at_t(3.7), 'down'], [at_t(4.7), 'end']].forEach(([t, id]) => idAt(t, id));
const kt = (id) => kfs.find((k) => k.id === id).t;
// Contatti, uno per coppia e per fase: chi tocca cosa, in che stato, e a che distanza (vedi "Stati di
// contatto" in src/rig/phases.js). La presa di uke sul polso destro di tori e' lo stesso contatto che poi
// viene MOLLATO (regola 14 dell'istruttore: «uke quando la mano si mette di taglio molla ovviamente la
// presa»): prima era implicito nei keyframe e non lo verificava niente.
// MUSUBI (indicazione dell'istruttore): dalla presa in poi i due polsi non si staccano mai, mollata o no.
const MUSUBI = { min: 0.05, max: 0.13 };
const MUSUBI_FLAT = { min: 0.05, max: 0.16 };
const UKE_GRIP = (window) => ({ a: 'tori.rWrist', b: 'uke.rWrist', state: 'engaged', by: 'uke.r', grip: true, ...window });
const UKE_RELEASED = (window) => ({ a: 'tori.rWrist', b: 'uke.rWrist', state: 'released', by: 'uke.r', ...window });
const R_EDGE = { a: 'tori.rWrist', b: 'uke.rWrist', state: 'engaged', by: 'tori.r', mode: 'edge' };
const R_FLAT = { a: 'tori.rWrist', b: 'uke.rWrist', state: 'engaged', by: 'tori.r', mode: 'flat' };
const L_ELBOW = { a: 'tori.lWrist', b: 'uke.rElbow', state: 'engaged', by: 'tori.l', grip: true };
// Braccio di gesso: la piega del gomito resta quella della guardia (GUARD_FLEX = 75), con +-10 gradi.
const ARM_STRAIGHT = { actor: 'tori', limb: 'r', minDeg: GUARD_FLEX - 10, maxDeg: GUARD_FLEX + 10 };
// Quando la mano accompagna il polso di uke il gomito SI APRE UN PO' e punta verso il basso (indicazione
// dell'istruttore): la piega scende dai 75 gradi della guardia fino a ~45 (braccio piu' esteso, mai teso).
const ARM_LANDING = { actor: 'tori', limb: 'r', minDeg: 45, maxDeg: GUARD_FLEX + 18 };
// SAGOMA: le braccia di tori non escono lateralmente da tra le spalle (istruttore; Stenudd: «all through the
// technique you keep your hands in front of you… to be able to use power from your center, tanden»). Margine 3 cm.
const SAGOMA = [{ actor: 'tori', side: 'r', margin: 0.03 }, { actor: 'tori', side: 'l', margin: 0.03 }];
// STRUTTURA DI UKE, due criteri presi dalle fonti e verificati fotogramma per fotogramma:
//  - Yurusu (Nishio): «The uke's shoulder must end up LOWER than their own wrist… If the uke's shoulder slides up
//    above the line of their wrist, the power transfer breaks instantly.»
//  - PDF, passaggio 4: «Uke's wrist will be slightly higher than his elbow.»
const UKE_STRUCTURE = [
  { actor: 'uke', above: 'rWrist', below: 'rShoulder' },
  { actor: 'uke', above: 'rWrist', below: 'rElbow' },
];
// Limiti articolari verificati su entrambe le braccia di TUTTI E DUE. Prima erano controllati solo su tori, ed
// era il buco piu' grosso: il braccio manipolato e' quello di uke, cioe' proprio dove i limiti contano.
const GIUNTI = [{ actor: 'tori', limb: 'r' }, { actor: 'tori', limb: 'l' }, { actor: 'uke', limb: 'r' }, { actor: 'uke', limb: 'l' }];
// POLSI: i tre angoli del polso (prono-supinazione, flessione, deviazione) ora si misurano anche nel build,
// non solo in scripts/audit-joints.mjs: una mano con 75 gradi di deviazione su un massimo di 20 passava senza
// che nessuna regola se ne accorgesse (indicazione dell'istruttore: "ma sti vincoli li rispettiamo?").
const POLSI = [{ actor: 'tori', limb: 'r' }, { actor: 'tori', limb: 'l' }, { actor: 'uke', limb: 'r' }];
// La mano non gira su se stessa come una vite: quanto in fretta il palmo puo' ruotare attorno all'asse
// dell'avambraccio. 360 gradi/s = un giro al secondo, STIMA nostra (nessuna fonte): una prono-supinazione
// completa (175 gradi) nel tempo di mezzo respiro. Misurati 3652 gradi/s prima di questa regola.
const PRONO = (actor, limb) => ({ actor, limb, maxDegPerSec: 360 });
// Le gambe non si avvitano: rotazione assiale nei massimi osservati (Roaas 1982) e non piu' veloce di 150
// gradi/s (STIMA nostra: la rotazione del giro, 40 gradi in un secondo, sta larga dentro).
const GAMBE = [{ actor: 'tori', leg: 'r', maxRateDeg: 150 }, { actor: 'tori', leg: 'l', maxRateDeg: 150 }];
// Niente teletrasporti delle mani: 2,5 m/s e' gia' un movimento rapido per un kihon (misurati 7,4 m/s quando
// la sinistra saltava sul gomito).
const MANI_VELOCI = [{ actor: 'tori', joint: 'rWrist', max: 2.5 }, { actor: 'tori', joint: 'lWrist', max: 2.5 }];
// Il gomito di tori resta VERSO IL BASSO (istruttore): «il gomito di tori e' sempre verso il basso dopo
// l'uscita, di entrambi gli arti». E' la regola numero uno del braccio, e fino ad ora NESSUN controllo la
// misurava: il gomito destro e' stato a 4 cm sotto la spalla invece di 24 per giorni senza che niente lo
// segnalasse, perche' lo swivel del gomito lo sceglie il solutore delle prese e lo alza quando
// l'orientamento chiesto alla mano non e' raggiungibile tenendolo basso.
const GOMITI_GIU = [{ actor: 'tori', limb: 'r' }, { actor: 'tori', limb: 'l' }];
const FONTI = 'Stenudd ikkyo-aihanmi/gyakuhanmi, PDF shomenuchi ikkyo omote (nage initiates), Yurusu Aikido (Nishio); vedi refs/ikkyo_descrizioni.md';
// La sequenza viene dalle fonti e dall'istruttore, i tempi e le altezze dal video, qualche soglia e' nostra:
// l'anello piu' debole e' l'astrazione, quindi source_derived.
const DALLE_FONTI = { level: 'source_derived', note: `${FONTI}; tempi e altezze dal ${VIDEO}` };
// L'ultimo terzo non e' ancora ricostruito: il contatto fra i polsi si rompe (18,7 e 24,8 cm) e il passaggio
// del peso di uke a terra non e' modellato. I tempi vengono dal video, il movimento no.
const DA_RICOSTRUIRE = (cosa) => ({ level: 'needs_reference', note: `${cosa}. Tempi dal ${VIDEO}` });
phase('attacco', [kt('start'), kt('grab')], {
  actors: ['uke'],
  intent: 'uke entra con un passo lungo e afferra il polso destro di tori',
  evidence: DAL_VIDEO,
  noPenetration: true,
  // La presa non c'e' ancora e i due si avvicinano: la fase si chiude sul contatto.
  contact: [{ a: 'tori.rWrist', b: 'uke.rWrist', state: 'approaching', by: 'uke.r' }],
});
phase('uscita', [kt('grab'), kt('exit-end')], {
  intent: 'taisabaki in avanti e di lato (il sinistro passa avanti) mentre la mano presa gira (uke nagashi) e sale: il braccio di uke viene portato in alto ed esteso',
  noPenetration: true,
  contact: [UKE_GRIP(MUSUBI)],
  jointLimits: GIUNTI,
  withinShoulders: SAGOMA,
  wristLimits: POLSI,
  handTwistRate: [PRONO('tori', 'r')],
  legRotation: GAMBE,
  jointSpeed: MANI_VELOCI,
  evidence: DALLE_FONTI,
  elbowBelow: GOMITI_GIU,
  elbowBend: [ARM_STRAIGHT],
  planted: ['uke.r', 'uke.l'], // uke non fa passi: e' solo sbilanciato
  pelvisShift: [{ actor: 'tori', min: 0.08 }], // col piede dietro fermo il bacino non puo' andare lontano
});
phase('giro', [kt('exit-end'), kt('turn-mid')], {
  intent: 'il bacino di tori ruota di 90 gradi sul proprio asse, a piedi fermi che ruotano sul posto: il braccio di uke, tenuto esteso e parallelo ai fianchi, viene tagliato giu\' e uke perde l\'equilibrio fino a cercare terra con la mano libera',
  noPenetration: true,
  jointLimits: GIUNTI,
  withinShoulders: SAGOMA,
  wristLimits: POLSI,
  handTwistRate: [PRONO('tori', 'r')],
  legRotation: GAMBE,
  jointSpeed: MANI_VELOCI,
  turnRate: [{ actor: 'tori', min: 15, max: 110 }], // il bacino non si ferma e riparte a ogni keyframe
  evidence: DALLE_FONTI, after: ['uscita'],
  // La sinistra arriva al gomito solo nella fase dopo: prima era dichiarata e restava a 29 cm.
  contact: [UKE_GRIP(MUSUBI)],
  elbowBelow: GOMITI_GIU,
  elbowBend: [ARM_STRAIGHT],
  planted: ['tori.r', 'tori.l', 'uke.r', 'uke.l'], // nessuno fa passi: il bacino gira sul posto
  pelvisShift: [{ actor: 'tori', max: 0.05 }], // il centro del bacino resta fermo: non e' un perno sotto il piede
  footTurn: [{ actor: 'tori', foot: 'r', minDeg: 10 }], // il piede comincia appena: ruota come conseguenza del bacino, quindi resta indietro // ruota il SOLO piede davanti (90 gradi in tutto, a cavallo di giro e taglio); il sinistro resta fermo anche di orientamento
});
phase('taglio', [kt('turn-mid'), kt('turn-end')], {
  intent: 'uke ha perso la presa (Stenudd: a meta\' tecnica) e la destra di tori resta appoggiata di taglio sul suo polso, senza afferrare: il bacino finisce di ruotare e il braccio di uke scende, tenuto esteso e lontano dal corpo di tori',
  noPenetration: true,
  jointLimits: GIUNTI,
  withinShoulders: SAGOMA,
  wristLimits: POLSI,
  handTwistRate: [PRONO('tori', 'r')],
  legRotation: GAMBE,
  jointSpeed: MANI_VELOCI,
  turnRate: [{ actor: 'tori', min: 15, max: 110 }],
  evidence: DALLE_FONTI, after: ['giro'],
  // Qui cambia chi tiene chi: uke ha mollato (regola 14) e la destra di tori appoggia di taglio sullo stesso
  // polso. I due polsi restano uniti lo stesso: mollare non e' staccarsi.
  contact: [UKE_RELEASED(MUSUBI), R_EDGE, L_ELBOW],
  elbowBelow: GOMITI_GIU,
  elbowBend: [ARM_LANDING],
  planted: ['tori.r', 'tori.l', 'uke.r', 'uke.l'],
  pelvisShift: [{ actor: 'tori', max: 0.05 }],
  footTurn: [{ actor: 'tori', foot: 'r', minDeg: 60 }], // qui il piede recupera: il grosso dei 90 gradi avviene adesso
  // La sinistra, presa sopra il gomito, lo fa ruotare: la punta passa all'esterno e poi in alto (ikkyo).
  limbRoll: [{ actor: 'uke', limb: 'r', minDeg: 30 }],
});
phase('irimi', [kt('turn-end'), kt('irimi-end')], {
  intent: 'solo dopo la torsione: entra il piede destro e tori avanza verso uke; uke ha mollato e la destra di tori si appoggia di palmo sul suo polso, senza afferrare',
  contact: [UKE_RELEASED(MUSUBI_FLAT), R_FLAT, L_ELBOW],
  jointLimits: GIUNTI,
  jointAbove: UKE_STRUCTURE,
  evidence: DALLE_FONTI, after: ['taglio'],
  pelvisShift: [{ actor: 'tori', min: 0.3 }],
});
phase('caduta', [kt('irimi-end'), kt('down')], {
  intent: 'uke scende sulle ginocchia, poi sulle mani, poi a faccia in giu\'; tori ruota e lo segue, destra di palmo sul polso (senza afferrare), sinistra sopra il gomito',
  contact: [UKE_RELEASED(MUSUBI_FLAT), R_FLAT, L_ELBOW],
  jointLimits: GIUNTI,
  jointAbove: UKE_STRUCTURE,
  evidence: DA_RICOSTRUIRE('la caduta di uke non e\' ricostruita: il passaggio del peso a terra non e\' modellato e il contatto fra i polsi si rompe a 24,8 cm'), after: ['irimi'],
});
phase('osae', [kt('down'), kt('end')], {
  intent: 'controllo a terra: ginocchio sinistro vicino all\'ascella, destro vicino al polso; la destra di palmo sul polso, senza afferrare',
  contact: [UKE_RELEASED(MUSUBI_FLAT), R_FLAT, L_ELBOW],
  jointLimits: GIUNTI,
  evidence: DA_RICOSTRUIRE('l\'immobilizzazione non e\' ricostruita: manca il riferimento per ginocchia, peso e angolo del braccio'), after: ['caduta'],
});

writeSpec('tachi.katate-dori-ai-hanmi.ikkyo.spec.json', {
  schemaVersion: 1,
  id: 'tachi.katate-dori-ai-hanmi.ikkyo',
  kind: 'combo',
  variant: 'omote',
  status: 'draft',
  title: 'Katate-dori ai-hanmi – Ikkyo (omote)',
  note: 'Kihon, generato da web/scripts/authoring/ikkyo-omote.mjs (modificare li\'). Tempi e altezze ricavati da un video di kihon del 6° kyu del dojo (riferimento di lavoro, non incluso nel repository): la mano presa resta bassa al fianco di tori durante uscita e rotazione dei fianchi, poi il braccio di uke sale davanti al viso di tori; taglio a piedi fermi con il braccio di uke al fianco (il piede destro ruota verso l\'esterno), solo dopo irimi. La destra di tori non afferra mai: si libera dalla presa per rotazione di bacino e polso e si appoggia sul polso di uke (di taglio fino al taglio, poi di palmo); la sinistra afferra il gomito di uke e lo ruota verso l\'alto prima del taglio. Variante con resistenza: tachi.katate-dori-ai-hanmi.ikkyo.resistenza. Chiusura da rivedere.',
  actors: ['tori', 'uke'],
  invariants: { noGrip: ['tori.r'] }, // la destra di tori non afferra mai (indicazione dell'istruttore)
  phases,
  keyframes: kfs,
  camera: [4.2, 2.3, 0.8],
});
