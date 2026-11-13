import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { partGeometry } from './geometry'
import { common, parts, type LoadedPart, type Part } from './parts'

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

// 選択中のパーツに関する表示物をまとめて入れ替える。
const stage = new THREE.Group()
scene.add(stage)

let selected: LoadedPart | undefined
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

function showPart(loaded: LoadedPart, keepCamera = false) {
  selected = loaded
  location.hash = loaded.file.replace('.yaml', '')
  stage.clear()

  const part = loaded.part
  if (part && loaded.errors.length === 0) {
    if (!colorCode || !part.colors.includes(colorCode)) colorCode = part.colors[0]
    const color = common.colors[colorCode]

    const geometry = partGeometry(part)
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: color.hex,
        roughness: 0.55,
        transparent: !!color.clear,
        opacity: color.clear ? 0.6 : 1,
      }),
    )
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry, 30),
      new THREE.LineBasicMaterial({ color: '#000000', transparent: true, opacity: 0.35 }),
    )
    stage.add(mesh, edges, unitGrid(geometry), connectorMarkers(part))

    if (!keepCamera) frame(geometry)
  }

  renderList()
  renderInfo()
  render()
}

/** パーツの背面に、パーツの原点に合わせた1単位のマス目を置く。 */
function unitGrid(geometry: THREE.BufferGeometry): THREE.Object3D {
  geometry.computeBoundingBox()
  const box = geometry.boundingBox!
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

/** 接続点（custom パーツに明示されたもの）を点と矢印で示す。 */
function connectorMarkers(part: Part): THREE.Object3D {
  const group = new THREE.Group()
  if (part.kind !== 'custom') return group
  const z = part.size[2] + 0.02
  for (const c of part.connectors ?? []) {
    const dot = new THREE.Mesh(
      new THREE.CircleGeometry(0.12, 24),
      new THREE.MeshBasicMaterial({ color: '#111111' }),
    )
    dot.position.set(c.pos[0], c.pos[1], z)
    group.add(dot)
    if (c.dir) {
      const dir = new THREE.Vector3(c.dir[0], c.dir[1], 0).normalize()
      group.add(new THREE.ArrowHelper(dir, dot.position, 0.9, '#111111', 0.3, 0.2))
    }
  }
  return group
}

function frame(geometry: THREE.BufferGeometry) {
  geometry.computeBoundingSphere()
  const { center, radius } = geometry.boundingSphere!
  const distance = (radius / Math.sin(THREE.MathUtils.degToRad(camera.fov / 2))) * 1.25
  controls.target.copy(center)
  camera.position.copy(center).add(new THREE.Vector3(0.2, 0.15, 1).normalize().multiplyScalar(distance))
  controls.update()
}

function renderList() {
  listEl.replaceChildren()
  const title = document.createElement('h1')
  title.textContent = `パーツ ${parts.length}種`
  listEl.append(title)
  for (const loaded of parts) {
    const button = document.createElement('button')
    button.className = loaded === selected ? 'selected' : ''
    const name = document.createElement('span')
    name.textContent = loaded.part ? `${Number(loaded.part.number)}番` : loaded.file
    const meta = document.createElement('span')
    meta.className = 'meta'
    if (loaded.errors.length > 0) {
      meta.textContent = 'エラー'
      meta.classList.add('error')
    } else if (loaded.part) {
      meta.textContent = loaded.part.kind
    }
    button.append(name, meta)
    button.addEventListener('click', () => showPart(loaded))
    listEl.append(button)
  }
}

function renderInfo() {
  infoEl.replaceChildren()
  if (!selected) return
  const part = selected.part

  if (part) {
    const swatches = document.createElement('div')
    swatches.id = 'swatches'
    for (const code of part.colors ?? []) {
      const color = common.colors[code]
      if (!color) continue
      const button = document.createElement('button')
      button.title = color.name
      button.style.background = color.hex
      button.className = code === colorCode ? 'selected' : ''
      button.addEventListener('click', () => {
        colorCode = code
        showPart(selected!, true)
      })
      swatches.append(button)
    }
    infoEl.append(swatches)
  }

  const errors = document.createElement('ul')
  errors.id = 'errors'
  for (const message of selected.errors) {
    const li = document.createElement('li')
    li.textContent = message
    errors.append(li)
  }
  infoEl.append(errors)
}

window.addEventListener('resize', resize)
resize()

// YAML 保存後の再読み込みでも同じパーツを開き直せるよう、選択は URL のハッシュに持つ。
const initial = parts.find((p) => p.file === `${location.hash.slice(1)}.yaml`) ?? parts[0]
if (initial) showPart(initial)
