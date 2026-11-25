// AI 向けの説明 public/llms.txt を、パーツ DB から生成する。ビルドと開発サーバーの起動時に実行される。
import { mkdirSync, writeFileSync } from 'node:fs'
import { connectorsOf, straightEdges } from '../src/connectors'
import { common, gridRows, parts } from '../src/parts'

// 公開先の URL。変えるときは README と AGENTS.md も直す。
const SITE = 'https://newblock-simulator.eiscue.workers.dev'

const fmt = (n: number) => String(+n.toFixed(2))
const DIR: Record<string, string> = { '1,0': 'right', '-1,0': 'left', '0,1': 'up', '0,-1': 'down' }
const dirLabel = (x: number, y: number) => DIR[`${Math.round(x)},${Math.round(y)}`] ?? `[${fmt(x)}, ${fmt(y)}]`

const partSections = parts
  .filter((p) => p.part && p.errors.length === 0)
  .map(({ part }) => {
    const p = part!
    const connectors = connectorsOf(p)
    const list = (type: string, withDir: boolean) =>
      connectors
        .filter((c) => c.type === type)
        .map((c) => `[${fmt(c.pos.x)}, ${fmt(c.pos.y)}]${withDir ? ` ${dirLabel(c.dir.x, c.dir.y)}` : ''}${c.round ? '（八角形）' : ''}`)
        .join('、') || 'なし'
    const lines = [
      `### part: "${p.number}"（${Number(p.number)}番）`,
      `大きさ ${p.size.join(' × ')} 単位。色 ${p.colors.join(', ')}`,
    ]
    if (p.note) lines.push(p.note)
    if (p.kind === 'grid') lines.push('```', ...gridRows(p), '```')
    else if (p.kind === 'custom') {
      lines.push('マス目に沿わない形。plug にできるのは、下の凸と丸い軸、それに直線の縁の上の点。')
      const edges = straightEdges(p)
        .map(([a, b]) => `[${fmt(a[0])}, ${fmt(a[1])}]→[${fmt(b[0])}, ${fmt(b[1])}]`)
        .join('、')
      if (edges) lines.push(`- 直線の縁（凹ではさめる。plug.at に縁の上の点を書く。端から 0.5 以上離す）: ${edges}`)
    }
    else lines.push('立体的な形（車輪や車軸など）。plug にできるのは下の凸と丸い軸だけ。')
    lines.push(
      `- 凹（位置と開いている向き）: ${list('slot', true)}`,
      `- 穴: ${list('hole', false)}`,
      `- 凸（位置と突き出す向き）: ${list('tab', true)}`,
    )
    if (connectors.some((c) => c.type === 'round_hole')) lines.push(`- 丸穴: ${list('round_hole', false)}`)
    if (connectors.some((c) => c.type === 'shaft')) lines.push(`- 丸い軸（位置と軸の向き）: ${list('shaft', true)}`)
    return lines.join('\n')
  })
  .join('\n\n')

const colors = Object.entries(common.colors)
  .map(([code, c]) => `${code}=${c.name}`)
  .join('、')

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

URL の # 以降の項目:

- \`model\`: モデルの YAML を gzip して base64url にしたもの
- \`az\`: カメラの左右の角度（度）。0 が正面（z の大きい側。\`rotate\` がなければ最初のパーツの表側）、正の値で右へ回り込む。180 で真後ろ
- \`el\`: カメラの上下の角度（度）。正の値で上から見下ろす。-89〜89
- \`bg\`: 背景の風景。\`meadow\` = 草原、\`beach\` = 海辺、\`night\` = 夜。省略すると無地
- \`ratio\`: 3D の縦横比。\`16:9\` / \`4:3\` / \`1:1\` / \`3:4\`。省略すると画面いっぱい。画面の「画像を保存」もこの比の決まった大きさになる
- \`view\`: \`image\` = 3D だけを表示、\`report\` = 検証結果のテキストだけを表示。省略すると通常の画面

## モデルの形式

\`\`\`yaml
name: 作品名
parts:
  - { id: base, part: "005", color: w }
  - { id: cross, part: "009", color: y }
joints:
  # base の右の凹に、9番の凹の奥のマスを直角に交差させる
  - socket: { part: base, at: [8.5, 2.5] }
    plug: { part: cross, at: [1.5, 1.5], dir: left }
    roll: 90
\`\`\`

接続ごとに、何をどこにつなぐつもりかをコメントで書いておくと、直すときに見直しやすい。

- \`parts\`: 使うパーツ。\`id\` は自由な名前、\`part\` はパーツ番号（3桁を引用符で囲む。"005"）、\`color\` は色コード。
- \`joints\`: 接続。パーツの置き場所の座標は書かない。最初のパーツを原点に置き、接続をたどって残りの位置を計算する。
  全パーツが最初のパーツからつながっていること。
- \`rotate\`: 最初のパーツにだけ書ける、作品全体の向き。\`[x, y, z]\` は x・y・z 軸まわりの角度（度）で、この順に回す。
  書かなければ、最初のパーツは図のとおり立てて置かれる（表が手前、図の上が上。y が上、z が手前）。
  正の向きは、x で上の辺が手前へ倒れ、y で右の辺が奥へ回り、z で正面から見て反時計回り。
  床のように寝かせて使う板を最初のパーツにするなら \`rotate: [-90, 0, 0]\`（上の辺を奥へ倒し、表が上）。
  書かないと作品全体が立って表示され、外寸の高さも床の長さになる。

接続はすべて「受ける側（socket）の空きマスに、入る側（plug）の埋まりマスが1マス収まる」で表す。

- \`socket.at\`: 受ける側の凹（縁の切り欠き）か穴（貫通穴）か丸穴の位置。
- \`plug.at\`: 入る側の埋まりマスの位置。凸に限らず、外に面した埋まりマスならどこでもよい
  （凹は幅1マスなので、厚み1の板の縁のどこにでもはさめる）。
- \`plug.dir\`: そのマスが相手に入っていく向き。\`left\` / \`right\` / \`up\` / \`down\`。凸なら省略でき、突き出す向きになる。
- \`via\`: どこから入るか。\`open\` = 凹の開いた側から（凹の既定）、\`front\` / \`back\` = 板の表 / 裏から（穴の既定は \`front\`）。
  表は z の大きい側で、パーツ一覧の図を見ている側。
- \`roll\`: 入る軸まわりの回転（度）。四角い凸は 90 刻み、八角形の凸は 45 刻み、丸い軸は任意の角度。
  \`via: open\` では 0 で2枚が同じ平面、180 で裏返し、90 / 270 で直角。
  \`front\` / \`back\` では、0 で入る側の板の表が凹の開いている向き（穴は右）を向く。
- \`slide\`: さらに奥へ押し込む量（単位）。棒（011）を穴に通して途中で止めるときに使う。
- \`tilt\`: 凹に入れたまま傾ける角度（度）。凹の両側の壁を結ぶ軸まわりに、入っているマスを中心に回す。
  凸を凹に差した板を、まっすぐでも直角でもない角度で何かに立てかけるときに使う（穴には使えない）。
  符号と角度は画像で確かめ、相手に当たる手前（重なりのエラーが出ない最大）にする。

\`via\` と \`roll\` は省略できる。省くと、既定の値（via は凹なら open・穴なら front、roll は 0）から順に試し、
そのパーツをほかの場所でも留めている接続とかっちり合う最初の値を使う。

- 2か所以上で留めるパーツ（2本の凸を2つの凹に差して立てる板、両端を左右の壁に渡すふたなど）は、たいてい両方の接続を書けば向きが決まる。
- ただし、留めた2か所を結ぶ線のまわりに回しても両方の接続が成り立つなら、向きは決まらず、既定に近い値が選ばれる。
  例: 両側の丸い軸を穴に通した15番の車軸（軸のまわりに回る）、同じ縁に並んだ凸2本で留めた板（その縁を軸に裏返せる）。
  こういうパーツと、1か所でしか留めないパーツは、向きを書くか、パーツの範囲で選ばれた向きを確かめる。
- 直線上にない3か所以上で留めれば、向きは必ず1つに決まる。接続の順番は関係ない。
- どの値でも合わなければ「どの via / roll でも…合わない」のエラーになる。そのときは位置（at）の間違いを疑う。

座標は、パーツ一覧の図の**左下が原点、x は右、y は上**、1マスが1単位。マスの中心を書く（左下のマスは [0.5, 0.5]）。
図は上の行から書いてあるので、上から r 行目（0始まり）・左から c 列目のマスは [c + 0.5, 行数 - 1 - r + 0.5]。
長さの単位は凹凸1つ分（約 ${common.unit_mm}mm）。板の厚みも1単位。

つなぎ方と指定の対応:

| つなぎ方 | socket | plug | 指定 |
|---|---|---|---|
| 凸を凹へ、同じ平面で | 凹 | 凸 | なし |
| 凹で板の縁をはさむ | 凹 | 縁のマス、dir は縁の外向き | roll: 90 か 270 |
| 凹同士を直角に交差 | 凹 | 相手の凹の奥のマス、dir は相手の凹が開く向き | roll: 90 か 270 |
| 凸を凹や穴へ直角に差す | 凹・穴 | 凸 | via: front か back、roll |
| 凸を凹に差して斜めに立てかける | 凹 | 凸 | tilt |
| 棒を穴に通す | 穴 | 棒の端 | via、slide |
| 丸い軸を穴や丸穴に差す（車輪など） | 穴・丸穴 | 丸い軸 | via、slide、roll は任意 |

丸い軸（shaft）は穴や丸穴の中で自由に回る。丸穴には丸い軸しか入らない。
丸い軸は凹にも渡せる（凹の幅で軸をはさむ）。そのときは via: front か back で、板を貫く向きに入れる。
丸い軸の位置は、相手の穴の中心に来る点（13番の車輪を差すなら車輪の中心）。

向きの指定（via, roll）は間違えやすい。できるだけ2か所以上で留めて、向きは省略に任せる。
書いた向きの間違いは、接続として成立して重なりもなければエラーにならないので、
検証結果の外寸とパーツの範囲、画像で確かめること。外寸が同じでも、向きを間違えたパーツは範囲が想定と違う
（寝かせるはずの板の y の幅が 1 でない、上に載せるはずの板の y が下の板と同じ、など）。

## 1番だけで作る立体（マスの作品）

1番だけで作るなら、接続を書かずに「マス」で形を書ける。1番6枚の立方体（5×5×5 単位）を1マスとし、マスを積んで形を作る。
マスは4単位（56mm）おきに並ぶ。外に見える面にだけ 1番 を貼り（中は空洞）、向きはシミュレーターが決める。

\`\`\`yaml
name: 木
colors: { t: br }  # 図の文字 → 色コード。1文字の色コード（r, b, y, g, w, o）はそのまま書ける
cubes:             # 下の段から順に、その段を上から見た図。1行目が奥、左が左。. は空き
  - |
    ...
    .t.
    ...
  - |
    ggg
    gtg
    ggg
  - |
    .g.
    ggg
    .g.
\`\`\`

- 外寸は、横 x マスなら 4x + 1 単位。
- 辺だけで接するマス（2×2 の正方形の対角だけが埋まっている）は面が重なるので実物では組めない。注意として出る（表示はできる）。
- 面で接していないマスのかたまりも、浮いている部分として注意に出る。
- \`parts\` / \`joints\` と同じファイルには書けない。

## 色コード

${colors}

パーツごとに使える色が決まっている（下の一覧）。

## パーツ一覧

図は正面（表）から見た形。# = 埋まり、. = 空き、o = 断面が八角形のマス（159番の上の凸や22番の棒。穴に差すと 45° 刻みで回せる）。

${partSections}
`

mkdirSync('public', { recursive: true })
writeFileSync('public/llms.txt', text)
console.log(`public/llms.txt を生成（${parts.length}パーツ）`)
