import { describe, expect, it } from 'vitest';
import { HALF_TURN, mirrorActorSpec, otherJoint, reflection, rotation } from './mirror.js';

// Tori in guardia a z = -0.45 che guarda verso +Z (yaw 0), destra avanti.
const tori = () => ({
  root: [0, -0.45],
  yaw: 0,
  hip: 0.86,
  lean: [4, 3],
  twist: 10,
  feet: { r: [-0.16, -0.17, 0, 0], l: [0.2, -0.61, 0, 53] },
  knee: { r: [0, 0.05, 1], l: [0.8, 0.05, 0.6] },
  hands: { r: [-0.05, 1.04, -0.07], l: [0.08, 0.98, -0.21] },
  elbow: { r: [0, -1, 0.15], l: [0.3, -1, -0.04] },
  hand: { r: { state: 'tegatana', palm: [1, 0, -0.14], on: ['uke', 'rWrist', [0, 1, 0], 5, 'edge'] }, l: 'open' },
  slide: ['l'],
});
// Il punto di mezzo fra i due bacini: tori a z = -0.45, uke a z = 0.55.
const center = [0, 0.05];

describe('copia della posa sull altro attore', () => {
  it('ai-hanmi: mezzo giro, la figura guarda dall altra parte e i lati restano i loro', () => {
    const out = mirrorActorSpec(tori(), { M: HALF_TURN, center, actors: { uke: 'tori' } });
    expect(out.root).toEqual([0, 0.55]); // riflesso attorno al centro
    expect(out.yaw).toBe(180); // guarda verso -Z, cioe' verso tori
    expect(out.feet.r).toEqual([0.16, 0.27, 0, 180]); // il destro resta il destro
    expect(out.feet.l).toEqual([-0.2, 0.71, 0, -127]); // 53 + 180, scritto in (-180, 180]
    expect(out.hands.r).toEqual([0.05, 1.04, 0.17]); // quota invariata
    expect(out.elbow.r).toEqual([0, -1, -0.15]); // direzione girata di mezzo giro: y resta
    expect(out.lean).toEqual([4, 3]); // la rotazione non ribalta niente
    expect(out.twist).toBe(10);
    expect(out.slide).toEqual(['l']);
  });

  it('gyaku-hanmi: riflessione, destra e sinistra si scambiano', () => {
    const M = reflection([0, 1]); // il piano che separa i due ha normale lungo z
    const out = mirrorActorSpec(tori(), { M, center, swap: true, actors: { uke: 'tori' } });
    expect(out.root).toEqual([0, 0.55]);
    expect(out.yaw).toBe(180);
    // Il piede destro di tori diventa il SINISTRO della copia, nel punto riflesso (x invariata, z ribaltata).
    expect(out.feet.l).toEqual([-0.16, 0.27, 0, 180]);
    expect(out.feet.r).toEqual([0.2, 0.71, 0, 127]);
    expect(out.hands.l).toEqual([-0.05, 1.04, 0.17]);
    expect(out.lean).toEqual([4, -3]); // inclinazione laterale e torsione cambiano verso
    expect(out.twist).toBe(-10);
    expect(out.slide).toEqual(['r']);
  });

  it('l appoggio cambia attore, se no la copia si appoggia a se stessa', () => {
    const out = mirrorActorSpec(tori(), { M: HALF_TURN, center, actors: { uke: 'tori', tori: 'uke' } });
    expect(out.hand.r.on[0]).toBe('tori'); // la mano di uke appoggia sul polso di tori
    expect(out.hand.r.on[1]).toBe('rWrist'); // senza scambio di lati il giunto resta quello
    expect(out.hand.r.on[2]).toEqual([0, 1, 0]); // "da sopra" resta da sopra
    expect(out.hand.r.on[4]).toBe('edge'); // peso e modo dell appoggio non si toccano
  });

  it('con lo scambio dei lati anche il giunto a cui ci si appoggia cambia lato', () => {
    const out = mirrorActorSpec(tori(), { M: reflection([0, 1]), center, swap: true, actors: { uke: 'tori' } });
    expect(out.hand.l.on[1]).toBe('lWrist');
    expect(otherJoint('rElbow')).toBe('lElbow');
    expect(otherJoint('pelvis')).toBe('pelvis');
  });

  it('applicata due volte riporta alla posa di partenza', () => {
    const src = tori();
    const once = mirrorActorSpec(src, { M: HALF_TURN, center, actors: { uke: 'tori' } });
    const twice = mirrorActorSpec(once, { M: HALF_TURN, center, actors: { tori: 'uke' } });
    expect(twice.root).toEqual(src.root);
    expect(twice.feet).toEqual(src.feet);
    expect(twice.hands).toEqual(src.hands);
    expect(twice.hand.r.on).toEqual(src.hand.r.on);
    expect(twice.yaw).toBe(src.yaw);
  });

  it('non modifica la posa di partenza', () => {
    const src = tori();
    mirrorActorSpec(src, { M: HALF_TURN, center, swap: true, actors: { uke: 'tori' } });
    expect(src.root).toEqual([0, -0.45]);
    expect(src.feet.r[0]).toBe(-0.16);
  });

  it('rotazione e spostamento: una posa presa da un altro file si porta dove serve', () => {
    // Una posa solista (bacino a [0, 0], yaw 0) portata dove sta uke, girata di mezzo giro.
    const solo = { root: [0, 0], yaw: 0, feet: { r: [0.1, 0.2, 0, 0], l: [-0.1, -0.2, 0, 30] }, hands: { r: [0.2, 1, 0.3] } };
    const out = mirrorActorSpec(solo, { M: rotation(180), center: [0, 0], move: [0.5, 1.5] });
    expect(out.root).toEqual([0.5, 1.5]); // il bacino finisce dove gli si dice
    expect(out.yaw).toBe(180);
    expect(out.feet.r).toEqual([0.4, 1.3, 0, 180]); // girato e poi spostato
    expect(out.feet.l).toEqual([0.6, 1.7, 0, -150]);
    expect(out.hands.r).toEqual([0.3, 1, 1.2]); // la quota non si tocca
  });

  it('rotazione di zero gradi con spostamento: traslazione pura', () => {
    const solo = { root: [0, 0], yaw: 25, feet: { r: [0.1, 0.2, 0, 25] } };
    const out = mirrorActorSpec(solo, { M: rotation(0), center: [0, 0], move: [1, 2] });
    expect(out.root).toEqual([1, 2]);
    expect(out.yaw).toBe(25);
    expect(out.feet.r).toEqual([1.1, 2.2, 0, 25]);
  });
});
