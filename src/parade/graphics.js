import { BufferGeometry, Vector4 } from 'three'

// Two steps at most per appearance. A slight change in perspective or
// zoom should not allocate a new framebuffer for every animation frame.
export function actorPixels(current, projected, dpr) {
  const requested = projected * Math.min(2, Math.max(1, dpr))
  if (requested <= current * 1.08) return current
  return Math.max(current, requested <= 512 ? 512 : 768)
}

export function yieldToGame() {
  // Use ordinary priority. A chain of boosted scheduler.yield continuations
  // can still run through several animation frames on a busy phone.
  return globalThis.scheduler?.postTask?.(() => {}) ?? new Promise((resume) => setTimeout(resume, 0))
}

function checkDriver(renderer, signal) {
  signal.throwIfAborted()
  if (renderer.getContext().isContextLost()) throw new Error('Lost parade context')
}

function collectPrograms(renderer, materials, programs) {
  for (const material of materials) {
    const program = renderer.properties.get(material).currentProgram
    if (program) programs.add(program)
  }
}

// Three's compileAsync polls on a timer that cannot be cancelled. Track only
// the programs used by this act and release the timer even if the driver stalls.
export function compileActor(renderer, scene, camera, signal) {
  signal.throwIfAborted()
  const materials = renderer.compile(scene, camera)
  if (!renderer.extensions.has('KHR_parallel_shader_compile')) return
  const programs = new Set()
  collectPrograms(renderer, materials, programs)
  return waitForPrograms(renderer, programs, signal)
}

function waitForPrograms(renderer, programs, signal) {
  const pending = new Set(programs)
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
        checkDriver(renderer, signal)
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

// Compiling programs alone leaves the skin and morph buffers to be uploaded
// on the first visible frame. Submit a few parts at a time with an empty
// scissor. Keep the actual camera, lights, materials and target colour space.
function uploadParts(renderer, scene, camera, parts, start, end) {
  const area = renderer.getScissor(new Vector4())
  const test = renderer.getScissorTest()
  try {
    for (let i = 0; i < parts.length; ++i) {
      const { mesh } = parts[i]
      if (i < start || i >= end) mesh.layers.mask = 0
      else mesh.frustumCulled = false
    }
    renderer.setScissor(0, 0, 0, 0)
    renderer.setScissorTest(true)
    renderer.render(scene, camera)
  } finally {
    for (const { mesh, mask, culled } of parts) {
      mesh.layers.mask = mask
      mesh.frustumCulled = culled
    }
    renderer.setScissor(area)
    renderer.setScissorTest(test)
  }
}

// Only the first flight on a canvas needs this work. Let the browser paint
// snow and respond to taps between the costly PBR and facial animation jobs.
export async function prepareRider(renderer, scene, camera, signal) {
  checkDriver(renderer, signal)
  const parts = []
  scene.traverseVisible((mesh) => {
    if (mesh.isMesh && mesh.layers.test(camera.layers))
      parts.push({ mesh, mask: mesh.layers.mask, culled: mesh.frustumCulled })
  })
  let start
  async function pause() {
    await yieldToGame()
    checkDriver(renderer, signal)
    start = performance.now()
  }
  await pause()
  const programs = new Set()
  for (const { mesh } of parts) {
    checkDriver(renderer, signal)
    collectPrograms(renderer, renderer.compile(mesh, camera, scene), programs)
    if (performance.now() - start > 5) await pause()
  }
  if (renderer.extensions.has('KHR_parallel_shader_compile'))
    await waitForPrograms(renderer, programs, signal)
  for (const program of programs) {
    checkDriver(renderer, signal)
    program.getUniforms?.()
    if (performance.now() - start > 5) await pause()
  }
  await pause()
  const batch = 8
  for (let i = 0; i < parts.length; i += batch) {
    checkDriver(renderer, signal)
    uploadParts(renderer, scene, camera, parts, i, i + batch)
    if (performance.now() - start > 5) await pause()
  }
  checkDriver(renderer, signal)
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
  const stage = {
    renderer,
    warm: false,
    bind(scene) {
      scene.traverse((node) => {
        if (!node.isMesh) return
        node.geometry = local(node.geometry)
        node.material = Array.isArray(node.material) ? node.material.map(local) : local(node.material)
      })
    },
    close() {
      renderer.domElement?.removeEventListener('webglcontextrestored', restored)
      this.dispose?.()
      for (const resource of resources.values()) resource.dispose()
      resources.clear()
      renderer.dispose()
      if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
    },
  }
  // A phone can discard the graphics context while the tab is backgrounded.
  // Three rebuilds the renderer, but its previous vertex uploads are gone.
  function restored() {
    stage.warm = false
  }
  renderer.domElement?.addEventListener('webglcontextrestored', restored)
  return stage
}
