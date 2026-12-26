// POST /api/share  (multipart: og = 1200x630 JPEG card, img = the work as WebP or JPEG)
// Stores both in R2 under s/<id>/ and returns the share page URL.

import { expiresAt } from '../_retention.js';
import { limited } from '../_limit.js';
import { sha256hex } from '../_admin.js';
import { shareBucket } from '../_store.js';

const LIMITS = { og: 1.5 * 1024 * 1024, img: 6 * 1024 * 1024, tl: 256 * 1024 }; // tl: the 書き順 (gzip JSON), optional
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';

function newId(n = 10) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  let s = '';
  for (const v of b) s += ALPHABET[v % ALPHABET.length];
  return s;
}

const isJpeg = (u8) => u8.length > 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff;
const isWebp = (u8) => u8.length > 12 && String.fromCharCode(...u8.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...u8.subarray(8, 12)) === 'WEBP';

const bad = (error, status = 400) => Response.json({ error }, { status, headers: { 'cache-control': 'no-store' } });

export async function onRequestPost({ request, env }) {
  const bucket = shareBucket(env);
  if (!bucket) return bad('storage_not_configured', 503);

  const len = Number(request.headers.get('content-length') || 0);
  if (len > LIMITS.og + LIMITS.img + LIMITS.tl + 64 * 1024) return bad('too_large', 413);

  // Same-origin only: the page on this site is the only intended caller.
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return bad('forbidden_origin', 403);

  if (await limited(env.SHARE_LIMIT, request)) return bad('rate_limited', 429);

  let form;
  try { form = await request.formData(); } catch { return bad('bad_form'); }

  const files = {};
  for (const key of ['og', 'img']) {
    const f = form.get(key);
    if (!f || typeof f.arrayBuffer !== 'function') return bad(`missing_${key}`);
    if (f.size > LIMITS[key]) return bad(`${key}_too_large`, 413);
    const buf = new Uint8Array(await f.arrayBuffer());
    // the OG card must be JPEG (crawlers); the full image may be WebP
    const type = isJpeg(buf) ? 'jpg' : key === 'img' && isWebp(buf) ? 'webp' : '';
    if (!type) return bad(`${key}_bad_type`);
    files[key] = { buf, type };
  }

  // 書いているところ (optional): the strokes as recorded, gzip-compressed; replayed on the work's page
  let tlBuf = null;
  const tf = form.get('tl');
  if (tf && typeof tf.arrayBuffer === 'function') {
    if (tf.size > LIMITS.tl) return bad('tl_too_large', 413);
    tlBuf = new Uint8Array(await tf.arrayBuffer());
    if (!(tlBuf.length > 18 && tlBuf[0] === 0x1f && tlBuf[1] === 0x8b)) return bad('tl_bad_type');
  }

  const id = newId();
  // the delete key goes back to the sharer's browser only; R2 keeps just its hash
  const delKey = newId(22);
  const meta = { created: new Date().toISOString(), del: await sha256hex(delKey) };
  if (tlBuf) meta.tl = '1';
  const tone = form.get('tone'); // 紙の色: the page waits for the replay on paper of this colour
  if (tone === 'kon' || tone === 'kuro') meta.tone = tone;
  const put = (name, f) => bucket.put(`s/${id}/${name}.${f.type}`, f.buf, {
    httpMetadata: { contentType: f.type === 'webp' ? 'image/webp' : 'image/jpeg', cacheControl: 'public, max-age=3600' },
    customMetadata: meta,
  });
  await Promise.all([put('og', files.og), put('img', files.img), tlBuf && bucket.put(`s/${id}/strokes.bin`, tlBuf, {
    httpMetadata: { contentType: 'application/octet-stream', cacheControl: 'public, max-age=3600' }, customMetadata: { created: meta.created },
  })]);

  const base = env.PUBLIC_ORIGIN || new URL(request.url).origin;
  const og = env.SHARE && env.SHARE_ORIGIN ? `${env.SHARE_ORIGIN.replace(/\/$/, '')}/s/${id}/og.jpg` : `${base}/i/${id}/og.jpg`;
  return Response.json({ id, delKey, og, url: `${base}/s/${id}`, expires: expiresAt(env, new Date()).toISOString() }, { headers: { 'cache-control': 'no-store' } });
}
