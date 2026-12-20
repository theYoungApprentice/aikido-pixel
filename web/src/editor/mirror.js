// Copiare la posa di un attore sull'altro, messo davanti a lui.
//
// Due modi, che in aikido hanno due nomi:
//   ai-hanmi    stesso piede avanti. E' una ROTAZIONE di mezzo giro attorno all'asse verticale che passa
//               fra i due: la figura resta la stessa (destra resta destra) e si gira a guardare l'altro.
//   gyaku-hanmi piede opposto. E' una RIFLESSIONE nel piano che separa i due: la figura si ribalta,
//               quindi quello che era il piede sinistro diventa il destro, e con lui tutto il resto.
//
// Tutte e due si scrivono con la stessa matrice 2x2 sul piano orizzontale: mezzo giro = -I, riflessione
// con normale n = I - 2nn'. La quota (y) non c'entra mai: nessuno dei due movimenti solleva niente.
//
// Perche' una funzione pura in un file suo: e' l'unico pezzo dell'editor con della geometria dentro, e
// la geometria sbagliata in silenzio e' quello che fa perdere i pomeriggi. Qui si prova con i test
// (mirror.test.js) invece che a occhio sullo schermo.

const DEG = 180 / Math.PI;
// `|| 0` per non scrivere -0 nelle spec: e' lo stesso numero, ma nel JSON si vede come "-0" e sporca
// i file (e un confronto fra posa e posa copiata due volte non tornerebbe mai).
const r3 = (n) => (Math.round(n * 1000) / 1000) || 0;

/** Mezzo giro attorno all'asse verticale: destra resta destra (ai-hanmi). */
export const HALF_TURN = [-1, 0, 0, -1];

/** Rotazione di `deg` gradi attorno all'asse verticale: non ribalta i lati. */
export function rotation(deg) {
  const a = deg / DEG;
  const c = Math.cos(a);
  const s = Math.sin(a);
  // Sul piano (x, z) con yaw misurato da +Z: la stessa convenzione di `frame()` nel builder.
  return [c, s, -s, c];
}

/** Riflessione nel piano verticale di normale orizzontale `n` (versore [x, z]): ribalta i lati. */
export function reflection(n) {
  const l = Math.hypot(n[0], n[1]) || 1;
  const [a, b] = [n[0] / l, n[1] / l];
  return [1 - 2 * a * a, -2 * a * b, -2 * a * b, 1 - 2 * b * b];
}

const apply2 = (M, v) => [M[0] * v[0] + M[1] * v[1], M[2] * v[0] + M[3] * v[1]];

/** Lato opposto in un nome di giunto: `rWrist` <-> `lWrist`. Gli altri nomi restano come sono. */
export const otherJoint = (j) => (j[0] === 'r' ? `l${j.slice(1)}` : (j[0] === 'l' ? `r${j.slice(1)}` : j));

/**
 * Posa di `src` (spec di un attore in un keyframe) portata davanti all'altro.
 *
 * - `M`        HALF_TURN, reflection(n) oppure rotation(gradi)
 * - `center`   punto [x, z] attorno a cui si opera (di norma il punto di mezzo fra i due bacini)
 * - `move`     spostamento [dx, dz] applicato DOPO la rotazione: serve a portare una posa presa da un
 *              altro file dove la si vuole, senza rifarne i conti a mano
 * - `swap`     true per la riflessione: scambia destra e sinistra (anche nei giunti a cui la mano si appoggia)
 * - `actors`   rinomina gli attori citati negli appoggi, es. { tori: 'uke', uke: 'tori' }: una mano che
 *              appoggiava sul polso di uke, copiata su uke, deve appoggiare su quello di tori — se no
 *              l'attore si ritroverebbe appoggiato a se stesso, che non e' una posa, e' un errore.
 *
 * Restituisce la spec trasformata. Non tocca l'originale.
 */
export function mirrorActorSpec(src, { M, center, move = [0, 0], swap = false, actors = {} }) {
  const pt2 = (p) => {
    const d = apply2(M, [p[0] - center[0], p[1] - center[1]]);
    return [r3(center[0] + d[0] + move[0]), r3(center[1] + d[1] + move[1])];
  };
  const pt3 = (p) => {
    const xz = pt2([p[0], p[2]]);
    return [xz[0], r3(p[1]), xz[1]];
  };
  const dir3 = (d) => {
    const xz = apply2(M, [d[0], d[2]]);
    return [r3(xz[0]), r3(d[1]), r3(xz[1])];
  };
  const yawOf = (deg) => {
    const a = deg / DEG;
    const f = apply2(M, [Math.sin(a), Math.cos(a)]);
    // Riportato in (-180, 180]: la direzione e' la stessa comunque la si scriva (il builder usa seno e
    // coseno), ma un intervallo solo evita di trovarsi 233 in un keyframe e -127 in quello dopo.
    const d = ((Math.round(Math.atan2(f[0], f[1]) * DEG) % 360) + 360) % 360;
    return d > 180 ? d - 360 : d;
  };
  const sided = (obj, f) => {
    if (!obj) return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      const key = swap && (k === 'l' || k === 'r') ? (k === 'l' ? 'r' : 'l') : k;
      out[key] = v === null || v === undefined ? v : f(v);
    }
    return out;
  };

  const out = { ...src };
  if (src.root) out.root = pt2(src.root);
  if (src.yaw !== undefined) out.yaw = yawOf(src.yaw);
  if (src.lean) out.lean = [src.lean[0], swap ? -src.lean[1] : src.lean[1]];
  if (src.twist !== undefined) out.twist = swap ? -src.twist : src.twist;
  if (src.feet) out.feet = sided(src.feet, (f) => [...pt2([f[0], f[1]]), f[2] ?? 0, yawOf(f[3] ?? src.yaw ?? 0)]);
  if (src.kneel) out.kneel = sided(src.kneel, (k) => [...pt2([k[0], k[1]]), yawOf(k[2] ?? src.yaw ?? 0)]);
  if (src.knee) out.knee = sided(src.knee, dir3);
  if (src.elbow) out.elbow = sided(src.elbow, dir3);
  if (src.hands) out.hands = sided(src.hands, pt3);
  if (src.slide) out.slide = swap ? src.slide.map((s) => (s === 'l' ? 'r' : 'l')) : [...src.slide];
  if (src.hand) {
    out.hand = sided(src.hand, (h) => {
      if (typeof h === 'string') return h;
      const n = { ...h };
      if (Array.isArray(h.palm)) n.palm = dir3(h.palm);
      if (Array.isArray(h.on)) {
        n.on = [...h.on];
        n.on[0] = actors[h.on[0]] ?? h.on[0];
        if (swap) n.on[1] = otherJoint(h.on[1]);
        if (Array.isArray(h.on[2])) n.on[2] = dir3(h.on[2]);
      }
      if (h.grip) {
        n.grip = { ...h.grip, actor: actors[h.grip.actor] ?? h.grip.actor };
        if (swap) n.grip.joint = otherJoint(h.grip.joint);
      }
      return n;
    });
  }
  return out;
}
