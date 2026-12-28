// Catalogo per il viewer: unisce tassonomia (nomi, gradi, glossario) e animazioni disponibili.
import taxonomy from '../../data/taxonomy.json';

const poseModules = import.meta.glob('../../data/poses/**/*.json', { eager: true, import: 'default' });

/**
 * Mappa "<tipo>/<id>" -> animazione (solo quelle presenti).
 *
 * Le pose arrivano dal BUNDLE: `import.meta.glob` le inchioda nel JavaScript al momento del build. Va bene
 * per il sito pubblicato, che cosi' e' autosufficiente e funziona senza nessuna API, ma vuol dire che una
 * correzione compilata DOPO il build non si vedrebbe mai. Dove c'e' il server di authoring (sviluppo, o la
 * versione con l'editor autorizzato) il viewer se la fa mandare e la sostituisce con `setAnimation`: la
 * stessa simmetria delle correzioni, che si sovrappongono a una spec generata invece di sostituirla.
 */
export const animations = new Map();
for (const [path, anim] of Object.entries(poseModules)) {
  const m = /poses\/(combo|move|attack)\/(.+)\.json$/.exec(path);
  if (m) animations.set(`${m[1]}/${m[2]}`, anim);
}

/** Sostituisce un'animazione del bundle con quella arrivata dal server di authoring. */
export function setAnimation(key, anim) {
  if (animations.has(key)) animations.set(key, anim);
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
    // I gradi in cui la voce compare. Ci vuole la lista e non solo `grade`: chi filtra per grado
    // chiedeva `grades` e trovava `undefined`, e `undefined.includes(...)` solleva. Effetto: scegliere un
    // grado nel viewer svuotava il menu degli attacchi, da sempre e in silenzio (l'eccezione moriva
    // dentro il gestore dell'evento). Qui la lista c'e' sempre, anche quando contiene un grado solo.
    grades: raw.grades ?? (raw.grade ? [raw.grade] : []),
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

/**
 * Voci del programma che NON sono una tecnica fra due persone: armi (buki-waza), pratica libera
 * (jiyu-waza), difesa da coltello (tanto-dori). Stanno in elenco e basta.
 *
 * Perche' in elenco e non fuori: il viewer mostra il programma d'esame, e un programma a cui mancano le
 * voci che non sappiamo ancora animare non e' il programma — e' quello che sappiamo fare. `available`
 * resta false, quindi compaiono come «non disponibile» esattamente come una tecnica ancora da costruire.
 * Il contenuto (`content`) e' il testo del programma non interpretato: per le forme con le armi il file
 * del dojo mescola arma, nome della forma e singoli movimenti, e fingere di averli capiti darebbe un
 * elenco plausibile e sbagliato.
 */
export const practices = (taxonomy.practices ?? []).map((pr) => entry('practice', pr, {
  name: pr.name,
  category: pr.category,
  categoryLabel: pr.categoryLabel,
  content: pr.content ?? [],
}));

/**
 * Animazioni presenti in data/poses che NON sono voci di tassonomia: varianti e tracce di lavorazione
 * (`<id>.solved`, `<id>.cleanup`, ...). Senza questa lista il viewer non puo' aprirle, perche' le voci
 * selezionabili venivano solo dalla tassonomia: `?anim=` non le trovava e ricadeva sulla prima animazione
 * disponibile, cioe' su un'altra. Chi correggeva la traccia risolta non vedeva mai la propria correzione.
 */
export const extras = [...animations.keys()]
  .filter((key) => ![...taxonomy.combinations, ...taxonomy.moves, ...taxonomy.attacks]
    .some((e) => key.endsWith(`/${e.id}`)))
  .map((key) => {
    const [kind, id] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
    const anim = animations.get(key);
    return {
      key, kind, id, available: true,
      grade: null, gradeLabel: 'variante', glossary: null,
      name: anim?.title ?? id,
    };
  });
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
