// Caricamento headless (Node) degli attori riggati, per misure e test sul rig vero.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RiggedActor } from '../src/rig/rigged.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function loadActor(name) {
  const buf = readFileSync(join(root, 'public', 'models', `${name}.glb`));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  return new RiggedActor(gltf, { name });
}
