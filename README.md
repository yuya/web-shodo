# Web書道

指やペンで書ける書き初めサイト。墨のにじみ・かすれ・垂れを WebGL2 でシミュレーションしています。

- 一画ずつ取り消し／やり直し（ボタン、二本指タップ、⌘Z）
- 再読み込みしても、書きかけの紙をブラウザ（IndexedDB）から復元
- 筆の太さは 16 段階（細筆・中筆・太筆・極太・超極太）
- 墨の色・濃さ、紙（半紙・書初・色紙）、紙を立てて書く（墨が垂れる）
- お手本の透かし（改行指定・文字の大きさ・書体・マス目、設定画面にライブプレビュー）
- 共有すると、書いた作品が OGP 画像になったリンクを発行（Cloudflare）

## 構成

```
src/            ページのソース（index.html と engine.js / brush.js / app.js）
build.py        src/ を 1 枚の public/index.html にまとめる
functions/      Cloudflare Pages Functions
  api/health.js   共有ボタンを出すかどうかの確認（worker/index.js から呼ばれる）
  api/share.js    POST: OG 画像と作品画像を R2 に保存してリンクを返す
  api/glyph.js    R2 に置いた筆文字フォントから、1文字ずつ画像（PNG）にして返す（輪郭データは出さない・回数制限あり）
  _fonts.js       サーバー側フォントの一覧
  s/[id].js       共有ページ（og:image 入り）
  i/[id]/[file].js  R2 から画像を返す
worker/index.js Cloudflare Worker の入口（上の各処理へ振り分け、それ以外は静的ファイル）
wrangler.toml   Worker・静的ファイル・R2 バケット（binding: SHODO）の設定
```

## GitHub Pages で公開する

`main` に push すると `.github/workflows/pages.yml` が `public/index.html` をビルドして公開します。
リポジトリの Settings → Pages → Build and deployment → Source を **GitHub Actions** にしてください。

GitHub Pages には `/api` がないので、共有ボタンと 玉ねぎ激・桜鯰 は出ません（書く・保存・お手本は使えます）。これらは Cloudflare 版で動きます。

## ローカルで動かす

```sh
python3 build.py
npm install
npm run dev      # http://localhost:8787 （R2 はローカルで模擬されます）
```

## Cloudflare（Workers）に載せる

ページは静的ファイル（`public/`）として配信し、`/api`・`/s`・`/i` だけを小さな Worker（`worker/index.js`）が処理します。

1. R2 バケットを先に作る：ダッシュボードの R2 → Create bucket → 名前 `web-shodo`（または `npx wrangler r2 bucket create web-shodo`）
2. Workers & Pages → Create → このリポジトリを選び、
   - Build command：`npm run build`
   - Deploy command：`npx wrangler deploy`
3. お手本用の筆文字フォントを R2 に置く（フォントファイルはリポジトリに入れないこと）
   ```sh
   npx wrangler r2 object put web-shodo/fonts/tamanegi-geki.ttf --file 玉ねぎ楷書激.ttf --remote
   npx wrangler r2 object put web-shodo/fonts/Ounen-mouhitsu.otf --file Ounen-mouhitsu.otf --remote
   ```
   ブラウザにはフォントファイルを送らず、書く文字の輪郭だけを返します。置いたフォントだけが書体の一覧に出ます。
   スマホからは `/admin` でもアップロードできます（管理画面は Cloudflare Access で守り、
   `wrangler.toml` の `ACCESS_TEAM` に Access のチームドメインを書く。Worker 側でも Access のログインを確かめます）。ダッシュボードの R2 画面から iPhone で上げると 0 バイトになることがあるため。
4. 独自ドメインを使うなら、`wrangler.toml` の `PUBLIC_ORIGIN`（例 `https://shodo.example.com`）を設定

`/api/health` が `{"ok":true}` を返すと、ページ右上に共有ボタンが出ます。

### 公開前に考えておくこと

- `/api/share` は誰でも画像を上げられます。サイズ・形式・同一オリジンは確認していますが、公開するなら Cloudflare の Rate Limiting ルールや Turnstile を足すのがおすすめです。
- 共有した画像は消えません。必要なら R2 のライフサイクルルールで期限を決めてください。

## 共有画像の保持期間（90日）

共有した画像は R2 の `s/<id>/` に置かれます。保持期間は 90 日です（`src/app.js` の `SHARE_DAYS` と、Worker の変数 `SHARE_DAYS`（省略時 90）をそろえる）。

- Worker 側：アップロードから 90 日を過ぎた作品は、`/s/<id>` と `/i/<id>/…` が 404 を返します。
- 実際の削除：R2 → バケット `web-shodo` → Settings → Object lifecycle rules → Add rule で、プレフィックス `s/`、「Delete uploaded objects」を「90 days」に設定してください。フォント（`fonts/`）は対象外にすること。

## 安全まわり（2026-12）

- お手本の書体（玉ねぎ激・桜鯰）は `/api/glyph` が1文字ずつ PNG にして返します（輪郭データは出さない）。キャッシュにない文字は 1IP あたり毎分60文字まで。
- 共有は 1IP あたり毎分4件（サーバー）＋1端末1日10件（ページ側）。共有時に削除キーを発行し、⋯メニュー「共有したリンク」から本人が削除できます。
- 作品ページは `noindex`。下の「この作品を報告する」と `/report.html`（お問い合わせ）は R2 の `reports/` に保存され、`/admin.html` で読んで作品を削除できます。
- 回数制限は `wrangler.toml` の `[[ratelimits]]`（Workers Rate Limiting、無料プランで可）。
- アクセス解析：Cloudflare ダッシュボード → Web Analytics → サイトを追加（web-shodo.yuya.im、自動設定）。Cookie は使いません。「このサイトについて」に記載済み。

## 共有画像の配信（hanshi.yuya.im）

新しく共有した作品は、専用バケット `web-shodo-share`（binding `SHARE`）に保存し、R2 のカスタムドメイン `https://hanshi.yuya.im`（`SHARE_ORIGIN`）から直接配信します。画像の表示では Worker が動かないので、リクエスト数を節約できます。

- このバケットには `fonts/` や `reports/` を置かないでください（公開されます）。
- このバケットのライフサイクルルール：プレフィックスなし・90日で削除。
- 切り替え前に共有した作品は、これまでどおり `web-shodo` の `s/` から `/i/` 経由で配信します。

## 書いているところ（共有ページでの再生）

共有時に「書いているところも見せる」がオンなら、書き順の記録（位置は1/20mm、時間はms、筆圧、筆・墨の設定。gzip JSON、1文字で数KB〜数十KB）を `s/<id>/strokes.bin` に保存します。作品ページの「書いているところを見る」で `/?play=<id>` を iframe で開き、アプリ本体の墨シミュレーションでその場で書き直します（再生モードでは端末の紙や設定を読み書きしません）。データは再生前にすべて検証・上限チェックします。画像と同じく90日で消えます。

## 画面の書体

UI は Noto Serif JP（SIL OFL 1.1）を jsDelivr の @fontsource から読み込みます。読み込むのは Medium（500）と ExtraBold（800）だけで、CSS の 400 は 500、700 は 800 で表示されます。

## 報告・お問い合わせのメール通知

報告・お問い合わせが届くと、Cloudflare Email Service（binding `NOTIFY`）で `REPORT_TO` 宛てにメールを送ります。

1. ダッシュボードの Email Sending で yuya.im のサブドメイン `notify` を追加（送信元 `noreply@notify.yuya.im` = `REPORT_FROM`。本体 yuya.im のメール設定には触れない）
2. 受け取るアドレスを「宛先アドレス」として認証する（Workers 無料プランは認証済みの宛先にしか送れません）
3. Worker の Variables and Secrets に `REPORT_TO`（受け取るアドレス）を Secret で追加
