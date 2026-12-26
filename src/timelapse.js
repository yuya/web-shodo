/* ---------- 書き順の記録とタイムラプス（GIF / MP4） ---------- */

/* Each stroke is kept as its input — positions in paper millimetres, times from the stroke's start —
   plus the settings it was written with, so it can be written again on a separate, smaller sheet.
   The list follows undo / redo / 新しい紙 so the replay shows exactly what is on the paper. */
const TL_KEYS = ['paper', 'tone', 'touch', 'pace', 'bstep', 'ink', 'custom', 'density', 'amount', 'bleed', 'kasure', 'splatter', 'drops', 'vertical', 'harai', 'feel'];
const tl = { recs: [], pos: 0, base: null, cur: null };
const tlSettings = () => { const o = {}; for (const k of TL_KEYS) o[k] = typeof S[k] === 'object' && S[k] ? Object.assign({}, S[k]) : S[k];
  const nb = nbOf(S); if (nb) { o.nb = Object.assign({}, nb); o.inkV = 4; if (nb.ink) o.load = dip.L; } // the new brush, with the ink it had left
  return o; };

function tlBegin(b, pen, sx, sy, t0, pr, area) {
  const ppm = eng.ppm, rec = { s: tlSettings(), pen, cpm: view.rect.w / eng.kind.w, sd: b.c && b.c.seed, fx: [], ev: [['b', sx / ppm, sy / ppm, 0, pr, area || 0]] };
  b.fxLog = rec.fx; // drops and splashes, filled in as they happen (the end's splash comes after tlEnd)
  tl.cur = rec;
  const add = b.add.bind(b), touch = b.touchSize.bind(b);
  b.add = (x, y, t, p) => { rec.ev.push(['a', x / ppm, y / ppm, t - t0, p]); return add(x, y, t, p); };
  b.touchSize = (d) => { rec.ev.push(['s', d]); return touch(d); };
  if (b.tilt) { const tilt = b.tilt.bind(b); b.tilt = (k, az) => { rec.ev.push(['k', k, az]); return tilt(k, az); }; }
  rec.t0 = t0;
}
function tlEnd(t) {
  const rec = tl.cur; tl.cur = null;
  if (!rec) return;
  rec.ev.push(['e', t - rec.t0]); delete rec.t0;
  tlPush(rec);
}
function tlPush(rec) { tl.recs.length = tl.pos; tl.recs.push(rec); tl.pos = tl.recs.length; }
const tlCancel = () => { tl.cur = null; };
const tlUndo = () => { if (tl.pos > 0) tl.pos--; };
const tlRedo = () => { if (tl.pos < tl.recs.length) tl.pos++; };
const tlClear = (load) => tlPush({ clear: true, load }); // load: the ink left before the new sheet
const tlReset = () => { tl.recs = []; tl.pos = 0; tl.base = null; tl.cur = null; };
const tlLive = () => tl.recs.slice(0, tl.pos);
const tlHasStrokes = () => tlLive().some(r => !r.clear);

/* ---- replay on a separate sheet; each frame goes straight to the encoder (a phone can't hold them all) ---- */
function tlPlan() {
  let recs = tlLive();
  const lastClear = recs.map(r => !!r.clear).lastIndexOf(true);
  const base = lastClear >= 0 ? null : tl.base; // a 新しい紙 wipes whatever came before
  if (lastClear >= 0) recs = recs.slice(lastClear + 1);
  return { recs, base };
}
// fps: frames per second of the result; maxSec: the longest the writing itself may take on screen.
// After the last stroke, like the work's page: wait MORPH.after s, then dissolve over MORPH.dur s into
// the finished sheet (the replay never matches it to the pixel), then hold that for `hold` s.
// onFrame(frame, repeat) is awaited for every frame; the last one comes with repeat = hold·fps.
const MORPH = { after: 0.3, dur: 1.2 }; // the same as the work page's default (書き終えて 0.3 秒後、1.2 秒かけて)
async function renderTimelapse({ fps, maxSec = 6, hold = 1, maxSide = 480, onFrame, onProgress }) {
  const { recs, base } = tlPlan();
  if (!recs.length && !base) return null;
  const k = eng.kind, ppm = Math.min(2.0, maxSide / Math.max(k.w, k.h));
  const cv = document.createElement('canvas');
  const E = new InkEngine(cv);
  try {
    E.setup(k, ppm, { seed: 11, undoMB: 4 });
    E.params = simParams(recs[0] ? recs[0].s : S, E);
    if (base) { try { const bm = await createImageBitmap(base, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); E.restore(bm); if (bm.close) bm.close(); } catch (e) { /* no base */ } }

    // timeline in stroke time: each stroke, then a short pause for the ink to settle
    const GAP = 0.35;
    const durs = recs.map(r => (r.ev[r.ev.length - 1][1] || 0) / 1000);
    const total = Math.max(0.05, durs.reduce((a, d) => a + d + GAP, 0) - GAP); // no pause after the last stroke
    const anim = Math.min(maxSec, total), speed = total / anim; // ≥ 1: faster than written when long
    const step = 1 / 60, dt = speed / fps, work = new Float32Array(16 * 256);
    let tc = 0, nextShot = 0, done = 0;
    const shots = async () => { while (tc >= nextShot) { await onFrame(E.exportPixels(1), 1); nextShot += dt; } };
    await onFrame(E.exportPixels(1), 1); nextShot = dt;

    for (let i = 0; i < recs.length; i++) {
      const r = recs[i], s = r.s, dur = durs[i];
      E.params = simParams(s, E); E.setVertical(!!s.vertical);
      const cfg = strokeCfg(r.pen, s, E, E.ppm / r.cpm), T0 = 1e7 + tc * 1000;
      if (r.sd != null) cfg.seed = r.sd; // same かすれ pattern …
      if (Array.isArray(r.fx)) cfg.fxPlay = r.fx; // … and the same drops and splashes as on the sheet
      const ev = r.ev, b0 = ev[0];
      const B = makeBrush(E, cfg, b0[1] * E.ppm, b0[2] * E.ppm, T0, b0[4], b0[5]);
      let ei = 1, local = 0, ended = false;
      const pause = i < recs.length - 1 ? GAP : 0;
      while (!ended || local < dur + pause) {
        if (!ended) {
          while (ei < ev.length && ev[ei][0] !== 'e' && (ev[ei][0] === 's' || ev[ei][0] === 'k' || ev[ei][3] / 1000 <= local)) {
            const e = ev[ei++];
            if (e[0] === 'a') B.add(e[1] * E.ppm, e[2] * E.ppm, T0 + e[3], e[4]); else if (e[0] === 's') B.touchSize(e[1]); else if (B.tilt) B.tilt(e[1], e[2]);
          }
          B.update(T0 + local * 1000, false);
          if (ei < ev.length && ev[ei][0] === 'e' && ev[ei][1] / 1000 <= local) { B.end(T0 + ev[ei][1]); ended = true; }
        }
        E.step(rand, work);
        tc += step; local += step;
        await shots();
        if (++done % 40 === 0) { if (onProgress) onProgress(Math.min(0.99, tc / total)); await new Promise(r => setTimeout(r, 0)); }
      }
    }
    // the ink keeps settling while we wait
    const nAfter = Math.round(MORPH.after * fps), per = Math.max(1, Math.round(dt / step));
    for (let j = 0; j < nAfter; j++) { for (let q = 0; q < per; q++) E.step(rand, work); await onFrame(E.exportPixels(1), 1); }
    if (S.seal && S.seal.on) E.setSeal(sealMask(E.W, E.H, k)); // the seal goes on last
    const from = E.exportPixels(1), to = finishedPixels(from.w, from.h);
    const nM = Math.max(1, Math.round(MORPH.dur * fps)), mix = new Uint8ClampedArray(from.data.length);
    for (let j = 1; j <= nM; j++) {
      const a = j / nM, e = a * a * (3 - 2 * a), b = 1 - e; // smoothstep
      for (let p = 0; p < mix.length; p++) mix[p] = from.data[p] * b + to.data[p] * e;
      await onFrame({ w: from.w, h: from.h, data: mix }, j === nM ? Math.max(1, Math.round(hold * fps)) : 1);
    }
    if (onProgress) onProgress(1);
    return { w: E.W, h: E.H };
  } finally {
    E._free();
    const lose = E.gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
  }
}

// the finished sheet itself (what 画像を保存 gives), at the replay's size
function finishedPixels(w, h) {
  const f = eng.exportPixels(w / eng.W);
  if (f.w === w && f.h === h) return f;
  const a = document.createElement('canvas'); a.width = f.w; a.height = f.h; a.getContext('2d').putImageData(new ImageData(f.data, f.w, f.h), 0, 0);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.drawImage(a, 0, 0, w, h);
  return { w, h, data: x.getImageData(0, 0, w, h).data };
}

/* GIF palette worked out up front (frames are encoded as they come): the bare paper's own tones,
   plus each ink used, from faint to full strength, laid over the paper colour */
function gifPalette(recs, paperFrame) {
  const paper = buildPalette(paperFrame.data, 64);
  const pl = eng.kind.paperLin;
  const used = recs.length ? recs.filter(r => !r.clear).map(r => r.s) : [S], mets = [...new Set(used.map(s => inkMetal(s)).filter(m => m === 1 || m === 2))];
  const inks = [...new Map(used.filter(s => ![1, 2].includes(inkMetal(s))).map(s => [JSON.stringify(inkA(s)), inkA(s)])).values()];
  if (!inks.length && !mets.length) inks.push(inkA(S));
  const per = Math.floor((255 - paper.length) / (inks.length + mets.length)), pal = paper.slice();
  for (const m of mets) { // from shadow to light, then the light fading into the paper
    const hex = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), R = INKS.find(i => i.metal === m).ramp.map(hex); R.unshift(R[0].map(v => v * 0.7)); R.push(pl.map(linToSrgb));
    for (let i = 0; i < per; i++) { const u = i / Math.max(1, per - 1) * (R.length - 1), k = Math.min(R.length - 2, Math.floor(u)); pal.push(R[k].map((v, c) => Math.round(v + (R[k + 1][c] - v) * (u - k)))); }
  }
  if (eng.kind.dark) for (const A of inks) for (let i = 1; i <= per; i++) { // paint: from the dark paper up to its colour, and its lit parts
    const u = i / per * 1.25; pal.push(pl.map((p, c) => { const b = PAINT[c] * Math.exp(-A[c]); return linToSrgb(u <= 1 ? Math.pow(Math.pow(p, 0.45) * (1 - u) + Math.pow(b, 0.45) * u, 1 / 0.45) : b * (0.8 + 1.6 * (u - 1))); }));
  }
  else for (const A of inks) for (let i = 1; i <= per; i++) {
    const t = Math.pow(i / per, 1.6) * 7; // absorbance, denser steps where the eye sees most
    pal.push(pl.map((p, c) => linToSrgb(p * Math.exp(-A[c] * t))));
  }
  return pal.slice(0, 255);
}

/* ---- GIF 89a writer: one shared palette, each frame stores only what changed (rest transparent) ---- */
class GifWriter {
  constructor(w, h, pal, fps) {
    this.w = w; this.h = h; this.pal = pal; this.delay = Math.round(100 / fps); this.parts = []; this.prev = null; this.gce = null;
    const b = [71, 73, 70, 56, 57, 97, w & 255, w >> 8, h & 255, h >> 8, 0xF7, 0, 0];
    for (let i = 0; i < 256; i++) { const p = pal[i] || [0, 0, 0]; b.push(p[0], p[1], p[2]); }
    b.push(0x21, 0xFF, 11, 78, 69, 84, 83, 67, 65, 80, 69, 50, 46, 48, 3, 1, 0, 0, 0); // loop forever
    this.parts.push(new Uint8Array(b));
  }
  _lengthen(cs) { if (!this.gce) return; const d = Math.min(65535, (this.gce[4] | (this.gce[5] << 8)) + cs); this.gce[4] = d & 255; this.gce[5] = d >> 8; }
  add(frame, repeat = 1) {
    const { w, h } = this, TR = 255;
    const idx = quantize({ width: w, height: h, data: frame.data }, this.pal, 0), prev = this.prev;
    let x0 = 0, y0 = 0, x1 = w - 1, y1 = h - 1;
    if (prev) {
      x0 = w; y0 = h; x1 = -1; y1 = -1;
      for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) if (idx[o + x] !== prev[o + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
      if (x1 < 0) { this._lengthen(this.delay * repeat); return; } // nothing changed: show the last one longer
    }
    const fw = x1 - x0 + 1, fh = y1 - y0 + 1, sub = new Uint8Array(fw * fh);
    for (let y = 0; y < fh; y++) { const o = (y + y0) * w + x0; for (let x = 0; x < fw; x++) { const i = o + x; sub[y * fw + x] = prev && idx[i] === prev[i] ? TR : idx[i]; } }
    const d = Math.min(65535, this.delay * repeat);
    this.gce = new Uint8Array([0x21, 0xF9, 4, 0x05, d & 255, d >> 8, TR, 0]); // keep previous frame; index 255 = transparent
    this.parts.push(this.gce, new Uint8Array([0x2C, x0 & 255, x0 >> 8, y0 & 255, y0 >> 8, fw & 255, fw >> 8, fh & 255, fh >> 8, 0]), lzw(sub, 8));
    this.prev = idx;
  }
  finish() { this.parts.push(new Uint8Array([0x3B])); return new Blob(this.parts, { type: 'image/gif' }); }
}
function lzw(indices, minCode) {
  const out = new Uint8Array(indices.length * 2 + 512); let n = 0;
  out[n++] = minCode;
  const clear = 1 << minCode, eoi = clear + 1;
  let dict = new Map(), next = eoi + 1, size = minCode + 1, cur = 0, bits = 0, blockStart = n++, blockLen = 0;
  const byte = (b) => { out[n++] = b; if (++blockLen === 255) { out[blockStart] = 255; blockStart = n++; blockLen = 0; } };
  const emit = (code) => { cur |= code << bits; bits += size; while (bits >= 8) { byte(cur & 255); cur >>>= 8; bits -= 8; } };
  emit(clear);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const c = indices[i], key = (prefix << 8) | c, hit = dict.get(key);
    if (hit !== undefined) { prefix = hit; continue; }
    emit(prefix);
    if (next < 4096) { dict.set(key, next++); if (next > (1 << size) && size < 12) size++; }
    else { emit(clear); dict = new Map(); next = eoi + 1; size = minCode + 1; }
    prefix = c;
  }
  emit(prefix); emit(eoi);
  if (bits > 0) byte(cur & 255);
  if (blockLen) { out[blockStart] = blockLen; out[n++] = 0; } else { out[blockStart] = 0; } // close the last block, then the terminator
  return out.subarray(0, n);
}

/* ---- MP4 (H.264): WebCodecs + mp4-muxer where available, else MediaRecorder in real time ---- */
const canMP4 = typeof VideoEncoder === 'function' || (typeof MediaRecorder === 'function' && !!HTMLCanvasElement.prototype.captureStream);
async function mp4Writer(w, h, fps) {
  const W = w & ~1, H = h & ~1; // H.264 wants even sizes
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const put = (f) => x.putImageData(new ImageData(f.data, f.w, f.h), 0, 0);
  if (typeof VideoEncoder === 'function') {
    try {
      const { Muxer, ArrayBufferTarget } = await import('https://cdn.jsdelivr.net/npm/mp4-muxer@5.2.2/+esm');
      let codec = null;
      for (const c of ['avc1.640028', 'avc1.4d0028', 'avc1.42e01f']) {
        const s = await VideoEncoder.isConfigSupported({ codec: c, width: W, height: H, bitrate: 2e6, framerate: fps });
        if (s.supported) { codec = c; break; }
      }
      if (codec) {
        const target = new ArrayBufferTarget();
        const muxer = new Muxer({ target, video: { codec: 'avc', width: W, height: H }, fastStart: 'in-memory' });
        let err = null, i = 0;
        const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { err = e; } });
        enc.configure({ codec, width: W, height: H, bitrate: 2e6, framerate: fps });
        return {
          async add(f, repeat = 1) {
            put(f);
            for (let r = 0; r < repeat; r++, i++) {
              const vf = new VideoFrame(cv, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) });
              enc.encode(vf, { keyFrame: i % (fps * 2) === 0 }); vf.close();
              if (enc.encodeQueueSize > 6) await new Promise(res => setTimeout(res, 0));
            }
          },
          async finish() { await enc.flush(); enc.close(); if (err) throw err; muxer.finalize(); return new Blob([target.buffer], { type: 'video/mp4' }); },
        };
      }
    } catch (e) { /* fall through to MediaRecorder */ }
  }
  // MediaRecorder records in real time: frames are paced to the clock (≤ 6 s)
  const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  if (!type) return null;
  const stream = cv.captureStream(0), track = stream.getVideoTracks()[0];
  const rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 2e6 });
  const chunks = []; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise(r => { rec.onstop = r; });
  let t0 = 0, i = 0;
  return {
    async add(f, repeat = 1) {
      if (!t0) { rec.start(); t0 = performance.now(); }
      put(f);
      for (let r = 0; r < repeat; r++, i++) {
        if (track.requestFrame) track.requestFrame();
        const wait = t0 + (i + 1) * 1000 / fps - performance.now();
        if (wait > 0) await new Promise(res => setTimeout(res, wait));
      }
    },
    async finish() { rec.stop(); await stopped; return new Blob(chunks, { type: type.split(';')[0] }); },
  };
}

/* one call for the save sheet: fmt 'gif' | 'mp4' */
async function makeTimelapse(fmt, onProgress) {
  const fps = fmt === 'gif' ? 12 : 30, maxSide = fmt === 'gif' ? 400 : 640;
  let writer = null;
  const res = await renderTimelapse({
    fps, maxSec: 6, hold: 0.8, maxSide, onProgress,
    onFrame: async (f, repeat) => {
      if (!writer) writer = fmt === 'gif' ? new GifWriter(f.w, f.h, gifPalette(tlPlan().recs, f), fps) : await mp4Writer(f.w, f.h, fps);
      if (!writer) throw new Error('no_encoder');
      await writer.add(f, repeat);
    },
  });
  if (!res || !writer) return null;
  return writer.finish();
}
