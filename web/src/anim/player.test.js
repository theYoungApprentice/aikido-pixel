import { describe, expect, it } from 'vitest';
import { handSpec } from '../rig/handposes.js';
import { Player, duration, sample, segmentIndex, smooth } from './player.js';
import { BODIES, restPoseAt, dist } from '../rig/skeleton.js';
import { buildActorPose } from '../rig/builder.js';

// Animazione minima: tori fermo, uke si sposta da z=0.5 a z=1.5 tra t=0 e t=2, poi resta fino a t=3.
const pose = (z, grip = 'open', who = 'uke') => ({ joints: restPoseAt(0, z, who === 'uke' ? 180 : 0, who), hands: { l: grip, r: grip } });
const Z0 = BODIES.uke.neutral.pelvis[2]; // piccolo offset del bacino nel modello
const anim = {
  schemaVersion: 1, id: 't', kind: 'move', status: 'draft', actors: ['tori', 'uke'],
  keyframes: [
    { t: 0, label: 'a', tori: pose(-0.5, 'open', 'tori'), uke: pose(0.5), contacts: [] },
    { t: 2, label: 'b', tori: pose(-0.5, 'open', 'tori'), uke: pose(1.5, 'fist'),
      contacts: [{ from: { actor: 'uke', joint: 'lWrist' }, to: { actor: 'tori', joint: 'rWrist' }, type: 'grab' }] },
    { t: 3, label: 'c', tori: pose(-0.5, 'open', 'tori'), uke: pose(1.5, 'fist'), contacts: [] },
  ],
};

describe('interpolazione', () => {
  it('smooth parte e arriva a 0 e 1 ed e simmetrica', () => {
    expect(smooth(0)).toBe(0);
    expect(smooth(1)).toBe(1);
    expect(smooth(0.5)).toBeCloseTo(0.5, 9);
    expect(smooth(0.25) + smooth(0.75)).toBeCloseTo(1, 9);
  });

  it('segmentIndex trova il segmento corretto', () => {
    expect(segmentIndex(anim, 0)).toBe(0);
    expect(segmentIndex(anim, 1.99)).toBe(0);
    expect(segmentIndex(anim, 2)).toBe(1);
    expect(segmentIndex(anim, 3)).toBe(2);
    expect(segmentIndex(anim, 99)).toBe(2);
  });

  it('agli estremi coincide con i keyframe', () => {
    const s0 = sample(anim, 0);
    expect(s0.uke.joints.pelvis[2]).toBeCloseTo(0.5 - Z0, 6);
    const s2 = sample(anim, 2);
    expect(s2.uke.joints.pelvis[2]).toBeCloseTo(1.5 - Z0, 6);
  });

  it('a meta segmento il bacino e a meta strada (easing simmetrico)', () => {
    const s = sample(anim, 1);
    expect(s.uke.joints.pelvis[2]).toBeCloseTo(1.0 - Z0, 6);
  });

  it('mantiene le lunghezze delle ossa durante l interpolazione', () => {
    const s = sample(anim, 0.7);
    const L = BODIES.uke.boneLength;
    expect(dist(s.uke.joints.lShoulder, s.uke.joints.spine)).toBeCloseTo(L.lShoulder, 5);
    expect(dist(s.uke.joints.lKnee, s.uke.joints.lHip)).toBeCloseTo(L.lKnee, 5);
  });

  it('stato mani dal keyframe piu vicino, dita e palmo mescolati con continuita; contatti a meta segmento', () => {
    const a = sample(anim, 0.9).uke.hands.l;
    const b = sample(anim, 1.1).uke.hands.l;
    expect(handSpec(a).state).toBe('open');
    expect(handSpec(b).state).toBe('fist');
    expect(a.mix.w).toBeLessThan(b.mix.w); // il passaggio open -> fist e' graduale
    expect(a.mix.from.state).toBe('open');
    expect(a.mix.to.state).toBe('fist');
    expect(sample(anim, 0.9).contacts).toHaveLength(0);
    expect(sample(anim, 1.1).contacts).toHaveLength(1);
  });

  it('fuori intervallo viene limitato', () => {
    expect(sample(anim, -5).uke.joints.pelvis[2]).toBeCloseTo(0.5 - Z0, 6);
    expect(sample(anim, 99).uke.joints.pelvis[2]).toBeCloseTo(1.5 - Z0, 6);
  });

  // Il perno: il piede resta dov'e' e gira di 90 gradi sul posto, come in un tenkan. Interpolando i giunti
  // fra due posizioni e rimettendoli a lunghezza d'osso, la punta finiva SOTTO il tatami a meta' strada —
  // succedeva in quasi tutte le animazioni, sempre a u = 0,5, e sembravano pose sbagliate (sezione 17 del
  // diario). Ora la gamba si ricostruisce dalla caviglia (`relaxLeg`), e questi tre controlli tengono
  // insieme le tre cose che devono valere tutte: niente sotto il tatami, i keyframe intatti, le ossa esatte.
  describe('un piede che gira sul posto non sprofonda nel tatami', () => {
    const conPiedi = (feet) => ({ ...buildActorPose({ root: [0, 0], yaw: 0, hip: 0.86, feet }, 'tori'), contacts: [] });
    const perno = {
      schemaVersion: 1, id: 'perno', kind: 'move', status: 'draft', actors: ['tori'],
      keyframes: [
        { t: 0, label: 'a', tori: conPiedi({ r: [-0.2, 0.25, 0, 0], l: [0.2, -0.2, 0, 0] }), contacts: [] },
        { t: 1, label: 'b', tori: conPiedi({ r: [-0.2, 0.25, 0, 90], l: [0.2, -0.2, 0, 90] }), contacts: [] },
      ],
    };

    it('la punta resta sopra il tatami per tutto il segmento, non solo nei keyframe', () => {
      const quote = [];
      for (let t = 0; t <= 1.0001; t += 0.02) quote.push(sample(perno, Math.round(t * 1000) / 1000).tori.joints.rToe[1]);
      expect(Math.min(...quote)).toBeGreaterThan(0);
    });

    it('e agli estremi del segmento la posa e\' ancora quella del keyframe', () => {
      for (const [t, kf] of [[0, perno.keyframes[0]], [1, perno.keyframes[1]]]) {
        const s = sample(perno, t, { eased: false });
        for (const j of ['rKnee', 'rAnkle', 'rToe', 'lKnee', 'lAnkle', 'lToe']) {
          expect(dist(s.tori.joints[j], kf.tori.joints[j])).toBeLessThan(0.002);
        }
      }
    });

    it('e le ossa della gamba restano esatte anche a meta\' strada', () => {
      const s = sample(perno, 0.5);
      const L = BODIES.tori.boneLength;
      for (const side of ['l', 'r']) {
        expect(dist(s.tori.joints[`${side}Knee`], s.tori.joints[`${side}Hip`])).toBeCloseTo(L[`${side}Knee`], 6);
        expect(dist(s.tori.joints[`${side}Ankle`], s.tori.joints[`${side}Knee`])).toBeCloseTo(L[`${side}Ankle`], 6);
        expect(dist(s.tori.joints[`${side}Toe`], s.tori.joints[`${side}Ankle`])).toBeCloseTo(L[`${side}Toe`], 6);
      }
    });
  });
});

describe('Player', () => {
  it('avanza con la velocita e si ferma alla fine', () => {
    const p = new Player(anim);
    p.setSpeed(2);
    p.play();
    p.update(0.5);
    expect(p.time).toBeCloseTo(1.0, 9);
    p.update(5);
    expect(p.time).toBe(duration(anim));
    expect(p.playing).toBe(false);
  });

  it('con loop riparte da capo', () => {
    const p = new Player(anim);
    p.setLoop(true);
    p.play();
    p.update(3.5);
    expect(p.time).toBeCloseTo(0.5, 9);
    expect(p.playing).toBe(true);
  });

  it('play dalla fine ricomincia', () => {
    const p = new Player(anim);
    p.seek(3);
    p.play();
    expect(p.time).toBe(0);
  });

  it('passo-passo salta sui keyframe e mette in pausa', () => {
    const p = new Player(anim);
    p.play();
    p.step(1);
    expect(p.time).toBe(2);
    expect(p.playing).toBe(false);
    p.step(1);
    expect(p.time).toBe(3);
    p.step(1);
    expect(p.time).toBe(3);
    p.step(-1);
    expect(p.time).toBe(2);
    p.seek(1.2);
    p.step(-1);
    expect(p.time).toBe(0);
  });

  it('pausa non fa avanzare', () => {
    const p = new Player(anim);
    expect(p.update(1)).toBe(false);
    expect(p.time).toBe(0);
  });
});

describe('builder', () => {
  it('rispetta le lunghezze delle ossa e raggiunge un bersaglio a portata', () => {
    const target = [0.3, 1.2, 0.35];
    const p = buildActorPose({ root: [0, 0], yaw: 0, hands: { r: target } });
    expect(dist(p.joints.rWrist, target)).toBeLessThan(0.55); // fuori portata: braccio esteso
    const near = buildActorPose({ root: [0, 0], yaw: 0, hands: { l: [0.25, 1.2, 0.35] } });
    expect(dist(near.joints.lWrist, [0.25, 1.2, 0.35])).toBeLessThan(0.01);
  });

  it('i piedi arrivano al bersaglio', () => {
    const p = buildActorPose({ root: [0, 0], hip: 0.8, feet: { l: [0.1, 0.2], r: [-0.1, -0.2] } });
    expect(p.joints.lAnkle[0]).toBeCloseTo(0.1, 2);
    expect(p.joints.lAnkle[2]).toBeCloseTo(0.2, 2);
  });

  it('inclinare il busto in avanti sposta la testa in avanti', () => {
    const upright = buildActorPose({ root: [0, 0], yaw: 0 });
    const leaning = buildActorPose({ root: [0, 0], yaw: 0, lean: [30, 0] });
    expect(leaning.joints.head[2]).toBeGreaterThan(upright.joints.head[2] + 0.2);
  });
});
