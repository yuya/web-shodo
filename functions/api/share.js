// POST /api/share  (multipart: og = 1200x630 JPEG card, img = the work as JPEG)
// Stores both in R2 under s/<id>/ and returns the share page URL.

const LIMITS = { og: 1.5 * 1024 * 1024, img: 6 * 1024 * 1024 };
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function newId(n = 10) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const v of b) s += ALPHABET[v % ALPHABET.length];
  return s;
}

const isJpeg = (u8) => u8.length > 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;

const bad = (error, status = 400) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export async function onRequestPost({ request, env }) {
  if (!env.SHODO) return bad('storage_not_configured', 503);

  const len = Number(request.headers.get('content-length') || 0);
  if (len > LIMITS.og + LIMITS.img + 64 * 1024) return bad('too_large', 413);

  // Same-origin only: the page on this site is the only intended caller.
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return bad('forbidden_origin', 403);

  let form;
  try { form = await request.formData(); } catch { return bad('bad_form'); }

  const files = {};
  for (const key of ['og', 'img']) {
    const f = form.get(key);
    if (!f || typeof f.arrayBuffer !== 'function') return bad(`missing_${key}`);
    if (f.size > LIMITS[key]) return bad(`${key}_too_large`, 413);
    const buf = new Uint8Array(await f.arrayBuffer());
    if (!isJpeg(buf)) return bad(`${key}_not_jpeg`);
    files[key] = buf;
  }

  const id = newId();
  const meta = { created: new Date().toISOString() };
  const put = (name, body) => env.SHODO.put(`s/${id}/${name}`, body, {
    httpMetadata: { contentType: 'image/jpeg', cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: meta,
  });
  await Promise.all([put('og.jpg', files.og), put('img.jpg', files.img)]);

  const base = env.PUBLIC_ORIGIN || new URL(request.url).origin;
  return Response.json({ id, url: `${base}/s/${id}` }, { headers: { 'cache-control': 'no-store' } });
}
