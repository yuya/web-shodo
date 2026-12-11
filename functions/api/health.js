// The page calls this to decide whether to show its share button.
export const onRequestGet = ({ env }) =>
  Response.json({ ok: Boolean(env.SHODO) }, { headers: { 'cache-control': 'no-store' } });
