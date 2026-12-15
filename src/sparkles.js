import * as THREE from 'three';

// Soft round dots with per-point alpha/size/colour (normal blending, so they show on a light background).
const vert = `
attribute float aAlpha; attribute float aSize; attribute vec3 aColor; uniform float uScale; uniform float uUnit;
varying float vA; varying vec3 vC;
void main() {
  vA = aAlpha; vC = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uUnit * uScale / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const frag = `
varying float vA; varying vec3 vC;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  if (d > 1.0) discard;
  gl_FragColor = vec4(mix(vC, vec3(1.0), 0.25 * (1.0 - d)), pow(1.0 - d, 1.6) * vA);
  #include <colorspace_fragment>
}`;

export const PALETTE = ['#e9b24f', '#ef86ab', '#f2a9c0', '#f0cf86'].map((h) => new THREE.Color(h).toArray());

export class Sparkles {
  constructor(n, uniforms) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.colr = new Float32Array(n * 3);
    this.alpha = new Float32Array(n); this.size = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    [['position', this.pos, 3], ['aColor', this.colr, 3], ['aAlpha', this.alpha, 1], ['aSize', this.size, 1]].forEach(([name, arr, k]) => {
      g.setAttribute(name, new THREE.BufferAttribute(arr, k).setUsage(THREE.DynamicDrawUsage));
    });
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
  }
  set(i, x, y, z, c, a, s) {
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.colr[i3] = c[0]; this.colr[i3 + 1] = c[1]; this.colr[i3 + 2] = c[2];
    this.alpha[i] = a; this.size[i] = s;
  }
  flush() { const a = this.geometry.attributes; a.position.needsUpdate = a.aColor.needsUpdate = a.aAlpha.needsUpdate = a.aSize.needsUpdate = true; }
  dispose() { this.geometry.dispose(); this.material.dispose(); }
}
