// Catalogo per il viewer: unisce tassonomia (nomi, gradi, glossario) e animazioni disponibili.
import taxonomy from '../../data/taxonomy.json';

const poseModules = import.meta.glob('../../data/poses/**/*.json', { eager: true, import: 'default' });

/** Mappa "<tipo>/<id>" -> animazione (solo quelle presenti). */
export const animations = new Map();
for (const [path, anim] of Object.entries(poseModules)) {
  const m = /poses\/(combo|move|attack)\/(.+)\.json$/.exec(path);
  if (m) animations.set(`${m[1]}/${m[2]}`, anim);
}

const byId = (list) => new Map(list.map((e) => [e.id, e]));
const attacks = byId(taxonomy.attacks);
const techniques = byId(taxonomy.techniques);

const gradeLabel = (id) => {
  const g = taxonomy.grades.find((x) => x.id === id);
  return g ? `${g.number}° ${g.kind}` : id;
};

export const POSITION_LABEL = { tachi: 'Tachi-waza', suwari: 'Suwari-waza', 'hanmi-handachi': 'Hanmi-handachi' };

function entry(kind, raw, extra) {
  const key = `${kind}/${raw.id}`;
  return {
    key, kind, id: raw.id,
    available: animations.has(key),
    grade: raw.grade,
    gradeLabel: gradeLabel(raw.grade),
    glossary: raw.glossary ?? null,
    ...extra,
  };
}

export const combos = taxonomy.combinations.map((c) => {
  const a = attacks.get(c.attack);
  const t = techniques.get(c.technique);
  return entry('combo', c, {
    position: c.position,
    attackId: c.attack,
    attackName: a.name,
    techniqueId: c.technique,
    techniqueName: t.name,
    name: `${t.name} (${a.name})`,
    glossary: t.glossary,
  });
});

export const moves = taxonomy.moves.map((m) => entry('move', m, { name: m.name, category: m.category }));
export const attackList = taxonomy.attacks.map((a) => entry('attack', a, { name: a.name }));
export const grades = taxonomy.grades.map((g) => ({ id: g.id, label: `${g.number}° ${g.kind}` }));

/** Attacchi che compaiono in almeno una tecnica (con posizione), ordinati per grado. */
export function attacksWithTechniques() {
  const seen = new Map();
  for (const c of combos) {
    const k = `${c.position}.${c.attackId}`;
    if (!seen.has(k)) {
      seen.set(k, { key: k, position: c.position, attackId: c.attackId, name: `${POSITION_LABEL[c.position]} · ${c.attackName}` });
    }
  }
  return [...seen.values()];
}
