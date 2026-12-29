// Compilare una spec e dire che cosa non va: la pipeline, senza toccare file.
//
// Lo stesso lavoro serve in tre posti diversi - la riga di comando (scripts/build-poses.mjs), il server di
// sviluppo e, sul sito pubblicato, la Function che riceve "Compila" dall'editor - e in due di quei tre non
// c'e' un filesystem. Finche' la pipeline stava dentro lo script, portarla sul terzo voleva dire
// riscriverla: due copie della stessa cosa, che e' il difetto che questo progetto si e' gia' visto fare
// (refs/problemi_e_soluzioni.md, "due misure della stessa cosa sono un difetto in attesa").
//
// Qui dentro non si legge e non si scrive niente: entra una spec (piu' le correzioni), esce l'animazione
// compilata e un elenco di avvisi e violazioni gia' scritti in italiano. Chi chiama decide dove prendere la
// spec, dove mettere l'animazione e come mostrare il log.
import { buildActorPose, compileAnimation, reachError } from './builder.js';
import { applyEdits } from './edits.js';
import { expandSpec } from './stance.js';
import { validateAnimation } from './schema.js';
import { checkInvariants, floorDips } from './phases.js';
import { handSpec, CONTACT_STATES } from './handposes.js';
import { resolveGrip, gripGap } from './grip.js';
import { animationPenetrations } from './collision.js';
import { bodyFor } from './skeleton.js';
import { legExceedances } from './limits.js';
import { sample } from '../anim/player.js';

// Riesportata per chi importa questo modulo gia' impacchettato (la Function su Pages, che non puo'
// importare schema.js da sola: tira dentro skeleton.js, e quello importa JSON con gli import attributes).
export { validateAnimation } from './schema.js';

const REACH_WARN = 0.03; // m: oltre, il polso non arriva al bersaglio
const GRIP_WARN = 0.03; // m: oltre, il palmo non appoggia sull'arto afferrato
const STANCE_MIN = 0.06; // m: sotto, le caviglie sono in linea o incrociate
/**
 * m: oltre, un piede dichiarato piantato e' per aria. **Soglia nostra**, scelta sulla misura.
 *
 * Misurate le 194 caviglie di tutte le spec, gli scarti fra alzata dichiarata e altezza ottenuta sono
 * 0,2 / 0,6 / 0,6 / 0,8 poi 1,5 / 3,0 / 4,6 / 9,1 / 10,7 / 13,0 / 13,1 / 15,7 cm, e il resto e' zero
 * esatto. Il taglio sta nel vuoto fra 0,8 e 1,5: sotto, la gamba e' al proprio limite per qualche
 * millimetro e il piede resta appoggiato a vederlo; sopra, e' in aria. Non e' un limite fisico, e' il
 * punto dove la cosa diventa leggibile.
 */
const PLANTED_WARN = 0.01;

const norm2 = (v) => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

/**
 * Il piede che la spec dichiara piantato e che finisce per aria.
 *
 * Buco trovato isolando l'irimi (refs/problemi_e_soluzioni.md, sezione 14) e poi misurato su tutte le
 * spec: lo fanno 5 su 8, fino a 15,7 cm nel tenshin. Nessun controllo lo guardava. `buildActorPose` mette
 * la caviglia dove dice la spec (`feet[lato][2]`, l'alzata, zero di default), ma poi `normalizePose` rifa'
 * la catena con le lunghezze vere del corpo: se il bacino e' piu' lontano di quanto la gamba sia lunga, la
 * caviglia viene riportata a distanza di gamba, e l'unico posto dove puo' andare e' piu' in alto.
 *
 * La causa sta nel messaggio insieme al sintomo, perche' da sola l'alzata non dice cosa fare: sapere che
 * l'anca chiede 103,1 cm su una gamba di 85,6 dice che o il passo e' troppo lungo, o il piede **scivola** e
 * va dichiarato. Verificato su tutti i casi trovati: l'eccesso e' sempre positivo e cresce con l'alzata.
 *
 * Si guardano i keyframe e basta, non i fotogrammi in mezzo: li' un piede che si alza puo' essere
 * l'interpolazione, che e' un'altra faccenda (e un altro difetto aperto). Il ramo `kneel` resta fuori: in
 * ginocchio la caviglia la piazza il ginocchio, non `feet`, quindi non c'e' nessuna alzata da confrontare.
 */
function plantedWarnings(id, i, aSpec, pose, actor) {
  const out = [];
  if (!aSpec?.feet) return out;
  const b = bodyFor(aSpec.body ?? actor);
  for (const side of ['l', 'r']) {
    const f = aSpec.feet[side];
    if (!f || aSpec.kneel?.[side]) continue;
    const base = b.neutral[`${side}Ankle`][1];
    const chiesta = f[2] ?? 0;
    const alzata = pose.joints[`${side}Ankle`][1] - base - chiesta;
    if (alzata <= PLANTED_WARN) continue;
    const hip = pose.joints[`${side}Hip`];
    const serve = Math.hypot(hip[0] - f[0], hip[1] - (base + chiesta), hip[2] - f[1]);
    const gamba = b.boneLength[`${side}Knee`] + b.boneLength[`${side}Ankle`];
    const quale = side === 'l' ? 'sinistro' : 'destro';
    out.push(`piede ${id} kf${i} ${actor}.${side}: dichiarato a ${(chiesta * 100).toFixed(1)} cm da terra, `
      + `la caviglia finisce a ${((alzata + chiesta) * 100).toFixed(1)} cm. Il bacino chiede `
      + `${(serve * 100).toFixed(1)} cm fra anca e caviglia ${quale}, la gamba ne ha ${(gamba * 100).toFixed(1)}: `
      + 'o il passo e\' troppo lungo, o il piede scivola e va dichiarato');
  }
  return out;
}

/**
 * Compila una spec e la mette alla prova.
 *
 * @param {object} spec        spec di authoring (generata da scripts/authoring/*.mjs)
 * @param {object} [options]
 * @param {object} [options.edits]  correzioni manuali (<id>.edits.json), applicate sopra la spec
 * @returns {{
 *   anim: object|null,        l'animazione compilata (null se la spec non e' valida)
 *   errors: string[],         errori di schema: senza animazione non si va avanti
 *   warnings: string[],       cose storte che non fermano niente (portata, prese, gambe, tatami, capsule)
 *   violations: object[],     regole delle fasi violate, da checkInvariants
 *   notes: string[],          come sono andate le correzioni ("3 keyframe corretti, 1 aggiunto")
 *   orphans: string[],        correzioni il cui keyframe non esiste piu': NON applicate
 *   ok: boolean,              nessun errore, nessuna violazione, nessuna correzione orfana
 * }}
 */
export function buildSpec(spec, { edits = null } = {}) {
  const warnings = [];
  const notes = [];
  let orphans = [];
  let s = spec;

  if (edits) {
    const applied = applyEdits(spec, edits);
    s = applied.spec;
    const { patched, inserted, removed } = applied.stats;
    notes.push(`correzioni ${s.id}: ${patched} keyframe corretti, ${inserted} aggiunti, ${removed} tolti`);
    orphans = applied.orphans;
  }

  // Pose base risolte PRIMA di tutto il resto: da qui in giu' nessuno deve sapere che `posa` esiste, e i
  // controlli qui sotto (portata, prese, gambe) leggono i campi veri e non un riferimento.
  try {
    s = expandSpec(s);
  } catch (e) {
    return { anim: null, errors: [`${s.id}: ${e?.message ?? e}`], warnings, violations: [], notes, orphans, ok: false };
  }

  let anim;
  try {
    anim = compileAnimation(s);
  } catch (e) {
    return { anim: null, errors: [`${s.id}: ${e?.message ?? e}`], warnings, violations: [], notes, orphans, ok: false };
  }
  const errors = validateAnimation(anim);
  if (errors.length) return { anim: null, errors, warnings, violations: [], notes, orphans, ok: false };

  // Portata delle braccia: il polso arriva dove la spec lo manda?
  // E portata delle GAMBE: un piede dichiarato a terra ci resta, o il bacino e' troppo lontano?
  s.keyframes.forEach((kf, i) => {
    for (const actor of s.actors) {
      const pose = buildActorPose(kf[actor], actor);
      for (const side of ['l', 'r']) {
        const err = reachError(kf[actor], pose, side);
        if (err > REACH_WARN) warnings.push(`avviso ${s.id} kf${i} ${actor}.${side}: polso a ${(err * 100).toFixed(1)} cm dal bersaglio`);
      }
      warnings.push(...plantedWarnings(s.id, i, kf[actor], pose, actor));
      // Limiti articolari della GAMBA nei keyframe. Finora li guardava solo `npm run audit:joints`, che
      // e' un comando a parte: una posa scritta a mano poteva uscire dalla compilazione con la caviglia
      // fuori dal massimo osservato senza che niente lo dicesse, ed e' successo (ushiro-ukemi, caviglia a
      // -59 gradi contro -55, trovata solo misurando a mano dopo averla gia' pubblicata).
      // Qui si guardano i soli KEYFRAME, non i fotogrammi in mezzo: i keyframe sono quelli che una persona
      // scrive, costano nove confronti invece di trecento, e i fotogrammi interpolati restano il lavoro di
      // `audit:joints`, che gira sull'animazione intera. Avviso e non errore, perche' la fonte sono i
      // massimi osservati in un campione piccolo e solo maschile (Roaas & Andersson 1982, refs/limiti.csv):
      // superarli non prova che la posa sia impossibile, dice che e' fuori da tutto cio' che il campione
      // ha mostrato.
      for (const side of ['l', 'r']) {
        for (const e of legExceedances(pose.joints, side)) {
          // La CAVIGLIA resta fuori da questo avviso, e non per comodita': il suo zero e' l'angolo
          // tibia-piede della posa di riposo del modello (65 gradi), mentre le soglie di Roaas partono
          // dallo zero clinico (piede a 90 gradi sulla tibia). Misurato: con il piede appoggiato e
          // ORIZZONTALE `ankleDorsi` vale gia' +48 gradi, cioe' oltre la soglia di 40, e in qualunque posa
          // in piedi l'angolo tibia-piede sta fra 86 e 113 gradi, da 21 a 48 sopra lo zero. Confrontare i
          // due vuol dire avvisare su pose normali: 23 avvisi, quasi tutti di questa voce, su animazioni
          // che il resto dei controlli passa. Il difetto sta nell'ancoraggio dello zero, non nelle pose, e
          // va chiuso misurando la convenzione una volta sola (vedi `r.ankleDorsi` in dof.js e
          // refs/convenzioni.md); finche' non e' chiuso, meglio nessun avviso che uno che grida sempre.
          // `audit:joints` continua a riportarla, con lo stesso difetto e lo stesso significato.
          if (e.key === 'ankleDorsi') continue;
          warnings.push(`articolazione ${s.id} kf${i} ${actor}.${side}: ${e.label} a ${Math.round(e.value)}°, `
            + `oltre il massimo osservato di ${e.limit}° (Roaas 1982, avviso: non e' un errore)`);
        }
      }
    }
  });

  // Prese: il palmo appoggia davvero sull'arto afferrato?
  anim.keyframes.forEach((kf, i) => {
    for (const actor of anim.actors) {
      for (const side of ['l', 'r']) {
        const hand = handSpec(kf[actor].hands?.[side]);
        if (!CONTACT_STATES.has(hand.state) || !hand.grip) continue;
        const grip = resolveGrip(hand.grip, kf);
        const gap = gripGap(kf[actor].joints, side, grip, actor, hand.grip.side ?? null);
        if (gap > GRIP_WARN) {
          warnings.push(`presa kf${i} ${actor}.${side} -> ${hand.grip.actor}.${hand.grip.joint}: `
            + `palmo a ${(gap * 100).toFixed(1)} cm dal punto di presa (braccio corto?)`);
        }
      }
    }
  });

  // Gambe incrociate, anche fra un keyframe e l'altro: nel riferimento del bacino il piede sinistro deve
  // stare a sinistra del destro.
  const crossed = new Set();
  for (let t = 0; t <= anim.keyframes.at(-1).t + 1e-9; t += 0.05) {
    const frame = sample(anim, t);
    for (const actor of anim.actors) {
      const j = frame[actor].joints;
      const lat = norm2([j.lHip[0] - j.rHip[0], j.lHip[2] - j.rHip[2]]);
      const w = (j.lAnkle[0] - j.rAnkle[0]) * lat[0] + (j.lAnkle[2] - j.rAnkle[2]) * lat[1];
      const kneeling = j.lKnee[1] < 0.15 || j.rKnee[1] < 0.15 || j.pelvis[1] < 0.35;
      const key = `${actor}@${frame.segment}`;
      if (!kneeling && w < STANCE_MIN && !crossed.has(key)) {
        crossed.add(key);
        warnings.push(`gambe ${s.id} ${actor} t=${t.toFixed(2)} (kf${frame.segment}->kf${frame.segment + 1}): `
          + `caviglie a ${(w * 100).toFixed(1)} cm sul lato (incrociate o in linea)`);
      }
    }
  }

  // Giunti sotto il tatami: avviso qui, violazione dove una fase dichiara noPenetration (vedi phases.js).
  for (const actor of anim.actors) {
    const dips = floorDips(anim, actor);
    if (dips.length) {
      const worst = dips.slice(0, 3).map((d) => `${d.joint} ${(d.depth * 100).toFixed(1)} cm a t=${d.t}`).join('; ');
      warnings.push(`sotto il tatami ${s.id} ${actor}: ${dips.length} giunti; i peggiori: ${worst}`);
    }
  }

  // Compenetrazioni fra parti del corpo: riassunto. Il dettaglio sta in scripts/audit-collisions.mjs.
  const pens = animationPenetrations(anim, sample, { step: 0.04 });
  if (pens.length) {
    const worst = [...pens].sort((x, y) => y.worst - x.worst).slice(0, 3)
      .map((g) => `${g.a} dentro ${g.b} ${(g.worst * 100).toFixed(1)} cm a t=${g.at}`).join('; ');
    warnings.push(`compenetrazioni ${s.id}: ${pens.length} (da t=${pens[0].from}); le peggiori: ${worst}`);
  }

  const violations = checkInvariants(anim);
  return { anim, errors: [], warnings, violations, notes, orphans, ok: !violations.length && !orphans.length };
}

/**
 * Il log di una compilazione, una riga per cosa, nello stesso ordine e con le stesse parole ovunque: la
 * riga di comando lo stampa, i due server lo mandano all'editor. Una compilazione che parla con due voci
 * diverse a seconda di chi l'ha chiesta e' un modo per non accorgersi di niente.
 */
export function buildLog(id, out, { forced = false } = {}) {
  const lines = [];
  for (const n of out.notes) lines.push(`  ${n}`);
  for (const key of out.orphans) {
    lines.push(`  AVVISO correzione orfana ${id} '${key}': il keyframe non esiste piu' nella spec, la correzione NON e' stata applicata`);
  }
  if (out.errors.length) {
    lines.push(`ERRORE ${id}: ${out.errors.join('; ')}`);
    return lines;
  }
  for (const w of out.warnings) lines.push(`  ${w}`);
  for (const v of out.violations) lines.push(`  VIOLAZIONE ${id} ${v.phase ?? 'globale'}/${v.rule}: ${v.message}`);
  if (out.violations.length && forced) {
    lines.push(`  --force: scrivo lo stesso ${id}, le ${out.violations.length} violazioni restano`);
  }
  return lines;
}
