// ドット絵の画像を、1番だけで作るマスの作品（src/cubes.ts）にする。1ドット = 1マス、奥行は1マス。

import { flatCubesYaml } from './cubes'
import { common, parts } from './parts'

type Vec3 = [number, number, number]

/** ドット絵の画像から、マスの作品の YAML を作る。 */
export async function pixelArtYaml(file: File, name: string): Promise<string> {
  return flatCubesYaml(await readPixelArt(file), name)
}

/** 読めるドット絵の大きさ（ドット）。これより大きい絵は、実物ではまず組めない。 */
const MAX_SIZE = 32

/**
 * 画像を読み、各ドットの色を 1番 の色のうちいちばん近いものに置き換える。
 * 拡大されたドット絵は、同じ色が続く長さの最大公約数を1ドットとみなして元の大きさに戻す。
 * 透明なドットは空き。透明なところがなく、四隅が同じ色なら、その色を背景とみなして空きにする。
 */
async function readPixelArt(file: File): Promise<(string | null)[][]> {
  const bitmap = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
  const at = (x: number, y: number) => (y * width + x) * 4
  const same = (a: number, b: number) =>
    data[a] === data[b] && data[a + 1] === data[b + 1] && data[a + 2] === data[b + 2] && data[a + 3] === data[b + 3]

  let scale = 0
  for (let y = 0; y < height; y++) {
    let run = 1
    for (let x = 1; x < width; x++) {
      if (same(at(x, y), at(x - 1, y))) run++
      else [scale, run] = [gcd(scale, run), 1]
    }
    scale = gcd(scale, run)
  }
  for (let x = 0; x < width; x++) {
    let run = 1
    for (let y = 1; y < height; y++) {
      if (same(at(x, y), at(x, y - 1))) run++
      else [scale, run] = [gcd(scale, run), 1]
    }
    scale = gcd(scale, run)
  }
  const [w, h] = [Math.floor(width / scale), Math.floor(height / scale)]
  if (w > MAX_SIZE || h > MAX_SIZE) {
    throw new Error(
      `ドット絵が大きすぎる（横${w}×縦${h}ドット。${MAX_SIZE}×${MAX_SIZE} まで）。写真や JPEG ではなく、ドット絵の PNG を使う`,
    )
  }

  // 各ドットの真ん中の色。
  const cell = (i: number, row: number) => at(Math.floor((i + 0.5) * scale), Math.floor((row + 0.5) * scale))
  const cells = Array.from({ length: h }, (_, row) => Array.from({ length: w }, (_, i) => cell(i, row)))
  const transparent = cells.flat().some((p) => data[p + 3] < 128)
  const corners = [cells[0][0], cells[0][w - 1], cells[h - 1][0], cells[h - 1][w - 1]]
  const background = !transparent && corners.every((p) => same(p, corners[0])) ? corners[0] : undefined

  const palette = blockColors()
  const grid = cells.map((row) =>
    row.map((p) => {
      if (data[p + 3] < 128 || (background !== undefined && same(p, background))) return null
      const lab = oklab(data[p], data[p + 1], data[p + 2])
      return palette.reduce((best, c) => (distance(c.lab, lab) < distance(best.lab, lab) ? c : best)).code
    }),
  )
  return grid.reverse()
}

/** 1番の色（透けるクリア水色は除く）。 */
function blockColors(): { code: string; lab: Vec3 }[] {
  const part = parts.find((p) => p.part?.number === '001')!.part!
  return part.colors
    .filter((code) => common.colors[code] && !common.colors[code].clear)
    .map((code) => {
      const hex = parseInt(common.colors[code].hex.slice(1), 16)
      return { code, lab: oklab(hex >> 16, (hex >> 8) & 255, hex & 255) }
    })
}

/** sRGB（0〜255）を、見た目の色の差が距離に近くなる OKLab に変える。 */
function oklab(r: number, g: number, b: number): Vec3 {
  const linear = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  const [lr, lg, lb] = [linear(r), linear(g), linear(b)]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

function distance(a: Vec3, b: Vec3): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2
}

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b)
}
