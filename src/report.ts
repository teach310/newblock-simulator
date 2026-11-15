import type { LoadedModel } from './models'
import { common } from './parts'
import { boundingSize, partBounds } from './solids'

/** モデルの検証結果を、人と AI が読める行にまとめる。問題がなければ最後の行は「問題なし」。 */
export function modelReport(model: LoadedModel): string[] {
  const lines: string[] = []

  const counts = new Map<string, number>()
  for (const { part, color } of model.placed) {
    const key = `${Number(part.number)}番 ${common.colors[color]?.name ?? color}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  lines.push(`パーツ ${model.placed.length}個: ${[...counts].map(([k, n]) => `${k}×${n}`).join('、')}`)

  // 外寸は作品の向き（最初のパーツとその rotate）を基準にした箱の大きさ。横は x、高さは y、奥行は z。
  const size = boundingSize(model.placed)
  const units = size.toArray().map((v) => +v.toFixed(2))
  const mm = size.toArray().map((v) => Math.round(v * common.unit_mm))
  lines.push(`外寸 横${units[0]} × 高さ${units[1]} × 奥行${units[2]} 単位（${mm.join(' × ')} mm）`)

  // 各パーツの占める範囲。外寸が同じでも向きを間違えたパーツは範囲でわかる。
  // 原点は最初のパーツの原点（grid なら左下の裏）。x が右、y が上、z が手前。rotate を書くと最初のパーツごと回る。
  lines.push('パーツの範囲（単位。x 右・y 上・z 手前。原点は最初のパーツの原点）:')
  for (const p of model.placed) {
    const { min, max } = partBounds(p)
    const range = (['x', 'y', 'z'] as const).map((a) => `${a} ${num(min[a])}〜${num(max[a])}`).join('、')
    lines.push(`  ${p.id}（${Number(p.part.number)}番）: ${range}`)
  }

  if (model.errors.length === 0) lines.push('問題なし')
  else lines.push(...model.errors.map((error) => `✗ ${error}`))
  return lines
}

/** 小数第2位までに丸める。-0 は 0 にする。 */
function num(v: number): number {
  return +v.toFixed(2) || 0
}
