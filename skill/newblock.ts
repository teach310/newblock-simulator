// スキルに入れる検証プログラム。ビルドで1つの JavaScript ファイル（newblock.mjs）にまとめ、
// パーツのデータも中に入れる。AI が自分の作業環境の Node で実行する。ネットにはつながない。
//   node newblock.mjs spec              モデルの形式とパーツ一覧を表示
//   node newblock.mjs check model.yaml  検証結果と、回して見られる URL を表示
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { parseModel } from '../src/models'
import { modelReport } from '../src/report'
import { findOverlaps } from '../src/solids'
import { modelFormat, SITE } from '../src/spec'

const [command, path] = process.argv.slice(2)

if (command === 'spec') {
  console.log(modelFormat)
} else if (command === 'check' && path) {
  const text = readFileSync(path, 'utf8')
  const model = parseModel(path.split('/').pop()!, text)
  // マスの作品は、画面では重なりを調べない（位置が式で決まる）。npm run check と同じく、ここでは調べる。
  if (model.cubes !== undefined) {
    for (const { a, b } of findOverlaps(model.placed)) model.errors.push(`${a} と ${b} が重なっている（マスの並べ方の誤り）`)
  }
  for (const line of modelReport(model)) console.log(line)
  console.log(`\nURL: ${SITE}/#model=${gzipSync(text).toString('base64url')}`)
  process.exit(model.errors.length > 0 ? 1 : 0)
} else {
  console.error('使い方: node newblock.mjs spec | node newblock.mjs check model.yaml')
  process.exit(2)
}
