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
    // E da quando la gamba si ricostruisce fra due keyframe invece di raddrizzarsi (relaxLeg in
    // anim/player.js) non ha nemmeno piu' avvisi: prima ce n'era uno, «sotto il tatami tenkan tori: 1
    // giunti; i peggiori: rToe 1.8 cm», e quell'1,8 cm non era una posa storta ma l'interpolazione a meta'
    // del perno. Vedi refs/problemi_e_soluzioni.md sezione 17.
    expect(out.warnings).toEqual([]);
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

  // Il controllo che mancava: un piede dichiarato piantato che il solutore deve sollevare per far arrivare
  // la gamba. Trovato isolando l'irimi, poi misurato su tutte le spec: lo fanno 5 su 8 e niente lo diceva.
  describe('piede dichiarato piantato che finisce per aria', () => {
    const piedi = (out) => out.warnings.filter((w) => w.startsWith('piede '));

    it('tace su un movimento in cui i piedi restano a terra', () => {
      expect(piedi(buildSpec(tenkan()))).toEqual([]);
    });

    it('lo trova quando il bacino va piu\' lontano di quanto la gamba sia lunga, e dice di quanto', () => {
      const s = tenkan();
      // Il bacino mezzo metro avanti, i piedi dove stavano e dichiarati a terra. Il sinistro resta 75 cm
      // indietro e la gamba non ci arriva; il destro, che stava gia' avanti, ce la fa ancora: un avviso solo.
      s.keyframes[1].tori.root = [s.keyframes[1].tori.root[0], s.keyframes[1].tori.root[1] + 0.5];
      const w = piedi(buildSpec(s));
      expect(w).toHaveLength(1);
      expect(w[0]).toContain('tenkan kf1 tori.l');
      expect(w[0]).toMatch(/dichiarato a 0\.0 cm da terra, la caviglia finisce a 13\.0 cm/);
      // La causa viaggia col sintomo: senza, l'avviso non dice che cosa fare.
      expect(w[0]).toContain('chiede 102.7 cm fra anca e caviglia sinistro, la gamba ne ha 85.6');
      expect(w[0]).toMatch(/o il passo e' troppo lungo, o il piede scivola e va dichiarato/);
    });

    it('confronta con l\'alzata DICHIARATA, non con zero: un piede sollevato apposta non e\' un difetto', () => {
      const s = tenkan();
      const f = s.keyframes[1].tori.feet.l;
      s.keyframes[1].tori.feet.l = [f[0], f[1], 0.12, f[3]]; // piede in volo, dichiarato
      expect(piedi(buildSpec(s))).toEqual([]);
    });

    it('in ginocchio non guarda niente: li\' la caviglia la piazza il ginocchio, non `feet`', () => {
      const s = tenkan();
      const k = s.keyframes[1].tori;
      k.root = [k.root[0], k.root[1] + 0.5];
      k.kneel = { l: [k.feet.l[0], k.feet.l[1]], r: [k.feet.r[0], k.feet.r[1]] };
      expect(piedi(buildSpec(s))).toEqual([]);
    });

    it('sull\'irimi dice quello che e\' stato misurato a mano: 13,1 cm al kf1', () => {
      const irimi = JSON.parse(readFileSync(new URL('../../../data/authoring/move/irimi.spec.json', import.meta.url), 'utf8'));
      const w = piedi(buildSpec(irimi));
      expect(w).toHaveLength(1);
      expect(w[0]).toContain('irimi kf1 tori.l');
      expect(w[0]).toContain('la caviglia finisce a 13.1 cm');
      expect(w[0]).toContain('chiede 103.1 cm fra anca e caviglia sinistro, la gamba ne ha 85.6');
    });
  });
});

// Limiti articolari della gamba nei keyframe. Prima li guardava solo `npm run audit:joints`, un comando a
// parte: una posa scritta a mano usciva dalla compilazione con un'anca fuori dal massimo osservato senza
// che niente lo dicesse. La caviglia e' esclusa apposta, e il perche' sta nel commento in build.js.
describe('avvisi sulle articolazioni della gamba', () => {
  const art = (out) => out.warnings.filter((w) => w.startsWith('articolazione '));

  it('il tenkan non ne ha: il controllo non grida su una posa normale', () => {
    expect(art(buildSpec(tenkan()))).toEqual([]);
  });

  it('una gamba aperta oltre il massimo osservato diventa un avviso', () => {
    // Piedi larghissimi, 75 cm per lato: l'abduzione dell'anca arriva a 83 gradi contro i 55 del campione.
    // Provata prima di scriverla: la mia idea iniziale (avvicinare il piede al bacino per chiudere il
    // ginocchio) non sfora niente, perche' con il bacino a 86 cm la gamba si piega solo fino a 43 gradi
    // su un limite di 160. Un test scritto su una perturbazione che non perturba non prova niente.
    const s = tenkan();
    const k = s.keyframes[2].tori;
    k.feet.l = [k.root[0] + 0.75, k.root[1], 0, k.feet.l[3]];
    k.feet.r = [k.root[0] - 0.75, k.root[1], 0, k.feet.r[3]];
    const w = art(buildSpec(s));
    expect(w.length).toBeGreaterThan(0);
    expect(w.join(' ')).toMatch(/abduzione|rotazione/);
    expect(w[0]).toContain('Roaas 1982');
  });

  it('la caviglia e controllata come le altre: su una posa normale non grida', () => {
    // L'avevo esclusa credendo che il suo zero non reggesse il confronto con le soglie, sulla base di una
    // prova costruita male (bacino a 86 cm su un corpo che a riposo lo ha a 92: gamba piegata, tibia
    // inclinata di 23 gradi, e li' un piede orizzontale E' davvero in dorsiflessione). Sulle pose vere la
    // guardia segna -5 e +20 gradi e i sette movimenti base stanno dentro in tutte le 62 misure.
    const s = tenkan();
    expect(art(buildSpec(s)).filter((w) => w.includes('caviglia'))).toEqual([]);
  });

  it('ma una punta ripiegata verso la tibia la fa scattare', () => {
    const s = tenkan();
    s.keyframes[1].tori.toe = { l: [0, 1, 0], r: [0, 1, 0] };
    const w = art(buildSpec(s)).filter((x) => x.includes('caviglia'));
    expect(w.length).toBeGreaterThan(0);
    expect(w[0]).toContain('Roaas 1982');
  });
});
