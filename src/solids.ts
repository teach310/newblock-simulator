import * as THREE from 'three'
import { partBodies, partShapes, type Cylinder, type Sphere } from './geometry'
import { gridPegs, type Part, type Vec2 } from './parts'

/** 位置の決まったパーツ。models.ts の PlacedPart のうち、ここで使う部分。 */
interface Placed {
  id: string
  part: Part
  matrix: THREE.Matrix4
}

export interface Overlap {
  a: string
  b: string
  /** 重なっている体積（単位の3乗）。標本点から求めた近似値。 */
  volume: number
  /** 重なりの中心。a のローカル座標。 */
  at: THREE.Vector3
}

interface Polygon {
  outer: THREE.Vector2[]
  holes: THREE.Vector2[][]
  /** 奥行方向の範囲。 */
  z: [number, number]
}

/** 八角形の凸。center はマスの中心、dir は軸の向き。 */
interface Peg {
  center: Vec2
  dir: Vec2
}

interface Solid {
  /** 押し出しの柱の輪郭。八角柱と円柱は含まない。 */
  polygons: Polygon[]
  pegs: Peg[]
  cylinders: Cylinder[]
  spheres: Sphere[]
  /** 外寸の計算に使う、立体を囲む点。 */
  corners: THREE.Vector3[]
  depth: number
  /** 立体の内側に等間隔で置いた標本点（ローカル座標）。 */
  samples: THREE.Vector3[]
  sphere: THREE.Sphere
}

// 標本点の間隔（単位）。点はマスの境界から半間隔ぶん内側に並ぶので、面で接するだけなら重なりにならない。
const STEP = 0.25
// これ未満の重なりは、円弧の近似などの誤差として無視する（標本点の数）。
const MIN_SAMPLES = 4

const cache = new Map<string, Solid>()

function solidOf(part: Part): Solid {
  const cached = cache.get(part.number)
  if (cached) return cached

  const depth = part.size[2]
  const bodies = partBodies(part)
  const polygons = bodies.prisms.flatMap(({ shapes, z }) =>
    shapes.map((shape) => {
      const { shape: outer, holes } = shape.extractPoints(24)
      return { outer, holes, z }
    }),
  )
  const pegs: Peg[] =
    part.kind === 'grid' ? gridPegs(part).map(({ x, y, dir }) => ({ center: [x + 0.5, y + 0.5], dir })) : []
  const { cylinders, spheres } = bodies

  // grid と custom は凸も含めた輪郭を、solid は柱ごとの輪郭を、奥行の範囲の両端に置く。
  const corners: THREE.Vector3[] = []
  const layers =
    part.kind === 'solid'
      ? polygons.map(({ outer, z }) => ({ points: outer, z }))
      : partShapes(part).map((shape) => ({ points: shape.extractPoints(24).shape, z: [0, depth] }))
  for (const { points, z } of layers) {
    for (const p of points) corners.push(new THREE.Vector3(p.x, p.y, z[0]), new THREE.Vector3(p.x, p.y, z[1]))
  }
  // 円柱は両端の円を、球は球そのものを囲む箱の角。
  const balls = [...cylinders.flatMap(({ from, to, radius }) => [from, to].map((center) => ({ center, radius }))), ...spheres]
  for (const { center, radius } of balls) {
    const [x, y] = center
    for (const d of [-radius, radius]) {
      corners.push(new THREE.Vector3(x + d, y + d, depth / 2 + d), new THREE.Vector3(x - d, y + d, depth / 2 - d))
      corners.push(new THREE.Vector3(x + d, y - d, depth / 2 - d), new THREE.Vector3(x - d, y - d, depth / 2 + d))
    }
  }
  const box = new THREE.Box3().setFromPoints(corners)
  const solid: Solid = { polygons, pegs, cylinders, spheres, corners, depth, samples: [], sphere: box.getBoundingSphere(new THREE.Sphere()) }
  for (let x = Math.floor(box.min.x) + STEP / 2; x < box.max.x; x += STEP) {
    for (let y = Math.floor(box.min.y) + STEP / 2; y < box.max.y; y += STEP) {
      for (let z = Math.floor(box.min.z) + STEP / 2; z < box.max.z; z += STEP) {
        if (inSolid(solid, x, y, z)) solid.samples.push(new THREE.Vector3(x, y, z))
      }
    }
  }
  cache.set(part.number, solid)
  return solid
}

/** ローカル座標の点が立体の内側にあるか。 */
function inSolid(solid: Solid, x: number, y: number, z: number): boolean {
  if (inside(solid.polygons, x, y, z)) return true
  // 円柱: 軸からの距離が半径未満で、両端の間にある。
  const inCylinder = solid.cylinders.some(({ from, to, radius }) => {
    const [ax, ay] = [to[0] - from[0], to[1] - from[1]]
    const len = Math.hypot(ax, ay)
    const along = ((x - from[0]) * ax + (y - from[1]) * ay) / len
    const side = ((y - from[1]) * ax - (x - from[0]) * ay) / len
    return along > 0 && along < len && side ** 2 + (z - solid.depth / 2) ** 2 < radius ** 2
  })
  if (inCylinder) return true
  const inSphere = solid.spheres.some(
    ({ center, radius }) => (x - center[0]) ** 2 + (y - center[1]) ** 2 + (z - solid.depth / 2) ** 2 < radius ** 2,
  )
  if (inSphere) return true
  if (z <= 0 || z >= solid.depth) return false
  // 八角柱: 軸方向は ±0.5、断面は向かい合う面の間隔が1の正八角形。
  return solid.pegs.some(({ center, dir }) => {
    const [dx, dy] = [x - center[0], y - center[1]]
    const along = Math.abs(dx * dir[0] + dy * dir[1])
    const u = Math.abs(dy * dir[0] - dx * dir[1])
    const v = Math.abs(z - solid.depth / 2)
    return along < 0.5 && u < 0.5 && v < 0.5 && u + v < Math.SQRT1_2
  })
}

/** パーツ同士の重なりを探す。実形状（輪郭を厚みぶん押し出した立体）で判定する。 */
export function findOverlaps(placed: Placed[]): Overlap[] {
  const overlaps: Overlap[] = []
  const point = new THREE.Vector3()
  for (let i = 0; i < placed.length; i++) {
    for (let j = i + 1; j < placed.length; j++) {
      const [a, b] = [placed[i], placed[j]]
      const [solidA, solidB] = [solidOf(a.part), solidOf(b.part)]
      const centerA = solidA.sphere.center.clone().applyMatrix4(a.matrix)
      const centerB = solidB.sphere.center.clone().applyMatrix4(b.matrix)
      if (centerA.distanceTo(centerB) > solidA.sphere.radius + solidB.sphere.radius) continue

      // a の標本点を b のローカル座標に移し、b の内側にある点を数える。
      const aToB = b.matrix.clone().invert().multiply(a.matrix)
      const sum = new THREE.Vector3()
      let count = 0
      for (const sample of solidA.samples) {
        point.copy(sample).applyMatrix4(aToB)
        if (!inSolid(solidB, point.x, point.y, point.z)) continue
        sum.add(sample)
        count++
      }
      if (count >= MIN_SAMPLES) {
        overlaps.push({ a: a.id, b: b.id, volume: count * STEP ** 3, at: sum.divideScalar(count) })
      }
    }
  }
  return overlaps
}

/** パーツ1個が占める範囲（単位）。最初のパーツの座標軸に沿った箱。 */
export function partBounds({ part, matrix }: Placed): THREE.Box3 {
  const box = new THREE.Box3()
  const point = new THREE.Vector3()
  for (const p of solidOf(part).corners) box.expandByPoint(point.copy(p).applyMatrix4(matrix))
  return box
}

/** 全体の外寸（単位）。座標軸に沿った箱の大きさ。 */
export function boundingSize(placed: Placed[]): THREE.Vector3 {
  const box = new THREE.Box3()
  for (const p of placed) box.union(partBounds(p))
  return box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3())
}

function inside(polygons: Polygon[], x: number, y: number, z: number): boolean {
  return polygons.some(
    (p) => z > p.z[0] && z < p.z[1] && inPolygon(p.outer, x, y) && !p.holes.some((hole) => inPolygon(hole, x, y)),
  )
}

function inPolygon(loop: THREE.Vector2[], x: number, y: number): boolean {
  let result = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [a, b] = [loop[i], loop[j]]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) result = !result
  }
  return result
}
