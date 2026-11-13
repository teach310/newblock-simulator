import type { LoadedModel } from './models'
import { common } from './parts'
import { boundingSize } from './solids'

/** モデルの検証結果を、人と AI が読める行にまとめる。問題がなければ最後の行は「問題なし」。 */
export function modelReport(model: LoadedModel): string[] {
  const lines: string[] = []

  const counts = new Map<string, number>()
  for (const { part, color } of model.placed) {
    const key = `${Number(part.number)}番 ${common.colors[color]?.name ?? color}`
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  lines.push(`パーツ ${model.placed.length}個: ${[...counts].map(([k, n]) => `${k}×${n}`).join('、')}`)

  // 外寸は最初のパーツの向きを基準にした箱の大きさ。横は最初のパーツの x、高さは y、奥行は z。
  const size = boundingSize(model.placed)
  const units = size.toArray().map((v) => +v.toFixed(2))
  const mm = size.toArray().map((v) => Math.round(v * common.unit_mm))
  lines.push(`外寸 横${units[0]} × 高さ${units[1]} × 奥行${units[2]} 単位（${mm.join(' × ')} mm）`)

  if (model.errors.length === 0) lines.push('問題なし')
  else lines.push(...model.errors.map((error) => `✗ ${error}`))
  return lines
}
