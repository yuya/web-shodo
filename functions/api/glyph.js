// GET /api/glyph?f=<font id>&c=<one character>&s=<128|256|512>
// -> PNG of that one character (black on transparent, centred on its ink box), drawn at an em of s px.
// The font file and its outlines never leave the server: the readme of these fonts allows using some
// characters as pictures, not handing out the font itself. Requests are rate limited per visitor.
import { loadFont, lastError } from '../_fonts.js';
import { rasterize, encodePNG } from '../_raster.js';
import { limited } from '../_limit.js';

const SIZES = [128, 256, 512]; // 512 keeps one uncached glyph well inside the 10 ms CPU budget

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const id = url.searchParams.get('f') || '';
  const ch = Array.from(url.searchParams.get('c') || '')[0] || '';
  const want = +url.searchParams.get('s') || 256, s = SIZES.find((v) => v >= want) || SIZES[SIZES.length - 1];
  if (!ch.trim()) return new Response('no character', { status: 400 });
  if (!sameSite(request)) return new Response('forbidden', { status: 403 });

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/glyph?f=${encodeURIComponent(id)}&c=${encodeURIComponent(ch)}&s=${s}`);
  const hit = await cache.match(key);
  if (hit) return hit;
  // only work that touches the font counts against the visitor's allowance
  if (await limited(env.GLYPH_LIMIT, request)) return new Response('too many requests', { status: 429, headers: { 'retry-after': '60' } });

  const font = await loadFont(env, id);
  if (!font) return new Response(JSON.stringify({ error: 'font_unavailable', reason: lastError[id] || 'unknown' }), { status: 404, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  let g = null;
  try { g = font.outline(ch); } catch (e) { g = null; }
  if (!g || !g.d) return new Response('missing glyph', { status: 404, headers: { 'cache-control': 'public, max-age=86400' } }); // the page falls back to 楷書
  const png = await encodePNG(rasterize(g, s));
  const res = new Response(png, {
    headers: {
      'content-type': 'image/png', 'cache-control': 'public, max-age=604800', 'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
    },
  });
  waitUntil(cache.put(key, res.clone()));
  return res;
}

// Browsers send Sec-Fetch-Site; a script elsewhere can fake it, but casual hot-linking and bulk
// downloading from other sites is stopped. Requests without the header (old browsers) are allowed.
function sameSite(request) {
  const s = request.headers.get('sec-fetch-site');
  return !s || s === 'same-origin' || s === 'none';
}
