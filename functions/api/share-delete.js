// POST /api/share/delete  { id, key }        — the sharer deletes their own work (key from /api/share)
// POST /api/share/delete  { id }  + Authorization: Bearer <ADMIN_TOKEN>  — the operator takes a work down
import { isAdmin, json, sha256hex, sameOrigin } from '../_admin.js';

const ID = /^[A-Za-z0-9]{10}$/;

export async function onRequestPost({ request, env }) {
  if (!env.SHODO) return json({ error: 'storage_not_configured' }, 503);
  if (!sameOrigin(request)) return json({ error: 'forbidden_origin' }, 403);
  const body = await request.json().catch(() => ({}));
  const id = String(body.id || '').replace(/^.*\/s\//, '').replace(/[?#].*$/, '');
  if (!ID.test(id)) return json({ error: 'bad_id' }, 400);
  const head = await env.SHODO.head(`s/${id}/og.jpg`);
  if (!head) return json({ ok: true, gone: true }); // already deleted or expired
  const admin = await isAdmin(request, env);
  if (!admin) {
    const want = head.customMetadata && head.customMetadata.del;
    if (!want || !body.key || (await sha256hex(String(body.key))) !== want) return json({ error: 'wrong_key' }, 403);
  }
  await env.SHODO.delete([`s/${id}/og.jpg`, `s/${id}/img.webp`, `s/${id}/img.jpg`]);
  return json({ ok: true, id, by: admin ? 'admin' : 'owner' });
}
