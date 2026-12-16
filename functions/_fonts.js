// Brush fonts whose licences allow use in images but not redistributing the file.
// The font files live only in R2 (never in this repo, never sent to browsers):
// the API returns outlines for just the characters a page asks for.
//
// Upload once (.ttf or .otf, both work):
//   npx wrangler r2 object put web-shodo/fonts/tamanegi-geki.ttf --file 玉ねぎ楷書激.ttf --remote
//   npx wrangler r2 object put web-shodo/fonts/ounen.ttf         --file 桜鯰フォント.ttf --remote
import opentype from 'opentype.js';

export const SERVER_FONTS = {
  'tamanegi-geki': { key: 'fonts/tamanegi-geki', label: '玉ねぎ激' },
  'ounen': { key: 'fonts/ounen', label: '桜鯰' },
};

const parsed = new Map(); // isolate-level cache: id -> Promise<Font|null>

export function loadFont(env, id) {
  const meta = SERVER_FONTS[id];
  if (!meta || !env.SHODO) return Promise.resolve(null);
  if (!parsed.has(id)) {
    const p = getEither(env, meta.key)
      .then(async (obj) => (obj ? opentype.parse(await obj.arrayBuffer()) : null))
      .catch(() => null);
    parsed.set(id, p);
    p.then((f) => { if (!f) parsed.delete(id); }); // retry later if missing
  }
  return parsed.get(id);
}

const EXTS = ['.ttf', '.otf'];
async function getEither(env, key) {
  for (const e of EXTS) { const o = await env.SHODO.get(key + e); if (o) return o; }
  return null;
}
async function headEither(env, key) {
  for (const e of EXTS) { if (await env.SHODO.head(key + e)) return true; }
  return false;
}

export async function availableFonts(env) {
  if (!env.SHODO) return [];
  const out = [];
  await Promise.all(Object.entries(SERVER_FONTS).map(async ([id, m]) => {
    try { if (await headEither(env, m.key)) out.push(id); } catch { /* ignore */ }
  }));
  return Object.keys(SERVER_FONTS).filter((id) => out.includes(id));
}
