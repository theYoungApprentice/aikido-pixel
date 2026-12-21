import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildSpec } from './build.js';

// Il tenkan: quattro keyframe, un attore solo, compila in fretta. Serve una spec VERA perche' la pipeline
// mette in fila builder, prese, collisioni e regole: su una spec finta non si proverebbe niente.
const tenkan = () => JSON.parse(readFileSync(new URL('../../../data/authoring/move/tenkan.spec.json', import.meta.url), 'utf8'));

describe('buildSpec: compilare una spec e dire che cosa non va', () => {
  it('compila e misura, senza toccare file', () => {
    const out = buildSpec(tenkan());
    expect(out.errors).toEqual([]);
    expect(out.anim.keyframes).toHaveLength(4);
    // Il tenkan non ha fasi dichiarate, quindi non ha regole da violare.
    expect(out.violations).toEqual([]);
    expect(out.ok).toBe(true);
    // Ma un avviso ce l'ha, ed e' quello del tatami: nel perno la punta del piede sprofonda di 1,8 cm.
    expect(out.warnings.join('\n')).toMatch(/sotto il tatami tenkan tori: 1 giunti; i peggiori: rToe 1\.8 cm/);
  });

  it('applica le correzioni sopra la spec generata e lo dice', () => {
    const out = buildSpec(tenkan(), { edits: { patch: { start: { tori: { hip: 0.78 } } } } });
    expect(out.notes.join()).toMatch(/1 keyframe corretti, 0 aggiunti, 0 tolti/);
    expect(out.orphans).toEqual([]);
    // Il bacino piu' basso si vede nei giunti compilati, non solo nella spec.
    const senza = buildSpec(tenkan());
    expect(out.anim.keyframes[0].tori.joints.pelvis[1])
      .toBeLessThan(senza.anim.keyframes[0].tori.joints.pelvis[1] - 0.05);
  });

  it('una correzione il cui keyframe non esiste piu\' e\' orfana, e non viene applicata a un altro', () => {
    const out = buildSpec(tenkan(), { edits: { patch: { 'keyframe-che-non-c-e': { tori: { hip: 0.6 } } } } });
    expect(out.orphans).toEqual(['keyframe-che-non-c-e']);
    expect(out.ok).toBe(false);
    expect(out.anim.keyframes[0].tori.joints.pelvis[1]).toBeCloseTo(buildSpec(tenkan()).anim.keyframes[0].tori.joints.pelvis[1], 6);
  });

  it('una spec rotta torna come errore, non come eccezione', () => {
    const rotta = { ...tenkan(), actors: ['maestro'] };
    const out = buildSpec(rotta);
    expect(out.anim).toBe(null);
    expect(out.errors.length).toBeGreaterThan(0);
    expect(out.ok).toBe(false);
  });
});
