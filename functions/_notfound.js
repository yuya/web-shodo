// The "nothing here" page: same typeface, colours and logo as the rest of the site.
import { logoSvg } from './_logo.js';

export function notFoundPage(msg = 'ページが見つかりませんでした。') {
  return new Response(`<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>見つかりません - Web書道</title>
<meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-jp@5.3.2/500.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-jp@5.3.2/800.css">
<style>
:root{color-scheme:light dark;--bg:#f2f2f7;--label:#000;--label-2:rgba(60,60,67,.73);--accent:#c03c26;font-family:"Noto Serif JP","Hiragino Mincho ProN","Yu Mincho",serif}
@media (prefers-color-scheme:dark){:root{--bg:#000;--label:#fff;--label-2:rgba(235,235,245,.6);--accent:#c8422c}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;background:var(--bg);color:var(--label);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:28px;padding:24px;text-align:center}
.logo{display:block;height:26px;width:auto}
p{margin:0;font-size:17px;line-height:1.7;max-width:22em;text-wrap:balance;word-break:auto-phrase}
a{display:flex;align-items:center;justify-content:center;width:100%;max-width:320px;min-height:50px;border-radius:14px;background:var(--accent);color:#fff;font-weight:700;font-size:17px;text-decoration:none}
</style>
</head>
<body>
${logoSvg()}
<p>${msg}</p>
<a data-haptic href="/">Web書道で書いてみる</a>
<script src="/haptic.js"></script>
</body>
</html>`, { status: 404, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'x-content-type-options': 'nosniff' } });
}
