// Where shared works live. New works go to their own bucket (binding SHARE, served publicly at
// SHARE_ORIGIN through R2's custom domain, so viewing an image doesn't run the Worker). Works shared
// before the move stay in the main bucket (SHODO) and are still served through /i/.
export const shareBucket = (env) => env.SHARE || env.SHODO;
// -> { bucket, head, publicBase } for the bucket that has s/<id>/og.jpg, or null
export async function findShare(env, id) {
  for (const [bucket, pub] of [[env.SHARE, env.SHARE_ORIGIN], [env.SHODO, '']]) {
    if (!bucket) continue;
    const head = await bucket.head(`s/${id}/og.jpg`);
    if (head) return { bucket, head, publicBase: pub && bucket === env.SHARE ? pub.replace(/\/$/, '') : '' };
  }
  return null;
}
