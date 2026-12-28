// Pose base richiamate per nome: la parte che si puo' provare senza un browser.
//
// Quello che va provato qui non e' "la guardia e' bella": e' che il riferimento per nome produca gli
// STESSI numeri della guardia scritta a mano (se no ereditare cambierebbe la posa invece di ripeterla),
// che un campo scritto nel keyframe vinca sulla posa base, e che un nome sbagliato si faccia sentire.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  GUARD_FLEX, POSE_BASE, POSE_BASE_NOMI, blankSpec, expandActorSpec, expandKeyframe, expandSpec,
  guardActorSpec, HIP, MAAI,
} from './stance.js';
import { buildActorPose } from './builder.js';
import { buildSpec } from './build.js';

const kfGuardia = (extra = {}) => ({ posa: 'guardia-migi', root: [0, 0], yaw: 0, ...extra });

describe('pose base per nome', () => {
  it('i nomi sono le due guardie', () => {
    expect(POSE_BASE_NOMI).toEqual(['guardia-migi', 'guardia-hidari']);
  });

  it('espanso da' + ' gli stessi numeri della guardia scritta a mano', () => {
    const atteso = guardActorSpec({ root: [1, -2], yaw: 90, avanti: 'r' });
    const got = expandActorSpec({ posa: 'guardia-migi', root: [1, -2], yaw: 90 });
    expect(got).toEqual(atteso);
  });

  it('la guardia hidari ha il sinistro avanti, la migi il destro', () => {
    const migi = expandActorSpec({ posa: 'guardia-migi', root: [0, 0], yaw: 0 });
    const hidari = expandActorSpec({ posa: 'guardia-hidari', root: [0, 0], yaw: 0 });
    // Il piede avanti sta piu' avanti (fwd positivo = +z con yaw 0) dell'altro.
    expect(migi.feet.r[1]).toBeGreaterThan(migi.feet.l[1]);
    expect(hidari.feet.l[1]).toBeGreaterThan(hidari.feet.r[1]);
  });

  it('root e yaw restano quelli del keyframe, non della posa base', () => {
    const got = expandActorSpec({ posa: 'guardia-migi', root: [2.5, -1.25], yaw: 137 });
    expect(got.root).toEqual([2.5, -1.25]);
    expect(got.yaw).toBe(137);
    // E la figura e' davvero costruita attorno a quel punto: i piedi stanno intorno al bacino.
    expect(Math.hypot(got.feet.r[0] - 2.5, got.feet.r[1] + 1.25)).toBeLessThan(0.5);
  });

  it('un campo scritto nel keyframe vince, gli altri continuano a venire dalla posa base', () => {
    const got = expandActorSpec(kfGuardia({ hip: 0.7 }));
    expect(got.hip).toBe(0.7);
    expect(got.lean).toEqual(expandActorSpec(kfGuardia()).lean);
    expect(got.feet).toEqual(expandActorSpec(kfGuardia()).feet);
  });

  it('si stacca un piede solo: l\'altro resta della posa base', () => {
    const base = expandActorSpec(kfGuardia());
    const got = expandActorSpec(kfGuardia({ feet: { r: [0.5, 0.5, 0, 0] } }));
    expect(got.feet.r).toEqual([0.5, 0.5, 0, 0]);
    expect(got.feet.l).toEqual(base.feet.l);
  });

  it('null toglie il campo invece di ereditarlo', () => {
    const got = expandActorSpec(kfGuardia({ hands: null }));
    expect(got.hands).toBeNull();
  });

  it('senza `posa` l\'oggetto torna identico, senza nemmeno copiarlo', () => {
    const a = { root: [0, 0], yaw: 0, hip: 0.86 };
    expect(expandActorSpec(a)).toBe(a);
    expect(expandActorSpec({ posa: null, hip: 0.8 }).hip).toBe(0.8);
  });

  it('un nome che non esiste e\' un errore, non un riferimento ignorato', () => {
    expect(() => expandActorSpec({ posa: 'guardia' }, { dove: 'kf3 tori' }))
      .toThrow(/kf3 tori.*guardia.*guardia-migi/s);
  });

  it('espandere non tocca l\'originale', () => {
    const src = kfGuardia({ hip: 0.7 });
    const copia = JSON.parse(JSON.stringify(src));
    expandActorSpec(src);
    expect(src).toEqual(copia);
  });
});

describe('espansione di keyframe e spec', () => {
  const spec = (kf) => ({ id: 'prova', actors: ['tori', 'uke'], keyframes: [kf] });

  it('espande tutti gli attori del keyframe', () => {
    const kf = { t: 0, tori: kfGuardia(), uke: { posa: 'guardia-hidari', root: [0, 1], yaw: 180 } };
    const out = expandKeyframe(kf, ['tori', 'uke'], 'kf0');
    expect(out.tori.hip).toBe(HIP);
    // uke guarda a yaw 180, quindi «avanti» per lui e' verso z negativo: il piede davanti (il sinistro,
    // hidari) ha la z piu' PICCOLA. Misurarlo nel verso sbagliato e' il modo in cui questo test si e'
    // rotto la prima volta, ed e' lo stesso errore che farebbe sembrare giusta una guardia incrociata.
    expect(out.uke.feet.l[1]).toBeLessThan(out.uke.feet.r[1]);
    expect(out.t).toBe(0);
  });

  it('una spec senza pose base torna lo stesso oggetto (niente copie inutili a ogni ricompilazione)', () => {
    const s = spec({ t: 0, tori: { root: [0, 0], yaw: 0 }, uke: { root: [0, 1], yaw: 180 } });
    expect(expandSpec(s)).toBe(s);
  });

  it('una spec con pose base viene espansa e l\'originale resta com\'era', () => {
    const s = spec({ t: 0, tori: kfGuardia(), uke: { root: [0, 1], yaw: 180 } });
    const out = expandSpec(s);
    expect(out).not.toBe(s);
    expect(out.keyframes[0].tori.feet).toBeDefined();
    expect(s.keyframes[0].tori.posa).toBe('guardia-migi');
    expect(s.keyframes[0].tori.feet).toBeUndefined();
  });
});

describe('blankSpec eredita la guardia invece di copiarla', () => {
  it('scrive il riferimento, non i numeri', () => {
    const s = blankSpec({ id: 'prova', kind: 'move', actors: ['tori'] });
    expect(s.keyframes[0].tori.posa).toBe('guardia-migi');
    expect(s.keyframes[0].tori.feet).toBeUndefined();
    expect(s.keyframes[0].tori.root).toEqual([0, 0]);
  });

  it('con due attori si guardano in faccia a distanza di ma-ai', () => {
    const s = blankSpec({ id: 'prova', kind: 'combo', actors: ['tori', 'uke'] });
    const [a, b] = [s.keyframes[0].tori, s.keyframes[0].uke];
    expect(Math.abs(a.root[1] - b.root[1])).toBeCloseTo(MAAI, 3);
    expect(Math.abs(a.yaw - b.yaw)).toBe(180);
  });

  it('e si compila: una spec creata cosi\' e\' valida come prima', () => {
    const s = blankSpec({ id: 'prova', kind: 'combo', actors: ['tori', 'uke'] });
    const out = buildSpec(s);
    expect(out.errors).toEqual([]);
    expect(out.anim.keyframes[0].tori.joints.pelvis[1]).toBeCloseTo(HIP, 2);
  });

  it('compilata, da' + ' la stessa animazione della guardia scritta per esteso', () => {
    const conRef = buildSpec(blankSpec({ id: 'prova', kind: 'move', actors: ['tori'] }));
    const perEsteso = buildSpec({
      ...blankSpec({ id: 'prova', kind: 'move', actors: ['tori'] }),
      keyframes: [{ t: 0, id: 'start', label: 'Guardia (migi-hanmi)', tori: guardActorSpec({ root: [0, 0], yaw: 0, avanti: 'r' }) }],
    });
    expect(conRef.errors).toEqual([]);
    expect(perEsteso.errors).toEqual([]);
    expect(conRef.anim.keyframes[0].tori.joints).toEqual(perEsteso.anim.keyframes[0].tori.joints);
  });

  it('un nome di posa sbagliato arriva come errore di compilazione, non come posa a caso', () => {
    const s = blankSpec({ id: 'prova', kind: 'move', actors: ['tori'] });
    s.keyframes[0].tori.posa = 'kamae';
    const out = buildSpec(s);
    expect(out.anim).toBeNull();
    expect(out.errors.join(' ')).toMatch(/kamae/);
  });
});

// ----------------------------------------------------------------- la guardia e' UNA sola
//
// Questi quattro test sono il lucchetto sul lavoro di deduplicazione: prima la guardia era scritta due
// volte, in stance.js e dentro ikkyo-omote.mjs, e le due copie erano gia' andate alla deriva (misurato:
// 3 campi su 8 uguali, e 67,8 gradi di flessione del gomito contro i 75 dichiarati). Senza un controllo
// che le tenga insieme, ridivergono: e' successo una volta.

describe('la guardia canonica e quella dell\'ikkyo sono la stessa', () => {
  const ikkyo = JSON.parse(readFileSync(
    new URL('../../../data/authoring/combo/tachi.katate-dori-ai-hanmi.ikkyo.spec.json', import.meta.url), 'utf8',
  ));

  it('i keyframe in guardia dell\'ikkyo la richiamano per nome, non la riscrivono', () => {
    const inGuardia = ikkyo.keyframes.filter((kf) => kf.tori?.posa === 'guardia-migi');
    expect(inGuardia.length).toBe(3);
    for (const kf of inGuardia) {
      // Solo il riferimento e l'ancora: se qui ricomparissero i campi, la duplicazione sarebbe tornata.
      expect(Object.keys(kf.tori).sort()).toEqual(['posa', 'root', 'yaw']);
    }
  });

  it('espansa, da\' una posa valida e con il bacino dove dice il keyframe', () => {
    const kf = ikkyo.keyframes.find((k) => k.tori?.posa === 'guardia-migi');
    const got = expandActorSpec(kf.tori, { actor: 'tori' });
    expect(got.root).toEqual(kf.tori.root);
    expect(got.yaw).toBe(kf.tori.yaw);
    expect(got.hip).toBe(HIP);
    expect(got.feet.r).toHaveLength(4);
    expect(got.hands.r).toHaveLength(3);
  });

  it('il gomito in guardia e\' piegato di GUARD_FLEX, che e\' un valore DICHIARATO', () => {
    const g = guardActorSpec({ root: [0, 0], yaw: 0, avanti: 'r', actor: 'tori' });
    const j = buildActorPose(g, 'tori').joints;
    const a = [j.rShoulder[0] - j.rElbow[0], j.rShoulder[1] - j.rElbow[1], j.rShoulder[2] - j.rElbow[2]];
    const b = [j.rWrist[0] - j.rElbow[0], j.rWrist[1] - j.rElbow[1], j.rWrist[2] - j.rElbow[2]];
    const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b));
    const flex = 180 - (Math.acos(Math.min(1, Math.max(-1, cos))) * 180) / Math.PI;
    // Due gradi di margine: il polso finisce dove il solutore del braccio riesce a portarlo, non
    // esattamente sul bersaglio (misurato: 0,2 cm di scarto).
    expect(Math.abs(flex - GUARD_FLEX)).toBeLessThan(2);
  });

  it('la guardia dipende dal corpo: tori e uke non hanno la stessa', () => {
    const t = guardActorSpec({ root: [0, 0], yaw: 0, actor: 'tori' });
    const u = guardActorSpec({ root: [0, 0], yaw: 0, actor: 'uke' });
    // Le ossa differiscono (avambraccio 0,2507 contro 0,2490 m), quindi il polso della guardia non
    // puo' stare nello stesso punto: con un raggio preso dal corpo sbagliato il braccio non ci arriva.
    expect(t.hands.r).not.toEqual(u.hands.r);
    expect(Math.abs(t.hands.r[2] - u.hands.r[2])).toBeLessThan(0.02); // ma la differenza e' piccola
    expect(t.feet).toEqual(u.feet); // i piedi invece sono geometria del tatami, non del corpo
  });

  it('il palmo gira insieme al bacino (prima era una direzione fissa nel mondo)', () => {
    const a = guardActorSpec({ root: [0, 0], yaw: 0, avanti: 'r' });
    const b = guardActorSpec({ root: [0, 0], yaw: 180, avanti: 'r' });
    // Girato di mezzo giro, il palmo deve puntare dalla parte opposta. Con una direzione scritta a mano
    // nel riferimento del mondo, uke (che sta a yaw 180) aveva il palmo girato come tori.
    expect(b.hand.r.palm[0]).toBeCloseTo(-a.hand.r.palm[0], 2);
    expect(b.hand.r.palm[2]).toBeCloseTo(-a.hand.r.palm[2], 2);
  });

  it('al ma-ai le mani sono aperte, non di taglio', () => {
    const g = guardActorSpec({ root: [0, 0], yaw: 0 });
    expect(g.hand.r.state).toBe('open');
    expect(g.hand.l.state).toBe('open');
  });
});
