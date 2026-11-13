import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { connectorsOf } from './connectors'
import { partEdges, partGeometry } from './geometry'
import { models, type LoadedModel } from './models'
import { common, parts, type LoadedPart, type Part } from './parts'

type Item = { kind: 'part'; loaded: LoadedPart } | { kind: 'model'; loaded: LoadedModel }

const canvas = document.querySelector<HTMLCanvasElement>('#view')!
const listEl = document.querySelector<HTMLElement>('#list')!
const infoEl = document.querySelector<HTMLElement>('#info')!

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(window.devicePixelRatio)

const scene = new THREE.Scene()
scene.background = new THREE.Color('#f4f5f7')
scene.add(new THREE.HemisphereLight('#ffffff', '#9aa0a8', 1.6))
const sun = new THREE.DirectionalLight('#ffffff', 1.6)
sun.position.set(4, 8, 10)
scene.add(sun)

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 500)
const controls = new OrbitControls(camera, canvas)
controls.addEventListener('change', render)

// 選択中のパーツやモデルの表示物をまとめて入れ替える。
const stage = new THREE.Group()
scene.add(stage)

const items: Item[] = [
  ...models.map((loaded): Item => ({ kind: 'model', loaded })),
  ...parts.map((loaded): Item => ({ kind: 'part', loaded })),
]
const itemKey = (item: Item) => `${item.kind}/${item.loaded.file.replace('.yaml', '')}`

let selected: Item | undefined
let colorCode: string | undefined

function render() {
  renderer.render(scene, camera)
}

function resize() {
  const { clientWidth: w, clientHeight: h } = canvas.parentElement!
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  render()
}

function show(item: Item, keepCamera = false) {
  selected = item
  location.hash = itemKey(item)
  stage.clear()

  if (item.kind === 'part') {
    const part = item.loaded.part
    if (part && item.loaded.errors.length === 0) {
      if (!colorCode || !part.colors.includes(colorCode)) colorCode = part.colors[0]
      const object = partObject(part, colorCode)
      stage.add(object, unitGrid(object), connectorMarkers(part))
    }
  } else {
    for (const placed of item.loaded.placed) {
      const object = partObject(placed.part, placed.color)
      object.applyMatrix4(placed.matrix)
      stage.add(object)
    }
  }
  if (!keepCamera) frame()

  renderList()
  renderInfo()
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

/** 接続点を示す。凸は黒い点、凹は白い点（どちらも向きの矢印つき）、穴は輪。 */
function connectorMarkers(part: Part): THREE.Object3D {
  const group = new THREE.Group()
  const z = part.size[2] + 0.02
  const black = new THREE.MeshBasicMaterial({ color: '#111111' })
  const white = new THREE.MeshBasicMaterial({ color: '#ffffff' })
  for (const c of connectorsOf(part)) {
    const position = new THREE.Vector3(c.pos.x, c.pos.y, z)
    if (c.type === 'hole') {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.18, 24), black)
      ring.position.copy(position)
      group.add(ring)
      continue
    }
    const outline = new THREE.Mesh(new THREE.CircleGeometry(0.16, 24), black)
    outline.position.copy(position)
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.11, 24), c.type === 'tab' ? black : white)
    dot.position.copy(position).setZ(z + 0.01)
    group.add(outline, dot, new THREE.ArrowHelper(c.dir, position, 0.8, '#111111', 0.28, 0.18))
  }
  return group
}

function frame() {
  const box = new THREE.Box3().setFromObject(stage)
  if (box.isEmpty()) return
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const distance = (sphere.radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.1
  controls.target.copy(sphere.center)
  camera.position
    .copy(sphere.center)
    .add(new THREE.Vector3(0.2, 0.15, 1).normalize().multiplyScalar(distance))
  controls.update()
}

function renderList() {
  listEl.replaceChildren()
  const section = (title: string, kind: Item['kind']) => {
    const heading = document.createElement('h1')
    heading.textContent = title
    listEl.append(heading)
    for (const item of items.filter((i) => i.kind === kind)) {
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
        name.textContent = item.loaded.file.replace('.yaml', '')
      }
      if (item.loaded.errors.length > 0) {
        meta.textContent = 'エラー'
        meta.classList.add('error')
      }
      button.append(name, meta)
      button.addEventListener('click', () => show(item))
      listEl.append(button)
    }
  }
  if (models.length > 0) section('モデル', 'model')
  section('パーツ', 'part')
}

function renderInfo() {
  infoEl.replaceChildren()
  if (!selected) return

  if (selected.kind === 'part' && selected.loaded.part) {
    const swatches = document.createElement('div')
    swatches.id = 'swatches'
    for (const code of selected.loaded.part.colors ?? []) {
      const color = common.colors[code]
      if (!color) continue
      const button = document.createElement('button')
      button.title = color.name
      button.style.background = color.hex
      button.className = code === colorCode ? 'selected' : ''
      button.addEventListener('click', () => {
        colorCode = code
        show(selected!, true)
      })
      swatches.append(button)
    }
    infoEl.append(swatches)
  }

  const errors = document.createElement('ul')
  errors.id = 'errors'
  for (const message of selected.loaded.errors) {
    const li = document.createElement('li')
    li.textContent = message
    errors.append(li)
  }
  infoEl.append(errors)
  infoEl.hidden = infoEl.textContent === '' && !infoEl.querySelector('button')
}

window.addEventListener('resize', resize)
resize()

// YAML 保存後の再読み込みでも同じものを開き直せるよう、選択は URL のハッシュに持つ。
const initial = items.find((i) => itemKey(i) === location.hash.slice(1)) ?? items[0]
if (initial) show(initial)
