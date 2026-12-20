import { describe, expect, it } from 'vitest';
import { applyEdits, deepMerge, emptyEdits, kfKey } from './edits.js';

const spec = () => ({
  id: 'prova',
  actors: ['tori'],
  keyframes: [
    { t: 0, id: 'start', label: 'inizio', tori: { root: [0, 0], yaw: 8, feet: { r: [0, 0, 0, 0] } } },
    { t: 1, label: 'mezzo', minor: true, tori: { root: [0, 1], yaw: 8 } },
    { t: 2, id: 'end', label: 'fine', tori: { root: [0, 2], yaw: 20 } },
  ],
});

describe('chiave del keyframe', () => {
  it('usa id quando c\'e\', altrimenti il tempo', () => {
    expect(kfKey({ t: 1.19, id: 'grab' })).toBe('grab');
    expect(kfKey({ t: 1.19 })).toBe('@1.19');
  });
});

describe('deepMerge', () => {
  it('fonde gli oggetti e sostituisce gli array', () => {
    const out = deepMerge({ a: { b: 1, c: 2 }, arr: [1, 2, 3] }, { a: { c: 9 }, arr: [7] });
    expect(out).toEqual({ a: { b: 1, c: 9 }, arr: [7] });
  });
  it('non modifica la base', () => {
    const base = { a: { b: 1 } };
    deepMerge(base, { a: { b: 2 } });
    expect(base.a.b).toBe(1);
  });
});

describe('applyEdits', () => {
  it('senza correzioni restituisce la spec e le chiavi', () => {
    const { spec: out, keys, stats } = applyEdits(spec(), null);
    expect(keys).toEqual(['start', '@1', 'end']);
    expect(out.keyframes).toHaveLength(3);
    expect(stats).toEqual({ patched: 0, inserted: 0, removed: 0 });
  });

  it('applica una patch solo al ramo indicato', () => {
    const { spec: out, stats } = applyEdits(spec(), {
      patch: { start: { tori: { feet: { r: [0.1, -0.2, 0, 15] } } } },
    });
    expect(out.keyframes[0].tori.feet.r).toEqual([0.1, -0.2, 0, 15]);
    expect(out.keyframes[0].tori.root).toEqual([0, 0]); // il resto resta del generatore
    expect(out.keyframes[0].tori.yaw).toBe(8);
    expect(stats.patched).toBe(1);
  });

  it('inserisce i keyframe nuovi in ordine di tempo, con la loro chiave', () => {
    const { spec: out, keys } = applyEdits(spec(), {
      insert: [{ t: 1.5, id: 'nuovo-1', label: 'aggiunto', tori: { root: [0, 1.5] } }],
    });
    expect(out.keyframes.map((k) => k.t)).toEqual([0, 1, 1.5, 2]);
    expect(keys).toEqual(['start', '@1', 'nuovo-1', 'end']);
  });

  it('toglie i keyframe rimossi', () => {
    const { spec: out, keys, stats } = applyEdits(spec(), { remove: ['@1'] });
    expect(out.keyframes.map((k) => k.t)).toEqual([0, 2]);
    expect(keys).toEqual(['start', 'end']);
    expect(stats.removed).toBe(1);
  });

  it('segnala le correzioni orfane invece di applicarle a caso', () => {
    const { orphans } = applyEdits(spec(), { patch: { 'non-esiste': { t: 9 } }, remove: ['@7.5'] });
    expect(orphans.sort()).toEqual(['@7.5', 'non-esiste']);
  });

  it('una patch che cambia il tempo riordina i keyframe ma non cambia la chiave', () => {
    const { spec: out, keys } = applyEdits(spec(), { patch: { start: { t: 1.5 } } });
    expect(out.keyframes.map((k) => k.t)).toEqual([1, 1.5, 2]);
    expect(keys).toEqual(['@1', 'start', 'end']); // 'start' resta la chiave del keyframe spostato
  });

  it('non modifica la spec di partenza', () => {
    const s = spec();
    applyEdits(s, { patch: { start: { tori: { yaw: 90 } } } });
    expect(s.keyframes[0].tori.yaw).toBe(8);
  });

  it('emptyEdits e\' vuoto e porta l\'id della spec', () => {
    expect(emptyEdits('x')).toEqual({ schemaVersion: 1, spec: 'x', patch: {}, insert: [], remove: [] });
  });
});
