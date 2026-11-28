import type { PlacedPart } from './models'
import { common, type Part } from './parts'

/** パーツ表の1行。パーツと、色ごとの個数（多い順）。 */
export interface SheetEntry {
  part: Part
  colors: [code: string, count: number][]
}

/** 作品のパーツを番号順にまとめる。色は多い順。 */
export function sheetEntries(placed: PlacedPart[]): SheetEntry[] {
  const byPart = new Map<string, { part: Part; colors: Map<string, number> }>()
  for (const { part, color } of placed) {
    const entry = byPart.get(part.number) ?? { part, colors: new Map() }
    entry.colors.set(color, (entry.colors.get(color) ?? 0) + 1)
    byPart.set(part.number, entry)
  }
  return [...byPart.values()]
    .sort((a, b) => Number(a.part.number) - Number(b.part.number))
    .map(({ part, colors }) => ({ part, colors: [...colors].sort((a, b) => b[1] - a[1]) }))
}

// アプリの画面と同じ色。札は縁取りのない淡い地。
const INK = '#1d2a44'
const STAGE = '#fffae8'
const SUB = '#5b6880'
const FONT = "'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', 'Hiragino Sans', sans-serif"

// 札の大きさは種類の数によらず同じにする。種類が少ないときは画像の横幅を狭める。
// 札は横長で、左にパーツの絵、右に色ごとの個数。
const TILE = 340
const TILE_IMAGE = 140
const INSET = 16
const COUNT_SIZE = 50
const LINE_H = 60
const PAD = 48
const GAP = 24

/**
 * パーツ表を1枚の画像に描く。画面でもこの画像をそのまま見せ、保存もこの画像にする。
 * thumbnail はパーツの絵（data URL）を返す関数。
 */
export async function drawSheet(
  entries: SheetEntry[],
  thumbnail: (part: Part, code: string) => string,
): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`900 40px ${FONT}`), document.fonts.load(`700 24px ${FONT}`)])
  const images = await Promise.all(entries.map((e) => loadImage(thumbnail(e.part, e.colors[0][0]))))

  // 種類が多いほど列を増やし、スマホの縦長の画面に1枚で収まる形にする。
  const cols = entries.length <= 1 ? 1 : entries.length <= 10 ? 2 : 3
  const tileW = TILE
  const gridW = cols * TILE + (cols - 1) * GAP
  const WIDTH = gridW + PAD * 2
  const gridX = PAD
  const tileH = (e: SheetEntry) => Math.max(TILE_IMAGE, e.colors.length * LINE_H) + INSET * 2
  const rows: SheetEntry[][] = []
  for (let i = 0; i < entries.length; i += cols) rows.push(entries.slice(i, i + cols))
  const rowHeights = rows.map((row) => Math.max(...row.map(tileH)))
  const height = PAD + rowHeights.reduce((a, b) => a + b + GAP, 0) + 64

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = Math.ceil(height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = STAGE
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.textBaseline = 'middle'

  // パーツの札（うっすら黄色の地に白い札）。左に絵、右に色と個数。どちらも札の高さの真ん中にそろえる。
  let y = PAD
  rows.forEach((row, r) => {
    row.forEach((entry, c) => {
      const x = gridX + c * (tileW + GAP)
      const h = rowHeights[r]
      roundRect(ctx, x, y, tileW, h, 20, '#ffffff')
      const image = images[entries.indexOf(entry)]
      ctx.drawImage(image, x + INSET, y + (h - TILE_IMAGE) / 2, TILE_IMAGE, TILE_IMAGE)

      // 何がいくつ要るかを読むための表なので、個数をいちばん大きく出す。
      ctx.font = `900 ${COUNT_SIZE}px ${FONT}`
      const dot = COUNT_SIZE * 0.36
      const left = x + INSET + TILE_IMAGE + 24
      const top = y + (h - entry.colors.length * LINE_H) / 2
      entry.colors.forEach(([code, count], i) => {
        const ly = top + LINE_H * (i + 0.5)
        colorDot(ctx, left + dot, ly, dot, code)
        ctx.fillStyle = INK
        ctx.fillText(`×${count}`, left + dot * 2 + 14, ly + 2)
      })
    })
    y += rowHeights[r] + GAP
  })

  ctx.fillStyle = SUB
  ctx.font = `700 24px ${FONT}`
  ctx.textAlign = 'right'
  ctx.fillText('ニューブロック シミュレーター', WIDTH - PAD, canvas.height - 40)
  return canvas
}

/** 色の丸。透明な色は薄く塗り、光の筋を入れて、同じ系統の不透明な色と見分けられるようにする。 */
function colorDot(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, code: string) {
  const color = common.colors[code]
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fillStyle = color?.hex ?? '#999999'
  ctx.globalAlpha = color?.clear ? 0.5 : 1
  ctx.fill()
  ctx.globalAlpha = 1
  if (color?.clear) {
    ctx.beginPath()
    ctx.arc(cx, cy, r * 0.6, Math.PI * 1.05, Math.PI * 1.45)
    ctx.lineWidth = r * 0.22
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#ffffff'
    ctx.stroke()
  }
  // 白い丸が札の地に溶けないよう、薄い輪を描く。
  ctx.beginPath()
  ctx.arc(cx, cy, r - 1, 0, Math.PI * 2)
  ctx.lineWidth = 2
  ctx.strokeStyle = 'rgb(29 42 68 / 0.15)'
  ctx.stroke()
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

/** 角の丸い四角を塗る。 */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fillStyle = fill
  ctx.fill()
}
