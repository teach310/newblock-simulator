import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { partEdges, partGeometry } from './geometry'
import { models, parseModel, type LoadedModel, type PlacedPart } from './models'
import { pixelArtYaml } from './pixelart'
import { common, parts, type LoadedPart, type Part } from './parts'
import { modelReport } from './report'
import { drawSheet, sheetEntries } from './sheet'
import { buildScenery, disposeScenery, SCENERY_KINDS } from './scenery'

type Item =
  | { kind: 'part'; loaded: LoadedPart }
  // encoded は、渡されたモデルを URL に入れる形にしたもの。同梱のモデルにはない。
  | { kind: 'model'; loaded: LoadedModel; encoded?: string }

// 画面の状態は URL の # 以降に持つ。同じ URL を開けば同じ絵になる。
//   model: モデルの YAML を gzip して base64url にしたもの（AI や他の人から渡されたモデル）
//   item:  同梱のモデルやパーツ（model/box-005, part/001）
//   az, el: カメラの角度（度）。az は左右、el は上下
//   bg:    作品の背景の風景（meadow = 草原, beach = 海辺, night = 夜）。省略すると無地
//   ratio: 3D の縦横比（16:9, 4:3, 1:1, 3:4）。省略すると画面いっぱい。保存する画像もこの比になる
//   view:  image = 3D だけを表示、report = 検証結果のテキストだけを表示
const params = new URLSearchParams(location.hash.slice(1))

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const listEl = document.querySelector<HTMLElement>('#list')!
const errorsEl = document.querySelector<HTMLElement>('#errors')!
const problemsEl = document.querySelector<HTMLDetailsElement>('#problems')!
const problemCountEl = document.querySelector<HTMLElement>('#problem-count')!
const swatchesEl = document.querySelector<HTMLElement>('#swatches')!
const nameEl = document.querySelector<HTMLElement>('#name')!
const tabButtons = [...document.querySelectorAll<HTMLButtonElement>('.tabs button')]
const scenesEl = document.querySelector<HTMLElement>('#scenes')!
const sceneButtons = [...scenesEl.querySelectorAll<HTMLButtonElement>('button')]
const ratioButtons = [...document.querySelectorAll<HTMLButtonElement>('#ratios button')]
const sheetOpenButton = document.querySelector<HTMLButtonElement>('#sheet-open')!
const sheetEl = document.querySelector<HTMLDialogElement>('#sheet')!
const sheetImage = document.querySelector<HTMLImageElement>('#sheet-image')!
let sheetFile = ''

const renderer = createRenderer()
renderer.setPixelRatio(window.devicePixelRatio)

const scene = new THREE.Scene()
const STAGE_COLOR = new THREE.Color('#fffae8')
scene.background = STAGE_COLOR
// 下からの照り返しも明るめにして、横や下を向いた面が暗く沈まないようにする。
const HEMI = { ground: '#dde0e6', intensity: 3 }
const hemi = new THREE.HemisphereLight('#ffffff', HEMI.ground, HEMI.intensity)
scene.add(hemi)
// 主な光は真上寄りから固定で当てる。上の面はどこから見ても明るい。
// カメラについて回る光にすると、光の来る側から見たときと反対側から見たときで、同じ面の明るさが変わってしまう。
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500)
const SUN_INTENSITY = 1.1
const sun = new THREE.DirectionalLight('#ffffff', SUN_INTENSITY)
sun.position.set(0.2, 1, 0.3)
scene.add(sun)
// 見ている側の面が沈まないよう、カメラの方向から弱い光を足す。
const FILL_INTENSITY = 0.6
const fill = new THREE.DirectionalLight('#ffffff', FILL_INTENSITY)
fill.target.position.set(0, 0, -1)
camera.add(fill, fill.target)
scene.add(camera)

const controls = new OrbitControls(camera, canvas)
controls.addEventListener('change', render)
// 手で回し始めたら、向きのボタンで回している途中でも止める。
controls.addEventListener('start', () => (tween = undefined))
controls.addEventListener('end', () => {
  readAngles()
  syncUrl()
})
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

// 選択中のパーツやモデルの表示物をまとめて入れ替える。
const stage = new THREE.Group()
scene.add(stage)
// 作品の背景の風景。パーツには出さない。
const backdrop = new THREE.Group()
scene.add(backdrop)

const items: Item[] = [
  ...models.map((loaded): Item => ({ kind: 'model', loaded })),
  ...parts.map((loaded): Item => ({ kind: 'part', loaded })),
]
// models/hidden/ のモデルは一覧に出さない。item で指定されたときだけ開く。開発サーバーでは出す。
const isHidden = (item: Item) => !import.meta.env.DEV && item.kind === 'model' && item.loaded.hidden === true
const itemKey = (item: Item) => `${item.kind}/${item.loaded.file.replace('.yaml', '')}`

const DEFAULT_ANGLES = { part: { az: 11, el: 8 }, model: { az: 30, el: 20 } }

let selected: Item | undefined
let colorCode: string | undefined
let angles = { az: 0, el: 0 }
let sceneryKind = SCENERY_KINDS.find((kind) => kind === params.get('bg'))
const RATIOS = ['16:9', '4:3', '1:1', '3:4'] as const
let ratio = RATIOS.find((r) => r === params.get('ratio'))
// 縦横比を決めたときに保存する画像の、長い辺の画素数。画面の大きさによらず同じ画像になる。
const SAVE_LONG_SIDE = 1920

const ratioValue = (r: (typeof RATIOS)[number]) => {
  const [w, h] = r.split(':').map(Number)
  return w / h
}

function render() {
  fadeEdges()
  renderer.render(scene, camera)
}

/**
 * 稜線は画面上でいつも1画素の太さなので、大きな作品を引いて見ると1マスが小さくなり、線ばかりで暗く見える。
 * 1マスが画面で何画素に映るかで、稜線を薄くする。
 */
function fadeEdges() {
  const distance = camera.position.distanceTo(controls.target)
  const height = renderer.getDrawingBufferSize(new THREE.Vector2()).y
  const unitPixels = height / (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)))
  const t = THREE.MathUtils.smoothstep(unitPixels, 3, 14)
  edgeMaterial.opacity = batchEdgeMaterial.opacity = 0.35 * (0.15 + 0.85 * t)
}

function resize() {
  const parent = canvas.parentElement!
  let w = parent.clientWidth
  let h = parent.clientHeight
  if (w === 0 || h === 0) return
  // 縦横比を決めたときは、その比の枠を真ん中に置き、余りは帯にする（index.html）。
  if (ratio) {
    const r = ratioValue(ratio)
    if (w / h > r) w = Math.round(h * r)
    else h = Math.round(w / r)
    canvas.style.width = `${w}px`
    canvas.style.height = `${h}px`
  } else {
    canvas.style.width = ''
    canvas.style.height = ''
  }
  document.body.dataset.ratio = ratio ?? ''
  for (const button of ratioButtons) button.setAttribute('aria-pressed', String((button.dataset.ratio || undefined) === ratio))
  renderer.setSize(w, h, false)
  const aspectChanged = Math.abs(camera.aspect - w / h) > 0.01
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  // 画面の向きや大きさが変わったら、全体が収まるように距離を取り直す。
  if (aspectChanged && selected) frame()
  render()
}

function show(item: Item, options: { keepCamera?: boolean; angles?: { az: number; el: number } } = {}) {
  selected = item
  for (const child of stage.children) disposeBatch(child)
  stage.clear()

  if (item.kind === 'part') {
    const part = item.loaded.part
    if (part && item.loaded.errors.length === 0) {
      if (!colorCode || !part.colors.includes(colorCode)) colorCode = part.colors[0]
      const object = partObject(part, colorCode)
      stage.add(object, unitGrid(object))
    }
  } else {
    stage.add(...modelObjects(item.loaded.placed))
  }
  applyScenery()
  if (!options.keepCamera) {
    angles = options.angles ?? { ...DEFAULT_ANGLES[item.kind] }
    frame()
  }

  setTab(item.kind)
  renderList()
  renderInfo()
  syncUrl()
  render()
}

/** 選んだ風景を作品のまわりに置き、空の色と光を合わせる。無地のときは元に戻す。 */
function applyScenery() {
  for (const child of backdrop.children) disposeScenery(child)
  backdrop.clear()
  const kind = selected?.kind === 'model' ? sceneryKind : undefined
  // 作品名の文字色を風景に合わせる（夜は白い文字。index.html）。
  document.body.dataset.bg = kind ?? ''
  const box = stageBox()
  const scenery = kind && !box.isEmpty() ? buildScenery(kind, box) : undefined
  if (scenery) backdrop.add(scenery.object)
  scene.background = scenery ? null : STAGE_COLOR
  scene.fog = scenery?.fog ?? null
  hemi.color.set(scenery?.hemi.sky ?? '#ffffff')
  hemi.groundColor.set(scenery?.hemi.ground ?? HEMI.ground)
  hemi.intensity = scenery?.hemi.intensity ?? HEMI.intensity
  sun.color.set(scenery?.sun.color ?? '#ffffff')
  sun.intensity = scenery?.sun.intensity ?? SUN_INTENSITY
  fill.color.set(sun.color)
  fill.intensity = (FILL_INTENSITY * sun.intensity) / SUN_INTENSITY
  sceneryRadius = scenery?.radius ?? 0
  updateClip()

  scenesEl.hidden = selected?.kind !== 'model'
  for (const button of sceneButtons) button.setAttribute('aria-pressed', String((button.dataset.bg || undefined) === sceneryKind))
}

// 同じ番号のパーツの形と、同じ色の材質は使い回す（ドット絵では同じ 1番 が何千個も並ぶ）。
const shapes = new Map<string, { faces: THREE.BufferGeometry; edges: THREE.BufferGeometry }>()
const materials = new Map<string, THREE.Material>()
const edgeMaterial = new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35 })
// 稜線をまとめて描くための材質。three.js の線は InstancedMesh にできないので、
// USE_INSTANCING を立てて、形の instanceMatrix で1本ずつ動かす。
const batchEdgeMaterial = edgeMaterial.clone()
batchEdgeMaterial.defines = { USE_INSTANCING: '' }

function shapeOf(part: Part) {
  let shape = shapes.get(part.number)
  if (!shape) shapes.set(part.number, (shape = { faces: partGeometry(part), edges: partEdges(part) }))
  return shape
}

function materialOf(code: string): THREE.Material {
  let material = materials.get(code)
  if (!material) {
    const color = common.colors[code] ?? { hex: '#999999' }
    material = new THREE.MeshStandardMaterial({
      color: color.hex,
      roughness: 0.55,
      transparent: !!color.clear,
      opacity: color.clear ? 0.8 : 1,
    })
    materials.set(code, material)
  }
  return material
}

/** パーツ1個の立体と稜線。 */
function partObject(part: Part, code: string): THREE.Object3D {
  return new THREE.Group().add(new THREE.Mesh(shapeOf(part).faces, materialOf(code)), new THREE.LineSegments(shapeOf(part).edges, edgeMaterial))
}

/**
 * 作品の表示物。1個ずつ描くと、パーツが数千個の作品では回すたびに数万回描くことになるので、
 * 同じ番号・同じ色のパーツはまとめて1回で描き（InstancedMesh）、稜線も番号ごとに1回で描く。
 */
function modelObjects(placed: PlacedPart[]): THREE.Object3D[] {
  const groups = (key: (p: PlacedPart) => string) => {
    const map = new Map<string, PlacedPart[]>()
    for (const p of placed) {
      const list = map.get(key(p))
      if (list) list.push(p)
      else map.set(key(p), [p])
    }
    return [...map.values()]
  }
  const objects: THREE.Object3D[] = []
  for (const list of groups((p) => `${p.part.number} ${p.color}`)) {
    const mesh = new THREE.InstancedMesh(shapeOf(list[0].part).faces, materialOf(list[0].color), list.length)
    list.forEach((p, i) => mesh.setMatrixAt(i, p.matrix))
    mesh.computeBoundingBox()
    mesh.computeBoundingSphere()
    objects.push(mesh)
  }
  for (const list of groups((p) => p.part.number)) {
    const edges = shapeOf(list[0].part).edges
    const geometry = new THREE.InstancedBufferGeometry()
    geometry.setAttribute('position', edges.getAttribute('position'))
    const matrices = new Float32Array(list.length * 16)
    list.forEach((p, i) => p.matrix.toArray(matrices, i * 16))
    geometry.setAttribute('instanceMatrix', new THREE.InstancedBufferAttribute(matrices, 16))
    geometry.instanceCount = list.length
    const lines = new THREE.LineSegments(geometry, batchEdgeMaterial)
    // 外形の計算と画面外の省略は形1個分の大きさでしかできないので、どちらにも使わせない。
    lines.frustumCulled = false
    lines.userData.batchEdges = true
    objects.push(lines)
  }
  return objects
}

/** まとめて描いた表示物の、作品ごとに作ったバッファを捨てる（形と材質は使い回すので残す）。 */
function disposeBatch(object: THREE.Object3D) {
  if (object instanceof THREE.InstancedMesh) object.dispose()
  if (object.userData.batchEdges) (object as THREE.LineSegments).geometry.dispose()
}

/** パーツの背面に、パーツの原点に合わせた1単位のマス目を置く。 */
function unitGrid(object: THREE.Object3D): THREE.Object3D {
  const box = new THREE.Box3().setFromObject(object)
  const pad = 1
  const [x0, x1] = [Math.floor(box.min.x) - pad, Math.ceil(box.max.x) + pad]
  const [y0, y1] = [Math.floor(box.min.y) - pad, Math.ceil(box.max.y) + pad]
  const points: number[] = []
  for (let x = x0; x <= x1; x++) points.push(x, y0, 0, x, y1, 0)
  for (let y = y0; y <= y1; y++) points.push(x0, y, 0, x1, y, 0)
  const lines = new THREE.BufferGeometry()
  lines.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  const grid = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#d2c7a6' }))
  grid.position.z = -0.02
  return grid
}

let sceneryRadius = 0

/**
 * 描画する距離の範囲を、作品と風景の大きさに合わせる。固定だと、大きなドット絵は遠すぎて描かれず、
 * 小さなパーツは手前と奥の区別が粗くなる。
 */
function updateClip() {
  const radius = Math.max(stageBox().getBoundingSphere(new THREE.Sphere()).radius, 1)
  camera.near = radius / 50
  camera.far = Math.max(radius * 40, sceneryRadius * 2.2)
  camera.updateProjectionMatrix()
}

/** 作品全体の外形。まとめて描いた稜線は形1個分の外形しか持たないので除く（面のほうで足りる）。 */
function stageBox(): THREE.Box3 {
  const box = new THREE.Box3()
  for (const child of stage.children) if (!child.userData.batchEdges) box.expandByObject(child)
  return box
}

/** 全体が収まるときの注視点と距離。 */
function framing(): { center: THREE.Vector3; distance: number } | undefined {
  const box = stageBox()
  if (box.isEmpty()) return
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  // 縦長の画面では横の画角のほうが狭いので、狭いほうに収まる距離にする。
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2)
  const halfH = Math.atan(Math.tan(halfV) * camera.aspect)
  return { center: sphere.center, distance: (sphere.radius / Math.sin(Math.min(halfV, halfH))) * 1.1 }
}

/** 全体が収まる距離に、angles の角度でカメラを置く。 */
function frame() {
  const f = framing()
  if (!f) return
  tween = undefined
  controls.target.copy(f.center)
  placeCamera(f.distance)
}

// 向きのボタンで、今の角度から目標の角度へなめらかに回す。
const TWEEN_MS = 450
let tween:
  | { start: number; from: { az: number; el: number; target: THREE.Vector3; distance: number }; to: { az: number; el: number } }
  | undefined

function turnTo(to: { az: number; el: number }) {
  const f = framing()
  if (!f || reducedMotion) {
    angles = to
    frame()
    syncUrl()
    render()
    return
  }
  readAngles()
  // 左右は近いほうの向きに回る。
  const az = angles.az + ((((to.az - angles.az) % 360) + 540) % 360) - 180
  tween = {
    start: performance.now(),
    from: { ...angles, target: controls.target.clone(), distance: camera.position.distanceTo(controls.target) },
    to: { az, el: to.el },
  }
  requestAnimationFrame(stepTween)
}

function stepTween() {
  const f = framing()
  if (!tween || !f) return
  const t = Math.min((performance.now() - tween.start) / TWEEN_MS, 1)
  const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
  const { from, to } = tween
  angles = { az: from.az + (to.az - from.az) * e, el: from.el + (to.el - from.el) * e }
  controls.target.lerpVectors(from.target, f.center, e)
  placeCamera(from.distance + (f.distance - from.distance) * e)
  render()
  if (t < 1) {
    requestAnimationFrame(stepTween)
    return
  }
  tween = undefined
  angles = { az: ((to.az % 360) + 360) % 360, el: to.el }
  syncUrl()
}

/**
 * az = 0, el = 0 が正面（z の大きい側。rotate がなければ最初のパーツの表側）。
 * az は右回り、el は上向きが正。
 */
function placeCamera(distance = camera.position.distanceTo(controls.target)) {
  const az = THREE.MathUtils.degToRad(angles.az)
  const el = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(angles.el, -89, 89))
  camera.position
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(distance)
    .add(controls.target)
  controls.update()
}

/** マウスで回したあとの角度を読み取る。 */
function readAngles() {
  const offset = camera.position.clone().sub(controls.target)
  angles = {
    az: THREE.MathUtils.radToDeg(Math.atan2(offset.x, offset.z)),
    el: THREE.MathUtils.radToDeg(Math.asin(offset.y / offset.length())),
  }
}

function syncUrl() {
  if (!selected) return
  const next = new URLSearchParams()
  if (selected.kind === 'model' && selected.encoded) next.set('model', selected.encoded)
  else if (items.includes(selected) && !isOpened(selected)) next.set('item', itemKey(selected))
  next.set('az', String(Math.round(angles.az)))
  next.set('el', String(Math.round(angles.el)))
  if (sceneryKind) next.set('bg', sceneryKind)
  if (ratio) next.set('ratio', ratio)
  if (params.get('view')) next.set('view', params.get('view')!)
  history.replaceState(null, '', `#${next}`)
}

function renderList() {
  // 3D だけ・検証結果だけの表示では、一覧は見えないので作らない。
  if (params.get('view')) return
  listEl.replaceChildren()
  const section = (title: string, kind: Item['kind']) => {
    const sectionEl = document.createElement('section')
    sectionEl.dataset.kind = kind
    const heading = document.createElement('h2')
    heading.textContent = title
    const group = document.createElement('div')
    group.className = kind === 'model' ? 'models' : 'parts'
    sectionEl.append(heading, group)
    listEl.append(sectionEl)

    for (const [index, item] of items.filter((i) => i.kind === kind && !isHidden(i)).entries()) {
      const button = document.createElement('button')
      button.type = 'button'
      button.style.setProperty('--i', String(index))
      button.className = item === selected ? 'selected' : ''
      if (item.kind === 'part') {
        // パーツは小さい絵の札。色は、そのパーツにある色から、隣と変わるように番号で選ぶ。
        const part = item.loaded.part
        button.title = itemName(item)
        if (part && item.loaded.errors.length === 0) {
          const image = document.createElement('img')
          image.src = thumbnail(part, part.colors[Number(part.number) % part.colors.length])
          image.alt = button.title
          button.append(image)
        } else {
          button.textContent = '?'
        }
      } else {
        const name = document.createElement('span')
        name.textContent = itemName(item)
        button.append(name)
        if (item.loaded.errors.length === 0) button.style.setProperty('--main', mainColor(item.loaded))
      }
      if (item.loaded.errors.length > 0) {
        const flag = document.createElement('span')
        flag.className = 'flag'
        flag.title = '問題あり'
        button.append(flag)
      }
      button.addEventListener('click', () => show(item))
      group.append(button)
      if (item === selected) queueMicrotask(() => button.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    }
  }
  section('作品', 'model')
  section('パーツ', 'part')
}

/** 画面に出す名前。パーツは番号、作品は名前（なければファイル名）。 */
function itemName(item: Item): string {
  if (item.kind === 'part') return item.loaded.part ? `${Number(item.loaded.part.number)}番` : item.loaded.file
  // URL で渡された名前のない作品は、ファイル名の代わりに「開いた作品」と出す。
  if (!item.loaded.name && isOpened(item) && item.loaded.file === 'model') return '開いた作品'
  return item.loaded.name ?? item.loaded.file.replace(/\.(yaml|yml|json)$/, '')
}

/** 作品のメインの色。いちばん多く使っているパーツの色（同じ数なら先に出てくる色）。一覧のボタンの影を塗る。 */
function mainColor(model: LoadedModel): string {
  const counts = new Map<string, number>()
  for (const { color } of model.placed) counts.set(color, (counts.get(color) ?? 0) + 1)
  const [code] = [...counts].reduce((best, entry) => (entry[1] > best[1] ? entry : best))
  return common.colors[code]?.hex ?? '#999999'
}

// 一覧の札とパーツ表に出す、パーツの小さい絵。1回描いたら使い回す。
const thumbs = new Map<string, string>()
let thumbStudio: { renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera } | undefined

function thumbnail(part: Part, code: string, size = 128): string {
  const key = `${part.number}/${code}/${size}`
  const cached = thumbs.get(key)
  if (cached) return cached

  if (!thumbStudio) {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
    const scene = new THREE.Scene()
    scene.add(new THREE.HemisphereLight('#ffffff', '#9aa0a8', 1.6))
    const camera = new THREE.PerspectiveCamera(20, 1, 0.1, 500)
    const light = new THREE.DirectionalLight('#ffffff', 1.6)
    light.position.set(0.4, 0.8, 1)
    camera.add(light)
    scene.add(camera)
    thumbStudio = { renderer, scene, camera }
  }
  const { renderer, scene, camera } = thumbStudio
  renderer.setSize(size, size, false)
  const object = partObject(part, code)
  scene.add(object)
  const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere())
  const az = THREE.MathUtils.degToRad(DEFAULT_ANGLES.part.az)
  const el = THREE.MathUtils.degToRad(DEFAULT_ANGLES.part.el)
  camera.position
    .set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2)))
    .add(sphere.center)
  camera.lookAt(sphere.center)
  renderer.render(scene, camera)
  const url = renderer.domElement.toDataURL()
  scene.remove(object)
  thumbs.set(key, url)
  return url
}

/** 狭い画面では、作品とパーツの一覧をタブで切り替える。 */
function setTab(kind: Item['kind']) {
  document.body.dataset.tab = kind
  for (const tab of tabButtons) tab.setAttribute('aria-selected', String(tab.dataset.tab === kind))
}

function renderInfo() {
  swatchesEl.replaceChildren()
  errorsEl.replaceChildren()
  problemsEl.hidden = true
  sheetOpenButton.hidden = true
  if (!selected) return
  nameEl.textContent = itemName(selected)
  sheetOpenButton.hidden = selected.kind !== 'model' || selected.loaded.placed.length === 0

  if (selected.kind === 'part' && selected.loaded.part) {
    for (const code of selected.loaded.part.colors ?? []) {
      const color = common.colors[code]
      if (!color) continue
      const button = document.createElement('button')
      button.title = color.name
      button.style.background = color.hex
      button.className = code === colorCode ? 'selected' : ''
      button.addEventListener('click', () => {
        colorCode = code
        show(selected!, { keepCamera: true })
      })
      swatchesEl.append(button)
    }
  }
  // 問題（赤）と注意（黄）を同じ欄に出す。注意だけなら黄色の印で「注意 N件」。
  const errors = selected.loaded.errors
  const notes = selected.kind === 'model' ? (selected.loaded.notes ?? []) : []
  for (const [message, note] of [...errors.map((m) => [m, false] as const), ...notes.map((m) => [m, true] as const)]) {
    const li = document.createElement('li')
    li.textContent = message
    li.classList.toggle('note', note)
    errorsEl.append(li)
  }
  problemsEl.hidden = errors.length + notes.length === 0
  problemsEl.classList.toggle('only-notes', errors.length === 0)
  problemCountEl.textContent = [errors.length > 0 && `問題 ${errors.length}件`, notes.length > 0 && `注意 ${notes.length}件`]
    .filter(Boolean)
    .join('・')
}

/** 作品に使うパーツの表を1枚の画像に描いて開く。保存するのもこの画像。 */
async function openSheet(model: LoadedModel, name: string, file: string) {
  const canvas = await drawSheet(sheetEntries(model.placed), (part, code) => thumbnail(part, code, 256))
  sheetImage.src = canvas.toDataURL('image/png')
  // 画像は細かく描いてあるので、半分の大きさで見せる。大きな画面でも引き伸ばさない。
  sheetImage.style.width = `${canvas.width / 2}px`
  sheetImage.alt = `${name}のパーツ`
  sheetFile = `${file}-parts.png`
  sheetEl.showModal()
}

/** 3D を描く準備。WebGL が使えないブラウザでは、真っ白にせずにそう伝えて止める。 */
function createRenderer(): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: true })
  } catch (error) {
    const message = document.createElement('p')
    message.id = 'no-webgl'
    message.textContent = 'このブラウザでは 3D を表示できません（WebGL が使えません）。Chrome や Safari で開いてください。'
    document.querySelector('#main')!.append(message)
    throw error
  }
}

/** 渡されたモデルを一覧の先頭に加えて表示する。 */
async function openModel(
  text: string,
  name: string,
  angles?: { az: number; el: number },
  loaded = parseModel(name, text),
) {
  const existing = items.findIndex(isOpened)
  if (existing >= 0) items.splice(existing, 1)
  const item: Item = { kind: 'model', loaded }
  opened = item
  items.unshift(item)
  show(item, { angles })
  // 圧縮は非同期なので、終わってから URL に反映する。
  item.encoded = await encodeText(text)
  if (selected === item) syncUrl()
}

/** ドット絵を、1番だけで作るマスの作品にして開く。 */
async function openPixelArt(file: File) {
  const name = file.name.replace(/\.[^.]+$/, '')
  try {
    await openModel(await pixelArtYaml(file, name), `${name}.yaml`, PIXEL_ANGLES)
  } catch (e) {
    await openModel('', name, undefined, { file: file.name, name, placed: [], errors: [(e as Error).message] })
  }
}
// ドット絵は正面寄りから見せる。
const PIXEL_ANGLES = { az: 25, el: 10 }

/** 画像ならドット絵として、それ以外はモデルの YAML として開く。 */
async function openFile(file: File) {
  if (file.type.startsWith('image/')) openPixelArt(file)
  else openModel(await file.text(), file.name)
}

let opened: Item | undefined
const isOpened = (item: Item) => item === opened

/**
 * スマホでは共有シートを開き、そこから写真に保存できるようにする。PC と、共有できないブラウザではダウンロードする。
 * 共有はボタンを押した流れの中で呼ばないと断られるので、画像は待たずに作る（toBlob は非同期なので使わない）。
 */
function savePng() {
  if (!selected) return
  saveImage(dataUrlToBlob(capture()), `${fileBase(selected)}.png`)
}

function fileBase(item: Item): string {
  return item.loaded.file.replace(/\.(yaml|yml|json)$/, '')
}

/** スマホでは共有シートを開き、それ以外はダウンロードする。 */
function saveImage(blob: Blob, name: string) {
  const file = new File([blob], name, { type: 'image/png' })

  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    navigator.share({ files: [file] }).then(showSaved, (e: DOMException) => {
      // 共有シートを閉じただけなら何もしない。共有できなかったときはダウンロードに切り替える。
      if (e.name === 'AbortError') return
      download(blob, name)
      showSaved()
    })
  } else {
    download(blob, name)
    showSaved()
  }
}

// 保存したことを知らせる札。GitHub のスターのお願いを添え、しばらくすると消える。
// パーツ表の窓（最前面）の上にも出るよう、popover で最前面に置く。
const savedEl = document.querySelector<HTMLElement>('#saved')!
let savedTimer: number | undefined
function showSaved() {
  clearTimeout(savedTimer)
  if (savedEl.matches(':popover-open')) savedEl.hidePopover()
  savedEl.showPopover()
  savedTimer = window.setTimeout(() => savedEl.hidePopover(), 6000)
}
document.querySelector('#saved-close')!.addEventListener('click', () => savedEl.hidePopover())

// 縦横比を決めていれば、その比の決まった大きさで描き直して撮る。決めていなければ、見えているとおりに撮る。
function capture(): string {
  if (!ratio) {
    render()
    return canvas.toDataURL('image/png')
  }
  const r = ratioValue(ratio)
  const w = r >= 1 ? SAVE_LONG_SIDE : Math.round(SAVE_LONG_SIDE * r)
  const h = r >= 1 ? Math.round(SAVE_LONG_SIDE / r) : SAVE_LONG_SIDE
  const size = renderer.getSize(new THREE.Vector2())
  const pixelRatio = renderer.getPixelRatio()
  renderer.setPixelRatio(1)
  renderer.setSize(w, h, false)
  render()
  const url = canvas.toDataURL('image/png')
  renderer.setPixelRatio(pixelRatio)
  renderer.setSize(size.x, size.y, false)
  render()
  return url
}

function download(blob: Blob, name: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}

function dataUrlToBlob(url: string): Blob {
  const binary = atob(url.slice(url.indexOf(',') + 1))
  return new Blob([Uint8Array.from(binary, (c) => c.charCodeAt(0))], { type: 'image/png' })
}

// URL に入れる形: gzip して base64url（+ / を - _ にし、末尾の = を省いた base64）にする。
async function encodeText(text: string): Promise<string> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  let binary = ''
  for (const byte of new Uint8Array(await new Response(stream).arrayBuffer())) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

// gzip していない base64url も読める（先頭2バイトで見分ける）。
async function decodeText(encoded: string): Promise<string> {
  const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return new TextDecoder().decode(bytes)
  return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

document.querySelector('#save')!.addEventListener('click', savePng)
sheetOpenButton.addEventListener('click', () => {
  if (selected?.kind === 'model') openSheet(selected.loaded, itemName(selected), fileBase(selected))
})
document.querySelector('#sheet-save')!.addEventListener('click', () => saveImage(dataUrlToBlob(sheetImage.src), sheetFile))
document.querySelector('#sheet-close')!.addEventListener('click', () => sheetEl.close())
// 表の外（暗い背景）を押しても閉じる。
sheetEl.addEventListener('click', (e) => {
  const r = sheetEl.getBoundingClientRect()
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) sheetEl.close()
})

// 向きのボタン（ななめ・正面・横・上）。
for (const button of document.querySelectorAll<HTMLButtonElement>('.presets button')) {
  button.addEventListener('click', () => {
    turnTo({ az: Number(button.dataset.az), el: Number(button.dataset.el) })
  })
}
// 背景の風景のボタン。data-bg が空なら無地。
for (const button of sceneButtons) {
  button.addEventListener('click', () => {
    sceneryKind = SCENERY_KINDS.find((kind) => kind === button.dataset.bg)
    applyScenery()
    syncUrl()
    render()
  })
}
// 縦横比のボタン。data-ratio が空なら画面いっぱい。
for (const button of ratioButtons) {
  button.addEventListener('click', () => {
    ratio = RATIOS.find((r) => r === button.dataset.ratio)
    resize()
    syncUrl()
  })
}
// 切り替えは、札が先に動き、今の一覧をすっと消してから、次の一覧を先頭から1つずつ出す（index.html の .leave / .enter）。
// いきなり消すと一覧が一瞬空になってちらつくので、消える動きを挟む。
const LEAVE_MS = 150
let switching: number | undefined
for (const tab of tabButtons) {
  tab.addEventListener('click', () => {
    const kind = tab.dataset.tab as Item['kind']
    if (tab.getAttribute('aria-selected') === 'true') return
    for (const t of tabButtons) t.setAttribute('aria-selected', String(t === tab))
    const leaving = listEl.querySelector<HTMLElement>(`section[data-kind='${document.body.dataset.tab}']`)
    leaving?.classList.remove('enter')
    leaving?.classList.add('leave')
    clearTimeout(switching)
    switching = window.setTimeout(
      () => {
        leaving?.classList.remove('leave')
        setTab(kind)
        const entering = listEl.querySelector<HTMLElement>(`section[data-kind='${kind}']`)
        if (!entering) return
        entering.classList.remove('enter')
        void entering.offsetWidth
        entering.classList.add('enter')
      },
      reducedMotion ? 0 : LEAVE_MS,
    )
  })
}

// 作る: AI アプリにつなぐ案内を開く。頼み方の例は押すとコピーする。
const makeGuide = document.querySelector<HTMLDialogElement>('#make-guide')!
document.querySelector('#make')!.addEventListener('click', () => makeGuide.showModal())
document.querySelector('#make-close')!.addEventListener('click', () => makeGuide.close())
for (const button of makeGuide.querySelectorAll<HTMLButtonElement>('.prompts button')) {
  button.addEventListener('click', async () => {
    await navigator.clipboard.writeText(button.querySelector('span')!.textContent!)
    button.classList.add('copied')
    setTimeout(() => button.classList.remove('copied'), 1500)
  })
}

// 読み込むボタンとメニュー。押すと選択肢を出し、外を押すと閉じる。
// 読み込むは選べば閉じる。メニューの背景と縦横比は見比べられるよう、選んでも開いたままにする。
const menus = [
  { button: document.querySelector<HTMLButtonElement>('#load')!, panel: document.querySelector<HTMLElement>('#load-menu')! },
  { button: document.querySelector<HTMLButtonElement>('#more')!, panel: document.querySelector<HTMLElement>('#more-menu')! },
]
const setMenu = (menu: (typeof menus)[number], open: boolean) => {
  menu.panel.hidden = !open
  menu.button.setAttribute('aria-expanded', String(open))
}
const closeMenus = () => {
  for (const menu of menus) setMenu(menu, false)
}
for (const menu of menus) {
  menu.button.addEventListener('click', (e) => {
    e.stopPropagation()
    const open = menu.panel.hidden
    closeMenus()
    setMenu(menu, open)
  })
}
menus[0].panel.addEventListener('click', closeMenus)
menus[1].panel.addEventListener('click', (e) => e.stopPropagation())
sheetOpenButton.addEventListener('click', closeMenus)
document.addEventListener('click', closeMenus)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeMenus()
})

const fileInput = document.querySelector<HTMLInputElement>('#file')!
document.querySelector('#open')!.addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0]
  if (file) openFile(file)
  fileInput.value = ''
})
const pixelInput = document.querySelector<HTMLInputElement>('#pixel-file')!
document.querySelector('#pixel')!.addEventListener('click', () => pixelInput.click())
pixelInput.addEventListener('change', () => {
  const file = pixelInput.files?.[0]
  if (file) openPixelArt(file)
  pixelInput.value = ''
})
const main = document.querySelector<HTMLElement>('#main')!
main.addEventListener('dragover', (e) => e.preventDefault())
main.addEventListener('drop', async (e) => {
  e.preventDefault()
  const file = e.dataTransfer?.files[0]
  if (file) openFile(file)
})

document.body.dataset.view = params.get('view') ?? ''
// Notion などに埋め込まれたとき（iframe の中）は、見出しと一覧と画像の保存を出さず、3D と操作ボタンだけにする（index.html）。
if (window.self !== window.top) document.body.dataset.embed = ''
window.addEventListener('resize', resize)
resize()

const initialAngles =
  params.has('az') || params.has('el')
    ? { az: Number(params.get('az')) || 0, el: Number(params.get('el')) || 0 }
    : undefined

async function start() {
  if (params.has('model')) {
    let text = ''
    try {
      text = await decodeText(params.get('model')!)
    } catch {
      // 壊れた base64url や gzip は、読み込みエラーとして報告させる。
    }
    await openModel(text, 'model', initialAngles)
  } else {
    const initial = items.find((i) => itemKey(i) === params.get('item')) ?? items.find((i) => !isHidden(i))
    if (initial) show(initial, { angles: initialAngles })
  }

  // view=report: 検証結果だけをテキストで出す。ヘッドレスブラウザの --dump-dom で読める。
  if (params.get('view') === 'report' && selected?.kind === 'model') {
    document.querySelector('#report')!.textContent = modelReport(selected.loaded).join('\n')
  }
}
start()
