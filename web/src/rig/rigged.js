// Attore riggato: modello MPFB (MakeHuman, CC0) con rig "game_engine" (15 ossa per mano).
// Dai 18 giunti della posa calcola la rotazione di ogni osso (retargeting per direzioni):
//  - bacino, tre vertebre, collo e testa: la torsione tra linea delle anche e linea delle spalle
//    e' distribuita sulle vertebre, cosi' la rotazione dei fianchi si vede;
//  - braccia e gambe: il gomito e il ginocchio si piegano sul proprio asse (cerniera);
//  - mano: orientamento del palmo (libero o appoggiato sull'arto afferrato), con parte della
//    pronazione assegnata all'avambraccio;
//  - dita: pose della libreria handposes.js; nelle prese le dita si chiudono finche' toccano l'arto.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { JOINT_BONES, FINGERS } from './bodymap.js';
import { LONG_FINGERS, CONTACT_STATES, handSpec, resolveHandPose } from './handposes.js';
import { resolveGrip, gripHandFrame, twoBoneIK } from './grip.js';
import { ARM_LIMITS, straightArmBend, wristAngles } from './arm.js';
import { handRestAxes } from './handaxes.js';

const DEG = Math.PI / 180;
const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
const FINGER_RADIUS = 0.008;
// Dove finisce il gi, come frazione dell'osso: la manica lungo l'avambraccio (gomito -> polso), il
// pantalone lungo la gamba (ginocchio -> caviglia). Sono scelte NOSTRE, non misure: servono a far leggere
// la stoffa a 2,16 cm per pixel, dove di un vestito vero si vedrebbe soltanto dove finisce.
const MANICA = 0.55;
const PANTALONE = 0.45;
// Quanto scende la pelle del collo sotto l'osso `neck_01`: il colletto di un gi sta alla base del collo,
// non sopra. Prima era 3,5 cm piu' in ALTO, e la gola restava coperta.
const COLLETTO = 0.03;
// Mezza larghezza della scollatura alla gola (m), che si chiude scendendo.
const SCOLLATURA = 0.075;
// Dove finisce la V, sotto la linea delle spalle (m). La spalla e' l'inizio del petto: ancorata li' la
// scollatura e' lunga 16 cm, mentre prima partiva dall'osso spine_02 ed erano 45, cioe' dalla pancia.
const SCOLLATURA_GIU = 0.06;
// Flessione massima delle dita lunghe (gradi): MCP, PIP, DIP.
const FINGER_MAX = [90, 105, 75];
const SPREAD_SLOT = { index: -1.5, middle: -0.5, ring: 0.5, pinky: 1.5 };

function ortho(v, axis) {
  return v.clone().addScaledVector(axis, -v.dot(axis));
}

/** Rotazione che porta la terna (aim, lat) di riposo sulla terna (aim, lat) bersaglio. */
function frameRotation(restAim, restLat, aim, lat) {
  const m = (a, l) => {
    const y = a.clone().normalize();
    let x = ortho(l, y);
    if (x.lengthSq() < 1e-12) x = ortho(new THREE.Vector3(1, 0, 0), y);
    if (x.lengthSq() < 1e-12) x = ortho(new THREE.Vector3(0, 0, 1), y);
    x.normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    return new THREE.Matrix4().makeBasis(x, y, z);
  };
  const mr = m(restAim, restLat);
  const mt = m(aim, lat);
  return new THREE.Quaternion().setFromRotationMatrix(mt.multiply(mr.transpose()));
}

function slerpDir(a, b, t) {
  const qa = new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
  return a.clone().normalize().applyQuaternion(new THREE.Quaternion().slerp(qa, t));
}

const smoothstep = (e0, e1, x) => {
  const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1);
  return t * t * (3 - 2 * t);
};

export class RiggedActor {
  /** Carica il modello e prepara l'attore. */
  static async load(url, options) {
    const gltf = await new GLTFLoader().loadAsync(url);
    return new RiggedActor(gltf, options);
  }

  constructor(gltf, { gi = 0xf1f2f6, skin = 0xe8b894, belt = 0x2a2a33, name = 'tori' } = {}) {
    this.name = name;
    this.group = new THREE.Group();
    this.model = gltf.scene;
    this.group.add(this.model);
    this.model.updateMatrixWorld(true);

    this.bones = {};
    this.model.traverse((o) => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isSkinnedMesh) {
        this.mesh = o;
        o.frustumCulled = false;
      }
    });
    for (const b of Object.values(this.bones)) {
      b.userData.restLocal = b.quaternion.clone();
      b.userData.restWorld = b.getWorldQuaternion(new THREE.Quaternion());
      b.userData.restHead = b.getWorldPosition(new THREE.Vector3());
    }
    this.rest = {};
    for (const [j, bone] of Object.entries(JOINT_BONES)) this.rest[j] = this.bones[bone].getWorldPosition(new THREE.Vector3());
    this.armLen = {};
    for (const k of ['l', 'r']) {
      this.armLen[k] = [this.rest[`${k}Elbow`].distanceTo(this.rest[`${k}Shoulder`]), this.rest[`${k}Wrist`].distanceTo(this.rest[`${k}Elbow`])];
    }
    this.pelvisParentInv = new THREE.Matrix4().copy(this.bones.pelvis.parent.matrixWorld).invert();
    // Riferimenti geometrici della posa di RIPOSO, presi una volta sola: `_colorize` puo' essere
    // richiamata a corpo gia' in posa (quando si cambia il colore del gi), e un osso letto in quel
    // momento darebbe un'altezza qualunque. E' gia' successo: la cintura e la scollatura finivano dove
    // capitava, e su un attore sparivano del tutto.
    this.riposo = {
      cinturaY: this.bones.spine_01.getWorldPosition(new THREE.Vector3()).y,
      petto: this.bones.spine_02.getWorldPosition(new THREE.Vector3()),
      // Da che parte guarda il corpo: dalla caviglia alla punta del piede, sul piano del tatami.
      avanti: this.rest.lToe.clone().sub(this.rest.lAnkle).setY(0).normalize(),
    };
    this.riposo.lato = new THREE.Vector3(0, 1, 0).cross(this.riposo.avanti).normalize();
    this.colori = { gi, skin, belt };
    this._colorize(this.colori);
    this._prepareHands();

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.38, 16),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.group.add(this.shadow);

    this.joints = null;
    this.handData = { l: null, r: null };
  }

  // ------------------------------------------------------------------ colori del gi
  /**
   * Cambia il colore del gi a corpo gia' caricato. I confini non si ricalcolano «a occhio»: si rifa'
   * la stessa classificazione di partenza, che costa un giro su 13 380 vertici e si vede subito. Serve
   * perche' chi guarda deve poter scegliere chi e' bianco e chi e' blu senza ricaricare la pagina — e
   * perche' i confini sono presi dalla posa di RIPOSO, che non cambia mai, quindi il risultato e'
   * identico a quello del caricamento.
   */
  setGi(colori) {
    this.colori = { ...this.colori, ...colori };
    this._colorize(this.colori);
  }

  /**
   * Colori per vertice dai pesi di skinning. Il gi non e' un vestito: e' la pelle dipinta, e quello che
   * si puo' far leggere e' soltanto DOVE finisce la stoffa e comincia la pelle. Alla risoluzione del
   * viewer (figura da 80 px su 1,729 m, cioe' 2,16 cm per pixel) e' anche tutto quello che si vedrebbe
   * di un vestito vero: una manica sta 3-6 cm fuori dall'avambraccio, cioe' da 1 a 3 pixel.
   *
   * Quattro confini, tre dei quali presi dalle ossa e non dai pesi:
   * - pelle su testa, mani, dita e piedi (li' il peso basta: sono ossa intere);
   * - manica a meta' avambraccio, misurata lungo gomito -> polso;
   * - pantalone sotto il ginocchio, misurato lungo ginocchio -> caviglia;
   * - scollatura: la V che i due lembi del giaccone lasciano aperta sul petto, color pelle, attaccata al
   *   collo scoperto. Il davanti si ricava dal rig (dalla caviglia alla punta del piede), non da un asse
   *   fissato a mano: un rig esportato girato la manderebbe sulla schiena senza dirlo.
   */
  _colorize({ gi, skin, belt }) {
    const geo = this.mesh.geometry;
    const pos = geo.attributes.position;
    const si = geo.attributes.skinIndex;
    const sw = geo.attributes.skinWeight;
    const names = this.mesh.skeleton.bones.map((b) => b.name);
    const cGi = new THREE.Color(gi);
    const cSkin = new THREE.Color(skin);
    const cBelt = new THREE.Color(belt);
    const colors = new Float32Array(pos.count * 3);
    const elbowY = { l: this.rest.lElbow, r: this.rest.rElbow };
    const wristY = { l: this.rest.lWrist, r: this.rest.rWrist };
    const kneeY = { l: this.rest.lKnee, r: this.rest.rKnee };
    const ankleY = { l: this.rest.lAnkle, r: this.rest.rAnkle };
    const beltY = this.riposo.cinturaY;
    const neckY = this.rest.neck.y;
    const avanti = this.riposo.avanti;
    const lato = this.riposo.lato;
    const petto = this.riposo.petto;
    // L'inizio del petto: la linea delle spalle, poco sotto. E' un punto del rig, non una frazione presa
    // a occhio fra bacino e collo.
    const pettoY = this.rest.lShoulder.y - SCOLLATURA_GIU;
    const d = new THREE.Vector3();
    const p = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      let best = 0;
      let bw = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) { bw = w; best = si.getComponent(i, k); }
      }
      const n = names[best];
      p.fromBufferAttribute(pos, i);
      let c = cGi;
      if (/^(head|hand_|thumb|index|middle|ring|pinky|foot_|ball_)/.test(n)) c = cSkin;
      else if (n === 'neck_01' && p.y > neckY - COLLETTO) c = cSkin;
      else if (n.startsWith('lowerarm_')) {        const s = n.endsWith('_l') ? 'l' : 'r';
        const e = elbowY[s];
        const w = wristY[s];
        const t = p.clone().sub(e).dot(w.clone().sub(e)) / w.clone().sub(e).lengthSq();
        if (t > MANICA) c = cSkin;
      } else if (n.startsWith('calf_')) {
        // Pantalone sotto il ginocchio: il polpaccio nudo e' il modo in cui si legge che sono pantaloni,
        // e sono quattro o cinque pixel, piu' di quanti ne darebbe la stoffa vera.
        const s = n.endsWith('_l') ? 'l' : 'r';
        const k = kneeY[s];
        const a = ankleY[s];
        const t = p.clone().sub(k).dot(a.clone().sub(k)) / a.clone().sub(k).lengthSq();
        if (t > PANTALONE) c = cSkin;
      } else if (Math.abs(p.y - (beltY + 0.0)) < 0.035) c = cBelt;
      else if (/^(spine_0[23]|clavicle_|neck_01)/.test(n) && p.y > pettoY && p.y < neckY) {
        // Scollatura: la V che i due lembi del giaccone lasciano aperta. Comincia al petto (l'osso
        // spine_02) e non alla cintura: scendendo fin la' sembrava un gi slacciato fino alla pancia.
        // `neck_01` e' nell'elenco perche' i vertici bassi del collo stanno dentro la V: lasciati fuori
        // restavano del colore del gi e facevano due macchie sulla gola.
        d.copy(p).sub(petto);
        const h = (p.y - pettoY) / Math.max(neckY - pettoY, 1e-6);
        if (d.dot(avanti) > 0.02 && Math.abs(d.dot(lato)) < SCOLLATURA * h) c = cSkin;
      }
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.mesh.material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  }

  // ------------------------------------------------------------------ mani: assi delle dita
  _prepareHands() {
    const wp = (n) => this.bones[n].getWorldPosition(new THREE.Vector3());
    this.hand = {};
    for (const s of ['l', 'r']) {
      const h = wp(`hand_${s}`);
      const m1 = wp(`middle_01_${s}`);
      // Assi di riposo: una sola definizione, condivisa con l'estrazione delle misure del corpo
      // (extract-bodies.mjs) e quindi con il modello del risolutore. Vedi handaxes.js.
      const { aim, palm: palmN } = handRestAxes(wp, s);
      const fingers = {};
      for (const f of FINGERS) {
        const segs = [1, 2, 3].map((k) => this.bones[`${f}_0${k}_${s}`]);
        const pts = segs.map((b) => b.getWorldPosition(new THREE.Vector3()));
        const dirs = [pts[1].clone().sub(pts[0]), pts[2].clone().sub(pts[1]), pts[2].clone().sub(pts[1])].map((d) => d.normalize());
        // Direzione di chiusura: verso il palmo; per il pollice verso il centro del palmo (opposizione).
        const towards = f === 'thumb'
          ? palmN.clone().multiplyScalar(0.6).add(ortho(m1.clone().sub(pts[0]), dirs[0]).normalize())
          : palmN.clone();
        const flex = dirs.map((d, k) => {
          const sDir = ortho(towards, d).normalize();
          const axisW = new THREE.Vector3().crossVectors(d, sDir).normalize();
          return axisW.applyQuaternion(segs[k].userData.restWorld.clone().invert());
        });
        // Divaricazione: rotazione attorno alla normale del palmo, verso il pollice per l'indice.
        const thumbBase = wp(`thumb_01_${s}`);
        const toThumb = ortho(thumbBase.clone().sub(m1), palmN).normalize();
        const q = palmN.clone();
        if (new THREE.Vector3().crossVectors(q, dirs[0]).dot(toThumb) < 0) q.negate();
        const spreadAxis = q.applyQuaternion(segs[0].userData.restWorld.clone().invert());
        // Abduzione del pollice: rotazione attorno all'asse della mano.
        const abdAxis = aim.clone().applyQuaternion(segs[0].userData.restWorld.clone().invert());
        if (s === 'r') abdAxis.negate();
        // Direzione dell'ultima falange nel suo riferimento locale: la punta segue la rotazione dell'ultima articolazione.
        const tipLocal = dirs[2].clone().applyQuaternion(segs[2].userData.restWorld.clone().invert());
        fingers[f] = { segs, flex, spreadAxis, abdAxis, tipLocal, tipLen: pts[1].distanceTo(pts[2]) * 0.85 };
      }
      this.hand[s] = { restAim: aim, restPalm: palmN, fingers };
    }
  }

  // ------------------------------------------------------------------ posa
  _setWorldRotation(bone, worldQ) {
    const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parentQ.invert().multiply(worldQ));
    bone.updateMatrixWorld(true);
  }

  _drive(name, restAim, restLat, aim, lat) {
    const bone = this.bones[name];
    const r = frameRotation(restAim, restLat, aim, lat);
    this._setWorldRotation(bone, r.multiply(bone.userData.restWorld));
    return bone;
  }

  static _armHinge(J, s, fallback) {
    const a1 = J[`${s}Elbow`].clone().sub(J[`${s}Shoulder`]);
    const a2 = J[`${s}Wrist`].clone().sub(J[`${s}Elbow`]);
    const c = new THREE.Vector3().crossVectors(a1, a2);
    const w = smoothstep(4 * DEG, 14 * DEG, a1.angleTo(a2));
    if (!fallback) return c.normalize();
    if (c.dot(fallback) < 0) c.negate();
    return fallback.clone().multiplyScalar(1 - w).add(c.normalize().multiplyScalar(w)).normalize();
  }

  static _legHinge(J, s) {
    const a1 = J[`${s}Knee`].clone().sub(J[`${s}Hip`]);
    const a2 = J[`${s}Ankle`].clone().sub(J[`${s}Knee`]);
    const foot = J[`${s}Toe`].clone().sub(J[`${s}Ankle`]);
    const fb = new THREE.Vector3().crossVectors(a1, foot.negate()).normalize();
    const c = new THREE.Vector3().crossVectors(a1, a2);
    const w = smoothstep(4 * DEG, 14 * DEG, a1.angleTo(a2));
    if (c.dot(fb) < 0) c.negate();
    return fb.multiplyScalar(1 - w).add(c.normalize().multiplyScalar(w)).normalize();
  }

  /**
   * Applica una posa { joints, hands }. `poses` = stato completo del frame
   * ({ <attore>: { joints } }), serve per le prese sull'arto dell'altro attore.
   */
  applyPose(pose, poses = null) {
    const J = {};
    for (const [k, v] of Object.entries(pose.joints)) J[k] = V(v);
    const R = this.rest;
    this.joints = J;

    // Bacino: posizione e orientamento.
    const pel = this.bones.pelvis;
    pel.position.copy(J.pelvis.clone().applyMatrix4(this.pelvisParentInv));
    const restHip = R.lHip.clone().sub(R.rHip);
    const restSh = R.lShoulder.clone().sub(R.rShoulder);
    const hipLat = J.lHip.clone().sub(J.rHip);
    const shLat = J.lShoulder.clone().sub(J.rShoulder);
    const restUp = R.spine.clone().sub(R.pelvis);
    const up = J.spine.clone().sub(J.pelvis);
    this._drive('pelvis', restUp, restHip, up, hipLat);
    this._drive('spine_01', restUp, slerpDir(restHip, restSh, 0.33), up, slerpDir(hipLat, shLat, 0.33));
    this._drive('spine_02', restUp, slerpDir(restHip, restSh, 0.66), up, slerpDir(hipLat, shLat, 0.66));
    const restChest = R.neck.clone().sub(R.spine);
    const chest = J.neck.clone().sub(J.spine);
    this._drive('spine_03', restChest, restSh, chest, shLat);
    const restNeck = R.head.clone().sub(R.neck);
    const neckDir = J.head.clone().sub(J.neck);
    this._drive('neck_01', restNeck, restSh, neckDir, shLat);
    this._drive('head', restNeck, restSh, neckDir, shLat);

    for (const s of ['l', 'r']) {
      // Clavicola: punta alla spalla.
      const clav = this.bones[`clavicle_${s}`];
      const clavHead = clav.getWorldPosition(new THREE.Vector3());
      const restClavHead = clav.userData.restHead;
      this._drive(`clavicle_${s}`, R[`${s}Shoulder`].clone().sub(restClavHead), restChest,
        J[`${s}Shoulder`].clone().sub(clavHead), chest);

      // Braccio. Si ricalcola il gomito dalla spalla effettiva del rig (che dopo clavicola e vertebre puo'
      // scostarsi di qualche cm dal giunto), cosi' il polso arriva esattamente dove l'ha messo il solutore
      // e la mano appoggia davvero sull'arto afferrato.
      const handT = this._handTarget(s, pose.hands?.[s], pose, poses);
      const S = this.bones[`upperarm_${s}`].getWorldPosition(new THREE.Vector3());
      const [l1, l2] = this.armLen[s];
      const Wt = J[`${s}Wrist`];
      const poleJ = J[`${s}Elbow`].clone().sub(J[`${s}Shoulder`]);
      // Portata con il gomito mai del tutto teso (come nel solutore, arm.js): il piano di flessione resta definito.
      const reach = Math.sqrt(l1 * l1 + l2 * l2 + 2 * l1 * l2 * Math.cos(ARM_LIMITS.elbowFlex[0] * DEG));
      const toW = Wt.clone().sub(S);
      const Wr = toW.length() > reach ? S.clone().addScaledVector(toW.normalize(), reach) : Wt.clone();
      const E = V(twoBoneIK(S.toArray(), Wr.toArray(), poleJ.toArray(), l1, l2));
      const ta1 = E.clone().sub(S);
      const ta2 = Wr.clone().sub(E);
      // Cerniera del gomito: dalla piega del braccio (sempre definita). Solo per pose degeneri
      // (braccio teso in ingresso) si usa il piano con il twist dell'omero nei limiti (arm.js).
      let hinge = new THREE.Vector3().crossVectors(ta1, ta2);
      if (ta1.angleTo(ta2) < 3 * DEG) {
        const Jarr = { ...pose.joints, [`${s}Shoulder`]: S.toArray(), [`${s}Elbow`]: E.toArray() };
        hinge = new THREE.Vector3().crossVectors(ta1, V(straightArmBend(Jarr, s, handT?.palm ?? null)));
      }
      hinge.normalize();
      const restH = RiggedActor._armHinge(R, s, null);
      const ra1 = R[`${s}Elbow`].clone().sub(R[`${s}Shoulder`]);
      this._drive(`upperarm_${s}`, ra1, restH, ta1, hinge);
      const ra2 = R[`${s}Wrist`].clone().sub(R[`${s}Elbow`]);
      const fore = this._drive(`lowerarm_${s}`, ra2, restH, ta2, hinge);
      this._poseHand(s, pose.hands?.[s], handT, fore, ta2, hinge);

      // Gamba: cerniera del ginocchio.
      const restK = RiggedActor._legHinge(R, s);
      const knee = RiggedActor._legHinge(J, s);
      this._drive(`thigh_${s}`, R[`${s}Knee`].clone().sub(R[`${s}Hip`]), restK, J[`${s}Knee`].clone().sub(J[`${s}Hip`]), knee);
      this._drive(`calf_${s}`, R[`${s}Ankle`].clone().sub(R[`${s}Knee`]), restK, J[`${s}Ankle`].clone().sub(J[`${s}Knee`]), knee);
      this._drive(`foot_${s}`, R[`${s}Toe`].clone().sub(R[`${s}Ankle`]), restK, J[`${s}Toe`].clone().sub(J[`${s}Ankle`]), knee);
    }
    this.model.updateMatrixWorld(true);
    this.shadow.position.set(J.pelvis.x, 0.006, J.pelvis.z);
  }

  // ------------------------------------------------------------------ mano e dita
  /**
   * Orientamento richiesto della mano: in presa quello scelto dal solutore (gripHandFrame),
   * altrimenti solo il palmo indicato nella posa (o null).
   */
  _handTarget(s, rawSpec, pose, poses) {
    const spec = handSpec(rawSpec);
    // Presa che sta iniziando o finendo: orientamento mescolato tra mano libera e presa (vedi player.js).
    if (spec.blend !== undefined && spec.blend < 1 && spec.frame) {
      const from = handSpec(spec.from);
      return { grip: null, blend: spec.blend, gripAim: V(spec.frame.aim), gripPalm: V(spec.frame.palm), palm: from.palm ?? null, from };
    }
    if (CONTACT_STATES.has(spec.state) && spec.grip && poses) {
      const grip = resolveGrip(spec.grip, poses);
      if (grip && spec.frame?.side) {
        // Orientamento gia' calcolato dal player (interpolazione tra keyframe).
        return { grip, aim: V(spec.frame.aim), palm: spec.frame.palm, side: V(spec.frame.side) };
      }
      if (grip && spec.frame?.aim && spec.frame?.palm && spec.frame?.side === undefined) {
        // Orientamento risolto senza il versore `side`: il player lo ricava dalla geometria della presa
        // (vedi player.js), quindi qui non dovrebbe capitare. Se capita, le dita non avrebbero su cosa
        // appoggiarsi: meglio ricostruire tutto il frame che orientare la mano e lasciare le dita a vuoto.
        const fr = gripHandFrame(pose.joints, s, grip, this.name, spec.grip.side ?? null);
        return { grip, aim: V(fr.aim), palm: fr.palm, side: V(fr.side) };
      }
      if (grip) {
        const fr = gripHandFrame(pose.joints, s, grip, this.name, spec.grip.side ?? null);
        return { grip, aim: V(fr.aim), palm: fr.palm, side: V(fr.side) };
      }
    }
    return spec.frame?.aim && spec.frame?.palm
      // Orientamento risolto per una mano che non afferra niente (vedi player.js): va usato tale e quale,
      // altrimenti _poseHand lo ricostruisce mettendo la mano in linea con l'avambraccio e perde la
      // flessione e la deviazione del polso che il risolutore ha scelto.
      ? { grip: null, aim: V(spec.frame.aim), palm: spec.frame.palm }
      : (spec.palm ? { grip: null, aim: null, palm: spec.palm } : null);
  }

  _poseHand(s, rawSpec, handT, foreBone, foreDir, hinge) {
    const spec = handSpec(rawSpec);
    const H = this.hand[s];
    const handBone = this.bones[`hand_${s}`];
    const f = foreDir.clone().normalize();
    const grip = handT?.grip ?? null;
    let aim;
    let palm;
    if (grip) {
      aim = handT.aim.clone();
      palm = V(handT.palm);
    } else if (handT?.aim && handT.blend === undefined) {
      // Mano libera con orientamento RISOLTO: aim e palmo arrivano gia' calcolati, con la flessione e la
      // deviazione del polso dentro i loro limiti. Ricostruirli qui (ramo sotto) li butterebbe via.
      aim = handT.aim.clone().normalize();
      palm = V(handT.palm);
    } else {
      aim = f.clone();
      // Palmo: indicato nella posa, altrimenti quello "trasportato" dall'avambraccio (mano rilassata).
      const qFore = foreBone.getWorldQuaternion(new THREE.Quaternion()).multiply(foreBone.userData.restWorld.clone().invert());
      const carried = H.restPalm.clone().applyQuaternion(qFore);
      const freePalm = handT?.from?.palm ?? spec.palm;
      // Palmo richiesto (grezzo, prima di proiettarlo sul piano della mano).
      let raw = freePalm ? V(freePalm).normalize() : carried.clone();
      if (spec.mix) {
        // Tra due keyframe con mani libere diverse: palmo mescolato (null = quello portato dall'avambraccio).
        const pa = spec.mix.from.palm ? V(spec.mix.from.palm).normalize() : carried.clone();
        const pb = spec.mix.to.palm ? V(spec.mix.to.palm).normalize() : carried.clone();
        raw = pa.multiplyScalar(1 - spec.mix.w).addScaledVector(pb, spec.mix.w).normalize();
      }
      palm = ortho(raw.clone(), aim).normalize();
      // Palmo richiesto quasi parallelo all'avambraccio (es. "palmo in giu'" con il braccio verticale):
      // la richiesta non definisce la rotazione e la mano girerebbe su se stessa; vale quella portata
      // dall'avambraccio, come in una mano rilassata. Misurato sulla richiesta grezza, uguale in ogni caso.
      const par = Math.abs(raw.dot(aim));
      if (par > 0.7) palm = slerpDir(palm, ortho(carried.clone(), aim).normalize(), smoothstep(0.7, 0.95, par));
      if (handT?.blend !== undefined) {
        // Avvicinamento/rilascio: la mano ruota con continuita' verso l'orientamento della presa.
        const w = handT.blend;
        palm = slerpDir(ortho(palm, aim).normalize(), handT.gripPalm, w);
        aim = slerpDir(aim, handT.gripAim, w);
      }
    }
    palm = ortho(palm, aim).normalize();

    // Pronazione/supinazione: meta' all'avambraccio (attorno al proprio asse), meta' alla mano.
    const qFore = foreBone.getWorldQuaternion(new THREE.Quaternion()).multiply(foreBone.userData.restWorld.clone().invert());
    const carried = ortho(H.restPalm.clone().applyQuaternion(qFore), f).normalize();
    let wanted = ortho(palm, f).normalize();
    // Palmo richiesto quasi parallelo all'avambraccio (polso molto flesso): la rotazione dell'avambraccio
    // non e' definita e girerebbe di colpo; si tiene quella che l'avambraccio ha gia'.
    const parF = Math.abs(palm.clone().normalize().dot(f));
    if (parF > 0.75) wanted = slerpDir(wanted, carried, smoothstep(0.75, 0.95, parF));
    if (carried.lengthSq() > 0.5 && wanted.lengthSq() > 0.5) {
      // Prono-supinazione richiesta, misurata nel suo intervallo anatomico (continua finche' la mano si
      // muove con continuita'); l'avambraccio ne prende meta': il suo "palmo" va ruotato dalla supinazione
      // (riferimento della cerniera del gomito) di meta' angolo. Si ruota l'osso da dove e' a li'.
      const anat = (p) => ((((p - 90 + 180) % 360) + 360) % 360) - 180 + 90; // in [-90, 270)
      const h = hinge.toArray();
      // Isteresi: tra le rappresentazioni equivalenti (p, p +- 360) quella piu' vicina al fotogramma
      // precedente; poi entro i limiti anatomici (la mano si ferma al limite invece di ribaltarsi).
      let pw = anat(wristAngles(f.toArray(), h, f.toArray(), wanted.toArray(), s).pronation);
      const prev = this._prevPron?.[s];
      if (prev !== undefined) {
        for (const c of [pw - 360, pw + 360]) if (Math.abs(c - prev) < Math.abs(pw - prev)) pw = c;
      }
      (this._prevPron ??= {})[s] = pw; // valore richiesto (non limitato): l'isteresi segue la richiesta
      pw = Math.min(Math.max(pw, ARM_LIMITS.pronation[0]), ARM_LIMITS.pronation[1]);
      const sup = new THREE.Vector3().crossVectors(hinge, f).normalize();
      const half = ((s === 'r' ? -pw : pw) / 2) * DEG;
      const target = sup.clone().applyAxisAngle(f, half);
      const ang2 = Math.atan2(new THREE.Vector3().crossVectors(carried, target).dot(f), carried.dot(target));
      const twist = new THREE.Quaternion().setFromAxisAngle(f, ang2);
      this._setWorldRotation(foreBone, twist.multiply(foreBone.getWorldQuaternion(new THREE.Quaternion())));
    }
    this._drive(`hand_${s}`, H.restAim, H.restPalm, aim, palm);

    // Dita. Durante avvicinamento/rilascio si passa con continuita' dalla posa libera a quella della presa.
    let hp = resolveHandPose(spec);
    if (spec.mix && !grip) {
      const a = resolveHandPose(spec.mix.from);
      const b = resolveHandPose(spec.mix.to);
      const w = spec.mix.w;
      const mix = (x, y) => (Array.isArray(x) ? x.map((v, k) => v + ((y[k] ?? 0) - v) * w) : x + (y - x) * w);
      hp = { ...b, wrap: false };
      for (const k of ['index', 'middle', 'ring', 'pinky', 'thumb', 'spread']) hp[k] = mix(a[k] ?? 0, b[k] ?? 0);
    }
    if (handT?.blend !== undefined) {
      const a = resolveHandPose(handT.from);
      const w = handT.blend * 0.8;
      const mix = (x, y) => (Array.isArray(x) ? x.map((v, k) => v + ((y[k] ?? 0) - v) * w) : x + (y - x) * w);
      hp = { ...a, wrap: false };
      for (const k of ['index', 'middle', 'ring', 'pinky', 'thumb', 'spread']) hp[k] = mix(a[k] ?? 0, resolveHandPose(spec)[k] ?? 0);
    }
    const setFinger = (name, angles, scale = 1) => {
      const F = H.fingers[name];
      F.segs.forEach((b, k) => {
        const q = b.userData.restLocal.clone();
        if (name === 'thumb') {
          if (k === 0) {
            q.multiply(new THREE.Quaternion().setFromAxisAngle(F.abdAxis, (angles[0] ?? 0) * DEG * scale));
            q.multiply(new THREE.Quaternion().setFromAxisAngle(F.flex[0], (angles[1] ?? 0) * DEG * scale));
          } else {
            q.multiply(new THREE.Quaternion().setFromAxisAngle(F.flex[k], (angles[k + 1] ?? 0) * DEG * scale));
          }
        } else {
          if (k === 0) q.multiply(new THREE.Quaternion().setFromAxisAngle(F.spreadAxis, (hp.spread ?? 0) * SPREAD_SLOT[name] * DEG));
          q.multiply(new THREE.Quaternion().setFromAxisAngle(F.flex[k], (angles[k] ?? 0) * DEG * scale));
        }
        b.quaternion.copy(q);
      });
      F.segs[0].updateMatrixWorld(true);
    };
    /** Distanza minima dall'arto dei punti del dito, sui segmenti from..to (0..2 = tutto il dito). */
    const tipClearance = (name, from = 0, to = 2) => {
      const F = H.fingers[name];
      const pts = F.segs.map((b) => b.getWorldPosition(new THREE.Vector3()));
      const tip = this.fingerTip(s, name);
      const chain = [pts[0], pts[1], pts[2], tip];
      const c = V(grip.center);
      const ax = V(grip.axis);
      let m = Infinity;
      for (let k = from; k <= to; k++) {
        for (const u of [0.5, 1]) {
          const p = chain[k].clone().lerp(chain[k + 1], u);
          m = Math.min(m, ortho(p.clone().sub(c), ax).length() - grip.radius - FINGER_RADIUS);
        }
      }
      return m;
    };
    for (const name of FINGERS) {
      const angles = hp[name];
      if (!grip || !hp.wrap) {
        setFinger(name, angles);
        continue;
      }
      if (name === 'thumb') continue; // risolto a parte (_solveThumb)
      const cur = this._solveFinger(s, name, grip, handT.side, angles, setFinger, tipClearance);
      (this.fingerAngles ??= {})[name] = cur.slice();
    }
    void LONG_FINGERS;
    if (grip && hp.wrap) this._solveThumb(H, grip, handT.side, hp.thumb, setFinger);
    const palmCenter = handBone.getWorldPosition(new THREE.Vector3()).addScaledVector(aim, 0.05).addScaledVector(palm, 0.015);
    this.handData[s] = { state: spec.state, palmCenter, grip };
  }

  /** Punta di un dito (mondo), seguendo la rotazione dell'ultima falange. */
  fingerTip(side, name) {
    const F = this.hand[side].fingers[name];
    const p2 = F.segs[2].getWorldPosition(new THREE.Vector3());
    return p2.add(F.tipLocal.clone().applyQuaternion(F.segs[2].getWorldQuaternion(new THREE.Quaternion())).multiplyScalar(F.tipLen));
  }

  /**
   * Dito lungo in una presa avvolgente: MCP, PIP e DIP insieme (come si chiude davvero un dito),
   * entro i limiti articolari e con l'accoppiamento DIP ~ 2/3 PIP; il dito avvolge l'arto il piu'
   * possibile senza entrarci. `max` = preset (flessione massima richiesta).
   */
  _solveFinger(side, name, grip, sideV, max, setFinger, clearance) {
    const c = V(grip.center);
    const ax = V(grip.axis);
    const sv = sideV.clone();
    const tv = new THREE.Vector3().crossVectors(ax, sv);
    const angOf = (p) => {
      const r = ortho(p.clone().sub(c), ax);
      return Math.atan2(r.dot(tv), r.dot(sv)) / DEG;
    };
    const F = this.hand[side].fingers[name];
    // Verso dell'avvolgimento: dove va la punta chiudendo un poco il dito.
    setFinger(name, [30, 30, 20]);
    const dir = Math.sign(angOf(this.fingerTip(side, name)) - angOf(F.segs[0].getWorldPosition(new THREE.Vector3()))) || -1;
    const lim = max.map((v, k) => Math.min(v, FINGER_MAX[k]));
    const unwrap = (ang) => (Math.sign(ang) === -dir && Math.abs(ang) > 90 ? dir * (360 - Math.abs(ang)) : ang);
    const cost = (a) => {
      setFinger(name, a);
      const cl = clearance(name);
      let k = cl < 0 ? (cl * 1000) ** 2 * 10 : 0;
      k += ((unwrap(angOf(this.fingerTip(side, name))) - dir * 220) / 40) ** 2; // avvolgere
      k += ((a[2] - a[1] * 0.67) / 20) ** 2 * 0.5; // DIP accoppiata alla PIP
      return k;
    };
    let a = null;
    let best = Infinity;
    for (const seed of [[0, 0, 0], [45, 45, 30], [70, 60, 40], [30, 90, 60], lim]) {
      const sa = seed.map((v, k) => Math.min(Math.max(v, 0), lim[k]));
      const cs = cost(sa);
      if (cs < best) { best = cs; a = sa; }
    }
    for (const step of [16, 8, 4, 2]) {
      let improved = true;
      for (let it = 0; it < 4 && improved; it++) {
        improved = false;
        for (let i = 0; i < 3; i++) {
          for (const d of [-step, step]) {
            const b = a.slice();
            b[i] = Math.min(Math.max(b[i] + d, 0), lim[i]);
            const cb = cost(b);
            if (cb < best) { best = cb; a = b; improved = true; }
          }
        }
      }
    }
    setFinger(name, a);
    return a;
  }

  /**
   * Pollice in una presa avvolgente: cerca i 4 angoli (abduzione, opposizione, mcp, ip) entro i limiti
   * perche' il pollice non entri nell'arto e lo avvolga dal lato opposto alle dita, fino a chiudersi
   * contro di esse (il "blocco" pollice-mignolo/anulare della presa sulla tsuka).
   */
  _solveThumb(H, grip, sideV, start, setFinger) {
    const c = V(grip.center);
    const ax = V(grip.axis);
    const s = sideV.clone(); // dal centro dell'arto verso il palmo
    const t = new THREE.Vector3().crossVectors(ax, s);
    const side = this.hand.l === H ? 'l' : 'r';
    const angOf = (p) => {
      const rel = p.clone().sub(c);
      const r = ortho(rel, ax);
      return { ang: Math.atan2(r.dot(t), r.dot(s)) / DEG, clear: r.length() - grip.radius - FINGER_RADIUS * 1.2 };
    };
    // Verso in cui avvolgono le dita (segno dell'angolo della punta del medio): il pollice va dall'altra parte.
    const dir = Math.sign(angOf(this.fingerTip(side, 'middle')).ang) || -1;
    const goal = -dir * 150;
    const alongOf = (p) => p.clone().sub(c).dot(ax);
    const closeAt = (alongOf(this.fingerTip(side, 'index')) + alongOf(this.fingerTip(side, 'middle'))) / 2;
    const F = H.fingers.thumb;
    const pts = () => {
      const p = F.segs.map((b) => b.getWorldPosition(new THREE.Vector3()));
      const tip = this.fingerTip(side, 'thumb');
      return [p[1], p[1].clone().lerp(p[2], 0.5), p[2], p[2].clone().lerp(tip, 0.5), tip];
    };
    const RANGE = [[-30, 60], [-60, 40], [-10, 60], [-10, 80]];
    // Punti delle dita lunghe (gia' chiuse) da non attraversare.
    const fingerPts = [];
    for (const f of LONG_FINGERS) {
      const fp = H.fingers[f].segs.map((b) => b.getWorldPosition(new THREE.Vector3()));
      const chain = [fp[0], fp[1], fp[2], this.fingerTip(side, f)];
      for (let k = 0; k < 3; k++) for (const u of [0, 0.5]) fingerPts.push(chain[k].clone().lerp(chain[k + 1], u));
      fingerPts.push(chain[3]);
    }
    const cost = (a) => {
      setFinger('thumb', a);
      let k = 0;
      for (const p of pts()) {
        const m = angOf(p);
        if (m.clear < 0) k += (m.clear * 1000) ** 2 * 10; // dentro l'arto
      }
      // Il pollice resta fuori dalle altre dita (passa sopra, non attraverso).
      for (const p of pts().slice(2)) {
        for (const q of fingerPts) {
          const d = p.distanceTo(q) - FINGER_RADIUS * 2;
          if (d < 0) k += (d * 1000) ** 2 * 4;
        }
      }
      const tip = angOf(this.fingerTip(side, 'thumb'));
      // L'angolo va misurato nel verso del pollice: oltre la meta' si "riavvolge".
      let ang = tip.ang;
      if (Math.sign(ang) === dir && Math.abs(ang) > 90) ang = -dir * (360 - Math.abs(ang));
      k += ((ang - goal) / 25) ** 2;
      k += (Math.max(tip.clear, 0) * 100) ** 2 * 0.5; // punta appoggiata
      // Il pollice chiude contro indice e medio, non scivola lungo l'arto.
      k += ((alongOf(this.fingerTip(side, 'thumb')) - closeAt) * 100 / 1.5) ** 2;
      k += a.reduce((acc, v, i) => acc + ((v - start[i]) / 60) ** 2, 0) * 0.2;
      return k;
    };
    // Piu' punti di partenza (preset, pollice a riposo, pollice abdotto sopra l'arto): evita i minimi locali
    // in cui il pollice "scappa" dentro il palmo.
    const clampA = (v) => v.slice(0, 4).map((x, i) => Math.min(Math.max(x ?? 0, RANGE[i][0]), RANGE[i][1]));
    let a = null;
    let best = Infinity;
    for (const seed of [start, [0, 0, 0, 0], [30, 0, 10, 20], [45, -20, 20, 30], [20, 20, 30, 40]]) {
      const sa = clampA(seed);
      const cs = cost(sa);
      if (cs < best) { best = cs; a = sa; }
    }
    for (const step of [16, 8, 4, 2]) {
      let improved = true;
      for (let it = 0; it < 4 && improved; it++) {
        improved = false;
        for (let i = 0; i < 4; i++) {
          for (const d of [-step, step]) {
            const b = a.slice();
            b[i] = Math.min(Math.max(b[i] + d, RANGE[i][0]), RANGE[i][1]);
            const cb = cost(b);
            if (cb < best) { best = cb; a = b; improved = true; }
          }
        }
      }
    }
    setFinger('thumb', a);
    this.thumbAngles = a;
  }

  /** Posizione mondo di un giunto (dopo l'ultimo applyPose). */
  jointPosition(name) {
    return this.joints?.[name]?.clone() ?? null;
  }

  /** Centro del palmo (dopo l'ultimo applyPose). */
  handPosition(side) {
    return this.handData[side]?.palmCenter?.clone() ?? null;
  }
}

/** Linee che evidenziano i contatti tra giunti di attori diversi. */
export class ContactLines {
  constructor(actors) {
    this.actors = actors;
    this.group = new THREE.Group();
    this.mat = new THREE.LineBasicMaterial({ color: 0xffd23f, depthTest: false });
  }

  setVisible(v) {
    this.group.visible = v;
  }

  set(contacts = []) {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      child.geometry.dispose();
    }
    for (const c of contacts) {
      const a = this.actors[c.from.actor]?.jointPosition(c.from.joint);
      const b = this.actors[c.to.actor]?.jointPosition(c.to.joint);
      if (!a || !b) continue;
      this.group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), this.mat));
    }
  }
}
