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
  api/health.js   共有ボタンを出すかどうかの確認
  api/share.js    POST: OG 画像と作品画像を R2 に保存してリンクを返す
  api/glyphs.js   R2 に置いた筆文字フォントから、必要な文字の輪郭だけを返す
  _fonts.js       サーバー側フォントの一覧
  s/[id].js       共有ページ（og:image 入り）
  i/[id]/[file].js  R2 から画像を返す
wrangler.toml   R2 バケット（binding: SHODO）
```

## GitHub Pages で公開する

`main` に push すると `.github/workflows/pages.yml` が `public/index.html` をビルドして公開します。
リポジトリの Settings → Pages → Build and deployment → Source を **GitHub Actions** にしてください。

GitHub Pages には `/api` がないので、共有ボタンと 玉ねぎ激・桜鯰 は出ません（書く・保存・お手本は使えます）。これらは Cloudflare 版で動きます。

## ローカルで動かす

```sh
python3 build.py
npm install
npm run dev      # http://localhost:8788 （R2 はローカルで模擬されます）
```

## Cloudflare Pages に載せる

1. R2 バケットを作る：`npx wrangler r2 bucket create web-shodo`
2. Cloudflare ダッシュボード → Workers & Pages → Pages → このリポジトリを接続
   - ビルドコマンド：`npm install && python3 build.py`
   - 出力ディレクトリ：`public`
3. プロジェクトの Settings → Bindings で R2 バケット `web-shodo` を変数名 `SHODO` で追加（`wrangler.toml` があればそのまま使われます）
4. お手本用の筆文字フォントを R2 に置く（フォントファイルはリポジトリに入れないこと）
   ```sh
   npx wrangler r2 object put web-shodo/fonts/tamanegi-geki.ttf --file 玉ねぎ楷書激.ttf --remote
   npx wrangler r2 object put web-shodo/fonts/ounen.ttf --file 桜鯰フォント.ttf --remote
   ```
   ブラウザにはフォントファイルを送らず、書く文字の輪郭だけを返します。置いたフォントだけが書体の一覧に出ます。
5. 独自ドメインを使うなら、環境変数 `PUBLIC_ORIGIN`（例 `https://shodo.example.com`）を設定

`/api/health` が `{"ok":true}` を返すと、ページ右上に共有ボタンが出ます。

### 公開前に考えておくこと

- `/api/share` は誰でも画像を上げられます。サイズ・形式・同一オリジンは確認していますが、公開するなら Cloudflare の Rate Limiting ルールや Turnstile を足すのがおすすめです。
- 共有した画像は消えません。必要なら R2 のライフサイクルルールで期限を決めてください。
