// Turns one glyph outline into a small anti-aliased PNG, so the page only ever receives pictures of
// the characters it asked for — never outline data that could be stitched back into a font.
// Coverage is computed with signed-area accumulation (the font-rs method): exact anti-aliasing,
// one pass over the edges and one prefix sum, about a millisecond for a 512 px glyph.

// SVG path (M L Q C Z, absolute, as our readers emit it) -> list of polylines
function flatten(d, sc, ox, oy) {
  const t = d.match(/[MLQCZ]|-?\d*\.?\d+(?:e-?\d+)?/gi) || [];
  const polys = []; let cur = null, i = 0, x = 0, y = 0, cmd = '';
  const num = () => parseFloat(t[i++]);
  const P = (px, py) => [px * sc + ox, py * sc + oy];
  const steps = (a, b) => Math.min(24, Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4)));
  while (i < t.length) {
    if (/[a-z]/i.test(t[i])) cmd = t[i++].toUpperCase();
    if (cmd === 'M') { x = num(); y = num(); cur = [P(x, y)]; polys.push(cur); cmd = 'L'; }
    else if (cmd === 'L') { x = num(); y = num(); cur.push(P(x, y)); }
    else if (cmd === 'Q') {
      const c = P(num(), num()), e = P(x = num(), y = num()), s = cur[cur.length - 1], n = steps(s, e);
      for (let k = 1; k <= n; k++) { const u = k / n, v = 1 - u; cur.push([v * v * s[0] + 2 * v * u * c[0] + u * u * e[0], v * v * s[1] + 2 * v * u * c[1] + u * u * e[1]]); }
    } else if (cmd === 'C') {
      const c1 = P(num(), num()), c2 = P(num(), num()), e = P(x = num(), y = num()), s = cur[cur.length - 1], n = steps(s, e) + 2;
      for (let k = 1; k <= n; k++) {
        const u = k / n, v = 1 - u, a = v * v * v, b = 3 * v * v * u, c = 3 * v * u * u, dd = u * u * u;
        cur.push([a * s[0] + b * c1[0] + c * c2[0] + dd * e[0], a * s[1] + b * c1[1] + c * c2[1] + dd * e[1]]);
      }
    } else if (cmd === 'Z') { if (cur && cur.length) cur.push(cur[0]); cmd = ''; }
    else i++; // unknown token: skip
  }
  return polys;
}

function line(a, w, h, p0x, p0y, p1x, p1y) {
  if (Math.abs(p0y - p1y) < 1e-6) return;
  let dir = 1;
  if (p0y > p1y) { dir = -1; [p0x, p1x] = [p1x, p0x]; [p0y, p1y] = [p1y, p0y]; }
  const dxdy = (p1x - p0x) / (p1y - p0y);
  let x = p0x;
  if (p0y < 0) x -= p0y * dxdy;
  const yEnd = Math.min(h, Math.ceil(p1y));
  for (let y = Math.max(0, p0y | 0); y < yEnd; y++) {
    const ls = y * w, dy = Math.min(y + 1, p1y) - Math.max(y, p0y), xn = x + dxdy * dy, d = dy * dir;
    const x0 = Math.min(x, xn), x1 = Math.max(x, xn), x0f = Math.floor(x0), x0i = x0f, x1c = Math.ceil(x1), x1i = x1c;
    if (x1i <= x0i + 1) {
      const xm = 0.5 * (x + xn) - x0f;
      a[ls + x0i] += d - d * xm; a[ls + x0i + 1] += d * xm;
    } else {
      const s = 1 / (x1 - x0), fx0 = x0 - x0f, a0 = 0.5 * s * (1 - fx0) * (1 - fx0), fx1 = x1 - x1c + 1, am = 0.5 * s * fx1 * fx1;
      a[ls + x0i] += d * a0;
      if (x1i === x0i + 2) a[ls + x0i + 1] += d * (1 - a0 - am);
      else {
        const a1 = s * (1.5 - fx0);
        a[ls + x0i + 1] += d * (a1 - a0);
        for (let xi = x0i + 2; xi < x1i - 1; xi++) a[ls + xi] += d * s;
        const a2 = a1 + (x1i - x0i - 3) * s;
        a[ls + x1i - 1] += d * (1 - a2 - am);
      }
      a[ls + x1i] += d * am;
    }
    x = xn;
  }
}

// glyph = { d, x1, y1, x2, y2 } in px for a 1000 px font; em = size of that font in output pixels.
// The picture is the glyph's ink box plus `pad` pixels on every side, so the page simply centres it.
export function rasterize(glyph, em, pad = 2) {
  const sc = em / 1000;
  const w = Math.max(1, Math.ceil((glyph.x2 - glyph.x1) * sc) + pad * 2), h = Math.max(1, Math.ceil((glyph.y2 - glyph.y1) * sc) + pad * 2);
  const ox = pad - glyph.x1 * sc + (w - pad * 2 - (glyph.x2 - glyph.x1) * sc) / 2, oy = pad - glyph.y1 * sc + (h - pad * 2 - (glyph.y2 - glyph.y1) * sc) / 2;
  const acc = new Float32Array(w * h + 4);
  for (const p of flatten(glyph.d, sc, ox, oy)) for (let k = 1; k < p.length; k++) line(acc, w, h, p[k - 1][0], p[k - 1][1], p[k][0], p[k][1]);
  const out = new Uint8Array(w * h); let s = 0;
  for (let i = 0; i < w * h; i++) { s += acc[i]; const v = Math.abs(s); out[i] = v >= 1 ? 255 : (v * 255) | 0; }
  return { w, h, alpha: out };
}

// PNG, 8-bit palette: 256 shades of black whose transparency (tRNS) is the coverage, one byte per
// pixel. Draws as a black glyph on transparency, usable directly as <img> or as a mask.
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const b = new Uint8Array(12 + data.length), v = new DataView(b.buffer);
  v.setUint32(0, data.length); for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  b.set(data, 8); v.setUint32(8 + data.length, crc(b.subarray(4, 8 + data.length)));
  return b;
}
async function zlib(raw) {
  const cs = new CompressionStream('deflate'); // the zlib format PNG wants
  const res = new Response(new Blob([raw]).stream().pipeThrough(cs));
  return new Uint8Array(await res.arrayBuffer());
}
const PLTE = new Uint8Array(768), TRNS = Uint8Array.from({ length: 256 }, (_, i) => i);
export async function encodePNG({ w, h, alpha }) {
  const raw = new Uint8Array(h * (1 + w));
  for (let y = 0; y < h; y++) raw.set(alpha.subarray(y * w, y * w + w), y * (w + 1) + 1); // filter byte 0
  const ihdr = new Uint8Array(13), v = new DataView(ihdr.buffer);
  v.setUint32(0, w); v.setUint32(4, h); ihdr[8] = 8; ihdr[9] = 3; // 8-bit indexed
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('PLTE', PLTE), chunk('tRNS', TRNS), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
