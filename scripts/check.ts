// モデルを検証する。使い方: npm run check [-- モデル名 ...]
// 接続の指定ミス、つながっていないパーツ、パーツ同士の重なりを調べ、外寸と使用パーツを出す。
import { models } from '../src/models'
import { modelReport } from '../src/report'

const names = process.argv.slice(2).map((n) => n.replace(/^models\//, '').replace(/\.(yaml|json)$/, ''))
const targets = models.filter((m) => names.length === 0 || names.includes(m.file.replace('.yaml', '')))

const unknown = names.filter((n) => !models.some((m) => m.file === `${n}.yaml`))
for (const n of unknown) console.error(`models/${n}.yaml がない`)

let failed = unknown.length > 0
for (const model of targets) {
  console.log(`\n■ ${model.file.replace('.yaml', '')}${model.name ? `（${model.name}）` : ''}`)
  for (const line of modelReport(model)) console.log(`  ${line}`)
  if (model.errors.length > 0) failed = true
}

process.exit(failed ? 1 : 0)
