/* ---------- smaller image files: 256-colour PNG and WebP ---------- */

// WebP encoding through <canvas> isn't everywhere (Safari has long written PNG instead), so check once.
const canWebP = (() => {
  try { const c = document.createElement('canvas'); c.width = c.height = 2; return c.toDataURL('image/webp', 0.8).startsWith('data:image/webp'); }
  catch (e) { return false; }
})();
const canPalettePNG = typeof CompressionStream === 'function';

/* median cut over a 6-bit-per-channel histogram (paper tones sit within a few levels of each other,
   so 5 bits would merge them and tint the paper) → up to 256 colours.
   Paper and one ink colour sit on a narrow band of colours, so 256 is plenty; boxes are split
   on their widest channel weighted by pixel count, which keeps the paper's fine tones. */
function buildPalette(data, n) {
  const hist = new Uint32Array(262144);
  for (let i = 0; i < data.length; i += 4) hist[((data[i] >> 2) << 12) | ((data[i + 1] >> 2) << 6) | (data[i + 2] >> 2)]++;
  const cols = [];
  for (let k = 0; k < 262144; k++) if (hist[k]) cols.push(k);
  const ch = (k, c) => c === 0 ? k >> 12 : c === 1 ? (k >> 6) & 63 : k & 63;
  const box = (list) => {
    let lo = [63, 63, 63], hi = [0, 0, 0], cnt = 0;
    for (const k of list) { for (let c = 0; c < 3; c++) { const v = ch(k, c); if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } cnt += hist[k]; }
    const span = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], axis = span.indexOf(Math.max(...span));
    return { list, cnt, axis, score: span[axis] * Math.sqrt(cnt) };
  };
  const boxes = [box(cols)];
  while (boxes.length < n) {
    let bi = -1, best = 0;
    boxes.forEach((b, i) => { if (b.list.length > 1 && b.score > best) { best = b.score; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi];
    b.list.sort((x, y) => ch(x, b.axis) - ch(y, b.axis));
    let half = b.cnt / 2, acc = 0, cut = 1;
    for (let i = 0; i < b.list.length - 1; i++) { acc += hist[b.list[i]]; if (acc >= half) { cut = i + 1; break; } }
    boxes.splice(bi, 1, box(b.list.slice(0, cut)), box(b.list.slice(cut)));
  }
  // each box's colour: the pixel-weighted mean
  let pal = boxes.map(b => {
    let r = 0, g = 0, bl = 0, w = 0;
    for (const k of b.list) { const h = hist[k]; r += ((k >> 12) * 4 + 2) * h; g += (((k >> 6) & 63) * 4 + 2) * h; bl += ((k & 63) * 4 + 2) * h; w += h; }
    return [r / w, g / w, bl / w];
  });
  // a few k-means passes over the histogram: colours drift to where the pixels are, so the paper's
  // tones get their own entries instead of sharing one with a light ink tint
  for (let it = 0; it < 4; it++) {
    const acc = pal.map(() => [0, 0, 0, 0]);
    for (const k of cols) {
      const r = (k >> 12) * 4 + 2, g = ((k >> 6) & 63) * 4 + 2, bl = (k & 63) * 4 + 2;
      let bi = 0, bd = 1e9;
      for (let i = 0; i < pal.length; i++) { const p = pal[i], d = (p[0] - r) ** 2 * 3 + (p[1] - g) ** 2 * 4 + (p[2] - bl) ** 2 * 2; if (d < bd) { bd = d; bi = i; } }
      const h = hist[k], a = acc[bi]; a[0] += r * h; a[1] += g * h; a[2] += bl * h; a[3] += h;
    }
    pal = pal.map((p, i) => acc[i][3] ? [acc[i][0] / acc[i][3], acc[i][1] / acc[i][3], acc[i][2] / acc[i][3]] : p);
  }
  return pal.map(p => p.map(Math.round));
}

/* map to the palette with light Floyd–Steinberg dithering (keeps bleeds from banding without
   turning the paper into noise that would compress badly) */
function quantize(img, pal, S = 0.35) {
  const { width: w, height: h, data } = img, idx = new Uint8Array(w * h);
  const cache = new Int16Array(262144).fill(-1);
  const nearest = (r, g, b) => {
    const k = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    if (cache[k] >= 0) return cache[k];
    let bi = 0, bd = 1e9;
    for (let i = 0; i < pal.length; i++) { const p = pal[i], dr = p[0] - r, dg = p[1] - g, db = p[2] - b, d = dr * dr * 3 + dg * dg * 4 + db * db * 2; if (d < bd) { bd = d; bi = i; } }
    return (cache[k] = bi);
  };
  // S: dither strength — 0.35 keeps bleeds from banding while the paper stays clean; 0 for animation frames
  let er = new Float32Array((w + 2) * 3), nr = new Float32Array((w + 2) * 3);
  for (let y = 0; y < h; y++) {
    nr.fill(0);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, e = (x + 1) * 3;
      const r = Math.min(255, Math.max(0, data[i] + er[e])), g = Math.min(255, Math.max(0, data[i + 1] + er[e + 1])), b = Math.min(255, Math.max(0, data[i + 2] + er[e + 2]));
      const q = nearest(r | 0, g | 0, b | 0), p = pal[q];
      idx[y * w + x] = q;
      const d0 = (r - p[0]) * S, d1 = (g - p[1]) * S, d2 = (b - p[2]) * S;
      er[e + 3] += d0 * 7 / 16; er[e + 4] += d1 * 7 / 16; er[e + 5] += d2 * 7 / 16;
      nr[e - 3] += d0 * 3 / 16; nr[e - 2] += d1 * 3 / 16; nr[e - 1] += d2 * 3 / 16;
      nr[e] += d0 * 5 / 16; nr[e + 1] += d1 * 5 / 16; nr[e + 2] += d2 * 5 / 16;
      nr[e + 3] += d0 / 16; nr[e + 4] += d1 / 16; nr[e + 5] += d2 / 16;
    }
    const t = er; er = nr; nr = t;
  }
  return idx;
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xFFFFFFFF; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function chunk(type, body) {
  const out = new Uint8Array(12 + body.length), dv = new DataView(out.buffer);
  dv.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  dv.setUint32(8 + body.length, crc32(out.subarray(4, 8 + body.length)));
  return out;
}
async function zlib(bytes) {
  const cs = new CompressionStream('deflate'); // zlib wrapper, as PNG wants
  const res = new Response(new Blob([bytes]).stream().pipeThrough(cs));
  return new Uint8Array(await res.arrayBuffer());
}

/* 8-bit indexed PNG (colour type 3); rows use the Sub filter, which suits the slowly varying paper */
async function encodePNG8(canvas) {
  const img = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const pal = buildPalette(img.data, 256), idx = quantize(img, pal);
  const w = img.width, h = img.height, raw = new Uint8Array((w + 1) * h);
  for (let y = 0; y < h; y++) {
    const o = y * (w + 1), s = y * w;
    raw[o] = 1; // Sub
    raw[o + 1] = idx[s];
    for (let x = 1; x < w; x++) raw[o + 1 + x] = (idx[s + x] - idx[s + x - 1]) & 255;
  }
  const ihdr = new Uint8Array(13), dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w); dv.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 3;
  const plte = new Uint8Array(pal.length * 3); pal.forEach((p, i) => plte.set(p, i * 3));
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return new Blob([sig, chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
}

const toBlobQ = (c, type, q) => new Promise(r => c.toBlob(r, type, q));
/* fmt: 'png' | 'png8' | 'webp' */
async function encodeImage(canvas, fmt) {
  if (fmt === 'webp' && canWebP) { const b = await toBlobQ(canvas, 'image/webp', 0.9); if (b && b.type === 'image/webp') return b; }
  if (fmt === 'png8' && canPalettePNG) { try { return await encodePNG8(canvas); } catch (e) { /* fall through */ } }
  return toBlobQ(canvas, 'image/png');
}
const fmtSize = (n) => n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
