// Assi di riposo della mano, ricavati dalle ossa del modello: una sola definizione per tutti.
//
// Perche' sta in un file a parte. Questi due versori dicono "da che parte guarda il palmo" e "dove punta la
// mano", e sono la grandezza su cui si misura tutto il lavoro sull'orientamento della mano. Erano definiti
// in due posti con due formule diverse: il rig li ricavava dalle ossa delle dita (qui sotto), mentre il
// generatore del modello per il risolutore se li costruiva per conto suo, dando per buono che la mano
// prosegua l'avambraccio e che il palmo sia perpendicolare all'asse di flessione del polso. Misurato: la
// normale del palmo del modello stava a 93 gradi da quella vera del rig, cioe' quasi perpendicolare.
// Conseguenza: il risolutore imponeva i bersagli del palmo su un asse che non era il palmo, e nessun
// vincolo poteva far obbedire la mano, perche' la grandezza vincolata non era quella che si vede.
//
// Definizioni (nel riferimento del modello, Y-alto):
//   aim   dal polso alla base del dito medio. NON e' la direzione dell'avambraccio: nella posa di riposo
//         di questi modelli le due stanno a 5,3 gradi l'una dall'altra.
//   palm  la direzione verso cui le dita lunghe sono gia' leggermente flesse nel modello, resa
//         perpendicolare ad aim. E' il lato del palmo, non un asse scelto.

const LONG = ['middle', 'ring', 'pinky'];

/** Componente di `v` perpendicolare ad `axis` (THREE.Vector3). */
function ortho(v, axis) {
  return v.clone().sub(axis.clone().multiplyScalar(v.dot(axis)));
}

/**
 * Assi di riposo della mano `side` ('l' | 'r').
 * `wp(nomeOsso)` deve restituire la posizione nel mondo di quell'osso, come THREE.Vector3 nuovo.
 * Restituisce { aim, palm }, entrambi versori perpendicolari fra loro.
 */
export function handRestAxes(wp, side) {
  const h = wp(`hand_${side}`);
  const m1 = wp(`middle_01_${side}`);
  const aim = m1.clone().sub(h).normalize();
  const palm = m1.clone().sub(m1); // vettore nullo dello stesso tipo
  for (const f of LONG) {
    const a = wp(`${f}_01_${side}`);
    const b = wp(`${f}_02_${side}`);
    const c = wp(`${f}_03_${side}`);
    const d1 = b.clone().sub(a).normalize();
    palm.add(ortho(c.clone().sub(b), d1).normalize());
  }
  return { aim, palm: ortho(palm, aim).normalize() };
}
