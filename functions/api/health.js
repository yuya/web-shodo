// The page calls this to decide whether to show its share button and which
// server-side brush fonts it can offer.
import { availableFonts } from '../_fonts.js';

export const onRequestGet = async ({ env }) =>
  Response.json(
    { ok: Boolean(env.SHODO), fonts: await availableFonts(env) },
    { headers: { 'cache-control': 'no-store' } },
  );
