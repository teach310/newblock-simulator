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

// アプリの画面と同じ色。上の帯は青で、下の縁はブロックの凹凸。札は紺の枠と影。
const INK = '#1d2a44'
const BLUE = '#1f6fe5'
const YELLOW = '#ffd426'
const STAGE = '#f2f6fd'
const SUB = '#5b6880'
const FONT = "'Zen Maru Gothic', 'Hiragino Maru Gothic ProN', 'Hiragino Sans', sans-serif"

const WIDTH = 1080
const PAD = 48
const GAP = 24
const HEAD = 168
const TOOTH = 28

/**
 * パーツ表を1枚の画像に描く。画面でもこの画像をそのまま見せ、保存もこの画像にする。
 * thumbnail はパーツの絵（data URL）を返す関数。
 */
export async function drawSheet(
  title: string,
  entries: SheetEntry[],
  thumbnail: (part: Part, code: string) => string,
): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`900 40px ${FONT}`), document.fonts.load(`700 28px ${FONT}`)])
  const images = await Promise.all(entries.map((e) => loadImage(thumbnail(e.part, e.colors[0][0]))))

  // 種類が多いほど列を増やし、スマホの縦長の画面に1枚で収まる形にする。
  const cols = entries.length <= 4 ? 2 : entries.length <= 9 ? 3 : 4
  const tileW = (WIDTH - PAD * 2 - GAP * (cols - 1)) / cols
  const imageH = tileW * 0.52
  const fontSize = Math.min(34, tileW * 0.14)
  // 何がいくつ要るかを読むための表なので、個数をいちばん大きく出す。
  const countSize = Math.min(72, tileW * 0.22)
  const lineH = countSize * 1.2
  const tileH = (e: SheetEntry) => 16 + imageH + e.colors.length * lineH + 20
  const rows: SheetEntry[][] = []
  for (let i = 0; i < entries.length; i += cols) rows.push(entries.slice(i, i + cols))
  const rowHeights = rows.map((row) => Math.max(...row.map(tileH)))
  const total = entries.reduce((sum, e) => sum + e.colors.reduce((s, [, n]) => s + n, 0), 0)
  const height = HEAD + TOOTH + PAD + rowHeights.reduce((a, b) => a + b + GAP, 0) + 64

  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = Math.ceil(height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  // 上の帯。題名と、種類と合計の札。
  ctx.fillStyle = BLUE
  ctx.fillRect(0, 0, WIDTH, HEAD)
  for (let x = 0; x < WIDTH; x += TOOTH * 2) ctx.fillRect(x, HEAD, TOOTH, TOOTH * 0.6)
  ctx.textBaseline = 'middle'
  const badge = `${entries.length}種類　${total}個`
  ctx.font = `900 40px ${FONT}`
  const badgeW = ctx.measureText(badge).width + 48
  ctx.fillStyle = '#ffffff'
  ctx.font = `900 46px ${FONT}`
  ctx.fillText(fit(ctx, `${title}のパーツ`, WIDTH - PAD * 2 - badgeW - 24), PAD, HEAD / 2)
  const bx = WIDTH - PAD - badgeW
  roundRect(ctx, bx, HEAD / 2 - 34, badgeW, 68, 14, YELLOW, 4)
  ctx.fillStyle = INK
  ctx.font = `900 40px ${FONT}`
  ctx.fillText(badge, bx + 24, HEAD / 2 + 1)

  // パーツの札。左上に番号、真ん中に絵、下に色と個数。
  let y = HEAD + TOOTH + PAD
  rows.forEach((row, r) => {
    row.forEach((entry, c) => {
      const x = PAD + c * (tileW + GAP)
      const h = rowHeights[r]
      roundRect(ctx, x, y + 6, tileW, h, 20, INK, 0)
      roundRect(ctx, x, y, tileW, h, 20, STAGE, 4)
      const image = images[entries.indexOf(entry)]
      const size = Math.min(imageH, tileW - 32)
      ctx.drawImage(image, x + (tileW - size) / 2, y + 16, size, size)

      const labelSize = fontSize * 1.3
      ctx.font = `900 ${labelSize}px ${FONT}`
      const label = `${Number(entry.part.number)}番`
      const labelW = ctx.measureText(label).width + 24
      roundRect(ctx, x + 12, y + 12, labelW, labelSize * 1.4, 10, '#ffffff', 3)
      ctx.fillStyle = INK
      ctx.fillText(label, x + 24, y + 12 + labelSize * 0.72)

      // 1行に1色。色の丸と大きな個数を、札の真ん中にそろえて並べる。
      ctx.font = `900 ${countSize}px ${FONT}`
      const dot = countSize * 0.36
      const countW = Math.max(...entry.colors.map(([, n]) => ctx.measureText(`×${n}`).width))
      const left = x + (tileW - (dot * 2 + 14 + countW)) / 2
      entry.colors.forEach(([code, count], i) => {
        const ly = y + 16 + imageH + lineH * (i + 0.5)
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
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.lineWidth = 3
  ctx.strokeStyle = INK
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

/** 幅に収まらない文字は、横に縮めずに末尾を「…」にする。 */
function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text
  let s = text
  while (s.length > 1 && ctx.measureText(`${s}…`).width > width) s = s.slice(0, -1)
  return `${s}…`
}

/** 角の丸い四角を塗り、border が 0 でなければ紺で縁取る。 */
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string, border: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fillStyle = fill
  ctx.fill()
  if (border > 0) {
    ctx.lineWidth = border
    ctx.strokeStyle = INK
    ctx.stroke()
  }
}
