import * as THREE from 'three'
import { parse } from 'yaml'
import { cubesModel, type CubesSpec } from './cubes'
import { findPlug, findSocket, type DirSpec } from './connectors'
import { common, parts, type Part, type Vec2 } from './parts'
import { findOverlaps } from './solids'

// 向きの選び方を探すときの、配置をやり直す回数の上限。間違ったモデルで探索が長引かないようにする。
const MAX_TRIES = 1000

export interface ModelPart {
  id: string
  /** パーツ番号。引用符なしで書かれると数値になるので、どちらも受け付ける。 */
  part: string | number
  color?: string
  /**
   * 最初のパーツだけに書ける、作品全体の向き。x・y・z 軸まわりの角度（度）で、この順に回す。
   * 正の向きは、x で上の辺が手前へ倒れ、y で右の辺が奥へ回り、z で正面から見て反時計回り。
   * 書かなければ図のとおり立てて置く（表が手前、図の上が上）。
   */
  rotate?: [number, number, number]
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
  /** models/hidden/ に置いたモデル。検証はするが、画面の一覧には出さない（item で指定すれば開ける）。 */
  hidden?: boolean
  placed: PlacedPart[]
  errors: string[]
  /** マスの作品（cubes）のマスの数。接続で組む作品にはない。 */
  cubes?: number
  /** 注意。表示はできるが実物では組めない所など。問題（errors）とは別に出し、検証は通す。 */
  notes?: string[]
}

const files = import.meta.glob(['../models/*.yaml', '../models/hidden/*.yaml'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

/** モデルの YAML を読み、位置を計算して検証する。JSON も YAML として読める。 */
export function parseModel(file: string, text: string): LoadedModel {
  try {
    const model = parse(text) as Model & Partial<CubesSpec>
    // 1番だけで作るマスの作品は、位置を式で出す（src/cubes.ts）。
    if (model && typeof model === 'object' && 'cubes' in model) return cubesModel(file, model as CubesSpec)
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
  .map(([path, text]) => ({ ...parseModel(path.split('/').pop()!, text), hidden: path.includes('/hidden/') }))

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

  // エラーの見出し。YAML の配列番号と取り違えないよう「何番目」と書き、どの接続かわかるよう id を添える。
  const all = (model.joints ?? []).map((joint, i) => ({
    joint,
    label: `${i + 1}番目の接続（${joint.plug?.part} → ${joint.socket?.part}）`,
  }))

  // 接続の取りうる姿勢。via / roll を省いた接続は既定の値から順に全部、書いてあれば1つ。
  // 配置は何度もやり直すので、接続ごとに覚えておく。
  const transformCache = new Map<JointSpec, THREE.Matrix4[] | Error>()
  const transformsOf = (joint: JointSpec): THREE.Matrix4[] => {
    if (!transformCache.has(joint)) {
      const [socket, plug] = [entries.get(joint.socket.part)!, entries.get(joint.plug.part)!]
      try {
        transformCache.set(joint, jointTransforms(socket.part, plug.part, joint))
      } catch (e) {
        transformCache.set(joint, e as Error)
      }
    }
    const cached = transformCache.get(joint)!
    if (cached instanceof Error) throw cached
    return cached
  }
  // 位置の決まった2つのパーツのあいだで、接続が成り立つか。
  const fits = (joint: JointSpec): boolean => {
    const [socket, plug] = [entries.get(joint.socket.part)!, entries.get(joint.plug.part)!]
    try {
      return transformsOf(joint).some((t) => sameMatrix(socket.matrix!.clone().multiply(t), plug.matrix!))
    } catch {
      return true // 指定の誤りは、その接続を処理するときにエラーにする
    }
  }
  // id のパーツと、位置の決まったほかのパーツをつなぐ接続（except を除く）。
  const linksOf = (id: string, except: JointSpec) =>
    all
      .map((item) => item.joint)
      .filter((j) => j !== except && entries.has(j.socket?.part) && entries.has(j.plug?.part))
      .filter((j) => (j.socket.part === id) !== (j.plug.part === id))

  /**
   * joints をたどって1回配置する。向きの候補が複数残る所（分かれ道）では choices[k] 番目の候補を選ぶ（省略は 0）。
   * 対称なパーツは裏返しても形は同じだが座標の振り方が変わるので、選び方で後の接続が合ったり合わなかったりする。
   * stop なら、食い違った時点でやめる（選び方を探すとき）。
   */
  const attempt = (choices: number[], stop: boolean) => {
    for (const entry of entries.values()) entry.matrix = undefined
    if (first) first.matrix = new THREE.Matrix4()
    const errors: string[] = []
    const sizes: number[] = [] // 分かれ道ごとの候補の数
    let mismatch = false

    let pending = all
    // 向きを決める手がかりがない接続は後回しにする。それでも進まなくなったら、1つだけ既定の向きで置く。
    let force = false
    while (pending.length > 0) {
      let progressed = false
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

        let candidates: THREE.Matrix4[]
        try {
          candidates = transformsOf(joint)
        } catch (e) {
          errors.push(`${label}: ${(e as Error).message}`)
          progressed = true
          continue
        }

        if (socket.matrix && plug.matrix) {
          progressed = true
          if (!fits(joint)) {
            errors.push(`${label}: 他の接続で決まった位置と合わない`)
            mismatch = true
            if (stop) return { errors, sizes, mismatch }
          }
          continue
        }

        // ここで位置が決まるパーツ。向きの候補が複数あれば、そのパーツにつながるほかの接続と合うものを選ぶ。
        // 候補を試すあいだ free.matrix を仮に置くので、どちらが置き済みかは先に決めておく。
        const [freeId, free, fixed] = socket.matrix
          ? [joint.plug.part, plug, socket.matrix]
          : [joint.socket.part, socket, plug.matrix!]
        const place = (t: THREE.Matrix4) =>
          free === plug ? fixed.clone().multiply(t) : fixed.clone().multiply(t.clone().invert())
        const links = linksOf(freeId, joint)
        const placedLinks = links.filter(
          (j) => entries.get(j.socket.part === freeId ? j.plug.part : j.socket.part)!.matrix,
        )
        // 向きが書いてある接続（候補1つ）はそのまま置き、食い違いはほかの接続の側で「合わない」にする。
        const matches =
          candidates.length === 1
            ? candidates
            : candidates.filter((t) => {
                free.matrix = place(t)
                return placedLinks.every(fits)
              })
        free.matrix = undefined
        // 候補が複数残り、まだ位置の決まっていない相手との接続があるなら、その相手が置かれるまで待つ。
        // 2か所で留めても、2か所を結ぶ線のまわりに回せる（裏返せる）ことがあり、3か所目で決まる。
        if (matches.length > 1 && placedLinks.length < links.length && !force) {
          rest.push(item)
          continue
        }
        force = false
        progressed = true

        if (matches.length === 0) {
          errors.push(`${label}: どの via / roll でも、${freeId} につながるほかの接続と合わない`)
          mismatch = true
          if (stop) return { errors, sizes, mismatch }
          free.matrix = place(candidates[0])
          continue
        }
        let chosen = 0
        if (matches.length > 1) {
          chosen = Math.min(choices[sizes.length] ?? 0, matches.length - 1)
          sizes.push(matches.length)
        }
        free.matrix = place(matches[chosen])
      }
      pending = rest
      if (!progressed) {
        if (force || pending.length === 0) break
        force = true
      }
    }
    return { errors, sizes, mismatch }
  }

  // 食い違いのない選び方を、最後の分かれ道から順に変えて探す（深さ優先）。
  // 見つからなければ、すべて最初の候補を選んだ配置でエラーを出す。
  let choices: number[] = []
  let found = false
  for (let tries = 0; tries < MAX_TRIES; tries++) {
    const { sizes, mismatch } = attempt(choices, true)
    if (!mismatch) {
      found = true
      break
    }
    let i = sizes.length - 1
    while (i >= 0 && (choices[i] ?? 0) + 1 >= sizes[i]) i--
    if (i < 0) break
    choices = [...Array.from({ length: i }, (_, k) => choices[k] ?? 0), (choices[i] ?? 0) + 1]
  }
  errors.push(...attempt(found ? choices : [], false).errors)

  // 作品全体の向き（最初のパーツの rotate）。位置をすべて決めてから回すので、接続の計算には関わらない。
  let turn: THREE.Matrix4 | undefined
  for (const [i, spec] of (model.parts ?? []).entries()) {
    if (spec.rotate === undefined) continue
    const angles = spec.rotate
    if (i > 0) {
      errors.push(`${spec.id}: rotate は最初のパーツにだけ書ける（ほかのパーツの向きは接続で決まる）`)
    } else if (!Array.isArray(angles) || angles.length !== 3 || angles.some((a) => typeof a !== 'number')) {
      errors.push(`${spec.id}: rotate は [x, y, z] の3つの角度（度）で書く`)
    } else {
      const [x, y, z] = angles.map((a) => THREE.MathUtils.degToRad(a))
      turn = new THREE.Matrix4()
        .makeRotationZ(z)
        .multiply(new THREE.Matrix4().makeRotationY(y))
        .multiply(new THREE.Matrix4().makeRotationX(x))
    }
  }

  const placed: PlacedPart[] = []
  for (const { spec, part, matrix } of entries.values()) {
    if (!matrix) {
      errors.push(`${spec.id}: 最初のパーツ（${first!.spec.id}）からつながっていない`)
      continue
    }
    const turned = turn ? turn.clone().multiply(matrix) : matrix
    placed.push({ id: spec.id, part, color: spec.color ?? part.colors[0], matrix: turned })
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

/**
 * 接続の取りうる姿勢。via と roll が書いてあれば1つ。
 * 省いてあれば、指定できる値を既定（via は凹なら open・穴なら front、roll は 0）から順に並べる。
 * どの値でも差せなければ、既定の値のエラーを投げる。
 */
function jointTransforms(socketPart: Part, plugPart: Part, joint: JointSpec): THREE.Matrix4[] {
  if (joint.via !== undefined && joint.roll !== undefined) return [jointTransform(socketPart, plugPart, joint)]
  const socket = findSocket(socketPart, joint.socket.at)
  const plug = findPlug(plugPart, joint.plug.at, joint.plug.dir)
  const vias: JointSpec['via'][] =
    joint.via !== undefined ? [joint.via] : socket.type === 'slot' ? ['open', 'front', 'back'] : ['front', 'back']
  // 丸い軸はどの角度でもよいが、候補は 45° 刻みで探す。
  const step = plug.type === 'shaft' || plug.round ? 45 : 90
  const rolls = joint.roll !== undefined ? [joint.roll] : Array.from({ length: 360 / step }, (_, i) => i * step)

  const results: THREE.Matrix4[] = []
  let firstError: unknown
  for (const via of vias) {
    for (const roll of rolls) {
      try {
        results.push(jointTransform(socketPart, plugPart, { ...joint, via, roll }))
      } catch (e) {
        firstError ??= e
      }
    }
  }
  if (results.length === 0) throw firstError
  return results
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
