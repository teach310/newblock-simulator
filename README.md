# ニューブロック シミュレーター

学研ニューブロックの作品を AI に設計させ、3D で表示するための Web アプリです。  

公開先: [https://newblock-simulator.eiscue.workers.dev](https://newblock-simulator.eiscue.workers.dev)

## 機能

- yaml形式の設計データを元にモデルを表示・画像として保存



## 使い方

- plugin(作成予定)を用いて設計データを作成
- 「モデルを開く」ボタンからyamlファイルを渡し、モデルを表示

## デプロイ

Cloudflare Workers の GitHub 連携

## AI から使う

AI がモデルの YAML を書き、gzip して base64url にして URL に入れると、検証結果と画像を得られます。
手順とモデルの形式、パーツ一覧は、[https://newblock-simulator.eiscue.workers.dev/llms.txt](https://newblock-simulator.eiscue.workers.dev/llms.txt) にまとめてあります。

```sh
M=$(gzip -c model.yaml | base64 | tr -d '\n' | tr '+/' '-_' | tr -d '=')
# 検証結果（<pre id="report"> の中身）
chrome --headless --virtual-time-budget=5000 --dump-dom "https://newblock-simulator.eiscue.workers.dev/#view=report&model=$M"
# 角度を指定して画像にする
chrome --headless --window-size=1200,800 --virtual-time-budget=5000 --screenshot=out.png "https://newblock-simulator.eiscue.workers.dev/#view=image&az=30&el=20&model=$M"
```

人が見るときは `https://newblock-simulator.eiscue.workers.dev/#model=$M` を開きます。画面の「モデルを開く」やドラッグ＆ドロップでも YAML を読み込めます。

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