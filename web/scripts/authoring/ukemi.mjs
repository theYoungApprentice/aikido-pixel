// Ukemi del 5° kyu, da soli. Per ora uno: ushiro ukemi DA SEDUTO, il primo gradino della progressione.
// Genera data/authoring/move/<id>.spec.json (un solo attore: tori). Poi: npm run build:poses.
// Uso: node scripts/authoring/ukemi.mjs
//
// ATTENZIONE, LEGGERE PRIMA DI FIDARSI. Questa caduta non viene da un video ne' da una lezione: il
// livello di evidenza e' `authored_demo`, cioe' INVENTATA per avere qualcosa da correggere guardandolo.
// Una caduta sbagliata, a differenza di una tecnica sbagliata, puo' far male a chi la imita: finche'
// l'istruttore non l'ha vista, e' materiale di lavoro e basta.
//
// Perche' da seduto e perche' questa per prima: e' l'unico gradino che non chiede nessuno dei pezzi che
// al progetto mancano. Niente volo (il bacino parte gia' a terra), niente battuta dell'avambraccio (le
// braccia accompagnano, non colpiscono: il contatto di superficie non e' modellato), niente rotolamento
// sulla diagonale spalla-anca (si corica e risale, non passa sopra la spalla).
//
// Il pezzo che invece serviva, ed e' stato aggiunto per questa: `pelvisTilt` in src/rig/builder.js. Senza,
// il bacino restava orizzontale in ogni posa e si poteva coricare solo il busto; misurato allora, con il
// busto a 90 gradi le anche stavano ancora alla stessa quota e i polsi finivano 42,9 cm sotto il tatami.
//
// Le altezze da terra NON sono scelte a occhio: vengono dai raggi delle capsule del corpo
// (src/rig/collision.js), che sono la meta' della profondita' di quel tratto. Da seduto il bacino sta al
// livello delle cosce appoggiate, da coricato al livello del busto appoggiato.
import { writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { frame, at, at3, r3 } from './lib.mjs';
import { BODY_RADII } from '../../src/rig/collision.js';
import { buildActorPose } from '../../src/rig/builder.js';
import { bodyFor } from '../../src/rig/skeleton.js';

// Altezza del bacino: appoggiato sulle cosce da seduto, sul dorso da coricato.
const SEDUTO = BODY_RADII.thigh; // 0,09 m
const CORICATO = BODY_RADII.torsoDepth; // 0,105 m
// Quanto sta alto il busto quando e' a terra: serve come soglia del contatto col suolo, non come posizione.
const SUOLO_BUSTO = r3(BODY_RADII.torsoDepth + 0.025);

// Tori guarda verso +Z e cade all'indietro, cioe' verso -Z. Resta sul posto: un ukemi da seduto non viaggia.
const FR = frame([0, 0], 0);

/**
 * Una posa della caduta. `tilt` e' l'inclinazione del bacino (negativa = indietro), `gambe` l'altezza
 * delle caviglie, `fwd` quanto stanno avanti rispetto al bacino.
 */
const BRACCIO = (() => { const l = bodyFor('tori').boneLength; return l.rElbow + l.rWrist; })();

/**
 * Braccia LUNGO IL FIANCO, ricavate dal corpo e non dal mondo.
 *
 * Due errori, tutti e due misurati prima di questa versione. Primo: un polso scritto nel riferimento del
 * bacino risultava fuori portata di 8-15 cm, perche' con il corpo coricato la spalla finisce fino a 45,5 cm
 * dietro al bacino (scripts/tmp-misura-braccia.mjs). Secondo: dando la direzione nel MONDO (verso +Z, cioe'
 * "avanti"), mentre il corpo rotola le braccia restavano puntate dove guarda il tatami e finivano protese
 * in avanti invece che lungo i fianchi. E' lo stesso scambio fra coordinate locali e del mondo che
 * AGENTS.md elenca fra le trappole gia' pagate.
 *
 * Qui la direzione va dalla SPALLA all'ANCA dello stesso lato, cioe' lungo il tronco verso i piedi: ruota
 * insieme al corpo per costruzione. `apertura` stacca il braccio dal fianco, `k` quanto e' disteso.
 */
const lungoIlFianco = (base, apertura, k) => {
  const p = buildActorPose(base, 'tori').joints;
  const polso = (sh, hip, segno) => {
    const d = [hip[0] - sh[0] + segno * apertura, hip[1] - sh[1], hip[2] - sh[2]];
    const n = Math.hypot(...d);
    return [r3(sh[0] + (d[0] / n) * BRACCIO * k), r3(sh[1] + (d[1] / n) * BRACCIO * k), r3(sh[2] + (d[2] / n) * BRACCIO * k)];
  };
  return { r: polso(p.rShoulder, p.rHip, -1), l: polso(p.lShoulder, p.lHip, 1) };
};

/**
 * Mento raccolto, anche questo relativo al corpo: la testa piega verso il proprio petto invece di
 * proseguire il busto. `k` e' quanto piega (0 = prosegue dritta). Scritto nel mondo puntava dove capitava.
 */
const mentoRaccolto = (base, k) => {
  const p = buildActorPose(base, 'tori').joints;
  const su = [p.neck[0] - p.spine[0], p.neck[1] - p.spine[1], p.neck[2] - p.spine[2]];
  const giu = [p.pelvis[0] - p.neck[0], p.pelvis[1] - p.neck[1], p.pelvis[2] - p.neck[2]];
  const ns = Math.hypot(...su);
  const ng = Math.hypot(...giu);
  const d = su.map((v, i) => (v / ns) * (1 - k) + (giu[i] / ng) * k);
  const n = Math.hypot(...d);
  return d.map((v) => r3(v / n));
};

const posa = ({ hip, tilt, lean = [0, 0], gambe, fwd, mani = null, braccia = null, mento = 0, ginocchia = [0, 1, 0] }) => {
  // Con il bacino coricato il polo del ginocchio segue il bacino e punterebbe in basso: le gambe si
  // piegherebbero dentro il tatami. `ginocchia` dice dove va il ginocchio, e va in alto.
  const base = {
    root: FR.root,
    yaw: FR.yaw,
    hip,
    pelvisTilt: [tilt, 0],
    lean,
    twist: 0,
    feet: {
      r: [...at(FR, -0.12, fwd), r3(gambe), 0],
      l: [...at(FR, 0.12, fwd), r3(gambe), 0],
    },
    knee: { r: ginocchia, l: ginocchia },
  };
  return {
    ...base,
    // Le braccia si scrivono SEMPRE in una caduta: lasciate libere pendono per gravita' (builder.js) e con
    // il corpo orizzontale pendono dentro il pavimento.
    hands: mani
      ? { r: at3(FR, -mani[0], mani[1], mani[2]), l: at3(FR, mani[0], mani[1], mani[2]) }
      : lungoIlFianco(base, braccia[0], braccia[1]),
    hand: { r: 'open', l: 'open' },
    ...(mento ? { head: mentoRaccolto(base, mento) } : {}),
  };
};

// Mento raccolto: la testa guarda il proprio ventre invece di proseguire il busto. Nella caduta
// all'indietro e' la cosa che protegge la nuca, ed e' l'unica parte di `protective_shape` che si puo'
// esprimere con i giunti che abbiamo (la schiena arrotondata no: un solo giunto fra bacino e collo).
// Tempi: il rotolamento ha bisogno di DENSITA', non di interpolazione. Con tre soli keyframe fra seduto e
// schiena a terra il corpo passava da quasi dritto a quasi orizzontale in un terzo di secondo, e si vedeva
// che era finto: in pixelart a bassa risoluzione il dettaglio articolare sparisce, il ritmo e la sagoma no.
//
// Mani: sono LUNGO I FIANCHI, cioe' il braccio disteso verso i piedi (`fwd` positivo), non ripiegato
// addosso al petto. Portandole indietro, dalla parte della testa, il gomito finiva 1,0-1,2 cm sotto il
// tatami nei fotogrammi fra i keyframe; alzandole per rimediare, le braccia si chiudevano sul petto. Con il
// braccio disteso verso i piedi gomito e polso restano alla quota della spalla, che e' dove stanno davvero.
const KEYFRAMES = [
  {
    t: 0,
    id: 'start',
    label: 'Seduto, gambe distese davanti, schiena dritta, mani sulle cosce',
    // Gambe DISTESE, non raccolte: con le caviglie sollevate di 14 cm e vicine, di profilo sembrava
    // accovacciato invece che seduto. La gamba e' lunga 85,6 cm e il piede appoggiato sta a 7,1 cm (la
    // quota di riposo della caviglia), quindi 80 cm avanti la tiene distesa senza tenderla a fondo corsa.
    tori: posa({ hip: SEDUTO, tilt: 0, lean: [6, 0], gambe: 0, fwd: 0.8, mani: [0.26, 0.4, 0.3], ginocchia: [0, 0.6, 1] }),
  },
  {
    t: 0.3,
    id: 'indietro',
    label: 'Il mento si raccoglie, le ginocchia si piegano e il bacino comincia a rotolare indietro',
    tori: posa({
      hip: r3(SEDUTO + 0.005), tilt: -20, lean: [8, 0], gambe: 0.04, fwd: 0.58,
      braccia: [0.34, 0.86], mento: 0.35,
    }),
  },
  {
    t: 0.5,
    id: 'lombare',
    label: 'La zona lombare arriva a terra e le gambe si raccolgono',
    tori: posa({
      hip: r3(SEDUTO + 0.01), tilt: -42, lean: [8, 0], gambe: 0.16, fwd: 0.42,
      braccia: [0.36, 0.86], mento: 0.4,
    }),
  },
  {
    t: 0.7,
    id: 'schiena',
    label: 'Il dorso scorre a terra, le gambe salgono',
    tori: posa({
      hip: r3(CORICATO - 0.01), tilt: -62, lean: [6, 0], gambe: 0.32, fwd: 0.3,
      braccia: [0.36, 0.88], mento: 0.4,
    }),
  },
  {
    t: 0.86,
    id: 'spalle',
    label: 'Arrivano le spalle, le gambe sono quasi sopra il bacino',
    tori: posa({
      hip: r3(CORICATO - 0.005), tilt: -78, lean: [3, 0], gambe: 0.44, fwd: 0.22,
      braccia: [0.34, 0.9], mento: 0.38,
    }),
  },
  {
    t: 1,
    id: 'fondo',
    label: 'Schiena a terra, gambe raccolte in alto, braccia lungo i fianchi',
    tori: posa({
      hip: CORICATO, tilt: -90, lean: [0, 0], gambe: 0.5, fwd: 0.16,
      braccia: [0.32, 0.9], mento: 0.35,
    }),
  },
  {
    t: 1.2,
    id: 'risale',
    label: 'Ancora disteso: le gambe scendono e il corpo si prepara a richiudersi',
    // Il busto resta allineato al bacino coricato (`lean` a zero), altrimenti si rialza: con il bacino a
    // -90 il suo "avanti" punta in alto, quindi 12 gradi di lean portavano la colonna a 22,0 cm da terra e
    // il contatto dichiarato saltava. Il corpo si richiude al keyframe dopo, non qui.
    tori: posa({
      hip: CORICATO, tilt: -90, lean: [0, 0], gambe: 0.34, fwd: 0.3,
      braccia: [0.32, 0.9], mento: 0.3,
    }),
  },
  {
    t: 1.45,
    id: 'seduto',
    label: 'Il corpo torna sul bacino, le gambe ancora piegate',
    tori: posa({
      hip: r3(SEDUTO + 0.01), tilt: -18, lean: [10, 0], gambe: 0.06, fwd: 0.5,
      braccia: [0.34, 0.86], mento: 0.35,
    }),
  },
  {
    t: 1.7,
    id: 'end',
    label: 'Seduto come all\'inizio, senza avere spinto con le mani',
    tori: posa({ hip: SEDUTO, tilt: 0, lean: [6, 0], gambe: 0, fwd: 0.8, mani: [0.26, 0.4, 0.3], ginocchia: [0, 0.6, 1] }),
  },
];

// Fasi: i nomi sono quelli della sequenza UISP delle cadute (README, "La caduta"), ma solo per le tappe
// che qui si possono davvero verificare. `protective_shape` ed `energy_dissipation` non si misurano con
// le sole posizioni dei giunti e NON vengono dichiarate: una fase dichiarata e non controllata e' peggio
// di una fase che manca.
const PHASES = [
  {
    id: 'stabile',
    actors: ['tori'],
    time: [0, 0.3],
    intent: 'seduto in equilibrio, prima di lasciarsi andare indietro',
    evidence: { level: 'authored_demo' },
    noPenetration: true,
    contact: [{ a: 'tori.pelvis', state: 'ground_contact', max: r3(SEDUTO + 0.03) }],
  },
  {
    id: 'rotolamento',
    actors: ['tori'],
    time: [0.3, 1],
    intent: 'il bacino rotola indietro e la schiena arriva a terra un tratto per volta',
    evidence: { level: 'authored_demo' },
    noPenetration: true,
    after: ['stabile'],
  },
  {
    id: 'appoggio',
    actors: ['tori'],
    time: [1, 1.2],
    intent: 'la schiena e a terra: e il tratto in cui il contatto col suolo si puo verificare',
    evidence: { level: 'authored_demo' },
    noPenetration: true,
    contact: [{ a: 'tori.spine', state: 'ground_contact', max: SUOLO_BUSTO }],
    after: ['rotolamento'],
  },
  {
    id: 'recupero',
    actors: ['tori'],
    time: [1.2, 1.7],
    intent: 'il corpo torna seduto senza spingere con le mani',
    // Qui la schiena si STACCA da terra: dichiarare `ground_contact` anche in questo tratto vorrebbe dire
    // chiedere al controllo una cosa falsa. Misurato quando lo era: la colonna risultava a 30,8 cm.
    evidence: { level: 'authored_demo' },
    noPenetration: true,
    after: ['appoggio'],
  },
];

const spec = {
  schemaVersion: 1,
  id: 'ushiro-ukemi',
  kind: 'move',
  variant: null,
  status: 'draft',
  title: 'Ushiro Ukemi (da seduto)',
  note: 'BOZZA INVENTATA, generata da web/scripts/authoring/ukemi.mjs: nessuna fonte, ne\' video ne\' '
    + 'lezione (evidence: authored_demo). E\' il primo gradino della progressione, da seduto: niente volo, '
    + 'niente battuta dell\'avambraccio (le braccia accompagnano), niente rotolamento sopra la spalla. '
    + 'Le altezze da terra vengono dai raggi delle capsule del corpo (src/rig/collision.js), il bacino si '
    + 'inclina con `pelvisTilt`. Una caduta sbagliata puo\' far male a chi la imita: va rivista con '
    + 'l\'istruttore prima di essere mostrata come esempio, e corretta nell\'editor (?edit=1).',
  actors: ['tori'],
  phases: PHASES,
  keyframes: KEYFRAMES,
  camera: [3, 1.6, 3],
};

// I movimenti base stanno in data/authoring/move/, come i tai sabaki.
const out = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'authoring', 'move', `${spec.id}.spec.json`);
writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`);
console.log('spec:', out, spec.keyframes.length, 'keyframe,', spec.phases.length, 'fasi');
