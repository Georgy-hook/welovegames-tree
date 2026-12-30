import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { loadModel } from '../packedModel.js'
import { figureRevision, petiteRevision, petite, gnomePaint } from './figureAssets.js'
import { figureType, gnomeColors } from '../../shared/figurines.mjs'
import { webglOptions } from '../webglOptions.js'
import { fieldLight } from '../fieldLight.js'

// Automatic placements use baked WebPs. The shelf, print camera and custom
// placements share one decoded scene. Only a change of view needs a draw.
export const printAngles = {
  juice: 10,
  tabula: 7,
  welovegames: -6,
  bigrussianmum: -8,
  dmitry_bale: -10,
  lamb: 5,
  frog: 6,
  gnome: -6,
}
const archives = new Map()
const requests = new Map()
const archiveKey = (id) => (petite(id) ? 'petite' : 'porcelain')

// A player turning eight gnomes needs just one download and one decoded mesh.
// Defer the large collection until it is actually shown.
export function prepareFigure(id) {
  const key = archiveKey(id)
  if (!requests.has(key)) {
    const revision = petite(id) ? petiteRevision : figureRevision
    requests.set(
      key,
      loadModel('/parade/' + key, undefined, import.meta.env.PROD, { revision })
        .then(({ scene }) => {
          archives.set(key, scene)
        })
        .catch((error) => {
          requests.delete(key)
          throw error
        }),
    )
  }
  return requests.get(key)
}

export async function createFigureView(canvas, signal, print = false, initial = 'juice') {
  const field = print === 'field'
  if (initial != null) await prepareFigure(initial)
  signal.throwIfAborted()
  const renderer = new THREE.WebGLRenderer({ ...webglOptions, canvas, alpha: true, antialias: true })
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 12)
  const scene = new THREE.Scene()
  const pivot = new THREE.Group()
  const key = new THREE.DirectionalLight(0xffe6c6, 1.65)
  key.position.set(-3.2, 5.8, 4.7)
  key.target.position.y = 1.15
  key.castShadow = true
  key.shadow.mapSize.setScalar(field ? 384 : 1024)
  key.shadow.normalBias = 0.009
  key.shadow.bias = -0.00055
  key.shadow.intensity = 0.46
  Object.assign(key.shadow.camera, {
    left: -1.67,
    right: 1.67,
    top: 1.67,
    bottom: -1.67,
    near: 3,
    far: 12,
  })
  key.shadow.camera.updateProjectionMatrix()
  const rim = new THREE.DirectionalLight(0xb4dcff, 1.65)
  rim.position.set(3.2, 3.8, -3.2)
  const fill = new THREE.HemisphereLight(0xe7eeff, 0xb8b3ea, 0.84)
  scene.add(key, key.target, rim, fill, pivot)
  // The cabinet orbits the sculpture. On the snow the player turns the
  // sculpture itself, so the sun, window reflections and viewer stay put.
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = THREE.PCFShadowMap
  const room = new RoomEnvironment()
  const maker = new THREE.PMREMGenerator(renderer)
  let environment
  try {
    environment = maker.fromScene(room, 0.04, 0.1, 100, { size: 128 })
  } catch (error) {
    renderer.dispose()
    throw error
  } finally {
    room.dispose()
    maker.dispose()
  }
  scene.environment = environment.texture
  scene.environmentIntensity = 0.305

  let current,
    tint,
    coat,
    model,
    observer,
    angle,
    gone = false,
    sunlight
  const bounds = new THREE.Box3()
  const views = new Map()
  // Keep the decoded geometry shared. Materials carry renderer disposal
  // listeners; retaining those in the archive would pin every closed view.
  const materials = new Set()
  let width, height
  function measure() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (width === w && height === h) return
    width = w
    height = h
    draw()
  }
  function draw() {
    if (gone || !model || signal.aborted) return
    if (!field && (!width || !height)) {
      width = canvas.clientWidth
      height = canvas.clientHeight
    }
    if (!height || !width) return
    const ratio = field ? 1 : Math.min(window.devicePixelRatio || 1, 1024 / Math.max(width, height))
    const w = Math.round(width * ratio),
      h = Math.round(height * ratio)
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w, h, false)
    // Keep feet at the same height when switching still views of a sculpture.
    const aspect = width / height
    const mid = (bounds.max.y + bounds.min.y) * 0.5
    const theta = ((angle + (field ? printAngles[figureType(current)] : 0)) * Math.PI) / 180
    // Include the leading edge of the oval foot in the camera frustum.
    // The projected foot stays on the same snow pixel at every azimuth.
    const pitch = Math.atan((print ? 0.73 : 0.44) / 5)
    const type = figureType(current)
    const frog = type === 'frog'
    const gnome = type === 'gnome'
    // A circular pedestal would clip the tips of the frog's toes in three-quarter
    // view and lift its belly off the snow from behind. Project the contact points.
    const radius = frog
      ? Math.max(
          0.83 * Math.abs(Math.sin(theta)) + 0.48 * Math.cos(theta),
          0.69 * Math.abs(Math.sin(theta)) + 0.56 * Math.cos(theta),
          0.67 * Math.abs(Math.sin(theta)) - 0.32 * Math.cos(theta),
        )
      : gnome
        ? 0.333
        : Math.hypot(0.483 * Math.sin(theta), 0.434 * Math.cos(theta))
    const floor = (bounds.min.y - mid) * Math.cos(pitch) - radius * Math.sin(pitch) + 0.006
    const head = (bounds.max.y - mid) * Math.cos(pitch) + (print ? 0.071 : 0.046)
    const safeWidth = frog ? 2.11 : gnome ? 1.04 : 1.85
    const span = Math.max(head - floor, safeWidth / aspect) / (field ? 0.994 : print ? 0.974 : 0.92)
    const bottom = field ? floor - 0.006 : (head + floor - span) / 2
    Object.assign(camera, {
      left: (-span * aspect) / 2,
      right: (span * aspect) / 2,
      top: bottom + span,
      bottom,
    })
    camera.updateProjectionMatrix()
    if (!field)
      canvas.parentElement?.style.setProperty(
        '--ceramic-floor',
        ((bottom + span - floor) * 100) / span + '%',
      )
    if (field && pivot.rotation.y !== -theta) {
      pivot.rotation.y = -theta
      renderer.shadowMap.needsUpdate = true
    }
    const orbit = field ? 0 : theta
    camera.position.set(5 * Math.sin(orbit), mid + (print ? 0.73 : 0.44), 5 * Math.cos(orbit))
    camera.lookAt(0, mid, 0)
    renderer.render(scene, camera)
    if (canvas.dataset.figureId !== current) canvas.dataset.figureId = current
    if (gnome) {
      if (canvas.dataset.gnomeColor !== tint) canvas.dataset.gnomeColor = tint
    } else if (canvas.dataset.gnomeColor) delete canvas.dataset.gnomeColor
    if (!canvas.dataset.figureReady) canvas.dataset.figureReady = 'true'
  }
  function show(id, degrees, color, size, day = false) {
    if (gone || signal.aborted) return
    const type = figureType(id)
    if (!current || figureType(current) !== type) {
      const source = archives.get(archiveKey(id))?.getObjectByName('doll_' + type)
      if (!source) throw new Error('Unprepared ceramic ' + type)
      pivot.clear()
      let entry = views.get(type)
      if (!entry) {
        model = source.clone()
        model.position.set(0, 0, 0)
        let paint
        model.traverse((part) => {
          if (!part.isMesh) return
          part.castShadow = part.receiveShadow = true
          part.material = part.material.clone()
          materials.add(part.material)
          // Change the glaze only. Face, ink, and other open WebGL views keep their colours.
          if (part.name === 'gnome_coat') {
            paint = part.material
            paint.vertexColors = false
          }
        })
        entry = { model, paint, bounds: new THREE.Box3().setFromObject(model, true) }
        views.set(type, entry)
      }
      model = entry.model
      coat = entry.paint
      pivot.add(model)
      renderer.shadowMap.needsUpdate = true
      bounds.copy(entry.bounds)
    }
    current = id
    if (field) {
      width = size.width
      height = size.height
      const light = fieldLight(day)
      if (sunlight !== light) {
        sunlight = light
        const { daylight = day ? 1 : 0, keyScale = 1 } = light
        key.position.fromArray(light.key).setLength(6.7).add(key.target.position)
        key.color.setHex(light.keyColor)
        key.intensity = (3.75 - 0.3 * daylight) * keyScale
        key.shadow.intensity = (0.68 + 0.06 * daylight) * keyScale
        key.shadow.radius = 1 + 1.4 * (1 - keyScale)
        rim.position.fromArray(light.fill)
        rim.color.setHex(light.fillColor)
        rim.intensity = 1.49 + 0.12 * daylight
        fill.color.setHex(light.sky)
        fill.groundColor.setHex(light.bounce)
        fill.intensity = 0.76 + 0.14 * daylight + 0.4 * (1 - keyScale)
        scene.environmentIntensity = 0.16 + 0.055 * daylight + 0.04 * (1 - keyScale)
        renderer.shadowMap.needsUpdate = true
      }
    }
    if (coat && (!tint || tint !== color)) {
      tint = gnomeColors.includes(color) ? color : 'red'
      coat.color.set(gnomePaint[tint])
    }
    angle = degrees
    draw()
  }
  if (!field) {
    observer = new ResizeObserver(measure)
    observer.observe(canvas)
  }
  function dispose() {
    if (gone) return
    gone = true
    observer?.disconnect()
    for (const material of materials) material.dispose()
    materials.clear()
    views.clear()
    key.shadow.dispose()
    environment.dispose()
    renderer.dispose()
    queueMicrotask(() => {
      if (!canvas.isConnected && !renderer.getContext().isContextLost()) renderer.forceContextLoss()
    })
  }
  return { show, dispose }
}
