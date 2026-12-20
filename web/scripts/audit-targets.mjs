// I bersagli che diamo al risolutore sono RAGGIUNGIBILI?
//
// Perche' esiste. Finora si verificava la soluzione: i limiti articolari sul rig (audit-joints), le
// compenetrazioni (audit-collisions), l'orientamento della mano a schermo (audit-handframe). Nessuno
// verificava l'INGRESSO. Quando un bersaglio chiede una posa che nessun braccio puo' assumere, il
// risolutore fa del suo meglio, resta lontano, e il resoconto dice solo "palmo a 60 gradi dal bersaglio":
// sembra che il risolutore non converga, mentre sta rifiutando correttamente una richiesta impossibile.
//
// Caso che ha portato a scrivere questo controllo: nella fase di taglio il bersaglio del palmo della destra
// di tori chiedeva una prono-supinazione che sale da 97 a 242 gradi, cioe' 62 oltre il fondo corsa di 180,
// perche' il palmo era agganciato alla direzione dell'avambraccio di uke, che durante il taglio ruota: la
// mano di tori veniva trascinata oltre il proprio arco. L'istruttore l'aveva descritto a parole prima che
// lo trovassimo: «lo vedo continuare a girare in quella direzione, mentre dovrebbe poi ruotare in senso
// opposto insieme all'avambraccio portando la mano verticale di taglio sul polso di uke».
//
// Uso: node scripts/audit-targets.mjs [intervallo]
// Esce con codice 1 se un bersaglio e' fuori dall'arco di un'articolazione.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARM_LIMITS, wristAngles } from '../src/rig/arm.js';
import { legExceedances } from '../src/rig/limits.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [range = '1.69-2.72'] = process.argv.slice(2);
const data = JSON.parse(readFileSync(join(root, '..', 'solver', 'targets', `${range}.json`), 'utf8'));

const nz = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// La prono-supinazione e' definita a meno di un giro: si riporta nell'intervallo in cui l'arco e' espresso,
// cosi' 242 non viene letto come -118 (che sembrerebbe dentro i limiti dal lato sbagliato).
const unwrap = (p) => { let x = p; while (x > 270) x -= 360; while (x < -90) x += 360; return x; };
const over = (v, [lo, hi]) => (v < lo ? v - lo : (v > hi ? v - hi : 0));

const problems = [];
const series = {};
for (const fr of data.frames) {
  for (const actor of data.actors) {
    const J = fr[actor].joints;
    // Gambe: le stesse soglie del controllo sull'animazione.
    for (const side of ['l', 'r']) {
      for (const x of legExceedances(J, side, actor)) {
        (series[`${actor}.${side} ${x.label}`] ??= []).push({ t: fr.t, v: x.value, lim: x.limit });
      }
    }
    // Mani: l'orientamento richiesto, tradotto negli angoli del polso.
    for (const side of ['l', 'r']) {
      const h = fr.hands?.[actor]?.[side];
      if (!h?.aim || !h?.palmDir) continue;
      const fore = nz(sub(J[`${side}Wrist`], J[`${side}Elbow`]));
      const hinge = nz(cross(sub(J[`${side}Elbow`], J[`${side}Shoulder`]),
                             sub(J[`${side}Wrist`], J[`${side}Elbow`])));
      const w = wristAngles(fore, hinge, nz(h.aim), nz(h.palmDir), side);
      const pron = unwrap(w.pronation);
      for (const [name, val, lim] of [
        ['prono-supinazione', pron, ARM_LIMITS.pronation],
        ['flessione polso', w.flex, ARM_LIMITS.wristFlex],
        ['deviazione polso', w.dev, ARM_LIMITS.wristDev],
      ]) {
        const ex = over(val, lim);
        if (ex !== 0) (series[`${actor}.${side} ${name}`] ??= []).push({ t: fr.t, v: val, lim });
      }
      // Continuita' della richiesta: una mano vera non cambia faccia senza fare mezzo giro.
      const key = `${actor}.${side}`;
      const prev = series[`__pron_${key}`];
      if (prev !== undefined) {
        const d = Math.abs(pron - prev) * data.hz;
        if (d > 360) (series[`${key} la richiesta di prono-supinazione salta`] ??= [])
          .push({ t: fr.t, v: d, lim: 360, rate: true });
      }
      series[`__pron_${key}`] = pron;
    }
  }
}

console.log(`bersagli ${range}: ${data.frames.length} fotogrammi, ${data.hz} Hz\n`);
for (const [k, list] of Object.entries(series)) {
  if (k.startsWith('__')) continue;
  const worst = list.reduce((a, b) => (Math.abs(b.v) > Math.abs(a.v) ? b : a));
  const unit = worst.rate ? ' gradi/s' : ' gradi';
  const lim = Array.isArray(worst.lim) ? `[${worst.lim}]` : worst.lim;
  console.log(`  ${k.padEnd(46)} ${list.length}/${data.frames.length} fotogrammi, `
    + `peggiore ${worst.v.toFixed(0)}${unit} (limite ${lim}) a t=${worst.t.toFixed(2)}`);
  problems.push(k);
}
if (!problems.length) console.log('  nessun bersaglio fuori dagli archi articolari');
else console.log(`\n${problems.length} serie di bersagli che nessun corpo puo' raggiungere: finche' ci sono, `
  + `lo scarto del risolutore NON misura quanto e' bravo il risolutore.`);
process.exit(problems.length ? 1 : 0);
