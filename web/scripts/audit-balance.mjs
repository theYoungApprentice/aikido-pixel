// Equilibrio: dove cade la verticale del bacino rispetto alla base d'appoggio, fotogramma per fotogramma.
// E' una MISURA, non una regola: vedi il limite qui sotto, per cui non puo' ancora diventare un controllo.
//
// Serve per la caduta (ukemi): la sequenza `stable -> balance_lost -> protective_shape -> ground_contact ->
// energy_dissipation -> recovery` ha senso solo se si sa dire quando l'equilibrio e' perso, e oggi non si sa
// con la precisione che servirebbe.
//
// LIMITE, da leggere prima dei numeri: la base d'appoggio e' l'involucro dei GIUNTI che toccano terra, e lo
// scheletro non ha il calcagno. In piedi i punti sono caviglie e punte, quindi la base finisce dove sta la
// caviglia e il tallone vero - cinque o sei centimetri piu' indietro - non c'e'. Una guardia corretta risulta
// cosi' "fuori" di qualche centimetro: nel kihon tori misura -5,2 cm nella guardia iniziale, che non vuol
// dire sbilanciato, vuol dire che manca il tallone. Finche' la sagoma del piede non si ricava dal rig (come
// si e' fatto per gli assi della mano, vedi src/rig/handaxes.js) i valori vicini allo zero non si possono
// leggere come un verdetto.
//
// La base DEGENERE (meno di tre punti, segnata "linea") e' un altro caso da non confondere: un attore che
// appoggia su due soli giunti sta su una linea, e sulla linea la distanza e' per forza negativa.
//
// E un terzo caso: a corpo disteso la misura non vuol dire niente. La base e' presa fra i giunti entro 8 cm
// dal piu' basso, cioe' fra gli ARTI; un corpo a faccia in giu' appoggia col bacino e col petto, che stanno
// piu' in alto per lo spessore del corpo e restano fuori dal conto. Nell'osae dell'ikkyo uke misura -39 cm
// mentre e' sdraiato: non e' sbilanciato, e' che la misura non e' fatta per quella posa.
//
// Uso: node scripts/audit-balance.mjs [id] [passo]
//   id    voce di data/poses (default: combo/tachi.katate-dori-ai-hanmi.ikkyo)
//   passo secondi fra un campione e l'altro (default 0.1)
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { balanceMargin, supportBase } from '../src/rig/phases.js';
import { sample } from '../src/anim/player.js';

const [id = 'combo/tachi.katate-dori-ai-hanmi.ikkyo', stepArg] = process.argv.slice(2);
const step = Number(stepArg) || 0.1;
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'data');
const anim = JSON.parse(readFileSync(join(root, 'poses', `${id}.json`), 'utf8'));

const phaseAt = (t) => (anim.phases ?? []).find((p) => t >= p.time[0] - 1e-6 && t <= p.time[1] + 1e-6)?.id ?? '';
const cell = (j) => {
  const base = supportBase(j);
  const m = balanceMargin(j) * 100;
  return `${m.toFixed(1).padStart(7)} ${(base.length < 3 ? 'linea' : `${base.length} punti`).padEnd(8)}`;
};

console.log(`${id}: verticale del bacino rispetto alla base d'appoggio, in cm (negativo = fuori)`);
console.log(`${'t'.padEnd(6)}${anim.actors.map((a) => `${a} (cm)  base    `).join('')}fase`);
const end = anim.keyframes.at(-1).t;
for (let t = 0; t <= end + 1e-9; t += step) {
  const tt = Math.round(t * 1000) / 1000;
  const s = sample(anim, tt);
  console.log(String(tt).padEnd(6) + anim.actors.map((a) => cell(s[a].joints)).join(' ') + ' ' + phaseAt(tt));
}
console.log('\nI valori entro ~6 cm da zero non sono leggibili: manca il tallone (vedi la testa di questo file).');
