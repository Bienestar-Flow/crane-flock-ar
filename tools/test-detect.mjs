/* Synthetic test: warp the printed sheet into a "camera image" with a known homography, then check
   marker detection, the sheet->image mapping and the red-crane check.   node tools/test-detect.mjs */
import fs from 'node:fs';
import sharp from 'sharp';
import { SHEET, createDetector, detectSheet, mapPoint, sheetPose, measureRed } from '../src/ar/marker.js';

const PPM = 4;                                                                         // texture pixels per mm
const svg = fs.readFileSync('public/marker/crane-sheet-A4.svg');
const tex = await sharp(svg, { density: PPM * 25.4 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const TW = tex.info.width, TH = tex.info.height;
console.log('texture', TW, TH);

const mul = (A, B) => A.map((_, i) => [0, 1, 2].map((j) => A[i][0] * B[0][j] + A[i][1] * B[1][j] + A[i][2] * B[2][j]));
const inv = (m) => { const [a, b, c, d, e, f, g, h, i] = m.flat(), D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [[(e * i - f * h) / D, (c * h - b * i) / D, (b * f - c * e) / D], [(f * g - d * i) / D, (a * i - c * g) / D, (c * d - a * f) / D], [(d * h - e * g) / D, (b * g - a * h) / D, (a * e - b * d) / D]]; };
const apply = (M, x, y) => { const w = M[2][0] * x + M[2][1] * y + M[2][2]; return [(M[0][0] * x + M[0][1] * y + M[0][2]) / w, (M[1][0] * x + M[1][1] * y + M[1][2]) / w]; };

function makeScene({ W = 720, Hh = 1280, scale = 2.4, rot = 12, tx = 360, ty = 640, persp = [3e-4, -2e-4], crane = null, bright = 1, tint = [1, 1, 1], cover = null }) {
  const t = Buffer.from(tex.data);
  const fillPoly = (poly, rgb) => { for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const X = x / PPM, Y = y / PPM; let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) if ((poly[i][1] > Y) !== (poly[j][1] > Y) && X < ((poly[j][0] - poly[i][0]) * (Y - poly[i][1])) / (poly[j][1] - poly[i][1]) + poly[i][0]) inside = !inside;
    if (inside) { const k = (y * TW + x) * 4; t[k] = rgb[0]; t[k + 1] = rgb[1]; t[k + 2] = rgb[2]; } } };
  const c = SHEET.center;
  if (crane) fillPoly([[c.x - 38, c.y + 10], [c.x - 5, c.y - 30], [c.x + 38, c.y - 8], [c.x + 20, c.y + 30], [c.x - 10, c.y + 22]], crane);
  if (cover) fillPoly(cover, [70, 70, 70]);
  const r = (rot * Math.PI) / 180, cs = Math.cos(r) * scale, sn = Math.sin(r) * scale;
  const Hm = mul([[1, 0, tx], [0, 1, ty], [0, 0, 1]], mul([[1, 0, 0], [0, 1, 0], [persp[0], persp[1], 1]], mul([[cs, -sn, 0], [sn, cs, 0], [0, 0, 1]], [[1, 0, -SHEET.w / 2], [0, 1, -SHEET.h / 2], [0, 0, 1]])));
  const Hi = inv(Hm), out = new Uint8ClampedArray(W * Hh * 4);
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    const [sx, sy] = apply(Hi, x, y), u = Math.round(sx * PPM), v = Math.round(sy * PPM), k = (y * W + x) * 4;
    let rgb = [110, 92, 78];                                                    // table
    if (u >= 0 && v >= 0 && u < TW && v < TH) { const q = (v * TW + u) * 4; rgb = [t[q], t[q + 1], t[q + 2]]; }
    out[k] = Math.min(255, rgb[0] * bright * tint[0]); out[k + 1] = Math.min(255, rgb[1] * bright * tint[1]); out[k + 2] = Math.min(255, rgb[2] * bright * tint[2]); out[k + 3] = 255;
  }
  return { image: { width: W, height: Hh, data: out }, Hm };
}

const det = createDetector();
const RED = [205, 45, 42], SKIN = [225, 175, 150];
const cases = [
  ['empty sheet', {}, { red: [0, 0.02] }],
  ['red crane', { crane: RED }, { red: [0.07, 1] }],
  ['skin-coloured object', { crane: SKIN }, { red: [0, 0.02] }],
  ['red crane, dim warm light', { crane: RED, bright: 0.55, tint: [1, 0.88, 0.7] }, { red: [0.07, 1] }],
  ['red crane, sheet upside down', { crane: RED, rot: 192 }, { red: [0.07, 1] }],
  ['red crane, rotated 90 deg, small', { crane: RED, rot: 100, scale: 1.7 }, { red: [0.07, 1] }],
  ['red crane, one marker covered', { crane: RED, cover: [[150, 0], [210, 0], [210, 60], [150, 60]] }, { red: [0.07, 1] }],
  ['strong perspective', { crane: RED, persp: [1.2e-3, 6e-4], rot: -25 }, { red: [0.07, 1] }],
];
let bad = 0;
for (const [name, opt, expect] of cases) {
  const { image, Hm } = makeScene(opt), t0 = performance.now(), res = detectSheet(det, image), ms = performance.now() - t0;
  if (!res) { console.log('FAIL', name, '- sheet not found'); bad++; continue; }
  const c = SHEET.center, truth = apply(Hm, c.x, c.y), est = sheetPose(res.H), e = Math.hypot(truth[0] - est.cx, truth[1] - est.cy);
  const tw = Math.hypot(...[apply(Hm, c.x + 55, c.y), apply(Hm, c.x - 55, c.y)].reduce((a, b) => [a[0] - b[0], a[1] - b[1]]));
  const m = measureRed(res.H, image), ok = e < 6 && Math.abs(est.widthPx / tw - 1) < 0.06 && m.red >= expect.red[0] && m.red <= expect.red[1];
  if (!ok) bad++;
  console.log(ok ? 'ok  ' : 'FAIL', name.padEnd(34), `markers ${res.markers} centreErr ${e.toFixed(1)}px widthErr ${(100 * (est.widthPx / tw - 1)).toFixed(1)}% red ${m.red.toFixed(2)} (${ms.toFixed(0)} ms)`);
}
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
