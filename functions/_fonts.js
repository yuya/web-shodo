// Brush fonts whose licences allow use in images but not redistributing the file.
// The font files live only in R2 (never in this repo, never sent to browsers):
// the API returns outlines for just the characters a page asks for.
//
// Upload once (.ttf or .otf, both work):
//   npx wrangler r2 object put web-shodo/fonts/tamanegi-geki.ttf --file 玉ねぎ楷書激.ttf --remote
//   npx wrangler r2 object put web-shodo/fonts/ounen.ttf         --file 桜鯰フォント.ttf --remote
import opentype from 'opentype.js';

export const SERVER_FONTS = {
  // the short name, or the file's own name as it comes from the distributor
  'tamanegi-geki': { keys: ['fonts/tamanegi-geki'], label: '玉ねぎ激' },
  'ounen': { keys: ['fonts/ounen', 'fonts/Ounen-mouhitsu'], label: '桜鯰' },
};

const parsed = new Map(); // isolate-level cache: id -> Promise<Font|null>
export const lastError = {}; // id -> why the font couldn't be read (shown by /api/glyphs)
export function forget(id) { parsed.delete(id); delete lastError[id]; } // after a new upload

export function loadFont(env, id) {
  const meta = SERVER_FONTS[id];
  if (!meta || !env.SHODO) return Promise.resolve(null);
  if (!parsed.has(id)) {
    const p = getEither(env, meta.keys)
      .then(async (obj) => {
        if (!obj) { lastError[id] = 'not_in_r2'; return null; }
        const buf = await obj.arrayBuffer();
        try { return opentype.parse(buf, { lowMemory: true }); }
        catch (e) { lastError[id] = `parse: ${e && e.message} (${buf.byteLength} bytes)`; return null; }
      })
      .catch((e) => { lastError[id] = `r2: ${e && e.message}`; return null; });
    parsed.set(id, p);
    p.then((f) => { if (!f) parsed.delete(id); }); // retry later if missing
  }
  return parsed.get(id);
}

const EXTS = ['.ttf', '.otf'];
async function getEither(env, keys) {
  for (const k of keys) for (const e of EXTS) { const o = await env.SHODO.get(k + e); if (o && o.size > 0) return o; }
  return null;
}
async function headEither(env, keys) {
  for (const k of keys) for (const e of EXTS) { const h = await env.SHODO.head(k + e); if (h && h.size > 0) return true; }
  return false;
}

export async function availableFonts(env) {
  if (!env.SHODO) return [];
  const out = [];
  await Promise.all(Object.entries(SERVER_FONTS).map(async ([id, m]) => {
    try { if (await headEither(env, m.keys)) out.push(id); } catch { /* ignore */ }
  }));
  return Object.keys(SERVER_FONTS).filter((id) => out.includes(id));
}
