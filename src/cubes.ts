// 1番だけで作る立体（マスの作品）。
// 1番6枚の立方体（models/cube-001.yaml）を1マスとし、マスを積んで形を作る。マスは4単位おきに並ぶ。
// 隣り合うマスのあいだの面は省き、外に見える面にだけ 1番 を貼る（中は空洞）。
//
// 1番は左右が凸、上下が凹なので、同じ向きでは隣とつながらない。どの面も、その平面の中で市松に並べる。
// マス (x, y, z) の x + y + z が偶数なら O、奇数なら R の向きで、そのマスの6面とも同じ側にする。
//   O: 上下が凹、左右が凸。R: O を面の中で90°回したもの。
// 位置は式で決まるので、接続はたどらず重なりも調べない。
// 並べ方を変えたら npm run check で確かめる（check はマスの作品でも重なりを調べる。面の縁がかみ合っていれば重ならない）。

import * as THREE from 'three'
import type { LoadedModel, PlacedPart } from './models'
import { parts } from './parts'

type Vec3 = [number, number, number]

/** マスの作品の YAML。cubes は下の段から順に、上から見た図。1行目が奥、左が左。. は空き、ほかの文字は色。 */
export interface CubesSpec {
  name?: string
  /** 図の文字 → 色コード。1文字の色コード（r, b, y, g, w, o）はそのまま書ける。 */
  colors?: Record<string, string>
  cubes: string[]
}

const FACES: { face: string; d: Vec3 }[] = [
  { face: 'front', d: [0, 0, 1] },
  { face: 'back', d: [0, 0, -1] },
  { face: 'top', d: [0, 1, 0] },
  { face: 'bottom', d: [0, -1, 0] },
  { face: 'left', d: [-1, 0, 0] },
  { face: 'right', d: [1, 0, 0] },
]

/**
 * 各面の 1番 の向きと、マス (0, 0, 0) のときの位置。マス (x, y, z) ではこれを (4x, 4y, 4z) ずらす。
 * 1番の立方体と同じ組み方。接続で組んだドット絵をシミュレーターで解いた結果から取り出した。
 */
const BASES: Record<string, { x: Vec3; y: Vec3; z: Vec3; at: Vec3 }> = {
  'back O': { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], at: [0, 0, 0] },
  'back R': { x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1], at: [5, 0, 0] },
  'front O': { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], at: [0, 0, 4] },
  'front R': { x: [0, 1, 0], y: [-1, 0, 0], z: [0, 0, 1], at: [5, 0, 4] },
  'top O': { x: [0, 0, 1], y: [1, 0, 0], z: [0, 1, 0], at: [0, 4, 0] },
  'top R': { x: [1, 0, 0], y: [0, 0, 1], z: [0, -1, 0], at: [0, 5, 0] },
  'bottom O': { x: [0, 0, 1], y: [-1, 0, 0], z: [0, -1, 0], at: [5, 1, 0] },
  'bottom R': { x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0], at: [5, 0, 0] },
  'left O': { x: [0, 1, 0], y: [0, 0, 1], z: [1, 0, 0], at: [0, 0, 0] },
  'left R': { x: [0, 0, 1], y: [0, 1, 0], z: [-1, 0, 0], at: [1, 0, 0] },
  'right O': { x: [0, -1, 0], y: [0, 0, 1], z: [-1, 0, 0], at: [5, 5, 0] },
  'right R': { x: [0, 0, 1], y: [0, -1, 0], z: [1, 0, 0], at: [4, 5, 0] },
}

/** マスの作品を読み、1番 の位置を式で出す。 */
export function cubesModel(file: string, spec: CubesSpec): LoadedModel {
  const errors: string[] = []
  const block = parts.find((p) => p.part?.number === '001')!.part!

  // マスの読み取り。段（y）は下から、行は奥から手前へ（z が増える）、列は左から右へ（x が増える）。
  const cells = new Map<string, { at: Vec3; color: string }>()
  if (!Array.isArray(spec.cubes) || spec.cubes.some((layer) => typeof layer !== 'string')) {
    throw new Error('cubes は、段ごとの上から見た図（文字列）を下の段から並べる')
  }
  const unknown = new Set<string>()
  spec.cubes.forEach((layer, y) => {
    layer
      .replace(/\n+$/, '')
      .split('\n')
      .forEach((row, z) => {
        ;[...row].forEach((char, x) => {
          if (char === '.' || char === ' ') return
          const color = spec.colors?.[char] ?? char
          if (!block.colors.includes(color)) {
            unknown.add(char)
            return
          }
          cells.set(`${x},${y},${z}`, { at: [x, y, z], color })
        })
      })
  })
  for (const char of unknown) {
    errors.push(`「${char}」は 1番 の色ではない（colors で色コードを決める。使える色: ${block.colors.join(', ')}）`)
  }

  const filled = (x: number, y: number, z: number) => cells.has(`${x},${y},${z}`)
  const placed: PlacedPart[] = []
  for (const { at, color } of cells.values()) {
    const [x, y, z] = at
    const kind = (x + y + z) % 2 === 0 ? 'O' : 'R'
    for (const { face, d } of FACES) {
      if (filled(x + d[0], y + d[1], z + d[2])) continue
      const base = BASES[`${face} ${kind}`]
      const matrix = new THREE.Matrix4()
        .makeBasis(new THREE.Vector3(...base.x), new THREE.Vector3(...base.y), new THREE.Vector3(...base.z))
        .setPosition(base.at[0] + 4 * x, base.at[1] + 4 * y, base.at[2] + 4 * z)
      placed.push({ id: `${x}_${y}_${z}_${face}`, part: block, color, matrix })
    }
  }

  // 組めない並びは注意にとどめる。実物で組めなくても、表示して遊ぶ分には困らない。
  return { file, name: spec.name, placed, errors, notes: cubeNotes(cells, filled), cubes: cells.size }
}

/**
 * 実物では組めないマスの並び。位置は図のとおり「何段目の何行目・何列目」で書く。
 * 奥行1マスの作品（ドット絵）は、絵として「下から何行目・左から何列目」で書く。
 */
function cubeNotes(cells: Map<string, { at: Vec3 }>, filled: (x: number, y: number, z: number) => boolean): string[] {
  const flat = [...cells.values()].every(({ at }) => at[2] === 0)
  const where = ([x, y, z]: Vec3) => (flat ? `下から${y + 1}行目・左から${x + 1}列目` : `${y + 1}段目の${z + 1}行目・${x + 1}列目`)
  const problems: string[] = []
  // 辺だけで接するマス。大きなドット絵では何百か所にもなるので、数と最初の1か所だけ出す。
  const touching: Vec3[] = []
  // 辺だけで接するマス。2×2 の正方形の対角だけが埋まっていると、面の縁が重なって組めない。
  const planes: [Vec3, Vec3][] = [
    [[1, 0, 0], [0, 1, 0]],
    [[1, 0, 0], [0, 0, 1]],
    [[0, 1, 0], [0, 0, 1]],
  ]
  for (const { at } of cells.values()) {
    for (const [u, v] of planes) {
      const p = (a: number, b: number): Vec3 => [at[0] + u[0] * a + v[0] * b, at[1] + u[1] * a + v[1] * b, at[2] + u[2] * a + v[2] * b]
      const has = (a: number, b: number) => filled(...p(a, b))
      if (has(1, 1) && !has(1, 0) && !has(0, 1)) touching.push(at)
      if (has(1, -1) && !has(1, 0) && !has(0, -1)) touching.push(at)
    }
  }
  if (touching.length > 0) {
    problems.push(
      `${flat ? '角' : '辺'}だけで隣と接している${flat ? 'ドット' : 'マス'}が ${touching.length} か所ある（${where(touching[0])}など）。板が重なるので実物では組めない`,
    )
  }
  // 面で接するマスのかたまりを数える。
  const seen = new Set<string>()
  let pieces = 0
  for (const [key, { at }] of cells) {
    if (seen.has(key)) continue
    pieces++
    seen.add(key)
    const stack = [at]
    while (stack.length > 0) {
      const [x, y, z] = stack.pop()!
      for (const { d } of FACES) {
        const next: Vec3 = [x + d[0], y + d[1], z + d[2]]
        const k = next.join(',')
        if (filled(...next) && !seen.has(k)) {
          seen.add(k)
          stack.push(next)
        }
      }
    }
  }
  if (pieces > 1) problems.push(`${pieces} つのかたまりに分かれていて、つながっていない（浮いている部分がある）`)
  return problems
}

/** マスの作品の YAML を書く。grid[y][x] は下から y 段目・左から x 列目の色コード（奥行1マス）。ドット絵用。 */
export function flatCubesYaml(grid: (string | null)[][], name: string): string {
  // 色コードを図の1文字に割り当てる。1文字の色コードはそのまま、それ以外は数字にする。
  const chars = new Map<string, string>()
  const spare = [...'123456789ABCDEF']
  for (const color of grid.flat()) {
    if (color == null || chars.has(color)) continue
    chars.set(color, color.length === 1 ? color : spare.shift()!)
  }
  const colors = [...chars].filter(([color, char]) => color !== char).map(([color, char]) => `"${char}": ${color}`)
  const layers = grid.map((row) => `  - "${row.map((c) => (c == null ? '.' : chars.get(c))).join('')}"`)
  return [`name: ${name}`, ...(colors.length > 0 ? [`colors: { ${colors.join(', ')} }`] : []), 'cubes:', ...layers, ''].join('\n')
}
