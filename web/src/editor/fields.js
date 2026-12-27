// Che cosa si puo' correggere di un keyframe, e come: i campi numerici del pannello e le maniglie
// trascinabili nella scena. Tutto e' espresso come percorsi dentro la spec dell'attore (vedi
// builder.js per il significato dei campi), cosi' l'editor non ha una sua idea di posa: scrive la spec.

import { bodyFor } from '../rig/skeleton.js';
import { getPath, round } from './specpath.js';

const KNEE_GROUND_Y = 0.06; // altezza del ginocchio appoggiato (builder.js, ramo `kneel`)
const DEG = Math.PI / 180;

/**
 * Campi numerici dell'attore, nell'ordine in cui compaiono nel pannello.
 * `meas` dice CHE COSA misura ogni componente (una per componente, o una sola per i campi scalari):
 * da li' il pannello ricava la corsa del cursore (`uiRanges`) e il valore neutro (`neutralComp`).
 */
export const ACTOR_FIELDS = [
  { path: 'root', label: 'bacino a terra', comps: ['x', 'z'], step: 0.01, unit: 'm', meas: ['x', 'z'] },
  { path: 'hip', label: 'altezza bacino', step: 0.01, unit: 'm', meas: 'hipY' },
  { path: 'yaw', label: 'bacino: direzione', step: 1, unit: '°', meas: 'deg' },
  { path: 'lean', label: 'busto inclinato', comps: ['avanti', 'lato'], step: 1, unit: '°', meas: ['lean', 'lean'] },
  { path: 'twist', label: 'spalle ruotate', step: 1, unit: '°', meas: 'twist' },
  { path: 'feet.r', label: 'piede destro', comps: ['x', 'z', 'alzata', 'yaw'], step: 0.01, meas: ['x', 'z', 'lift', 'deg'] },
  { path: 'feet.l', label: 'piede sinistro', comps: ['x', 'z', 'alzata', 'yaw'], step: 0.01, meas: ['x', 'z', 'lift', 'deg'] },
  { path: 'kneel.r', label: 'ginocchio destro a terra', comps: ['x', 'z', 'yaw'], step: 0.01, meas: ['x', 'z', 'deg'] },
  { path: 'kneel.l', label: 'ginocchio sinistro a terra', comps: ['x', 'z', 'yaw'], step: 0.01, meas: ['x', 'z', 'deg'] },
  { path: 'hands.r', label: 'polso destro (bersaglio)', comps: ['x', 'y', 'z'], step: 0.01, unit: 'm', meas: ['x', 'y', 'z'] },
  { path: 'hands.l', label: 'polso sinistro (bersaglio)', comps: ['x', 'y', 'z'], step: 0.01, unit: 'm', meas: ['x', 'y', 'z'] },
  { path: 'elbow.r', label: 'gomito destro: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'elbow.l', label: 'gomito sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'knee.r', label: 'ginocchio destro: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'knee.l', label: 'ginocchio sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'hand.r.palm', label: 'palmo destro: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'hand.l.palm', label: 'palmo sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'hand.r.on.2', label: 'appoggio destro: lato dell\'arto', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'hand.l.on.2', label: 'appoggio sinistro: lato dell\'arto', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
  { path: 'head', label: 'testa: verso', comps: ['x', 'y', 'z'], step: 0.05, meas: ['dir', 'dir', 'dir'] },
];

/** Che cosa misura la componente `i` di un campo (per i campi scalari, `i` non conta). */
export const measOf = (f, i) => (Array.isArray(f.meas) ? f.meas[i] : f.meas);

const giu = (n) => Math.floor(n * 100) / 100;
const su = (n) => Math.ceil(n * 100) / 100;

/**
 * Corsa dei cursori del pannello, ricavata dal corpo e dall'estensione della tecnica.
 *
 * ATTENZIONE a che cosa NON sono: non sono limiti anatomici — quelli stanno in `src/rig/limits.js`,
 * hanno una fonte dichiarata e li applica il builder — ma i limiti dell'INTERFACCIA, cioe' fin dove
 * arriva il cursore. Servono perche' uno slider senza estremi non esiste, e un cursore con la corsa
 * sbagliata e' un campo che mente: taglierebbe in silenzio una posa valida.
 *
 * Dove si puo' si ricavano dal rig (lunghezza di gamba e braccio, altezza del bacino nella posa neutra)
 * e dai punti che la tecnica stessa nomina, invece di fissare un numero a sentimento: e' la stessa
 * ragione per cui le soglie geometriche del progetto vengono dal corpo e non da una costante.
 * Le tre soglie in gradi sono invece NOSTRE e dichiarate tali: nelle fonti non c'e' un'ampiezza
 * misurata per busto e spalle (vedi TWIST_WARN in editor.js), quindi qui la corsa e' larga quanto
 * basta a contenere qualunque posa che il progetto consideri discutibile ma possibile.
 */
export function uiRanges(spec) {
  const actors = spec?.actors?.length ? spec.actors : ['tori'];
  const bodies = actors.map((a) => bodyFor(a));
  const legLen = Math.max(...bodies.map((b) => b.boneLength.lKnee + b.boneLength.lAnkle));
  const armLen = Math.max(...bodies.map((b) => b.boneLength.lElbow + b.boneLength.lWrist));
  const pelvisY = Math.max(...bodies.map((b) => b.neutral.pelvis[1]));
  const shoulderY = Math.max(...bodies.map((b) => b.neutral.lShoulder[1]));

  // Estensione sul tatami: ogni punto che la tecnica nomina, allargata di un arto per lato, cosi' si
  // puo' sempre portare un piede o una mano piu' in la' di dove la tecnica arriva oggi.
  let xmin = 0; let xmax = 0; let zmin = 0; let zmax = 0;
  for (const kf of spec?.keyframes ?? []) {
    for (const a of actors) {
      const s = kf[a];
      if (!s) continue;
      const pts = [];
      if (s.root) pts.push([s.root[0], s.root[1]]);
      for (const side of ['r', 'l']) {
        if (s.feet?.[side]) pts.push([s.feet[side][0], s.feet[side][1]]);
        if (s.kneel?.[side]) pts.push([s.kneel[side][0], s.kneel[side][1]]);
        if (s.hands?.[side]) pts.push([s.hands[side][0], s.hands[side][2]]);
      }
      for (const [x, z] of pts) {
        xmin = Math.min(xmin, x); xmax = Math.max(xmax, x);
        zmin = Math.min(zmin, z); zmax = Math.max(zmax, z);
      }
    }
  }
  const pad = Math.max(legLen, armLen);
  return {
    x: { min: giu(xmin - pad), max: su(xmax + pad), step: 0.01 },
    z: { min: giu(zmin - pad), max: su(zmax + pad), step: 0.01 },
    // Un polso arriva da terra fino a sopra la testa: spalla piu' braccio teso.
    y: { min: 0, max: su(shoulderY + armLen), step: 0.01 },
    // Il bacino non sale sopra la posa neutra (gambe dritte) e scende fino al ginocchio appoggiato.
    hipY: { min: KNEE_GROUND_Y, max: su(pelvisY), step: 0.01 },
    // Il piede non si alza piu' di quanto la gamba sia lunga.
    lift: { min: 0, max: su(legLen), step: 0.01 },
    deg: { min: -180, max: 180, step: 1 },
    lean: { min: -45, max: 45, step: 1 },
    twist: { min: -90, max: 90, step: 1 },
    dir: { min: -1, max: 1, step: 0.05 },
  };
}

/**
 * Valore neutro di una componente: quello che il builder usa quando il campo non c'e'
 * (`buildActorPose`, src/rig/builder.js). Serve al doppio clic sul cursore, ma SOLO dove la spec
 * generata non ha niente da ripristinare: se ce l'ha, l'azzeramento torna a quel valore, cioe' annulla
 * la correzione invece di cancellare il lavoro del generatore.
 *
 * `undefined` vuol dire che il neutro non e' un numero: e' il campo che non c'e'. Dove il braccio
 * rilassato, il gomito, il palmo o la testa li decide il solutore non esiste un valore «di riposo» per
 * una singola componente, e il pannello toglie il campo intero dicendolo.
 */
export function neutralComp(f, i, { body, actorSpec } = {}) {
  switch (f.path) {
    case 'root': return 0; // builder: spec.root ?? [0, 0]
    case 'hip': return body ? round(body.neutral.pelvis[1] - 0.03) : undefined; // builder: N.pelvis[1] - 0.03
    case 'yaw': return 0;
    case 'lean': return 0;
    case 'twist': return 0;
    default: break;
  }
  if (f.path.startsWith('feet.')) {
    if (i === 2) return 0; // alzata: builder `f[2] ?? 0`
    if (i === 3) return Math.round(actorSpec?.yaw ?? 0); // verso del piede: `f[3] ?? spec.yaw ?? 0`
    return undefined; // x, z: senza il campo il piede sta sotto l'anca, che la cinematica sa dov'e'
  }
  if (f.path.startsWith('kneel.') && i === 2) return Math.round(actorSpec?.yaw ?? 0);
  return undefined;
}

/** Bersagli che si possono creare quando mancano (braccio rilassato, palmo libero). */
export const CREATABLE = [
  { path: 'hands.r', label: 'bersaglio polso destro', from: (j) => j.rWrist },
  { path: 'hands.l', label: 'bersaglio polso sinistro', from: (j) => j.lWrist },
  { path: 'elbow.r', label: 'verso del gomito destro', from: (j) => unit(sub(j.rElbow, j.rShoulder)) },
  { path: 'elbow.l', label: 'verso del gomito sinistro', from: (j) => unit(sub(j.lElbow, j.lShoulder)) },
];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const addMul = (a, d, s) => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
const unit = (v) => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [round(v[0] / l), round(v[1] / l), round(v[2] / l)];
};

const DIR_LEN = 0.22; // quanto lontano dall'ancora sta la maniglia di una direzione (m)

/**
 * Maniglie trascinabili per un attore in un keyframe.
 * `spec` = spec dell'attore nel keyframe, `kf` = il keyframe COMPILATO (serve anche l'altro attore: il
 * lato su cui appoggia il palmo e' ancorato all'arto afferrato, che e' suo), `actor` = di chi sono,
 * `palmSeed(side)` = il palmo che la mano ha adesso sul rig, per le mani che nella spec non lo dichiarano.
 *
 * Ci sono SEMPRE tutte, anche dove la spec non ha ancora quel campo: la pallina parte da dove il corpo
 * si trova adesso e la prima trascinata scrive il campo. Prima comparivano solo dove il campo era gia'
 * scritto, quindi le palline cambiavano da un keyframe all'altro (niente polso dove il braccio pendeva
 * rilassato, niente palmo dove non era dichiarato) e bisognava crearle a mano prima di poterle toccare.
 *
 * Unica eccezione, dichiarata: dove la mano appoggia su un arto senza un polso suo (`on` senza `hands`),
 * il palmo lo decide il solutore delle prese e un `palm` scritto li' non verrebbe nemmeno letto. Al suo
 * posto c'e' la pallina del LATO dell'arto, che e' il comando che in quel caso funziona davvero.
 * Ogni maniglia sa dove sta nel mondo (`pos`) e che cosa scrivere quando la si sposta (`write`):
 * una lista di { path, value }, cioe' le stesse scritture che farebbe il pannello numerico.
 */
export function handlesFor(spec, kf, actor, { palmSeed = () => null } = {}) {
  const joints = kf[actor].joints;
  const body = bodyFor(actor);
  const out = [];
  const val = (p) => {
    const v = getPath(spec, p);
    return v === undefined || v === null ? null : v;
  };

  out.push({
    id: 'pelvis', label: 'bacino', color: 0xffd23f,
    pos: [spec.root?.[0] ?? 0, spec.hip ?? body.neutral.pelvis[1] - 0.03, spec.root?.[1] ?? 0],
    write: (p) => [
      { path: 'root', value: [round(p[0]), round(p[2])] },
      { path: 'hip', value: round(p[1]) },
    ],
  });

  // Testa: la pallina sta sulla testa e scrive la direzione dal collo. La distanza non conta (la testa
  // resta attaccata al collo): conta solo da che parte la si tira, cioe' dove guarda.
  out.push({
    id: 'head', label: 'testa', color: 0xffffff,
    anchor: joints.neck, pos: [...joints.head],
    write: (p) => [{ path: 'head', value: unit(sub(p, joints.neck)) }],
  });

  // Spalle: il modello NON ha la scapola e le spalle stanno in un punto fisso rispetto al busto (vedi
  // README, "Gradi di liberta'"). L'unica cosa che una spalla puo' fare e' girare con le altre: la
  // pallina scrive `twist`, cioe' la rotazione delle spalle rispetto al bacino. Tirarla in su o in
  // avanti non fa niente, e il nome lo dice.
  for (const side of ['r', 'l']) {
    const s = side === 'r' ? -1 : 1;
    const sp = joints.spine;
    out.push({
      id: `shoulder.${side}`, label: `spalla ${side === 'r' ? 'destra' : 'sinistra'} (ruota le spalle)`, color: 0xc9a0ff,
      anchor: sp, pos: [...joints[`${side}Shoulder`]],
      write: (p) => {
        const d = [(p[0] - sp[0]) * s, (p[2] - sp[2]) * s];
        if (Math.hypot(d[0], d[1]) < 1e-6) return [];
        // `shFrame.l` = [cos a, -sin a] con a = yaw + twist: da qui si ricava l'angolo delle spalle.
        const a = Math.atan2(-d[1], d[0]) / DEG;
        const t = ((Math.round(a - (spec.yaw ?? 0)) % 360) + 540) % 360 - 180;
        return [{ path: 'twist', value: t }];
      },
    });
  }

  for (const side of ['r', 'l']) {
    const nome = side === 'r' ? 'destro' : 'sinistro';
    // Ginocchio a terra: NON si crea da solo. Mettere `kneel` cambia il modo in cui la gamba e'
    // costruita (il builder lo preferisce ai piedi) e farebbe inginocchiare l'attore per un trascinamento.
    const kn = val(`kneel.${side}`);
    if (kn) {
      out.push({
        id: `kneel.${side}`, label: `ginocchio ${nome} a terra`, color: 0x7ddc8a,
        pos: [kn[0], KNEE_GROUND_Y, kn[1]],
        write: (p) => [{ path: `kneel.${side}`, value: [round(p[0]), round(p[2]), kn[2] ?? 0] }],
      });
    } else {
      // Ginocchio: la sua posizione la decide la cinematica (anca, caviglia e lunghezza delle ossa), non
      // si puo' mettere dove si vuole. Trascinandolo si gira la gamba attorno alla linea anca-caviglia:
      // la pallina scrive `knee`, la direzione verso cui il ginocchio punta, e il ginocchio ci si
      // avvicina quanto la gamba permette. Con il ginocchio a terra non c'e': li' il builder lo mette
      // lui nel punto d'appoggio e `knee` non lo guarda nemmeno.
      out.push({
        id: `knee.${side}`, label: `ginocchio ${nome} (gira la gamba)`, color: 0x8ad0ff,
        anchor: joints[`${side}Hip`], pos: [...joints[`${side}Knee`]],
        write: (p) => [{ path: `knee.${side}`, value: unit(sub(p, joints[`${side}Hip`])) }],
      });
      const ankleY = body.neutral[`${side}Ankle`][1];
      const a = joints[`${side}Ankle`];
      const f = val(`feet.${side}`) ?? [round(a[0]), round(a[2]), round(Math.max(0, a[1] - ankleY)), Math.round(spec.yaw ?? 0)];
      out.push({
        id: `feet.${side}`, label: `piede ${nome}`, color: 0x7ddc8a,
        pos: [f[0], ankleY + (f[2] ?? 0), f[1]],
        write: (p) => [{ path: `feet.${side}`, value: [round(p[0]), round(p[2]), round(Math.max(0, p[1] - ankleY)), f[3] ?? 0] }],
      });
    }
    {
      const w = val(`hands.${side}`) ?? joints[`${side}Wrist`].map((n) => round(n));
      out.push({
        id: `hands.${side}`, label: `polso ${nome}`, color: 0x6ec6ff,
        pos: [...w],
        write: (p) => [{ path: `hands.${side}`, value: [round(p[0]), round(p[1]), round(p[2])] }],
      });
    }
    {
      const anchor = joints[`${side}Shoulder`];
      const dir = val(`elbow.${side}`) ?? sub(joints[`${side}Elbow`], anchor);
      out.push({
        id: `elbow.${side}`, label: `verso del gomito ${nome}`, color: 0xff8f6e,
        anchor, pos: addMul(anchor, unit(dir), DIR_LEN),
        write: (p) => [{ path: `elbow.${side}`, value: unit(sub(p, anchor)) }],
      });
    }    const on = val(`hand.${side}.on`);
    const palmIsGripped = Array.isArray(on) && !val(`hands.${side}`);
    if (!palmIsGripped) {
      const anchor = joints[`${side}Wrist`];
      const dir = val(`hand.${side}.palm`) ?? palmSeed(side) ?? sub(joints[`${side}Wrist`], joints[`${side}Elbow`]);
      out.push({
        id: `hand.${side}.palm`, label: `verso del palmo ${nome}`, color: 0xff6ec6,
        anchor, pos: addMul(anchor, unit(dir), DIR_LEN),
        write: (p) => [{ path: `hand.${side}.palm`, value: unit(sub(p, anchor)) }],
      });
    }
    // Lato dell'arto su cui appoggia la mano (`on: [attore, giunto, lato, ...]`, vedi grip.js): e' la
    // direzione, nel mondo, da cui la mano arriva sull'arto — [0, 1, 0] = da sopra. Si tira dal giunto
    // afferrato, che sta nell'altro attore: per questo serve il keyframe intero e non i soli giunti.
    if (Array.isArray(on) && kf[on[0]]?.joints?.[on[1]]) {
      const anchor = kf[on[0]].joints[on[1]];
      const dir = Array.isArray(on[2]) ? on[2] : sub(joints[`${side}Wrist`], anchor);
      out.push({
        id: `hand.${side}.on.2`, label: `appoggio ${nome}: lato dell'arto`, color: 0xffd23f,
        anchor, pos: addMul(anchor, unit(dir), DIR_LEN),
        write: (p) => [{ path: `hand.${side}.on.2`, value: unit(sub(p, anchor)) }],
      });
    }
  }
  return out;
}
