# A Flock of Origami Cranes - AR (Three.js + Vite)

    npm install
    npm run dev        # open https://<PC-IP>:5173 on the phone (accept the self-signed certificate warning)
    npm run build

## How it works
1. Print `public/marker/crane-sheet-A4.pdf` at 100% (A4, "actual size", matte paper).
2. Point the phone camera at the sheet (the four black squares must be visible; one may be covered).
3. Put a red origami crane in the blank square. After about 0.5 s the animation starts, centred on the crane.
4. Take the crane away (or remove the sheet from view) to be ready for the next play.

URL options: `?debug` shows detection numbers, `?red=0.05` changes the red-area threshold (default 0.07).
Without a camera, tap the screen to preview the animation.

**Preview for tuning** (no camera, sheet or crane needed): `?preview` plays at once on a pink background, `?preview&t=9` starts at 9 s.
Keys: Space pause, R restart, Left/Right jump 1 s.

## Files
- `src/ar/marker.js`   sheet detection (js-aruco2, vendored in `src/ar/vendor`), homography, red-crane check. Layout numbers (`SHEET`) must match the printed sheet.
- `src/CraneFlock.js`  the animation (`begin() abort() setAnchor() toggle()`), `src/main.js` the AR flow.
- `tools/make-sheet.mjs` regenerates the sheet SVG, `tools/test-detect.mjs` tests detection on synthetic images (`node tools/test-detect.mjs`).

## Publishing on GitHub Pages
Push to the `main` branch of a public repository, then Settings > Pages > Source: **GitHub Actions**.
The workflow in `.github/workflows/deploy.yml` builds with `BASE_PATH=/<repository-name>/` and publishes `dist`.
The sheet is served at `<site>/marker/crane-sheet-A4.pdf`.

## Designing your own sheet (Canva etc.)
`npm run template` writes `template/crane-markers-only-A4.png|svg` (the four markers on A4, transparent elsewhere) and
`template/crane-markers-guide-A4.png` (overlay showing what must stay clear). Place the markers layer on top of your design at
full-page size (A4, 0/0), delete the guide before exporting, then put the exported PDF/PNG in `public/marker/`.
No code change is needed while the marker layout stays the same. `tools/make-sheet.mjs` is only needed to regenerate the default sheet.
