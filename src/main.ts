import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { partEdges, partGeometry } from './geometry'
import { models, parseModel, type LoadedModel } from './models'
import { common, parts, type LoadedPart, type Part } from './parts'
import { modelReport } from './report'

type Item =
  | { kind: 'part'; loaded: LoadedPart }
  // encoded は、渡されたモデルを URL に入れる形にしたもの。同梱のモデルにはない。
  | { kind: 'model'; loaded: LoadedModel; encoded?: string }

// 画面の状態は URL の # 以降に持つ。同じ URL を開けば同じ絵になる。
//   model: モデルの YAML を gzip して base64url にしたもの（AI や他の人から渡されたモデル）
//   item:  同梱のモデルやパーツ（model/box-005, part/001）
//   az, el: カメラの角度（度）。az は左右、el は上下
//   view:  image = 3D だけを表示、report = 検証結果のテキストだけを表示
const params = new URLSearchParams(location.hash.slice(1))

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const listEl = document.querySelector<HTMLElement>('#list')!
const errorsEl = document.querySelector<HTMLElement>('#errors')!
const swatchesEl = document.querySelector<HTMLElement>('#swatches')!
const azInput = document.querySelector<HTMLInputElement>('#az')!
const elInput = document.querySelector<HTMLInputElement>('#el')!

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(window.devicePixelRatio)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#f4f5f7')
scene.add(new THREE.HemisphereLight('#ffffff', '#9aa0a8', 1.6))
// 光はカメラについて回るので、どの角度から見ても手前の面が明るい。
const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500)
const sun = new THREE.DirectionalLight('#ffffff', 1.6)
sun.position.set(0.4, 0.8, 1)
camera.add(sun)
scene.add(camera)

const controls = new OrbitControls(camera, canvas)
controls.addEventListener('change', render)
controls.addEventListener('end', () => {
  readAngles()
  syncUrl()
})

// 選択中のパーツやモデルの表示物をまとめて入れ替える。
const stage = new THREE.Group()
scene.add(stage)

const items: Item[] = [
  ...models.map((loaded): Item => ({ kind: 'model', loaded })),
  ...parts.map((loaded): Item => ({ kind: 'part', loaded })),
]
// models/hidden/ のモデルは一覧に出さない。item で指定されたときだけ開く。
const isHidden = (item: Item) => item.kind === 'model' && item.loaded.hidden === true
const itemKey = (item: Item) => `${item.kind}/${item.loaded.file.replace('.yaml', '')}`

const DEFAULT_ANGLES = { part: { az: 11, el: 8 }, model: { az: 30, el: 20 } }

let selected: Item | undefined
let colorCode: string | undefined
let angles = { az: 0, el: 0 }

function render() {
  renderer.render(scene, camera)
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement!
  if (w === 0 || h === 0) return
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
  stage.clear()

  if (item.kind === 'part') {
    const part = item.loaded.part
    if (part && item.loaded.errors.length === 0) {
      if (!colorCode || !part.colors.includes(colorCode)) colorCode = part.colors[0]
      const object = partObject(part, colorCode)
      stage.add(object, unitGrid(object))
    }
  } else {
    for (const placed of item.loaded.placed) {
      const object = partObject(placed.part, placed.color)
      object.applyMatrix4(placed.matrix)
      stage.add(object)
    }
  }
  if (!options.keepCamera) {
    angles = options.angles ?? { ...DEFAULT_ANGLES[item.kind] }
    frame()
  }

  renderList()
  renderInfo()
  syncUrl()
  render()
}

/** パーツ1個の立体と稜線。 */
function partObject(part: Part, code: string): THREE.Object3D {
  const color = common.colors[code] ?? { hex: '#999999' }
  const mesh = new THREE.Mesh(
    partGeometry(part),
    new THREE.MeshStandardMaterial({
      color: color.hex,
      roughness: 0.55,
      transparent: !!color.clear,
      opacity: color.clear ? 0.6 : 1,
    }),
  )
  const edges = new THREE.LineSegments(
    partEdges(part),
    new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35 }),
  )
  return new THREE.Group().add(mesh, edges)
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
  const grid = new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: '#b6bcc6' }))
  grid.position.z = -0.02
  return grid
}

/** 全体が収まる距離に、angles の角度でカメラを置く。 */
function frame() {
  const box = new THREE.Box3().setFromObject(stage)
  if (box.isEmpty()) return
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  // 縦長の画面では横の画角のほうが狭いので、狭いほうに収まる距離にする。
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2)
  const halfH = Math.atan(Math.tan(halfV) * camera.aspect)
  const distance = (sphere.radius / Math.sin(Math.min(halfV, halfH))) * 1.1
  controls.target.copy(sphere.center)
  placeCamera(distance)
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
  azInput.value = String(Math.round(angles.az))
  elInput.value = String(Math.round(angles.el))
}

/** マウスで回したあとの角度を読み取る。 */
function readAngles() {
  const offset = camera.position.clone().sub(controls.target)
  angles = {
    az: THREE.MathUtils.radToDeg(Math.atan2(offset.x, offset.z)),
    el: THREE.MathUtils.radToDeg(Math.asin(offset.y / offset.length())),
  }
  azInput.value = String(Math.round(angles.az))
  elInput.value = String(Math.round(angles.el))
}

function syncUrl() {
  if (!selected) return
  const next = new URLSearchParams()
  if (selected.kind === 'model' && selected.encoded) next.set('model', selected.encoded)
  else if (items.includes(selected) && !isOpened(selected)) next.set('item', itemKey(selected))
  next.set('az', String(Math.round(angles.az)))
  next.set('el', String(Math.round(angles.el)))
  if (params.get('view')) next.set('view', params.get('view')!)
  history.replaceState(null, '', `#${next}`)
}

function renderList() {
  listEl.replaceChildren()
  const section = (title: string, kind: Item['kind']) => {
    const heading = document.createElement('h1')
    heading.textContent = title
    listEl.append(heading)
    for (const item of items.filter((i) => i.kind === kind && !isHidden(i))) {
      const button = document.createElement('button')
      button.className = item === selected ? 'selected' : ''
      const name = document.createElement('span')
      const meta = document.createElement('span')
      meta.className = 'meta'
      if (item.kind === 'part') {
        const part = item.loaded.part
        name.textContent = part ? `${Number(part.number)}番` : item.loaded.file
        meta.textContent = part?.kind ?? ''
      } else {
        name.textContent = item.loaded.name ?? item.loaded.file.replace('.yaml', '')
      }
      if (item.loaded.errors.length > 0) {
        meta.textContent = 'エラー'
        meta.classList.add('error')
      }
      button.append(name, meta)
      button.addEventListener('click', () => show(item))
      listEl.append(button)
      // 一覧が横スクロールの帯になる狭い画面でも、選択中の項目が見えるようにする。
      if (item === selected) queueMicrotask(() => button.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    }
  }
  section('モデル', 'model')
  section('パーツ', 'part')
}

function renderInfo() {
  swatchesEl.replaceChildren()
  errorsEl.replaceChildren()
  if (!selected) return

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
  for (const message of selected.loaded.errors) {
    const li = document.createElement('li')
    li.textContent = message
    errorsEl.append(li)
  }
}

/** 渡されたモデルを一覧の先頭に加えて表示する。 */
async function openModel(text: string, name: string, angles?: { az: number; el: number }) {
  const existing = items.findIndex(isOpened)
  if (existing >= 0) items.splice(existing, 1)
  const item: Item = { kind: 'model', loaded: parseModel(name, text) }
  opened = item
  items.unshift(item)
  show(item, { angles })
  // 圧縮は非同期なので、終わってから URL に反映する。
  item.encoded = await encodeText(text)
  if (selected === item) syncUrl()
}

let opened: Item | undefined
const isOpened = (item: Item) => item === opened

function savePng() {
  render()
  canvas.toBlob((blob) => {
    if (!blob || !selected) return
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = `${selected.loaded.file.replace(/\.(yaml|yml|json)$/, '')}.png`
    link.click()
    URL.revokeObjectURL(link.href)
  })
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

for (const input of [azInput, elInput]) {
  input.addEventListener('change', () => {
    angles = { az: Number(azInput.value) || 0, el: Number(elInput.value) || 0 }
    placeCamera()
    syncUrl()
  })
}
document.querySelector('#save')!.addEventListener('click', savePng)

const fileInput = document.querySelector<HTMLInputElement>('#file')!
document.querySelector('#open')!.addEventListener('click', () => fileInput.click())
fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0]
  if (file) openModel(await file.text(), file.name)
  fileInput.value = ''
})
const main = document.querySelector<HTMLElement>('#main')!
main.addEventListener('dragover', (e) => e.preventDefault())
main.addEventListener('drop', async (e) => {
  e.preventDefault()
  const file = e.dataTransfer?.files[0]
  if (file) openModel(await file.text(), file.name)
})

document.body.dataset.view = params.get('view') ?? ''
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
