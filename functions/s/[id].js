// GET /s/<id> — the shared page. Crawlers (X, LINE, Slack, Discord…) read the
// og:image here; people see the work and a button to write their own.

import { logoSvg } from '../_logo.js';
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
  const title = 'Web書道 - 指先で書く書道';
  const desc = '指先で、本物の墨のようににじむ書道を。あなたも一筆どうぞ。';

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
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-32.png" sizes="32x32" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-jp@5.3.2/500.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@fontsource/noto-serif-jp@5.3.2/800.css">
<!-- UI typeface: Noto Serif JP (SIL OFL 1.1). Only Medium (500) and ExtraBold (800) are loaded, so text
     asking for 400 is drawn in 500 and text asking for 700 in 800; each weight comes in small pieces
     (unicode-range), and the browser fetches only the pieces with characters on the page. -->
<style>
:root{color-scheme:light dark;--bg:#f2f2f7;--label:#000;--label-2:rgba(60,60,67,.73);--accent:#c03c26;font-family:"Noto Serif JP","Hiragino Mincho ProN","Yu Mincho",serif}
@media (prefers-color-scheme:dark){:root{--bg:#000;--label:#fff;--label-2:rgba(235,235,245,.6);--accent:#c8422c}}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;background:var(--bg);color:var(--label);display:flex;flex-direction:column;align-items:center;padding:max(20px,env(safe-area-inset-top)) 16px max(24px,env(safe-area-inset-bottom))}
h1{font-weight:700;font-size:22px;margin:4px auto 16px;white-space:nowrap;display:flex;flex-direction:column;align-items:center}
h1 small{display:block;margin-top:6px;font-weight:400;font-size:12px;line-height:1.3;color:var(--label-2)}
h1 a.home{display:inline-block;width:auto;min-height:0;margin:0;padding:0;border-radius:0;background:none;color:inherit;text-decoration:none}h1 .logo{display:block;height:22px;width:auto;transform-origin:30% 60%;transition:transform .28s cubic-bezier(.3,1.6,.5,1)}
h1 .logo path{transition:fill .25s}
@media (hover:hover){h1 a.home:hover .logo path{fill:var(--accent)}}
h1 a.home:active .logo{transform:scale(.96);transition-duration:.06s}
img{display:block;width:100%;max-width:560px;height:auto;max-height:72dvh;object-fit:contain;box-shadow:0 6px 24px rgba(0,0,0,.18);background:#f6f3ec}
a{display:flex;align-items:center;justify-content:center;width:100%;max-width:560px;min-height:50px;margin-top:20px;border-radius:14px;background:var(--accent);color:#fff;font-weight:700;font-size:17px;text-decoration:none}
p{color:var(--label-2);font-size:13px;margin:12px 0 0;width:100%;max-width:560px;line-height:1.5;text-align:center}
a.try{width:var(--figW,100%)}
figure{position:relative;margin:0;width:100%;max-width:560px}
figure img{max-width:none;max-height:none;transition:opacity .4s}
/* 書いているところ: blank paper until the replay starts, so the finished work doesn't flash up first */
figure.wait{background:#f6f3ec;box-shadow:0 6px 24px rgba(0,0,0,.18)}figure.wait:not(.sized){aspect-ratio:243/333}figure.wait img{opacity:0}
/* while waiting: three drops of ink appear one after another, like a brush being loaded */
.inkload{position:absolute;inset:0;display:none;align-items:center;justify-content:center;gap:14px;pointer-events:none;z-index:1}
figure.wait .inkload{display:flex}
.inkload i{width:13px;height:13px;border-radius:50%;background:radial-gradient(circle at 45% 40%,#1b1712 0 55%,rgba(27,23,18,.55) 70%,rgba(27,23,18,0) 78%);transform:scale(0);opacity:0;animation:drop 1.8s infinite}
.inkload i:nth-child(2){animation-delay:.3s}.inkload i:nth-child(3){animation-delay:.6s}
@keyframes drop{0%{transform:scale(0) translateY(-6px);opacity:0}14%{transform:scale(1.15);opacity:1}22%{transform:scale(1)}70%{transform:scale(1.08);opacity:1;filter:blur(.2px)}88%,100%{transform:scale(1.2);opacity:0;filter:blur(1.5px)}}
@media (prefers-reduced-motion:reduce){.inkload i{animation:none;transform:none;opacity:.8}}
figure img{-webkit-touch-callout:default;-webkit-user-select:auto;user-select:auto}
button.again{position:absolute;right:10px;bottom:10px;z-index:2;width:44px;height:44px;border:0;border-radius:50%;display:grid;place-items:center;color:#fff;background:rgba(20,18,16,.62);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);cursor:pointer}
button.again{transition:opacity .25s ease-out}button.again[hidden]{display:grid;opacity:0;pointer-events:none;visibility:hidden;transition:none}
.tune{width:100%;max-width:560px;margin:14px 0 0;padding:12px 14px;border-radius:12px;background:rgba(127,127,127,.12);display:grid;gap:10px;font-size:14px}
.tune label{display:grid;gap:4px}.tune b{font-weight:400;color:var(--label-2)}.tune input{width:100%}.tune .modes{display:flex;gap:4px;padding:2px;border-radius:9px;background:rgba(127,127,127,.16)}.tune .modes button{flex:1;min-height:32px;border:0;border-radius:7px;background:none;color:inherit;font:inherit}.tune .modes button[aria-checked=true]{background:var(--bg);font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,.12)}.tune input:disabled{opacity:.4}.tune small{color:var(--label-2);font-size:12px;line-height:1.5}button.again svg{width:20px;height:20px;fill:currentColor}
p.repl{margin-top:1.6em}
a.rep{display:inline;background:none;color:var(--label-2);font-weight:400;font-size:13px;min-height:0;margin:0;width:auto;text-decoration:underline}
</style>
</head>
<body>
<h1><a href="/" class="home">${logoSvg()}</a><small>指先で書く書道</small></h1>
${head.customMetadata && head.customMetadata.tl ? `<figure id="fig" class="wait"><span class="inkload" aria-hidden="true"><i></i><i></i><i></i></span><img id="work" src="${img}" alt="Web書道で書いた作品"><button class="again" id="again" type="button" aria-label="もう一度再生" hidden><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2a6 6 0 1 1-5.6 3.9l1.6.7A4.3 4.3 0 1 0 8 3.7V6L4.5 3 8 0z"/></svg></button></figure>
<script>
// 書いているところ: the drawing app in a frame, in replay-only mode, laid over the image. It plays once
// by itself; ↺ plays it again. The frame never takes touches, so a long press always reaches the real
// image underneath (save to Photos).
(function () {
  var img = document.getElementById('work'), fig = document.getElementById('fig'), btn = document.getElementById('again'), f;
  // ?debug-mode: sliders for when the dissolve into the real image starts and how long it takes
  var tune = null;
  if (/[?&]debug(-mode)?(=(?!0|false)|&|$)/.test(location.search)) {
    try { tune = JSON.parse(localStorage.getItem('shodo.playTune') || 'null'); } catch (e) {}
    tune = tune || {};
    tune = { lead: isFinite(tune.lead) ? tune.lead : -0.3, settle: isFinite(tune.settle) ? tune.settle : 1.2, mode: ['on', 'auto', 'off'].indexOf(tune.mode) >= 0 ? tune.mode : 'on' };
    var box = document.createElement('div'); box.className = 'tune';
    box.innerHTML = '<div class="modes" role="radiogroup" aria-label="モーフィング">'
      + '<button data-m="on">手動</button><button data-m="auto">自動</button><button data-m="off">オフ</button></div>'
      + '<label>溶け込み開始 <b id="tl"></b><input type="range" id="tlr" min="-3" max="3" step="0.05"></label>'
      + '<label>溶け込み時間 <b id="ts"></b><input type="range" id="tsr" min="0.1" max="3" step="0.05"></label>'
      + '<small id="tnote"></small>';
    fig.after(box);
    var tl = document.getElementById('tlr'), ts = document.getElementById('tsr'), auto = null, dur = null;
    var paint = function () {
      var m = tune.mode, v = m === 'auto' && auto ? auto : tune;
      box.querySelectorAll('[data-m]').forEach(function (b) { b.setAttribute('aria-checked', b.dataset.m === m); });
      tl.disabled = ts.disabled = m !== 'on';
      if (m === 'auto' && auto) { tl.value = auto.lead; ts.value = auto.settle; }
      if (m === 'on') { tl.value = tune.lead; ts.value = tune.settle; }
      document.getElementById('tl').textContent = m === 'off' ? '—' : (m === 'auto' && !auto ? '自動' : v.lead < 0 ? '書き終えて ' + (-v.lead).toFixed(2) + ' 秒後' : v.lead.toFixed(2) + ' 秒前');
      document.getElementById('ts').textContent = m === 'off' ? '—' : (m === 'auto' && !auto ? '自動' : v.settle.toFixed(2) + ' 秒');
      document.getElementById('tnote').textContent = m === 'off'
        ? 'モーフィングなし：再生が終わったら、そのまま本物の画像に切り替えます。'
        : m === 'auto'
          ? '再生の長さに合わせて自動で決めます' + (dur != null ? '（この作品は再生 ' + dur.toFixed(1) + ' 秒）' : '') + '。短い作品ほど早く短く、長い作品ほどゆっくり溶け込みます。'
          : '最後の一画を書き終える何秒前から、本物の画像に移り始めるか（マイナスは書き終えてから何秒後か）／移り終わるまでの秒数。↺で確認できます。';
    };
    paint();
    var send = function () {
      if (tune.mode === 'on') { tune.lead = +tl.value; tune.settle = +ts.value; }
      paint();
      try { localStorage.setItem('shodo.playTune', JSON.stringify(tune)); } catch (e) {}
      if (f) f.contentWindow.postMessage({ shodo: 'tune', lead: tune.lead, settle: tune.settle, mode: tune.mode }, location.origin);
    };
    tl.addEventListener('input', send); ts.addEventListener('input', send);
    box.querySelector('.modes').addEventListener('click', function (e) { var b = e.target.closest('[data-m]'); if (b) { tune.mode = b.dataset.m; send(); } });
    tune.gotReady = function (d) { if (d && isFinite(d.dur)) { dur = d.dur; auto = d.auto; paint(); } };
  }
  function go() {
    f = document.createElement('iframe');
    f.title = '書いているところの再生'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
    f.src = '/?play=${id}&img=' + encodeURIComponent(img.currentSrc || img.src) + (tune ? '&lead=' + tune.lead + '&settle=' + tune.settle + '&morph=' + tune.mode : '');
    f.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;border:0;display:block;opacity:0;transition:opacity .4s;pointer-events:none;box-shadow:none;background:transparent';
    fig.appendChild(f);
  }
  addEventListener('message', function (e) {
    if (e.origin !== location.origin || !e.data || !f) return;
    if (e.data.shodo === 'ready') {
      if (tune && tune.gotReady) tune.gotReady(e.data);
      if (late) { btn.hidden = false; return; } // the work is already showing: leave it, ↺ plays it
      clearTimeout(wait);
      // the frame comes in at once (no fade, so the finished work can't show through it); the real image
      // goes in under it a moment later, only so a long press can save it
      f.style.transition = 'none'; f.style.opacity = '1'; fig.classList.add('playing');
      setTimeout(reveal, 450);
    }
    if (e.data.shodo === 'fail') { f.remove(); f = null; showWork(); }
    // finished: the frame now shows the real image, so hand over to the real one underneath
    if (e.data.shodo === 'done') { f.style.transition = 'none'; f.style.opacity = '0'; btn.hidden = false; }
  });
  btn.addEventListener('click', function () {
    if (!f) return;
    btn.hidden = true; f.style.opacity = '1';
    f.contentWindow.postMessage({ shodo: 'again' }, location.origin);
  });
  // if the replay can't start soon, show the finished work instead
  var late = false, wait = setTimeout(showWork, 4000);
  function reveal() { fig.classList.remove('wait'); }
  function showWork() { clearTimeout(wait); if (fig.classList.contains('wait')) { late = true; reveal(); } }
  function ready() { fig.classList.add('sized'); if (img.naturalWidth > 0) go(); else showWork(); } // no image, no replay
  if (img.complete) ready(); else { img.addEventListener('load', ready); img.addEventListener('error', showWork); }
})();
</script>` : `<figure id="fig"><img id="work" src="${img}" alt="Web書道で書いた作品"></figure>`}
<a class="try" href="/">自分も書いてみる</a>
<p>この作品は${untilJa}ごろまで表示されます</p>
<p class="repl"><a class="rep" href="/report.html?id=${id}">この作品を報告する</a></p>
<script>
// the sheet is as wide as the work's shape allows; the button below takes the same width
(function () {
  var fig = document.getElementById('fig'), img = document.getElementById('work');
  if (!fig || !img) return;
  function fit() { if (img.naturalWidth > 0) fig.style.maxWidth = 'min(560px, calc(72dvh * ' + img.naturalWidth + ' / ' + img.naturalHeight + '))'; }
  if (img.complete) fit(); else img.addEventListener('load', fit);
  if (window.ResizeObserver) new ResizeObserver(function () { document.body.style.setProperty('--figW', fig.getBoundingClientRect().width + 'px'); }).observe(fig);
})();
</script>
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
