# ニューブロック シミュレーター

学研ニューブロックの作品を 3D で見られる Web ページ。Claude につなぐと、作りたいものを伝えるだけで作品を設計してくれる。URLは以下

[**https://newblock-simulator.eiscue.workers.dev**](https://newblock-simulator.eiscue.workers.dev)

個人が作ったもので、学研の公式サービスではありません

![しょうぼうしゃを草原の背景で表示している画面](docs/screenshot.png)

## 使い方

### Claude に設計してもらう

Claude の有料プラン（Pro 以上）が必要です

1. 右上の **作る** → **Claude に追加** を押し、開いた画面でコネクタを追加する
2. Claude に「ニューブロックでキリンを作って」のように頼む。写真を渡して「これらの写真の作品をニューブロックで再現して」でもよい
3. Claude が返した URL を開くと、作品を回して見られる

### 設計データを開く

右上の **読み込む** → **設計データ** で YAML ファイルを選ぶ。**ドット絵** を選ぶと、画像を1番のブロックで組んだ作品にする

| 操作 | 動き |
| --- | --- |
| ドラッグ / ピンチ | 回す / 拡大・縮小する |
| ななめ・正面・横・上 | その向きにカメラを回す |
| 画像を保存 | 今の見た目を画像にする |
| …（右上）→ パーツ表を見る | 使うパーツと個数の表を出す。画像で保存できる |
| …（右上）→ 背景 | 草原・海辺・夜の風景に切り替える |
| …（右上）→ 縦横比 | 保存する画像の縦横比を決める |

## 開発

- `npm run dev` で開発サーバー、`npm run build` でビルド。main にマージすると Cloudflare Workers に公開される
- パーツは `parts/`、作品は `models/` に YAML で置いている。書き方と開発の決まりは [AGENTS.md](AGENTS.md)
- AI 向けの説明は [/llms.txt](https://newblock-simulator.eiscue.workers.dev/llms.txt)。設計スキルは `/mcp`（Skills over MCP）で配っている

## ライセンス

[MIT](LICENSE)
