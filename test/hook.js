window.__kz = {
  eng, S, view, BRUSHES, INKS, PAPERS,
  tlPack: () => tlPack(),
  sample(o, name, ppm) { const t = performance.now(), f = sampleInk(Object.assign({}, S, o), name, ppm), c = document.createElement('canvas'); c.width = f.w; c.height = f.h; c.getContext('2d').putImageData(new ImageData(f.data, f.w, f.h), 0, 0); return [c.toDataURL('image/png'), performance.now() - t]; },
  makeTimelapse: (f) => makeTimelapse(f),
  shareText: (u) => shareText(u),
  inkBox: (c) => inkBox(c),
  dip, nbSet(o) { S.brushV = o ? 'new' : 'old'; if (o) for (const k of NB_KEYS) S.nb[k] = o === true ? true : !!o[k]; S.inkRun = !!(o && (o === true || o.ink)); paintDip(); applySim(); },
  freeze(v) { frozen = v; if (!v) kick(); },
  render() { eng.render(viewUniforms(), 0); },
  set(o) { Object.assign(S, o); eng.params = simParams(); eng.setVertical(S.vertical); },
  setGuide(o) { Object.assign(S.guide, o); return drawGuide(); },
  paper(id) { S.paper = id; setupPaper(); },
  steps(n) { for (let i = 0; i < n; i++) eng.step(rand, scratch); },
  // pts: [[cssX, cssY, tMs], ...] relative to the stage; tUp: release time
  // like stroke(), but through the 手ぶれ補正 path (pts: [cssX, cssY, tMs])
  stabStroke(pts, mode) {
    const T0 = 1e7 + Math.random() * 1e5, P = (p) => toSim(p[0], p[1]);
    const [sx, sy] = P(pts[0]);
    brush = makeBrush(eng, strokeCfg(false), sx, sy, T0, -1, 0);
    const tau = STAB_TAU[mode] || 0;
    stab = tau ? { x: sx, y: sy, tx: sx, ty: sy, t: T0, tau, pr: -1, raw: [[sx, sy, T0]] } : null;
    let k = 1; const tEnd = pts[pts.length - 1][2];
    for (let tv = 0; tv <= tEnd; tv += 1000 / 60) {
      while (k < pts.length && pts[k][2] <= tv) { const [x, y] = P(pts[k]); stabFeed(x, y, T0 + pts[k][2], -1); k++; }
      if (stab) stabAdvance(T0 + tv);
      brush.update(T0 + tv, false); eng.step(rand, scratch);
    }
    endStroke(T0 + tEnd);
  },
  stroke(pts, tUp, opt) {
    opt = opt || {};
    const T0 = 1e7 + Math.random() * 1e5;
    const cfg = strokeCfg(!!opt.pen);
    if (opt.cfg) Object.assign(cfg, opt.cfg);
    const P = (p) => toSim(p[0], p[1]);
    const [sx, sy] = P(pts[0]);
    const b = makeBrush(eng, cfg, sx, sy, T0 + pts[0][2], opt.pen ? (pts[0][3] ?? 0.5) : -1);
    let k = 1;
    const tEnd = tUp ?? pts[pts.length - 1][2];
    for (let tv = pts[0][2]; tv <= tEnd; tv += 1000 / 60) {
      const late = (opt.stall || []).some(([f, u]) => tv > f && tv < u); // a busy phone: moves arrive late, all at once
      while (!late && k < pts.length && pts[k][2] <= tv) { const [x, y] = P(pts[k]); b.add(x, y, T0 + pts[k][2], opt.pen ? (pts[k][3] ?? 0.5) : -1); k++; }
      b.update(T0 + tv, false);
      eng.step(rand, scratch);
    }
    while (k < pts.length) { const [x, y] = P(pts[k]); b.add(x, y, T0 + pts[k][2], -1); k++; }
    b.end(T0 + tEnd + (opt.hold || 0));
    if (b.nb && b.nb.ink) dip.L = clamp(b.L + 0.015, 0.05, 1);
    if (b.pace) S.pace = b.pace;
    updateUndo();
  },
};
window.__kz.probe = (cx, cy, r) => {
  const e = eng, gl = e.gl, [sx, sy] = toSim(cx, cy);
  const x0 = Math.max(0, Math.round(sx - r)), y0 = Math.max(0, Math.round(sy - r)), n = 2 * r + 1;
  const out = {};
  for (const [name, tex] of [['W', e.Wt[e.cur]], ['D', e.Dt[e.cur]]]) {
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const buf = new Float32Array(n * n * 4);
    gl.readPixels(x0, y0, n, n, gl.RGBA, gl.FLOAT, buf);
    gl.deleteFramebuffer(fb);
    // row through the centre: alpha + rgb mean
    const row = [], col = [];
    for (let i = 0; i < n; i++) { const o = (r * n + i) * 4; row.push([+(buf[o] + buf[o+1] + buf[o+2]).toFixed(2), +buf[o+3].toFixed(3)]); }
    out[name] = row;
  }
  return out;
};
window.__kz.dwellTest = (cx, cy, ms) => {
  // a stationary press; returns W.a profile over time
  const T0 = 2e7, [sx, sy] = toSim(cx, cy), cfg = strokeCfg(false);
  const b = makeBrush(eng, cfg, sx, sy, T0, -1); const res = [];
  for (let tv = 0; tv <= ms; tv += 1000 / 60) { b.update(T0 + tv, false); eng.step(rand, scratch); if (Math.round(tv) % 200 < 17) res.push([Math.round(tv), window.__kz.probe(cx, cy, 30).W.filter((_, i) => i % 5 === 0).map(v => v[1])]); }
  b.end(T0 + ms + 100);
  return { R: cfg.R, res };
};
window.__kz.dumpTex = (which, x, y, w, h, ch) => {
  const e = eng, gl = e.gl;
  const tex = which === 'P' ? e.Pt : which === 'W' ? e.Wt[e.cur] : e.Dt[e.cur];
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let out;
  if (which === 'P') { const b = new Uint8Array(w * h * 4); gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, b); out = Array.from(b.filter((_, i) => i % 4 === ch)); }
  else { const b = new Float32Array(w * h * 4); gl.readPixels(x, y, w, h, gl.RGBA, gl.FLOAT, b); out = Array.from(b.filter((_, i) => i % 4 === ch)).map(v => Math.round(v * 1000) / 1000); }
  gl.deleteFramebuffer(fb);
  return out;
};
