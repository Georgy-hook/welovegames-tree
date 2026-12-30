import { Group, Mesh, OrthographicCamera, Scene, WebGLRenderer } from 'three'
import { motionAllowed } from '../motion.js'
import { glassPicker } from '../paint/glassPicker.js'
import { webglOptions } from '../webglOptions.js'
import { decalFrame, printMaterial, projectPrint, surfaceMaterial } from './decal.js'
import { surfaceGeometry } from './surfaceGeometry.js'
import { loadDetail, localCopy, release } from './fittings.js'
import { glassTint, prepareGlassFinish } from './glassFinish.js'
import { createReflections } from './reflections.js'
import { firLights } from './firLights.js'
import { previewPrint, animatePrint } from './previewPrint.js'

// A single, resizable viewport for the whole editing session. Glass, UVs,
// shader, reflections and lighting match the ornament hanging on the tree.
export async function preparePreview(host, signal, onFailure) {
  const library = await loadDetail()
  if (signal.aborted || !library) return
  const canvas = host.querySelector(':scope > canvas')
  const context = canvas.getContext('webgl2', webglOptions)
  if (!context) return
  const renderer = new WebGLRenderer({ canvas, context, ...webglOptions })
  const scene = new Scene()
  const camera = new OrthographicCamera(-0.545, 0.545, 0.042, -1.048, 0.1, 10)
  camera.position.z = 4
  const lights = firLights(scene)
  const holder = new Group()
  const ink = new Group()
  holder.add(ink)
  scene.add(holder)

  const glassParts = []
  const finishes = []
  let pick,
    poseDirty = true,
    moved = false
  let yaw = 0,
    pitch = 0,
    surface = false,
    uploaded = false
  let disposed = false,
    frame,
    size,
    shape,
    printSize,
    glass,
    print,
    props,
    texture,
    source
  let visible = true,
    aspect = 1,
    pixels,
    stopAnimation,
    dirty = false
  const cap = navigator.deviceMemory <= 4 ? 832 : 1152
  const reflection = createReflections(schedule)
  const resize = new ResizeObserver(schedule)
  const visibility =
    globalThis.IntersectionObserver &&
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      schedule()
    })
  function clearShape() {
    for (const piece of ink.children) piece.geometry.dispose()
    ink.clear()
    glassParts.length = 0
    finishes.length = 0
    pick = null
    release(glass)
    glass = null
  }
  function failed() {
    dispose()
    if (!signal.aborted) onFailure?.()
  }
  function dispose() {
    if (disposed) return
    disposed = true
    stopAnimation?.()
    if (frame) cancelAnimationFrame(frame)
    resize.disconnect()
    visibility?.disconnect()
    document.removeEventListener('visibilitychange', schedule)
    canvas.removeEventListener('webglcontextlost', failed)
    host.dataset.render = 'art'
    clearShape()
    reflection.dispose()
    print?.map.dispose()
    print?.dispose()
    renderer.dispose()
    if (!context.isContextLost()) renderer.forceContextLoss()
  }
  function queue() {
    if (!disposed && !frame && visible && !document.hidden) frame = requestAnimationFrame(draw)
  }
  function schedule() {
    dirty = true
    if (!visible || document.hidden) pauseAnimation()
    queue()
  }
  function pauseAnimation() {
    stopAnimation?.()
    stopAnimation = null
  }
  function changeShape(name, ratio) {
    const template = library.getObjectByName('Orb_' + name)
    if (!template) throw Error('Missing ornament shape')
    clearShape()
    glass = localCopy(template)
    const classic = name === 'classic'
    glass.traverse((part) => {
      if (!part.isMesh) return
      glassParts.push(part)
      if (part.material.name.startsWith('Glass')) reflection.coat(part.material)
      else if (!classic || !part.material.name.startsWith('Gold')) return
      finishes.push(prepareGlassFinish(part, classic))
    })
    holder.add(glass)
    if (!print || surface !== !!props.surface) {
      print?.map.dispose()
      print?.dispose()
      surface = !!props.surface
      print = surface ? surfaceMaterial(null) : printMaterial(null)
      source = null
      uploaded = false
    }
    aspect = ratio
    const pieces = surface
      ? surfaceGeometry(template, name)
      : projectPrint(template, name, aspect, !!props.painted, props.source)
    for (const geometry of pieces) {
      const mesh = new Mesh(geometry, print)
      mesh.renderOrder = 2
      ink.add(mesh)
    }
    shape = name
    poseDirty = true
  }
  function draw() {
    frame = 0
    if (disposed || !visible || document.hidden || !props) return
    try {
      if (!dirty && !moved && uploaded) return
      if (dirty) {
        if (props.native) {
          pauseAnimation()
          host.dataset.render = 'art'
          return
        }
        const edge = Math.min(cap, Math.round(host.clientWidth * Math.max(2, devicePixelRatio)))
        if (!edge) {
          pauseAnimation()
          return
        }
        if (size !== edge) {
          size = edge
          renderer.setSize(size, size, false)
        }
        const ratio =
          !props.surface && texture?.naturalHeight ? texture.naturalWidth / texture.naturalHeight : 1
        const nextSize = props.surface ? 0 : decalFrame(props.shape, props.painted, props.source).size
        if (
          shape !== props.shape ||
          surface !== !!props.surface ||
          ratio !== aspect ||
          nextSize !== printSize
        ) {
          printSize = nextSize
          changeShape(props.shape, ratio)
        }
        // A finish can change while the model, camera and print stay put.
        const tint = glassTint(shape, props.key, props.finish)
        for (const apply of finishes) apply(tint)
        lights.set(props.day)
        reflection.select(props.day)
        // Keep the last complete upload while the next dab is decoding.
        // A cleared drawing immediately returns to unprinted glass.
        if (props.live) {
          source = texture
        } else if (!props.source) {
          pauseAnimation()
          source = null
        } else if (texture && source !== props.source && texture.complete && texture.naturalWidth) {
          pauseAnimation()
          source = props.source
          const previous = print.map.image
          // A CDN recovery can replace the temporary ornament with an
          // image of another size. Immutable storage cannot be resized.
          if (
            previous &&
            (previous.width !== texture.naturalWidth || previous.height !== texture.naturalHeight)
          ) {
            print.map.dispose()
            pixels = null
          }
          pixels = previewPrint(texture, pixels)
          print.map.image = pixels.canvas
          print.map.needsUpdate = true
          uploaded = true
        }
        if (!props.live && source?.includes('/animated/') && !props.reduced && motionAllowed()) {
          stopAnimation ??= animatePrint(source, pixels, () => {
            print.map.needsUpdate = true
            uploaded = false
            queue()
          })
        } else pauseAnimation()
        ink.visible = !!source
        dirty = false
      }
      // A stroke, camera turn or animated emote changes neither the DOM
      // size nor the environment. Avoid a forced layout during pointer input
      // and only upload an animated image at its original preview cadence.
      if (props.live && !uploaded) {
        print.map.image = texture
        print.map.needsUpdate = true
      }
      uploaded = true
      if (poseDirty) pose()
      renderer.render(scene, camera)
      moved = false
      if (host.dataset.render !== '3d') host.dataset.render = '3d'
    } catch {
      failed()
    }
  }
  function pose() {
    // At rest use the centre branch's tilt. While inspecting the far side
    // pivot about the glass, not its hook, so the brush target stays put.
    poseDirty = false
    const angle = -0.115 + pitch
    holder.rotation.set(angle, yaw, 0, 'ZXY')
    holder.position.set(0, 0.59 * (Math.cos(angle) - Math.cos(-0.115)), 0.59 * Math.sin(angle))
    holder.updateMatrixWorld(true)
    camera.updateMatrixWorld()
  }
  canvas.addEventListener('webglcontextlost', failed)
  document.addEventListener('visibilitychange', schedule)
  visibility?.observe(host)
  resize.observe(host)
  return {
    get geometry() {
      return ink.children.map((piece) => piece.geometry)
    },
    get span() {
      return (camera.right - camera.left) / camera.zoom
    },
    get angle() {
      return { yaw, pitch }
    },
    turn(x, y) {
      if (disposed || !props) return
      const nextYaw = x % (2 * Math.PI)
      const nextPitch = Math.max(-Math.PI / 2 + 0.115, Math.min(Math.PI / 2 + 0.115, y))
      if (nextYaw === yaw && nextPitch === pitch) return
      yaw = nextYaw
      pitch = nextPitch
      moved = poseDirty = true
      const horizontal = Math.round((yaw * 180) / Math.PI) % 360
      const vertical = Math.round((pitch * 180) / Math.PI)
      if (host.dataset.yaw !== String(horizontal)) {
        host.dataset.yaw = String(horizontal)
        props.onYaw?.((horizontal + 360) % 360)
      }
      if (host.dataset.pitch !== String(vertical)) host.dataset.pitch = String(vertical)
      queue()
    },
    hit(x, y) {
      if (!surface || disposed || shape !== props.shape || x < 0 || y < 0 || x > 1 || y > 1) return
      // Test the nearest surface, including the fittings. When looking
      // down through the loop no ink should land behind the metal cap.
      if (poseDirty) pose()
      pick ??= glassPicker(glassParts, holder, camera)
      return pick(x, y)
    },
    refresh(now) {
      if (disposed) return
      uploaded = false
      // Pointer moves are already coalesced in an animation frame. Render
      // in that same frame instead of showing the brush one frame late.
      if (now == null) return queue()
      if (frame) cancelAnimationFrame(frame)
      draw()
    },
    update(next, image) {
      if (disposed) return
      props = next
      texture = image
      schedule()
    },
    dispose,
  }
}
