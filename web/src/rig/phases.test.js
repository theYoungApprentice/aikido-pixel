import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { balanceMargin, checkInvariants, floorDips, footYaw, limbTwistDeg, supportBase, validatePhases } from './phases.js';
import { validateAnimation } from './schema.js';
import { sample } from '../anim/player.js';
import { restPoseAt } from './skeleton.js';
import { GUARD_FLEX } from './stance.js';

// ------------------------------------------------------------------ struttura delle fasi
const pose = (z, who) => ({ joints: restPoseAt(0, z, who === 'uke' ? 180 : 0, who), hands: { l: 'open', r: 'open' } });
const base = (phases) => ({
  schemaVersion: 1, id: 't', kind: 'move', status: 'draft', actors: ['tori', 'uke'],
  keyframes: [0, 1, 2, 3].map((t) => ({ t, label: `k${t}`, tori: pose(-0.5, 'tori'), uke: pose(0.5, 'uke'), contacts: [] })),
  phases,
});
const ph = (id, time, extra = {}) => ({ id, actors: ['tori', 'uke'], time, intent: 'x', evidence: { level: 'authored_demo' }, ...extra });

describe('fasi: struttura', () => {
  it('senza fasi o con fasi corrette l\'animazione e valida', () => {
    expect(validateAnimation(base(undefined))).toEqual([]);
    expect(validateAnimation(base([ph('a', [0, 1]), ph('b', [1, 3], { after: ['a'], contact: [{ a: 'tori.rWrist', b: 'uke.rWrist', state: 'engaged', by: 'tori.r', grip: true }], planted: ['tori.r'] })]))).toEqual([]);
  });

  const bad = (phases, fragment) => {
    const errors = validatePhases(base(phases));
    expect(errors.join('\n')).toContain(fragment);
  };

  it('rifiuta intervalli non ordinati, sovrapposti o fuori dai keyframe', () => {
    bad([ph('a', [2, 1])], 'deve seguire l\'inizio');
    bad([ph('a', [0, 2]), ph('b', [1, 3])], 'si sovrappone');
    bad([ph('a', [0, 1.5])], 'non coincide con un keyframe');
  });

  it('rifiuta id duplicati, campi sconosciuti e provenienza mancante', () => {
    bad([ph('a', [0, 1]), ph('a', [1, 2])], 'duplicato');
    bad([ph('a', [0, 1], { planteds: ['tori.r'] })], "campo sconosciuto 'planteds'");
    bad([ph('a', [0, 1], { evidence: { level: 'osservato' } })], 'evidence.level deve essere');
    bad([ph('a', [0, 1], { evidence: 'video del dojo' })], 'evidence: atteso');
    bad([ph('a', [0, 1], { evidence: { level: 'video_observed' } })], 'evidence.note mancante');
    bad([ph('a', [0, 1], { evidence: { level: 'authored_demo', fonte: 'x' } })], "evidence: campo sconosciuto 'fonte'");
    expect(validatePhases(base([ph('a', [0, 1], { evidence: { level: 'needs_reference', note: 'manca il video' } })]))).toEqual([]);
    bad([{ id: 'a', actors: ['tori'], time: [0, 1], evidence: { level: 'authored_demo' } }], 'intent mancante');
  });

  it('rifiuta attori e giunti inesistenti nei vincoli', () => {
    bad([ph('a', [0, 1], { actors: ['sensei'] })], 'attori mancanti o sconosciuti');
    bad([ph('a', [0, 1], { contact: [{ a: 'tori.rWrist', b: 'uke.rPollice', state: 'engaged', max: 0.1 }] })], 'contact[0]');
    bad([ph('a', [0, 1], { contact: [{ a: 'maestro.rWrist', b: 'uke.rWrist', state: 'engaged', max: 0.1 }] })], 'contact[0]');
    bad([ph('a', [0, 1], { planted: ['tori.x'] })], 'planted[0]');
    bad([ph('a', [0, 1], { pelvisShift: [{ actor: 'tori' }] })], 'pelvisShift[0]');
  });

  it('stati di contatto e invariants.noGrip sono validati', () => {
    const c = (extra) => [ph('a', [0, 1], { contact: [{ a: 'tori.rWrist', b: 'uke.rWrist', ...extra }] })];
    const okc = (extra) => expect(validatePhases(base(c(extra)))).toEqual([]);
    // Lo stato per difetto e' engaged, e senza `by` misura solo la distanza (il musubi fra i polsi).
    okc({ min: 0.05, max: 0.13 });
    okc({ state: 'engaged', by: 'uke.r', grip: true });
    okc({ state: 'engaged', by: 'tori.r', mode: 'edge', min: 0.05, max: 0.13 });
    okc({ state: 'released', by: 'uke.r', min: 0.05, max: 0.16 });
    okc({ state: 'approaching', by: 'uke.r' });
    expect(validatePhases(base([ph('a', [0, 1], { contact: [{ a: 'uke.lWrist', state: 'ground_contact', max: 0.03 }] })]))).toEqual([]);
    bad(c({ state: 'engaged' }), 'engaged vuole `by`');
    bad(c({ state: 'released' }), 'released vuole `by`');
    bad(c({ state: 'sliding' }), 'needs_reference');
    bad(c({ state: 'appoggiata', by: 'tori.r' }), 'state deve essere');
    bad(c({ state: 'engaged', by: 'tori.destra', grip: true }), 'by deve essere la mano');
    // Il giunto tenuto si ricava: uno dei due estremi dev'essere il polso della mano che tiene.
    bad([ph('a', [0, 1], { contact: [{ a: 'tori.rElbow', b: 'uke.rElbow', state: 'engaged', by: 'tori.r', grip: true }] })], "dev'essere il polso di tori.r");
    expect(validatePhases(base([ph('a', [0, 1], { contact: [{ a: 'tori.lWrist', b: 'uke.rElbow', state: 'engaged', by: 'tori.l', grip: true }] })]))).toEqual([]);
    bad(c({ state: 'engaged', by: 'tori.r', grip: true, mode: 'flat' }), 'grip e mode si escludono');
    bad(c({ state: 'engaged', mode: 'flat' }), 'grip e mode vogliono `by`');
    bad(c({ state: 'engaged', by: 'tori.r', mode: 'a-mano-aperta' }), 'mode deve essere');
    bad(c({ state: 'engaged', by: 'tori.r', grip: true, min: 0.2, max: 0.1 }), 'min deve essere <= max');
    bad(c({ state: 'engaged', by: 'tori.r', grip: true, intensita: 3 }), "campo sconosciuto 'intensita'");
    bad([ph('a', [0, 1], { contact: [{ a: 'uke.lWrist', b: 'tori.rWrist', state: 'ground_contact' }] })], 'il suolo non e\' un attore');
    bad([ph('a', [0, 1], { contact: [{ b: 'tori.rWrist', state: 'engaged', max: 0.1 }] })], "a deve essere 'attore.giunto'");
    bad([ph('a', [0, 1], { elbowBend: [{ actor: 'tori', limb: 'r' }] })], 'elbowBend[0]');
    expect(validatePhases(base([ph('a', [0, 1], { elbowBend: [{ actor: 'tori', limb: 'r', maxDeg: 30 }] })]))).toEqual([]);
    expect(validatePhases(base([ph('a', [0, 1], { elbowBend: [{ actor: 'tori', limb: 'r', minDeg: 65, maxDeg: 85 }] })]))).toEqual([]);
    bad([ph('a', [0, 1], { elbowBend: [{ actor: 'tori', limb: 'r', minDeg: 90, maxDeg: 85 }] })], 'elbowBend[0]');
    expect(validatePhases(base([ph('a', [0, 1], { noPenetration: true })]))).toEqual([]);
    expect(validatePhases(base([ph('a', [0, 1], { noPenetration: 0.03 })]))).toEqual([]);
    bad([ph('a', [0, 1], { noPenetration: 0.2 })], 'noPenetration');
    bad([ph('a', [0, 1], { noPenetration: 'si' })], 'noPenetration');
    expect(validatePhases(base([ph('a', [0, 1], { contact: [{ a: 'tori.rWrist', b: 'uke.rWrist', min: 0.05, max: 0.13 }] })]))).toEqual([]);
    bad([ph('a', [0, 1], { contact: [{ a: 'tori.rWrist', b: 'uke.rPugno', max: 0.1 }] })], 'contact[0]');
    bad([ph('a', [0, 1], { contact: [{ a: 'tori.rWrist', b: 'uke.rWrist' }] })], 'contact[0]');
    bad([ph('a', [0, 1], { contact: [{ a: 'tori.rWrist', b: 'uke.rWrist', min: 0.2, max: 0.1 }] })], 'contact[0]');
    expect(validatePhases(base([ph('a', [0, 1], { withinShoulders: [{ actor: 'tori', side: 'r', margin: 0.03 }] })]))).toEqual([]);
    expect(validatePhases(base([ph('a', [0, 1], { withinShoulders: [{ actor: 'tori', side: 'l' }] })]))).toEqual([]);
    bad([ph('a', [0, 1], { withinShoulders: [{ actor: 'tori', side: 'x' }] })], 'withinShoulders[0]');
    const withInv = (invariants) => ({ ...base(undefined), invariants });
    expect(validatePhases(withInv({ noGrip: ['tori.r'] }))).toEqual([]);
    expect(validatePhases(withInv({ noGrip: ['sensei.r'] })).join()).toContain('invariants.noGrip[0]');
    expect(validatePhases(withInv({ sempre: [] })).join()).toContain("campo sconosciuto 'sempre'");
  });

  it('after deve indicare una fase precedente e gia finita', () => {
    bad([ph('b', [0, 1], { after: ['a'] }), ph('a', [1, 2])], "'a' non e' una fase precedente");
    bad([ph('a', [0, 2]), ph('b', [2, 3], { after: ['c'] })], "'c' non e' una fase precedente");
  });
});

// ------------------------------------------------------------------ regole sul movimento (ikkyo kihon compilato)
// Richiede `npm run build:poses`: legge l'animazione compilata.
const load = () => JSON.parse(readFileSync(new URL('../../../data/poses/combo/tachi.katate-dori-ai-hanmi.ikkyo.json', import.meta.url), 'utf8'));
const idx = (a, id, which) => a.keyframes.findIndex((k) => k.t === a.phases.find((p) => p.id === id).time[which]);
/**
 * I keyframe DENTRO una fase, estremi esclusi.
 *
 * Qui non si scrivono tempi a mano. I test che lo facevano (`keyframes.find((k) => k.t === 2.54)`) si sono
 * rotti quando la temporizzazione della tecnica e' cambiata: il keyframe non c'era piu', `find` tornava
 * `undefined` e il test moriva con un TypeError che non diceva niente sulla tecnica. Gli estremi sono
 * esclusi apposta: il primo keyframe di una fase e' anche l'ultimo di quella prima, quindi spostarlo
 * sporcherebbe due fasi e il test non direbbe piu' quale delle due ha reagito.
 */
const framesIn = (a, id) => {
  const [t0, t1] = a.phases.find((p) => p.id === id).time;
  return a.keyframes.filter((k) => k.t > t0 + 1e-9 && k.t < t1 - 1e-9);
};
/** Il keyframe a un estremo di una fase. */
const frameAt = (a, id, which) => a.keyframes[idx(a, id, which)];
const rules = (a) => checkInvariants(a).map((v) => `${v.phase ?? 'globale'}/${v.rule}`);
/** I messaggi di una fase, per distinguere i controlli che ora condividono il nome 'contact'. */
const messages = (a, phase) => checkInvariants(a).filter((v) => v.phase === phase).map((v) => v.message.replace(/^t=[\d.]+: /, ''));

// Ogni checkInvariants campiona tutta la tecnica (compenetrazioni ogni 0,02 s): i test che lo chiamano piu'
// volte superano i 5 s di default. Il budget e' largo apposta: il piu' pesante («la destra di tori non
// afferra mai») carica la tecnica quattro volte e misurato da solo costa 27-49 s a seconda di quanto e'
// occupata la macchina. Con 60 s sforava quando `npm test` girava tutto insieme, e un test che fallisce per
// il carico invece che per il codice fa ballare il conteggio dei rossi: e' gia' successo con «un giunto
// sotto il pavimento», che aveva il default di 5 s e ne voleva 2,3.
describe('ikkyo kihon: fasi e regole', { timeout: 180000 }, () => {
  // ROSSO ATTESO: e' il test di chiusura della tecnica, non una domanda a se'. Diventa verde quando le 14
  // violazioni spariscono, cioe' quando l'ultimo terzo (irimi, caduta, osae) viene rifatto sulla geometria
  // nuova. Finche' e' rosso, l'elenco di quello che viola sta in refs/problemi_e_soluzioni.md.
  it('la tecnica compilata e valida e rispetta tutte le regole', () => {
    const a = load();
    expect(validateAnimation(a)).toEqual([]);
    expect(checkInvariants(a)).toEqual([]);
    expect(a.phases.map((p) => p.id)).toEqual(['attacco', 'uscita', 'giro', 'taglio', 'irimi', 'caduta', 'osae']);
  });

  it('il taglio viene prima dell\'irimi (non scambiabili)', () => {
    const a = load();
    const [taglio, irimi] = ['taglio', 'irimi'].map((id) => a.phases.find((p) => p.id === id));
    expect(taglio.time[1]).toBeLessThanOrEqual(irimi.time[0]);
    expect(irimi.after).toContain('taglio');
    // Scambiando i due intervalli la struttura non regge.
    const swapped = load();
    const [t, i] = [swapped.phases.find((p) => p.id === 'taglio'), swapped.phases.find((p) => p.id === 'irimi')];
    [t.time, i.time] = [i.time, t.time];
    expect(validatePhases(swapped).length).toBeGreaterThan(0);
  });

  it('segnala il piede destro che avanza durante il taglio', () => {
    const a = load();
    const k = a.keyframes[idx(a, 'taglio', 0) + 2];
    for (const j of ['rAnkle', 'rToe']) k.tori.joints[j][0] += 0.2;
    expect(rules(a)).toContain('taglio/planted');
  });

  it('segnala il piede destro che non ruota durante il pivot', () => {
    const a = load();
    const k0 = a.keyframes[idx(a, 'giro', 0)];
    for (let i = idx(a, 'giro', 0) + 1; i <= idx(a, 'giro', 1); i++) {
      for (const j of ['rAnkle', 'rToe']) a.keyframes[i].tori.joints[j] = [...k0.tori.joints[j]];
    }
    expect(footYaw(a.keyframes[idx(a, 'giro', 1)].tori.joints, 'r')).toBeCloseTo(footYaw(k0.tori.joints, 'r'), 5);
    expect(rules(a)).toContain('giro/footTurn');
  });

  // ROSSO ATTESO, in attesa dell'istruttore: la regola chiede 30 gradi, la tecnica compilata ne fa 26. O il
  // movimento va corretto, o i 30 gradi non sono il numero giusto. Non e' una decisione del codice.
  it('nel taglio il gomito di uke ruota davvero attorno al proprio asse', () => {
    const a = load();
    const ph = a.phases.find((p) => p.id === 'taglio');
    expect(ph.limbRoll).toEqual([{ actor: 'uke', limb: 'r', minDeg: 30 }]);
    // Misura sul movimento vero, campionato come fa la regola: la rotazione e' quella attorno all'asse
    // dell'arto, non lo spostamento del braccio nello spazio.
    const poses = [];
    for (let t = ph.time[0]; t <= ph.time[1] + 1e-9; t += 0.05) poses.push(sample(a, Math.round(t * 1000) / 1000).uke.joints);
    expect(limbTwistDeg(poses, 'r')).toBeGreaterThan(ph.limbRoll[0].minDeg);
    // Il caso contrario (gomito che non ruota) e' coperto dai test di limbTwistDeg piu' sotto: costruirlo qui
    // spostando i giunti non funziona, perche' normalizePose rimette il braccio in catena col busto e la
    // rotazione ricompare.
  });

  it('segnala il bacino di tori che avanza nel taglio e che non avanza nell\'irimi', () => {
    const a = load();
    for (const v of Object.values(a.keyframes[idx(a, 'taglio', 1)].tori.joints)) v[0] += 0.3;
    expect(rules(a)).toContain('taglio/pelvisShift');

    const b = load();
    const i0 = idx(b, 'irimi', 0);
    for (let i = i0 + 1; i <= idx(b, 'irimi', 1); i++) {
      for (const [name, v] of Object.entries(b.keyframes[i].tori.joints)) v.splice(0, 3, ...b.keyframes[i0].tori.joints[name]);
    }
    expect(rules(b)).toContain('irimi/pelvisShift');
  });

  it('segnala una presa di tori che manca', () => {
    const a = load();
    const k = a.keyframes[idx(a, 'taglio', 0) + 1];
    k.tori.hands.l = 'open';
    expect(rules(a)).toContain('taglio/contact');
    expect(messages(a, 'taglio')).toContain('tori.l non tocca uke.rElbow');
  });

  it('segnala la presa di uke che non viene mollata quando la mano va di taglio', () => {
    const a = load();
    const k = a.keyframes[idx(a, 'taglio', 0) + 1];
    k.uke.hands.r = { state: 'katana', grip: { actor: 'tori', joint: 'rWrist' } };
    expect(messages(a, 'taglio')).toContain("uke.r tiene ancora tori.rWrist, ma qui la presa e' gia' mollata");
  });

  it('segnala due mani che si afferrano a vicenda', () => {
    const a = load();
    const k = a.keyframes[idx(a, 'taglio', 0) + 1];
    k.uke.hands.r = { state: 'katana', grip: { actor: 'tori', joint: 'rWrist' } };
    k.tori.hands.r = { state: 'katana', grip: { actor: 'uke', joint: 'rWrist' } };
    expect(rules(a)).toContain('globale/presa-reciproca');
  });

  it('la destra di tori non afferra mai: ne\' di taglio ne\' di palmo ne\' prima o dopo il taglio', () => {
    const a = load();
    expect(a.invariants.noGrip).toEqual(['tori.r']);
    for (const kf of a.keyframes) {
      const h = kf.tori.hands.r;
      expect(typeof h === 'string' ? h : h.state).not.toMatch(/katana|hold/);
    }
    // Se una presa che avvolge compare in un keyframe qualsiasi, la regola scatta.
    for (const i of [2, idx(a, 'taglio', 1), idx(a, 'osae', 1)]) {
      const b = load();
      b.keyframes[i].tori.hands.r = { state: 'katana', grip: { actor: 'uke', joint: 'rWrist' } };
      expect(rules(b)).toContain('globale/noGrip');
    }
  });

  it('braccio di gesso: il gomito destro di tori mantiene la piega della guardia mentre la mano si libera', () => {
    const a = load();
    // Finche' la mano e' presa la piega resta quella della guardia (GUARD_FLEX, da stance.js), +-10 gradi.
    const bend = (id) => a.phases.find((p) => p.id === id).elbowBend;
    for (const id of ['uscita', 'giro']) {
      expect(bend(id)).toEqual([{ actor: 'tori', limb: 'r', minDeg: GUARD_FLEX - 10, maxDeg: GUARD_FLEX + 10 }]);
    }
    // Nel taglio no: la mano accompagna il polso di uke, il gomito SI APRE e punta in basso (indicazione
    // dell'istruttore, ARM_LANDING in scripts/authoring/ikkyo-omote.mjs). Il test chiedeva 65-85 anche qui, e
    // falliva su una regola che la tecnica dichiara apposta diversa: era sbagliato il test, non la tecnica.
    expect(bend('taglio')).toEqual([{ actor: 'tori', limb: 'r', minDeg: 45, maxDeg: GUARD_FLEX + 18 }]);
    expect(bend('taglio')[0].minDeg).toBeLessThan(bend('giro')[0].minDeg); // si apre, non si chiude
    // Il braccio di tori segue il polso di uke (la mano e' appoggiata li'): se il polso di uke si allontana, il
    // braccio si distende e la regola scatta. Si sposta uke, non il gomito di tori: il player ri-risolve le
    // prese a ogni fotogramma, quindi un gomito spostato a mano verrebbe rimesso a posto.
    const b = load();
    for (const k of framesIn(b, 'taglio')) {
      for (const j of ['rElbow', 'rWrist']) k.uke.joints[j] = k.uke.joints[j].map((v, i) => (i === 1 ? v : v + 0.14));
    }
    expect(rules(b)).toContain('taglio/elbowBend');
  });

  it('niente compenetrazioni fino all\'appoggio: un corpo dentro l\'altro viene segnalato', () => {
    const a = load();
    for (const id of ['attacco', 'uscita', 'giro', 'taglio']) expect(a.phases.find((p) => p.id === id).noPenetration).toBe(true);
    // Il busto di uke spostato dentro quello di tori (nessuna presa lo rimette a posto).
    const b = load();
    const k = b.keyframes.find((x) => x.t === a.phases.find((p) => p.id === 'giro').time[1]);
    const off = k.tori.joints.spine.map((v, i) => (v - k.uke.joints.spine[i]) * 0.75);
    for (const j of ['pelvis', 'spine', 'neck', 'head', 'lShoulder', 'rShoulder']) k.uke.joints[j] = k.uke.joints[j].map((v, i) => v + off[i]);
    expect(rules(b)).toContain('giro/noPenetration');
  });

  it('musubi: i polsi non si staccano mai dalla presa in poi, nemmeno tra un keyframe e l\'altro', () => {
    const a = load();
    // Dalla presa alla fine, ogni fase ha la regola sul contatto tra i due polsi.
    for (const p of a.phases.filter((x) => x.id !== 'attacco')) {
      expect(p.contact?.[0]).toMatchObject({ a: 'tori.rWrist', b: 'uke.rWrist' });
    }
    // Il contatto si rompe dove non e' dichiarato (il player ri-appoggia il palmo solo dove c'e' la presa):
    // togliendolo da un keyframe e allontanando il polso di uke, i polsi si separano e la regola scatta.
    // Il keyframe si prende dalla fase, non per tempo: il t=2.54 che stava scritto qui non esiste piu'.
    const b = load();
    const dentro = framesIn(b, 'taglio');
    const k = dentro[Math.floor(dentro.length / 2)];
    k.tori.hands.r = 'tegatana';
    for (const j of ['rElbow', 'rWrist']) k.uke.joints[j] = k.uke.joints[j].map((v, i) => (i === 1 ? v : v + 0.16));
    expect(rules(b)).toContain('taglio/contact');
  });

  it('la sagoma fra le spalle e\' dichiarata su tutto il trasporto, e il braccio portato fuori viene segnalato', () => {
    const a = load();
    for (const id of ['uscita', 'giro', 'taglio']) {
      expect(a.phases.find((p) => p.id === id).withinShoulders).toEqual([{ actor: 'tori', side: 'r', margin: 0.03 }, { actor: 'tori', side: 'l', margin: 0.03 }]);
    }
    // Portare il braccio fuori dalla spalla, invece di ruotare il bacino, viene segnalato. Si sposta il polso di
    // uke, che la mano di tori segue: spostare il braccio di tori non basta, il player lo ri-risolve sul contatto.
    const b = load();
    for (const k of framesIn(b, 'taglio')) {
      const lat = [k.tori.joints.lShoulder[0] - k.tori.joints.rShoulder[0], k.tori.joints.lShoulder[2] - k.tori.joints.rShoulder[2]];
      const n = Math.hypot(...lat);
      for (const j of ['rElbow', 'rWrist']) {
        k.uke.joints[j] = k.uke.joints[j].map((v, i) => (i === 0 ? v - (lat[0] / n) * 0.3 : i === 2 ? v - (lat[1] / n) * 0.3 : v));
      }
    }
    expect(rules(b).some((r) => r.endsWith('/withinShoulders'))).toBe(true);
  });

  // ROSSO ATTESO, in attesa di una risposta dell'istruttore: non silenziarlo e non "aggiustarlo".
  // Il piede interno (sinistro) nella tecnica compilata ruota di 50 gradi, mentre qui se ne chiedono meno di
  // 5. Una delle due cose e' sbagliata e non lo decide il codice: o nel giro il piede interno resta fermo
  // anche di orientamento (e allora va corretta la tecnica), o ruota anche lui (e allora va corretto questo
  // numero, che viene da una lettura nostra dell'indicazione, non da una citazione).
  // Era mescolato al test della sagoma qui sopra: un rosso solo ne nascondeva uno verde.
  it('nel giro ruota il bacino, e con lui il piede davanti: il piede interno no', () => {
    const a = load();
    const yawOf = (k) => {
      const J = k.tori.joints;
      return (Math.atan2(J.lHip[0] - J.rHip[0], J.lHip[2] - J.rHip[2]) * 180) / Math.PI;
    };
    // Dall'inizio del giro alla fine del taglio: i due estremi si prendono dalle fasi, non per tempo.
    const da = frameAt(a, 'giro', 0);
    const al = frameAt(a, 'taglio', 1);
    const turn = Math.abs(yawOf(al) - yawOf(da));
    expect(turn).toBeGreaterThan(40); // il bacino ruota di 45-50 gradi (indicazione dell'istruttore)
    expect(turn).toBeLessThan(60);
    // Ruota il SOLO piede davanti (il destro), di circa 90 gradi; il sinistro resta fermo anche di orientamento.
    const footR = Math.abs(footYaw(al.tori.joints, 'r') - footYaw(da.tori.joints, 'r'));
    expect(footR).toBeGreaterThan(80);
    expect(footR).toBeLessThan(100);
    const footL = Math.abs(footYaw(al.tori.joints, 'l') - footYaw(da.tori.joints, 'l'));
    expect(footL).toBeLessThan(5);
  });

  // ROSSO ATTESO, in attesa dell'istruttore: il test chiede che nell'uscita il polso salga sopra la spalla
  // (Stenudd, citato sotto), la tecnica compilata lo porta 25 cm SOTTO. E' la contraddizione piu' grossa
  // rimasta fra le indicazioni raccolte e il movimento che c'e'.
  it('la mano gira nell\'uscita, non a meta\' tecnica: durante il giro scende soltanto, portata dal bacino', () => {
    const a = load();
    // Coordinate del polso destro rispetto alla spalla destra, nel riferimento del bacino.
    const rel = (kf) => {
      const J = kf.tori.joints;
      const lat = [J.lHip[0] - J.rHip[0], J.lHip[2] - J.rHip[2]];
      const l = Math.hypot(...lat);
      return {
        t: kf.t,
        left: ((J.rWrist[0] - J.rShoulder[0]) * lat[0] + (J.rWrist[2] - J.rShoulder[2]) * lat[1]) / l,
        up: J.rWrist[1] - J.rShoulder[1],
        world: J.rWrist,
      };
    };
    const kf = (t) => rel(a.keyframes.find((k) => Math.abs(k.t - t) < 1e-9));
    const start = rel(a.keyframes.find((k) => k.t === a.phases.find((p) => p.id === 'uscita').time[0]));
    const exitEnd = kf(a.phases.find((p) => p.id === 'uscita').time[1]);
    const turnEnd = kf(a.phases.find((p) => p.id === 'taglio').time[1]);
    // Nell'uscita il braccio di uke viene portato IN ALTO: il polso sale sopra la spalla (Stenudd gyakuhanmi:
    // «in ikkyo you do anyway need to get the attacker's arm up at first, and not down»).
    expect(exitEnd.up).toBeGreaterThan(start.up + 0.2);
    expect(exitEnd.up).toBeGreaterThan(0);
    // Durante il giro la mano SCENDE soltanto: finisce sotto la spalla, senza mai uscire di lato dal centro.
    expect(turnEnd.up).toBeLessThan(0);
    for (const k of a.keyframes.filter((x) => x.t >= exitEnd.t && x.t <= turnEnd.t)) {
      expect(Math.abs(rel(k).left)).toBeLessThan(0.2); // resta davanti al centro, dentro la sagoma delle spalle
    }
    // Nel mondo percorre parecchia strada: e' il bacino che ruota a portarla, non la mano che si muove da sola.
    const travel = Math.hypot(turnEnd.world[0] - exitEnd.world[0], turnEnd.world[2] - exitEnd.world[2]);
    expect(travel).toBeGreaterThan(0.25);
  });

  it('il bacino ruota in modo evidente mentre la mano si libera', () => {
    const a = load();
    const yaw = (kf) => {
      const J = kf.tori.joints;
      return (Math.atan2(J.lHip[2] - J.rHip[2], -(J.lHip[0] - J.rHip[0])) * 180) / Math.PI;
    };
    const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
    const t0 = a.keyframes.find((k) => k.t === a.phases.find((p) => p.id === 'giro').time[0]);
    const t1 = a.keyframes.find((k) => k.t === a.phases.find((p) => p.id === 'taglio').time[1]);
    expect(Math.abs(wrap(yaw(t1) - yaw(t0)))).toBeGreaterThan(30);
  });

  it('di taglio fino al taglio, di palmo dopo: il modo sbagliato viene segnalato', () => {
    const a = load();
    const modes = (id) => a.keyframes.filter((k) => k.t > a.phases.find((p) => p.id === id).time[0] && k.t <= a.phases.find((p) => p.id === id).time[1]).map((k) => k.tori.hands.r.grip.mode);
    expect(modes('taglio').every((m) => m === 'edge')).toBe(true);
    expect(modes('taglio').every((m) => m === 'edge')).toBe(true);
    expect(modes('irimi').every((m) => m === 'flat')).toBe(true);
    expect(modes('osae').every((m) => m === 'flat')).toBe(true);
    const b = load();
    b.keyframes[idx(b, 'taglio', 1)].tori.hands.r.grip.mode = 'flat';
    expect(messages(b, 'taglio')).toContain("tori.r non appoggia uke.rWrist in modo 'edge' (senza afferrare)");
    const c = load();
    c.keyframes[idx(c, 'irimi', 1)].tori.hands.r.grip.mode = 'edge';
    expect(messages(c, 'irimi')).toContain("tori.r non appoggia uke.rWrist in modo 'flat' (senza afferrare)");
  });

  it('la mano ruota nella presa di uke prima di liberarsi: uke afferra ancora durante la rotazione e poi molla', () => {
    const a = load();
    const rot = a.phases.find((p) => p.id === 'giro');
    const lib = a.phases.find((p) => p.id === 'taglio');
    expect(rot.time[1]).toBe(lib.time[0]);
    const at = (t) => a.keyframes.find((k) => k.t === t);
    const ukeHolds = (k) => k.uke.hands.r.grip?.joint === 'rWrist' && k.uke.hands.r.state === 'katana';
    expect(ukeHolds(at(rot.time[1]))).toBe(true); // alla fine della rotazione uke afferra ancora
    expect(ukeHolds(at(lib.time[1]))).toBe(false); // alla fine del rilascio ha mollato
  });
});

// ------------------------------------------------------------------ rotazione dell'arto sul proprio asse
describe('limbTwistDeg', () => {
  // Braccio destro lungo +z: spalla in [0, 1.3, 0], polso 50 cm avanti, gomito scostato di 12 cm verso +x.
  const arm = (pole, yawDeg) => {
    const a = (yawDeg * Math.PI) / 180;
    const rot = (v) => [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
    const sh = [0, 1.3, 0];
    const ax = rot([0, 0, 0.5]);
    const p = rot(pole);
    return {
      rShoulder: sh,
      rElbow: sh.map((v, i) => v + ax[i] * 0.5 + p[i] * 0.12),
      rWrist: sh.map((v, i) => v + ax[i]),
    };
  };

  it('il braccio che si sposta senza girare su se stesso non conta come rotazione', () => {
    const poses = [0, 20, 40, 60].map((yaw) => arm([1, 0, 0], yaw));
    expect(limbTwistDeg(poses, 'r')).toBeLessThan(1);
  });

  it('misura la rotazione del gomito attorno all\'asse dell\'arto', () => {
    const poses = [[1, 0, 0], [0.71, 0.71, 0], [0, 1, 0]].map((pole) => arm(pole, 0));
    expect(limbTwistDeg(poses, 'r')).toBeGreaterThan(88);
    expect(limbTwistDeg(poses, 'r')).toBeLessThan(92);
  });

  it('somma la rotazione anche se il braccio intanto si sposta', () => {
    const poses = [[[1, 0, 0], 0], [[0.71, 0.71, 0], 30], [[0, 1, 0], 60]].map(([pole, yaw]) => arm(pole, yaw));
    expect(limbTwistDeg(poses, 'r')).toBeGreaterThan(85);
    expect(limbTwistDeg(poses, 'r')).toBeLessThan(95);
  });
});

// ------------------------------------------------------------------ tatami ed equilibrio
// Timeout come il blocco dell'ikkyo: il primo test costruisce un'animazione e la campiona, e da solo ci
// mette 2,3 s. Col default di vitest (5 s, qui non alzato in vite.config.js) passava da solo e andava in
// timeout quando girava insieme agli altri, cioe' con i worker in parallelo a contendersi la macchina: il
// conteggio dei rossi di `npm test` ballava fra 6 e 7 senza che niente fosse cambiato nel codice.
describe('tatami ed equilibrio', { timeout: 180000 }, () => {
  it('un giunto sotto il pavimento viene trovato, e dove la fase dichiara noPenetration e\' una violazione', () => {
    const a = base([ph('a', [0, 1], { noPenetration: true }), ph('b', [1, 3])]);
    expect(floorDips(a, 'uke')).toEqual([]);
    // Uke sprofondato di 20 cm nel tatami. Si abbassa tutta la posa, non un giunto solo: il player ri-risolve
    // le gambe a ogni fotogramma, quindi un ginocchio spostato da solo verrebbe rimesso a posto (misurato).
    for (const kf of a.keyframes) for (const j of Object.keys(kf.uke.joints)) kf.uke.joints[j][1] -= 0.2;
    const dips = floorDips(a, 'uke');
    expect(dips.map((d) => d.joint).sort()).toEqual(['lAnkle', 'lToe', 'rAnkle', 'rToe']);
    expect(dips[0].depth).toBeCloseTo(0.192, 2); // la punta: 0,8 cm da terra meno 20
    const msgs = checkInvariants(a).filter((v) => v.rule === 'noPenetration').map((v) => v.message);
    expect(msgs.join('\n')).toContain('uke.lToe: 19.2 cm sotto il tatami');
    // La fase 'b' non dichiara noPenetration: li' resta un avviso di build, non una violazione.
    expect(checkInvariants(a).filter((v) => v.phase === 'b')).toEqual([]);
  });

  it('la base d\'appoggio in piedi sono caviglie e punte, e la verticale del bacino si misura da li\'', () => {
    const j = base([]).keyframes[0].tori.joints;
    // Quattro punti a terra: due caviglie e due punte. Il calcagno non c'e' (lo scheletro non ce l'ha).
    expect(supportBase(j)).toHaveLength(4);
    const near = balanceMargin(j);
    // Il bacino spostato di mezzo metro di lato cade fuori di 30 cm (le caviglie stanno a +-19,5 cm): il
    // segno e l'ordine di grandezza sono leggibili anche senza il calcagno, i centimetri vicini allo zero no.
    const far = balanceMargin({ ...j, pelvis: [j.pelvis[0] + 0.5, j.pelvis[1], j.pelvis[2]] });
    expect(far).toBeLessThan(-0.25);
    expect(far).toBeLessThan(near);
  });
});
