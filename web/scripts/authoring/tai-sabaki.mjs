// Tai sabaki del 6° kyu, da soli: Kaiten, Tenkan, Tenshin, Irimi-tenkan, Ushiro-tenkan.
// Genera data/authoring/move/<id>.spec.json (un solo attore: tori). Poi: npm run build:poses.
// Uso: node scripts/authoring/tai-sabaki.mjs
//
// ATTENZIONE, LEGGERE PRIMA DI FIDARSI. Questi non vengono da un video ne' da una lezione: sono la
// pedana come la conosco io, scritta in modo da poter essere corretta in mezzo minuto. Ogni movimento e'
// una tabella di passi (quale piede si muove, dove arriva, di quanto gira il bacino) e il resto del
// corpo lo mette il builder. Sono BOZZE: si guardano nel viewer (Movimenti base), si correggono con
// l'editor (?edit=1) e si risalvano. Le correzioni finiscono in <id>.edits.json e non vengono cancellate
// quando questo file viene rigenerato.
//
// Dove le scuole divergono, e dove quindi e' piu' probabile che sia da correggere:
//   - KAITEN e USHIRO-TENKAN: qui sono due cose distinte (kaiten = giro sul posto portando indietro il
//     piede davanti; ushiro-tenkan = passo indietro del piede davanti dietro l'altro, poi giro). Diverse
//     scuole chiamano kaiten quello che qui e' ushiro-tenkan.
//   - TENSHIN: qui e' arretramento in diagonale aprendo la linea, con lo stesso piede davanti.
//
// Convenzioni: si parte in migi-hanmi (destro avanti), bacino a yaw 0 (guarda verso +Z), al centro del
// tatami. Le posizioni dei piedi sono nel riferimento del bacino (lat = verso sinistra, fwd = avanti) e
// diventano coordinate del mondo nel keyframe in cui il piede si appoggia: un piede fermo NON si
// ricalcola, resta dov'e' (e' il motivo per cui qui si tengono le posizioni nel mondo, vedi lib.mjs).

import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { frame, foot, pivot, at3, r3 } from './lib.mjs';

const HIP = 0.86; // altezza del bacino in guardia (m)
const LEAN = [4, 0]; // busto appena avanti, come nella guardia dell'ikkyo

// Guardia di partenza, nel riferimento del bacino. Le posizioni sono PER PIEDE, non per ruolo: il piede
// destro sta a destra del bacino (lat negativo) sia quando e' davanti sia quando e' dietro. Legarle al
// ruolo ("davanti"/"dietro") fa incrociare le gambe appena un piede passa davanti all'altro — misurato:
// caviglie a -31 cm sul lato dopo il tenkan, cioe' la sinistra a destra della destra.
const POSTO = {
  // piede, quando e' DAVANTI: avanti e sul proprio lato, di taglio
  avanti: { r: { lat: -0.16, fwd: 0.28, yaw: 0 }, l: { lat: 0.16, fwd: 0.28, yaw: 0 } },
  // piede, quando e' DIETRO: indietro, piu' largo e aperto in fuori
  dietro: { r: { lat: -0.2, fwd: -0.16, yaw: -53 }, l: { lat: 0.2, fwd: -0.16, yaw: 53 } },
};
/** Passo: il piede `f` va al suo posto (`avanti` o `dietro`) nella guardia, nel riferimento nuovo. */
const passo = (f, ruolo) => ({ foot: f, ...POSTO[ruolo][f] });

/** Mani in guardia (tegatana), nel riferimento del bacino: davanti al corpo, altezza del plesso.
 *  Tenute avanti di 40 cm: piu' vicine al corpo il solutore del braccio infila il gomito nel petto
 *  (misurato: braccio dentro il petto per 12 cm durante il giro). */
const guardia = (fr) => ({
  hands: {
    r: at3(fr, -0.14, 0.42, 1.06),
    l: at3(fr, 0.1, 0.3, 0.99),
  },
  elbow: { r: [-0.3, -1, 0.1], l: [0.3, -1, 0.1] },
  hand: {
    r: { state: 'tegatana', palm: [0.99, 0, -0.139] },
    l: { state: 'tegatana', palm: [-0.99, 0, 0.139] },
  },
});

/** Punto [x, z] ruotato di `deg` attorno al centro `c`, con lo stesso verso di yaw del builder. */
function rotAround(p, c, deg) {
  const a = (deg * Math.PI) / 180;
  const dx = p[0] - c[0];
  const dz = p[1] - c[1];
  return [r3(c[0] + dx * Math.cos(a) + dz * Math.sin(a)), r3(c[1] - dx * Math.sin(a) + dz * Math.cos(a))];
}

/**
 * Costruisce i keyframe di un movimento.
 * `passi`: lista di { t, id, minor, label, turn, about, place, shift, step, pivotR, pivotL, hip }
 *   turn    gradi di rotazione del bacino, assoluti dall'inizio
 *   about   'r' | 'l': il giro avviene ATTORNO a quel piede, che resta piantato. Bacino e altro piede
 *           ruotano rigidamente attorno a lui della differenza di `turn` rispetto al keyframe prima:
 *           e' quello che fa un tenkan. Nota: una rotazione rigida lascia davanti LO STESSO piede
 *           (verificato misurando le caviglie), perche' la guardia gira tutta insieme al corpo.
 *   place   { foot, ruolo }: mette il bacino in modo che QUEL piede, dove si trova adesso, risulti
 *           'avanti' o 'dietro' nella guardia. Serve quando il movimento e' definito da come si finisce
 *           ("il destro passa dietro, davanti resta il sinistro") invece che da quanto si arretra: cosi'
 *           la posa finale e' quella dichiarata e non il risultato di uno spostamento indovinato.
 *   shift   [lat, fwd]: spostamento del bacino nel riferimento INIZIALE
 *   step    passo('r'|'l', 'avanti'|'dietro'): quel piede si stacca e va al suo posto nel riferimento NUOVO
 *   pivotR/pivotL  gradi di scarto fra lo yaw di quel piede e quello del bacino (0 = allineato)
 * Il piede che non compare resta dov'e'.
 */
function build(passi) {
  const start = frame([0, 0], 0);
  let feet = {
    r: foot(start, POSTO.avanti.r.lat, POSTO.avanti.r.fwd, POSTO.avanti.r.yaw),
    l: foot(start, POSTO.dietro.l.lat, POSTO.dietro.l.fwd, POSTO.dietro.l.yaw),
  };
  let rootW = [0, 0];
  let prevTurn = 0;
  const kfs = [];
  for (const p of passi) {
    const turn = p.turn ?? 0;
    if (p.about) {
      // Rotazione rigida attorno al perno: il corpo gira, il piede piantato resta nel suo punto.
      const c = [feet[p.about][0], feet[p.about][1]];
      const d = turn - prevTurn;
      rootW = rotAround(rootW, c, d);
      const other = p.about === 'r' ? 'l' : 'r';
      const f = feet[other];
      feet = { ...feet, [other]: [...rotAround([f[0], f[1]], c, d), f[2] ?? 0, Math.round((f[3] ?? 0) + d)] };
    } else if (p.place) {
      // Bacino ricavato dal piede fermo: root = piede - (lato * lat + avanti * fwd) del posto voluto.
      const q = POSTO[p.place.ruolo][p.place.foot];
      const fr0 = frame([0, 0], turn);
      const fp = feet[p.place.foot];
      rootW = [r3(fp[0] - (fr0.l[0] * q.lat + fr0.f[0] * q.fwd)), r3(fp[1] - (fr0.l[1] * q.lat + fr0.f[1] * q.fwd))];
    } else if (p.shift) {
      rootW = [r3(start.l[0] * p.shift[0] + start.f[0] * p.shift[1]), r3(start.l[1] * p.shift[0] + start.f[1] * p.shift[1])];
    }
    const fr = frame(rootW, turn);
    if (p.step) {
      const s = p.step;
      feet = { ...feet, [s.foot]: foot(fr, s.lat, s.fwd, s.yaw ?? 0) };
    }
    for (const [side, off] of [['r', p.pivotR], ['l', p.pivotL]]) {
      if (off !== undefined) feet = { ...feet, [side]: pivot(feet[side], turn + off) };
    }
    prevTurn = turn;
    kfs.push({
      t: p.t,
      ...(p.id ? { id: p.id } : {}),
      ...(p.minor ? { minor: true } : {}),
      label: p.label,
      tori: {
        root: fr.root,
        yaw: turn,
        hip: p.hip ?? HIP,
        lean: LEAN,
        twist: 0,
        feet: { r: feet.r, l: feet.l },
        // Le ginocchia si piegano verso DOVE GUARDA il bacino: la direzione e' nel mondo, quindi va
        // girata insieme al corpo. Con una direzione fissa, dopo mezzo giro il ginocchio si piegherebbe
        // all'indietro.
        knee: { r: [fr.f[0], 0.05, fr.f[1]], l: [fr.f[0], 0.05, fr.f[1]] },
        ...guardia(fr),
      },
    });
  }
  return kfs;
}

// ------------------------------------------------------------------ i cinque movimenti
const MOVIMENTI = {
  tenkan: {
    name: 'Tenkan',
    nota: 'Il destro (davanti) resta piantato e gira sull\'avampiede; il sinistro descrive un arco '
      + 'dietro e il bacino ruota di 180 gradi attorno al destro. Si finisce guardando da dove si '
      + 'veniva, ancora in migi-hanmi: la guardia gira tutta insieme al corpo, quindi davanti resta il '
      + 'destro (verificato misurando le caviglie).',
    passi: [
      { t: 0, id: 'start', label: 'Migi-hanmi: destro avanti, bacino verso l\'attacco', turn: 0 },
      { t: 0.4, minor: true, label: 'Il bacino comincia a girare attorno al destro, il sinistro parte in arco', turn: 60, about: 'r', pivotR: -40 },
      { t: 0.75, minor: true, label: 'Il sinistro e\' a meta\' dell\'arco, aperto di lato', turn: 120, about: 'r', pivotR: -50 },
      { t: 1.1, id: 'end', label: 'Arco chiuso: 180 gradi attorno al destro, si guarda da dove si veniva', turn: 180, about: 'r', pivotR: -40 },
    ],
  },
  kaiten: {
    name: 'Kaiten',
    nota: 'Giro sul posto attorno al piede DIETRO: il sinistro resta piantato e il destro passa in arco, '
      + 'mentre il bacino ruota di 180 gradi. Differenza con il tenkan: li\' il perno e\' il piede davanti, '
      + 'qui quello dietro, e il bacino gira dall\'altra parte. Anche qui davanti resta il destro. '
      + 'ATTENZIONE: alcune scuole chiamano kaiten quello che qui e\' ushiro-tenkan.',
    passi: [
      { t: 0, id: 'start', label: 'Migi-hanmi: destro avanti', turn: 0 },
      { t: 0.4, minor: true, label: 'Il bacino gira attorno al sinistro, il destro si alleggerisce', turn: 60, about: 'l', pivotL: -40 },
      { t: 0.75, minor: true, label: 'Il destro passa in arco, a meta\' del giro', turn: 120, about: 'l', pivotL: -50 },
      { t: 1.1, id: 'end', label: 'Giro chiuso: 180 gradi, destro ancora davanti ma dall\'altra parte', turn: 180, about: 'l', pivotL: -40 },
    ],
  },
  tenshin: {
    name: 'Tenshin',
    nota: 'Arretramento che apre la linea: il sinistro va indietro e di lato, il bacino ruota di '
      + 'circa 45 gradi e il destro gira sull\'avampiede. Destro ancora davanti, corpo fuori linea.',
    passi: [
      { t: 0, id: 'start', label: 'Migi-hanmi: destro avanti', turn: 0 },
      { t: 0.45, minor: true, label: 'Il peso va indietro, il bacino comincia ad aprirsi', turn: 20, shift: [0.1, -0.2], pivotR: 0 },
      { t: 0.9, id: 'end', label: 'Il sinistro e\' arretrato in diagonale: linea aperta di 45 gradi', turn: 45, shift: [0.25, -0.45], pivotR: 0, step: passo('l', 'dietro') },
    ],
  },
  'irimi-tenkan': {
    name: 'Irimi-tenkan',
    nota: 'Prima irimi: il destro entra in avanti e appena fuori linea, il bacino avanza senza '
      + 'girare. Poi tenkan: il bacino gira di 180 gradi attorno al destro e il sinistro chiude l\'arco. '
      + 'I primi due keyframe da soli sono l\'irimi (il keyframe `irimi`).',
    passi: [
      { t: 0, id: 'start', label: 'Migi-hanmi: destro avanti', turn: 0 },
      { t: 0.6, id: 'irimi', label: 'Irimi: il destro entra in avanti e fuori linea, il bacino lo segue', turn: 0, shift: [-0.12, 0.5], step: passo('r', 'avanti') },
      { t: 1.0, minor: true, label: 'Il bacino comincia a girare attorno al destro entrato', turn: 60, about: 'r', pivotR: -40 },
      { t: 1.35, minor: true, label: 'Il sinistro e\' a meta\' dell\'arco', turn: 120, about: 'r', pivotR: -50 },
      { t: 1.7, id: 'end', label: 'Tenkan chiuso: 180 gradi attorno al destro entrato', turn: 180, about: 'r', pivotR: -40 },
    ],
  },
  'ushiro-tenkan': {
    name: 'Ushiro-tenkan',
    nota: 'Giro all\'indietro: il destro fa un passo indietro passando dietro il sinistro, che resta '
      + 'piantato, e il bacino ruota di 180 gradi. Alla fine il sinistro e\' il piede davanti '
      + '(hidari-hanmi), perche\' e\' il destro ad essere andato dietro.',
    passi: [
      { t: 0, id: 'start', label: 'Migi-hanmi: destro avanti', turn: 0 },
      { t: 0.45, minor: true, label: 'Il destro si stacca e comincia a passare dietro il sinistro', turn: 60, place: { foot: 'l', ruolo: 'avanti' }, pivotL: -40, step: passo('r', 'dietro') },
      { t: 0.8, minor: true, label: 'Il corpo e\' a meta\' del giro, il destro arretra', turn: 120, place: { foot: 'l', ruolo: 'avanti' }, pivotL: -40, step: passo('r', 'dietro') },
      { t: 1.1, id: 'end', label: 'Passo indietro chiuso: 180 gradi, sinistro davanti (hidari-hanmi)', turn: 180, place: { foot: 'l', ruolo: 'avanti' }, pivotL: -30, step: passo('r', 'dietro') },
    ],
  },
};

const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'authoring', 'move');
for (const [id, m] of Object.entries(MOVIMENTI)) {
  const spec = {
    schemaVersion: 1,
    id,
    kind: 'move',
    variant: null,
    status: 'draft',
    title: m.name,
    note: `${m.nota} BOZZA generata da web/scripts/authoring/tai-sabaki.mjs: la pedana non viene da un `
      + 'video ne\' da una lezione, va rivista con l\'istruttore e corretta nell\'editor (?edit=1).',
    actors: ['tori'],
    keyframes: build(m.passi),
    camera: [3.2, 2.2, 3.2],
  };
  const file = join(out, `${id}.spec.json`);
  writeFileSync(file, `${JSON.stringify(spec, null, 2)}\n`);
  console.log('spec:', file, spec.keyframes.length, 'keyframe');
}
