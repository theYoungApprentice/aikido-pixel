// Lettura e scrittura di un campo della spec per percorso ("tori.feet.r.2"), e la patch minima che
// esprime quella scrittura. L'editor non riscrive il keyframe intero: salva solo il ramo toccato, cosi'
// tutto il resto continua a venire dal generatore (e una correzione non congela per sempre una posa).

/** Pezzi di un percorso: `tori.feet.r.2` -> ['tori', 'feet', 'r', 2] (indici numerici come numeri). */
export const parsePath = (path) => path.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p));

/** Valore in fondo al percorso, o undefined se il ramo non esiste. */
export function getPath(obj, path) {
  let cur = obj;
  for (const k of parsePath(path)) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[k];
  }
  return cur;
}

/** Copia di `obj` con il valore scritto in fondo al percorso (gli array restano array). */
export function setPath(obj, path, value) {
  const keys = parsePath(path);
  const clone = (node, i) => {
    if (i === keys.length) return value;
    const k = keys[i];
    if (typeof k === 'number') {
      const arr = Array.isArray(node) ? [...node] : [];
      arr[k] = clone(arr[k], i + 1);
      return arr;
    }
    const o = node && typeof node === 'object' && !Array.isArray(node) ? { ...node } : {};
    o[k] = clone(o[k], i + 1);
    return o;
  };
  return clone(obj, 0);
}

/**
 * Patch minima per scrivere `value` in `path`: oggetti annidati fino al ramo toccato.
 * Dentro un array la patch porta l'array INTERO (preso da `source`): la fusione sostituisce gli array,
 * e un array parziale perderebbe le altre componenti del punto.
 */
export function patchFor(source, path, value) {
  const keys = parsePath(path);
  const cut = keys.findIndex((k) => typeof k === 'number');
  if (cut >= 0) {
    const arrPath = keys.slice(0, cut).join('.');
    const whole = setPath(getPath(source, arrPath) ?? [], keys.slice(cut).join('.'), value);
    return patchFor(source, arrPath, whole);
  }
  let out = value;
  for (let i = keys.length - 1; i > 0; i--) out = { [keys[i]]: out };
  return { [keys[0]]: out };
}

/** Numero con al massimo `d` decimali (i file della spec usano i millimetri e i gradi interi). */
export const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
