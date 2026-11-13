import * as THREE from 'three'
import { partShapes } from './geometry'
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
}

/** 八角形の凸。center はマスの中心、dir は軸の向き。 */
interface Peg {
  center: Vec2
  dir: Vec2
}

interface Solid {
  /** 板の部分の輪郭。八角形の凸は含まない。 */
  polygons: Polygon[]
  pegs: Peg[]
  /** 外寸の計算に使う、凸も含めた輪郭の点。 */
  outline: THREE.Vector2[]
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

  const polygons = partShapes(part, false).map((shape) => {
    const { shape: outer, holes } = shape.extractPoints(24)
    return { outer, holes }
  })
  const pegs: Peg[] =
    part.kind === 'grid' ? gridPegs(part).map(({ x, y, dir }) => ({ center: [x + 0.5, y + 0.5], dir })) : []
  const outline = partShapes(part).flatMap((shape) => shape.extractPoints(24).shape)
  const depth = part.size[2]
  const box = new THREE.Box2().setFromPoints(outline)
  const box3 = new THREE.Box3(new THREE.Vector3(box.min.x, box.min.y, 0), new THREE.Vector3(box.max.x, box.max.y, depth))
  const solid: Solid = { polygons, pegs, outline, depth, samples: [], sphere: box3.getBoundingSphere(new THREE.Sphere()) }
  for (let x = Math.floor(box.min.x) + STEP / 2; x < box.max.x; x += STEP) {
    for (let y = Math.floor(box.min.y) + STEP / 2; y < box.max.y; y += STEP) {
      for (let z = STEP / 2; z < depth; z += STEP) {
        if (inSolid(solid, x, y, z)) solid.samples.push(new THREE.Vector3(x, y, z))
      }
    }
  }
  cache.set(part.number, solid)
  return solid
}

/** ローカル座標の点が立体の内側にあるか。 */
function inSolid(solid: Solid, x: number, y: number, z: number): boolean {
  if (z <= 0 || z >= solid.depth) return false
  if (inside(solid.polygons, x, y)) return true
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

/** 全体の外寸（単位）。座標軸に沿った箱の大きさ。 */
export function boundingSize(placed: Placed[]): THREE.Vector3 {
  const box = new THREE.Box3()
  const point = new THREE.Vector3()
  for (const { part, matrix } of placed) {
    const { outline, depth } = solidOf(part)
    for (const p of outline) {
      box.expandByPoint(point.set(p.x, p.y, 0).applyMatrix4(matrix))
      box.expandByPoint(point.set(p.x, p.y, depth).applyMatrix4(matrix))
    }
  }
  return box.isEmpty() ? new THREE.Vector3() : box.getSize(new THREE.Vector3())
}

function inside(polygons: Polygon[], x: number, y: number): boolean {
  return polygons.some((p) => inPolygon(p.outer, x, y) && !p.holes.some((hole) => inPolygon(hole, x, y)))
}

function inPolygon(loop: THREE.Vector2[], x: number, y: number): boolean {
  let result = false
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [a, b] = [loop[i], loop[j]]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) result = !result
  }
  return result
}
