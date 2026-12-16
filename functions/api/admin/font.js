// POST /api/admin/font?id=<font id>   (body: the font file itself; header Authorization: Bearer <ADMIN_TOKEN>)
// Puts a brush font into R2 from a phone, where the dashboard's own uploader can send an empty file.
// Set ADMIN_TOKEN as a secret on the Worker (Settings → Variables and Secrets) to turn this on.
import { SERVER_FONTS, forget } from '../../_fonts.js';

const MAX = 40 * 1024 * 1024;
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

async function sameToken(a, b) {
  // compare digests so the time taken doesn't reveal how much of the token matched
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_TOKEN) return json({ error: 'admin_disabled' }, 404);
  if (!env.SHODO) return json({ error: 'storage_not_configured' }, 503);
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token || !(await sameToken(token, env.ADMIN_TOKEN))) return json({ error: 'unauthorized' }, 401);

  const id = new URL(request.url).searchParams.get('id') || '';
  const meta = SERVER_FONTS[id];
  if (!meta) return json({ error: 'unknown_font', fonts: Object.keys(SERVER_FONTS) }, 400);

  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX) return json({ error: 'too_large' }, 413);
  const buf = new Uint8Array(await request.arrayBuffer());
  if (!buf.length) return json({ error: 'empty_file' }, 400);
  if (buf.length > MAX) return json({ error: 'too_large' }, 413);

  // TrueType (00 01 00 00 / 'true') or OpenType-CFF ('OTTO')
  const sig = String.fromCharCode(...buf.subarray(0, 4));
  const ext = sig === 'OTTO' ? 'otf' : (sig === '\0\x01\0\0' || sig === 'true') ? 'ttf' : '';
  if (!ext) return json({ error: 'not_a_font' }, 400);

  // drop any older copy under either extension, then store under the short name
  await Promise.all(meta.keys.flatMap(k => ['.ttf', '.otf'].map(e => env.SHODO.delete(k + e))));
  const key = `${meta.keys[0]}.${ext}`;
  await env.SHODO.put(key, buf, { httpMetadata: { contentType: ext === 'otf' ? 'font/otf' : 'font/ttf' } });
  forget(id);
  return json({ ok: true, id, key, bytes: buf.length });
}
