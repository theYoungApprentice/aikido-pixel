import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

/**
 * Palcoscenico: scena, tatami, luci, camera ortografica orbitante e loop di rendering.
 * Il rendering passa da `renderFn`, sostituibile (Task 3: pass pixelart).
 */
export class Stage {
  constructor(container, { viewHeight = 3.2 } = {}) {
    this.container = container;
    this.viewHeight = viewHeight; // metri visibili in verticale
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x14161c);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 50);
    this.camera.position.set(2.6, 2.0, 3.6);
    this.target = new THREE.Vector3(0, 0.95, 0);
    this.camera.lookAt(this.target);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.target);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.02;
    this.controls.minZoom = 0.5;
    this.controls.maxZoom = 8;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);

    // Tatami: 4x4 m con griglia da 1 m.
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 4),
      new THREE.MeshStandardMaterial({ color: 0x8a9a5b, roughness: 1 }),
    );
    floor.rotation.x = -Math.PI / 2;
    this.scene.add(floor);
    const grid = new THREE.GridHelper(4, 4, 0x3d4a22, 0x5d6b3a);
    grid.position.y = 0.002;
    this.scene.add(grid);

    this.layoutHook = null;
    this.frameCallbacks = [];
    this.renderFn = () => this.renderer.render(this.scene, this.camera);
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    // La scena non cambia misura solo con la finestra: il pannello dell'editor la restringe, e le righe
    // dei comandi, andando a capo, la accorciano. Three scrive la misura nello stile del canvas, quindi
    // senza seguire il contenitore il canvas resta grande quanto prima e copre quello che ha sotto.
    if (typeof ResizeObserver !== 'undefined') {
      this._observer = new ResizeObserver(() => this.resize());
      this._observer.observe(container);
    }
    this.resize();
  }

  add(obj) { this.scene.add(obj); }
  onFrame(cb) { this.frameCallbacks.push(cb); }

  /** Sposta camera e target insieme, per seguire un punto mantenendo angolo e distanza. */
  followTarget(point) {
    const delta = point.clone().sub(this.controls.target);
    this.camera.position.add(delta);
    this.controls.target.copy(point);
  }

  /** Vista 3/4 consigliata per l'animazione corrente (posizione camera), null = standard. */
  setDefaultView(pos) {
    this.defaultView = pos;
  }

  /** Viste predefinite della camera (sempre rivolta verso il centro del tatami). */
  setView(name) {
    const d = 5;
    const views = {
      iso: this.defaultView ?? [2.6, 2.0, 3.6],
      front: [0, 1.4, d],
      side: [d, 1.4, 0],
      top: [0.01, d, 0.01],
    };
    const p = views[name] ?? views.iso;
    this.camera.position.set(...p);
    this.controls.target.copy(this.target);
    this.camera.zoom = 1;
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    if (this.layoutHook) {
      // Il pass pixelart gestisce da solo dimensioni, frustum e scala intera.
      this.layoutHook(w * this.renderer.getPixelRatio(), h * this.renderer.getPixelRatio());
      return;
    }
    const aspect = w / h;
    this.camera.left = (-this.viewHeight * aspect) / 2;
    this.camera.right = (this.viewHeight * aspect) / 2;
    this.camera.top = this.viewHeight / 2;
    this.camera.bottom = -this.viewHeight / 2;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  start() {
    let last = performance.now();
    const loop = (now) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      this.controls.update();
      for (const cb of this.frameCallbacks) cb(dt);
      this.renderFn();
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
  }

  stop() { cancelAnimationFrame(this._raf); }}
