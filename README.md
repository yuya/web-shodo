# Web書道

指やペンで書ける書き初めサイト。墨のにじみ・かすれ・垂れを WebGL2 でシミュレーションしています。

- 一画ずつ取り消し／やり直し（ボタン、二本指タップ、⌘Z）
- 筆の太さは 16 段階（細筆・中筆・太筆・極太・超極太）
- 墨の色・濃さ、紙（半紙・書初・色紙）、紙を立てて書く（墨が垂れる）
- お手本の透かし（改行指定・文字の大きさ・書体・マス目）
- 共有すると、書いた作品が OGP 画像になったリンクを発行（Cloudflare）

## 構成

```
src/            ページのソース（index.html と engine.js / brush.js / app.js）
build.py        src/ を 1 枚の public/index.html にまとめる
functions/      Cloudflare Pages Functions
  api/health.js   共有ボタンを出すかどうかの確認
  api/share.js    POST: OG 画像と作品画像を R2 に保存してリンクを返す
  s/[id].js       共有ページ（og:image 入り）
  i/[id]/[file].js  R2 から画像を返す
wrangler.toml   R2 バケット（binding: SHODO）
```

## ローカルで動かす

```sh
python3 build.py
npx wrangler pages dev public      # http://localhost:8788 （R2 はローカルで模擬されます）
```

## Cloudflare Pages に載せる

1. R2 バケットを作る：`npx wrangler r2 bucket create web-shodo`
2. Cloudflare ダッシュボード → Workers & Pages → Pages → このリポジトリを接続
   - ビルドコマンド：`python3 build.py`
   - 出力ディレクトリ：`public`
3. プロジェクトの Settings → Bindings で R2 バケット `web-shodo` を変数名 `SHODO` で追加（`wrangler.toml` があればそのまま使われます）
4. 独自ドメインを使うなら、環境変数 `PUBLIC_ORIGIN`（例 `https://shodo.example.com`）を設定

`/api/health` が `{"ok":true}` を返すと、ページ右上に共有ボタンが出ます。

### 公開前に考えておくこと

- `/api/share` は誰でも画像を上げられます。サイズ・形式・同一オリジンは確認していますが、公開するなら Cloudflare の Rate Limiting ルールや Turnstile を足すのがおすすめです。
- 共有した画像は消えません。必要なら R2 のライフサイクルルールで期限を決めてください。
