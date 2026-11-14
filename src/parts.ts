import { parse } from 'yaml'

export type Vec2 = [number, number]

export type OutlineItem = Vec2 | { arc_to: Vec2; center: Vec2; dir: 'cw' | 'ccw' }

export interface Hole {
  center: Vec2
  size: Vec2
  rot_deg: number
}

export interface Connector {
  type: 'tab' | 'slot' | 'hole'
  pos: Vec2
  dir?: Vec2
  rot_deg?: number
}

interface PartBase {
  number: string
  size: [number, number, number]
  colors: string[]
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

export type Part = GridPart | CustomPart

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
  } else {
    errors.push('kind は grid か custom')
  }
  return errors
}
