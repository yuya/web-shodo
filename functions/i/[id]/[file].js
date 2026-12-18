// GET /i/<id>/og.jpg | /i/<id>/img.jpg | /i/<id>/img.webp  — images straight from R2.

import { expired } from '../../_retention.js';
import { findShare } from '../../_store.js';

const ID = /^[A-Za-z0-9]{10}$/;
const FILES = new Set(['og.jpg', 'img.jpg', 'img.webp', 'strokes.bin']);

export async function onRequestGet({ params, env }) {
  const { id, file } = params;
  if (!ID.test(id) || !FILES.has(file)) return new Response('Not found', { status: 404 });

  const found = await findShare(env, id);
  const obj = found ? await found.bucket.get(`s/${id}/${file}`) : null;
  if (!obj || expired(env, obj.uploaded)) return new Response('Not found', { status: 404 });

  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set('etag', obj.httpEtag);
  headers.set('content-type', file.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
  headers.set('cache-control', 'public, max-age=3600'); // short: a work can be deleted or expire
  headers.set('x-robots-tag', 'noindex');
  headers.set('x-content-type-options', 'nosniff');
  return new Response(obj.body, { headers });
}
