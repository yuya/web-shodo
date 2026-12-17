// Per-visitor rate limits (Workers Rate Limiting binding, see wrangler.toml). The key is the visitor's
// IP address; nothing is stored. If the binding is missing (e.g. an older deployment), nothing is limited.
export async function limited(binding, request, extra = '') {
  if (!binding || typeof binding.limit !== 'function') return false;
  const ip = request.headers.get('cf-connecting-ip') || 'local';
  try { const { success } = await binding.limit({ key: ip + extra }); return !success; } catch (e) { return false; }
}
