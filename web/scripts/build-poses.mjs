// Compila le spec di authoring (data/authoring/<tipo>/<id>.spec.json) nelle animazioni
// con i giunti (data/poses/<tipo>/<id>.json). Segnala i polsi che non raggiungono il bersaglio e
// rifiuta le animazioni che violano le regole delle fasi (src/rig/phases.js).
// Uso: node scripts/build-poses.mjs
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildActorPose, compileAnimation, reachError } from '../src/rig/builder.js';
import { applyEdits } from '../src/rig/edits.js';
import { validateAnimation } from '../src/rig/schema.js';
import { checkInvariants, floorDips } from '../src/rig/phases.js';
import { handSpec, CONTACT_STATES } from '../src/rig/handposes.js';
import { resolveGrip, gripGap } from '../src/rig/grip.js';
import { sample } from '../src/anim/player.js';
import { animationPenetrations } from '../src/rig/collision.js';

const norm2 = (v) => {
  const l = Math.hypot(v[0], v[1]) || 1;
  return [v[0] / l, v[1] / l];
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const authoring = join(root, 'authoring');
const REACH_WARN = 0.03; // metri

let problems = 0;
for (const kind of readdirSync(authoring)) {
  const dir = join(authoring, kind);
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.spec.json'))) {
    let spec = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    // Correzioni manuali dell'editor del viewer (<id>.edits.json): si applicano sopra la spec generata,
    // cosi' rigenerare la spec non le cancella. Vedi src/rig/edits.js.
    const editsFile = join(dir, file.replace('.spec.json', '.edits.json'));
    if (existsSync(editsFile)) {
      const edits = JSON.parse(readFileSync(editsFile, 'utf8'));
      const applied = applyEdits(spec, edits);
      spec = applied.spec;
      const { patched, inserted, removed } = applied.stats;
      console.log(`  correzioni ${spec.id}: ${patched} keyframe corretti, ${inserted} aggiunti, ${removed} tolti`);
      for (const key of applied.orphans) {
        console.warn(`  AVVISO correzione orfana ${spec.id} '${key}': il keyframe non esiste piu' nella spec, la correzione NON e' stata applicata`);
        problems++;
      }
    }
    const anim = compileAnimation(spec);
    const errors = validateAnimation(anim);
    if (errors.length) {
      console.error(`ERRORE ${spec.id}:`, errors);
      problems++;
      continue;
    }
    // Controllo portata braccia.
    spec.keyframes.forEach((kf, i) => {
      for (const actor of spec.actors) {
        const pose = buildActorPose(kf[actor], actor);
        for (const side of ['l', 'r']) {
          const err = reachError(kf[actor], pose, side);
          if (err > REACH_WARN) {
            console.warn(`  avviso ${spec.id} kf${i} ${actor}.${side}: polso a ${(err * 100).toFixed(1)} cm dal bersaglio`);
          }
        }
      }
    });
    // Controllo prese: il palmo deve appoggiare sull'arto afferrato.
    anim.keyframes.forEach((kf, i) => {
      for (const actor of anim.actors) {
        for (const side of ['l', 'r']) {
          const spec = handSpec(kf[actor].hands?.[side]);
          if (!CONTACT_STATES.has(spec.state) || !spec.grip) continue;
          const grip = resolveGrip(spec.grip, kf);
          const gap = gripGap(kf[actor].joints, side, grip, actor, spec.grip.side ?? null);
          if (gap > 0.03) {
            console.warn(`  presa kf${i} ${actor}.${side} -> ${spec.grip.actor}.${spec.grip.joint}: palmo a ${(gap * 100).toFixed(1)} cm dal punto di presa (braccio corto?)`);
          }
        }
      }
    });
    // Controllo gambe: nel riferimento del bacino il piede sinistro deve stare a sinistra del destro
    // (gambe incrociate = posa impossibile), anche nei fotogrammi interpolati tra i keyframe.
    const STANCE_MIN = 0.06; // m, distanza laterale minima tra le caviglie
    const crossed = new Set();
    for (let t = 0; t <= anim.keyframes.at(-1).t + 1e-9; t += 0.05) {
      const s = sample(anim, t);
      for (const actor of anim.actors) {
        const j = s[actor].joints;
        const lat = norm2([j.lHip[0] - j.rHip[0], j.lHip[2] - j.rHip[2]]);
        const w = (j.lAnkle[0] - j.rAnkle[0]) * lat[0] + (j.lAnkle[2] - j.rAnkle[2]) * lat[1];
        const kneeling = j.lKnee[1] < 0.15 || j.rKnee[1] < 0.15 || j.pelvis[1] < 0.35;
        const key = `${actor}@${s.segment}`;
        if (!kneeling && w < STANCE_MIN && !crossed.has(key)) {
          crossed.add(key);
          console.warn(`  gambe ${spec.id} ${actor} t=${t.toFixed(2)} (kf${s.segment}->kf${s.segment + 1}): caviglie a ${(w * 100).toFixed(1)} cm sul lato (incrociate o in linea)`);
        }
      }
    }
    // Compenetrazioni (capsule sui giunti, collision.js): avviso riassuntivo; dove una fase ha la regola
    // noPenetration la violazione e' un errore (sotto). Dettaglio: scripts/audit-collisions.mjs.
    const pens = animationPenetrations(anim, sample, { step: 0.04 });
    if (pens.length) {
      const worst = [...pens].sort((x, y) => y.worst - x.worst).slice(0, 3)
        .map((g) => `${g.a} dentro ${g.b} ${(g.worst * 100).toFixed(1)} cm a t=${g.at}`).join('; ');
      console.warn(`  compenetrazioni ${spec.id}: ${pens.length} (da t=${pens[0].from}); le peggiori: ${worst}`);
    }
    // Giunti sotto il tatami: avviso come le compenetrazioni fra corpi; dove una fase dichiara
    // noPenetration diventa una violazione (sotto). Il pavimento non lo guardava nessuno.
    for (const actor of anim.actors) {
      const dips = floorDips(anim, actor);
      if (dips.length) {
        const worst = dips.slice(0, 3).map((d) => `${d.joint} ${(d.depth * 100).toFixed(1)} cm a t=${d.t}`).join('; ');
        console.warn(`  sotto il tatami ${spec.id} ${actor}: ${dips.length} giunti; i peggiori: ${worst}`);
      }
    }
    // Fasi e regole della tecnica: una violazione e' un errore (non si scrive il file), non un avviso.
    const violations = checkInvariants(anim);
    for (const v of violations) console.error(`  VIOLAZIONE ${spec.id} ${v.phase ?? 'globale'}/${v.rule}: ${v.message}`);
    if (violations.length) {
      problems++;
      // Con --force il file si scrive lo stesso, ma le violazioni restano segnalate e il codice di uscita
      // resta 1. Serve perche' i bersagli del risolutore si esportano DA questo file: senza, una violazione
      // che tocca al risolutore chiudere (compenetrazioni, contatti nell'ultimo terzo) blocca anche la
      // produzione dei bersagli, e il viewer continua a mostrare una traccia vecchia senza dirlo. E'
      // successo: il file delle pose e' rimasto fermo un giorno intero mentre si correggeva il modello.
      if (!process.argv.includes('--force')) continue;
      console.error(`  --force: scrivo lo stesso ${spec.id}, le ${violations.length} violazioni restano`);
    }
    const outDir = join(root, 'poses', kind);
    if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
    const outFile = join(outDir, file.replace('.spec.json', '.json'));
    writeFileSync(outFile, JSON.stringify(anim, null, 2) + '\n');
    console.log(`OK ${spec.id} -> ${outFile}`);
  }
}
process.exit(problems ? 1 : 0);
