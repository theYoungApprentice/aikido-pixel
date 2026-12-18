// Motion cleanup temporale vincolato: corregge le transizioni fra i keyframe approvati senza riscrivere il rig,
// senza dataset esterni e senza modelli AI.
//
// COSA FA, in una riga: ricampiona l'animazione a passo fisso nelle coordinate articolari del rig (dof.js), rende
// continue nel tempo quelle coordinate lasciando ferme le ancore, poi rimette i contatti dichiarati e misura cosa
// resta fuori posto. Produce un CANDIDATO separato: non tocca l'animazione esistente.
//
// PERCHE' NELLE COORDINATE E NON SULLE POSIZIONI. Il player interpola le posizioni dei giunti in linea retta e poi
// rimette a posto le lunghezze (player.js): fra due keyframe gli arti tagliano la corda dell'arco, e su rotazioni
// ampie questo produce gomiti che si aprono e contatti che si staccano a meta' segmento (misurati in questo
// progetto: gomito da 75 a 89 gradi, polsi da 9 a 20 cm). Lavorando sulle 37 coordinate (3 di traslazione del
// bacino + 2 per osso) le lunghezze sono esatte per costruzione e la continuita' e' quella delle direzioni.
//
// COME SONO TRATTATI I VINCOLI, senza fingere esattezza:
//  - ANCORE (keyframe approvati, per difetto quelli non `minor`): esatte per ELIMINAZIONE, cioe' non sono variabili
//    del problema. Non vengono mai toccate, nemmeno di un millimetro.
//  - CONTINUITA' temporale: penalita' morbida. L'azimut e' circolare, quindi la media e' circolare (niente giri
//    lunghi artificiali); l'elevazione sta in [0, 180] e non ha wrapping.
//  - CONTATTI dichiarati (prese e appoggi delle mani, piedi a terra): NON sono penalita', sono una proiezione fatta
//    dopo lo smoothing, riusando il solutore delle prese del progetto (grip.js) per le mani e un vincolo di
//    posizione per i piedi. Dopo la proiezione i residui vengono RIMISURATI e riportati: un contatto non misurato
//    non e' un contatto soddisfatto.
//  - LIMITI articolari e COLLISIONI: solo misurati, prima e dopo. Nessun clamp per fotogramma, nessuna modifica
//    delle soglie. Dove un tratto resta fuori limite il report lo dice.
//
// COSA NON FA, e non deve essere presentato come fatto: non valuta dinamica, equilibrio, correttezza marziale;
// non "liscia" la tecnica (gli impulsi voluti restano, vedi il peso sulla velocita'); non certifica anatomia.

import { JOINTS, bodyFor, normalizePose } from '../rig/skeleton.js';
import { coordsToPose, poseToCoords } from '../rig/dof.js';
import { gripGap, resolveGrip, solveGripArm } from '../rig/grip.js';
import { handSpec, CONTACT_STATES } from '../rig/handposes.js';
import { sample } from './player.js';

const DEG = Math.PI / 180;
const wrapDeg = (a) => ((((a + 180) % 360) + 360) % 360) - 180;
const len3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const DEFAULTS = {
  step: 0.04, // s: passo del ricampionamento
  iterations: 24, // passate di continuita'
  smooth: 0.5, // quanto ogni fotogramma viene tirato verso la media dei vicini (0 = niente, 1 = tutto)
  fidelity: 0.35, // quanto viene ritenuto il valore originale: evita di appiattire gli impulsi voluti
  footTol: 0.01, // m: scivolamento tollerato di un piede in appoggio
  gripTol: 0.03, // m: scostamento tollerato del palmo dal punto di contatto
};

/** Media circolare di angoli in gradi (per l'azimut): evita il giro lungo e il salto a +-180. */
export function circularMean(angles, weights = null) {
  let x = 0;
  let y = 0;
  angles.forEach((a, i) => {
    const w = weights ? weights[i] : 1;
    x += Math.cos(a * DEG) * w;
    y += Math.sin(a * DEG) * w;
  });
  return Math.atan2(y, x) / DEG;
}

/**
 * Contatti dell'animazione. Dichiarati (dalle mani con presa o appoggio): stato 'dichiarato', confidenza 1.
 * Piedi fermi e bassi: stato 'provvisorio' con confidenza, perche' sono inferiti. Una mano vicina a un polso
 * NON diventa una presa: senza dichiarazione non si inventa un contatto.
 */
export function findContacts(anim, { step = DEFAULTS.step, groundY = 0.1, moveTol = 0.02 } = {}) {
  const out = [];
  const times = [];
  for (let t = 0; t <= anim.keyframes.at(-1).t + 1e-9; t += step) times.push(Math.round(t * 1000) / 1000);
  const frames = times.map((t) => ({ t, s: sample(anim, t) }));

  for (const actor of anim.actors) {
    for (const side of ['l', 'r']) {
      // Mani: solo contatti dichiarati nel formato.
      let open = null;
      for (const { t, s } of frames) {
        const h = handSpec(s[actor].hands?.[side]);
        const on = CONTACT_STATES.has(h.state) && h.grip ? h.grip : null;
        const key = on ? `${on.actor}.${on.joint}.${on.mode ?? 'grab'}` : null;
        if (open && open.key !== key) { out.push(open.c); open = null; }
        if (key && !open) open = { key, c: { actor, effector: `${side}Hand`, kind: 'mano', target: on, from: t, to: t, status: 'dichiarato', confidence: 1 } };
        if (open) open.c.to = t;
      }
      if (open) out.push(open.c);

      // Piedi: appoggio inferito. Si guarda caviglia bassa e ferma fra fotogrammi vicini.
      let foot = null;
      frames.forEach(({ t, s }, i) => {
        const a = s[actor].joints[`${side}Ankle`];
        const prev = i > 0 ? frames[i - 1].s[actor].joints[`${side}Ankle`] : a;
        const still = len3(a, prev) < moveTol && a[1] < groundY;
        if (still && !foot) foot = { actor, effector: `${side}Ankle`, kind: 'piede', target: null, from: t, to: t, status: 'provvisorio', confidence: 0.6 };
        if (still && foot) { foot.to = t; foot.anchor = foot.anchor ?? [...a]; }
        if (!still && foot) { out.push(foot); foot = null; }
      });
      if (foot) out.push(foot);
    }
  }
  return out.filter((c) => c.to - c.from > step * 1.5);
}

/** Ancore per difetto: i keyframe che definiscono la tecnica, cioe' quelli non marcati `minor`. */
export function defaultAnchors(anim) {
  return anim.keyframes.filter((k) => !k.minor).map((k) => k.t);
}

/** Misure di continuita' e di rispetto dei vincoli, per il confronto prima/dopo. */
export function measure(anim, contacts, opts = {}) {
  const { step = DEFAULTS.step } = opts;
  const times = [];
  for (let t = 0; t <= anim.keyframes.at(-1).t + 1e-9; t += step) times.push(Math.round(t * 1000) / 1000);
  const frames = times.map((t) => ({ t, s: sample(anim, t) }));
  const out = { jerk: {}, footSlip: 0, gripGapMax: 0, boneError: 0 };

  for (const actor of anim.actors) {
    // Discontinuita': variazione di velocita' delle direzioni delle ossa fra fotogrammi (gradi/s^2 normalizzati).
    let worst = 0;
    let at = 0;
    for (let i = 2; i < frames.length; i++) {
      const c = [frames[i - 2], frames[i - 1], frames[i]].map(({ s }) => poseToCoords(s[actor].joints).bones);
      for (const j of Object.keys(c[0])) {
        const d1 = c[1][j][0] - c[0][j][0];
        const d2 = c[2][j][0] - c[1][j][0];
        const a1 = wrapDeg(c[1][j][1] - c[0][j][1]);
        const a2 = wrapDeg(c[2][j][1] - c[1][j][1]);
        const v = Math.max(Math.abs(d2 - d1), Math.abs(a2 - a1));
        if (v > worst) { worst = v; at = frames[i].t; }
      }
    }
    out.jerk[actor] = { worst, at };
    // Lunghezze delle ossa.
    for (const { s } of frames) {
      const J = s[actor].joints;
      const n = normalizePose(structuredClone(J), bodyFor(actor));
      for (const j of JOINTS) out.boneError = Math.max(out.boneError, len3(J[j], n[j]));
    }
  }

  for (const c of contacts) {
    const inside = frames.filter((f) => f.t >= c.from - 1e-9 && f.t <= c.to + 1e-9);
    if (c.kind === 'piede') {
      const p0 = inside[0]?.s[c.actor].joints[c.effector];
      for (const f of inside) out.footSlip = Math.max(out.footSlip, len3(f.s[c.actor].joints[c.effector], p0));
    } else {
      for (const f of inside) {
        const grip = resolveGrip(c.target, f.s);
        if (!grip) continue;
        const side = c.effector[0];
        const h = handSpec(f.s[c.actor].hands?.[side]);
        out.gripGapMax = Math.max(out.gripGapMax, gripGap(f.s[c.actor].joints, side, grip, c.actor, h.grip?.side ?? null));
      }
    }
  }
  return out;
}

/**
 * Candidato corretto. Non modifica `anim`: restituisce una nuova animazione con i fotogrammi ricampionati.
 * `anchors` = istanti intoccabili (per difetto i keyframe non `minor`).
 */
export function cleanupCandidate(anim, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const anchors = (opts.anchors ?? defaultAnchors(anim)).map((t) => Math.round(t * 1000) / 1000);
  const contacts = opts.contacts ?? findContacts(anim, o);
  const end = anim.keyframes.at(-1).t;

  // Griglia: passo fisso piu' gli istanti delle ancore, cosi' un'ancora cade sempre su un fotogramma.
  const times = new Set(anchors.filter((t) => t <= end + 1e-9));
  // I keyframe esistenti e i confini delle fasi restano fotogrammi: le regole li riferiscono per istante.
  for (const k of anim.keyframes) times.add(k.t);
  for (const ph of anim.phases ?? []) for (const t of ph.time) times.add(Math.round(t * 1000) / 1000);
  for (let t = 0; t <= end + 1e-9; t += o.step) times.add(Math.round(t * 1000) / 1000);
  const grid = [...times].sort((a, b) => a - b);
  const isAnchor = new Set(anchors);

  // Stato iniziale: coordinate articolari di ogni attore su ogni fotogramma della griglia.
  const base = grid.map((t) => sample(anim, t));
  const coords = {};
  for (const actor of anim.actors) coords[actor] = base.map((s) => poseToCoords(s[actor].joints));
  const original = structuredClone(coords);

  // 1) Continuita' temporale, SOLO sulle direzioni delle ossa e SOLO fra un'ancora e l'altra.
  // La traslazione del bacino non si tocca: e' legata agli appoggi dei piedi e al passo, e lisciarla combatte con
  // la proiezione dei contatti (provato: lo scivolamento dei piedi passava da 3,3 a 8,1 cm).
  for (let it = 0; it < o.iterations; it++) {
    for (const actor of anim.actors) {
      const c = coords[actor];
      const next = c.map((x) => structuredClone(x));
      for (let i = 1; i < grid.length - 1; i++) {
        if (isAnchor.has(grid[i])) continue;
        const dtA = grid[i] - grid[i - 1];
        const dtB = grid[i + 1] - grid[i];
        const wA = dtB / (dtA + dtB);
        const wB = dtA / (dtA + dtB);
        for (const j of Object.keys(c[i].bones)) {
          // Elevazione: media pesata coi tempi reali. Azimut: media CIRCOLARE, altrimenti a cavallo di +-180 si
          // otterrebbe una rotazione lunga artificiale.
          const target = [c[i - 1].bones[j][0] * wA + c[i + 1].bones[j][0] * wB,
            circularMean([c[i - 1].bones[j][1], c[i + 1].bones[j][1]], [wA, wB])];
          for (const k of [0, 1]) {
            const cur = c[i].bones[j][k];
            const orig = original[actor][i].bones[j][k];
            const toMean = k === 1 ? wrapDeg(target[k] - cur) : target[k] - cur;
            const toOrig = k === 1 ? wrapDeg(orig - cur) : orig - cur;
            // `fidelity` trattiene verso l'originale: senza, un'accelerazione voluta verrebbe appiattita.
            next[i].bones[j][k] = cur + o.smooth * (1 - o.fidelity) * toMean + o.fidelity * toOrig * 0.5;
          }
        }
      }
      coords[actor] = next;
    }
  }

  // 2) Pose dalle coordinate: lunghezze esatte per costruzione. Le ancore si COPIANO dall'originale, cosi' sono
  // intatte per definizione e non solo "quasi" (ricostruendole si perdevano 44 mm, misurati).
  const frames = grid.map((t, i) => {
    const orig = anim.keyframes.find((k) => Math.abs(k.t - t) < 1e-9);
    if (isAnchor.has(t) && orig) return structuredClone(orig);
    const out = { t, label: orig?.label ?? `transizione ${t.toFixed(2)}s`, minor: orig ? !!orig.minor : true };
    for (const actor of anim.actors) {
      // Traslazione del bacino e mani come nell'originale: si corregge solo l'orientamento delle ossa.
      const c = { root: base[i][actor].joints.pelvis.slice(), bones: coords[actor][i].bones };
      out[actor] = { joints: coordsToPose(c, actor), hands: base[i][actor].hands };
    }
    out.contacts = orig?.contacts ?? [];
    return out;
  });

  // 3) Proiezione dei contatti: piedi (caviglia ferma) e mani (solutore delle prese), sui soli fotogrammi non ancorati.
  for (const c of contacts) {
    for (const f of frames) {
      if (f.t < c.from - 1e-9 || f.t > c.to + 1e-9) continue;
      if (isAnchor.has(f.t)) continue;
      if (c.kind === 'piede') {
        // Il piede in appoggio non si sposta: si riporta la caviglia (e la punta con lei) dove stava, senza
        // traslare il corpo. Il residuo dopo questa proiezione viene rimisurato.
        const J = f[c.actor].joints;
        const side = c.effector[0];
        const d = [c.anchor[0] - J[c.effector][0], 0, c.anchor[2] - J[c.effector][2]];
        if (Math.hypot(d[0], d[2]) < 1e-9) continue;
        for (const j of [c.effector, `${side}Toe`]) J[j] = [J[j][0] + d[0], J[j][1], J[j][2] + d[2]];
        f[c.actor].joints = normalizePose(J, bodyFor(c.actor));
      } else {
        const side = c.effector[0];
        const grip = resolveGrip(c.target, f);
        if (!grip) continue;
        const h = handSpec(f[c.actor].hands?.[side]);
        const solved = solveGripArm(f[c.actor].joints, side, grip, c.actor, h.on?.[2] ?? null, {});
        delete solved._grip;
        f[c.actor].joints = normalizePose(solved, bodyFor(c.actor));
      }
    }
  }

  return { ...anim, keyframes: frames, note: `${anim.note ?? ''} Candidato di cleanup temporale (src/anim/cleanup.js): ancore ${anchors.length}, passo ${o.step}s.`.trim() };
}

/** Analisi senza modifiche: cosa c'e' da correggere e con quali vincoli. */
export function analyze(anim, opts = {}) {
  const contacts = opts.contacts ?? findContacts(anim, { ...DEFAULTS, ...opts });
  const anchors = opts.anchors ?? defaultAnchors(anim);
  return { anchors, contacts, before: measure(anim, contacts, { ...DEFAULTS, ...opts }) };
}

/** Confronto prima/dopo su ancore, contatti, continuita' e lunghezze. */
export function compare(anim, candidate, contacts, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const before = measure(anim, contacts, o);
  const after = measure(candidate, contacts, o);
  let anchorError = 0;
  for (const t of (opts.anchors ?? defaultAnchors(anim))) {
    const a = anim.keyframes.find((k) => Math.abs(k.t - t) < 1e-9);
    const b = candidate.keyframes.find((k) => Math.abs(k.t - t) < 1e-9);
    if (!a || !b) { anchorError = Infinity; continue; }
    for (const actor of anim.actors) {
      for (const j of JOINTS) anchorError = Math.max(anchorError, len3(a[actor].joints[j], b[actor].joints[j]));
    }
  }
  const deviation = (() => {
    let worst = 0;
    for (const k of candidate.keyframes) {
      const s = sample(anim, k.t);
      for (const actor of anim.actors) for (const j of JOINTS) worst = Math.max(worst, len3(k[actor].joints[j], s[actor].joints[j]));
    }
    return worst;
  })();
  return { before, after, anchorError, deviation, ok: anchorError <= 1e-6 && after.footSlip <= o.footTol && after.gripGapMax <= o.gripTol };
}
