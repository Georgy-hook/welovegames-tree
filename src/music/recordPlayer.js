import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

// Fit the actual projected silhouette. The heavy bell extends past one
// edge of the cabinet, so centering on the platter would clip its rim.
function frame(model) {
  const view = new THREE.Group()
  view.add(model)
  view.rotation.set(0.415, 0.19, 0)
  const bounds = new THREE.Box3().setFromObject(view, true)
  const extent = bounds.getSize(new THREE.Vector3())
  const side = Math.max(extent.x, extent.y) / 0.93
  if (!(side > 0) || !Number.isFinite(side)) throw new Error('Empty gramophone')
  const camera = new THREE.OrthographicCamera(-side / 2, side / 2, side / 2, -side / 2, 0.01, side * 6)
  camera.position.set(
    (bounds.min.x + bounds.max.x) / 2,
    bounds.min.y + 0.465 * side,
    bounds.max.z + side,
  )
  camera.updateMatrixWorld()
  return { view, camera }
}

function stage(model) {
  const record = model.getObjectByName('Record')
  const mouth = model.getObjectByName('HornMouth')
  if (!record || !mouth) throw new Error('Missing gramophone anchors')
  const { view, camera } = frame(model)
  const point = mouth.getWorldPosition(new THREE.Vector3()).project(camera)
  if (!(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1)) throw new Error('Invalid horn position')
  const horn = { x: 50 + 50 * point.x, y: 50 - 50 * point.y }
  const scene = new THREE.Scene()
  const sky = new THREE.HemisphereLight(0xe4f6ff, 0xc3bbff)
  const key = new THREE.DirectionalLight()
  key.position.set(-4, 8, 5)
  key.target.position.y = 1.5
  key.castShadow = true
  key.shadow.intensity = 0.55
  key.shadow.radius = 1.8
  key.shadow.normalBias = 0.013
  key.shadow.bias = -0.0007
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 16 })
  key.shadow.camera.updateProjectionMatrix()
  model.traverse((node) => {
    if (node.isMesh) node.castShadow = node.receiveShadow = true
  })
  const edge = new THREE.DirectionalLight(0xbde4ff)
  edge.position.set(3, 4, -4)
  const lantern = new THREE.DirectionalLight(0xffba70)
  lantern.position.set(5, 1, 3)
  scene.add(view, sky, key, key.target, edge, lantern)
  function light(day) {
    key.color.setHex(day ? 0xfff0d7 : 0xffd294)
    key.intensity = day ? 3.42 : 2.69
    sky.intensity = day ? 1.35 : 0.94
    edge.intensity = day ? 2.1 : 3.35
    lantern.intensity = day ? 0.51 : 0.78
  }
  return { scene, camera, record, horn, light }
}

function release(model) {
  const resources = new Set()
  model?.traverse((node) => {
    if (node.isLight) node.dispose()
    if (!node.isMesh) return
    resources.add(node.geometry)
    for (const material of [node.material].flat()) {
      if (resources.has(material)) continue
      resources.add(material)
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value)
    }
  })
  for (const resource of resources) {
    resource.dispose()
    resource.image?.close?.()
  }
}

export function mountPlayer(canvas, { onHorn, onFail, onReady }) {
  const controller = new AbortController()
  const { signal } = controller
  let renderer, player, raf, last, timer, observer
  let loading = false
  let ready = false
  let lost = false
  let playing = false
  let reduced = false
  let day = false
  let speed = 0

  function stopFrames() {
    cancelAnimationFrame(raf)
    raf = last = undefined
  }

  function dispose() {
    if (signal.aborted) return
    controller.abort()
    clearTimeout(timer)
    observer?.disconnect()
    stopFrames()
    release(player?.scene)
    renderer?.dispose()
    const previous = renderer
    renderer = player = undefined
    // React can remount on a connected canvas. Lose its context only
    // once the canvas is actually detached.
    if (previous)
      queueMicrotask(() => {
        if (!canvas.isConnected && !previous.getContext().isContextLost()) previous.forceContextLoss()
      })
  }

  function fail(error) {
    if (signal.aborted) return
    dispose()
    onFail?.(error)
  }

  function schedule() {
    if (raf === undefined && player && !lost && !document.hidden) raf = requestAnimationFrame(draw)
  }

  function draw(now) {
    raf = undefined
    if (!player || lost || document.hidden) return
    // A small disc needs only 30 fps. Integrate the motor in real time
    // so the ramp remains smooth on both high-refresh and slower devices.
    const elapsed = last == null ? 0 : now - last
    if (last != null && elapsed < 32) return schedule()
    last = now
    const dt = Math.min(0.1, elapsed / 1000)
    const target = playing && !reduced ? 1 : 0
    speed += (target - speed) * (1 - Math.exp(-dt / (playing ? 0.19 : 0.28)))
    if (speed < 0.015 && !target) speed = 0
    if (speed) player.record.rotateY(-3.49 * speed * dt)
    try {
      renderer.render(player.scene, player.camera)
      if (!ready && !renderer.getContext().isContextLost()) {
        ready = true
        onHorn?.(player.horn)
        if (!signal.aborted) onReady?.()
      }
    } catch (error) {
      return fail(error)
    }
    if (target || speed) schedule()
    else last = undefined
  }

  function update(next) {
    if (signal.aborted) return
    const changed = day !== (next.day ?? day)
    day = next.day ?? day
    playing = next.playing ?? playing
    reduced = next.reduced ?? reduced
    if (changed) player?.light(day)
    if (reduced) speed = 0
    if (changed || (playing && !reduced)) schedule()
  }

  async function load() {
    if (loading || document.hidden || signal.aborted) return
    loading = true
    try {
      if (!window.WebGL2RenderingContext) throw new Error('WebGL2 unavailable')
      const options = { alpha: true, antialias: true, powerPreference: 'low-power' }
      const context = canvas.getContext('webgl2', options)
      if (!context || context.isContextLost()) throw new Error('WebGL2 unavailable')
      renderer = new THREE.WebGLRenderer({ canvas, context, ...options })
      // Avoid drawing a full-size frame for a small touch target. Redraw
      // once after a layout change, even when the platter is at rest.
      function fit() {
        const pixels = Math.min(
          384,
          Math.round(canvas.clientWidth * Math.max(2, window.devicePixelRatio)),
        )
        if (pixels > 0 && (pixels !== canvas.width || pixels !== canvas.height)) {
          renderer.setSize(pixels, pixels, false)
          schedule()
        }
      }
      fit()
      observer = new ResizeObserver(fit)
      observer.observe(canvas)
      // The platter is round: its shadow silhouette does not rotate.
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = THREE.PCFShadowMap
      renderer.shadowMap.autoUpdate = false
      renderer.shadowMap.needsUpdate = true
      canvas.addEventListener(
        'webglcontextlost',
        () => {
          lost = true
          ready = false
          stopFrames()
          onFail?.(new Error('Gramophone context lost'))
        },
        { signal },
      )
      canvas.addEventListener(
        'webglcontextrestored',
        () => {
          renderer.shadowMap.needsUpdate = true
          lost = false
          schedule()
        },
        { signal },
      )
      timer = setTimeout(() => fail(new Error('Gramophone load timed out')), 15000)
      const response = await fetch('/music/gramophone.glb', { signal })
      if (!response.ok) throw new Error('Gramophone HTTP ' + response.status)
      const bytes = await response.arrayBuffer()
      signal.throwIfAborted()
      const { scene } = await new GLTFLoader().parseAsync(bytes, '/music/')
      clearTimeout(timer)
      try {
        signal.throwIfAborted()
        player = stage(scene)
      } finally {
        if (!player) release(scene)
      }
      player.light(day)
      schedule()
    } catch (error) {
      fail(error)
    }
  }

  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) stopFrames()
      else if (player) schedule()
      else load()
    },
    { signal },
  )
  queueMicrotask(load)
  return { update, dispose }
}
