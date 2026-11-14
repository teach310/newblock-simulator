import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gridCells, gridPegs, type CustomPart, type GridPart, type Part, type Vec2 } from './parts'

/**
 * パーツを正面から見た輪郭（単位座標、y 上向き）を返す。
 * grid は shape の左下を原点、custom は YAML に書かれた座標そのまま。
 */
export function partShapes(part: Part, withPegs = true): THREE.Shape[] {
  return part.kind === 'grid' ? gridShapes(part, withPegs) : [customShape(part)]
}

/** 輪郭を奥行（size[2]）ぶん押し出した立体。z は 0 から奥行まで。八角形の凸は八角柱にする。 */
export function partGeometry(part: Part): THREE.BufferGeometry {
  const body = new THREE.ExtrudeGeometry(partShapes(part, false), {
    depth: part.size[2],
    bevelEnabled: false,
    curveSegments: 48,
  })
  const pegs = part.kind === 'grid' ? gridPegs(part) : []
  if (pegs.length === 0) return body
  const z = part.size[2] / 2
  return mergeGeometries([
    body,
    ...pegs.map(({ x, y, dir }) =>
      // 面が上下左右を向く八角柱を、軸が突き出す向きになるよう寝かせる。
      new THREE.CylinderGeometry(PEG_RADIUS, PEG_RADIUS, 1, 8, 1, false, Math.PI / 8)
        .toNonIndexed()
        .rotateZ(Math.atan2(dir[1], dir[0]) - Math.PI / 2)
        .translate(x + 0.5, y + 0.5, z),
    ),
  ])
}

// 八角形の凸の外接円の半径。向かい合う面の間隔が1単位になる。
const PEG_RADIUS = 0.5 / Math.cos(Math.PI / 8)

/**
 * 立体の稜線。前面・背面の輪郭と、角の位置の奥行方向の線。
 * 面の三角形分割から拾うと面の内側に余計な線が出るので、輪郭から直接作る。
 */
export function partEdges(part: Part): THREE.BufferGeometry {
  const depth = part.size[2]
  const cornerCos = Math.cos(THREE.MathUtils.degToRad(30))
  const positions: number[] = []

  for (const shape of partShapes(part, false)) {
    const { shape: outer, holes } = shape.extractPoints(48)
    for (const raw of [outer, ...holes]) {
      // 始点と終点の重複など、同じ位置が続く点を除く。
      const loop = raw.filter((p, i) => p.distanceTo(raw[(i + 1) % raw.length]) > 1e-6)
      const n = loop.length
      for (let i = 0; i < n; i++) {
        const prev = loop[(i + n - 1) % n]
        const cur = loop[i]
        const next = loop[(i + 1) % n]
        positions.push(cur.x, cur.y, 0, next.x, next.y, 0)
        positions.push(cur.x, cur.y, depth, next.x, next.y, depth)
        // 円弧の途中のような緩い曲がりには奥行方向の線を引かない。
        const dirIn = cur.clone().sub(prev).normalize()
        const dirOut = next.clone().sub(cur).normalize()
        if (dirIn.dot(dirOut) < cornerCos) positions.push(cur.x, cur.y, 0, cur.x, cur.y, depth)
      }
    }
  }

  // 八角柱: 軸に沿った8本の線と、外に出ている端の八角形。
  const cells = part.kind === 'grid' ? gridCells(part) : undefined
  for (const { x, y, dir } of part.kind === 'grid' ? gridPegs(part) : []) {
    const corner = (k: number, end: number): [number, number, number] => {
      const a = Math.PI / 8 + (k * Math.PI) / 4
      const side = PEG_RADIUS * Math.cos(a)
      return [
        x + 0.5 + dir[0] * end - dir[1] * side,
        y + 0.5 + dir[1] * end + dir[0] * side,
        depth / 2 + PEG_RADIUS * Math.sin(a),
      ]
    }
    const ends = [-0.5, 0.5].filter((end) => !cells!.filled(x + Math.sign(end) * dir[0], y + Math.sign(end) * dir[1]))
    for (let k = 0; k < 8; k++) {
      positions.push(...corner(k, -0.5), ...corner(k, 0.5))
      for (const end of ends) positions.push(...corner(k, end), ...corner(k + 1, end))
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  return geometry
}

// 埋まりマスの境界の辺をたどって、外周と穴のループに分ける。
function gridShapes(part: GridPart, withPegs: boolean): THREE.Shape[] {
  const cells = gridCells(part)
  const { w, h } = cells
  const filled = (x: number, y: number) => cells.filled(x, y) && (withPegs || !cells.peg(x, y))

  // 埋まりマスを左手に見る向き（反時計回り）の辺を集める。
  const next = new Map<string, Vec2[]>()
  const addEdge = (a: Vec2, b: Vec2) => {
    const k = a.join(',')
    next.set(k, [...(next.get(k) ?? []), b])
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!filled(x, y)) continue
      if (!filled(x, y - 1)) addEdge([x, y], [x + 1, y])
      if (!filled(x + 1, y)) addEdge([x + 1, y], [x + 1, y + 1])
      if (!filled(x, y + 1)) addEdge([x + 1, y + 1], [x, y + 1])
      if (!filled(x - 1, y)) addEdge([x, y + 1], [x, y])
    }
  }

  const loops: Vec2[][] = []
  for (const [startKey, ends] of next) {
    while (ends.length > 0) {
      const loop: Vec2[] = [startKey.split(',').map(Number) as Vec2]
      let cur = ends.pop()!
      while (cur.join(',') !== startKey) {
        loop.push(cur)
        cur = next.get(cur.join(','))!.pop()!
      }
      loops.push(loop)
    }
  }

  const outers = loops.filter((l) => signedArea(l) > 0)
  const holes = loops.filter((l) => signedArea(l) < 0)
  return outers.map((outer) => {
    const shape = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)))
    for (const hole of holes) {
      if (contains(outer, centroid(hole))) {
        shape.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y))))
      }
    }
    return shape
  })
}

function customShape(part: CustomPart): THREE.Shape {
  const shape = new THREE.Shape()
  let cur: Vec2 = [0, 0]
  part.outline.forEach((item, i) => {
    if (Array.isArray(item)) {
      if (i === 0) shape.moveTo(item[0], item[1])
      else shape.lineTo(item[0], item[1])
      cur = item
    } else {
      const [cx, cy] = item.center
      const r = Math.hypot(cur[0] - cx, cur[1] - cy)
      const a0 = Math.atan2(cur[1] - cy, cur[0] - cx)
      const a1 = Math.atan2(item.arc_to[1] - cy, item.arc_to[0] - cx)
      shape.absarc(cx, cy, r, a0, a1, item.dir === 'cw')
      cur = item.arc_to
    }
  })
  shape.closePath()

  for (const hole of part.holes ?? []) {
    const rot = THREE.MathUtils.degToRad(hole.rot_deg ?? 0)
    const [hw, hh] = [hole.size[0] / 2, hole.size[1] / 2]
    const corners = [
      [-hw, -hh],
      [hw, -hh],
      [hw, hh],
      [-hw, hh],
    ].map(
      ([x, y]) =>
        new THREE.Vector2(
          hole.center[0] + x * Math.cos(rot) - y * Math.sin(rot),
          hole.center[1] + x * Math.sin(rot) + y * Math.cos(rot),
        ),
    )
    shape.holes.push(new THREE.Path(corners))
  }
  return shape
}

function signedArea(loop: Vec2[]): number {
  let a = 0
  for (let i = 0; i < loop.length; i++) {
    const [x1, y1] = loop[i]
    const [x2, y2] = loop[(i + 1) % loop.length]
    a += x1 * y2 - x2 * y1
  }
  return a / 2
}

function centroid(loop: Vec2[]): Vec2 {
  const n = loop.length
  return [loop.reduce((s, p) => s + p[0], 0) / n, loop.reduce((s, p) => s + p[1], 0) / n]
}

function contains(loop: Vec2[], [px, py]: Vec2): boolean {
  let inside = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i]
    const [xj, yj] = loop[j]
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
