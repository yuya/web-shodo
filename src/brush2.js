/* ============================================================
   新型の筆 — the second drawing mode. The first one (Brush) stays exactly as it was; every change here
   hangs on its own switch in c.nb, so each can be tried alone:
     tome 止めの形   range 太い細いの幅   iri 入筆   harai 左払い・はねの先   migi 右払い   kado 転折の肩
     kasure かすれ   tilt ペンの傾き   (ink 墨の減り, kuro 重なり, teri 照り are handled by the page and the engine)
   ============================================================ */
const NB_KEYS = ['tome', 'range', 'iri', 'harai', 'migi', 'kado', 'ink', 'kasure', 'kuro', 'teri', 'tilt'];
const makeBrush = (e, c, ...a) => c.nb && c.dyn ? new Brush3(e, c, ...a) : c.nb ? new Brush2(e, c, ...a) : new Brush(e, c, ...a);

class Brush2 extends Brush {
  constructor(eng, c, x, y, t, pr, area) {
    super(eng, c, x, y, t, pr, area);
    this.nb = c.nb; this.lean = LEAN; this.tk = 0; this.trail = []; this.edgeAt = null; this.edgeT = 0; this.landInk = false; this.dryNow = 0; this.turn = 0; this.rdRun = 0; this.rdNow = 0; this.bend = 0;
    if (this.nb.kasure) this.dPrev = clamp(c.kas * 1.15 * Math.pow(smooth(c.long ? 0.45 : 0.62, 0, this.L), 1.2), 0, 1); // a dry brush lands dry, not with a black dot
    if (this.nb.iri) { this.w = this.rPrev = c.R * 0.48; this.p = 0.5; }
  }
  // Apple Pencil: how far it lies down (0 upright … 1 flat) and which way (radians on the page)
  tilt(k, az) {
    if (!this.nb.tilt) return;
    this.tk = clamp(k, 0, 1);
    const m = this.tk, x = LEAN[0] * (1 - m) + Math.cos(az) * m, y = LEAN[1] * (1 - m) + Math.sin(az) * m, l = Math.hypot(x, y);
    if (l > 0.2) this.lean = [x / l, y / l];
  }
  // a slanted flat edge across the stroke at (x, y): as wide as the stroke (half-width w), its corner
  // reaching out along the slant. This is what a leaning brush leaves where it is set down or stopped.
  _edge(x, y, w, reach) {
    const L = this.lean, s = Math.abs(this.dir[0] * L[1] - this.dir[1] * L[0]), rr = w * 0.5, h = (w - rr) * (s > 0.45 ? 1 / s : 1), r0 = w * 0.96;
    reach = Math.min(reach, Math.max(0.5, (w - rr + 6 * this.c.simPerCss) / h)); // the corner stands out by a few points at most: in proportion, a thick brush grew a knob
    // each corner grows out of the body in one taper, so it reads as an angle and not as a knob
    this._cap(x, y, x + L[0] * h * reach, y + L[1] * h * reach, r0, rr);
    this._cap(x, y, x - L[0] * h * 0.9, y - L[1] * h * 0.9, r0, rr);
  }
  _cap(x0, y0, x1, y1, r0, r1) {
    const c = this.c; if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf, a = Math.atan2(this.dir[1], this.dir[0]);
    b[o] = x0; b[o + 1] = y0; b[o + 2] = x1; b[o + 3] = y1; b[o + 4] = r0; b[o + 5] = r1; b[o + 6] = -0.02; b[o + 7] = c.flow * 0.06;
    b[o + 8] = b[o + 9] = this.dPrev; b[o + 10] = b[o + 11] = a; b[o + 12] = this.arc; b[o + 13] = 0; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
  }
  // 転折: the old corner footprint gives way to the shoulder below when that is on
  _foot(x, y, k) { if (!this.nb.kado) super._foot(x, y, k); }
  // 転折の肩: looks back over the last stretch; where the line turned hard within about a brush's width,
  // the outer corner is filled out the way a brush pressed there again squares it off
  _corner() {
    const T = this.trail, R = this.c.R, W = Math.max(this.w, R * 0.3), at = (a) => { let i = T.length - 1; while (i > 0 && T[i][2] > a) i--; return T[i]; };
    const A = this.arc; if (A < 3.2 * W || A - (this.cornerArc ?? -1e9) < 2.5 * W) return;
    const p0 = at(A - 2.6 * W), p1 = at(A - 1.5 * W), p2 = at(A - 0.55 * W), p3 = T[T.length - 1];
    const ax = p1[0] - p0[0], ay = p1[1] - p0[1], bx = p3[0] - p2[0], by = p3[1] - p2[1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    if (la < 0.5 * W || lb < 0.25 * W) return;
    const u = [ax / la, ay / la], v = [bx / lb, by / lb], cos = u[0] * v[0] + u[1] * v[1], cr = u[0] * v[1] - u[1] * v[0];
    if (cos > 0.42 || cos < -0.6 || Math.abs(cr) < 0.5) return;
    const t = ((p3[0] - p0[0]) * v[1] - (p3[1] - p0[1]) * v[0]) / cr, X = p0[0] + u[0] * t, Y = p0[1] + u[1] * t; // where the two legs would meet
    let d = 1e9, Q = p3; for (const q of T) if (q[2] > A - 2.6 * W) { const e = Math.hypot(q[0] - X, q[1] - Y); if (e < d) { d = e; Q = q; } }
    if (d > 0.6 * W) return; // a round bend, not a corner
    this.cornerArc = A;
    // from the line itself out to the corner in one taper; the rounder the turn was written, the less it is filled
    const ox = u[0] - v[0] * 0.55, oy = u[1] - v[1] * 0.55, rr = W * 0.48, k = Math.min((W - rr) * (1.05 - 0.8 * d / W), (1.14 * W - rr) / Math.hypot(ox, oy)); // out to the side more than back up
    this._cap(Q[0], Q[1], X + ox * k, Y + oy * k, W * 0.95, rr);
  }
  _sub(x1, y1, dt, penP, lift) {
    const c = this.c, nb = this.nb, W = c.wild || 0, x0 = this.pos[0], y0 = this.pos[1];
    if (c.fxPlay) this._fxDue(false);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy);
    this.v += (len / Math.max(dt, 1e-4) / c.simPerCss - this.v) * (1 - Math.exp(-dt / 0.03));
    this.vmm += (len / Math.max(dt, 1e-4) / c.ppm - this.vmm) * (1 - Math.exp(-dt / 0.03));
    const F = c.feel, vThin = this.vmm * Math.pow(Math.min(1, c.ppm / c.simPerCss / 1.44), 0.85);
    if (len > 1e-3) this.dir = [dx / len, dy / len];
    let ang = Math.atan2(this.dir[1], this.dir[0]);
    if (this.angPrev !== null) { while (ang - this.angPrev > Math.PI) ang -= 2 * Math.PI; while (ang - this.angPrev < -Math.PI) ang += 2 * Math.PI; }
    const ang0 = this.angPrev === null ? ang : this.angPrev;
    this.still = this.vmm < F.thick * 0.75 ? this.still + dt : Math.max(0, this.still - dt * 4);
    if (Math.hypot(x1 - this.anc[0], y1 - this.anc[1]) > 4 * c.simPerCss) { this.anc[0] = x1; this.anc[1] = y1; this.hold = 0; } else this.hold += dt;
    if (this.hold > 0.06) this.press = Math.min(1, this.press + dt / F.press); else this.press *= Math.exp(-len / (c.R * 16 + 1));
    // 右払い is a long run down to the right that goes straight or flattens out. The shoulder of あ・の・わ also
    // heads that way for a moment, but while curling round clockwise: that is a bend, and must not be fattened.
    // Nor the bottom of し・ひ・C, which flattens out far more tightly than a sweep does.
    if (len > 0) {
      const w = Math.min(1, len / (2 * c.R)), raw = rightDown(this.dir[0], this.dir[1]);
      this.turn += (clamp((ang - ang0) / len * c.R, -2, 2) - this.turn) * w;
      this.rdRun = raw > 0.3 ? this.rdRun + len : Math.max(0, this.rdRun - 3 * len);
      this.bend = Math.max(Math.abs(this.turn), this.bend * Math.exp(-len / (4 * c.R))); // still coming out of a tight curve (the middle of S)
      const want = raw * (1 - smooth(0.05, 0.2, this.turn)) * (1 - smooth(0.12, 0.26, this.bend)) * smooth(0.8 * c.R, 2.5 * c.R, this.rdRun);
      this.rdNow += (want - this.rdNow) * Math.min(1, len / (1.2 * c.R)); // eased, so a trembling finger doesn't flicker the width
    }
    const rd = c.harai ? this.rdNow : 0;
    // 太い細いの幅: long strokes may thin to about a third; short ones keep the sturdier body
    const wide = nb.range ? smooth(2 * c.R, 6 * c.R, this.arc) : 0, min = F.min + (Math.min(F.min, 0.36 + 0.24 * W) - F.min) * wide;
    if (lift) this.p = lift.p;
    else {
      let pt;
      if (c.pen && penP >= 0) pt = Math.pow(clamp(penP, 0, 1), 0.85) * (1 - 0.2 * smooth(300, 2000, this.v));
      else { const t = clamp(Math.log(Math.max(vThin, 0.1) / F.thick) / Math.log(F.fast / F.thick), 0, 1); pt = 1 - (1 - min) * (1 - F.rKeep * rd) * t * t * (3 - 2 * t); }
      pt += (1 - pt) * 0.6 * this.press;
      pt *= nb.iri ? 0.6 + 0.4 * smooth(0, 60, this.tProc - this.t0) : 0.16 + 0.84 * smooth(0, 85, this.tProc - this.t0);
      this.p += (pt - this.p) * (1 - Math.exp(-dt / 0.028));
    }
    if (this.landed && Math.hypot(x1 - this.start[0], y1 - this.start[1]) > Math.max(2.5 * c.simPerCss, 0.12 * c.R)) {
      this.landed = false;
      if (nb.iri && !this.landInk) { this._edge(this.start[0], this.start[1], this.w * 0.9, 0.8); this.landInk = true; } // moved off at once: the tip still leaves its slant
    }
    const r0 = c.R * (c.tip * Math.min(1, this.p * 5) + (1 - c.tip) * Math.pow(this.p, 1.15)) * (0.88 + 0.32 * this.press) * Math.pow(this.areaK, 0.8) * (1 + 0.7 * this.tk);
    let r, lh = 0; this.full = r0;
    if (lift) { r = lift.r; this.w = r; }
    else {
      const open = smooth(0.25, 0.9, this.hold), body = this.body;
      // 止め: with the new stop, resting presses the slant out (below) and the width itself hardly grows
      const grow = nb.tome && this.arc > 1.5 * c.R ? 0.3 * smooth(0.5, 1.4, this.hold) : 0.9 * open;
      const cap = body > 0 ? body * (1.12 + 0.22 * wide * (len > 0 ? 1 - open : 0) * (this.hold < 0.12 ? 1 : 0) + grow + 0.6 * rd * smooth(2.5 * c.R, 9 * c.R, this.rdRun) * (1 - smooth(0.08, 0.2, this.hold))) : 1e9;
      const land = nb.iri ? 0.74 : 0.55;
      const top = this.landed ? r0 * (land + (1 - land) * open) : Math.min(r0, Math.max(cap, c.R * (nb.range ? 0.2 : 0.35)));
      const up = this.landed ? dt * c.R * 9 : len * (0.32 + 0.12 * wide) + dt * c.R * 0.3, dn = len * (0.14 + 0.12 * wide);
      this.w = clamp(top, this.w - dn, this.w + up); r = this.w;
      if (this.arc > 1.2 * c.R && len > 0) this.body = body > 0 ? body + (r - body) * Math.min(1, len / ((r > body ? 6 : 3) * c.R)) : r; // slow to believe it got thicker: a pause at a fold isn't a new width
      if (this.landed) lh = r * 0.78 * (F.lean ?? 0.85);
    }
    let wantDry = nb.kasure
      ? c.kas * ((0.75 + 0.15 * W) * smooth(300 - 210 * W, 2400 - 1500 * W, this.v) + 1.15 * Math.pow(smooth(c.long ? 0.45 + 0.2 * W : 0.62, 0, this.L), 1.2))
      : c.kas * (0.8 * smooth(520, 2500, this.v) + 1.2 * smooth(0.4, 0.02, this.L));
    if (W > 0) {
      // 潤渇: the pool of a landing stays black and the dryness builds as the brush runs, lingering a little
      // once it slows; and it stops short of nothing, so a character stays readable however wild it gets
      wantDry = Math.min(wantDry, 1 - 0.22 * W) * (1 - W + W * smooth(0.4 * c.R, 3.8 * c.R, this.arc));
      const ease = Math.min(1, len / (c.R * (wantDry > this.dryNow ? 1 : 2.2)) + dt * 5);
      this.dryNow += (wantDry - this.dryNow) * ease; wantDry += (this.dryNow - wantDry) * W;
    }
    const dry = clamp(wantDry + 0.45 * this.tk + (lift ? lift.prog * (0.6 - 0.15 * W) : 0) - 0.04, 0, 1);
    const flow = c.flow * (0.18 + 0.82 * Math.pow(this.L, 0.7)) * (0.5 + 0.5 * this.p) * (F.wet + (1 - F.wet) * smooth(0, F.thick, this.vmm)) * (len < 0.12 * c.R ? 0.06 + 0.94 * Math.exp(-this.still / 0.12) : 1);
    this.L = Math.max(0, this.L - (2 * r * len + Math.PI * r * r * dt * 2.2) / (c.ppm * c.ppm) * (0.35 + 0.65 * flow / c.flow) / c.cap);
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf, L = this.lean, pressed = lh > 0.04 * r;
    if (pressed) {
      const ax = this.start[0], ay = this.start[1], bk = nb.iri ? 0.3 : 0.1, f = nb.iri ? 0.55 : 1; // leaning, but no wider than the line that follows, whichever way it goes
      b[o] = ax - L[0] * lh * bk; b[o + 1] = ay - L[1] * lh * bk; b[o + 2] = ax + L[0] * lh * f; b[o + 3] = ay + L[1] * lh * f;
      this.landInk = true;
    } else { b[o] = x0; b[o + 1] = y0; b[o + 2] = x1; b[o + 3] = y1; }
    const dDep = dt * (1 + F.inDep * smooth(c.R * 1.5, 0, this.arc)), rs = pressed && nb.iri ? 0.86 : 1; // the landing mark is a flat slant, not a ball
    b[o + 4] = (pressed ? r : this.rPrev) * rs; b[o + 5] = r * rs; b[o + 6] = pressed ? -dDep : dDep; b[o + 7] = flow;
    b[o + 8] = this.dPrev; b[o + 9] = dry; b[o + 10] = ang0; b[o + 11] = ang;
    b[o + 12] = this.arc; b[o + 13] = len; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
    this.rPrev = r; this.dPrev = dry; this.angPrev = ang; this.arc += len; this.pos[0] = x1; this.pos[1] = y1; this.tProc += dt * 1000;
    if (lift) return;
    // (really resting: a line drawn slowly must not collect corners along its edge)
    // 止め: while the brush rests at the end of a stretch its slant settles into the paper, so pulling
    // back a little before lifting (押さえて戻す) leaves the angular foot behind
    if (nb.tome && !this.landed && this.hold > 0.17 && this.vmm < F.thick * 0.5 && this.arc > 1.5 * c.R) {
      this.edgeT -= dt;
      if (this.edgeT <= 0) { this.edgeT = 0.06; const k = smooth(0.17, 0.8, this.hold); this._edge(this.anc[0], this.anc[1], r, 1.05 + 0.35 * k); this.edgeAt = [this.anc[0], this.anc[1]]; }
    } else this.edgeT = 0;
    if (nb.kado && len > 0) { this.trail.push([x1, y1, this.arc]); if (this.trail.length > 600) this.trail.splice(0, 300); this._corner(); }
  }
  end(t) {
    this.update(t, true);
    const nb = this.nb, pts = this.pts, last = pts[pts.length - 1], c = this.c, R = c.R;
    let j = pts.length - 1; while (j > 0 && last.t - pts[j - 1].t < 45) j--;
    const a = pts[j], dtv = Math.max(8, last.t - a.t);
    let vx = (last.x - a.x) / dtv * 1000, vy = (last.y - a.y) / dtv * 1000;
    if (t - last.t > 70) vx = vy = 0;
    const sp = Math.hypot(vx, vy), spCss = sp / c.simPerCss, ux = sp > 0 ? vx / sp : 0, uy = sp > 0 ? vy / sp : 0;
    const rdEnd = c.harai && sp > 0 ? rightDown(ux, uy) * smooth(0.1, 0.5, this.rdNow) : 0, thr = c.harai ? 90 : 150, r1 = Math.max(this.w, R * 0.12), right = rdEnd > 0.5;
    // はらうつもりか: the brush leaves the paper about as far past the finger as the hand would have carried it,
    // whatever its size. (A tail measured only in brush widths ran far off with a thick brush.) A hand that was
    // already slowing down meant to stop there, however quickly a big brush still seemed to be moving.
    let i0 = j; while (i0 > 0 && a.t - pts[i0 - 1].t < 160) i0--;
    let run = 0; for (let i = i0; i < j; i++) run += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    const before = j > i0 ? run / Math.max(8, a.t - pts[i0].t) * 1000 : sp;
    // A 横画 ends in a stop: lifted off in passing it closes short, and doesn't trail a needle.
    const flat = smooth(0.94, 0.985, ux), keep = smooth(0.45, 0.95, sp / Math.max(before, 1));
    const carry = sp * 0.125 * (1 + 0.3 * (c.wild || 0)) * keep * (1 - 0.45 * flat) / r1; // in half-widths of the stroke
    const own = right ? nb.migi : nb.harai, flick = spCss > thr || (right && spCss > thr * 0.6);
    if (pts.length > 2 && flick && (own ? carry > 0.75 : sp > R * 3.4)) {
      let len, prof, turn = right ? -c.feel.rTurn * rdEnd : 0, pd = right ? 0.5 : 0.75;
      if (right ? nb.migi : nb.harai) {
        // 先: how it runs out follows the hand — a slow lift closes short and full, a fast sweep draws out
        // long and thin. The width leaves the body without a step and thins toward a fine point.
        const k = smooth(Math.log(120), Math.log(1500), Math.log(Math.max(spCss, 1)));
        const m = Math.min(right ? 2.9 + 1.4 * k : (2.6 + 3 * k) * (1 - 0.45 * flat), Math.max(1.1, carry)), full = smooth(0.9, 2.1, m) * (1 - 0.85 * flat); len = r1 * m;
        // a short lift closes round, like the brush simply coming up; the point sharpens as the sweep gets longer
        const p = right ? 1.6 : 1.35 - 0.25 * k, q = 0.5 + ((right ? 1.15 : 1.05 + 0.5 * k) - 0.5) * full;
        prof = (x) => Math.pow(1 - Math.pow(x, p), q); if (!right) pd = 0.35 + 0.6 * k;
      } else {
        len = clamp(sp * (c.harai ? 0.085 : 0.03), r1 * (c.harai ? (right ? 2 : 2.6) : 1.2), r1 * (right ? 3.4 : 4));
        const q = right ? 1.15 : 1; prof = (x) => Math.pow(1 - x, q);
      }
      const n = Math.max(8, Math.ceil(len / Math.max(1, r1 * 0.14))), p0 = Math.max(this.p, 0.05), tdt = clamp(len / Math.max(sp, 1) / n, 0.001, 0.012);
      let ang = Math.atan2(uy, ux), bx = this.pos[0], by = this.pos[1];
      for (let i = 1; i <= n; i++) {
        const k = i / n, w = Math.max(prof(k), 0); ang += turn / n;
        bx += Math.cos(ang) * len / n; by += Math.sin(ang) * len / n;
        const off = right ? r1 * (nb.migi ? 0.72 : 0.9) * (1 - w) : 0; // 右払い: the lower edge runs on straight
        this._tail(bx - Math.sin(ang) * off, by + Math.cos(ang) * off, tdt, Math.max(r1 * w, 0.015 * r1), p0 * w, k * pd);
      }
      this._splatter(ux, uy, spCss, this.pos[0], this.pos[1], 1);
    } else {
      const dot = this.arc < R * 0.6, [x, y] = this.pos;
      const w = Math.max(this.w, R * 0.3 * (0.6 + 0.4 * this.press), dot ? Math.max((this.full || 0) * 0.85, R * 0.42) : 0);
      if (dot && nb.iri) { // 点: one drop, fuller toward its lower end, laid over the landing mark without a waist
        const L = this.lean, [sx, sy] = this.start; this._cap(sx - L[0] * w * 0.22, sy - L[1] * w * 0.22, sx + L[0] * w * 0.36, sy + L[1] * w * 0.36, w * 0.84, w * 0.97);
      } else if (dot) this._press(this.start[0], this.start[1], w, w * 0.45, -0.5);
      else if (!nb.tome) this._press(x, y, w, w * 0.12, 0.2);
      else if (!this.edgeAt || Math.hypot(this.edgeAt[0] - x, this.edgeAt[1] - y) > 1.4 * w) this._edge(x, y, w, 1.1);
    }
    if (c.fxPlay) this._fxDue(true);
    this._flush();
    this.e.endStroke();
  }
}

/* ============================================================
   躍動 — a third way of writing, for 行書・草書 in one breath: a flat, leaning brush whose line runs from a
   broad press down to a single hair within one stroke. The hand's pace (or the pen's pressure) decides the
   width over a far wider range than the standard brush, the slant of the brush makes rising strokes broad and
   falling ones lean, and the rim tears (engine.js, uTorn).
   ============================================================ */
const LEAN3 = [Math.cos(1.1), Math.sin(1.1)];
class Brush3 extends Brush2 {
  constructor(...a) { super(...a); this.lean = LEAN3; this.w = this.rPrev = this.c.R * 0.16; this.g = 0.3; this.dPrev = 0; this.pace = this.c.pace || 380; }
  _corner() {}
  _sub(x1, y1, dt, penP, lift) {
    const c = this.c, R = c.R, F = c.feel, W = c.wild || 0, x0 = this.pos[0], y0 = this.pos[1];
    if (c.fxPlay) this._fxDue(false);
    const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), ez = 1 - Math.exp(-dt / 0.022);
    this.v += (len / Math.max(dt, 1e-4) / c.simPerCss - this.v) * ez;
    this.vmm += (len / Math.max(dt, 1e-4) / c.ppm - this.vmm) * ez;
    if (len > 1e-3) this.dir = [dx / len, dy / len];
    let ang = Math.atan2(this.dir[1], this.dir[0]);
    if (this.angPrev !== null) { while (ang - this.angPrev > Math.PI) ang -= 2 * Math.PI; while (ang - this.angPrev < -Math.PI) ang += 2 * Math.PI; }
    const ang0 = this.angPrev === null ? ang : this.angPrev;
    this.still = this.vmm < F.thick * 0.75 ? this.still + dt : Math.max(0, this.still - dt * 4);
    if (Math.hypot(x1 - this.anc[0], y1 - this.anc[1]) > 4 * c.simPerCss) { this.anc = [x1, y1]; this.hold = 0; } else this.hold += dt;
    if (this.landed && Math.hypot(x1 - this.start[0], y1 - this.start[1]) > 0.25 * R) this.landed = false;
    let r;
    if (lift) { this.p = lift.p; r = lift.r; this.w = r; }
    else {
      let g; // the width wanted, in brush half-widths
      if (c.pen && penP >= 0) g = 0.04 + 1.3 * Math.pow(clamp(penP, 0, 1), 1.5);
      else {
        // fast or slow is judged against this hand's own usual pace (css px/s), learnt as it writes and carried
        // from stroke to stroke: someone who writes unhurriedly gets the same thick and thin as a quick hand
        if (this.v > 25) this.pace = clamp(this.pace * Math.pow(this.v / this.pace, Math.min(0.2, len / c.simPerCss / 420)), 90, 900);
        const t = clamp(0.5 + 0.5 * Math.log(Math.max(this.v, 1) / this.pace) / Math.log(3.4), 0, 1);
        g = 0.035 + 1.28 * Math.pow(1 - t, 1.3);
        g *= 1 - 0.3 * smooth(0.2, 0.9, -this.dir[1]) * (1 - smooth(0.2, 0.7, this.dir[0])); // straight up or back to the left the brush is on its way to the next stroke
      }
      g += (1.42 - g) * 0.7 * smooth(0.12, 0.7, this.hold);
      // the brush opens as it goes: a short stroke, or the first touch of a long one, stays slim unless it is
      // held there — otherwise the slow start and end of every little stroke would fill a dense character in
      if (!(c.pen && penP >= 0)) g = Math.min(g, 0.52 + 0.9 * Math.max(smooth(0.4 * R, 4.5 * R, this.arc), smooth(0.1, 0.6, this.hold)));
      this.g += (g - this.g) * (1 - Math.exp(-dt / 0.03));
      const top = R * this.g * Math.pow(this.areaK, 0.8) * (1 + 0.5 * this.tk), up = len * 0.7 + dt * R * (this.landed ? 7 : 1.6), dn = len * 0.5;
      this.w = clamp(top, this.w - dn, this.w + up); r = this.w; this.p = clamp(this.g, 0.02, 1);
    }
    this.full = r;
    // かすれ follows the slider; a hair-thin line stays whole
    const thin = smooth(0.12, 0.45, r / R);
    let want = c.kas * ((0.5 + 0.3 * W) * smooth(260 - 120 * W, 1700 - 800 * W, this.v) + 1.1 * Math.pow(smooth(c.long ? 0.45 + 0.2 * W : 0.62, 0, this.L), 1.2));
    want = Math.min(want, 0.85) * smooth(0.5 * R, 3 * R, this.arc);
    this.dryNow += (want - this.dryNow) * Math.min(1, len / (R * (want > this.dryNow ? 1.2 : 2.2)) + dt * 4);
    const dry = clamp(this.dryNow * thin + 0.45 * this.tk + (lift ? lift.prog * 0.3 : 0) - 0.02, 0, 1);
    const flow = c.flow * 0.75 * (0.25 + 0.75 * Math.pow(this.L, 0.7)) * (0.45 + 0.55 * this.p) * (len < 0.12 * R ? 0.06 + 0.94 * Math.exp(-this.still / 0.12) : 1);
    this.L = Math.max(0, this.L - (2 * r * len + Math.PI * r * r * dt * 1.2) / (c.ppm * c.ppm) * (0.35 + 0.65 * flow / c.flow) / c.cap);
    if (this.n >= 1024) this._flush();
    const o = this.n * 16, b = this.buf, dep = Math.max(dt, len > 0 ? 0.009 * len / Math.max(2 * r, 0.5) : 0); // even a flying hair leaves full ink
    b[o] = x0; b[o + 1] = y0; b[o + 2] = x1; b[o + 3] = y1; b[o + 4] = this.rPrev; b[o + 5] = r; b[o + 6] = dep; b[o + 7] = flow;
    b[o + 8] = this.dPrev; b[o + 9] = dry; b[o + 10] = ang0; b[o + 11] = ang; b[o + 12] = this.arc; b[o + 13] = len; b[o + 14] = this.p; b[o + 15] = this.still;
    this.n++;
    this.rPrev = r; this.dPrev = dry; this.angPrev = ang; this.arc += len; this.pos = [x1, y1]; this.tProc += dt * 1000;
  }
  end(t) {
    this.update(t, true);
    const pts = this.pts, last = pts[pts.length - 1], c = this.c, R = c.R;
    let j = pts.length - 1; while (j > 0 && last.t - pts[j - 1].t < 45) j--;
    const a = pts[j], d = Math.max(8, last.t - a.t); let vx = (last.x - a.x) / d * 1000, vy = (last.y - a.y) / d * 1000;
    if (t - last.t > 70) vx = vy = 0;
    const sp = Math.hypot(vx, vy), css = sp / c.simPerCss, r1 = this.w;
    // a hand already slowing down meant to stop (Brush2.end); a 横画 closes short
    let i0 = j; while (i0 > 0 && a.t - pts[i0 - 1].t < 160) i0--;
    let run = 0; for (let i = i0; i < j; i++) run += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
    const before = j > i0 ? run / Math.max(8, a.t - pts[i0].t) * 1000 : sp;
    const fly = sp * 0.12 * smooth(0.4, 0.95, sp / Math.max(before, 1)) * (1 - 0.65 * smooth(0.93, 0.985, sp > 0 ? vx / sp : 0));
    if (pts.length > 2 && css > 160 && fly > 1.5 * r1) {
      // 抜き: the hand flies on and the hairs leave the paper one after another
      const ux = vx / sp, uy = vy / sp, L = Math.min(fly, Math.max(r1 * 7, 3 * R)), n = Math.max(8, Math.ceil(L / Math.max(1, r1 * 0.14))), p0 = Math.max(this.p, 0.05), td = clamp(L / sp / n, 0.001, 0.012);
      let [bx, by] = this.pos;
      for (let i = 1; i <= n; i++) { const k = i / n, w = Math.pow(1 - k, 1.25); bx += ux * L / n; by += uy * L / n; this._tail(bx, by, td, Math.max(r1 * w, 0.015 * R), p0 * w, k); }
      this._splatter(ux, uy, css, this.pos[0], this.pos[1], 1);
    } else if (this.arc < R * 0.5) { // 点
      const w = Math.max(r1, R * 0.5), S = this.lean, [x, y] = this.pos;
      this._cap(x - S[0] * w * 0.5, y - S[1] * w * 0.5, x + S[0] * w * 0.4, y + S[1] * w * 0.4, w * 0.35, w * 0.85);
    }
    if (c.fxPlay) this._fxDue(true);
    this._flush();
    this.e.endStroke();
  }
}
