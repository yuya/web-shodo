// GET /s/<id> — the shared page. Crawlers (X, LINE, Slack, Discord…) read the
// og:image here; people see the work and a button to write their own.

import { expired, expiresAt, shareDays } from '../_retention.js';
import { findShare } from '../_store.js';

const ID = /^[A-Za-z0-9]{10}$/;

export async function onRequestGet({ params, env, request }) {
  const { id } = params;
  if (!ID.test(id)) return notFound();
  const found = await findShare(env, id);
  if (!found) return notFound();
  const { head, bucket, publicBase } = found;
  if (expired(env, head.uploaded)) return notFound(`公開期間（${shareDays(env)}日）が過ぎたため、この作品は表示できません。`);
  const until = new Date(expiresAt(env, head.uploaded).getTime() + 9 * 3600e3), untilJa = `${until.getUTCFullYear()}年${until.getUTCMonth() + 1}月${until.getUTCDate()}日`; // JST

  const origin = env.PUBLIC_ORIGIN || new URL(request.url).origin;
  const page = `${origin}/s/${id}`;
  // images straight from the public bucket when there is one (no Worker run per view), else via /i/
  const ib = publicBase ? `${publicBase}/s/${id}` : `${origin}/i/${id}`;
  const og = `${ib}/og.jpg`;
  const webp = await bucket.head(`s/${id}/img.webp`);
  const img = `${ib}/img.${webp ? 'webp' : 'jpg'}`;
  const title = 'Web書道 — 書き初め';
  const desc = '指やペンで、本物の墨のようににじむ書き初め。あなたも一筆どうぞ。';

  const html = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta name="robots" content="noindex">
<link rel="canonical" href="${page}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Web書道">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${page}">
<meta property="og:image" content="${og}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Web書道で書いた作品">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${og}">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.3/400.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/line-seed-jp@5.3.3/700.css">
<style>
:root{color-scheme:light dark;--bg:#f2f2f7;--label:#000;--label-2:rgba(60,60,67,.73);--accent:#c03c26;font-family:"LINE Seed JP",-apple-system,"Hiragino Sans",sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#000;--label:#fff;--label-2:rgba(235,235,245,.6);--accent:#c8422c}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;background:var(--bg);color:var(--label);display:flex;flex-direction:column;align-items:center;padding:max(20px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom))}
h1{font-weight:700;font-size:22px;margin:4px auto 16px;width:100%;max-width:560px;white-space:nowrap}
img{display:block;width:100%;max-width:560px;height:auto;max-height:72dvh;object-fit:contain;box-shadow:0 6px 24px rgba(0,0,0,.18);background:#f6f3ec}
a{display:flex;align-items:center;justify-content:center;width:100%;max-width:560px;min-height:50px;margin-top:20px;border-radius:14px;background:var(--accent);color:#fff;font-weight:700;font-size:17px;text-decoration:none}
p{color:var(--label-2);font-size:13px;margin:12px 0 0;width:100%;max-width:560px;line-height:1.5}
figure{position:relative;margin:0;width:100%;max-width:560px}
figure img{max-width:none}
iframe{display:block;width:100%;border:0;background:#e8e3d8;box-shadow:0 6px 24px rgba(0,0,0,.18)}
button.play{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;align-items:center;gap:8px;border:0;border-radius:999px;padding:12px 20px;font:700 16px/1 inherit;color:#fff;background:rgba(20,18,16,.78);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);cursor:pointer}
button.play svg{width:16px;height:16px;fill:currentColor}
a.rep{display:inline;background:none;color:var(--label-2);font-weight:400;font-size:13px;min-height:0;margin:0;width:auto;text-decoration:underline}
</style>
</head>
<body>
<h1>Web書道</h1>
${head.customMetadata && head.customMetadata.tl ? `<figure id="fig"><img id="work" src="${img}" alt="Web書道で書いた作品"><button class="play" id="play" type="button"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 1.5v13l11-6.5z"/></svg>書いているところを見る</button></figure>
<script>
// replays the strokes on this page: the drawing app in a frame, in play-only mode (nothing is sent anywhere)
document.getElementById('play').addEventListener('click', function () {
  var img = document.getElementById('work'), f = document.createElement('iframe');
  f.title = '書いているところの再生'; f.src = '/?play=${id}';
  f.style.aspectRatio = (img.naturalWidth || 3) + ' / ' + (img.naturalHeight || 4);
  f.style.maxHeight = '78dvh';
  document.getElementById('fig').replaceChildren(f);
});
</script>` : `<img src="${img}" alt="Web書道で書いた作品">`}
<a href="/">自分も書いてみる</a>
<p>指やペンで書ける書き初め<br>この作品は${untilJa}ごろまで表示されます<br><a class="rep" href="/report.html?id=${id}">この作品を報告する</a></p>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex',
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff',
    },
  });
}

function notFound(msg = 'この作品は見つかりませんでした。') {
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>見つかりません</title><p style="font-family:sans-serif;padding:24px;line-height:1.6">${msg}<br><a href="/">Web書道で書いてみる</a></p>`, {
    status: 404,
    headers: { 'content-type': 'text/html; charset=utf-8' },
  });
}
