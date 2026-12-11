// GET /i/<id>/og.jpg | /i/<id>/img.jpg  — images straight from R2.

const ID = /^[A-Za-z0-9]{10}$/;
const FILES = new Set(['og.jpg', 'img.jpg']);

export async function onRequestGet({ params, env }) {
  const { id, file } = params;
  if (!env.SHODO || !ID.test(id) || !FILES.has(file)) return new Response('Not found', { status: 404 });

  const obj = await env.SHODO.get(`s/${id}/${file}`);
  if (!obj) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('content-type', 'image/jpeg');
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(obj.body, { headers });
}
