import {
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  OrthographicCamera,
  Scene,
  WebGLRenderer,
} from 'three'
import { motionAllowed } from '../motion.js'
import { webglOptions } from '../webglOptions.js'
import { printMaterial, projectPrint } from './decal.js'
import { loadBaubles, localCopy, release } from './fittings.js'
import { createReflections } from './reflections.js'

// A single, resizable viewport for the whole editing session. Glass, UVs,
// shader, reflections and lighting match the ornament hanging on the tree.
export async function preparePreview(host, signal) {
  const library = await loadBaubles()
  if (signal.aborted || !library) return
  const canvas = host.querySelector('canvas')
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
    motion = false,
    dirty = false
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
    release(glass)
    glass = null
  }
  function dispose() {
    if (disposed) return
    disposed = true
    if (frame) cancelAnimationFrame(frame)
    resize.disconnect()
    visibility?.disconnect()
    document.removeEventListener('visibilitychange', schedule)
    canvas.removeEventListener('webglcontextlost', dispose)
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
  function changeShape(name) {
    const template = library.getObjectByName('Orb_' + name)
    if (!template) throw Error('Missing ornament shape')
    clearShape()
    glass = localCopy(template)
    glass.traverse((part) => {
      if (part.material?.name?.startsWith('Glass')) reflection.coat(part.material)
    })
    holder.add(glass)
    print ??= printMaterial(null)
    for (const geometry of projectPrint(template, name, 1, true)) {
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
      if (dirty) motion = !props.reduced && motionAllowed()
      if (motion) frame = requestAnimationFrame(draw)
      if (!dirty && motion && now - last < 1000 / 30 - 1) return
      if (dirty) {
        const edge = Math.min(640, Math.round(host.clientWidth * Math.max(1.5, devicePixelRatio)))
        if (!edge) {
          cancelAnimationFrame(frame)
          frame = 0
          return
        }
        if (size !== edge) {
          size = edge
          renderer.setSize(size, size, false)
        }
        if (shape !== props.shape) changeShape(props.shape)
        reflection.select(props.day)
        // Keep the last complete upload while the next dab is decoding.
        // A cleared drawing immediately returns to unprinted glass.
        if (!props.source) {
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
      const phase = motion ? now * 0.001 : 0
      holder.rotation.set(
        -0.115 + 0.028 * Math.sin(phase * 1.35),
        0.195 * Math.sin(phase * 0.94),
        0.045 * Math.sin(phase * 1.8),
        'ZXY',
      )
      renderer.render(scene, camera)
      if (host.dataset.render !== '3d') host.dataset.render = '3d'
      last = now
    } catch {
      dispose()
    }
  }
  canvas.addEventListener('webglcontextlost', dispose)
  document.addEventListener('visibilitychange', schedule)
  visibility?.observe(host)
  resize.observe(host)
  return {
    update(next, image) {
      if (disposed) return
      props = next
      texture = image
      schedule()
    },
    dispose,
  }
}
