// Shared helpers for the admin endpoints (ADMIN_TOKEN is a Worker secret).
export async function sameToken(a, b) {
  // compare digests so the time taken doesn't reveal how much of the token matched
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let d = 0; for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i];
  return d === 0;
}
// Admin = signed in through Cloudflare Access (its signed token, checked here too, so the Worker doesn't
// rely on Access being configured right), or the ADMIN_TOKEN secret as a fallback.
export async function isAdmin(request, env) {
  if (await viaAccess(request, env)) return true;
  if (!env.ADMIN_TOKEN) return false;
  const auth = request.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  return !!token && sameToken(token, env.ADMIN_TOKEN);
}

/* Cloudflare Access: Access adds a signed JWT to the requests it lets through (header
   Cf-Access-Jwt-Assertion; the CF_Authorization cookie carries the same token on other paths).
   ACCESS_TEAM = "<team>.cloudflareaccess.com"; ACCESS_AUD = the application's AUD tag (optional, but
   without it any Access application of this team would do). */
let certs = null, certsAt = 0;
async function accessKeys(team) {
  if (!certs || Date.now() - certsAt > 3600e3) {
    const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
    if (!r.ok) throw new Error('certs ' + r.status);
    certs = (await r.json()).keys || []; certsAt = Date.now();
  }
  return certs;
}
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export async function viaAccess(request, env) {
  const team = env.ACCESS_TEAM;
  if (!team) return false;
  let jwt = request.headers.get('cf-access-jwt-assertion');
  if (!jwt) { const m = (request.headers.get('cookie') || '').match(/(?:^|;\s*)CF_Authorization=([^;]+)/); jwt = m && m[1]; }
  if (!jwt) return false;
  try {
    const [h, p, sig] = jwt.split('.');
    const head = JSON.parse(new TextDecoder().decode(b64u(h))), body = JSON.parse(new TextDecoder().decode(b64u(p)));
    if (head.alg !== 'RS256') return false;
    const jwk = (await accessKeys(team)).find((k) => k.kid === head.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(sig), new TextEncoder().encode(h + '.' + p));
    if (!ok) return false;
    const now = Date.now() / 1000;
    if (!(body.exp > now) || (body.nbf && body.nbf > now + 60)) return false;
    if (body.iss !== `https://${team}`) return false;
    if (env.ACCESS_AUD) { const aud = Array.isArray(body.aud) ? body.aud : [body.aud]; if (!aud.includes(env.ACCESS_AUD)) return false; }
    return true;
  } catch (e) { return false; }
}
export const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
export const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const sameOrigin = (request) => { const o = request.headers.get('origin'); return !o || o === new URL(request.url).origin; };
