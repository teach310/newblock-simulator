import * as THREE from 'three'
import { partShapes } from './geometry'
import { gridCells, type CustomPart, type GridPart, type Part, type Vec2 } from './parts'

export type ConnectorType = 'tab' | 'slot' | 'hole' | 'shaft' | 'round_hole'

/**
 * 接続点。パーツのローカル座標（板は xy 平面、厚みは z 方向）で表す。
 * 大きさはどれも 1×1×1 単位。shaft（丸い軸）と round_hole（丸穴）は断面が丸く、差すと自由に回る。
 */
export interface ConnectorFrame {
  type: ConnectorType
  /** 接続部の中心。 */
  pos: THREE.Vector3
  /** 凸が突き出す向き、凹が開いている向き、丸い軸の軸の向き。穴は辺の向き。板の面内の単位ベクトル。 */
  dir: THREE.Vector3
  /** 八角形の凸。穴や凹に差したとき、軸まわりに 45° 刻みで回せる。 */
  round?: boolean
}

/** 向きの指定。grid パーツでは上下左右、custom パーツではベクトルも使える。 */
export type DirSpec = 'left' | 'right' | 'up' | 'down' | Vec2

const DIRS: Record<string, Vec2> = { left: [-1, 0], right: [1, 0], up: [0, 1], down: [0, -1] }
const DIR_LABEL: Record<string, string> = { '-1,0': 'left', '1,0': 'right', '0,1': 'up', '0,-1': 'down' }
const TOLERANCE = 0.02

/** 目印になる接続点（凸・凹・穴・丸い軸・丸穴）の一覧。 */
export function connectorsOf(part: Part): ConnectorFrame[] {
  const z = part.size[2] / 2
  if (part.kind === 'grid') return gridConnectors(part, z)
  return (part.connectors ?? []).map((c) => {
    const rot = THREE.MathUtils.degToRad(c.rot_deg ?? 0)
    const dir = c.dir ? new THREE.Vector3(c.dir[0], c.dir[1], 0) : new THREE.Vector3(Math.cos(rot), Math.sin(rot), 0)
    return { type: c.type, pos: new THREE.Vector3(c.pos[0], c.pos[1], z), dir: dir.normalize() }
  })
}

const isPlug = (c: ConnectorFrame) => c.type === 'tab' || c.type === 'shaft'

/** 受ける側（凹か穴か丸穴）を位置で探す。grid はそのマスの中ならどこを指してもよい。 */
export function findSocket(part: Part, at: Vec2): ConnectorFrame {
  const sockets = connectorsOf(part).filter((c) => !isPlug(c))
  const found = sockets.find((c) => matches(part, c.pos, at))
  if (found) return found
  const list = sockets.map((c) => `[${fmt(c.pos.x)}, ${fmt(c.pos.y)}]`).join(' ')
  throw new Error(`${name(part)}の [${at.join(', ')}] は凹でも穴でもない（あるのは ${list || 'なし'}）`)
}

/**
 * 入る側を位置と向きで探す。dir は相手に入っていく向き。
 * grid は外に面した埋まりマスならどこでもよい。custom と solid は connectors に書いた凸と丸い軸。
 * custom はそれに加えて、輪郭の直線の縁の上の点も指せる（凹で縁をはさむ接続）。
 */
export function findPlug(
  part: Part,
  at: Vec2,
  dirSpec?: DirSpec,
): { type: 'tab' | 'shaft'; pos: THREE.Vector3; dir: THREE.Vector3; round: boolean } {
  const z = part.size[2] / 2
  const tabs = connectorsOf(part).filter(isPlug)
  const tab = tabs.find((c) => matches(part, c.pos, at))
  const dir = dirSpec ? toVector(dirSpec) : tab?.dir.clone()

  if (part.kind !== 'grid') {
    if (tab) return { type: tab.type as 'tab' | 'shaft', pos: tab.pos, dir: dir!, round: false }
    const normal = part.kind === 'custom' ? edgeNormal(part, at) : undefined
    if (!normal) {
      const list = tabs.map((c) => `[${fmt(c.pos.x)}, ${fmt(c.pos.y)}]`).join(' ')
      const edge = part.kind === 'custom' ? '、直線の縁の上でもない' : ''
      throw new Error(`${name(part)}の [${at.join(', ')}] に凸も丸い軸もない${edge}（凸と丸い軸は ${list || 'なし'}）`)
    }
    // 縁の上の点を指した場合。入る側のマスは縁のすぐ内側の 1×1×1 で、入っていく向きは縁の外向き。
    const pos = new THREE.Vector3(at[0], at[1], z).addScaledVector(normal, -0.5)
    return { type: 'tab', pos, dir: normal, round: false }
  }

  const { filled } = gridCells(part)
  const [x, y] = [Math.floor(at[0]), Math.floor(at[1])]
  if (!filled(x, y)) throw new Error(`${name(part)}の [${at.join(', ')}] は埋まりマスではない`)
  const open = Object.values(DIRS).filter(([dx, dy]) => !filled(x + dx, y + dy))
  const openLabels = open.map((d) => DIR_LABEL[d.join(',')]).join(', ')
  if (!dir) throw new Error(`${name(part)}の [${at.join(', ')}] は凸ではないので dir が必要（指定できるのは ${openLabels}）`)
  if (!open.some(([dx, dy]) => Math.abs(dx - dir.x) < TOLERANCE && Math.abs(dy - dir.y) < TOLERANCE)) {
    throw new Error(`${name(part)}の [${at.join(', ')}] は dir の向きが外に面していない（面しているのは ${openLabels || 'なし'}）`)
  }
  return { type: 'tab', pos: new THREE.Vector3(x + 0.5, y + 0.5, z), dir, round: !!tab?.round }
}

/**
 * at が輪郭の直線の縁の上にあれば、その縁の外向きの法線を返す。
 * 幅1の凹が縁に収まるよう、縁の両端から 0.5 以上離れていること。円弧の縁と穴の縁は対象外。
 */
function edgeNormal(part: CustomPart, at: Vec2): THREE.Vector3 | undefined {
  const outward = THREE.ShapeUtils.isClockWise(partShapes(part)[0].getPoints()) ? -1 : 1
  for (const [a, b] of straightEdges(part)) {
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const length = Math.hypot(dx, dy)
    const along = ((at[0] - a[0]) * dx + (at[1] - a[1]) * dy) / length
    const off = Math.abs((at[0] - a[0]) * dy - (at[1] - a[1]) * dx) / length
    if (off > TOLERANCE || along < -TOLERANCE || along > length + TOLERANCE) continue
    if (along < 0.5 - TOLERANCE || along > length - 0.5 + TOLERANCE) {
      throw new Error(`${name(part)}の [${at.join(', ')}] は縁の端に近すぎる（端から 0.5 以上離す）`)
    }
    return new THREE.Vector3((dy / length) * outward, (-dx / length) * outward, 0)
  }
  return undefined
}

/** 輪郭のうち、凹ではさめる直線の縁（長さ1以上）。始点と終点の組。 */
export function straightEdges(part: CustomPart): [Vec2, Vec2][] {
  const points = part.outline.map((item) => (Array.isArray(item) ? item : item.arc_to))
  const edges: [Vec2, Vec2][] = []
  for (let i = 0; i < points.length; i++) {
    const next = part.outline[(i + 1) % points.length]
    if (!Array.isArray(next)) continue // 次の点までが円弧
    if (Math.hypot(next[0] - points[i][0], next[1] - points[i][1]) >= 1 - TOLERANCE) edges.push([points[i], next])
  }
  return edges
}

function toVector(spec: DirSpec): THREE.Vector3 {
  const v = typeof spec === 'string' ? DIRS[spec] : spec
  if (!Array.isArray(v) || v.length !== 2) throw new Error(`dir "${spec}" は left / right / up / down か [x, y]`)
  return new THREE.Vector3(v[0], v[1], 0).normalize()
}

function matches(part: Part, pos: THREE.Vector3, at: Vec2): boolean {
  if (part.kind === 'grid') return Math.floor(at[0]) === Math.floor(pos.x) && Math.floor(at[1]) === Math.floor(pos.y)
  return Math.abs(at[0] - pos.x) < TOLERANCE && Math.abs(at[1] - pos.y) < TOLERANCE
}

const name = (part: Part) => `${Number(part.number)}番`
const fmt = (n: number) => String(+n.toFixed(2))

/**
 * shape のマスから接続点を導出する。
 * - 凸: 埋まりマスで、隣の埋まりマスが1つだけ（1マス突き出ている）。shape の o は八角形の凸
 * - 凹: 外側とつながった空きマスで、3方を埋まりマスに囲まれている
 * - 穴: 外側とつながっていない空きマス（横長の穴は1マスごとに1つ）
 */
function gridConnectors(part: GridPart, z: number): ConnectorFrame[] {
  const { w, h, filled, peg } = gridCells(part)

  // 1マス外側まで含めた範囲で、外から届く空きマスを塗る。
  const outside = new Set<string>()
  const queue: Vec2[] = [[-1, -1]]
  while (queue.length > 0) {
    const [x, y] = queue.pop()!
    const key = `${x},${y}`
    if (x < -1 || y < -1 || x > w || y > h || outside.has(key) || filled(x, y)) continue
    outside.add(key)
    for (const [dx, dy] of Object.values(DIRS)) queue.push([x + dx, y + dy])
  }

  const result: ConnectorFrame[] = []
  const add = (type: ConnectorType, x: number, y: number, dx: number, dy: number) => {
    const frame: ConnectorFrame = { type, pos: new THREE.Vector3(x + 0.5, y + 0.5, z), dir: new THREE.Vector3(dx, dy, 0) }
    if (type === 'tab' && peg(x, y)) frame.round = true
    result.push(frame)
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = 0; x < w; x++) {
      const filledSides = Object.values(DIRS).filter(([dx, dy]) => filled(x + dx, y + dy))
      if (filled(x, y)) {
        if (filledSides.length === 1) add('tab', x, y, -filledSides[0][0], -filledSides[0][1])
      } else if (!outside.has(`${x},${y}`)) {
        add('hole', x, y, 1, 0)
      } else if (filledSides.length === 3) {
        const [dx, dy] = Object.values(DIRS).find(([dx, dy]) => !filled(x + dx, y + dy))!
        add('slot', x, y, dx, dy)
      }
    }
  }
  return result
}
