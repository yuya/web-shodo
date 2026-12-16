// A minimal TrueType (glyf) reader: finds one character through 'cmap' and reads just that glyph
// through 'loca'/'glyf'. No full parse, so a request stays well inside the Workers free-plan CPU
// limit (≈0.1 ms per glyph against ≈25 ms to parse a whole 3 MB brush font).
// Outlines come back in px for a 1000px font, baseline at y=0, y pointing down — the same shape
// /api/glyphs has always returned.

export function isTrueType(buf) {
  const s = new DataView(buf).getUint32(0);
  return s === 0x00010000 || s === 0x74727565; // 1.0 or 'true'
}

export function openTrueType(buf) {
  const dv = new DataView(buf);
  const nt = dv.getUint16(4), tables = {};
  for (let i = 0; i < nt; i++) {
    const o = 12 + i * 16, tag = String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
    tables[tag] = { off: dv.getUint32(o + 8), len: dv.getUint32(o + 12) };
  }
  for (const t of ['head', 'cmap', 'loca', 'glyf', 'maxp']) if (!tables[t]) throw new Error(`no ${t} table`);
  const upm = dv.getUint16(tables.head.off + 18), longLoca = dv.getInt16(tables.head.off + 50) === 1;
  const numGlyphs = dv.getUint16(tables.maxp.off + 4);

  // pick the best Unicode cmap subtable: format 12 (full Unicode) over format 4 (BMP)
  const cm = tables.cmap.off, n = dv.getUint16(cm + 2);
  let sub12 = -1, sub4 = -1;
  for (let i = 0; i < n; i++) {
    const pid = dv.getUint16(cm + 4 + i * 8), eid = dv.getUint16(cm + 6 + i * 8), so = cm + dv.getUint32(cm + 8 + i * 8);
    const fmt = dv.getUint16(so);
    if (fmt === 12 && (pid === 0 || (pid === 3 && eid === 10))) sub12 = so;
    if (fmt === 4 && (pid === 0 || (pid === 3 && (eid === 1 || eid === 0)))) sub4 = so;
  }
  if (sub12 < 0 && sub4 < 0) throw new Error('no unicode cmap');

  function glyphIndex(cp) {
    if (sub12 >= 0) {
      let lo = 0, hi = dv.getUint32(sub12 + 12) - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, g = sub12 + 16 + mid * 12, s = dv.getUint32(g), e = dv.getUint32(g + 4);
        if (cp < s) hi = mid - 1; else if (cp > e) lo = mid + 1; else return dv.getUint32(g + 8) + (cp - s);
      }
      if (sub4 < 0) return 0;
    }
    if (cp > 0xFFFF) return 0;
    const segX2 = dv.getUint16(sub4 + 6), ends = sub4 + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2;
    let lo = 0, hi = segX2 / 2 - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, end = dv.getUint16(ends + mid * 2);
      if (end < cp) { lo = mid + 1; continue; }
      const start = dv.getUint16(starts + mid * 2);
      if (start > cp) { hi = mid - 1; continue; }
      const delta = dv.getInt16(deltas + mid * 2), ro = dv.getUint16(ranges + mid * 2);
      if (!ro) return (cp + delta) & 0xFFFF;
      const gi = dv.getUint16(ranges + mid * 2 + ro + (cp - start) * 2);
      return gi ? (gi + delta) & 0xFFFF : 0;
    }
    return 0;
  }

  const loca = (i) => longLoca ? dv.getUint32(tables.loca.off + i * 4) : dv.getUint16(tables.loca.off + i * 2) * 2;

  // contours of one glyph as arrays of {x, y, on}, in font units; composites resolved (offsets and 2x2 scale)
  function contours(gi, depth = 0) {
    if (gi >= numGlyphs || depth > 8) return [];
    const a = loca(gi), b = loca(gi + 1);
    if (b <= a) return []; // empty glyph (space)
    const g = tables.glyf.off + a, nc = dv.getInt16(g);
    if (nc >= 0) {
      const endPts = []; for (let i = 0; i < nc; i++) endPts.push(dv.getUint16(g + 10 + i * 2));
      const np = nc ? endPts[nc - 1] + 1 : 0;
      let p = g + 10 + nc * 2; p += 2 + dv.getUint16(p); // skip instructions
      const flags = new Uint8Array(np);
      for (let i = 0; i < np;) { const f = dv.getUint8(p++); flags[i++] = f; if (f & 8) { let r = dv.getUint8(p++); while (r--) flags[i++] = f; } }
      const xs = new Int32Array(np), ys = new Int32Array(np);
      let v = 0;
      for (let i = 0; i < np; i++) { const f = flags[i]; if (f & 2) { const d = dv.getUint8(p++); v += f & 16 ? d : -d; } else if (!(f & 16)) { v += dv.getInt16(p); p += 2; } xs[i] = v; }
      v = 0;
      for (let i = 0; i < np; i++) { const f = flags[i]; if (f & 4) { const d = dv.getUint8(p++); v += f & 32 ? d : -d; } else if (!(f & 32)) { v += dv.getInt16(p); p += 2; } ys[i] = v; }
      const out = []; let s = 0;
      for (const e of endPts) { const c = []; for (let i = s; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) }); out.push(c); s = e + 1; }
      return out;
    }
    // composite
    const out = []; let p = g + 10, more = true;
    while (more) {
      const fl = dv.getUint16(p), ci = dv.getUint16(p + 2); p += 4;
      let dx, dy;
      if (fl & 1) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2); p += 4; } else { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); p += 2; }
      if (!(fl & 2)) { dx = 0; dy = 0; } // point matching: rare in brush fonts, treat as no offset
      let m = [1, 0, 0, 1];
      const f2 = (o) => dv.getInt16(o) / 16384;
      if (fl & 8) { const s = f2(p); m = [s, 0, 0, s]; p += 2; }
      else if (fl & 0x40) { m = [f2(p), 0, 0, f2(p + 2)]; p += 4; }
      else if (fl & 0x80) { m = [f2(p), f2(p + 2), f2(p + 4), f2(p + 6)]; p += 8; }
      for (const c of contours(ci, depth + 1)) out.push(c.map(q => ({ x: q.x * m[0] + q.y * m[2] + dx, y: q.x * m[1] + q.y * m[3] + dy, on: q.on })));
      more = !!(fl & 0x20);
    }
    return out;
  }

  // quadratic contours → SVG path; scaled to a 1000px font with y flipped (down)
  function outline(ch) {
    const cp = ch.codePointAt(0), gi = glyphIndex(cp);
    if (!gi) return null;
    const cs = contours(gi);
    if (!cs.length) return null;
    const k = 1000 / upm, X = (x) => +(x * k).toFixed(1), Y = (y) => +(-y * k).toFixed(1);
    let d = '', x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9;
    for (const c of cs) {
      if (c.length < 2) continue;
      for (const q of c) { const x = X(q.x), y = Y(q.y); if (x < x1) x1 = x; if (x > x2) x2 = x; if (y < y1) y1 = y; if (y > y2) y2 = y; }
      // start on an on-curve point (or the midpoint of two off-curve ones)
      let si = c.findIndex(q => q.on), start;
      if (si < 0) { start = { x: (c[0].x + c[1].x) / 2, y: (c[0].y + c[1].y) / 2 }; si = 0; } else start = c[si];
      d += `M${X(start.x)} ${Y(start.y)}`;
      let ctrl = null;
      for (let j = 1; j <= c.length; j++) {
        const q = c[(si + j) % c.length];
        if (q.on) { d += ctrl ? `Q${X(ctrl.x)} ${Y(ctrl.y)} ${X(q.x)} ${Y(q.y)}` : `L${X(q.x)} ${Y(q.y)}`; ctrl = null; }
        else if (ctrl) { const mx = (ctrl.x + q.x) / 2, my = (ctrl.y + q.y) / 2; d += `Q${X(ctrl.x)} ${Y(ctrl.y)} ${X(mx)} ${Y(my)}`; ctrl = q; }
        else ctrl = q;
      }
      if (ctrl) d += `Q${X(ctrl.x)} ${Y(ctrl.y)} ${X(start.x)} ${Y(start.y)}`;
      d += 'Z';
    }
    return d ? { d, x1, y1, x2, y2 } : null;
  }

  return { outline };
}
