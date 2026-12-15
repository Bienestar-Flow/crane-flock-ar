/* Print sheet (A4 portrait, mm) = 4 ArUco corner markers + a blank "place the crane here" square.
   Pure functions (no DOM) so they can be tested in Node.  `image` = { width, height, data: RGBA }. */
import { AR } from './vendor/aruco.js';   // js-aruco2 (MIT), vendored as ES modules

export const SHEET = {
  w: 210, h: 297, marker: 36, dict: 'ARUCO_MIP_36h12',
  pos: { 0: [12, 12], 1: [162, 12], 2: [162, 249], 3: [12, 249] },     // top-left of each marker's black square, ids clockwise from TL
  center: { x: 105, y: 148.5, size: 110 },                              // the blank square for the crane
  baseline: [[65, 52, 145, 62], [65, 235, 145, 245]],                   // plain white patches used as the white reference
};

export const createDetector = () => new AR.Detector({ dictionaryName: SHEET.dict });

const cornersOf = (id) => { const [x, y] = SHEET.pos[id], m = SHEET.marker; return [[x, y], [x + m, y], [x + m, y + m], [x, y + m]]; };

/* least-squares homography (sheet mm -> image px) from >= 4 point pairs */
export function solveHomography(src, dst) {
  const S = 100, Dn = Math.max(...dst.map((p) => Math.max(p[0], p[1]))) || 1;
  const A = Array.from({ length: 8 }, () => new Array(9).fill(0));
  const add = (row, b) => { for (let i = 0; i < 8; i++) { for (let j = 0; j < 8; j++) A[i][j] += row[i] * row[j]; A[i][8] += row[i] * b; } };
  src.forEach(([x0, y0], i) => {
    const x = x0 / S, y = y0 / S, u = dst[i][0] / Dn, v = dst[i][1] / Dn;
    add([x, y, 1, 0, 0, 0, -u * x, -u * y], u); add([0, 0, 0, x, y, 1, -v * x, -v * y], v);
  });
  for (let c = 0; c < 8; c++) {                                  // Gaussian elimination with pivoting
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-12) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
  }
  return { h: A.map((row, i) => row[8] / row[i]), S, D: Dn };
}
export function mapPoint(H, x0, y0) {
  const x = x0 / H.S, y = y0 / H.S, h = H.h, w = h[6] * x + h[7] * y + 1;
  return [(H.D * (h[0] * x + h[1] * y + h[2])) / w, (H.D * (h[3] * x + h[4] * y + h[5])) / w];
}

/* find the sheet: returns { H, markers } or null (needs a good fit, so a stray square cannot fool it) */
export function detectSheet(detector, image) {
  const found = detector.detect(image).filter((m) => m.id in SHEET.pos);
  if (!found.length) return null;
  const src = [], dst = [];
  found.forEach((m) => { const sc = cornersOf(m.id); m.corners.forEach((c, i) => { src.push(sc[i]); dst.push([c.x, c.y]); }); });
  const H = solveHomography(src, dst);
  if (!H) return null;
  const err = Math.max(...src.map((s, i) => { const p = mapPoint(H, s[0], s[1]); return Math.hypot(p[0] - dst[i][0], p[1] - dst[i][1]); }));
  return err > 6 ? null : { H, markers: found.length, err };
}

/* centre of the blank square and its width, in image pixels */
export function sheetPose(H) {
  const { x, y, size } = SHEET.center, c = mapPoint(H, x, y), l = mapPoint(H, x - size / 2, y), r = mapPoint(H, x + size / 2, y);
  return { cx: c[0], cy: c[1], widthPx: Math.hypot(r[0] - l[0], r[1] - l[1]) };
}

const px = (img, x, y) => {
  const ix = Math.round(x), iy = Math.round(y);
  if (ix < 0 || iy < 0 || ix >= img.width || iy >= img.height) return null;
  const i = (iy * img.width + ix) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]];
};

/* how much of the blank square is covered by something red (0..1), judged against the white paper of the sheet */
export function measureRed(H, img, { sat = 0.42, minR = 70, grid = 18 } = {}) {
  let rw = 0, gw = 0, bw = 0, n = 0;
  for (const [x0, y0, x1, y1] of SHEET.baseline) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) {
    const p = px(img, ...mapPoint(H, x0 + ((x1 - x0) * (i + 0.5)) / 6, y0 + ((y1 - y0) * (j + 0.5)) / 3));
    if (p) { rw += p[0]; gw += p[1]; bw += p[2]; n++; }
  }
  if (n >= 6) { rw /= n; gw /= n; bw /= n; } else { rw = gw = bw = 235; }
  if (rw < 40 || gw < 40 || bw < 40) return { red: 0, wb: [rw, gw, bw], dark: true };
  const { x, y, size } = SHEET.center, half = size * 0.4; let cnt = 0, tot = 0;
  for (let i = 0; i < grid; i++) for (let j = 0; j < grid; j++) {
    const p = px(img, ...mapPoint(H, x - half + ((2 * half) * (i + 0.5)) / grid, y - half + ((2 * half) * (j + 0.5)) / grid));
    if (!p) continue; tot++;
    const r = Math.min(255, (p[0] / rw) * 235), g = Math.min(255, (p[1] / gw) * 235), b = Math.min(255, (p[2] / bw) * 235);
    if ((r - Math.max(g, b)) / (r + 8) > sat && r > minR) cnt++;
  }
  return { red: tot ? cnt / tot : 0, wb: [rw, gw, bw], dark: false };
}
