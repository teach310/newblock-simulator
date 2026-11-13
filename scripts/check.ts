// モデルを検証する。使い方: npm run check [-- モデル名 ...]
// 接続の指定ミス、つながっていないパーツ、パーツ同士の重なりを調べ、外寸と使用パーツを出す。
import { models } from '../src/models'
import { common } from '../src/parts'
import { boundingSize } from '../src/solids'

const names = process.argv.slice(2).map((n) => n.replace(/^models\//, '').replace(/\.yaml$/, ''))
const targets = models.filter((m) => names.length === 0 || names.includes(m.file.replace('.yaml', '')))

const unknown = names.filter((n) => !models.some((m) => m.file === `${n}.yaml`))
for (const n of unknown) console.error(`models/${n}.yaml がない`)

let failed = unknown.length > 0
for (const model of targets) {
  console.log(`\n■ ${model.file.replace('.yaml', '')}${model.name ? `（${model.name}）` : ''}`)

  const counts = new Map<string, number>()
  for (const { part, color } of model.placed) {
    const key = `${Number(part.number)}番 ${common.colors[color]?.name ?? color}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  console.log(`  パーツ ${model.placed.length}個: ${[...counts].map(([k, n]) => `${k}×${n}`).join('、')}`)

  // 外寸は最初のパーツの向きを基準にした箱の大きさ。横は最初のパーツの x、高さは y、奥行は z。
  const size = boundingSize(model.placed)
  const units = size.toArray().map((v) => +v.toFixed(2))
  const mm = size.toArray().map((v) => Math.round(v * common.unit_mm))
  console.log(`  外寸 横${units[0]} × 高さ${units[1]} × 奥行${units[2]} 単位（${mm.join(' × ')} mm）`)

  if (model.errors.length === 0) {
    console.log('  問題なし')
  } else {
    failed = true
    for (const error of model.errors) console.log(`  ✗ ${error}`)
  }
}

process.exit(failed ? 1 : 0)
