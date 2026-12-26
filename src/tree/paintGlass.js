import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  Scene,
  Raycaster,
  WebGLRenderer,
} from 'three'
import { motionAllowed } from '../motion.js'
import { webglOptions } from '../webglOptions.js'
import { printMaterial, projectPrint, surfaceMaterial } from './decal.js'
import { surfaceGeometry } from './surfaceGeometry.js'
import { loadDetail, localCopy, release } from './fittings.js'
import { createReflections } from './reflections.js'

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
  const sun = new DirectionalLight(0xffe6cb, 3.2)
  sun.position.set(-5, 6, 4)
  const rim = new DirectionalLight(0xccdbff, 3.3)
  rim.position.set(1, 2, -3)
  const holder = new Group()
  const ink = new Group()
  holder.add(ink)
  scene.add(holder, sun, rim, new HemisphereLight(0xe4f8ff, 0xd7b5ee, 1.58))

  const glassParts = []
  const hits = []
  const ray = new Raycaster()
  let yaw = 0,
    pitch = 0,
    surface = false,
    uploaded = false
  let disposed = false,
    frame,
    last = 0,
    size,
    shape,
    glass,
    print,
    props,
    texture,
    source
  let visible = true,
    aspect = 1,
    animated = false,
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
  function schedule() {
    dirty = true
    if (!disposed && !frame && visible && !document.hidden) frame = requestAnimationFrame(draw)
  }
  function changeShape(name, ratio) {
    const template = library.getObjectByName('Orb_' + name)
    if (!template) throw Error('Missing ornament shape')
    clearShape()
    glass = localCopy(template)
    glass.traverse((part) => {
      if (part.isMesh) glassParts.push(part)
      if (part.material?.name?.startsWith('Glass')) {
        if (name === 'classic' && (props.key === 'toy1' || props.key === 'toy2')) {
          part.material.color.multiply(new Color(props.key === 'toy1' ? 0xff2354 : 0x349dff))
        }
        reflection.coat(part.material)
      }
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
      : projectPrint(template, name, aspect, !!props.painted)
    for (const geometry of pieces) {
      const mesh = new Mesh(geometry, print)
      mesh.renderOrder = 2
      ink.add(mesh)
    }
    shape = name
  }
  function draw(now) {
    frame = 0
    if (disposed || !visible || document.hidden || !props) return
    try {
      // A static ornament costs no frames between input events. Only a
      // visible animated emote needs periodic texture uploads.
      if (dirty)
        animated = !!texture && props.source?.includes('/animated/') && !props.reduced && motionAllowed()
      if (animated) frame = requestAnimationFrame(draw)
      if (!dirty && animated && now - last < 1000 / 20 - 1) return
      if (dirty) {
        const edge = Math.min(cap, Math.round(host.clientWidth * Math.max(2, devicePixelRatio)))
        if (!edge) {
          cancelAnimationFrame(frame)
          frame = 0
          return
        }
        if (size !== edge) {
          size = edge
          renderer.setSize(size, size, false)
        }
        const ratio =
          !props.surface && texture?.naturalHeight ? texture.naturalWidth / texture.naturalHeight : 1
        if (shape !== props.shape || surface !== !!props.surface || ratio !== aspect)
          changeShape(props.shape, ratio)
        reflection.select(props.day)
        // Keep the last complete upload while the next dab is decoding.
        // A cleared drawing immediately returns to unprinted glass.
        if (props.live) {
          source = texture
          if (!uploaded) {
            print.map.image = texture
            print.map.needsUpdate = true
            uploaded = true
          }
        } else if (!props.source) {
          source = null
          print.map.image = null
        } else if (texture && source !== props.source && texture.complete && texture.naturalWidth) {
          source = props.source
          print.map.image = texture
          print.map.needsUpdate = true
        }
        ink.visible = !!source
        dirty = false
      }
      if (animated && source) print.map.needsUpdate = true
      pose()
      renderer.render(scene, camera)
      if (host.dataset.render !== '3d') host.dataset.render = '3d'
      last = now
    } catch {
      failed()
    }
  }
  function pose() {
    // At rest use the centre branch's tilt. While inspecting the far side
    // pivot about the glass, not its hook, so the brush target stays put.
    const angle = -0.115 + pitch
    holder.rotation.set(angle, yaw, 0, 'ZXY')
    holder.position.set(0, 0.59 * (Math.cos(angle) - Math.cos(-0.115)), 0.59 * Math.sin(angle))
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
      yaw = x % (2 * Math.PI)
      pitch = Math.max(-Math.PI / 2 + 0.115, Math.min(Math.PI / 2 + 0.115, y))
      pose()
      const horizontal = Math.round((yaw * 180) / Math.PI) % 360
      const vertical = Math.round((pitch * 180) / Math.PI)
      host.dataset.yaw = String(horizontal)
      host.dataset.pitch = String(vertical)
      props.onYaw?.((horizontal + 360) % 360)
      schedule()
    },
    hit(x, y) {
      if (!surface || disposed || shape !== props.shape || x < 0 || y < 0 || x > 1 || y > 1) return
      // Test the nearest surface, including the fittings. When looking
      // down through the loop no ink should land behind the metal cap.
      holder.updateMatrixWorld(true)
      camera.updateMatrixWorld()
      ray.setFromCamera({ x: x * 2 - 1, y: 1 - y * 2 }, camera)
      hits.length = 0
      const first = ray.intersectObjects(glassParts, false, hits)[0]
      if (first?.object.material.name.startsWith('Glass')) return holder.worldToLocal(first.point)
    },
    refresh(now) {
      if (disposed) return
      uploaded = false
      // Pointer moves are already coalesced in an animation frame. Render
      // in that same frame instead of showing the brush one frame late.
      if (now == null) return schedule()
      dirty = true
      if (frame) cancelAnimationFrame(frame)
      draw(now)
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
