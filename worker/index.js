// Cloudflare Worker entry: the page itself is served from ./public as static assets;
// these routes are the dynamic parts (sharing with OG images, server-side brush fonts).
// The handlers live in ../functions (Pages Functions layout), so either deployment style works.
import * as health from '../functions/api/health.js';
import * as share from '../functions/api/share.js';
import * as glyph from '../functions/api/glyph.js';
import * as sharePage from '../functions/s/[id].js';
import * as image from '../functions/i/[id]/[file].js';
import * as adminFont from '../functions/api/admin/font.js';
import * as shareDelete from '../functions/api/share-delete.js';
import * as report from '../functions/api/report.js';
import * as adminReports from '../functions/api/admin/reports.js';
import { notFoundPage } from '../functions/_notfound.js';

const ROUTES = [
  [/^\/api\/health$/, health],
  [/^\/api\/share$/, share],
  [/^\/api\/glyph$/, glyph],
  [/^\/api\/admin\/font$/, adminFont],
  [/^\/api\/share\/delete$/, shareDelete],
  [/^\/api\/report$/, report],
  [/^\/api\/admin\/reports$/, adminReports],
  [/^\/s\/(?<id>[^/]+)$/, sharePage],
  [/^\/i\/(?<id>[^/]+)\/(?<file>[^/]+)$/, image],
];

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    for (const [re, mod] of ROUTES) {
      const m = pathname.match(re);
      if (!m) continue;
      const fn = request.method === 'GET' || request.method === 'HEAD' ? mod.onRequestGet : request.method === 'POST' ? mod.onRequestPost : null;
      if (!fn) return new Response('Method not allowed', { status: 405 });
      return fn({ request, env, params: m.groups || {}, waitUntil: (p) => ctx.waitUntil(p) });
    }
    const res = await env.ASSETS.fetch(request);
    // a mistyped address opened in a browser gets a real page; missing files stay a bare 404
    return res.status === 404 && (request.headers.get('accept') || '').includes('text/html') ? notFoundPage() : res;
  },
};
