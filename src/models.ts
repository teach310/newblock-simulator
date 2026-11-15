import * as THREE from 'three'
import { parse } from 'yaml'
import { findPlug, findSocket, type DirSpec } from './connectors'
import { common, parts, type Part, type Vec2 } from './parts'
import { findOverlaps } from './solids'

export interface ModelPart {
  id: string
  /** パーツ番号。引用符なしで書かれると数値になるので、どちらも受け付ける。 */
  part: string | number
  color?: string
}

/**
 * 接続。受ける側の空きマス（凹か穴）に、入る側の埋まりマスが1マス収まる。
 * at はパーツのローカル座標（単位）。grid は shape の左下が原点で y が上向き。
 */
export interface JointSpec {
  /** 受ける側。at は凹か穴の位置。 */
  socket: { part: string; at: Vec2 }
  /** 入る側。at は埋まりマスの位置、dir はそのマスが相手に入っていく向き（凸なら省略可）。 */
  plug: { part: string; at: Vec2; dir?: DirSpec }
  /**
   * どこから入るか。open = 凹の開いた側から（凹の既定）、
   * front / back = 板の表（z の大きい側）/ 裏から（穴の既定は front）。
   */
  via?: 'open' | 'front' | 'back'
  /** 入る軸まわりの回転（度）。0 で、open なら板の向きが揃い、front / back なら入る側の板の法線が凹の向きを向く。 */
  roll?: number
  /** さらに奥へ押し込む量（単位）。棒を穴に通すときに使う。 */
  slide?: number
  /**
   * 凹に入れたまま傾ける角度（度）。凹の両側の壁を結ぶ軸まわりに、入っているマスを中心に回す。
   * 凹は表・裏・開いた側の3方が空いているので、凸は途中の角度でも止められる（何かに立てかけるときに使う）。
   */
  tilt?: number
}

export interface Model {
  name?: string
  parts: ModelPart[]
  joints?: JointSpec[]
}

export interface PlacedPart {
  id: string
  part: Part
  color: string
  matrix: THREE.Matrix4
}

export interface LoadedModel {
  file: string
  name?: string
  placed: PlacedPart[]
  errors: string[]
}

const files = import.meta.glob('../models/*.yaml', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** モデルの YAML を読み、位置を計算して検証する。JSON も YAML として読める。 */
export function parseModel(file: string, text: string): LoadedModel {
  try {
    const model = parse(text) as Model
    if (!model || typeof model !== 'object' || !Array.isArray(model.parts)) {
      throw new Error('parts（使うパーツの一覧）がない')
    }
    return { file, name: model.name, ...solve(model) }
  } catch (e) {
    return { file, placed: [], errors: [`読み込みエラー: ${(e as Error).message}`] }
  }
}

export const models: LoadedModel[] = Object.entries(files)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, text]) => parseModel(path.split('/').pop()!, text))

interface Entry {
  spec: ModelPart
  part: Part
  matrix?: THREE.Matrix4
}

/** joints をたどって各パーツの位置と向きを決める。最初のパーツを原点に置く。 */
function solve(model: Model): { placed: PlacedPart[]; errors: string[] } {
  const errors: string[] = []
  const entries = new Map<string, Entry>()

  for (const spec of model.parts ?? []) {
    // part: 005 のように引用符なしで書くと数値の 5 になるので、3桁の番号に戻す。
    const number = typeof spec.part === 'number' ? String(spec.part).padStart(3, '0') : spec.part
    const part = parts.find((p) => p.part?.number === number && p.errors.length === 0)?.part
    if (!part) {
      errors.push(`${spec.id}: パーツ "${spec.part}" がパーツ DB にない`)
      continue
    }
    if (entries.has(spec.id)) errors.push(`パーツ id "${spec.id}" が重複している`)
    if (spec.color && !part.colors.includes(spec.color)) {
      errors.push(`${spec.id}: ${Number(part.number)}番に色 "${spec.color}" はない`)
    }
    entries.set(spec.id, { spec, part })
  }

  const first = entries.values().next().value
  if (first) first.matrix = new THREE.Matrix4()

  // エラーの見出し。YAML の配列番号と取り違えないよう「何番目」と書き、どの接続かわかるよう id を添える。
  let pending = (model.joints ?? []).map((joint, i) => ({
    joint,
    label: `${i + 1}番目の接続（${joint.plug?.part} → ${joint.socket?.part}）`,
  }))
  for (let progressed = true; progressed && pending.length > 0; ) {
    progressed = false
    const rest: typeof pending = []
    for (const item of pending) {
      const { joint, label } = item
      const socket = entries.get(joint.socket?.part)
      const plug = entries.get(joint.plug?.part)
      if (!socket || !plug) {
        const missing = socket ? joint.plug?.part : joint.socket?.part
        errors.push(`${label}: パーツ id "${missing}" がない`)
        progressed = true
        continue
      }
      if (!socket.matrix && !plug.matrix) {
        rest.push(item)
        continue
      }
      progressed = true
      let socketToPlug: THREE.Matrix4
      try {
        socketToPlug = jointTransform(socket.part, plug.part, joint)
      } catch (e) {
        errors.push(`${label}: ${(e as Error).message}`)
        continue
      }
      if (socket.matrix && plug.matrix) {
        if (!sameMatrix(socket.matrix.clone().multiply(socketToPlug), plug.matrix)) {
          errors.push(`${label}: 他の接続で決まった位置と合わない`)
        }
      } else if (socket.matrix) {
        plug.matrix = socket.matrix.clone().multiply(socketToPlug)
      } else {
        socket.matrix = plug.matrix!.clone().multiply(socketToPlug.invert())
      }
    }
    pending = rest
  }

  const placed: PlacedPart[] = []
  for (const { spec, part, matrix } of entries.values()) {
    if (!matrix) {
      errors.push(`${spec.id}: 最初のパーツ（${first!.spec.id}）からつながっていない`)
      continue
    }
    placed.push({ id: spec.id, part, color: spec.color ?? part.colors[0], matrix })
  }
  for (const p of placed) {
    if (!common.colors[p.color]) errors.push(`${p.id}: 色コード "${p.color}" が _common.yaml にない`)
  }
  for (const { a, b, volume, at } of findOverlaps(placed)) {
    const where = `[${+at.x.toFixed(1)}, ${+at.y.toFixed(1)}]`
    errors.push(`${a} と ${b} が重なっている（約${+volume.toFixed(1)}マス分、${a} の ${where} 付近）`)
  }
  return { placed, errors }
}

/** 受ける側のパーツの座標系から見た、入る側のパーツの姿勢。 */
function jointTransform(socketPart: Part, plugPart: Part, joint: JointSpec): THREE.Matrix4 {
  const socket = findSocket(socketPart, joint.socket.at)
  const plug = findPlug(plugPart, joint.plug.at, joint.plug.dir)
  const via = joint.via ?? (socket.type === 'slot' ? 'open' : 'front')
  if (via === 'open' && socket.type !== 'slot') throw new Error('穴には via: open で入れられない（front か back）')
  if (socket.type === 'round_hole' && plug.type !== 'shaft') throw new Error('丸穴に入るのは丸い軸だけ')
  // 丸い軸は、凹には板を貫く向きにだけ渡せる（凹の幅で軸をはさむ）。凹の開いた側から平面内には入らない。
  if (plug.type === 'shaft' && socket.type === 'slot' && via === 'open') {
    throw new Error('丸い軸を凹に渡すときは via: front か back（板を貫く向き）')
  }
  // 丸い軸はどの角度でもよい。四角い凸は 90° 刻み、八角形の凸は 45° 刻みでしか差せない。
  const rollStep = plug.type === 'shaft' ? 0 : plug.round ? 45 : 90
  if (rollStep > 0 && (joint.roll ?? 0) % rollStep !== 0) {
    throw new Error(`roll: ${joint.roll} は指定できない。この凸は ${rollStep} 刻み`)
  }

  // 穴は四方が壁なので傾けられない。
  if (joint.tilt && socket.type !== 'slot') throw new Error('tilt は凹に入れるときだけ指定できる（穴では傾けられない）')

  // 入口の座標系: x = 入ってくる側を向く軸、z = roll の基準になる向き。
  // y は凹の両側の壁を結ぶ向きになる（via が open でも front / back でも）。
  const normal = new THREE.Vector3(0, 0, 1)
  const entryAxis = via === 'open' ? socket.dir : via === 'front' ? normal : normal.clone().negate()
  const entry = basis(entryAxis, via === 'open' ? normal : socket.dir).setPosition(socket.pos)

  // 入る側の座標系: x = 入っていく向き、z = 板の法線。入口の軸と正反対を向けて重ねる。
  const plugFrame = basis(plug.dir, normal).setPosition(plug.pos)
  const roll = THREE.MathUtils.degToRad(joint.roll ?? 0)
  const mate = basis(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -Math.sin(roll), Math.cos(roll))).setPosition(
    -(joint.slide ?? 0),
    0,
    0,
  )
  const tilt = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(joint.tilt ?? 0))
  return entry.multiply(tilt).multiply(mate).multiply(plugFrame.invert())
}

/** x 軸 = u、z 軸 = n、y 軸 = n × u の座標系。 */
function basis(u: THREE.Vector3, n: THREE.Vector3): THREE.Matrix4 {
  return new THREE.Matrix4().makeBasis(u, new THREE.Vector3().crossVectors(n, u), n)
}

function sameMatrix(a: THREE.Matrix4, b: THREE.Matrix4): boolean {
  return a.elements.every((v, i) => Math.abs(v - b.elements[i]) < 1e-3)
}
