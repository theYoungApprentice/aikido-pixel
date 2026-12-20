// Genera il modello cinematico degli attori in URDF, per il risolutore di traiettoria (Drake).
// Uso: node solver/make-urdf.mjs    ->  solver/models/tori.urdf, solver/models/uke.urdf
//
// Perche' generato e non scritto a mano: le misure del corpo stanno gia' in data/bodies/*.json (estratte dai
// modelli MPFB) e i raggi delle capsule in web/src/rig/collision.js. Scrivere l'URDF a mano creerebbe una
// seconda fonte di verita' che diverge alla prima modifica.
//
// CONVENZIONI
//  - Il viewer e il builder a keyframe usano Y-alto (Three.js); l'URDF e Drake usano Z-alto. Qui si converte:
//    (x, y, z)_three -> (x, -z, y)_drake. La conversione inversa sta nell'esportazione delle pose.
//  - I giunti a piu' gradi di liberta' (spalla, anca, tronco) diventano catene di giunti revolute con link
//    senza massa in mezzo: l'URDF non ha giunti sferici. L'ordine degli assi e' quello delle convenzioni
//    cliniche usate nelle nostre fonti (flessione, abduzione/adduzione, rotazione assiale).
//  - I limiti sono quelli gia' documentati nel progetto, con la loro provenienza:
//      gambe e anca            Roaas & Andersson 1982, massimi osservati nel campione (refs/limiti.csv)
//      gomito, polso           Zwerus 2019 / Fan 2019 (refs/spalla_braccio/), come in web/src/rig/arm.js
//      spalla                  modelli OpenSim Rajagopal2016 (refs/limiti_osim_estratti.csv): sono limiti di
//                              un modello di simulazione, non misure su soggetti; i nostri valori precedenti
//                              erano stime senza fonte. Il vincolo VERO della spalla (il range di rotazione
//                              assiale dipende dall'elevazione: reach cone, Baerlocher & Boulic 2001) non e'
//                              esprimibile in URDF e va aggiunto come vincolo del problema.
//      tronco                  somma dei tratti in refs/ampiezze_colonna.csv, arrotondata per difetto.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODIES, PARENT } from '../web/src/rig/skeleton.js';
import { BODY_RADII } from '../web/src/rig/collision.js';
import { wristAngles, ARM_LIMITS } from '../web/src/rig/arm.js';

const out = join(dirname(fileURLToPath(import.meta.url)), 'models');
const DEG = Math.PI / 180;
const r4 = (n) => Math.round(n * 10000) / 10000;
/** Da Y-alto (Three.js) a Z-alto (URDF/Drake). */
const toZup = (p) => [r4(p[0]), r4(-p[2]), r4(p[1])];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(...a);

// Limiti articolari in gradi: [min, max] e la provenienza (finisce come commento nell'URDF).
const L = {
  trunkFlex: [-30, 60, 'refs/ampiezze_colonna.csv, somma dei tratti (prudente)'],
  trunkSide: [-35, 35, 'refs/ampiezze_colonna.csv'],
  trunkRot: [-45, 45, 'refs/ampiezze_colonna.csv'],
  shoulderFlex: [-90, 180, 'OpenSim Rajagopal2016 arm_flex, esteso in flessione'],
  shoulderAdd: [-120, 90, 'OpenSim Rajagopal2016 arm_add'],
  shoulderRot: [-90, 90, 'OpenSim Rajagopal2016 arm_rot (era una stima nostra)'],
  elbowFlex: [0, 150, 'OpenSim Rajagopal2016 elbow_flex; il minimo 8 di arm.js NON e\' anatomico (lo dice arm.js stesso): serve al builder JS per tenere definito il piano di flessione da cui ricava la torsione dell\'omero. Qui l\'omero ha un giunto suo, quindi il braccio puo\' stendersi'],
  // Polso e prono-supinazione: presi da ARM_LIMITS (web/src/rig/arm.js), che e' anche la tabella con cui
  // l'animazione viene verificata. Riscriverli qui creerebbe due numeri per lo stesso limite: era gia'
  // successo con la prono-supinazione (180 qui, 175 la', cioe' il modello concedeva 5 gradi che il
  // controllo segnalava come violazione).
  forearmPron: [...ARM_LIMITS.pronation, 'ARM_LIMITS.pronation (arm.js): arco pronazione+supinazione, somma dei passivi di Zwerus 2019. Il fondo corsa e\' il palmo parallelo al pavimento con il pollice all interno (istruttore, refs/ikkyo_descrizioni.md regola 13)'],
  wristFlex: [...ARM_LIMITS.wristFlex, 'ARM_LIMITS.wristFlex (arm.js): Fan 2019, estensione tenuta piu\' stretta dei dati'],
  wristDev: [...ARM_LIMITS.wristDev, 'ARM_LIMITS.wristDev (arm.js): Fan 2019 / Schiefer 2015'],
  hipFlex: [-35, 150, 'Roaas 1982, massimi osservati'],
  hipAbd: [-45, 55, 'Roaas 1982'],
  hipRot: [-50, 55, 'Roaas 1982 (interna 50, esterna 55)'],
  kneeFlex: [-10, 160, 'Roaas 1982'],
  ankleDorsi: [-55, 40, 'Roaas 1982'],
};

const AX = { x: '1 0 0', y: '0 1 0', z: '0 0 1' };

// Per ogni attore e giunto: il limite ANATOMICO voluto e l'offset dello zero con cui e' stato tradotto in
// limite di giunto. Lo consuma solver/audit_axes.py per verificare che il limite applicato dal risolutore
// corrisponda davvero a quello voluto: senza questo, il controllo dovrebbe riscrivere i numeri a mano e
// diventerebbe una seconda fonte di verita' che diverge alla prima modifica.
const ANATOMICAL = {};

function urdfFor(name) {
  const anat = {};
  ANATOMICAL[name] = anat;
  const b = BODIES[name];
  const R = b.rest;
  const lines = [];
  const p = (...s) => lines.push(...s); // piu' righe per chiamata
  p(`<?xml version="1.0"?>`);
  p(`<!-- Generato da solver/make-urdf.mjs: NON modificare a mano. Misure da data/bodies/${name}.json -->`);
  p(`<robot name="${name}" xmlns:drake="http://drake.mit.edu">`);
  // Materiale e inerzie: il problema e' cinematico, le masse servono solo perche' URDF le richiede.
  const inertial = (m = 1) => [
    `      <inertial><mass value="${m}"/>`,
    `        <inertia ixx="0.01" ixy="0" ixz="0" iyy="0.01" iyz="0" izz="0.01"/></inertial>`,
  ];

  /** Link con una capsula di collisione fra due punti (nel riferimento del link, origine nel primo). */
  const link = (nm, { capsule = null, mass = 1 } = {}) => {
    p(`  <link name="${nm}">`);
    p(...inertial(mass));
    if (capsule) {
      const [a, bb, radius] = capsule;
      const d = sub(bb, a);
      const l = len(d);
      const mid = a.map((v, i) => r4(v + d[i] / 2));
      // Orientamento della capsula: asse z del cilindro lungo il segmento.
      const yaw = Math.atan2(d[1], d[0]);
      const pitch = Math.atan2(Math.hypot(d[0], d[1]), d[2]);
      p(`    <collision><origin xyz="${mid.join(' ')}" rpy="0 ${r4(pitch)} ${r4(yaw)}"/>`);
      p(`      <geometry><drake:capsule radius="${radius}" length="${r4(Math.max(l, 0.01))}"/></geometry>`);
      p(`    </collision>`);
      p(`    <visual><origin xyz="${mid.join(' ')}" rpy="0 ${r4(pitch)} ${r4(yaw)}"/>`);
      p(`      <geometry><drake:capsule radius="${radius}" length="${r4(Math.max(l, 0.01))}"/></geometry>`);
      p(`    </visual>`);
    }
    p(`  </link>`);
  };

  /** Giunto revolute fra due link, con origine `xyz` (gia' Z-alto) e asse. */
  const joint = (nm, parent, child, xyz, axis, limit) => {
    const [lo, hi, src] = limit;
    // Il limite ANATOMICO di questo giunto: se e' passato da shifted() porta con se' l'offset dello zero,
    // altrimenti zero del giunto e zero anatomico coincidono.
    const zero = limit.length > 3 ? limit[3] : 0;
    anat[nm] = { anatomical: [r4(lo + zero), r4(hi + zero)], zeroOffset: r4(zero) };
    p(`  <!-- ${nm}: [${lo}, ${hi}] gradi - ${src} -->`);
    p(`  <joint name="${nm}" type="revolute">`);
    p(`    <parent link="${parent}"/><child link="${child}"/>`);
    p(`    <origin xyz="${xyz.join(' ')}" rpy="0 0 0"/>`);
    p(`    <axis xyz="${axis}"/>`);
    p(`    <limit lower="${r4(lo * DEG)}" upper="${r4(hi * DEG)}" effort="100" velocity="10"/>`);
    p(`  </joint>`);
  };
  /** Giunto fisso (per i link di appoggio). */
  const fixed = (nm, parent, child, xyz) => {
    p(`  <joint name="${nm}" type="fixed"><parent link="${parent}"/><child link="${child}"/>`);
    p(`    <origin xyz="${xyz.join(' ')}" rpy="0 0 0"/></joint>`);
  };

  /**
   * Catena di tre revolute (giunto sferico) con link senza massa in mezzo.
   * `axes` accetta sia i nomi 'x'|'y'|'z' sia versori espliciti [x, y, z].
   */
  const ball = (prefix, parent, child, xyz, limits, axes = ['y', 'x', 'z']) => {
    const mids = [`${prefix}_a`, `${prefix}_b`];
    const ax = (a) => (typeof a === 'string' ? AX[a] : a.map(r4).join(' '));
    link(mids[0], { mass: 0.01 });
    link(mids[1], { mass: 0.01 });
    joint(`${prefix}_1`, parent, mids[0], xyz, ax(axes[0]), limits[0]);
    joint(`${prefix}_2`, mids[0], mids[1], [0, 0, 0], ax(axes[1]), limits[1]);
    joint(`${prefix}_3`, mids[1], child, [0, 0, 0], ax(axes[2]), limits[2]);
  };

  const off = (j) => toZup(sub(R[j], R[PARENT[j]]));
  const seg = (j) => toZup(sub(R[j], R[PARENT[j]])); // estremita' del segmento nel riferimento del padre
  /** Versore. */
  const unit3 = (v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  /**
   * Riferimento del corpo, ricavato dalla posa di riposo invece che assunto.
   * Nella posa di riposo questo corpo guarda lungo -Y (la direzione del piede), non lungo -X: gli assi
   * scritti a mano come 'y' per la flessione valevano solo sotto l'assunzione sbagliata.
   * Da qui in poi gli assi dei giunti NON si prendono dal corpo ma dall'osso che muovono (limbAxes,
   * chainHinge): il corpo serve solo a decidere il VERSO (avanti, esterno) e il piano della flessione.
   */
  const lat = unit3(toZup(sub(R.rHip, R.lHip)));            // verso il lato destro del corpo
  const fwdRaw = toZup(sub(R.lToe, R.lAnkle));
  const fwd = unit3([fwdRaw[0], fwdRaw[1], 0]);             // avanti, sul piano orizzontale
  const FLEX_AXIS = lat;                                     // flessione attorno al medio-laterale
  const dot3 = (a, b2) => a[0] * b2[0] + a[1] * b2[1] + a[2] * b2[2];
  const neg = (v) => v.map((x) => -x);
  const orth3 = (v, ax) => { const d = dot3(v, ax); return v.map((x, i) => x - ax[i] * d); };
  /** Rotazione di v attorno al versore k di `ang` radianti (Rodrigues). */
  const rot3 = (v, k, ang) => {
    const kv = cross3(k, v);
    const kd = dot3(k, v);
    return v.map((x, i) => x * Math.cos(ang) + kv[i] * Math.sin(ang) + k[i] * kd * (1 - Math.cos(ang)));
  };
  const angDeg = (a, b2) => Math.acos(Math.max(-1, Math.min(1, dot3(a, b2)))) * 180 / Math.PI;
  /**
   * I tre assi di un giunto sferico (spalla, anca, tronco), RICAVATI dall'osso che muovono.
   *
   * Perche' non bastano gli assi anatomici del corpo. La posa di riposo di questi modelli non ha le braccia
   * lungo i fianchi: l'omero punta in diagonale verso il basso e verso l'esterno ([0,656 0,009 -0,755], cioe'
   * 41 gradi fuori dalla verticale). Con gli assi del CORPO, misurato da solver/audit_axes.py:
   *   shoulder_3 "rotazione assiale dell'omero"  asse a 41 gradi dall'omero: ruotandolo il gomito si
   *     spostava del 23% della lunghezza dell'omero, cioe' non era una torsione ma un'altra cerniera.
   *   shoulder_1 "flessione"                     asse a 49 gradi dall'omero invece che a 90.
   * E' lo stesso difetto gia' trovato sulla prono-supinazione (61 gradi) e sulla caviglia: un limite
   * articolare vincola l'angolo di un grado di liberta', quindi vale solo se quel grado di liberta' fa
   * davvero il movimento che il suo nome dichiara.
   *
   * `outward` e' la direzione verso l'esterno del corpo per quel lato (per il tronco: verso sinistra).
   * Il VERSO di ogni asse non e' assunto: si ruota l'osso di un angolo piccolo e si guarda dove va.
   */
  const limbAxes = (proxJoint, distJoint, outward) => {
    const bone = unit3(toZup(sub(R[distJoint], R[proxJoint])));
    let flex = unit3(orth3(FLEX_AXIS, bone));
    // + deve portare l'osso in AVANTI.
    if (dot3(rot3(bone, flex, 0.05), fwd) < dot3(bone, fwd)) flex = neg(flex);
    let abd = unit3(cross3(bone, flex));
    // + deve portare l'osso verso l'ESTERNO.
    if (dot3(rot3(bone, abd, 0.05), outward) < dot3(bone, outward)) abd = neg(abd);
    return [flex.map(r4), abd.map(r4), bone.map(r4)];
  };
  /**
   * Asse di una cerniera (gomito, ginocchio, caviglia) e angolo dei due segmenti nella posa di riposo.
   * L'asse e' perpendicolare a ENTRAMBI i segmenti, cosi' la flessione avviene nel loro piano: il piano del
   * CORPO non c'entra, perche' a braccio sollevato di lato il gomito non flette nel piano sagittale.
   * Quando i due segmenti sono quasi allineati (il ginocchio a riposo: 6,3 gradi) il loro piano non e'
   * definito e si ripiega sull'asse medio-laterale reso perpendicolare all'osso.
   * Restituisce anche `offset`: l'angolo di flessione gia' presente a q=0.
   */
  const chainHinge = (proxJoint, midJoint, distJoint) => {
    const p = unit3(toZup(sub(R[midJoint], R[proxJoint])));
    const b2 = unit3(toZup(sub(R[distJoint], R[midJoint])));
    let n = cross3(p, b2);
    if (Math.hypot(...n) < 0.3) n = orth3(FLEX_AXIS, b2);
    n = unit3(n);
    // + deve FLETTERE, cioe' aumentare l'angolo fra i due segmenti.
    if (angDeg(p, rot3(b2, n, 0.05)) < angDeg(p, b2)) n = neg(n);
    return { axis: n.map(r4), offset: angDeg(p, b2) };
  };
  /**
   * Limiti traslati perche' lo zero del GIUNTO non e' lo zero ANATOMICO.
   * A q=0 il gomito di questi modelli e' gia' flesso di 46,6 gradi, quindi il limite [0, 150] valeva in
   * realta' [47, 197]: il gomito non poteva stendersi e poteva iperflettersi di 47 gradi oltre il massimo
   * umano. Traslando di -offset, q=0 resta la posa di riposo e l'ANGOLO ANATOMICO resta dentro [lo, hi].
   */
  const shifted = (limit, offset) => [limit[0] - offset, limit[1] - offset,
    `${limit[2]}; traslato di ${offset.toFixed(1)} gradi perche' a q=0 l'articolazione e' gia' a quell'angolo (zero del rig != zero anatomico)`,
    offset];
  /**
   * Angoli di flessione e abduzione gia' presenti a q=0 per un arto, misurati dalla posa neutra della
   * clinica: arto lungo il tronco, verso il basso. L'omero di questi modelli parte a 41 gradi di abduzione,
   * quindi il limite [-120, 90] valeva in realta' [-79, 131].
   */
  const limbOffsets = (proxJoint, distJoint, outward) => {
    const bone = unit3(toZup(sub(R[distJoint], R[proxJoint])));
    const down = unit3(neg(toZup(sub(R.neck, R.pelvis))));
    return {
      flex: Math.atan2(dot3(bone, fwd), dot3(bone, down)) * 180 / Math.PI,
      abd: Math.asin(Math.max(-1, Math.min(1, dot3(bone, outward)))) * 180 / Math.PI,
    };
  };
  /**
   * Angoli del polso gia' presenti a q=0, misurati con la STESSA funzione che li misura nel resto del
   * progetto (arm.js, wristAngles): e' l'unico modo perche' il limite applicato al giunto e il limite
   * verificato sull'animazione siano la stessa grandezza. Si lavora in Y-alto, come arm.js.
   *
   * Quanto contano. A q=0 la prono-supinazione di questi modelli vale gia' 63 gradi, quindi il limite
   * [-5, 180] valeva in realta' [58, 243]: ecco perche' il controllo sul rig trovava la destra di tori a
   * 253 gradi di pronazione, cioe' 73 oltre il fondo corsa, con il risolutore che non segnalava niente (il
   * SUO giunto era dentro [-5, 180]). La mano a schermo girava oltre il fondo corsa, e il vincolo del
   * risolutore non poteva accorgersene perche' misurava un'altra grandezza.
   */
  const wristOffsets = (s) => {
    const nzY = (v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
    const subY = (a2, b2) => [a2[0] - b2[0], a2[1] - b2[1], a2[2] - b2[2]];
    const crY = (a2, b2) => [a2[1] * b2[2] - a2[2] * b2[1], a2[2] * b2[0] - a2[0] * b2[2],
                             a2[0] * b2[1] - a2[1] * b2[0]];
    const fore = nzY(subY(R[`${s}Wrist`], R[`${s}Elbow`]));
    // La cerniera del gomito come la ricava il resto del progetto: perpendicolare a omero e avambraccio.
    const hinge = nzY(crY(subY(R[`${s}Elbow`], R[`${s}Shoulder`]), subY(R[`${s}Wrist`], R[`${s}Elbow`])));
    const w = wristAngles(fore, hinge, nzY(b.hand[s].restAim), nzY(b.hand[s].restPalm), s);
    return { pron: w.pronation, flex: w.flex, dev: w.dev };
  };
  /**
   * Nota storica su `hingeAxis`, rimossa: era la prima versione di chainHinge, senza il controllo del verso
   * ne' il ripiego per i segmenti allineati, e veniva usata solo per la caviglia. Il difetto che risolveva:
   * nella posa di riposo il PIEDE punta lungo -Y (non lungo -Z come gamba e braccio), quindi l'asse `y`
   * scritto a mano era quasi PARALLELO al piede (|piede . asse| = 0,89) e la caviglia non lo muoveva: tutto
   * il suo arco (-55..40) cambiava l'angolo gamba-piede solo da 64,8 a 75,5 gradi, dove i bersagli ne
   * chiedono 86-106. La caviglia restava percio' a fondo corsa in 31 fotogrammi su 31 e l'errore finiva su
   * ginocchio e anca. Ora lo stesso lo fa chainHinge, per TUTTE le cerniere.
   */

  // ---- tronco
  link('pelvis', { capsule: [[0, 0, 0], seg('spine'), BODY_RADII.torsoDepth] });
  link('chest', { capsule: [[0, 0, 0], seg('neck'), BODY_RADII.torsoDepth] });
  // Il tronco: il torace sta SOPRA il bacino. Gli assi sono ricavati dall'osso spine->neck, che e' il
  // segmento che questo giunto muove, e il verso e' verificato ruotandolo (limbAxes).
  ball('trunk', 'pelvis', 'chest', off('spine'), [L.trunkFlex, L.trunkSide, L.trunkRot],
    limbAxes('spine', 'neck', neg(lat)));
  link('head', { capsule: [[0, 0, 0], [0, 0, r4(BODY_RADII.head)], BODY_RADII.head] });
  fixed('neck_fixed', 'chest', 'head', off('neck'));

  for (const s of ['l', 'r']) {
    const S = s === 'l' ? 'left' : 'right';
    const OUT = s === 'l' ? neg(lat) : lat; // verso l'esterno del corpo per questo lato
    // ---- braccio: spalla (3) + gomito (1) + avambraccio (1) + polso (2)
    link(`${S}_upper_arm`, { capsule: [[0, 0, 0], seg(`${s}Elbow`), BODY_RADII.upperArm] });
    // L'origine del link `chest` e' il punto `spine`, non `neck`: lo scostamento della spalla va misurato da
    // li' (con `neck` le spalle finivano 34 cm troppo in alto).
    const shOff = limbOffsets(`${s}Shoulder`, `${s}Elbow`, OUT);
    ball(`${S}_shoulder`, 'chest', `${S}_upper_arm`, off(`${s}Shoulder`),
      [shifted(L.shoulderFlex, shOff.flex), shifted(L.shoulderAdd, shOff.abd), L.shoulderRot],
      limbAxes(`${s}Shoulder`, `${s}Elbow`, OUT));
    link(`${S}_forearm`, { capsule: [[0, 0, 0], seg(`${s}Wrist`), BODY_RADII.forearm] });
    // Il gomito flette nel piano dei suoi DUE segmenti (omero e avambraccio), non in quello del corpo.
    // Con l'asse medio-laterale scritto a mano era a 59,8 gradi dall'avambraccio e a 49 dall'omero: la
    // "flessione" portava l'avambraccio fuori dal proprio piano, ed e' il difetto per cui la mano arrivava
    // in orientamenti che nessuna rotazione di polso o di spalla poteva spiegare.
    const elbowH = chainHinge(`${s}Shoulder`, `${s}Elbow`, `${s}Wrist`);
    joint(`${S}_elbow`, `${S}_upper_arm`, `${S}_forearm`, off(`${s}Elbow`),
      elbowH.axis.join(' '), shifted(L.elbowFlex, elbowH.offset));
    link(`${S}_forearm_rot`, { mass: 0.01 });
    // L'asse della prono-supinazione DEVE stare lungo l'avambraccio, altrimenti il palmo non ruota attorno
    // all'avambraccio ma attorno a un asse obliquo. Scritto a mano come 'z' era disallineato di 61 gradi in
    // OGNI posa, compresa quella di riposo (l'avambraccio a riposo non e' verticale: [-0,5 -0,72 -0,48]).
    const foreAxis = unit3(toZup(sub(R[`${s}Wrist`], R[`${s}Elbow`])));
    const wOff = wristOffsets(s);
    joint(`${S}_forearm_pron`, `${S}_forearm`, `${S}_forearm_rot`, off(`${s}Wrist`),
      foreAxis.map(r4).join(' '), shifted(L.forearmPron, wOff.pron));
    // Assi di riposo della MANO presi dal corpo (data/bodies/*.json, ricavati dalle ossa delle dita del
    // modello: vedi web/src/rig/handaxes.js), non costruiti qui. Costruirli dava per buono che la mano
    // prosegua l'avambraccio e che il palmo sia perpendicolare all'asse di flessione del polso: misurato,
    // l'aim finiva a 5,3 gradi da quello vero e la normale del palmo a 93, cioe' quasi perpendicolare. Il
    // palmo e' la grandezza su cui il risolutore impone i bersagli dell'orientamento della mano, quindi li
    // imponeva a un asse che non era il palmo, e nessun vincolo poteva farla obbedire.
    const handAim = unit3(toZup(b.hand[s].restAim));
    const handPalm = unit3(toZup(b.hand[s].restPalm));
    link(`${S}_hand`, { capsule: [[0, 0, 0], handAim.map((v) => r4(v * b.hand[s].wristToKnuckles)),
                                  BODY_RADII.hand] });
    link(`${S}_wrist_mid`, { mass: 0.01 });
    // Terna del polso ricavata dagli assi della mano: la flessione porta le dita VERSO il palmo, quindi il
    // suo asse e' cross(aim, palm); la deviazione radiale/ulnare muove la mano NEL piano del palmo, quindi
    // il suo asse e' la normale del palmo. Prima erano ricavati dal solo avambraccio e dall'asse
    // medio-laterale del corpo, cioe' da grandezze che non sanno dove guarda il palmo.
    const wFlex = unit3(cross3(handAim, handPalm));
    const wDev = handPalm;
    joint(`${S}_wrist_flex`, `${S}_forearm_rot`, `${S}_wrist_mid`, [0, 0, 0], wFlex.map(r4).join(' '),
      shifted(L.wristFlex, wOff.flex));
    joint(`${S}_wrist_dev`, `${S}_wrist_mid`, `${S}_hand`, [0, 0, 0], wDev.map(r4).join(' '),
      shifted(L.wristDev, wOff.dev));

    // ---- gamba: anca (3) + ginocchio (1) + caviglia (1)
    link(`${S}_thigh`, { capsule: [[0, 0, 0], seg(`${s}Knee`), BODY_RADII.thigh] });
    // Assi dell'anca RICAVATI dall'osso che muovono (vedi limbAxes): con gli assi fissi 'y','x','z' la
    // flessione finiva sul piano frontale e l'abduzione su quello sagittale, cioe' i due archi erano
    // scambiati. Misurato: hip_1 a +30 gradi spostava il ginocchio di lato (componente laterale 0,99) e
    // hip_2 in avanti (sagittale 0,96). Conseguenza: la flessione d'anca era limitata a [-45, 55] (l'arco
    // dell'abduzione) invece che a [-35, 150], e l'abduzione era libera fino a 150.
    const hipOff = limbOffsets(`${s}Hip`, `${s}Knee`, OUT);
    ball(`${S}_hip`, 'pelvis', `${S}_thigh`, off(`${s}Hip`),
      [shifted(L.hipFlex, hipOff.flex), shifted(L.hipAbd, hipOff.abd), L.hipRot],
      limbAxes(`${s}Hip`, `${s}Knee`, OUT));
    link(`${S}_shank`, { capsule: [[0, 0, 0], seg(`${s}Ankle`), BODY_RADII.shin] });
    // Il ginocchio e' una cerniera fra coscia e gamba come il gomito, ma a riposo i due segmenti sono quasi
    // allineati (6,3 gradi): il loro piano non e' definito, e chainHinge ripiega sull'asse medio-laterale
    // reso perpendicolare alla gamba. La traslazione del limite tiene conto di quei 6,3 gradi gia' flessi.
    const kneeH = chainHinge(`${s}Hip`, `${s}Knee`, `${s}Ankle`);
    joint(`${S}_knee`, `${S}_thigh`, `${S}_shank`, off(`${s}Knee`),
      kneeH.axis.join(' '), shifted(L.kneeFlex, kneeH.offset));
    link(`${S}_foot`, { capsule: [[0, 0, 0], seg(`${s}Toe`), 0.03] });
    // Caviglia: lo ZERO della dorsiflessione e' per definizione l'angolo gamba-piede della posa di riposo
    // (limits.js, ankleNeutral), quindi qui il limite NON va traslato. L'asse e' ricavato dai due segmenti:
    // scritto a mano era quasi parallelo al piede, e la caviglia non lo muoveva.
    joint(`${S}_ankle`, `${S}_shank`, `${S}_foot`, off(`${s}Ankle`),
      chainHinge(`${s}Knee`, `${s}Ankle`, `${s}Toe`).axis.join(' '), L.ankleDorsi);
  }
  p(`  <!-- Coppie che si toccano per COSTRUZIONE: vanno escluse dal controllo delle compenetrazioni, altrimenti
       il vincolo e' impossibile da soddisfare. Drake filtra da solo i corpi uniti da un giunto, ma qui i giunti
       sferici sono catene di tre revolute con link fittizi in mezzo, quindi petto e braccio (per esempio) non
       risultano adiacenti. Misurato senza questi filtri: 14 coppie compenetrate nella posa a angoli zero, fino
       a 21 cm (bacino contro petto). Restano controllate le coppie che contano: braccio contro gamba, braccio
       contro braccio dell'altro lato, e tutto fra i due attori. -->`);
  p(`  <drake:collision_filter_group name="torso_chain">`);
  p(`    <drake:member link="pelvis"/><drake:member link="chest"/><drake:member link="head"/>`);
  p(`    <drake:ignored_collision_filter_group name="torso_chain"/>`);
  p(`  </drake:collision_filter_group>`);
  for (const s of ['l', 'r']) {
    const S = s === 'l' ? 'left' : 'right';
    // Il braccio tocca il proprio busto (braccio lungo il fianco, avambraccio che preme sul petto: nel
    // builder a keyframe questo caso aveva una tolleranza piu' larga, SELF_TORSO_TOLERANCE).
    p(`  <drake:collision_filter_group name="${S}_arm_torso">`);
    p(`    <drake:member link="pelvis"/><drake:member link="chest"/>`);
    p(`    <drake:member link="${S}_upper_arm"/><drake:member link="${S}_forearm"/><drake:member link="${S}_hand"/>`);
    p(`    <drake:ignored_collision_filter_group name="${S}_arm_torso"/>`);
    p(`  </drake:collision_filter_group>`);
    // La gamba tocca il bacino, e le due cosce si toccano fra loro in piedi.
    p(`  <drake:collision_filter_group name="${S}_leg_pelvis">`);
    p(`    <drake:member link="pelvis"/><drake:member link="left_thigh"/><drake:member link="right_thigh"/>`);
    p(`    <drake:member link="${S}_shank"/><drake:member link="${S}_foot"/>`);
    p(`    <drake:ignored_collision_filter_group name="${S}_leg_pelvis"/>`);
    p(`  </drake:collision_filter_group>`);
  }
  p(`</robot>`);
  return lines.join('\n') + '\n';
}

mkdirSync(out, { recursive: true });
for (const name of ['tori', 'uke']) {
  const file = join(out, `${name}.urdf`);
  writeFileSync(file, urdfFor(name));
  const b = BODIES[name];
  console.log(`${file}  (altezza ${b.height} m, braccio ${((b.boneLength.rElbow + b.boneLength.rWrist) * 100).toFixed(0)} cm, gamba ${((b.boneLength.rKnee + b.boneLength.rAnkle) * 100).toFixed(0)} cm)`);
}

// Mappa fra i giunti del progetto (JOINTS, Y-alto) e il modello URDF: per ogni giunto, il link su cui si
// trova e lo scostamento dall'origine di quel link, gia' in Z-alto. Serve a esprimere i vincoli sui punti
// anatomici senza riscrivere a mano la corrispondenza (che diverge alla prima modifica dello scheletro).
for (const name of ['tori', 'uke']) {
  const R = BODIES[name].rest;
  const off2 = (j) => toZup(sub(R[j], R[PARENT[j]]));
  const map = {
    pelvis: ['pelvis', [0, 0, 0]],
    spine: ['chest', [0, 0, 0]],
    neck: ['chest', off2('neck')],
    head: ['head', [0, 0, 0]],
  };
  for (const s of ['l', 'r']) {
    const S = s === 'l' ? 'left' : 'right';
    map[`${s}Shoulder`] = [`${S}_upper_arm`, [0, 0, 0]];
    map[`${s}Elbow`] = [`${S}_forearm`, [0, 0, 0]];
    map[`${s}Wrist`] = [`${S}_hand`, [0, 0, 0]];
    map[`${s}Hip`] = [`${S}_thigh`, [0, 0, 0]];
    map[`${s}Knee`] = [`${S}_shank`, [0, 0, 0]];
    map[`${s}Ankle`] = [`${S}_foot`, [0, 0, 0]];
    map[`${s}Toe`] = [`${S}_foot`, off2(`${s}Toe`)];
  }
  const file = join(out, `${name}.jointmap.json`);
  // Assi della MANO presi dal corpo (data/bodies/*.json, ricavati dalle ossa delle dita: handaxes.js), gli
  // stessi che usa il rig. Erano costruiti qui con una formula propria e la normale del palmo finiva a 93
  // gradi da quella vera: il risolutore imponeva i bersagli del palmo a un asse che non era il palmo.
  // `flex` e' l'asse di flessione del polso, cioe' quello attorno a cui le dita vanno verso il palmo.
  const u3 = (v) => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
  const cr = (a, b2) => [a[1] * b2[2] - a[2] * b2[1], a[2] * b2[0] - a[0] * b2[2], a[0] * b2[1] - a[1] * b2[0]];
  const handAxes = {};
  for (const s of ['l', 'r']) {
    const aim = u3(toZup(BODIES[name].hand[s].restAim));
    const palm = u3(toZup(BODIES[name].hand[s].restPalm));
    handAxes[s] = { aim: aim.map(r4), palm: palm.map(r4), flex: u3(cr(aim, palm)).map(r4) };
  }
  writeFileSync(file, JSON.stringify({ ...map, handAxes, anatomicalLimits: ANATOMICAL[name] }, null, 1) + '\n');
  console.log(`${file}  (${Object.keys(map).length} giunti)`);
}
