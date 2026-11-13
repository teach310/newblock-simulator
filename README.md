# ニューブロック シミュレーター

学研ニューブロックの作品を AI に設計させ、3D で表示するための Web アプリです。
LEGO の BrickLink Studio のニューブロック版を目指しています。

## 現状

- パーツ DB（1, 2, 5, 6, 7, 8, 9, 10, 11, 159番の10種）
- パーツを1つずつ 3D 表示するカタログ画面
- 「どの接続点同士をつなぐか」で書いたモデル（`models/*.yaml`）の 3D 表示
- モデルの検証コマンド（接続の指定ミス、つながっていないパーツ、パーツ同士の重なり）
- URL にモデルを入れて開く機能、角度指定、画像の保存（AI が自分で検証と描画をするための入口）

組立手順の表示はこれから作ります。
モデルの書き方は `AGENTS.md` と `models/joint-sample.yaml` を参照してください。

## 使い方

```sh
npm install
npm run dev
```

表示された URL を開くとカタログ画面が出ます。左の一覧でパーツを選び、ドラッグで回転、
ホイールで拡大縮小できます。背面のマス目は1単位（凹凸1つ分）です。

`parts/*.yaml` を保存すると画面が自動で再読み込みされるので、実物と見比べながら形を調整できます。

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバー |
| `npm run build` | 型チェックと本番ビルド |
| `npm run check` | モデルの検証。`npm run check -- cube-001` で1つだけ |
| `npm run preview` | ビルドして Cloudflare Workers のローカル環境で確認 |
| `npm run deploy` | ビルドして Cloudflare Workers に公開 |

## AI から使う

AI がモデルの JSON を書き、gzip して base64url にして URL に入れると、検証結果と画像を得られます。
手順とモデルの形式、パーツ一覧は、サイトの `/llms.txt` にまとめてあります。

```sh
M=$(gzip -c model.json | base64 | tr -d '\n' | tr '+/' '-_' | tr -d '=')
# 検証結果（<pre id="report"> の中身）
chrome --headless --virtual-time-budget=5000 --dump-dom "SITE/#view=report&model=$M"
# 角度を指定して画像にする
chrome --headless --window-size=1200,800 --virtual-time-budget=5000 --screenshot=out.png "SITE/#view=image&az=30&el=20&model=$M"
```

人が見るときは `SITE/#model=$M` を開きます。画面の「モデルを開く」やドラッグ＆ドロップでも JSON を読み込めます。

## パーツ DB

`parts/` に1パーツ1ファイルの YAML で置いています。ファイル名はパーツ番号です。

長さは mm ではなく「凹凸1つ分」を1単位として書きます。パーツは2種類あります。

単位のマス目に沿うパーツ（`kind: grid`）は、正面から見た形をマスで書きます。

```yaml
number: "001"
kind: grid
size: [5, 5, 1]   # 横・縦・奥行（単位）
shape: |
  .#.#.
  .###.
  ##.##
  .###.
  .#.#.
```

カーブなどマス目に沿わないパーツ（`kind: custom`）は、輪郭を点と円弧で書き、
穴と接続点を明示します。書き方は `parts/002.yaml` を参照してください。

形状と寸法は、学研ステイフル 楽天市場店の商品ページと写真から読み取ったものです。

## 構成

```
parts/           パーツ DB
models/          モデル（作品）
src/             アプリ本体（Vite + TypeScript + Three.js）
index.html       画面の HTML と CSS
wrangler.jsonc   Cloudflare Workers の設定
AGENTS.md        AI エージェント向けの開発ルール
```
