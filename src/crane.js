import * as THREE from 'three';

/* Traditional origami crane built from flat triangles (flat shading shows the folds).
   Local axes: +Z forward, +Y up, wings along +/-X. Wings are separate parts pivoted at their roots. */
const col = (h) => new THREE.Color(h);
const WHITE = col('#fbf7f2'), CREAM = col('#f1e7d6'), PINK = col('#f4c9d7'), GOLD = col('#ecca84'), BEIGE = col('#e4d6c2');
const v = (x, y, z) => [x, y, z];

function geo(tris) {
  const pos = [], c = [];
  for (const [a, b, d, k] of tris) { pos.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) c.push(k.r, k.g, k.b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  g.computeVertexNormals();
  return g;
}
// quad strip between two triangular rings (tapered neck / tail)
function strip(out, a, b, cols) {
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, k = cols[i]; out.push([a[i], a[j], b[j], k], [a[i], b[j], b[i], k]); }
}

function bodyGeometry() {
  const t = [];
  const K = v(0, -0.15, 0), T = v(0, 0.14, 0), F = v(0, 0.04, 0.36), Rr = v(0, 0.04, -0.36), L = v(-0.14, 0.09, 0), R = v(0.14, 0.09, 0);
  t.push([T, L, F, WHITE], [T, F, R, CREAM], [T, R, Rr, WHITE], [T, Rr, L, CREAM], [K, F, L, BEIGE], [K, L, Rr, CREAM], [K, Rr, R, BEIGE], [K, R, F, CREAM]);
  // neck: rises steeply forward, then the head bends forward and down into a small golden beak
  const nb = [v(-0.055, 0.07, 0.33), v(0.055, 0.07, 0.33), v(0, -0.03, 0.36)];
  const nm = [v(-0.028, 0.40, 0.56), v(0.028, 0.40, 0.56), v(0, 0.37, 0.58)];
  const nh = [v(-0.014, 0.43, 0.64), v(0.014, 0.43, 0.64), v(0, 0.41, 0.65)];
  strip(t, nb, nm, [WHITE, CREAM, PINK]);
  strip(t, nm, nh, [CREAM, WHITE, CREAM]);
  const beak = v(0, 0.37, 0.82);
  t.push([nh[0], nh[1], beak, WHITE], [nh[1], nh[2], beak, GOLD], [nh[2], nh[0], beak, GOLD]);
  // tail: rises backward, tip pointing up
  const tb = [v(-0.05, 0.07, -0.33), v(0.05, 0.07, -0.33), v(0, -0.03, -0.36)];
  const tm = [v(-0.026, 0.34, -0.58), v(0.026, 0.34, -0.58), v(0, 0.31, -0.60)];
  strip(t, tb, tm, [WHITE, CREAM, PINK]);
  const tip = v(0, 0.40, -0.80);
  t.push([tm[0], tm[1], tip, CREAM], [tm[1], tm[2], tip, GOLD], [tm[2], tm[0], tip, GOLD]);
  return geo(t);
}

function wingGeometry(s) {            // s = 1: left wing (towards -X), s = -1: right wing
  const m = (p) => v(p[0] * s, p[1], p[2]);
  const P0 = m(v(0, 0, 0.30)), P1 = m(v(0, 0, -0.30));
  const Pf = m(v(-0.46, 0.04, 0.17)), Pb = m(v(-0.46, 0.04, -0.36));
  const Tip = m(v(-1.02, 0.17, -0.12)), Pm = m(v(-0.68, 0.12, -0.12));
  return geo([
    [P0, Pf, Pb, WHITE], [P0, Pb, P1, CREAM],                      // inner panel
    [Pf, Tip, Pm, PINK], [Tip, Pb, Pm, GOLD], [Pb, Pf, Pm, WHITE], // outer panel with folded tip
  ]);
}

let G = null;
export function createCrane(material) {
  G ||= { body: bodyGeometry(), wl: wingGeometry(1), wr: wingGeometry(-1) };   // geometry is shared by every crane
  const crane = new THREE.Group();
  crane.add(new THREE.Mesh(G.body, material));
  const wl = new THREE.Group(), wr = new THREE.Group();
  wl.position.set(-0.12, 0.1, 0); wr.position.set(0.12, 0.1, 0);
  wl.add(new THREE.Mesh(G.wl, material)); wr.add(new THREE.Mesh(G.wr, material));
  crane.add(wl, wr);
  crane.userData = { wl, wr };
  return crane;
}
export function createCraneMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0, side: THREE.DoubleSide, emissive: 0xffd58a, emissiveIntensity: 0 });
}
