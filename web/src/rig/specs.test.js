// Invarianti FRA una spec generata e l'altra.
//
// I test accanto ai moduli provano una funzione; questi provano un rapporto fra due file di
// `data/authoring/`, che nessun modulo possiede. Servono dove una spec dichiara di essere un pezzo di
// un'altra: la dichiarazione sta in una nota, e una nota non la verifica nessuno.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const spec = (tipo, id) => JSON.parse(readFileSync(
  new URL(`../../../data/authoring/${tipo}/${id}.spec.json`, import.meta.url), 'utf8',
));

describe('irimi e\' il pezzo iniziale di irimi-tenkan', () => {
  const irimi = spec('move', 'irimi');
  const tenkan = spec('move', 'irimi-tenkan');

  it('sono gli stessi due keyframe, non una copia rifatta a occhio', () => {
    expect(irimi.keyframes).toHaveLength(2);
    for (let i = 0; i < 2; i++) {
      expect(irimi.keyframes[i].t).toBe(tenkan.keyframes[i].t);
      expect(irimi.keyframes[i].tori).toEqual(tenkan.keyframes[i].tori);
    }
  });

  it('e\' un\'entrata, non un giro: il bacino non cambia direzione', () => {
    const [a, b] = irimi.keyframes;
    expect(b.tori.yaw).toBe(a.tori.yaw);
    // Avanza, e di parecchio: mezzo metro (e' il difetto della sezione 14 del diario, la gamba dietro
    // arriva al limite e la caviglia si solleva). Qui si fissa solo che sia un'entrata in avanti.
    const avanti = Math.hypot(b.tori.root[0] - a.tori.root[0], b.tori.root[1] - a.tori.root[1]);
    expect(avanti).toBeGreaterThan(0.3);
  });

  it('lo fa con un attore solo', () => {
    expect(irimi.actors).toEqual(['tori']);
  });
});
