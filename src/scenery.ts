import * as THREE from 'three'

// 作品の後ろに置く風景。木や雲の数と位置は乱数で決めるが、種を固定しているので毎回同じ絵になる。
// 大きさは作品の大きさに合わせて伸び縮みする（s = 作品を包む球の半径）。

export const SCENERY_KINDS = ['meadow', 'beach', 'night'] as const
export type SceneryKind = (typeof SCENERY_KINDS)[number]

export interface Scenery {
  object: THREE.Object3D
  fog: THREE.Fog
  /** 空の半径。カメラの描画距離をこれより遠くする。 */
  radius: number
  hemi: { sky: string; ground: string; intensity: number }
  sun: { color: string; intensity: number }
}

interface Look {
  top: string
  horizon: string
  hemi: Scenery['hemi']
  sun: Scenery['sun']
}

const LOOKS: Record<SceneryKind, Look> = {
  meadow: {
    top: '#3f93e6',
    horizon: '#d4ecff',
    hemi: { sky: '#ffffff', ground: '#8aa070', intensity: 1.5 },
    sun: { color: '#fff4dc', intensity: 1.7 },
  },
  beach: {
    top: '#2286e0',
    horizon: '#e2f5ff',
    hemi: { sky: '#ffffff', ground: '#c8b88e', intensity: 1.6 },
    sun: { color: '#fffaf0', intensity: 1.7 },
  },
  night: {
    top: '#081233',
    horizon: '#3a3d7a',
    hemi: { sky: '#c4d0ff', ground: '#2a3050', intensity: 1.15 },
    sun: { color: '#dde4ff', intensity: 1.35 },
  },
}

/** box: 作品の外形。地面は作品の一番下に合わせる。 */
export function buildScenery(kind: SceneryKind, box: THREE.Box3): Scenery {
  const look = LOOKS[kind]
  const sphere = box.getBoundingSphere(new THREE.Sphere())
  const s = Math.max(sphere.radius, 3)
  const radius = s * 60

  const root = new THREE.Group()
  root.position.set(sphere.center.x, box.min.y, sphere.center.z)
  root.add(sky(look, radius), contactShadow(box, root.position))

  const rng = random(kind.length * 7919)
  const world = new THREE.Group()
  world.scale.setScalar(s)
  root.add(world)
  if (kind === 'meadow') meadow(world, rng)
  if (kind === 'beach') beach(world, rng)
  if (kind === 'night') night(world, rng, radius / s)

  return {
    object: root,
    fog: new THREE.Fog(look.horizon, s * 12, s * 50),
    radius,
    hemi: look.hemi,
    sun: look.sun,
  }
}

/** 使い終わった風景の形と材質を捨てる。 */
export function disposeScenery(object: THREE.Object3D) {
  object.traverse((child) => {
    if (!(child instanceof THREE.Mesh || child instanceof THREE.Points)) return
    child.geometry.dispose()
    for (const material of [child.material].flat()) material.dispose()
  })
}

// 以下、world の中は作品の大きさ s を 1 とした座標。地面が y = 0。

function meadow(world: THREE.Group, rng: () => number) {
  world.add(ground('#7cc75a'))
  hills(world, rng, ['#69b84f', '#5aa646', '#82c862'])
  ring(rng, 18, 7, 24, (x, z) => world.add(at(tree(rng, '#3f9e47', '#8a5a34'), x, z)))
  ring(rng, 14, 6, 18, (x, z) => world.add(at(bush(rng, '#4fae4a'), x, z)))
  // 足もとの花
  const petals = ['#f0442e', '#ffd426', '#ffffff', '#f29ac0']
  ring(rng, 36, 1.3, 6, (x, z) => world.add(at(blob(0.05, petals[Math.floor(rng() * petals.length)]), x, z, 0.04)))
  clouds(world, rng)
}

function beach(world: THREE.Group, rng: () => number) {
  // 砂浜の島と、そのまわりの海
  const sand = new THREE.Mesh(new THREE.CylinderGeometry(9, 10, 0.4, 48), flat('#f1dc9f'))
  sand.position.y = -0.2
  const sea = ground('#2a9ad8', 0.3)
  sea.position.y = -0.15
  world.add(sand, sea)
  ring(rng, 7, 4.5, 8, (x, z) => world.add(at(palm(rng), x, z)))
  world.add(at(umbrella(), -4.5, -4))
  world.add(at(blob(0.28, '#f0442e'), 2.2, -2.4, 0.28))
  ring(rng, 5, 16, 34, (x, z) => world.add(at(boat(rng), x, z)))
  clouds(world, rng)
}

function night(world: THREE.Group, rng: () => number, skyRadius: number) {
  world.add(ground('#22423a'))
  hills(world, rng, ['#1b3346', '#20394d', '#182c3d'])
  ring(rng, 18, 7, 24, (x, z) => world.add(at(tree(rng, '#1f4a3c', '#3c2c24'), x, z)))
  world.add(stars(rng, skyRadius * 0.95))
  const moon = new THREE.Mesh(new THREE.SphereGeometry(2.2, 32, 16), new THREE.MeshBasicMaterial({ color: '#fff3c4', fog: false }))
  moon.position.set(-24, 22, -30)
  world.add(moon)
  // ホタル。カメラの通り道（作品から 3〜4 ほど）には置かない。
  const firefly = (x: number, z: number) => {
    const light = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: '#f4ff8a' }))
    light.position.set(x, 0.2 + rng() * 1.2, z)
    world.add(light)
  }
  ring(rng, 12, 1.2, 2.4, firefly)
  ring(rng, 20, 5, 9, firefly)
}

// 部品

/** 上から下へ色が変わる空。 */
function sky(look: Look, radius: number): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { top: { value: new THREE.Color(look.top) }, horizon: { value: new THREE.Color(look.horizon) } },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        gl_FragColor = vec4(mix(horizon, top, pow(max(vDir.y, 0.0), 0.6)), 1.0);
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 16), material)
  mesh.renderOrder = -1
  return mesh
}

/** 作品の真下のぼんやりした影。地面に置いてあるように見せる。 */
function contactShadow(box: THREE.Box3, origin: THREE.Vector3): THREE.Mesh {
  const size = box.getSize(new THREE.Vector3())
  const material = new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false, opacity: 0.45 })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.5 + 1, size.z * 1.5 + 1), material)
  mesh.rotation.x = -Math.PI / 2
  const center = box.getCenter(new THREE.Vector3())
  mesh.position.set(center.x - origin.x, 0.01, center.z - origin.z)
  return mesh
}

function shadowTexture(): THREE.Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const g = canvas.getContext('2d')!
  const gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(0,0,0,0.6)')
  gradient.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gradient
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(canvas)
}

function ground(color: string, roughness = 1): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(60, 64), new THREE.MeshStandardMaterial({ color, roughness }))
  mesh.rotation.x = -Math.PI / 2
  return mesh
}

/** 遠くの丘と山。見下ろしたときも画面の上のほうに稜線が見える高さにする。 */
function hills(world: THREE.Group, rng: () => number, colors: string[]) {
  ring(rng, 10, 38, 46, (x, z, i) => {
    const h = 9 + rng() * 6
    const mountain = new THREE.Mesh(new THREE.ConeGeometry(h * 1.1, h, 7), flat(colors[(i + 1) % colors.length]))
    mountain.position.set(x, h / 2, z)
    world.add(mountain)
  })
  ring(rng, 12, 28, 38, (x, z, i) => {
    const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), flat(colors[i % colors.length]))
    const r = 6 + rng() * 8
    hill.scale.set(r, r * (0.3 + rng() * 0.25), r)
    hill.position.set(x, 0, z)
    world.add(hill)
  })
}

function tree(rng: () => number, leaf: string, wood: string): THREE.Group {
  const h = 1.4 + rng() * 1.4
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, h * 0.35, 6), flat(wood))
  trunk.position.y = h * 0.175
  const top = new THREE.Mesh(new THREE.ConeGeometry(h * 0.3, h * 0.75, 7), flat(leaf))
  top.position.y = h * 0.35 + h * 0.375
  return new THREE.Group().add(trunk, top)
}

function bush(rng: () => number, color: string): THREE.Object3D {
  const r = 0.25 + rng() * 0.3
  const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), flat(color))
  mesh.scale.y = 0.7
  mesh.position.y = r * 0.5
  return new THREE.Group().add(mesh)
}

function palm(rng: () => number): THREE.Group {
  const group = new THREE.Group()
  const lean = (rng() - 0.5) * 0.5
  const wood = flat('#a4743f')
  let x = 0
  let y = 0
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 0.42, 6), wood)
    x += lean * 0.12 * i
    seg.position.set(x, y + 0.21, 0)
    seg.rotation.z = -lean * 0.4
    group.add(seg)
    y += 0.4
  }
  const leaf = flat('#2fa64a')
  for (let i = 0; i < 6; i++) {
    const frond = new THREE.Mesh(new THREE.ConeGeometry(0.16, 1.1, 4), leaf)
    frond.scale.z = 0.25
    frond.position.y = 0.45
    const holder = new THREE.Group().add(frond)
    holder.rotation.set(0, (i / 6) * Math.PI * 2, 1.9)
    holder.position.set(x, y, 0)
    group.add(holder)
  }
  return group
}

function umbrella(): THREE.Group {
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 6), flat('#ffffff'))
  pole.position.y = 0.8
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(1, 0.4, 8, 1, true), flat('#f0442e', THREE.DoubleSide))
  canopy.position.y = 1.55
  return new THREE.Group().add(pole, canopy)
}

function boat(rng: () => number): THREE.Group {
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.25, 0.4), flat('#ffffff'))
  hull.position.y = 0.1
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.6, 0), new THREE.Vector2(0, 1.1)])
  const sail = new THREE.Mesh(new THREE.ShapeGeometry(shape), flat(rng() < 0.5 ? '#ffd426' : '#f0442e', THREE.DoubleSide))
  sail.position.set(-0.2, 0.25, 0)
  const group = new THREE.Group().add(hull, sail)
  group.rotation.y = rng() * Math.PI * 2
  return group
}

function clouds(world: THREE.Group, rng: () => number) {
  const white = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, fog: false, flatShading: true })
  ring(rng, 8, 22, 40, (x, z) => {
    const cloud = new THREE.Group()
    for (let i = 0; i < 4; i++) {
      const puff = new THREE.Mesh(new THREE.IcosahedronGeometry(1 + rng() * 1.2, 1), white)
      puff.position.set((i - 1.5) * 1.5, rng() * 0.6, (rng() - 0.5) * 1.2)
      cloud.add(puff)
    }
    cloud.position.set(x, 10 + rng() * 8, z)
    cloud.scale.y = 0.6
    world.add(cloud)
  })
}

function stars(rng: () => number, radius: number): THREE.Points {
  const points: number[] = []
  for (let i = 0; i < 700; i++) {
    const a = rng() * Math.PI * 2
    const y = 0.08 + rng() * 0.92
    const r = Math.sqrt(1 - y * y)
    points.push(Math.cos(a) * r * radius, y * radius, Math.sin(a) * r * radius)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  return new THREE.Points(geometry, new THREE.PointsMaterial({ color: '#ffffff', size: 2, sizeAttenuation: false, fog: false }))
}

function blob(r: number, color: string): THREE.Object3D {
  return new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }))
}

// 道具

function flat(color: string, side: THREE.Side = THREE.FrontSide): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, side })
}

function at(object: THREE.Object3D, x: number, z: number, y = 0): THREE.Object3D {
  object.position.set(x, y, z)
  return object
}

/** 作品のまわりの輪（半径 r0〜r1）に count 個を散らす。 */
function ring(rng: () => number, count: number, r0: number, r1: number, place: (x: number, z: number, i: number) => void) {
  for (let i = 0; i < count; i++) {
    const a = ((i + rng() * 0.8) / count) * Math.PI * 2
    const r = r0 + rng() * (r1 - r0)
    place(Math.cos(a) * r, Math.sin(a) * r, i)
  }
}

/** 種から決まる乱数（mulberry32）。 */
function random(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
