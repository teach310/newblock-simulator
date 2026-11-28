# ニューブロック シミュレーター

学研ニューブロックの作品を 3D で見られる Web ページ。Claude につなぐと、作りたいものを伝えるだけで作品を設計してくれる。URLは以下

[**https://newblock-simulator.eiscue.workers.dev**](https://newblock-simulator.eiscue.workers.dev)

※個人が作ったもので、学研の公式サービスではない

![しょうぼうしゃを草原の背景で表示している画面](docs/screenshot.png)

## 使い方

### Claude によるモデルデータ作成

Claude の有料プラン（Pro 以上）が必要

1. 右上の **作る** → **Claude に追加**
2. 写真等からモデルデータを作成
3. Claude が返した URL を開くと、作品を回して見られる

### ドット絵から作る

右上の **読み込む** → **ドット絵** でドット絵の画像（PNG）を選ぶと、1番のブロックを並べた作品にする。大きさは 128×128 ドットまで。

| 操作 | 動き |
| --- | --- |
| ドラッグ / ピンチ | 回す / 拡大・縮小する |
| ななめ・正面・横・上 | その向きにカメラを回す |
| 画像を保存 | 今の見た目を画像にする |
| …（右上）→ パーツ表を見る | 使うパーツと個数の表を出す。画像で保存できる |
| …（右上）→ 背景 | 草原・海辺・夜の風景に切り替える |
| …（右上）→ 縦横比 | 保存する画像の縦横比を設定 |

- パーツは `parts/`、作品は `models/` に YAML で置いている。書き方と開発の決まりは [AGENTS.md](AGENTS.md)
- AI 向けの説明は [/llms.txt](https://newblock-simulator.eiscue.workers.dev/llms.txt)。設計スキルは `/mcp`（Skills over MCP）で配っている

## スキルの改善

Claude が使う設計スキルは、うまくいかなかった例をもとに直していく

1. 作品がおかしかったら、[issue のフォーム](https://github.com/teach310/newblock-simulator/issues/new?template=skill.yml)で報告する。頼んだ文と、Claude が返した URL を書く（URL に設計データが入っているので、同じ作品を再現できる）
2. 原因がスキルの手順なら `.claude/skills/newblock-design/SKILL.md` を直して PR を出す。パーツのデータやシミュレーターの不具合なら、そちらを直す
3. 報告と同じ文で頼み直して、良くなったかを確かめる
4. main にマージすると `/mcp` から配るスキルも新しくなり、次に使うときから全員に届く

## ライセンス

[MIT](LICENSE)