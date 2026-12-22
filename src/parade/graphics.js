import { BufferGeometry } from 'three'

// Three's compileAsync polls on a timer that cannot be cancelled. Track only
// the programs used by this act and release the timer even if the driver stalls.
export function compileActor(renderer, scene, camera, signal) {
  signal.throwIfAborted()
  const materials = renderer.compile(scene, camera)
  if (!renderer.extensions.has('KHR_parallel_shader_compile')) return
  const pending = new Set()
  for (const material of materials) {
    const program = renderer.properties.get(material).currentProgram
    if (program) pending.add(program)
  }
  return new Promise((resolve, reject) => {
    let timer
    function finish(error) {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (error) reject(error)
      else resolve()
    }
    function abort() {
      finish(signal.reason)
    }
    function poll() {
      try {
        signal.throwIfAborted()
        if (renderer.getContext().isContextLost()) throw new Error('Lost parade context')
        for (const program of pending) if (program.isReady()) pending.delete(program)
        if (pending.size) timer = setTimeout(poll, 10)
        else finish()
      } catch (error) {
        finish(error)
      }
    }
    signal.addEventListener('abort', abort, { once: true })
    poll()
  })
}

// GPU disposal listeners belong to one canvas. Keep them off the shared
// templates while sharing the large, immutable vertex and morph buffers.
function geometryView(source) {
  const geometry = new BufferGeometry()
  geometry.index = source.index
  geometry.attributes = source.attributes
  geometry.morphAttributes = source.morphAttributes
  geometry.morphTargetsRelative = source.morphTargetsRelative
  geometry.groups = source.groups
  geometry.drawRange = source.drawRange
  geometry.boundingBox = source.boundingBox
  geometry.boundingSphere = source.boundingSphere
  return geometry
}

export function graphicsStages(createRenderer) {
  const stages = new WeakMap()
  return {
    get(canvas) {
      if (!stages.has(canvas)) stages.set(canvas, graphicsStage(createRenderer(canvas)))
      return stages.get(canvas)
    },
    release(canvas, invalidate) {
      // React runs layout cleanup before detaching the canvas. A StrictMode
      // remount or a preference change keeps the same connected canvas.
      queueMicrotask(() => {
        if (canvas.isConnected) return
        invalidate()
        const stage = stages.get(canvas)
        stages.delete(canvas)
        stage?.close()
      })
    },
  }
}

function graphicsStage(renderer) {
  const resources = new Map()
  function local(source) {
    if (!resources.has(source))
      resources.set(source, source.isBufferGeometry ? geometryView(source) : source.clone())
    return resources.get(source)
  }
  return {
    renderer,
    bind(scene) {
      scene.traverse((node) => {
        if (!node.isMesh) return
        node.geometry = local(node.geometry)
        node.material = Array.isArray(node.material) ? node.material.map(local) : local(node.material)
      })
    },
    close() {
      this.dispose?.()
      for (const resource of resources.values()) resource.dispose()
      resources.clear()
      renderer.dispose()
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
    },
  }
}
