import * as THREE from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { loadModel } from '../packedModel.js'
import { webglOptions } from '../webglOptions.js'

// The same six Blender sculptures are used for the shelf and the field prints.
// The clearing never starts a GL context. This viewer draws only on a change
// of object, viewpoint or size. Keep only the CPU geometry between openings.
let loaded
function porcelain() {
  loaded ??= loadModel('/parade/porcelain', undefined, import.meta.env.PROD, { revision: 1 })
    .then(({ scene }) => scene)
    .catch((error) => {
      loaded = null
      throw error
    })
  return loaded
}

export async function createFigureView(canvas, signal, print = false) {
  const archive = await porcelain()
  signal.throwIfAborted()
  const renderer = new THREE.WebGLRenderer({ ...webglOptions, canvas, alpha: true, antialias: true })
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 12)
  const scene = new THREE.Scene()
  const pivot = new THREE.Group()
  const key = new THREE.DirectionalLight(0xffe6c6, 1.65)
  key.position.set(-3.2, 5.8, 4.7)
  key.target.position.y = 1.15
  key.castShadow = true
  key.shadow.mapSize.setScalar(print ? 1024 : 512)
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
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const room = new RoomEnvironment()
  const maker = new THREE.PMREMGenerator(renderer)
  const environment = maker.fromScene(room, 0.04, 0.1, 100, { size: 128 })
  room.dispose()
  maker.dispose()
  scene.environment = environment.texture
  scene.environmentIntensity = 0.305

  let current,
    model,
    observer,
    angle,
    gone = false
  const bounds = new THREE.Box3()
  function draw() {
    if (gone || !model || signal.aborted) return
    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (!height || !width) return
    const ratio = Math.min(window.devicePixelRatio || 1, 1024 / Math.max(width, height))
    renderer.setSize(Math.round(width * ratio), Math.round(height * ratio), false)
    // Keep feet at the same height when switching still views of a sculpture.
    const aspect = width / height
    const span = Math.max(bounds.max.y - bounds.min.y, 1.96 / aspect) / (print ? 0.983 : 0.903)
    const half = span * 0.5
    Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half })
    camera.updateProjectionMatrix()
    const mid = (bounds.max.y + bounds.min.y) * 0.5
    canvas.parentElement?.style.setProperty(
      '--ceramic-floor',
      50 + ((mid - bounds.min.y) * 100) / span + '%',
    )
    const theta = (angle * Math.PI) / 180
    camera.position.set(5 * Math.sin(theta), mid + (print ? 0.73 : 0.44), 5 * Math.cos(theta))
    camera.lookAt(0, mid, 0)
    renderer.render(scene, camera)
    canvas.dataset.figureId = current
    canvas.dataset.figureReady = 'true'
  }
  function show(id, degrees) {
    if (gone || signal.aborted) return
    if (current !== id) {
      const source = archive.getObjectByName('doll_' + id)
      if (!source) throw new Error('Unknown ceramic')
      pivot.clear()
      model = source.clone()
      model.position.set(0, 0, 0)
      model.traverse((part) => {
        if (part.isMesh) part.castShadow = part.receiveShadow = true
      })
      pivot.add(model)
      bounds.setFromObject(model, true)
      current = id
    }
    angle = degrees
    draw()
  }
  observer = new ResizeObserver(draw)
  observer.observe(canvas)
  function dispose() {
    if (gone) return
    gone = true
    observer.disconnect()
    key.shadow.dispose()
    environment.dispose()
    renderer.dispose()
    queueMicrotask(() => {
      if (!canvas.isConnected && !renderer.getContext().isContextLost()) renderer.forceContextLoss()
    })
  }
  return { show, dispose }
}
