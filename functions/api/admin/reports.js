// GET  /api/admin/reports            -> { items: [{ key, kind, id, reason, text, reply, at }] } newest first
// POST /api/admin/reports { done: key }  -> removes a handled report
import { isAdmin, json } from '../../_admin.js';

export async function onRequestGet({ request, env }) {
  if (!(await isAdmin(request, env))) return json({ error: env.ADMIN_TOKEN ? 'unauthorized' : 'admin_disabled' }, 401);
  const list = await env.SHODO.list({ prefix: 'reports/', limit: 100 });
  const keys = list.objects.map((o) => o.key).sort().reverse().slice(0, 50);
  const items = await Promise.all(keys.map(async (key) => {
    const o = await env.SHODO.get(key);
    try { return Object.assign({ key }, await o.json()); } catch (e) { return { key, text: '(読めません)' }; }
  }));
  return json({ items, more: list.truncated });
}
export async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) return json({ error: 'unauthorized' }, 401);
  const b = await request.json().catch(() => ({}));
  if (!/^reports\/[\w-]+\.json$/.test(b.done || '')) return json({ error: 'bad_key' }, 400);
  await env.SHODO.delete(b.done);
  return json({ ok: true });
}
