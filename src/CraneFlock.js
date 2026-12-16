import * as THREE from 'three';
import { createCrane, createCraneMaterial } from './crane.js';
import { Sparkles, PALETTE } from './sparkles.js';

/* "A Flock of Origami Cranes" (15 s). Usage:
     const anim = new CraneFlock(container, { backgroundEl, titleEl, endEl, transparent: false, onEnd });
     anim.replay(); anim.pause(); anim.resume(); anim.setTransparent(true); anim.setCamera({ height, distance }); anim.dispose();
   Background is a separate DOM element (backgroundEl); the WebGL canvas is always transparent, so AR can just hide it. */
const DURATION = 15;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (x) => x * x * (3 - 2 * x);
const eOut = (x) => 1 - Math.pow(1 - x, 3);
const eInOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const eBack = (x) => { const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };
const seg = (t, a, b) => clamp01((t - a) / (b - a));
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const heroPos = (t, out) => out.set(0, 0.1 + 0.12 * Math.sin(t * 1.3), 0);

function canvasTex(size, draw) {
  const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class CraneFlock {
  constructor(container, opts = {}) {
    this.o = { count: null, seed: 7, transparent: false, camera: { height: 0.3, distance: null }, ar: false, autoStart: true, heroColor: null, anchorDistance: 5, ...opts };
    this.el = container;
    this.mobile = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
    this.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, this.mobile ? 1.5 : 2));
    this.renderer.setClearColor(0x000000, 0);
    container.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.o.ar ? 50 : 40, 1, 0.05, 250);
    this.root = new THREE.Group(); this.scene.add(this.root);   // everything except the lights lives here (AR moves/scales it)
    this.active = this.o.autoStart; this._anchor = { nx: 0, ny: 0, size: 0.4 }; this._snap = true;
    this._aPos = new THREE.Vector3(0, 0, -this.o.anchorDistance); this._aUnit = 0.3;
    this.uniforms = { uScale: { value: 1 }, uUnit: { value: 1 } };
    this.sx = 1; this.sy = 1; this.baseZ = 8;
    this.t = 0; this.tw = 0; this.paused = false; this.ended = false; this.disposed = false;
    this._v = Array.from({ length: 6 }, () => new THREE.Vector3());
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._q2 = new THREE.Quaternion();
    this._fc = new THREE.Vector3(); this._fdir = new THREE.Vector3(0, 0, -1);
    this._d1 = new THREE.Vector3(0.15, 0.55, -1).normalize(); this._d2 = new THREE.Vector3(0.1, 0.9, -0.6).normalize();
    this._build();
    this.setTransparent(!!this.o.transparent);
    this._onResize = () => this.resize();
    addEventListener('resize', this._onResize);
    this.resize();
    this.clock = new THREE.Clock();
    this.reset();
    this.root.visible = this.active;
    this._loopFn = () => this._loop();
    this._raf = requestAnimationFrame(this._loopFn);
  }

  /* ---------- public API ---------- */
  replay() { this.reset(); this.paused = false; this.active = true; this.root.visible = true; this._snap = true; }
  /* AR control: begin() plays from the start at the current anchor; abort() hides everything and waits; setAnchor() moves the effect */
  begin() { this.replay(); }
  abort() { this.active = false; this.root.visible = false; this.paused = false; const { endEl } = this.o; if (endEl) endEl.style.opacity = 0; }
  get isActive() { return this.active; }
  /* nx, ny: -1..1 on screen (y up); size: width of the place-the-crane area as a fraction of the screen width */
  setAnchor(a) { Object.assign(this._anchor, a); }
  /* Jump to `sec` seconds: replays from 0 in fixed steps without drawing (used by the preview mode). Keeps the paused state. */
  seek(sec) {
    const keep = this.paused, target = Math.min(DURATION, Math.max(0, sec)), step = 1 / 60;
    this.replay(); let t = 0;
    while (t < target) { t = Math.min(target, t + step); this.t = t; this._frameWorld(step); this._frameTimeline(t, step); }
    this.tw += target; this.ended = target >= DURATION; this.paused = keep;
  }
  pause() { this.paused = true; }
  resume() { this.paused = false; }
  toggle() { if (!this.ended) this.paused = !this.paused; return this.paused; }
  get isPaused() { return this.paused; }
  get isEnded() { return this.ended; }
  setTransparent(b) { this.o.transparent = b; if (this.o.backgroundEl) this.o.backgroundEl.style.display = b ? 'none' : ''; }
  setCamera(c) { Object.assign(this.o.camera, c); this.resize(); }
  dispose() {
    this.disposed = true; cancelAnimationFrame(this._raf); removeEventListener('resize', this._onResize);
    this.scene.traverse((o) => { o.geometry?.dispose?.(); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => { x.map?.dispose?.(); x.dispose(); }); });
    this.renderer.dispose(); this.renderer.domElement.remove();
  }

  /* ---------- scene construction ---------- */
  _build() {
    const S = this.scene, W = this.root, rng = mulberry32(this.o.seed);
    S.add(new THREE.HemisphereLight(0xfff6f4, 0xf0d2c8, 1.4));
    const sun = new THREE.DirectionalLight(0xfff2e0, 1.8); sun.position.set(-3, 6, 5); S.add(sun);
    const fill = new THREE.DirectionalLight(0xffd6e4, 0.6); fill.position.set(4, 1, -3); S.add(fill);

    const glowTex = canvasTex(128, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, 'rgba(255,233,176,0.95)'); r.addColorStop(0.4, 'rgba(255,196,214,0.45)'); r.addColorStop(1, 'rgba(255,200,220,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s); });
    const ringTex = canvasTex(256, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
      r.addColorStop(0, 'rgba(255,214,150,0)'); r.addColorStop(0.8, 'rgba(255,214,150,0)'); r.addColorStop(0.9, 'rgba(240,170,120,0.85)'); r.addColorStop(1, 'rgba(255,190,200,0)'); g.fillStyle = r; g.fillRect(0, 0, s, s); });
    const sprite = (tex) => { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 })); W.add(s); return s; };
    this.halo = sprite(glowTex);
    this.rings = [0, 1, 2].map(() => sprite(ringTex));

    // sparkle systems
    const U = this.uniforms, mob = this.mobile;
    this.sAmb = new Sparkles(mob ? 80 : 140, U); this.sOrb = new Sparkles(mob ? 44 : 70, U);
    this.K = mob ? 8 : 10; this.N = this.o.count || (mob ? 26 : 36);
    this.sBirth = new Sparkles((this.N - 1) * this.K, U); this.sTrail = new Sparkles(mob ? 160 : 280, U);
    [this.sAmb, this.sOrb, this.sBirth, this.sTrail].forEach((s) => W.add(s.points));
    this.amb = Array.from({ length: this.sAmb.n }, () => ({ x: (rng() - 0.5) * 14, y: (rng() - 0.5) * 9, z: -6 + rng() * 8, vx: (rng() - 0.3) * 0.1, vy: 0.04 + rng() * 0.12, ph: rng() * 6.28, c: PALETTE[Math.floor(rng() * 4)], s: 0.05 + rng() * 0.06 }));
    this.orb = Array.from({ length: this.sOrb.n }, () => ({ r: 1.0 + rng() * 1.3, w: 0.9 + rng() * 1.1, a: rng() * 6.28, ph: rng() * 6.28, c: PALETTE[Math.floor(rng() * 4)], s: 0.07 + rng() * 0.06 }));
    this.bs = Array.from({ length: this.sBirth.n }, () => { const u = rng() * 2 - 1, a = rng() * 6.28, q = Math.sqrt(1 - u * u), r = 1.2 + rng() * 1.4; return { x: q * Math.cos(a) * r, y: u * r, z: q * Math.sin(a) * r, c: PALETTE[Math.floor(rng() * 4)], s: 0.07 + rng() * 0.05 }; });
    const TR = this.sTrail.n;
    this.tr = { x: new Float32Array(TR), y: new Float32Array(TR), z: new Float32Array(TR), vx: new Float32Array(TR), vy: new Float32Array(TR), vz: new Float32Array(TR), age: new Float32Array(TR).fill(99), life: new Float32Array(TR), c: new Array(TR).fill(PALETTE[0]), i: 0 };

    // drifting cherry petals
    const petalTex = canvasTex(64, (g, s) => { g.translate(s / 2, s / 2); g.beginPath(); g.moveTo(0, -26); g.bezierCurveTo(22, -22, 24, 12, 0, 26); g.bezierCurveTo(-24, 12, -22, -22, 0, -26); g.closePath();
      const r = g.createLinearGradient(0, -26, 0, 26); r.addColorStop(0, '#f9d3df'); r.addColorStop(1, '#ee9db9'); g.fillStyle = r; g.fill(); });
    const P = mob ? 22 : 36;
    this.petalMat = new THREE.MeshBasicMaterial({ map: petalTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    this.petals = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 0.15), this.petalMat, P);
    this.petals.frustumCulled = false; W.add(this.petals);
    this.pd = Array.from({ length: P }, () => ({ x: (rng() - 0.5) * 12, y: -4.5 + rng() * 9.5, z: -3 + rng() * 5, fall: 0.18 + rng() * 0.25, sw: 0.2 + rng() * 0.4, ph: rng() * 6.28, rs: 0.6 + rng() * 1.2 }));
    this._dummy = new THREE.Object3D();

    // cranes: the model is built once (shared geometry); each crane has its own material, state and timing
    const base = createCraneMaterial(), slots = [new THREE.Vector3()];
    const RX = 4.4, RY = 2.6, RZ = 3.6; let minD = 1.35, fails = 0;
    while (slots.length < this.N) {
      const p = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1);
      if (p.lengthSq() > 1) continue;
      p.set(p.x * RX, p.y * RY, p.z * RZ);
      const nearHero = p.length() < 2.1 || (Math.abs(p.x) < 1.7 && Math.abs(p.y) < 1.3 && p.z > 0);
      if (nearHero || slots.some((q) => q.distanceTo(p) < minD)) { if (++fails % 60 === 0) minD *= 0.96; continue; }
      slots.push(p);
    }
    this.cranes = slots.map((slot, i) => {
      const mat = base.clone(), obj = createCrane(mat), yaw = (rng() - 0.5) * 1.8;
      const scale = i === 0 ? 1.35 : 0.55 + rng() * 0.3;
      obj.scale.setScalar(scale); obj.visible = false; W.add(obj);
      const head = new THREE.Vector3(0.15, 0.4, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).normalize();
      const k = 4 + rng() * 4;
      return { i, obj, mat, slot, scale, head, k, damp: 1.5 * Math.sqrt(k), freq: 2.0 + rng() * 1.2, ph0: rng() * 6.28, phase: 0, bank: 0,
        spawn: i === 0 ? 0 : 5.4 + 3.4 * Math.pow((i - 1) / Math.max(1, this.N - 2), 1.7), pos: new THREE.Vector3(), vel: new THREE.Vector3(), born: false };
    });
    if (this.o.heroColor) this.cranes[0].mat.color.set(this.o.heroColor);   // e.g. a red first crane
  }

  /* ---------- state ---------- */
  reset() {
    this.t = 0; this.ended = false; this._fc.set(0, 0, 0); this._fsp = 0;
    this.cranes.forEach((c) => { c.born = false; c.phase = c.ph0; c.bank = 0; c.obj.visible = false; c.vel.set(0, 0, 0); c.obj.quaternion.identity(); });
    this.tr.age.fill(99); this.tr.i = 0;
    this.sBirth.alpha.fill(0); this.sOrb.alpha.fill(0); this.sTrail.alpha.fill(0);
    this._frameWorld(0); this._frameTimeline(0, 0);
    const { titleEl, endEl } = this.o; if (titleEl) titleEl.style.opacity = 0; if (endEl) endEl.style.opacity = 0;
  }

  resize() {
    const w = this.el.clientWidth || innerWidth, h = this.el.clientHeight || innerHeight, a = w / h;
    this.renderer.setSize(w, h, false); this.camera.aspect = a; this.camera.updateProjectionMatrix();
    this.sx = this.o.ar ? 1 : Math.min(1, Math.max(0.42, a * 0.9)); this.sy = !this.o.ar && a < 1 ? lerp(1, 1.8, 1 - a) : 1;
    const th = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.baseZ = this.o.camera.distance || THREE.MathUtils.clamp((4.4 * this.sx + 1.0) / (th * a), 6.4, 22);
    this.uniforms.uScale.value = this.renderer.domElement.height / (2 * th);
  }

  _loop() {
    if (this.disposed) return;
    this._raf = requestAnimationFrame(this._loopFn);
    const dt = Math.min(0.05, this.clock.getDelta());
    if (this.active && !this.paused) {
      this.tw += dt;
      this._frameWorld(dt);
      if (!this.ended) {
        this.t += dt;
        if (this.t >= DURATION) { this.t = DURATION; this.ended = true; this.o.onEnd?.(); }
        this._frameTimeline(this.t, dt);
      }
    }
    if (this.o.ar) this._applyPlacement(dt);
    this.renderer.render(this.scene, this.camera);
  }

  /* ambient sparkles, petals and the trail keep drifting even after the timeline has ended */
  _frameWorld(dt) {
    const tw = this.tw, ap = smooth(clamp01(tw / 1.5));
    this.sAmb.n && this.amb.forEach((p, i) => {
      p.x += p.vx * dt; p.y += p.vy * dt; if (p.y > 5) { p.y = -5; p.x = (Math.random() - 0.5) * 14; }
      this.sAmb.set(i, p.x + Math.sin(tw * 0.5 + p.ph) * 0.2, p.y, p.z, p.c, ap * (0.3 + 0.7 * (0.5 + 0.5 * Math.sin(tw * 1.6 + p.ph))), p.s);
    });
    this.sAmb.flush();
    this.petalMat.opacity = 0.85 * smooth(clamp01(tw / 2));
    const d = this._dummy;
    this.pd.forEach((p, i) => {
      p.y -= p.fall * dt; p.x += Math.sin(tw * 0.8 + p.ph) * p.sw * dt; if (p.y < -4.8) { p.y = 5; p.x = (Math.random() - 0.5) * 12; }
      d.position.set(p.x, p.y, p.z); d.rotation.set(tw * p.rs + p.ph, tw * p.rs * 0.7, tw * p.rs * 0.5); d.updateMatrix(); this.petals.setMatrixAt(i, d.matrix);
    });
    this.petals.instanceMatrix.needsUpdate = true;
    const T = this.tr, s = this.sTrail;
    for (let i = 0; i < s.n; i++) {
      T.age[i] += dt; const a = T.age[i] / T.life[i];
      if (a >= 1) { s.alpha[i] = 0; continue; }
      T.x[i] += T.vx[i] * dt; T.y[i] += T.vy[i] * dt; T.z[i] += T.vz[i] * dt;
      s.set(i, T.x[i], T.y[i], T.z[i], T.c[i], 0.9 * Math.pow(1 - a, 1.3), 0.1 * (1 - 0.4 * a));
    }
    s.flush();
  }

  _applyPlacement(dt) {
    const o = this.o, th = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)), D = o.anchorDistance;
    const halfH = th * D, halfW = halfH * this.camera.aspect, a = this._anchor, sizeW = a.size * 2 * halfW;
    const follow = this._snap || this.t < 8.5, k = this._snap ? 1 : 1 - Math.exp(-dt * 10);
    if (follow) {
      this._aPos.lerp(this._v[5].set(a.nx * halfW, a.ny * halfH + 0.12 * sizeW, -D), k);   // hovers just above the real crane
      this._aUnit = lerp(this._aUnit, THREE.MathUtils.clamp((0.75 * sizeW) / 3.1, 0.03, 3), k);
    }
    this._snap = false;
    this.root.position.copy(this._aPos); this.root.scale.setScalar(this._aUnit); this.uniforms.uUnit.value = this._aUnit;
  }

  _slotWorld(c, out, t) {
    out.set(c.slot.x * this.sx, c.slot.y * this.sy, c.slot.z).add(this._fc);
    const ph = c.ph0;
    out.x += Math.sin(t * 0.7 + ph) * 0.5; out.y += Math.sin(t * 0.9 + ph * 1.3) * 0.35; out.z += Math.cos(t * 0.6 + ph) * 0.45;
    return out;
  }

  _frameTimeline(t, dt) {
    const k = (a, b) => seg(t, a, b), [v1, v2, v3, v4, acc, up] = this._v; up.set(0, 1, 0);
    const hp = heroPos(t < 9 ? t : 9, v1);

    // flock centre: still until 9 s, then accelerates away and upward
    if (t > 9) {
      const sp = t < 13 ? 1.8 * (t - 9) : 7.2 + 6 * (t - 13);
      this._fdir.copy(this._d1).lerp(this._d2, smooth(k(12, 15))).normalize(); this._fc.addScaledVector(this._fdir, sp * dt); this._fsp = sp;
    }

    // hero glow, halo and rings (steps 1-2)
    const glow = 0.42 * smooth(k(3, 4.2)) * (1 - smooth(k(8.5, 9.6))) * (0.88 + 0.12 * Math.sin(t * 5));
    const hpos = this.cranes[0].pos;
    this.halo.position.set(hpos.x, hpos.y, hpos.z - 0.8); this.halo.scale.setScalar(5.2 + 0.4 * Math.sin(t * 3));
    this.halo.material.opacity = 0.85 * (glow / 0.42) * 0.8 + 0.12 * smooth(k(0.3, 1.5)) * (1 - smooth(k(8.5, 9.6)));
    const rw = smooth(k(3, 3.5)) * (1 - smooth(k(7, 8.5)));
    this.rings.forEach((r, i) => {
      const a = (((t - 3 - 0.55 * i) % 1.65) + 1.65) % 1.65 / 1.65;
      r.position.set(hpos.x, hpos.y, hpos.z - 0.6); r.scale.setScalar(1.8 + 5.2 * eOut(a)); r.material.opacity = 0.6 * rw * Math.pow(1 - a, 1.4);
    });

    // cranes
    const list = this.cranes;
    for (const c of list) {
      const o = c.obj;
      if (t < c.spawn) { o.visible = false; continue; }
      const age = t - c.spawn;
      if (!c.born) {
        c.born = true;
        if (c.i === 0) heroPos(0, c.pos);
        else { v2.set(c.slot.x * this.sx, c.slot.y * this.sy, c.slot.z).normalize(); heroPos(c.spawn, c.pos).addScaledVector(v2, 0.4); c.vel.copy(v2).multiplyScalar(3.2); }
      }
      o.visible = true;
      const hover = c.i === 0 && t < 9;
      acc.set(0, 0, 0);
      if (hover) { heroPos(t, c.pos); c.vel.set(0, 0.1, 0); }
      else {
        this._slotWorld(c, v3, t); if (c.i === 0) v3.copy(this._fc).add(v4.set(0, Math.sin(t) * 0.2, 0));
        acc.copy(v3).sub(c.pos).multiplyScalar(c.k).addScaledVector(c.vel, -c.damp);
        for (const d of list) {                                   // keep cranes from overlapping
          if (d === c || !d.born) continue;
          v4.copy(c.pos).sub(d.pos); const dist = v4.length(), min = 0.8 * (c.scale + d.scale);
          if (dist < min && dist > 1e-4) acc.addScaledVector(v4, ((min - dist) / dist) * 9);
        }
        c.vel.addScaledVector(acc, dt); if (c.vel.length() > 14) c.vel.setLength(14);
        c.pos.addScaledVector(c.vel, dt);
      }
      o.position.copy(c.pos);

      // heading: face the direction of travel; before they move, face the flight direction (hero: slow turntable)
      const speed = c.vel.length(), w = hover ? 0 : smooth(clamp01((speed - 0.5) / 1.5));
      if (hover) { const yaw = 2.4 + 0.22 * t; v3.set(Math.sin(yaw), 0.08, Math.cos(yaw)); }
      else v3.copy(c.vel).normalize().multiplyScalar(w).addScaledVector(c.head, 1 - w).normalize();
      this._m.lookAt(v3, v4.set(0, 0, 0), up); this._q.setFromRotationMatrix(this._m);
      v4.copy(v3).cross(up).normalize();                            // the crane's right-hand side
      const bankT = THREE.MathUtils.clamp(acc.dot(v4) * 0.10, -0.6, 0.6); c.bank = lerp(c.bank, bankT, 1 - Math.exp(-dt * 4));
      this._q2.setFromAxisAngle(v4.set(0, 0, 1), c.bank); this._q.multiply(this._q2);
      o.quaternion.slerp(this._q, hover ? 1 : 1 - Math.exp(-dt * 4));

      // flapping: left and right wings rotate about their roots
      const amp = hover ? 0.14 + 0.1 * glow : lerp(0.22, 0.55, w) + 0.12 * k(13, 14), fr = hover ? 0.9 : c.freq * (1 + 0.2 * k(12, 15));
      c.phase += 6.2832 * fr * dt;
      const th = amp * (Math.sin(c.phase) + 0.25 * Math.sin(2 * c.phase + 0.6)) + 0.12;
      o.userData.wl.rotation.z = -th; o.userData.wr.rotation.z = th;

      // appearing (formed from light) and leaving
      const ap = c.i === 0 ? k(0, 1.2) : clamp01(age / 0.7), out = 1 - smooth(k(13.7, 14.9));
      o.scale.setScalar(c.scale * (c.i === 0 ? 0.85 + 0.15 * smooth(ap) : 0.4 + 0.6 * eBack(ap)));
      c.mat.opacity = smooth(ap) * out; c.mat.transparent = c.mat.opacity < 0.999;
      c.mat.emissiveIntensity = (c.i === 0 ? glow : 0) + 0.55 * (1 - clamp01(age / 1.4)) * (c.i === 0 ? 0 : smooth(ap));
      if (t > 14.95) o.visible = false;

      if (t > 11.8 && o.visible && Math.random() < dt * 4.5) {    // sparkles left behind the flock
        const T = this.tr, i = T.i++ % this.sTrail.n;
        T.x[i] = c.pos.x + (Math.random() - 0.5) * 0.4; T.y[i] = c.pos.y + (Math.random() - 0.5) * 0.3; T.z[i] = c.pos.z + (Math.random() - 0.5) * 0.4;
        T.vx[i] = (Math.random() - 0.5) * 0.4; T.vy[i] = 0.1 + Math.random() * 0.3; T.vz[i] = (Math.random() - 0.5) * 0.4;
        T.age[i] = 0; T.life[i] = 1.4 + Math.random() * 0.9; T.c[i] = PALETTE[Math.floor(Math.random() * 4)];
      }
    }

    // orbiting sparkles around the first crane (step 2)
    const oa = smooth(k(3, 4)) * (1 - smooth(k(8.4, 9.4))), rr = eOut(k(3, 4.6));
    this.orb.forEach((p, i) => {
      const a = p.a + p.w * t * 1.2, r = p.r * lerp(0.35, 1, rr);
      this.sOrb.set(i, hp.x + Math.cos(a) * r, hp.y + 0.1 + Math.sin(a * 2 + p.ph) * 0.18 * r, hp.z + Math.sin(a) * r * 0.7, p.c, oa * (0.65 + 0.35 * Math.sin(t * 3 + p.ph)), p.s);
    });
    this.sOrb.flush();

    // birth sparkles: gather in a spiral, then the new crane takes shape there (step 3)
    for (let ci = 1; ci < list.length; ci++) {
      const c = list[ci], u = (t - (c.spawn - 0.9)) / 0.9;
      v2.set(c.slot.x * this.sx, c.slot.y * this.sy, c.slot.z).normalize(); heroPos(c.spawn, v3).addScaledVector(v2, 0.4);
      for (let j = 0; j < this.K; j++) {
        const idx = (ci - 1) * this.K + j, b = this.bs[idx];
        if (u < 0 || u > 1.3) { this.sBirth.alpha[idx] = 0; continue; }
        const e = eInOut(clamp01(u)), s = 1 - e, th = s * 2.2, cs = Math.cos(th), sn = Math.sin(th);
        this.sBirth.set(idx, v3.x + (b.x * cs - b.z * sn) * s, v3.y + b.y * s, v3.z + (b.x * sn + b.z * cs) * s, b.c, u < 1 ? 0.95 * smooth(clamp01(u * 2)) : 0.95 * (1 - (u - 1) / 0.3), b.s);
      }
    }
    this.sBirth.flush(); this.sTrail.flush();

    // camera: slow approach, then it tilts up to follow the flock
    if (!this.o.ar) {
      const z = this.baseZ * lerp(1.25, 1, eOut(k(0, 3))) * (1 + 0.04 * k(3, 9)), s = smooth(k(9, 15)), h = this.o.camera.height;
      this.camera.position.set(0, h * z + 1.2 * s, z);
      this.camera.lookAt(0, 3.0 * s, -2.0 * s);
    }

    const { titleEl, endEl } = this.o;
    if (titleEl) titleEl.style.opacity = smooth(k(0.3, 1.2)) * (1 - smooth(k(2.4, 3.2)));
    if (endEl) { const e = smooth(k(13.4, 15)); endEl.style.opacity = e; endEl.style.transform = `translateX(-50%) translateY(${(1 - e) * 10}px)`; }
  }
}
