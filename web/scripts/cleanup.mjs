// Motion cleanup temporale: analisi, candidato, confronto, applicazione esplicita.
// Non cambia nulla se non con `applica`, e il candidato resta in un file a parte.
//
// Uso:
//   node scripts/cleanup.mjs analizza <anim> [config.json]   mostra ancore, contatti e misure, senza toccare nulla
//   node scripts/cleanup.mjs candidato <anim> [config.json]  scrive <anim>.cleanup.json e il confronto prima/dopo
//   node scripts/cleanup.mjs applica <anim>                  sostituisce l'animazione col candidato (backup .bak)
//   node scripts/cleanup.mjs annulla <anim>                  ripristina dal backup
//
// La configurazione (facoltativa) accetta: { step, iterations, smooth, fidelity, footTol, gripTol,
// anchors: [istanti], contacts: [...] }. Senza ancore esplicite usa i keyframe non `minor`, dichiarandolo.
import { readFileSync, writeFileSync, existsSync, renameSync, copyFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, cleanupCandidate, compare, DEFAULTS } from '../src/anim/cleanup.js';
import { validateAnimation } from '../src/rig/schema.js';
import { checkInvariants } from '../src/rig/phases.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data', 'poses');
const [cmd = 'analizza', animId = 'combo/tachi.katate-dori-ai-hanmi.ikkyo', cfgPath] = process.argv.slice(2);
const file = join(root, `${animId}.json`);
const candFile = join(root, `${animId}.cleanup.json`);
const bakFile = join(root, `${animId}.bak.json`);
if (!existsSync(file)) { console.error(`animazione non trovata: ${file}`); process.exit(2); }
const anim = JSON.parse(readFileSync(file, 'utf8'));
const cfg = cfgPath ? JSON.parse(readFileSync(cfgPath, 'utf8')) : {};
const o = { ...DEFAULTS, ...cfg };
const cm = (m) => `${(m * 100).toFixed(1)} cm`;

const started = Date.now();
if (cmd === 'analizza') {
  const a = analyze(anim, o);
  console.log(`${animId}: ${anim.keyframes.length} keyframe, durata ${anim.keyframes.at(-1).t}s, passo di analisi ${o.step}s`);
  console.log(`Ancore: ${a.anchors.length}${cfg.anchors ? ' (dalla configurazione)' : ' (keyframe non `minor`, assunzione dichiarata: sono quelli che definiscono la tecnica)'}`);
  console.log(`Contatti: ${a.contacts.filter((c) => c.status === 'dichiarato').length} dichiarati, ${a.contacts.filter((c) => c.status === 'provvisorio').length} provvisori (piedi inferiti)`);
  for (const c of a.contacts) {
    console.log(`  ${c.actor}.${c.effector.padEnd(7)} ${c.kind.padEnd(6)} t=${c.from.toFixed(2)}..${c.to.toFixed(2)} ${c.status}`
      + `${c.target ? ` -> ${c.target.actor}.${c.target.joint}${c.target.mode ? ` (${c.target.mode})` : ''}` : ''} confidenza ${c.confidence}`);
  }
  for (const [actor, j] of Object.entries(a.before.jerk)) console.log(`Discontinuita' peggiore ${actor}: ${j.worst.toFixed(1)}° di variazione di velocita' a t=${j.at}`);
  console.log(`Scivolamento piedi: ${cm(a.before.footSlip)} (tolleranza ${cm(o.footTol)}) | scostamento prese: ${cm(a.before.gripGapMax)} (tolleranza ${cm(o.gripTol)})`);
  console.log('Non valutati: dinamica, equilibrio, correttezza marziale. Collisioni: vedi audit-collisions.');
} else if (cmd === 'candidato') {
  const a = analyze(anim, o);
  const cand = cleanupCandidate(anim, { ...o, anchors: a.anchors, contacts: a.contacts });
  const errors = validateAnimation(cand);
  if (errors.length) { console.error('candidato non valido:', errors.slice(0, 5)); process.exit(1); }
  const cmp = compare(anim, cand, a.contacts, { ...o, anchors: a.anchors });
  writeFileSync(candFile, `${JSON.stringify(cand, null, 2)}\n`);
  console.log(`Candidato: ${candFile} (${cand.keyframes.length} keyframe, da ${anim.keyframes.length})`);
  console.log(`Ancore intatte: errore massimo ${(cmp.anchorError * 1000).toExponential(2)} mm ${cmp.anchorError <= 1e-6 ? '(esatte)' : '(NON esatte: candidato da NON applicare)'}`);
  for (const actor of anim.actors) {
    console.log(`Discontinuita' ${actor}: ${cmp.before.jerk[actor].worst.toFixed(1)}° -> ${cmp.after.jerk[actor].worst.toFixed(1)}°`);
  }
  console.log(`Scivolamento piedi: ${cm(cmp.before.footSlip)} -> ${cm(cmp.after.footSlip)} (tolleranza ${cm(o.footTol)})`);
  console.log(`Scostamento prese: ${cm(cmp.before.gripGapMax)} -> ${cm(cmp.after.gripGapMax)} (tolleranza ${cm(o.gripTol)})`);
  console.log(`Lunghezze ossa: errore ${cm(cmp.after.boneError)} | deviazione massima dall'originale: ${cm(cmp.deviation)}`);
  const viol = checkInvariants(cand);
  console.log(viol.length ? `Regole delle fasi violate dal candidato: ${viol.length}` : 'Regole delle fasi: nessuna violazione');
  for (const v of viol.slice(0, 5)) console.log(`  ${v.phase ?? 'globale'}/${v.rule}: ${v.message}`);
  console.log(cmp.ok && !viol.length ? 'Esito: applicabile' : 'Esito: NON applicabile senza intervento (vincoli rigidi o regole non rispettati)');
  console.log(`Tempo: ${((Date.now() - started) / 1000).toFixed(1)}s`);
} else if (cmd === 'applica') {
  if (!existsSync(candFile)) { console.error('nessun candidato: esegui prima `candidato`'); process.exit(2); }
  copyFileSync(file, bakFile);
  renameSync(candFile, file);
  console.log(`Applicato. Backup: ${bakFile}. Per tornare indietro: node scripts/cleanup.mjs annulla ${animId}`);
} else if (cmd === 'annulla') {
  if (!existsSync(bakFile)) { console.error('nessun backup'); process.exit(2); }
  copyFileSync(bakFile, file);
  console.log(`Ripristinato da ${bakFile}`);
} else {
  console.error(`comando sconosciuto: ${cmd}`);
  process.exit(2);
}
