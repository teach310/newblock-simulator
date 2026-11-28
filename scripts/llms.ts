// AI 向けの説明 public/llms.txt を、パーツ DB から生成する。ビルドと開発サーバーの起動時に実行される。
import { mkdirSync, writeFileSync } from 'node:fs'
import { parts } from '../src/parts'
import { modelFormat, SITE } from '../src/spec'

const text = `# ニューブロック シミュレーター

学研ニューブロックの作品を、接続の指定だけで書いて 3D 表示・検証するツール。
AI がモデルを YAML で書き、URL に入れてブラウザで開くと、検証結果と画像が得られる。サーバーには何も保存しない。

サイト: ${SITE}

## 手順

1. 下の形式でモデルの YAML を書く。
2. YAML を gzip し、base64url（base64 の + / を - _ に変え、末尾の = を省く）にする。
   \`M=$(gzip -c model.yaml | base64 | tr -d '\\n' | tr '+/' '-_' | tr -d '=')\`
   gzip しない base64url も読めるが、URL が長くなる。
3. 検証する。\`${SITE}/#view=report&model=$M\` をヘッドレスブラウザで開き、\`<pre id="report">\` の中身を読む。
   \`chrome --headless --virtual-time-budget=5000 --dump-dom "${SITE}/#view=report&model=$M"\`
   最後の行が「問題なし」になるまで YAML を直す。✗ の行がエラー。外寸が想定どおりかも確かめる。
   パーツごとの占める範囲（最初のパーツの座標で、x 右・y 上・z 手前）も出るので、向きはこれで確かめる。
4. 画像にする。\`${SITE}/#view=image&az=30&el=20&model=$M\` のスクリーンショットを撮る。
   \`chrome --headless --window-size=1200,800 --virtual-time-budget=5000 --screenshot=out.png "${SITE}/#view=image&az=30&el=20&model=$M"\`
5. 人に見せるときは \`${SITE}/#model=$M\` を渡す。回して見たり、画像を保存したりできる。

Claude（claude.ai やアプリ）では、コネクタに \`${SITE}/mcp\` を追加すると、設計の手順と検証プログラムがスキルとして使える。

URL の # 以降の項目:

- \`model\`: モデルの YAML を gzip して base64url にしたもの
- \`az\`: カメラの左右の角度（度）。0 が正面（z の大きい側。\`rotate\` がなければ最初のパーツの表側）、正の値で右へ回り込む。180 で真後ろ
- \`el\`: カメラの上下の角度（度）。正の値で上から見下ろす。-89〜89
- \`bg\`: 背景の風景。\`meadow\` = 草原、\`beach\` = 海辺、\`night\` = 夜。省略すると無地
- \`ratio\`: 3D の縦横比。\`16:9\` / \`4:3\` / \`1:1\` / \`3:4\`。省略すると画面いっぱい。画面の「画像を保存」もこの比の決まった大きさになる
- \`view\`: \`image\` = 3D だけを表示、\`report\` = 検証結果のテキストだけを表示。省略すると通常の画面

${modelFormat}`

mkdirSync('public', { recursive: true })
writeFileSync('public/llms.txt', text)
console.log(`public/llms.txt を生成（${parts.length}パーツ）`)
