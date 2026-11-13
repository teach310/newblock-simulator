import * as THREE from 'three'
import { gridRows, type CustomPart, type GridPart, type Part, type Vec2 } from './parts'

/**
 * パーツを正面から見た輪郭（単位座標、y 上向き）を返す。
 * grid は shape の左下を原点、custom は YAML に書かれた座標そのまま。
 */
export function partShapes(part: Part): THREE.Shape[] {
  return part.kind === 'grid' ? gridShapes(part) : [customShape(part)]
}

/** 輪郭を奥行（size[2]）ぶん押し出した立体。z は 0 から奥行まで。 */
export function partGeometry(part: Part): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(partShapes(part), {
    depth: part.size[2],
    bevelEnabled: false,
    curveSegments: 48,
  })
}

// 埋まりマスの境界の辺をたどって、外周と穴のループに分ける。
function gridShapes(part: GridPart): THREE.Shape[] {
  const rows = gridRows(part)
  const h = rows.length
  const filled = (x: number, y: number) => rows[h - 1 - y]?.[x] === '#'

  // 埋まりマスを左手に見る向き（反時計回り）の辺を集める。
  const next = new Map<string, Vec2[]>()
  const addEdge = (a: Vec2, b: Vec2) => {
    const k = a.join(',')
    next.set(k, [...(next.get(k) ?? []), b])
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < rows[h - 1 - y].length; x++) {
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
