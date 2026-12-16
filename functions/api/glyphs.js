// GET /api/glyphs?f=<font id>&t=<characters>
// -> { em: 1000, glyphs: { "<ch>": { d, x1, y1, x2, y2 } | null } }
// Outlines are in px for a 1000px font, baseline at y=0, y pointing down.
import { loadFont, lastError } from '../_fonts.js';

const MAX_CHARS = 40;

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const id = url.searchParams.get('f') || '';
  const chars = [...new Set(Array.from(url.searchParams.get('t') || ''))].filter((c) => c.trim()).slice(0, MAX_CHARS);
  if (!chars.length) return Response.json({ error: 'no_text' }, { status: 400 });

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/glyphs?f=${encodeURIComponent(id)}&t=${encodeURIComponent(chars.sort().join(''))}`);
  const hit = await cache.match(key);
  if (hit) return hit;

  const font = await loadFont(env, id);
  if (!font) return Response.json({ error: 'font_unavailable', reason: lastError[id] || 'unknown' }, { status: 404, headers: { 'cache-control': 'no-store' } });

  const glyphs = {};
  for (const ch of chars) {
    const g = font.charToGlyph(ch);
    if (!g || g.index === 0) { glyphs[ch] = null; continue; } // .notdef: let the page fall back
    const path = g.getPath(0, 0, 1000);
    const bb = path.getBoundingBox();
    const d = path.toPathData(1);
    glyphs[ch] = d ? { d, x1: bb.x1, y1: bb.y1, x2: bb.x2, y2: bb.y2 } : null;
  }
  const res = Response.json({ em: 1000, glyphs }, {
    headers: { 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' },
  });
  waitUntil(cache.put(key, res.clone()));
  return res;
}
