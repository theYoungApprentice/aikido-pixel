// Che cosa si puo' correggere di un keyframe, e come: i campi numerici del pannello e le maniglie
// trascinabili nella scena. Tutto e' espresso come percorsi dentro la spec dell'attore (vedi
// builder.js per il significato dei campi), cosi' l'editor non ha una sua idea di posa: scrive la spec.

import { bodyFor } from '../rig/skeleton.js';
import { getPath, round } from './specpath.js';

const KNEE_GROUND_Y = 0.06; // altezza del ginocchio appoggiato (builder.js, ramo `kneel`)
const DEG = Math.PI / 180;

/** Campi numerici dell'attore, nell'ordine in cui compaiono nel pannello. */
export const ACTOR_FIELDS = [
  { path: 'root', label: 'bacino a terra', comps: ['x', 'z'], step: 0.01, unit: 'm' },
  { path: 'hip', label: 'altezza bacino', step: 0.01, unit: 'm' },
  { path: 'yaw', label: 'bacino: direzione', step: 1, unit: '°' },
  { path: 'lean', label: 'busto inclinato', comps: ['avanti', 'lato'], step: 1, unit: '°' },
  { path: 'twist', label: 'spalle ruotate', step: 1, unit: '°' },
  { path: 'feet.r', label: 'piede destro', comps: ['x', 'z', 'alzata', 'yaw'], step: 0.01 },
  { path: 'feet.l', label: 'piede sinistro', comps: ['x', 'z', 'alzata', 'yaw'], step: 0.01 },
  { path: 'kneel.r', label: 'ginocchio destro a terra', comps: ['x', 'z', 'yaw'], step: 0.01 },
  { path: 'kneel.l', label: 'ginocchio sinistro a terra', comps: ['x', 'z', 'yaw'], step: 0.01 },
  { path: 'hands.r', label: 'polso destro (bersaglio)', comps: ['x', 'y', 'z'], step: 0.01, unit: 'm' },
  { path: 'hands.l', label: 'polso sinistro (bersaglio)', comps: ['x', 'y', 'z'], step: 0.01, unit: 'm' },
  { path: 'elbow.r', label: 'gomito destro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'elbow.l', label: 'gomito sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'knee.r', label: 'ginocchio destro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'knee.l', label: 'ginocchio sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.r.palm', label: 'palmo destro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.l.palm', label: 'palmo sinistro: verso', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.r.on.2', label: 'appoggio destro: lato dell\'arto', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'hand.l.on.2', label: 'appoggio sinistro: lato dell\'arto', comps: ['x', 'y', 'z'], step: 0.05 },
  { path: 'head', label: 'testa: verso', comps: ['x', 'y', 'z'], step: 0.05 },
];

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
