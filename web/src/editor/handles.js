// Maniglie nella scena: una pallina per ogni bersaglio della spec (bacino, piedi, polsi, versi di
// gomito e palmo), selezionabile con un clic e trascinabile con il gizmo di Three.
// Le palline si vedono anche attraverso i corpi (depthTest spento): un bersaglio dentro il busto, se
// non si vede, non si puo' correggere.

import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';

const R = 0.022; // raggio della pallina (m)

export class Handles {
  /** `onMove` durante il trascinamento, `onCommit` quando si lascia: solo allora si ricompila. */
  constructor(stage, { onSelect, onMove, onCommit }) {
    this.stage = stage;
    this.onSelect = onSelect;
    this.onMove = onMove;
    this.onCommit = onCommit;
    this.group = new THREE.Group();
    this.group.renderOrder = 10;
    stage.add(this.group);
    this.items = new Map(); // id -> { mesh, line, desc }
    this.selected = null;

    this.control = new TransformControls(stage.camera, stage.renderer.domElement);
    this.control.setMode('translate');
    this.control.setSize(0.7);
    this.control.setSpace('world');
    stage.add(this.control.getHelper());
    this.control.addEventListener('dragging-changed', (e) => {
      stage.controls.enabled = !e.value;
      if (!e.value && this.selected) this.onCommit(this.selected, this._posOf(this.selected));
    });
    this.control.addEventListener('objectChange', () => {
      if (!this.selected) return;
      this._updateLine(this.selected);
      this.onMove(this.selected, this._posOf(this.selected));
    });

    this.raycaster = new THREE.Raycaster();
    this.raycaster.params.Line.threshold = 0.01;
    this._onPointerDown = (ev) => this._pick(ev);
    stage.renderer.domElement.addEventListener('pointerdown', this._onPointerDown);
  }

  _posOf(id) {
    const p = this.items.get(id).mesh.position;
    return [p.x, p.y, p.z];
  }

  _pick(ev) {
    if (this.control.dragging || this.control.axis) return; // il gizmo ha la precedenza
    const rect = this.stage.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((ev.clientX - rect.left) / rect.width) * 2 - 1,
      -((ev.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.stage.camera);
    const meshes = [...this.items.values()].map((i) => i.mesh);
    const hit = this.raycaster.intersectObjects(meshes, false)[0];
    if (hit) {
      this.select(hit.object.userData.id);
      this.onSelect(hit.object.userData.id);
    }
  }

  /** Rifa le maniglie dai descrittori (fields.js: handlesFor). Mantiene la selezione se esiste ancora. */
  set(descs) {
    const keep = this.selected;
    this.clear();
    for (const d of descs) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(R, 12, 8),
        new THREE.MeshBasicMaterial({ color: d.color ?? 0xffffff, depthTest: false, transparent: true, opacity: 0.85 }),
      );
      mesh.position.set(...d.pos);
      mesh.renderOrder = 11;
      mesh.userData.id = d.id;
      this.group.add(mesh);
      let line = null;
      if (d.anchor) {
        // Direzione: un filo dall'ancora (spalla, polso) alla pallina, per leggere il verso a colpo d'occhio.
        line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...d.anchor), mesh.position.clone()]),
          new THREE.LineBasicMaterial({ color: d.color ?? 0xffffff, depthTest: false, transparent: true, opacity: 0.7 }),
        );
        line.renderOrder = 11;
        this.group.add(line);
      }
      this.items.set(d.id, { mesh, line, desc: d });
    }
    if (keep && this.items.has(keep)) this.select(keep);
    else this.selected = null;
  }

  select(id) {
    this.selected = id ?? null;
    for (const [key, it] of this.items) {
      it.mesh.material.opacity = key === id ? 1 : 0.55;
      it.mesh.scale.setScalar(key === id ? 1.35 : 1);
    }
    if (id && this.items.has(id)) this.control.attach(this.items.get(id).mesh);
    else this.control.detach();
  }

  _updateLine(id) {
    const it = this.items.get(id);
    if (!it?.line) return;
    const pos = it.line.geometry.attributes.position;
    pos.setXYZ(1, it.mesh.position.x, it.mesh.position.y, it.mesh.position.z);
    pos.needsUpdate = true;
  }

  /** Scrittura del descrittore della maniglia selezionata (la stessa che fa il trascinamento). */
  writeOf(id) { return this.items.get(id)?.desc.write ?? null; }
  descOf(id) { return this.items.get(id)?.desc ?? null; }

  setVisible(on) {
    this.group.visible = on;
    this.control.getHelper().visible = on;
    this.control.enabled = on;
  }

  clear() {
    this.control.detach();
    for (const { mesh, line } of this.items.values()) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.group.remove(mesh);
      if (line) { line.geometry.dispose(); line.material.dispose(); this.group.remove(line); }
    }
    this.items.clear();
  }

  dispose() {
    this.clear();
    this.stage.renderer.domElement.removeEventListener('pointerdown', this._onPointerDown);
    this.control.detach();
    this.control.dispose();
    this.stage.scene.remove(this.control.getHelper());
    this.stage.scene.remove(this.group);
  }
}
