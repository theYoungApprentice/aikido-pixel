import * as THREE from 'three';
import { PALETTE, PALETTE_RGB } from './palette.js';

// Altezza della figura di riposo (m): serve a convertire "pixel per figura" in metri per pixel.
export const FIGURE_HEIGHT_M = 1.7;
export const RESOLUTIONS = [64, 80, 96];

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
precision highp float;
#define N ${PALETTE_RGB.length}
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 texel;
uniform float near;
uniform float far;
uniform float edgeThreshold;
uniform vec3 palette[N];
uniform vec3 outlineColor;
varying vec2 vUv;

float linDepth(vec2 uv) {
  return near + texture2D(tDepth, uv).x * (far - near);
}

vec3 nearest(vec3 c) {
  vec3 best = palette[0];
  float bestD = 1e9;
  for (int i = 0; i < N; i++) {
    vec3 d = c - palette[i];
    float dist = 0.3 * d.r * d.r + 0.59 * d.g * d.g + 0.11 * d.b * d.b;
    if (dist < bestD) { bestD = dist; best = palette[i]; }
  }
  return best;
}

void main() {
  float d = linDepth(vUv);
  // Contorno: un pixel e' bordo se i vicini (su un asse) sono mediamente piu' vicini
  // alla camera di lui. Usa la derivata seconda, che per un piano (tatami) vale 0
  // qualunque sia l'inclinazione della camera.
  float sx = linDepth(vUv + vec2(texel.x, 0.0)) + linDepth(vUv - vec2(texel.x, 0.0)) - 2.0 * d;
  float sy = linDepth(vUv + vec2(0.0, texel.y)) + linDepth(vUv - vec2(0.0, texel.y)) - 2.0 * d;
  bool edge = (sx < -edgeThreshold) || (sy < -edgeThreshold);
  vec3 lin = texture2D(tColor, vUv).rgb;
  vec3 srgb = pow(max(lin, vec3(0.0)), vec3(1.0 / 2.2));
  gl_FragColor = vec4(edge ? outlineColor : nearest(srgb), 1.0);
}`;

/**
 * Pass pixelart: renderizza la scena a bassa risoluzione, impone la palette fissa,
 * aggiunge il contorno (da differenze di profondita') e fa l'upscale nearest-neighbor
 * con scala intera, centrato nel canvas.
 */
export class PixelPass {
  constructor(stage, { figurePx = 80 } = {}) {
    this.stage = stage;
    this.figurePx = figurePx;
    this.enabled = false;

    const { renderer, camera } = stage;
    this.rt = new THREE.WebGLRenderTarget(8, 8, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthTexture: new THREE.DepthTexture(8, 8),
      samples: 0,
    });
    this.rt.texture.generateMipmaps = false;

    const rgb = (arr) => new THREE.Vector3(arr[0] / 255, arr[1] / 255, arr[2] / 255);
    const hexRgb = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      return rgb([(n >> 16) & 255, (n >> 8) & 255, n & 255]);
    };
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tColor: { value: this.rt.texture },
        tDepth: { value: this.rt.depthTexture },
        texel: { value: new THREE.Vector2(1, 1) },
        near: { value: camera.near },
        far: { value: camera.far },
        edgeThreshold: { value: 0.06 },
        palette: { value: PALETTE_RGB.map(rgb) },
        outlineColor: { value: hexRgb(PALETTE.outline) },
      },
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quad);
    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    this.size = { rtW: 8, rtH: 8, scale: 1, offX: 0, offY: 0 };
    this._savedPixelRatio = renderer.getPixelRatio();
    this._savedBackground = stage.scene.background;
    this._bgColor = new THREE.Color(PALETTE.background);
  }

  enable() {
    if (this.enabled) return;
    this.enabled = true;
    const { renderer, scene, container } = this.stage;
    this._savedPixelRatio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.domElement.style.imageRendering = 'pixelated';
    this._savedBackground = scene.background;
    scene.background = this._bgColor;
    this.stage.layoutHook = (w, h) => this.layout(w, h);
    this.stage.renderFn = () => this.render();
    this.stage.resize();
    void container;
  }

  disable() {
    if (!this.enabled) return;
    this.enabled = false;
    const { renderer, scene, camera } = this.stage;
    renderer.setPixelRatio(this._savedPixelRatio);
    renderer.domElement.style.imageRendering = '';
    scene.background = this._savedBackground;
    camera.near = 0.1;
    camera.far = 50;
    this.stage.layoutHook = null;
    this.stage.renderFn = () => renderer.render(scene, camera);
    this.stage.resize();
  }

  setFigurePx(px) {
    this.figurePx = px;
    if (this.enabled) this.stage.resize();
  }

  /** Calcola dimensioni del render target e scala intera; imposta il frustum della camera. */
  layout(cw, ch) {
    const { renderer, camera, viewHeight } = this.stage;
    renderer.setSize(cw, ch);
    const metersPerPx = FIGURE_HEIGHT_M / this.figurePx;
    const targetH = viewHeight / metersPerPx;
    const scale = Math.max(1, Math.floor(ch / targetH));
    const rtW = Math.max(8, Math.floor(cw / scale));
    const rtH = Math.max(8, Math.floor(ch / scale));
    this.rt.setSize(rtW, rtH);
    this.material.uniforms.texel.value.set(1 / rtW, 1 / rtH);

    // Frustum con metri per pixel costanti: la figura misura sempre figurePx pixel.
    const wM = rtW * metersPerPx;
    const hM = rtH * metersPerPx;
    camera.left = -wM / 2;
    camera.right = wM / 2;
    camera.top = hM / 2;
    camera.bottom = -hM / 2;
    camera.near = 0.5;
    camera.far = 30;
    camera.updateProjectionMatrix();
    this.material.uniforms.near.value = camera.near;
    this.material.uniforms.far.value = camera.far;

    const offX = Math.floor((cw - rtW * scale) / 2);
    const offY = Math.floor((ch - rtH * scale) / 2);
    this.size = { rtW, rtH, scale, offX, offY, cw, ch };
  }

  render() {
    const { renderer, scene, camera } = this.stage;
    const { rtW, rtH, scale, offX, offY, cw, ch } = this.size;
    renderer.setRenderTarget(this.rt);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);

    renderer.setViewport(0, 0, cw, ch);
    renderer.setScissorTest(false);
    renderer.setClearColor(this._bgColor, 1);
    renderer.clear();
    renderer.setViewport(offX, offY, rtW * scale, rtH * scale);
    renderer.render(this.quadScene, this.quadCamera);
    renderer.setViewport(0, 0, cw, ch);
  }
}
