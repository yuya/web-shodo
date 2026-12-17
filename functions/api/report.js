// POST /api/report  { kind: 'report' | 'contact', id?, reason?, text, reply? }
// Reports about a shared work and messages to the operator. Stored in R2 under reports/ and read on
// /admin.html. Only what the sender typed is stored (no IP address).
import { limited } from '../_limit.js';
import { json, sameOrigin } from '../_admin.js';

const REASONS = new Set(['personal', 'rights', 'abuse', 'sexual', 'other']);

export async function onRequestPost({ request, env }) {
  if (!env.SHODO) return json({ error: 'storage_not_configured' }, 503);
  if (!sameOrigin(request)) return json({ error: 'forbidden_origin' }, 403);
  if (Number(request.headers.get('content-length') || 0) > 16 * 1024) return json({ error: 'too_large' }, 413);
  if (await limited(env.REPORT_LIMIT, request)) return json({ error: 'rate_limited' }, 429);
  const b = await request.json().catch(() => null);
  if (!b) return json({ error: 'bad_request' }, 400);
  const kind = b.kind === 'contact' ? 'contact' : 'report';
  const text = String(b.text || '').slice(0, 2000).trim();
  const id = String(b.id || '').replace(/^.*\/s\//, '').replace(/[^A-Za-z0-9]/g, '').slice(0, 10);
  const reason = REASONS.has(b.reason) ? b.reason : kind === 'report' ? 'other' : '';
  if (kind === 'contact' && !text) return json({ error: 'empty' }, 400);
  if (kind === 'report' && id.length !== 10) return json({ error: 'bad_id' }, 400);
  const now = new Date(), stamp = now.toISOString().replace(/[-:]/g, '').replace(/\..*/, '');
  const key = `reports/${stamp}-${crypto.randomUUID().slice(0, 8)}.json`;
  await env.SHODO.put(key, JSON.stringify({ kind, id, reason, text, reply: String(b.reply || '').slice(0, 200), at: now.toISOString() }), {
    httpMetadata: { contentType: 'application/json' },
  });
  return json({ ok: true });
}
