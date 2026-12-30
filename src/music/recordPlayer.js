import { webglOptions } from '../webglOptions.js'
import * as THREE from 'three'
import { loadModel } from '../packedModel.js'
import { airPath, stormDensity } from '../valley/air.js'
import { fieldLight } from '../fieldLight.js'
import { createReflections } from '../tree/reflections.js'
import { createPickup, createRecordMotor } from './recordMotor.js'
import { instrumentSnow } from './instrumentSnow.js'

// Additional space to the left and below the original cabinet square.
// Panning and zooming move this apron with the feet, never the button.
const tilt = 0.415
// The longest cast is shortly after 16:00. Leave room for its soft rim.
const margin = { left: 0.325, bottom: 0.15 }
const spanX = 1 + margin.left
const spanY = 1 + margin.bottom

// Fit the actual projected silhouette. The heavy bell extends past one
// edge of the cabinet, so centering on the platter would clip its rim.
function frame(model) {
  const view = new THREE.Group()
  view.add(model)
  view.rotation.set(tilt, 0.19, 0)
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
  return { view, camera, side }
}

export function recordStage(model, reflections) {
  const record = model.getObjectByName('Record')
  // Older cached GLBs have only the platter and horn anchors.
  const arm = model.getObjectByName('Tonearm')
  const crank = model.getObjectByName('Crank')
  const mouth = model.getObjectByName('HornMouth')
  if (!record || !mouth) throw new Error('Missing gramophone anchors')
  const { view, camera, side } = frame(model)
  const point = mouth.getWorldPosition(new THREE.Vector3()).project(camera)
  if (!(Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1)) throw new Error('Invalid horn position')
  const horn = { x: 50 + 50 * point.x, y: 50 - 50 * point.y }
  camera.setViewOffset(1, 1, -margin.left, 0, spanX, spanY)
  const scene = new THREE.Scene()
  // The cabinet is in the middle distance. Use a little of the same
  // coloured air as the village, leaving the foreground brass bright.
  scene.fog = new THREE.Fog(0xadc4ff, 0, side * 12)
  const sky = new THREE.HemisphereLight()
  // The snow is a matte receiver for the same shadow map as the cabinet.
  // Let the panorama show through everywhere except under the silhouette.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(1.34 * side, 1.15 * side),
    new THREE.ShadowMaterial({ depthWrite: false, fog: false }),
  )
  const up = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt))
  const towards = new THREE.Vector3(0, -Math.sin(tilt), Math.cos(tilt))
  sky.position.copy(up)
  floor.receiveShadow = true
  floor.rotation.x = tilt - Math.PI / 2
  floor.position.copy(towards).multiplyScalar(0.15 * side)
  floor.position.x = camera.position.x - (margin.left * side) / 2
  const key = new THREE.DirectionalLight()
  key.target.position.copy(up).multiplyScalar(1.5)
  key.castShadow = true
  key.shadow.intensity = 0.75
  key.shadow.radius = 3.75
  key.shadow.mapSize.set(256, 256)
  key.shadow.normalBias = 0.013
  key.shadow.bias = -0.0007
  Object.assign(key.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 3, far: 15 })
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
        material.metalness = 0.56
        material.roughness = 0.32
        reflections.coat(material, 0.23)
        break
      case 'Gilded brass':
        // The underside of each foot is below the uncompressed snow.
        // Cut along the cabinet's tilted floor, including the rear feet.
        // Keep the receiver at the compacted floor for a grounded shadow.
        material.clippingPlanes = [new THREE.Plane(up, (-0.018 * side) / up.y)]
        material.roughness = 0.3
        reflections.coat(material, 0.31)
        break
      case 'Honey brass':
      case 'Ink-blue vinyl':
        reflections.coat(material, 0.3)
        break
      case 'Carmine lacquer':
        material.roughness = 0.39
        break
      case 'Fresh snowfall':
        // The GLB includes two fixed snow piles above the front feet.
        // The live bank replaces those. Keep the snow on the upper trim.
        material.clippingPlanes = [new THREE.Plane(up, -0.5)]
        material.clipShadows = true
        snow = material
        break
      case 'Sapphire flash':
      case 'Silver glint':
        material.emissive.copy(material.color).multiplyScalar(0.35)
        break
    }
  })
  const cover = instrumentSnow(model, up, snow?.color)
  const edge = new THREE.DirectionalLight()
  const lantern = new THREE.PointLight()
  const daySnow = new THREE.Color(0xe1ecfc)
  const dayFog = new THREE.Color(0xc9dfff)
  const twilight = new THREE.Color(0xffc7ba)
  scene.add(view, floor, sky, key, key.target, edge, lantern)
  function light(day, nearby, path = 1) {
    const source = fieldLight(day)
    const { daylight = day ? 1 : 0, dusk = 0, keyScale = 1 } = source
    // The Blender rig is tilted towards the viewer. Reconstruct the
    // world-space key so a vertical rod still casts exactly the same
    // screen-space shadow as a rod in the rest of the clearing.
    const height = up.y
    key.position.copy(up).addScaledVector(towards, (-source.castY * height) / up.z)
    key.position.x = -source.castX * height
    key.position.setLength(9).add(key.target.position)
    floor.material.color.set(source.shade)
    const mist = stormDensity(source.haze) * path
    floor.material.opacity = (source.opacity / key.shadow.intensity) * (1 - mist)
    if (snow)
      snow.color
        .setHex(0xd4e1ff)
        .lerp(daySnow, daylight)
        .lerp(twilight, dusk * 0.22)
    // One cabinet width separates the front of the horn from the lens.
    // The rear plinth disappears a little sooner in the valley's mist.
    // Centre the smoothstep ramp on the cabinet. A wide local ramp keeps
    // both ends of the horn in the same bank of mist.
    scene.fog.near = -side * 1.8 * mist
    scene.fog.far = side * (12 / (1 + 4.65 * mist))
    scene.fog.color
      .setHex(0x849de8)
      .lerp(dayFog, daylight)
      .lerp(twilight, dusk * 0.64)
    if (mist && source.air != null) scene.fog.color.setHex(source.air)
    sky.color.setHex(source.sky)
    sky.groundColor.setHex(source.bounce)
    edge.position.fromArray(source.key)
    edge.color.setHex(source.keyColor)
    lantern.position.fromArray(source.fill)
    // Let the window light fall off across the fluted brass. Keep it
    // high enough to leave the red face of the cabinet in half-light.
    lantern.position.multiplyScalar(3.6).addScaledVector(up, 2.45)
    lantern.color.setHex(source.fillColor)
    key.color.setHex(source.keyColor)
    key.intensity = (2.4 + 0.12 * daylight) * keyScale
    key.shadow.radius = 3.75 + 2.25 * (1 - keyScale)
    sky.intensity = 0.79 + 0.13 * daylight + 0.4 * (1 - keyScale)
    edge.intensity = (1.63 - 0.41 * daylight) * keyScale
    lantern.intensity = 47 + 10 * daylight
    if (!day && nearby) {
      // The horn can sit either side of the street lamp. Reuse the
      // existing fill light and move its reflection across the brass.
      const { r, g, b, side } = nearby
      const energy = Math.max(r, g, b)
      if (!(energy > 0)) return
      const reach = Math.min(1, energy * 1.85)
      lantern.position.x += (4.4 * side - lantern.position.x) * reach
      lantern.position.z += 0.85 * energy
      lantern.color.lerp(new THREE.Color(r / energy, g / energy, b / energy), reach * 0.8)
      lantern.intensity += 17 * energy
    }
  }
  return { scene, camera, record, horn, light, arm, crank, cover }
}

function release(model, closeImages = true) {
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
    if (closeImages) resource.image?.close?.()
  }
}

export function mountPlayer(canvas, { onHorn, onFail, onReady }) {
  const controller = new AbortController()
  const { signal } = controller
  let renderer, player, reflections, raf, nextFrame, timer, observer
  let pixels = 0
  let loading = false
  let ready = false
  let lost = false
  let playing = false
  let reduced = false
  let day = false
  let path = 1
  let accumulation = 0
  let spill, appliedSpill, appliedLight, appliedPath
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
    reflections?.dispose()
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

  function cover(level) {
    if (level === accumulation || signal.aborted) return
    accumulation = level
    schedule()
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
      const width = Math.round(pixels * spanX)
      const height = Math.round(pixels * spanY)
      if (pixels && (width !== canvas.width || height !== canvas.height))
        renderer.setSize(width, height, false)
      // Coalesce the sky, lamp and theme signals with the next platter frame.
      // Only a new ray direction changes the geometry of the shadow.
      const source = fieldLight(day)
      if (appliedLight !== source || appliedSpill !== spill || appliedPath !== path) {
        if (appliedLight?.castX !== source.castX || appliedLight?.castY !== source.castY)
          renderer.shadowMap.needsUpdate = true
        player.light(day, spill, path)
        appliedPath = path
        appliedLight = source
        appliedSpill = spill
      }
      reflections.select(day)
      player.cover(accumulation)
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
      renderer.localClippingEnabled = true
      // A CSS camera transform never triggers ResizeObserver. Cross only
      // two resolution thresholds, with hysteresis to avoid reallocating
      // on every pinch or wheel event. Panning reuses the rendered image.
      const field = canvas.closest('.game')
      // Only resample when the light rig or the map changes. A paused
      // turntable needs no render loop to stay in the pool of the lamp.
      function relight() {
        const horn = field?.fieldCamera?.horn
        const next = horn && field.nightLight?.(horn.x, horn.y + horn.size * 0.431, horn.size)
        if (!next && !spill) return
        if (
          next &&
          spill &&
          ['r', 'g', 'b', 'side'].every((key) => Math.abs(next[key] - spill[key]) < 0.005)
        )
          return
        spill = next
        if (!day) schedule()
      }
      relight()
      field?.addEventListener('night-lights', relight, { signal })
      window.addEventListener(
        'valley-light',
        () => {
          const light = fieldLight(day)
          if (
            !appliedLight ||
            appliedLight.castX !== light.castX ||
            appliedLight.castY !== light.castY ||
            appliedLight.keyScale !== light.keyScale ||
            appliedLight.haze !== light.haze ||
            appliedLight.air !== light.air ||
            appliedLight.sky !== light.sky
          )
            schedule()
        },
        { signal },
      )
      const body = canvas.closest('.gramophone-body')
      canvas.style.width = spanX * 100 + '%'
      canvas.style.height = spanY * 100 + '%'
      canvas.style.left = -margin.left * 100 + '%'
      let level = 1
      function fit() {
        const camera = field?.fieldCamera
        const scale = camera?.scale ?? 1
        if (scale > 2.25) level = 4
        else if (scale < 1.08) level = 1
        else if ((level === 1 && scale > 1.2) || (level === 4 && scale < 2)) level = 2
        const horn = camera?.horn
        if (horn) {
          const next = airPath(horn.y + horn.size * 0.423, horn.mapHeight)
          if (path !== next) {
            path = next
            schedule()
          }
        }
        const width = camera?.horn?.size ?? body?.clientWidth ?? canvas.clientWidth / spanX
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
          // Remove the old renderer's disposal listeners while the
          // context is still lost. Three reuploads the same geometry,
          // materials and panorama on the first frame after restore.
          reflections?.contextLost()
          release(player?.scene, false)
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
        reflections = createReflections(schedule)
        player = recordStage(scene, reflections)
      } finally {
        if (!player) release(scene)
      }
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
  return { update, cover, dispose }
}
