/* ============================================================
   書き味の見本 — the same movement of the hand, written with 標準 and with 躍動 by the real brush and ink on a
   small engine of its own, in the settings as they stand (かすれ, 墨の色, 紙の色 …). The paths were drawn for
   this page. Points: [x mm, y mm, pace in screen px/s]; a sample is a list of strokes.
   ============================================================ */
const SAMPLE = { w: 100, h: 64, R: 4.2 };
const SAMPLE_PATHS = {
  // 之, in one breath: 点 — thin link — 横 — down to the left — turn — a long 払い
  no: [[[35.9, 8, 260], [38.5, 11, 170], [40.2, 15, 150], [36.8, 19, 700], [28.2, 22, 900], [24.7, 25, 420], [29.9, 25, 260], [40.2, 22, 330], [48.8, 19, 230], [51.4, 20, 150], [49.7, 24, 300], [41.9, 32, 850], [32.5, 40, 1150], [23.9, 46, 800], [18.7, 48, 260], [17, 50, 170], [21.3, 49, 300], [29.9, 49, 560], [41.1, 52, 420], [52.3, 55, 220], [60.9, 56, 150], [66, 55, 260], [72, 52, 700], [77.2, 49, 1000]]],
  // 心: three strokes, the last two dots linked
  kokoro: [[[22, 27, 400], [20, 32, 260], [17, 38, 150], [18, 41, 140]],
    [[36, 20, 320], [37, 30, 420], [42, 42, 380], [52, 49, 260], [64, 50, 170], [71, 47, 190], [70, 41, 500], [67, 34, 1000]],
    [[49, 15, 420], [53, 20, 220], [55, 24, 150], [60, 22, 700], [71, 18, 900], [77, 21, 380], [82, 27, 190], [84, 31, 140]]],
};
function sampleEvents(path, cssPerMm) {
  // a point every 8 ms along a smooth curve through the marks, at the pace given there
  const P = (i) => path[clamp(i, 0, path.length - 1)], out = []; let t = 0, next = 0, px = path[0][0], py = path[0][1];
  for (let i = 0; i < path.length - 1; i++) {
    const a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2);
    for (let q = i ? 1 : 0; q <= 40; q++) {
      const u = q / 40, f = (k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * u + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * u * u + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * u * u * u);
      const x = f(0), y = f(1), v = Math.exp(Math.log(b[2]) * (1 - u) + Math.log(c[2]) * u);
      t += Math.hypot(x - px, y - py) * cssPerMm / v * 1000; px = x; py = y;
      if (t >= next) { out.push([x, y, t]); next = t + 8; }
    }
  }
  out.push([px, py, t + 0.5]);
  return out;
}
const SAMPLE_IMG = { std: '{{IMG:touch-std}}', dyn: '{{IMG:touch-dyn}}' };
const sampler = { E: null };
function sampleFree() { const E = sampler.E; sampler.E = null; if (!E) return; E._free(); const l = E.gl.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); }
function sampleInk(St, name, ppm) {
  const E = sampler.E || (sampler.E = new InkEngine(document.createElement('canvas'))), cssPerMm = 3.6;
  const kind = Object.assign({}, paperOf('hanshi', St.tone), { w: SAMPLE.w, h: SAMPLE.h });
  E.setup(kind, ppm, { seed: 5, undoMB: 4 });
  const s = Object.assign({}, St, { paper: 'hanshi', nb: Object.assign({}, nbOf(S) || {}, { ink: false }), inkV: 4, splatter: false, drops: false, vertical: false, pace: 380 });
  E.params = simParams(s, E); E.setVertical(false);
  const work = new Float32Array(16 * 256);
  let T0 = 1e7;
  SAMPLE_PATHS[name].forEach((path, n) => {
    const ev = sampleEvents(path, cssPerMm), cfg = strokeCfg(false, s, E, E.ppm / cssPerMm);
    const k = SAMPLE.R * E.ppm / cfg.R; cfg.R *= k; cfg.rough *= k; cfg.seed = 17 + n * 9;
    const B = makeBrush(E, cfg, ev[0][0] * E.ppm, ev[0][1] * E.ppm, T0, -1, 0), end = ev[ev.length - 1][2];
    let i = 1;
    for (let t = 0; t <= end; t += 1000 / 60) { while (i < ev.length && ev[i][2] <= t) { B.add(ev[i][0] * E.ppm, ev[i][1] * E.ppm, T0 + ev[i][2], -1); i++; } B.update(T0 + t, false); E.step(rand, work); }
    while (i < ev.length) { B.add(ev[i][0] * E.ppm, ev[i][1] * E.ppm, T0 + ev[i][2], -1); i++; }
    B.end(T0 + end); T0 += end + 1000;
  });
  for (let i = 0; i < 50; i++) E.step(rand, work);
  return E.exportPixels(1);
}

/* the two cards of the settings (and of the first-visit guide): a still picture first, then the live sample */
const TOUCH = [['std', '標準', '太さがそろう'], ['dyn', '躍動', '太い細いが大きい']];
const touchCards = () => TOUCH.map(([v, l, d]) => `<button role="radio" aria-checked="${S.touch === v}" data-v="${v}"><img data-s="${v}" src="${SAMPLE_IMG[v]}" alt="" draggable="false"><b>${l}</b><small>${d}</small></button>`).join('');
let sampleT = 0, sampleSig = '';
function sampleSoon() { // redrawn a moment after the last change, only while the settings are open
  if (!eng || !openSheet || openSheet.id !== 'setSheet') return;
  clearTimeout(sampleT); sampleT = setTimeout(() => {
    const sig = JSON.stringify([S.kasure, S.bleed, S.amount, S.density, inkId(), S.custom, S.tone, S.harai, S.feel, S.brushV]);
    if (sig === sampleSig) return; sampleSig = sig;
    const one = (v, next) => {
      if (!openSheet || openSheet.id !== 'setSheet' || sig !== sampleSig) return;
      try {
        const f = sampleInk(Object.assign({}, S, { touch: v }), 'no', 4), c = document.createElement('canvas'); c.width = f.w; c.height = f.h;
        c.getContext('2d').putImageData(new ImageData(f.data, f.w, f.h), 0, 0);
        SAMPLE_IMG[v] = c.toDataURL('image/jpeg', 0.9);
        document.querySelectorAll(`#sTouch img[data-s=${v}]`).forEach(m => { m.src = SAMPLE_IMG[v]; });
      } catch (e) { sampleSig = ''; return; } // the still picture stays
      if (next) setTimeout(next, 0);
    };
    one('std', () => one('dyn'));
  }, 220);
}
