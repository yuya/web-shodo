/* ============================================================
   筆 — turns pointer samples into brush segments
   pressure from the pen, or from hand speed (slow = pressed, fast = light)
   押し込み: holding still presses the brush down (finger, mouse button, pen alike);
   it eases off as the brush travels. A finger's contact size adds to it where the device reports it.
   起筆: the tip lands first and spreads; 止め / はらい / はね from the lift
   ============================================================ */
function crPoint(P0, P1, P2, P3, s) {
  const d = (a, b) => Math.sqrt(Math.hypot(b.x - a.x, b.y - a.y)) || 1e-3;
  const t1 = d(P0, P1), t2 = t1 + d(P1, P2), t3 = t2 + d(P2, P3), t = t1 + s * (t2 - t1);
  const L = (A, B, ta, tb) => { const k = (t - ta) / (tb - ta); return { x: A.x + (B.x - A.x) * k, y: A.y + (B.y - A.y) * k }; };
  const A1 = L(P0, P1, 0, t1), A2 = L(P1, P2, t1, t2), A3 = L(P2, P3, t2, t3);
  const B1 = L(A1, A2, 0, t2), B2 = L(A2, A3, t1, t3);
  return L(B1, B2, t1, t2);
}

// 右払い: how much a direction heads down to the right (0..1, full between ~15° and ~60° below horizontal)
const rightDown = (ux, uy) => { if (ux <= 0) return 0; const a = Math.atan2(uy, ux) * 180 / Math.PI; return clamp(Math.min(a / 15, (80 - a) / 20), 0, 1); };
const LEAN = [Math.cos(0.8), Math.sin(0.8)]; // the slant of a leaning brush on the paper (≈46°, down to the right)

class Brush {
  constructor(eng, c, x, y, t, pr, area) {
    this.e = eng; this.c = c;
    this.pts = [{ x, y, t, p: pr }];
    this.press = 0.35; this.lean = 1; this.rampFrom = null; this.ramp = 0; this.anc = [x, y]; this.start = [x, y]; this.hold = 0; this.area0 = area > 0 ? area : 0; this.areaK = 1; this.areaN = area > 0 ? 1 : 0;
    this.k = 0; this.tProc = t; this.t0 = t;
    this.pos = [x, y]; this.p = 0; this.v = 0; this.vmm = 0; this.L = c.load0 ?? 1; this.arc = 0; this.still = 0;
    this.rPrev = c.R * c.tip; this.dPrev = 0; this.dir = [0.8, 0.6]; this.angPrev = null;
    this.buf = new Float32Array(16 * 1024); this.n = 0;
    this.sbuf = new Float32Array(16 * 128); this.sn = 0;
    eng.beginStroke({ A: c.A, dens: c.dens, wet: c.wet, wk: c.wk, tau: c.tau, lanes: c.lanes, rough: c.rough, aniso: c.aniso, angle: c.angle, seed: c.seed });
    // a replay re-plays the recorded drops and splashes (c.fxPlay) instead of rolling new ones
    this.fxi = 0;
    if (!c.fxPlay && c.dropChance > 0 && c.rand() < c.dropChance) this._drop();
  }
  // contact diameter (css px) relative to how the finger first landed; 1 when the device gives none
  touchSize(d) {
    if (!(d > 1)) return;
    if (this.areaN < 4) { this.area0 = this.areaN ? Math.min(this.area0 || d, d) : d; this.areaN++; return; }
    if (this.area0 > 1) this.areaK = clamp(d / this.area0, 0.7, 1.7);
  }
  add(x, y, t, pr) {
    const last = this.pts[this.pts.length - 1];
    if (Math.abs(x - last.x) + Math.abs(y - last.y) < 0.05) { last.p = pr; return; }
    if (t <= last.t) t = last.t + 0.25;
    this.pts.push({ x, y, t, p: pr });
  }
  update(now, final) {
    const pts = this.pts;
    while (this.k + 1 < pts.length) {
      const i = this.k, next = i + 2 < pts.length;
      if (!next && !final && now - pts[i + 1].t < 30) break;
      this._curve(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], next ? pts[i + 2] : pts[i + 1], i);
      this.k++;
    }
    const tEnd = now - 16;
    if (!final && this.k === pts.length - 1 && tEnd - this.tProc > 8) {
      // resting on the paper: ink keeps flowing into it
      let rest = Math.min(tEnd - this.tProc, 120) / 1000;
      if (tEnd - this.tProc > 120) this.tProc = tEnd - 120;
      while (rest > 1e-4) { const dt = Math.min(rest, 1 / 120); this._sub(this.pos[0], this.pos[1], dt, pts[pts.length - 1].p, null); rest -= dt; }
    }
    this._flush();
  }
  _curve(P0, P1, P2, P3, i) {
    const c = this.c, chord = Math.hypot(P2.x - P1.x, P2.y - P1.y);
    const maxStep = Math.max(1.2, 0.33 * this.rPrev);
    const n = clamp(Math.ceil(chord / maxStep), 1, 160);
    const T = Math.max(P2.t - this.tProc, 0.6) / 1000;
    // a sharp, fast turn flings ink outward (はね)
    if (i > 0 && c.splat > 0 && this.L > 0.45) {
      const ax = P1.x - P0.x, ay = P1.y - P0.y, bx = P2.x - P1.x, by = P2.y - P1.y;
      const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      if (la > 2 && lb > 2) {
        const cos = (ax * bx + ay * by) / (la * lb), sp = lb / T / c.simPerCss;
        if (cos < 0.35 && sp > 1100 && c.rand() < 0.6) this._splatter(ax / la, ay / la, sp * 0.8, P1.x, P1.y, 0.5);
      }
    }
    // 転折: a sharp turn (the shoulder of 口・月) is made by pressing the leaning brush at the corner,
    // which squares it off instead of rounding it
    if (i > 0) {
      const ax = P1.x - P0.x, ay = P1.y - P0.y, bx = P2.x - P1.x, by = P2.y - P1.y, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      // only a real corner: both legs long enough (a slow finger's jitter makes sharp angles between tiny
      // steps), and not again right after one — each extra footprint adds ink and water
      const legs = 0.3 * c.R;
      if (la > legs && lb > legs && this.arc - (this.cornerArc ?? -1e9) > 1.5 * c.R && (ax * bx + ay * by) / (la * lb) < 0.5 && this.vmm < (c.feel ? c.feel.fast : 250) * 0.6) {
        this._foot(P1.x, P1.y, 0.85); this.cornerArc = this.arc;
      }
    }
    for (let j = 1; j <= n; j++) {
      const q = j === n ? P2 : crPoint(P0, P1, P2, P3, j / n);
      const pr = P1.p < 0 ? -1 : P1.p + (P2.p - P1.p) * (j / n);
      this._sub(q.x, q.y, T / n, pr, null);
    }
  }
  _fxDue(all) {
    const f = this.c.fxPlay, k = this.c.ppm;
    while (f && this.fxi < f.length && (all || f[this.fxi][9] <= this.tProc - this.t0)) {
      const e = f[this.fxi++]; this._spl(e[0] * k, e[1] * k, e[2] * k, e[3] * k, e[4] * k, e[5], e[6], e[7], e[8], e[10]);
    }
  }
  _sub(x1, y1, dt, penP, lift) {
    const c = this.c, x0 = this.pos[0], y0 = this.pos[1];
    if (c.fxPlay) this._fxDue(false);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    const vCss = len / Math.max(dt, 1e-4) / c.simPerCss;
    this.v += (vCss - this.v) * (1 - Math.exp(-dt / 0.03));
    const vMm = len / Math.max(dt, 1e-4) / c.ppm; // speed on the paper itself, mm/s
    this.vmm += (vMm - this.vmm) * (1 - Math.exp(-dt / 0.03));
    const F = c.feel || { thick: 8, fast: 250, min: 0.45, press: 1.6, wet: 0.5 };
    if (len > 1e-3) this.dir = [dx / len, dy / len];
    // stroke direction as an angle at each end of the segment: the start takes the previous
    // segment's direction, so neighbours agree where they meet and かすれ streaks run on unbroken
    let ang = Math.atan2(this.dir[1], this.dir[0]);
    if (this.angPrev !== null) { while (ang - this.angPrev > Math.PI) ang -= 2 * Math.PI; while (ang - this.angPrev < -Math.PI) ang += 2 * Math.PI; }
    const ang0 = this.angPrev === null ? ang : this.angPrev;
    this.still = this.vmm < F.thick * 0.75 ? this.still + dt : Math.max(0, this.still - dt * 4);
    // 押し込み: builds while the brush stays put (a finger always wobbles a little, so "put" means
    // within ~4 css px of where it settled), full in ~0.9 s; released only by distance travelled,
    // so a 溜め before a はらい carries into the sweep and tapers along it
    if (Math.hypot(x1 - this.anc[0], y1 - this.anc[1]) > 4 * c.simPerCss) { this.anc[0] = x1; this.anc[1] = y1; this.hold = 0; }
    else this.hold += dt;
    if (this.hold > 0.06) this.press = Math.min(1, this.press + dt / F.press);
    else this.press *= Math.exp(-len / (c.R * 16 + 1));
    if (lift) this.p = lift.p;
    else {
      let pt;
      if (c.pen && penP >= 0) pt = Math.pow(clamp(penP, 0, 1), 0.85) * (1 - 0.2 * smooth(300, 2000, this.v));
      else {
        // full width at F.thick mm/s and slower, thinnest (F.min) at F.fast and faster, eased on a log scale
        const t = clamp(Math.log(Math.max(this.vmm, 0.1) / F.thick) / Math.log(F.fast / F.thick), 0, 1);
        // 右払い keeps its body: heading down-right, speeding up thins it far less (the brush is pressed
        // into the sweep, not lifted), so it can end broad — 左払い still thins as before
        const rd = c.harai ? rightDown(this.dir[0], this.dir[1]) : 0;
        pt = 1 - (1 - F.min) * (1 - (F.rKeep ?? 0.7) * rd) * t * t * (3 - 2 * t);
      }
      pt += (1 - pt) * 0.6 * this.press; // a pressed-down brush doesn't thin out just because the hand speeds up
      pt *= 0.16 + 0.84 * smooth(0, 95, this.tProc - this.t0);
      this.p += (pt - this.p) * (1 - Math.exp(-dt / 0.028));
    }
    // 筆の傾き: a brush is held leaning, hairs pointing up and to the left, so where it lands (起筆) and
    // where it is pressed down in place (溜め) the hairs splay along that slant: a slanted, flat-sided
    // mark instead of a round blob. Only there — once the brush travels the footprint rounds again, so
    // a moving stroke's width doesn't depend on its direction.
    const leanMax = F.lean ?? 0.85;
    // mid-stroke only a real 溜め (a deliberate stop) leans the brush again, not a brief hesitation
    const leanAfter = this.arc < c.R * 2 ? 0.06 : 0.25;
    if (this.hold > leanAfter) this.lean += (1 - this.lean) * (1 - Math.exp(-dt / (this.arc < c.R * 2 ? 0.2 : 0.4)));
    else this.lean *= Math.exp(-len / (c.R * 1.4 + 1));
    const pressK = (0.88 + 0.32 * this.press) * Math.pow(this.areaK, 0.8);
    const r0 = c.R * (c.tip * Math.min(1, this.p * 5) + (1 - c.tip) * Math.pow(this.p, 1.15)) * pressK;
    // resting (or barely moving): the footprint is a stadium along the slant; moving: the usual round sweep
    const resting = len < 0.12 * r0 && (this.arc < c.R * 1.5 || this.hold > 0.25), la = resting ? leanMax * this.lean : 0;
    // resting: a long, narrow slanted footprint (about as wide across the stroke as the stroke itself,
    // so no knob sticks out); leaving it, the round body grows back over ~0.7 radius of travel, which
    // keeps the slanted cut of the start instead of capping it with a circle
    let r, lh;
    if (la > 0) { r = r0 * (1 - 0.55 * la); lh = r0 * 0.9 * la; this.rampFrom = r; this.ramp = 0; }
    else {
      lh = 0; r = r0;
      if (this.rampFrom != null) {
        this.ramp += len; const k = Math.min(1, this.ramp / (0.7 * r0));
        r = this.rampFrom + (r0 - this.rampFrom) * k * k * (3 - 2 * k);
        if (k >= 1) this.rampFrom = null;
      }
    }
    const dry = clamp(c.kas * (0.8 * smooth(520, 2500, this.v) + 1.2 * smooth(0.4, 0.02, this.L)) + (lift ? lift.prog * 0.6 : 0) - 0.04, 0, 1);
    // a brush resting in one place keeps feeding ink into the paper; F.wet sets how fast that pool grows
    // …but the pool stops spreading after a moment, so a long 溜め doesn't grow into a round puddle
    const flow = c.flow * (0.18 + 0.82 * Math.pow(this.L, 0.7)) * (0.5 + 0.5 * this.p) * (F.wet + (1 - F.wet) * smooth(0, F.thick, this.vmm)) * (len < 0.12 * c.R ? 0.06 + 0.94 * Math.exp(-this.still / 0.12) : 1); // resting: water stops coming almost at once, so a 溜め doesn't bleed a grey ring
    const mm2 = (2 * r * len + Math.PI * r * r * dt * 2.2) / (c.ppm * c.ppm);
    this.L = Math.max(0, this.L - mm2 * (0.35 + 0.65 * flow / c.flow) / c.cap);
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf;
    const lx = LEAN[0] * lh, ly = LEAN[1] * lh;
    // resting footprints sit on the settled point, not on every wobble of the finger: piling up shifted
    // copies would blur the edge into a grey fringe
    if (lh > 0.04 * r) { const ax = this.anc[0], ay = this.anc[1]; b[o] = ax - lx; b[o + 1] = ay - ly; b[o + 2] = ax + lx; b[o + 3] = ay + ly; }
    else { b[o] = x0; b[o + 1] = y0; b[o + 2] = x1; b[o + 3] = y1; }
    // 入り: where the brush lands while already moving, a loaded brush still leaves solid ink — give the
    // first stretch more time so it doesn't come out as a soft grey ramp
    const dDep = dt * (1 + (F.inDep ?? 3) * smooth(c.R * 1.5, 0, this.arc));
    b[o + 4] = this.rPrev; b[o + 5] = r; b[o + 6] = lh > 0.04 * r ? -dDep : dDep; b[o + 7] = flow;
    b[o + 8] = this.dPrev; b[o + 9] = dry; b[o + 10] = ang0; b[o + 11] = ang;
    b[o + 12] = this.arc; b[o + 13] = len; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
    this.rPrev = r; this.ext = Math.max(this.ext || 0, r + lh); this.dPrev = dry; this.angPrev = ang; this.arc += len; this.pos[0] = x1; this.pos[1] = y1; this.tProc += dt * 1000;
  }
  // one slanted footprint at (x, y): the leaning brush pressed in place (strength k ≤ 1)
  _foot(x, y, k) {
    const c = this.c, r0 = Math.max(this.rPrev, c.R * 0.3);
    const r = r0 * (1 - 0.55 * k), lh = r0 * 0.9 * k, lx = LEAN[0] * lh, ly = LEAN[1] * lh;
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf, a = Math.atan2(this.dir[1], this.dir[0]);
    b[o] = x - lx; b[o + 1] = y - ly; b[o + 2] = x + lx; b[o + 3] = y + ly;
    b[o + 4] = r; b[o + 5] = r; b[o + 6] = -0.02; b[o + 7] = c.flow * 0.08;
    b[o + 8] = this.dPrev; b[o + 9] = this.dPrev; b[o + 10] = a; b[o + 11] = a;
    b[o + 12] = this.arc; b[o + 13] = 0; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
  }
  // a pressed-in-place oval of half-width r, stretched ±lh along the slant
  _dab(x, y, r, lh) {
    const c = this.c, lx = LEAN[0] * lh, ly = LEAN[1] * lh;
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf, a = Math.atan2(LEAN[1], LEAN[0]);
    b[o] = x - lx; b[o + 1] = y - ly; b[o + 2] = x + lx; b[o + 3] = y + ly;
    b[o + 4] = r; b[o + 5] = r; b[o + 6] = -0.03; b[o + 7] = c.flow * 0.1;
    b[o + 8] = 0; b[o + 9] = 0; b[o + 10] = a; b[o + 11] = a;
    b[o + 12] = this.arc; b[o + 13] = 0; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
  }
  // a pressed-in-place tapered capsule from (x0, y0) radius r0 to (x1, y1) radius r1
  _taper(x0, y0, r0, x1, y1, r1) {
    const c = this.c, a = Math.atan2(y1 - y0, x1 - x0);
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf;
    b[o] = x0; b[o + 1] = y0; b[o + 2] = x1; b[o + 3] = y1;
    b[o + 4] = r0; b[o + 5] = r1; b[o + 6] = -0.03; b[o + 7] = c.flow * 0.1;
    b[o + 8] = 0; b[o + 9] = 0; b[o + 10] = a; b[o + 11] = a;
    b[o + 12] = this.arc; b[o + 13] = 0; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
  }
  _flush() {
    if (this.n) { this.e.stamp(this.buf, this.n); this.n = 0; }
    if (this.sn) { this.e.splat(this.sbuf, this.sn); this.sn = 0; }
  }
  _spl(x0, y0, x1, y1, r, water, crisp, lobes, amp, seed) {
    if (this.sn >= 128) return;
    const c = this.c, o = this.sn * 16, s = this.sbuf, sv = seed ?? c.rand();
    // 書き順の記録: every drop and splash is logged (paper mm, ms into the stroke, its shape) so a replay shows the same ones
    if (this.fxLog && this.fxLog.length < 200) { const k = 1 / c.ppm; this.fxLog.push([x0 * k, y0 * k, x1 * k, y1 * k, r * k, water, crisp, lobes, amp, this.tProc - this.t0, sv]); }
    s[o] = x0; s[o + 1] = y0; s[o + 2] = x1; s[o + 3] = y1;
    s[o + 4] = r; s[o + 5] = water; s[o + 6] = crisp; s[o + 7] = sv;
    s[o + 8] = lobes; s[o + 9] = amp; s[o + 10] = 0; s[o + 11] = 0;
    s[o + 12] = c.A[0] * c.dens; s[o + 13] = c.A[1] * c.dens; s[o + 14] = c.A[2] * c.dens; s[o + 15] = c.wetK;
    this.sn++;
  }
  /* 墨だれ: a drop falls from the loaded brush as it reaches the paper */
  _drop() {
    const c = this.c, R = c.R, rnd = c.rand;
    const a = rnd() * Math.PI * 2, dist = R * (1.5 + rnd() * 3.2);
    const x = this.pos[0] + Math.cos(a) * dist, y = this.pos[1] + Math.sin(a) * dist;
    const r = Math.min(R * (0.2 + 0.2 * rnd()), 6.5 * c.ppm);
    this._spl(x, y, x + 0.01, y, r, 1.7 + rnd() * 0.8, 0.95, 7 + Math.floor(rnd() * 5), 0.05 + 0.08 * rnd());
    const sat = Math.floor(rnd() * 5);
    for (let i = 0; i < sat; i++) {
      const b = rnd() * Math.PI * 2, d = r * (1.35 + rnd() * 1.6), rs = r * (0.07 + 0.14 * rnd());
      this._spl(x + Math.cos(b) * d, y + Math.sin(b) * d, x + Math.cos(b) * (d + rs * 1.5), y + Math.sin(b) * (d + rs * 1.5), rs, 1.1, 0.9, 5, 0.05);
    }
  }
  /* 飛沫: droplets flung off a fast, loaded brush */
  _splatter(ux, uy, spCss, px, py, scale) {
    const c = this.c, R = c.R, rnd = c.rand;
    if (c.fxPlay) return;
    const s = clamp((spCss - 650) / 900, 0, 1) * c.splat * clamp(this.L * 1.5, 0, 1) * (scale || 1);
    if (s < 0.03) return;
    const n = Math.round(s * (3 + rnd() * 10));
    for (let i = 0; i < n; i++) {
      const ang = (rnd() - 0.5) * 0.75 + (rnd() - 0.5) * 0.35;
      const ca = Math.cos(ang), sa = Math.sin(ang), dx = ux * ca - uy * sa, dy = ux * sa + uy * ca;
      const size = R * (0.025 + 0.15 * Math.pow(rnd(), 2.4)) * (0.7 + 0.6 * s);
      const dist = R * (0.5 + 3.8 * Math.pow(rnd(), 1.35)) * (0.7 + s) * (1.3 - Math.min(1, size / (0.18 * R)) * 0.55);
      const x = px + dx * dist, y = py + dy * dist, el = size * (0.25 + 1.8 * rnd() * s);
      this._spl(x - dx * el * 0.5, y - dy * el * 0.5, x + dx * el * 0.5, y + dy * el * 0.5, Math.max(size, 0.6), 0.9 + rnd() * 0.8, 0.92, 5 + Math.floor(rnd() * 4), 0.05 + 0.09 * rnd());
      if (rnd() < 0.45) {
        const d2 = size * (2.2 + rnd() * 4), rs = Math.max(0.5, size * (0.22 + 0.3 * rnd()));
        this._spl(x + dx * d2, y + dy * d2, x + dx * (d2 + rs), y + dy * (d2 + rs), rs, 0.9, 0.9, 5, 0.04);
      }
    }
  }
  end(t) {
    this.update(t, true);
    const pts = this.pts, last = pts[pts.length - 1], c = this.c;
    let j = pts.length - 1; while (j > 0 && last.t - pts[j - 1].t < 45) j--;
    const a = pts[j], dtv = Math.max(8, last.t - a.t);
    let vx = (last.x - a.x) / dtv * 1000, vy = (last.y - a.y) / dtv * 1000;
    if (t - last.t > 70) vx = vy = 0;
    const sp = Math.hypot(vx, vy), spCss = sp / c.simPerCss;
    const dt = 1 / 240;
    // 払い補助 (option): a gentler flick still counts as はらい, and the tail runs longer and tapers slower
    let stopped = false;
    const H = c.harai ? { thr: 90, T: 0.2, vk: 0.09, pk: 0.05 } : { thr: 150, T: 0.12, vk: 0.05, pk: 0.024 };
    const rdEnd = c.harai && sp > 0 ? rightDown(vx / sp, vy / sp) : 0;
    if (rdEnd > 0.5 && spCss > H.thr * 0.6 && pts.length > 2) {
      // 右払い: the brush stays pressed as it slides out, then lifts over about two widths of travel. Its
      // lower edge runs on straight while the upper edge comes down to meet it: a broad blade with a
      // sharp tip, not a thin tail. The tip turns a little toward the horizontal, as the wrist turns out.
      const p0 = Math.max(this.p, 0.05), ux = vx / sp, uy = vy / sp;
      let bx = this.pos[0], by = this.pos[1], p = p0, T = 0;
      const Fe = c.feel || {}, Th = 0.03, Tend = Th + (Fe.rLen ?? 0.2) - 0.03, turn = -(Fe.rTurn ?? 0.22) * rdEnd;
      let ang = Math.atan2(vy, vx), v = Math.max(sp, c.R * 14);
      while (T < Tend) {
        v *= Math.exp(-dt / 0.3);
        const k = T < Th ? 0 : (T - Th) / (Tend - Th);
        p = p0 * Math.pow(1 - k, 1.25);
        if (k > 0) ang += turn * dt / (Tend - Th);
        bx += Math.cos(ang) * v * dt; by += Math.sin(ang) * v * dt;
        const nx = -Math.sin(ang), ny = Math.cos(ang), off = c.R * 0.95 * (p0 - p); // toward the lower edge
        this._sub(bx + nx * off, by + ny * off, dt, -1, { p: Math.max(p, 0.02), prog: k * 0.8 });
        T += dt;
      }
      this._splatter(ux, uy, spCss, this.pos[0], this.pos[1], 1);
    } else if (spCss > H.thr && pts.length > 2) {
      // はらい: the hand travels on while the brush leaves the paper
      const p0 = Math.max(this.p, 0.05), ux = vx / sp, uy = vy / sp;
      let x = this.pos[0], y = this.pos[1], p = p0, T = 0;
      while (T < H.T && p > 0.025) {
        const k = Math.exp(-dt / H.vk); vx *= k; vy *= k;
        x += vx * dt; y += vy * dt; p *= Math.exp(-dt / H.pk);
        this._sub(x, y, dt, -1, { p, prog: 1 - p / p0 });
        T += dt;
      }
      this._splatter(ux, uy, spCss, this.pos[0], this.pos[1], 1);
    } else {
      // 止め: the brush lifts straight up
      stopped = true;
      let p = this.p; const p0 = Math.max(p, 0.05);
      for (let i = 0; i < 9; i++) { p *= 0.72; this._sub(this.pos[0], this.pos[1], dt, -1, { p, prog: 1 - p / p0 }); }
    }
    // 点: the brush was pressed and lifted without travelling (ご's dots, 心's dots). The resting footprint
    // alone is a thin slanted capsule; a real dab spreads into a plump oval along the same slant.
    const base = Math.max(this.ext || 0, c.R * 0.5 * (0.6 + 0.4 * this.press)); // the footprint's reach while pressed
    if (this.arc < c.R * 0.6) {
      this._dab(this.anc[0], this.anc[1], base * 0.74, base * 0.26);
    } else if (stopped && this.arc < c.R * 6) {
      // a short stroke that stops (ス's last stroke, 濁点, the dots of 心): a brush gives a plump teardrop,
      // narrower where it lands and full where it rests, not the uneven run of footprints it leaves alone
      const [sx, sy] = this.start, [ex, ey] = this.pos;
      this._taper(sx, sy, base * 0.42, ex, ey, base * 0.9);
    }
    if (c.fxPlay) this._fxDue(true);
    this._flush();
    this.e.endStroke();
  }
}
