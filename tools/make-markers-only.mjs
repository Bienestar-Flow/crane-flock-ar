/* Writes template/ files for designing your own sheet (Canva, Illustrator, ...):
   - crane-markers-only-A4.svg / .png : the four markers on A4 (210 x 297 mm), each on an opaque white quiet zone, rest transparent
   - crane-markers-guide-A4.png       : transparent overlay showing what must stay clear (use while designing, delete before export)
   node tools/make-markers-only.mjs */
import fs from 'node:fs';
import sharp from 'sharp';
import { AR } from '../src/ar/vendor/aruco.js';
import { SHEET } from '../src/ar/marker.js';

const dict = new AR.Dictionary(SHEET.dict), M = SHEET.marker, cell = M / 8, Q = cell;   // quiet zone = one marker cell (4.5 mm)
const head = '<svg xmlns="http://www.w3.org/2000/svg" width="210mm" height="297mm" viewBox="0 0 210 297" font-family="Arial, Helvetica, sans-serif">';
const markers = Object.entries(SHEET.pos).map(([id, [x, y]]) => {
  const inner = dict.generateSVG(Number(id)).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
  return `<rect x="${x - Q}" y="${y - Q}" width="${M + 2 * Q}" height="${M + 2 * Q}" fill="#ffffff"/>\n<g transform="translate(${x - cell} ${y - cell}) scale(${cell})">${inner}</g>`;
}).join('\n');
const svg = `${head}\n${markers}\n</svg>`;

const c = SHEET.center, h = c.size / 2;
const label = (x, y, t, col) => `<text x="${x}" y="${y}" text-anchor="middle" font-size="4" font-weight="bold" fill="${col}">${t}</text>`;
const guide = `${head}
<rect x="${c.x - h}" y="${c.y - h}" width="${c.size}" height="${c.size}" fill="#ff2d2d" fill-opacity="0.22" stroke="#d00" stroke-width="0.4"/>
${label(c.x, c.y - 2, 'KEEP PLAIN WHITE', '#b00000')}${label(c.x, c.y + 4, '(crane area 110 x 110 mm)', '#b00000')}
${SHEET.baseline.map(([x0, y0, x1, y1]) => `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="#1e6bff" fill-opacity="0.25" stroke="#0040c0" stroke-width="0.3"/>${label((x0 + x1) / 2, y1 - 3, 'KEEP PLAIN WHITE (reference)', '#0030a0')}`).join('\n')}
${Object.values(SHEET.pos).map(([x, y]) => `<rect x="${x - Q}" y="${y - Q}" width="${M + 2 * Q}" height="${M + 2 * Q}" fill="none" stroke="#ff8a00" stroke-width="0.5" stroke-dasharray="1.5 1"/>`).join('\n')}
${label(105, 76, 'ORANGE = markers: do not move, resize, rotate, recolor or cover', '#c66a00')}
</svg>`;

fs.mkdirSync('template', { recursive: true });
fs.writeFileSync('template/crane-markers-only-A4.svg', svg);
await sharp(Buffer.from(svg), { density: 300 }).png().toFile('template/crane-markers-only-A4.png');
await sharp(Buffer.from(guide), { density: 300 }).png().toFile('template/crane-markers-guide-A4.png');
console.log('wrote template/*');
