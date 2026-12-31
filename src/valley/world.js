import {
  InstancedMesh,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
  Vector3,
} from 'three'
import { webglOptions } from '../webglOptions.js'
import { lightSource } from '../nightLight.js'
import { loadModel } from '../packedModel.js'
import { captureValley } from './reflection.js'
import { foreground } from './foreground.js'
import { snowBed } from './snowBed.js'
import { snowSurface } from './snowSurface.js'
import { illumination } from './illumination.js'
import { lanterns } from './lanterns.js'
import { joinPrototype } from './geometry.js'
import { createSky } from './sky.js'
import { setClock } from './clockHands.js'
import { valleyDoors } from './doorways.js'
import { nearSquare } from './hearth.js'
import { chimneySmoke } from './chimneys.js'
import './chimneys.css'
import { street, eye, tilt, fov } from './street.js'

const entries = ['hamlet', 'woodland', 'laneway', 'snow', 'range']
const yieldFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

// One layout per viewport. The compositor transforms it with the same
// camera as the tree. There is no second continuous render loop.
export async function makeValley(canvas, signal, read) {
  const options = { ...webglOptions, alpha: true, antialias: true }
  const context = canvas.getContext('webgl2', options)
  if (!context) return () => {}
  const renderer = new WebGLRenderer({ ...options, canvas, context })
  const scene = new Scene()
  const camera = new PerspectiveCamera(fov, 1, 0.08, 186)
  camera.position.set(0, eye, 0)
  camera.rotation.x = -tilt
  camera.updateMatrixWorld()
  renderer.shadowMap.enabled = true
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.type = PCFShadowMap
  const sky = createSky()
  scene.add(sky.mesh)
  const light = illumination(scene)
  const glow = lanterns(scene)
  const buckets = new Map()
  const game = canvas.closest('.game')
  // Keep the root selector independent of descendants. Otherwise inserting a
  // single wrapped snake segment can invalidate the styles of the whole game.
  function showValley(visible) {
    canvas.toggleAttribute('data-ready', visible)
    game.toggleAttribute('data-valley-ready', visible)
  }
  const bank = foreground(game)
  const smoke = chimneySmoke(canvas, signal)
  const bed = (game.snowBed = snowBed(canvas, signal))
  let width,
    height,
    lastAngle,
    lastElevation,
    lost = false,
    ready = false,
    frame = 0,
    request = 0,
    resizeTask,
    settle,
    dirty = false
  const disposable = new Set()
  function inputs() {
    bank.clear()
    bed.hide()
    delete game.snowGround
    delete game.valleyDoors
    if (game.valleySources) delete game.valleySources
    game.dispatchEvent(new Event('valley-sources'))
  }
  function cleanup() {
    cancelAnimationFrame(request)
    clearTimeout(resizeTask)
    clearTimeout(settle)
    observer.disconnect()
    showValley(false)
    if (ready) {
      captureValley(null)
      inputs()
    }
    smoke.dispose()
    bed.dispose()
    delete game.snowBed
    bank.dispose()
    sky.dispose()
    light.dispose()
    glow.dispose()
    for (const obj of disposable) obj.dispose()
    renderer.dispose()
    if (!lost && !canvas.isConnected) renderer.forceContextLoss()
  }
  function layout() {
    const aspect = (camera.aspect = width / height)
    camera.updateProjectionMatrix()
    const { set, lamps } = street(aspect)
    const dummy = new Object3D()
    for (const mesh of buckets.values()) mesh.count = 0
    for (const { name, x, y, z, scale, yaw } of set) {
      const row = buckets.get(name)
      if (!row) throw new Error('Missing prototype ' + name)
      dummy.position.set(x, y, z)
      dummy.rotation.y = yaw
      // Keep the outer edges of terrain beyond ultrawide viewports.
      const breadth = name === 'Range' ? 0.54 : name === 'Snowfield' ? 0.375 : 0
      dummy.scale.set(scale * Math.max(1, aspect * breadth), scale, scale)
      dummy.updateMatrix()
      row.setMatrixAt(row.count++, dummy.matrix)
    }
    for (const mesh of buckets.values()) {
      mesh.instanceMatrix.needsUpdate = true
      mesh.computeBoundingSphere()
    }
    // Screen-space soles and the extrusion of the powder share this lens.
    // Rebind on layout, never on a pan or for every animation frame.
    game.snowGround = { width, height, camera, sample: snowSurface(buckets.get('Snowfield'), camera) }
    smoke.layout(set, camera, width, height)
    game.valleyDoors = valleyDoors(set, camera, width, height)
    game.valleySources = lamps.filter(nearSquare).map(([x, y, z, energy]) => {
      const base = new Vector3(x, 0, z).project(camera)
      const glass = new Vector3(x, y, z).project(camera)
      const heightPx = (glass.y - base.y) * height * 0.5
      const radius = (height * Math.sqrt(energy) * 1.75) / -z
      return lightSource(
        width * 0.5 * (1 + base.x),
        height * 0.5 * (1 - base.y),
        radius,
        heightPx,
        0xffb258,
        0.76,
      )
    })
    light.layout(aspect, lamps, game.valleySources)
    glow.layout(set)
    game.dispatchEvent(new Event('valley-sources'))
  }
  function draw(final = false) {
    request = 0
    if (!ready || lost || signal.aborted || document.hidden) return
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    if (!w || !h) return
    const resized = w !== width || h !== height
    if (resized) {
      width = w
      height = h
      layout()
    }
    const detail = Math.min(1.45, game.fieldCamera?.scale ?? 1)
    const density = Math.min(
      Math.max(1.25, devicePixelRatio) * detail,
      Math.sqrt(2950000 / (w * h)),
      2.5,
    )
    const px = Math.ceil(w * density),
      py = Math.ceil(h * density)
    if (canvas.width !== px || canvas.height !== py) renderer.setSize(px, py, false)
    if (resized) bank.project(renderer, scene, camera, canvas)
    const state = read()
    if (resized || canvas.dataset.minute !== String(state.minute)) setClock(buckets, state.minute)
    sky.update(state, camera.aspect)
    smoke.update(state)
    light.update(state)
    glow.update(state)
    if (game.snowGround && game.snowGround.light !== state.light) {
      game.snowGround.light = state.light
      bed.invalidate()
    }
    if (resized || lastAngle !== state.light.castX || lastElevation !== state.light.castY)
      renderer.shadowMap.needsUpdate = true
    lastElevation = state.light.castY
    lastAngle = state.light.castX
    renderer.render(scene, camera)
    if (lost || signal.aborted) return
    if (!frame || final) captureValley(canvas)
    showValley(true)
    canvas.dataset.minute = String(state.minute)
    canvas.dataset.weather = state.weather
    canvas.dataset.frame = String(++frame)
    canvas.dataset.calls = String(renderer.info.render.calls)
    canvas.dataset.triangles = String(renderer.info.render.triangles)
    dirty = false
  }
  function refresh() {
    if (!ready || lost || signal.aborted) return
    dirty = true
    clearTimeout(settle)
    if (!request) request = requestAnimationFrame(() => draw(frame === 0))
    if (frame)
      settle = setTimeout(() => {
        if (!request && ready) draw(true)
      }, 235)
  }
  function resize() {
    clearTimeout(resizeTask)
    resizeTask = setTimeout(refresh, 100)
  }
  let zoomed = false
  function cameraZoom() {
    const next = (game.fieldCamera?.scale ?? 1) > 1.15
    if (next === zoomed) return
    zoomed = next
    resize()
  }
  const observer = new ResizeObserver(() => {
    if (width !== canvas.clientWidth || height !== canvas.clientHeight) resize()
  })
  canvas.addEventListener(
    'webglcontextlost',
    (event) => {
      event.preventDefault()
      lost = true
      showValley(false)
      captureValley(null)
      inputs()
    },
    { signal },
  )
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      lost = false
      width = 0
      frame = 0
      refresh()
    },
    { signal },
  )
  signal.addEventListener('abort', cleanup, { once: true })
  try {
    let queue = Promise.resolve()
    // Start the transfers together, then give input and the first tree frame
    // a chance between GLTF parses. Never parse an aborted backdrop.
    await Promise.all(
      entries.map(async (name) => {
        const start = queue
        let done
        queue = new Promise((resolve) => {
          done = resolve
        })
        try {
          const { scene: collection } = await loadModel('/valley/' + name, signal, undefined, {
            interval: start,
            revision: name === 'snow' ? undefined : 3,
          })
          signal.throwIfAborted()
          for (const root of collection.children) {
            const geometry = joinPrototype(root)
            const mesh = new InstancedMesh(
              geometry,
              light.material,
              ['Spruce', 'Fir'].includes(root.name) ? 24 : 6,
            )
            mesh.name = root.name
            if (['Holly', 'Rowan', 'Juniper'].includes(root.name)) mesh.layers.enable(1)
            mesh.castShadow = !['Range', 'Snowfield', 'MinuteHand', 'HourHand'].includes(root.name)
            mesh.receiveShadow = root.name !== 'Range'
            disposable.add(geometry)
            disposable.add(mesh)
            scene.add(mesh)
            buckets.set(root.name, mesh)
          }
          collection.traverse((obj) => {
            if (obj.isMesh) {
              obj.material.dispose()
              obj.geometry.dispose()
            }
          })
          await yieldFrame()
        } finally {
          done()
        }
      }),
    )
    signal.throwIfAborted()
    ready = true
    light.start(game, (final) => {
      if (!request && !lost && !dirty) draw(final)
    })
    observer.observe(canvas)
    game.addEventListener('field-camera', cameraZoom, { signal })
    document.addEventListener(
      'visibilitychange',
      () => {
        if (
          !document.hidden &&
          (dirty || !frame || width !== canvas.clientWidth || height !== canvas.clientHeight)
        )
          refresh()
      },
      { signal },
    )
    draw(true)
    return refresh
  } catch (error) {
    if (!signal.aborted) {
      signal.removeEventListener('abort', cleanup)
      cleanup()
    }
    throw error
  }
}
