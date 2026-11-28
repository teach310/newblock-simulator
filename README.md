# ニューブロック シミュレーター

学研ニューブロックの作品を 3D で見られる Web ページです。Claude につなぐと、作りたいものを伝えるだけで作品を設計してくれます。URL は以下です

[**https://newblock-simulator.eiscue.workers.dev**](https://newblock-simulator.eiscue.workers.dev)

※個人が作ったもので、学研の公式サービスではありません

![しょうぼうしゃを草原の背景で表示している画面](docs/screenshot.png)

## 使い方

### Claude によるモデルデータ作成

Claude の有料プラン（Pro 以上）が必要です

1. 右上の **作る** → **Claude に追加** を押し、Claude にコネクタを追加します
2. 写真などからモデルデータを作るよう、Claude に頼みます
3. Claude が返した URL を開くと、作品を回して見られます

### ドット絵から作る

右上の **読み込む** → **ドット絵** でドット絵の画像（PNG）を選ぶと、1番のブロックを並べた作品になります。大きさは 128×128 ドットまでです。

| 操作 | 動き |
| --- | --- |
| ドラッグ / ピンチ | 回します / 拡大・縮小します |
| ななめ・正面・横・上 | その向きにカメラを回します |
| 画像を保存 | 今の見た目を画像にします |
| …（右上）→ パーツ表を見る | 使うパーツと個数の表を出します。画像で保存できます |
| …（右上）→ 背景 | 草原・海辺・夜の風景に切り替えます |
| …（右上）→ 縦横比 | 保存する画像の縦横比を設定します |

- パーツは `parts/`、作品は `models/` に YAML で置いています。書き方と開発の決まりは [AGENTS.md](AGENTS.md) にあります
- AI 向けの説明は [/llms.txt](https://newblock-simulator.eiscue.workers.dev/llms.txt)。設計スキルは `/mcp`（Skills over MCP）で配っています

## スキルの改善

Claude が使う設計スキルは、うまくいかなかった例をもとに直していきます

1. 作品がおかしかったら、[issue のフォーム](https://github.com/teach310/newblock-simulator/issues/new?template=skill.yml)で報告してください。頼んだ文と、Claude が返した URL を書きます（URL に設計データが入っているので、同じ作品を再現できます）
2. 原因がスキルの手順なら `.claude/skills/` のスキル（ゼロから作る `newblock-design`、写真から再現する `newblock-photo`）を直して PR を出します。パーツのデータやシミュレーターの不具合なら、そちらを直します
3. 報告と同じ文で頼み直して、良くなったかを確かめます
4. main にマージすると `/mcp` から配るスキルも新しくなり、次に使うときから全員に届きます

## ライセンス

[MIT](LICENSE)