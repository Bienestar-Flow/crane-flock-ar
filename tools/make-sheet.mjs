/* Generates public/marker/crane-sheet-A4.svg using the marker patterns of js-aruco2 itself.
   node tools/make-sheet.mjs   (layout numbers must match SHEET in src/ar/marker.js) */
import fs from 'node:fs';
import { AR } from '../src/ar/vendor/aruco.js';
import { SHEET } from '../src/ar/marker.js';

const dict = new AR.Dictionary(SHEET.dict), M = SHEET.marker, cell = M / 8;
const markers = Object.entries(SHEET.pos).map(([id, [x, y]]) => {
  const inner = dict.generateSVG(Number(id)).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  return `<g transform="translate(${x - cell} ${y - cell}) scale(${cell})">${inner}</g>`;
}).join('\n');

const petal = (x, y, r, s, o = 0.9) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})" opacity="${o}"><path d="M0,-5 C4,-4 5,2 0,5 C-5,2 -4,-4 0,-5 Z" fill="#f6c3d3"/><path d="M0,-5 L0,5" stroke="#ee9db9" stroke-width="0.25" fill="none"/></g>`;
const petals = [[24, 80, 20, 1.6], [34, 120, -30, 1.1], [18, 160, 50, 1.4], [30, 205, 10, 1.7], [182, 76, -20, 1.5], [172, 128, 40, 1.2], [190, 170, -45, 1.6], [180, 214, 15, 1.2],
  [40, 64, 70, 0.8], [168, 232, -60, 0.9], [20, 236, 35, 0.9], [188, 62, 80, 0.8]].map((p) => petal(...p)).join('\n');
const c = SHEET.center;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297" font-family="Georgia, 'DejaVu Serif', serif">
<rect width="210" height="297" fill="#ffffff"/>
<rect x="5" y="5" width="200" height="287" rx="6" fill="none" stroke="#f1b6c8" stroke-width="0.6"/>
${petals}
${markers}
<text x="105" y="28" text-anchor="middle" font-size="7" letter-spacing="1.6" fill="#7a4a5c">LET'S ORIORI</text>
<text x="105" y="38" text-anchor="middle" font-size="3.4" letter-spacing="1" fill="#a47585">A FLOCK OF ORIGAMI CRANES</text>
<circle cx="${c.x}" cy="${c.y}" r="50" fill="none" stroke="#e3dcdc" stroke-width="0.5" stroke-dasharray="2.2 2.2"/>
<text x="105" y="${c.y + 3}" text-anchor="middle" font-size="3.4" letter-spacing="0.8" fill="#e0d8d8">PLACE YOUR RED CRANE HERE</text>
<text x="105" y="262" text-anchor="middle" font-size="2.8" letter-spacing="0.5" fill="#a47585">KEEP THIS AREA CLEAR AND BRIGHT</text>
<text x="105" y="268" text-anchor="middle" font-size="2.8" letter-spacing="0.5" fill="#a47585">DO NOT COVER THE FOUR BLACK SQUARES</text>
</svg>`;
fs.mkdirSync('public/marker', { recursive: true });
fs.writeFileSync('public/marker/crane-sheet-A4.svg', svg);
fs.mkdirSync('tools', { recursive: true });
fs.writeFileSync('tools/reference-sheet.svg', svg);   // used by tools/test-detect.mjs
console.log('wrote public/marker/crane-sheet-A4.svg');
