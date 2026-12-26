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
    this.press = 0.35; this.landed = true; this.anc = [x, y]; this.start = [x, y]; this.w = 0; this.body = 0; this.hold = 0; this.area0 = area > 0 ? area : 0; this.areaK = 1; this.areaN = area > 0 ? 1 : 0;
    this.k = 0; this.tProc = t; this.t0 = t;
    this.pos = [x, y]; this.p = 0; this.v = 0; this.vmm = 0; this.L = c.load0 ?? 1; this.arc = 0; this.still = 0;
    this.rPrev = c.R * c.tip; this.dPrev = 0; this.dir = [0.8, 0.6]; this.angPrev = null;
    this.buf = new Float32Array(16 * 1024); this.n = 0;
    this.sbuf = new Float32Array(16 * 128); this.sn = 0;
    eng.beginStroke({ torn: c.dyn ? c.R : 0, tear: c.tear || 0, metal: c.metal || 0, A: c.A, dens: c.dens, wet: c.wet, wk: c.wk, tau: c.tau, lanes: c.lanes, rough: c.rough, aniso: c.aniso, angle: c.angle, seed: c.seed, kasNew: c.nb && c.nb.kasure ? 1 + (c.wild || 0) : 0 });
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
    const pts = this.pts, c0 = this.c;
    while (this.k + 1 < pts.length) {
      const i = this.k, next = i + 2 < pts.length;
      if (!next && !final && now - pts[i + 1].t < 30) break;
      this._curve(pts[Math.max(0, i - 1)], pts[i], pts[i + 1], next ? pts[i + 2] : pts[i + 1], i);
      this.k++;
    }
    const tEnd = now - 16;
    // A busy phone hands moves over late. A finger that was travelling isn't taken to have stopped until it
    // has been quiet for a while (the time is made up then), or every hitch would press a blot into the line.
    const quiet = this.vmm > (c0.feel ? c0.feel.thick : 8) ? 64 : 8;
    if (!final && this.k === pts.length - 1 && tEnd - this.tProc > quiet) {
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
    // The time this stretch took. When a move came late and its time was already spent resting, it still gets
    // the pace the finger really had: squeezed into an instant it would leave hardly any ink (a grey gap).
    const t0 = this.tProc, T = Math.max(P2.t - t0, Math.min(P2.t - P1.t, 50), chord / c.simPerCss / 8, 0.6) / 1000;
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
      if (la > legs && lb > legs && this.arc > 2.5 * c.R && this.arc - (this.cornerArc ?? -1e9) > 1.5 * c.R && (ax * bx + ay * by) / (la * lb) < 0.5 && this.vmm < (c.feel ? c.feel.fast : 250) * 0.6) {
        this._foot(P1.x, P1.y, 0.85); this.cornerArc = this.arc;
      }
    }
    for (let j = 1; j <= n; j++) {
      const q = j === n ? P2 : crPoint(P0, P1, P2, P3, j / n);
      const pr = P1.p < 0 ? -1 : P1.p + (P2.p - P1.p) * (j / n);
      this._sub(q.x, q.y, T / n, pr, null);
    }
    this.tProc = Math.max(t0, P2.t); // back in step with the finger's own clock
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
    const F = c.feel || { thick: 8, fast: 250, min: 0.6, press: 2, wet: 0.5 };
    // the hand moves at screen speed: on a sheet shown small (書初, zoomed out) the same gesture covers far
    // more paper per second, and judging that as "fast" made every stroke thin in the middle with fat ends
    const vThin = this.vmm * Math.pow(Math.min(1, c.ppm / c.simPerCss / 1.44), F.zoomK ?? 0.85);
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
        const t = clamp(Math.log(Math.max(vThin, 0.1) / F.thick) / Math.log(F.fast / F.thick), 0, 1);
        // 右払い keeps its body: heading down-right, speeding up thins it far less (the brush is pressed
        // into the sweep, not lifted), so it can end broad — 左払い still thins as before
        const rd = c.harai ? rightDown(this.dir[0], this.dir[1]) : 0;
        pt = 1 - (1 - F.min) * (1 - (F.rKeep ?? 0.7) * rd) * t * t * (3 - 2 * t);
      }
      pt += (1 - pt) * 0.6 * this.press; // a pressed-down brush doesn't thin out just because the hand speeds up
      pt *= 0.16 + 0.84 * smooth(0, F.inMs ?? 85, this.tProc - this.t0);
      this.p += (pt - this.p) * (1 - Math.exp(-dt / 0.028));
    }
    // 筆の傾き: a brush is held leaning, hairs pointing up and to the left, so where it lands (起筆) and
    // where it is pressed down in place (溜め) the hairs splay along that slant: a slanted, flat-sided
    // mark instead of a round blob. Only there — once the brush travels the footprint rounds again, so
    // a moving stroke's width doesn't depend on its direction.
    const leanMax = F.lean ?? 0.85;
    // only the landing leans (起筆), and only until the brush first leaves the spot: stamping it again at
    // every place a slow finger pauses left a row of knobs on short strokes (濁点, ス's last one)
    if (this.landed && Math.hypot(x1 - this.start[0], y1 - this.start[1]) > Math.max(2.5 * c.simPerCss, 0.12 * c.R)) this.landed = false;
    const pressK = (0.88 + 0.32 * this.press) * Math.pow(this.areaK, 0.8);
    const r0 = c.R * (c.tip * Math.min(1, this.p * 5) + (1 - c.tip) * Math.pow(this.p, 1.15)) * pressK;
    const rd = c.harai ? rightDown(this.dir[0], this.dir[1]) : 0;
    let r, lh = 0; this.full = r0;
    if (lift) { r = lift.r ?? r0; this.w = r; }
    else {
      // 太さはなだらかに: hairs can't spread or close at once, so the width follows the hand over a
      // distance travelled (and, at rest, slowly over time). That is what turns a short stroke into one
      // plump teardrop instead of start, belly and end each with a width of its own.
      const land = F.land ?? 0.55;
      // 止めの玉を作らない: slowing down to stop may swell the line only a little past the body it has drawn;
      // staying put on purpose (hold) opens that limit up again, so 溜め still spreads
      const cap = this.body > 0 ? this.body * ((F.cap ?? 1.12) + 0.9 * smooth(0.25, 0.9, this.hold) + (F.rCap ?? 0.6) * rd * smooth(2.5 * c.R, 9 * c.R, this.arc) * (1 - smooth(0.08, 0.2, this.hold))) : 1e9; // 右払い may keep widening into its blade
      const top = this.landed ? r0 * (land + (1 - land) * smooth(0.25, 0.9, this.hold)) : Math.min(r0, Math.max(cap, c.R * 0.35));
      const up = this.landed ? dt * c.R * 9 : len * (F.gUp ?? 0.32) + dt * c.R * (F.rest ?? 0.3), dn = len * (F.gDn ?? 0.14);
      this.w = clamp(top, this.w - dn, this.w + up); r = this.w;
      if (this.arc > 1.2 * c.R && len > 0) this.body = this.body > 0 ? this.body + (r - this.body) * Math.min(1, len / (3 * c.R)) : r;
      if (this.landed) { lh = r * (F.slant ?? 0.78) * leanMax; if (lh < 0.05 * r) lh = 0; }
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
    if (lh > 0.04 * r) { const ax = this.start[0], ay = this.start[1], bk = F.back ?? 0.1; b[o] = ax - lx * bk; b[o + 1] = ay - ly * bk; b[o + 2] = ax + lx; b[o + 3] = ay + ly; }
    else { b[o] = x0; b[o + 1] = y0; b[o + 2] = x1; b[o + 3] = y1; }
    // 入り: where the brush lands while already moving, a loaded brush still leaves solid ink — give the
    // first stretch more time so it doesn't come out as a soft grey ramp
    const dDep = dt * (1 + (F.inDep ?? 3) * smooth(c.R * 1.5, 0, this.arc));
    b[o + 4] = this.rPrev; b[o + 5] = r; b[o + 6] = lh > 0.04 * r ? -dDep : dDep; b[o + 7] = flow;
    b[o + 8] = this.dPrev; b[o + 9] = dry; b[o + 10] = ang0; b[o + 11] = ang;
    b[o + 12] = this.arc; b[o + 13] = len; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
    this.rPrev = r; this.dPrev = dry; this.angPrev = ang; this.arc += len; this.pos[0] = x1; this.pos[1] = y1; this.tProc += dt * 1000;
  }
  // one slanted footprint pressed in place at (x, y): half-width r, reaching lh down the slant and back·lh up it
  _press(x, y, r, lh, back) {
    const c = this.c, lx = LEAN[0] * lh, ly = LEAN[1] * lh, bk = Math.abs(back);
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf, a = Math.atan2(this.dir[1], this.dir[0]);
    b[o] = x - lx * bk; b[o + 1] = y - ly * bk; b[o + 2] = x + lx; b[o + 3] = y + ly;
    b[o + 4] = back < 0 ? r * 0.72 : r; b[o + 5] = r; b[o + 6] = -0.02; b[o + 7] = c.flow * 0.08;
    b[o + 8] = this.dPrev; b[o + 9] = this.dPrev; b[o + 10] = a; b[o + 11] = a;
    b[o + 12] = this.arc; b[o + 13] = 0; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
  }
  _foot(x, y, k) { const r = Math.max(this.w, this.c.R * 0.3); this._press(x, y, r * (1 - 0.3 * k), r * 0.6 * k, 1); }
  // a step of the lifting brush: its half-width is given, not worked out from pressure
  _tail(x, y, dt, r, p, prog) { this._sub(x, y, dt, -1, { p, prog, r }); }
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
    s[o + 8] = lobes; s[o + 9] = amp; s[o + 10] = c.metal || 0; s[o + 11] = 0;
    const de = c.metal === 3 ? 1 : c.dens; s[o + 12] = c.A[0] * de; s[o + 13] = c.A[1] * de; s[o + 14] = c.A[2] * de; s[o + 15] = c.wetK;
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
    // 払い補助 (option): a gentler flick still counts as はらい, and the tail runs longer
    const H = { thr: c.harai ? 90 : 150 };
    const rdEnd = c.harai && sp > 0 ? rightDown(vx / sp, vy / sp) : 0;
    const Fe = c.feel || {}, r1 = Math.max(this.w, c.R * 0.12), ux = sp > 0 ? vx / sp : 0, uy = sp > 0 ? vy / sp : 0;
    const flick = pts.length > 2 && (spCss > H.thr || (rdEnd > 0.5 && spCss > H.thr * 0.6)) && sp > c.R * (Fe.fThr ?? 3.4);
    if (flick) {
      // はらい・はね: the hand travels on while the brush leaves the paper. The tail's length goes by the
      // stroke's own width (a faster flick runs longer, up to a limit), so it comes to a point near where
      // the hand let go instead of shooting far past it.
      const right = rdEnd > 0.5, len = clamp(sp * (c.harai ? (Fe.tK ?? 0.085) : 0.03), r1 * (c.harai ? (right ? 2 : Fe.tMin ?? 2.6) : 1.2), r1 * (right ? (Fe.tailR ?? 3.4) : (Fe.tail ?? 4)));
      const n = Math.max(6, Math.ceil(len / Math.max(1, r1 * 0.16))), pw = right ? 1.15 : (Fe.tPow ?? 1.0), turn = right ? -(Fe.rTurn ?? 0.22) * rdEnd : 0;
      let ang = Math.atan2(uy, ux), bx = this.pos[0], by = this.pos[1]; const p0 = Math.max(this.p, 0.05), tdt = clamp(len / Math.max(sp, 1) / n, 0.001, 0.012);
      for (let i = 1; i <= n; i++) {
        const k = i / n, w = Math.pow(1 - k, pw); ang += turn / n;
        bx += Math.cos(ang) * len / n; by += Math.sin(ang) * len / n;
        const off = right ? r1 * 0.9 * (1 - w) : 0; // 右払い: the lower edge runs on straight
        this._tail(bx - Math.sin(ang) * off, by + Math.cos(ang) * off, tdt, Math.max(r1 * w, 0.02 * r1), p0 * w, k * (right ? 0.5 : 0.75));
      }
      this._splatter(ux, uy, spCss, this.pos[0], this.pos[1], 1);
    } else {
      // 止め: the brush settles along its slant and lifts. No wider than the stroke it ends, plus a little.
      const dot = this.arc < c.R * 0.6; // 点: a tap drops the whole belly of the brush, however briefly
      const w = Math.max(this.w, c.R * 0.3 * (0.6 + 0.4 * this.press), dot ? Math.max((this.full || 0) * 0.85, c.R * 0.42) : 0), lh = w * (Fe.stop ?? 0.12), [x, y] = this.pos;
      if (dot) this._press(this.start[0], this.start[1], w, w * 0.45, -0.5); // 点
      else this._press(x, y, w * (Fe.stopW ?? 1.0), lh, Fe.stopB ?? 0.2);
    }
    if (c.fxPlay) this._fxDue(true);
    this._flush();
    this.e.endStroke();
  }
}
