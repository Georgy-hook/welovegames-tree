import { webglOptions } from '../webglOptions.js'
import * as THREE from 'three'
import { loadModel } from '../packedModel.js'
import { createPickup, createRecordMotor } from './recordMotor.js'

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
  // Older cached GLBs have only the platter and horn anchors.
  const arm = model.getObjectByName('Tonearm')
  const crank = model.getObjectByName('Crank')
  const mouth = model.getObjectByName('HornMouth')
  if (!record || !mouth) throw new Error('Missing gramophone anchors')
  const { view, camera } = frame(model)
  const point = mouth.getWorldPosition(new THREE.Vector3()).project(camera)
  if (!(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1)) throw new Error('Invalid horn position')
  const horn = { x: 50 + 50 * point.x, y: 50 - 50 * point.y }
  const scene = new THREE.Scene()
  // The cabinet is in the middle distance. Use a little of the same
  // coloured air as the village, leaving the foreground brass bright.
  scene.fog = new THREE.Fog(0xadc4ff, 0, camera.right * 16)
  const sky = new THREE.HemisphereLight(0xe4f6ff, 0x9e99c9)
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
  // Keep the GLB's fixed local transforms from frame().
  let snow
  model.traverse((node) => {
    if (node !== record && node !== arm && node !== crank) node.matrixAutoUpdate = false
    if (!node.isMesh) return
    node.castShadow = node.receiveShadow = true
    const material = node.material
    switch (material.name) {
      case 'Bell • sunburst':
        material.metalness = 0.58
        material.roughness = 0.34
        break
      case 'Gilded brass':
        material.roughness = 0.3
        break
      case 'Carmine lacquer':
        material.roughness = 0.39
        break
      case 'Fresh snowfall':
        snow = material
        break
      case 'Sapphire flash':
      case 'Silver glint':
        material.emissive.copy(material.color).multiplyScalar(0.35)
        break
    }
  })
  const edge = new THREE.DirectionalLight(0xbde4ff)
  edge.position.set(1.35, 4, -4)
  const lantern = new THREE.DirectionalLight(0xffba70)
  lantern.position.set(5, 1, 3)
  scene.add(view, sky, key, key.target, edge, lantern)
  function light(day) {
    if (snow) snow.color.setHex(day ? 0xe1ecfc : 0xd4e1ff)
    scene.fog.color.setHex(day ? 0xc9dfff : 0x849de8)
    sky.color.setHex(day ? 0xe4f6ff : 0x9dbfff)
    sky.groundColor.setHex(day ? 0xacbdde : 0x8097eb)
    edge.color.setHex(day ? 0xbde4ff : 0x85baff)
    key.color.setHex(day ? 0xfff0d7 : 0xffddaa)
    key.intensity = day ? 3.08 : 2.16
    sky.intensity = day ? 1.34 : 1.24
    edge.intensity = day ? 1.78 : 2.23
    lantern.intensity = day ? 0.53 : 0.8
  }
  return { scene, camera, record, horn, light, arm, crank }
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
  let renderer, player, raf, nextFrame, timer, observer
  let pixels = 0
  let loading = false
  let ready = false
  let lost = false
  let playing = false
  let reduced = false
  let day = false
  const motor = createRecordMotor()
  const pickup = createPickup()
  let audioRef, song

  function stopFrames() {
    cancelAnimationFrame(raf)
    raf = nextFrame = undefined
    motor.reset()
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
    // Carry fractional frame time forward on 75/144 Hz displays. Drop
    // missed frames after a stall without trying to render a burst.
    if (nextFrame != null && now + 1 < nextFrame) return schedule()
    const interval = 1000 / 30
    nextFrame = Math.max(nextFrame ?? now, now - interval / 2) + interval
    motor.setPlaying(playing && !reduced, now)
    const angle = motor.step(now)
    if (angle) player.record.rotateY(-angle)
    const pose = pickup.step(now, playing, reduced, audioRef?.current, song)
    if (player.arm && player.crank) {
      player.arm.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
      player.crank.rotation.x = pose.crank
      if (pose.shadow) renderer.shadowMap.needsUpdate = true
    }
    try {
      // Changing the backing store clears it. Resize and paint together,
      // including when the platter is idle or a context has just returned.
      if (pixels && (pixels !== canvas.width || pixels !== canvas.height))
        renderer.setSize(pixels, pixels, false)
      renderer.render(player.scene, player.camera)
      if (!ready && !renderer.getContext().isContextLost()) {
        ready = true
        onHorn?.(player.horn)
        if (!signal.aborted) onReady?.()
      }
    } catch (error) {
      return fail(error)
    }
    if (motor.moving || pose.moving) schedule()
    else nextFrame = undefined
  }

  function update(next) {
    if (signal.aborted) return
    const changed = day !== (next.day ?? day)
    const changePose = playing !== (next.playing ?? playing) || reduced !== (next.reduced ?? reduced)
    day = next.day ?? day
    playing = next.playing ?? playing
    reduced = next.reduced ?? reduced
    audioRef = next.audioRef
    song = next.song
    if (changed) player?.light(day)
    if (reduced) motor.reset()
    else if (ready && !document.hidden) motor.setPlaying(playing, performance.now())
    if (changed || changePose || (playing && !reduced)) schedule()
  }

  async function load() {
    if (loading || document.hidden || signal.aborted) return
    loading = true
    try {
      if (!window.WebGL2RenderingContext) throw new Error('WebGL2 unavailable')
      const context = canvas.getContext('webgl2', webglOptions)
      if (!context || context.isContextLost()) throw new Error('WebGL2 unavailable')
      renderer = new THREE.WebGLRenderer({ canvas, context, ...webglOptions })
      // A CSS camera transform never triggers ResizeObserver. Cross only
      // two resolution thresholds, with hysteresis to avoid reallocating
      // on every pinch or wheel event. Panning reuses the rendered image.
      const field = canvas.closest('.game')
      let level = 1
      function fit() {
        const camera = field?.fieldCamera
        const scale = camera?.scale ?? 1
        if (scale > 2.25) level = 4
        else if (scale < 1.08) level = 1
        else if ((level === 1 && scale > 1.2) || (level === 4 && scale < 2)) level = 2
        const width = camera?.horn?.size ?? canvas.clientWidth
        const target = Math.min(384, Math.round(width * Math.max(2, window.devicePixelRatio) * level))
        if (target <= 0 || target === pixels) return
        pixels = target
        schedule()
      }
      fit()
      field?.addEventListener('field-camera', fit, { signal })
      observer = new ResizeObserver(fit)
      observer.observe(canvas)
      // The round platter can reuse its shadow between movements of the pickup.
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
      const { scene } = await loadModel('/music/gramophone', signal, undefined, { revision: 2 })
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
