// Correzioni manuali sopra una spec di authoring.
//
// Le spec di `data/authoring/` sono GENERATE (es. scripts/authoring/ikkyo-omote.mjs): scrivere dentro il
// file le correzioni fatte a mano dall'editor del viewer le farebbe sparire alla prima rigenerazione.
// Le correzioni stanno quindi in un file a parte, `data/authoring/<tipo>/<id>.edits.json`, che
// `npm run build:poses` applica sopra la spec appena letta:
//
// {
//   "schemaVersion": 1,
//   "spec": "tachi.katate-dori-ai-hanmi.ikkyo",
//   "patch":  { "<chiave keyframe>": { ...pezzi di keyframe da sovrascrivere... } },
//   "insert": [ { ...keyframe completo, con t e label... } ],
//   "remove": [ "<chiave keyframe>" ]
// }
//
// La chiave di un keyframe e' il suo `id` quando ce l'ha (`start`, `grab`, `turn-end`, ...), altrimenti
// `@<t>` (es. `@1.19`). Se il generatore cambia tempi o identificativi, la correzione non trova piu' il
// suo keyframe: NON viene applicata in silenzio, `applyEdits` la riporta fra gli `orphans` e chi chiama
// la segnala. Meglio una correzione dichiarata persa che una applicata al keyframe sbagliato.

export const EDITS_VERSION = 1;

/** Chiave stabile di un keyframe dentro la spec. */
export function kfKey(kf) {
  return kf.id ? String(kf.id) : `@${kf.t}`;
}

/** File di correzioni vuoto per una spec. */
export function emptyEdits(specId) {
  return { schemaVersion: EDITS_VERSION, spec: specId, patch: {}, insert: [], remove: [] };
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Fusione profonda: gli oggetti si fondono chiave per chiave, tutto il resto (numeri, stringhe, array,
 * null) sostituisce. Gli array NON si fondono per elemento: `hands.r` e' un punto intero, un bersaglio
 * fuso a meta' con il precedente sarebbe un punto che nessuno ha chiesto.
 */
export function deepMerge(base, patch) {
  if (!isPlainObject(patch)) return structuredClone(patch);
  const out = isPlainObject(base) ? { ...base } : {};
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : structuredClone(v);
  }
  return out;
}

/**
 * Applica le correzioni a una spec. Non modifica gli argomenti.
 * Restituisce { spec, keys, orphans, stats }:
 * - `keys[i]` e' la chiave di origine del keyframe i (quella con cui si indirizzano le correzioni).
 *   Serve all'editor: una correzione che cambia `t` cambierebbe la chiave calcolata sul risultato, e la
 *   correzione successiva finirebbe su una chiave che nella spec generata non esiste.
 * - `orphans` = chiavi di `patch`/`remove` che nella spec non esistono (il generatore ha cambiato il
 *   keyframe sotto la correzione).
 */
export function applyEdits(spec, edits) {
  const orphans = [];
  if (!edits) {
    return { spec, keys: spec.keyframes.map(kfKey), orphans, stats: { patched: 0, inserted: 0, removed: 0 } };
  }
  const patch = edits.patch ?? {};
  const remove = new Set(edits.remove ?? []);
  const insert = edits.insert ?? [];

  const present = new Set(spec.keyframes.map(kfKey));
  for (const key of [...Object.keys(patch), ...remove]) {
    if (!present.has(key)) orphans.push(key);
  }

  let patched = 0;
  let removed = 0;
  const rows = [];
  for (const kf of spec.keyframes) {
    const key = kfKey(kf);
    if (remove.has(key)) { removed++; continue; }
    if (patch[key]) { rows.push({ key, kf: deepMerge(kf, patch[key]) }); patched++; } else rows.push({ key, kf });
  }
  for (const kf of insert) rows.push({ key: kfKey(kf), kf: structuredClone(kf) });
  rows.sort((a, b) => a.kf.t - b.kf.t);

  return {
    spec: { ...spec, keyframes: rows.map((r) => r.kf) },
    keys: rows.map((r) => r.key),
    orphans,
    stats: { patched, inserted: insert.length, removed },
  };
}
