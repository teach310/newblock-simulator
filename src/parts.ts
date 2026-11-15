import { parse } from 'yaml'

export type Vec2 = [number, number]

export type OutlineItem = Vec2 | { arc_to: Vec2; center: Vec2; dir: 'cw' | 'ccw' }

/**
 * 貫通穴。size なら四角（rot_deg で傾ける）、diameter なら丸、
 * arc なら円弧に沿った両端の丸い長穴（arc.radius の円弧上で from_deg から to_deg まで、幅 width）。
 */
export interface Hole {
  center?: Vec2
  size?: Vec2
  rot_deg?: number
  diameter?: number
  arc?: { center: Vec2; radius: number; from_deg: number; to_deg: number }
  width?: number
}

/**
 * 接続点。tab = 凸、slot = 凹、hole = 四角い穴、
 * shaft = 丸い軸（穴や丸穴の中で自由に回る）、round_hole = 丸穴（丸い軸だけが入る）。
 */
export interface Connector {
  type: 'tab' | 'slot' | 'hole' | 'shaft' | 'round_hole'
  pos: Vec2
  dir?: Vec2
  rot_deg?: number
}

/**
 * solid パーツを組み立てる立体。
 * extrude: 輪郭を z の範囲だけ押し出した柱。z を省くと奥行いっぱい。
 * cylinder: 軸が板の面内（z = 奥行の中央）にある円柱。from から to まで。
 * sphere: 中心が板の面内（z = 奥行の中央）にある球。
 */
export type Body =
  | { type: 'extrude'; outline: OutlineItem[]; holes?: Hole[]; z?: [number, number] }
  | { type: 'cylinder'; from: Vec2; to: Vec2; radius: number }
  | { type: 'sphere'; center: Vec2; radius: number }

interface PartBase {
  number: string
  size: [number, number, number]
  colors: string[]
  /**
   * 外部の AI 向けの短い説明。llms.txt に出す。形と、確かめた事実（差すと回る、など）だけを書く。
   * 「〇〇に使う」「同じ平面でつなぐ」のような使い方を限定する書き方はしない（ほかの使い方を考えなくなる）。
   */
  note?: string
  source?: {
    url?: string
    official_size_mm?: [number, number, number]
    shape_from?: string
  }
}

export interface GridPart extends PartBase {
  kind: 'grid'
  shape: string
}

export interface CustomPart extends PartBase {
  kind: 'custom'
  outline: OutlineItem[]
  holes?: Hole[]
  connectors?: Connector[]
}

/** 厚さが場所で違うパーツや、回転体を含むパーツ（車輪、車軸など）。 */
export interface SolidPart extends PartBase {
  kind: 'solid'
  bodies: Body[]
  connectors?: Connector[]
}

export type Part = GridPart | CustomPart | SolidPart

export interface Common {
  unit_mm: number
  connector: { width: number; depth: number }
  colors: Record<string, { name: string; hex: string; clear?: boolean }>
}

const NEIGHBORS: Vec2[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

// parts/*.yaml を丸ごと読み込む。YAML を保存すると Vite がページを再読み込みする。
const files = import.meta.glob('../parts/*.yaml', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

export interface LoadedPart {
  file: string
  part?: Part
  errors: string[]
}

export let common: Common
export const parts: LoadedPart[] = []

for (const [path, text] of Object.entries(files).sort(([a], [b]) => a.localeCompare(b))) {
  const file = path.split('/').pop()!
  if (file === '_common.yaml') {
    common = parse(text) as Common
    continue
  }
  try {
    parts.push({ file, part: parse(text) as Part, errors: [] })
  } catch (e) {
    parts.push({ file, errors: [`YAML の構文エラー: ${(e as Error).message}`] })
  }
}

for (const p of parts) {
  if (p.part) p.errors.push(...validate(p.part, p.file))
}

/** shape の行を上から順に返す。 */
export function gridRows(part: GridPart): string[] {
  return part.shape
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.length > 0)
}

/**
 * shape のマスを、左下を原点・y 上向きの座標で引けるようにする。
 * o は断面が八角形のマス（穴の中で 45° 刻みに回せる軸）で、埋まりマスとして数える。
 */
export function gridCells(part: GridPart) {
  const rows = gridRows(part)
  const h = rows.length
  const w = Math.max(0, ...rows.map((r) => r.length))
  const at = (x: number, y: number) => rows[h - 1 - y]?.[x]
  return {
    w,
    h,
    filled: (x: number, y: number) => at(x, y) === '#' || at(x, y) === 'o',
    peg: (x: number, y: number) => at(x, y) === 'o',
  }
}

/**
 * 八角柱のマスの一覧。x, y はマスの左下、dir は軸の向き。
 * 隣の埋まりマスが1つなら突き出す凸で、dir はその反対向き。
 * 向かい合う2つなら棒の途中（22番の八角の棒など）。
 */
export function gridPegs(part: GridPart): { x: number; y: number; dir: Vec2 }[] {
  const { w, h, filled, peg } = gridCells(part)
  const pegs: { x: number; y: number; dir: Vec2 }[] = []
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!peg(x, y)) continue
      const sides = NEIGHBORS.filter(([dx, dy]) => filled(x + dx, y + dy))
      if (sides.length === 1) pegs.push({ x, y, dir: [-sides[0][0], -sides[0][1]] })
      if (sides.length === 2 && sides[0][0] === -sides[1][0] && sides[0][1] === -sides[1][1]) {
        pegs.push({ x, y, dir: sides[0] })
      }
    }
  }
  return pegs
}

function validate(part: Part, file: string): string[] {
  const errors: string[] = []
  if (`${part.number}.yaml` !== file) {
    errors.push(`number "${part.number}" がファイル名 ${file} と一致しない`)
  }
  if (!Array.isArray(part.size) || part.size.length !== 3) {
    errors.push('size は [横, 縦, 奥行] の3つの数')
  }
  for (const c of part.colors ?? []) {
    if (!common.colors[c]) errors.push(`色コード "${c}" が _common.yaml にない`)
  }
  if (part.kind === 'grid') {
    const rows = gridRows(part)
    if (rows.length !== part.size[1]) {
      errors.push(`shape は ${rows.length} 行だが size の縦は ${part.size[1]}`)
    }
    rows.forEach((row, i) => {
      if (row.length !== part.size[0]) {
        errors.push(`shape の ${i + 1} 行目は ${row.length} マスだが size の横は ${part.size[0]}`)
      }
      if (/[^#.o]/.test(row)) errors.push(`shape の ${i + 1} 行目に # . o 以外の文字がある`)
    })
    const pegCount = rows.join('').split('o').length - 1
    if (gridPegs(part).length !== pegCount) {
      errors.push('shape の o（断面が八角形のマス）は、隣の埋まりマスが1つだけか、向かい合う2つだけの位置に置く')
    }
  } else if (part.kind === 'custom') {
    if (!Array.isArray(part.outline) || part.outline.length < 3) {
      errors.push('outline は3点以上必要')
    } else if (!Array.isArray(part.outline[0])) {
      errors.push('outline の最初は点 [x, y] で始める')
    }
  } else if (part.kind === 'solid') {
    if (!Array.isArray(part.bodies) || part.bodies.length === 0) errors.push('bodies が空')
    for (const [i, body] of (part.bodies ?? []).entries()) {
      if (body.type === 'extrude' && !Array.isArray(body.outline?.[0])) {
        errors.push(`bodies の ${i + 1} 番目: outline は点 [x, y] で始める`)
      } else if (!['extrude', 'cylinder', 'sphere'].includes(body.type)) {
        errors.push(`bodies の ${i + 1} 番目: type は extrude か cylinder か sphere`)
      }
    }
  } else {
    errors.push('kind は grid か custom か solid')
  }
  return errors
}
