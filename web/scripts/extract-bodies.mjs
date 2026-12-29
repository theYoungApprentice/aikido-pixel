// Estrae dai modelli glTF (generati con tools/blender/make_humans.py) le misure di riposo
// dello scheletro e scrive data/bodies/<nome>.json (formato engine-agnostic, usato da
// authoring, viewer e futuro porting Godot).
// Uso: node scripts/extract-bodies.mjs
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JOINT_BONES } from '../src/rig/bodymap.js';
import { handRestAxes } from '../src/rig/handaxes.js';

const here = dirname(fileURLToPath(import.meta.url));
const models = join(here, '..', 'public', 'models');
const outDir = join(here, '..', '..', 'data', 'bodies');
mkdirSync(outDir, { recursive: true });

const r3 = (v) => v.toArray().map((x) => Math.round(x * 10000) / 10000);

for (const name of ['tori', 'uke']) {
  const buf = readFileSync(join(models, `${name}.glb`));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  gltf.scene.updateMatrixWorld(true);
  const bones = {};
  gltf.scene.traverse((o) => { if (o.isBone) bones[o.name] = o; });
  const pos = (n) => bones[n].getWorldPosition(new THREE.Vector3());

  // Posa di riposo nei 18 giunti del formato pose.
  const rest = {};
  for (const [joint, bone] of Object.entries(JOINT_BONES)) rest[joint] = r3(pos(bone));

  // Misure della mano (per posizionare il palmo sull'arto afferrato in authoring) e assi di riposo
  // (aim e normale del palmo): questi ultimi servono al modello del risolutore, che senza di essi se li
  // costruiva per conto suo e finiva con la normale del palmo a 93 gradi da quella vera. Vedi handaxes.js.
  const hand = {};
  for (const side of ['l', 'r']) {
    const wrist = pos(`hand_${side}`);
    const knuckles = pos(`middle_01_${side}`);
    const index = pos(`index_01_${side}`);
    const pinky = pos(`pinky_01_${side}`);
    const axes = handRestAxes(pos, side);
    hand[side] = {
      wristToKnuckles: +wrist.distanceTo(knuckles).toFixed(4),
      palmWidth: +index.distanceTo(pinky).toFixed(4),
      restAim: r3(axes.aim),
      restPalm: r3(axes.palm),
    };
  }
  // La mesh da cui si misura l'altezza: deve essercene UNA. Prima qui c'era `traverse(o => { if
  // (o.isSkinnedMesh) mesh = o; })`, che con due mesh teneva l'ultima trovata, in silenzio e senza un
  // criterio: aggiungere un vestito al .glb avrebbe fatto misurare l'altezza del corpo sulla mesh del
  // vestito, e l'unico sintomo sarebbe stato un numero leggermente diverso in data/bodies. Meglio fermarsi
  // e far scegliere a chi aggiunge la mesh, che sa quale delle due e' il corpo.
  const skinned = [];
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  if (skinned.length !== 1) {
    const quali = skinned.map((m) => m.name || '(senza nome)').join(', ') || 'nessuna';
    throw new Error(`${name}.glb: mi aspetto una sola mesh skinnata, ne ho trovate ${skinned.length} (${quali}). `
      + 'Scegli qui quale e\' il corpo: dalla sua mesh si ricava l\'altezza, e prendere quella sbagliata non da\' errore, da\' un numero sbagliato.');
  }
  const [mesh] = skinned;
  const v = new THREE.Vector3();
  let maxY = -Infinity;
  for (let i = 0; i < mesh.geometry.attributes.position.count; i += 5) {
    mesh.getVertexPosition(i, v);
    maxY = Math.max(maxY, v.y);
  }

  const body = {
    schemaVersion: 1,
    name,
    source: `web/public/models/${name}.glb (MPFB2 / MakeHuman, asset CC0; rig game_engine)`,
    height: +maxY.toFixed(3),
    rest,
    hand,
  };
  writeFileSync(join(outDir, `${name}.json`), JSON.stringify(body, null, 2) + '\n');
  console.log(`OK ${name}: altezza ${body.height} m`);
}
