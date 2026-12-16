// How long shared works stay up. Keep in step with SHARE_DAYS in src/app.js and with the R2
// lifecycle rule (prefix "s/", delete after the same number of days), which does the actual deleting.
// Until that rule runs, the routes below already treat older works as gone.
export const shareDays = (env) => Number(env.SHARE_DAYS) > 0 ? Number(env.SHARE_DAYS) : 90;
export const expired = (env, uploaded) => !!uploaded && Date.now() - new Date(uploaded).getTime() > shareDays(env) * 864e5;
export const expiresAt = (env, uploaded) => new Date(new Date(uploaded).getTime() + shareDays(env) * 864e5);
