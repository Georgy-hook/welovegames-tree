// The wood and needles are separate draws. A live WebGL context and even a
// correct picking texture don't guarantee that the screen draw wrote a pixel.
// Bracket only the foliage in the main camera, never the light's shadow pass.
export function needlePass(gl, mesh, camera) {
  let query,
    drawing = false
  mesh.onBeforeRender = (_, __, view) => {
    if (view !== camera || !query) return
    gl.beginQuery(gl.ANY_SAMPLES_PASSED, query)
    drawing = true
  }
  mesh.onAfterRender = (_, __, view) => {
    if (view === camera && drawing) {
      gl.endQuery(gl.ANY_SAMPLES_PASSED)
      drawing = false
    }
  }

  return function measure(draw) {
    query = gl.createQuery()
    try {
      draw()
      return query
    } catch (error) {
      if (drawing) gl.endQuery(gl.ANY_SAMPLES_PASSED)
      drawing = false
      if (query) gl.deleteQuery(query)
      throw error
    } finally {
      query = null
    }
  }
}

// The picking readback normally outlasts the GPU query. If the driver lags,
// allow a few more ticks without blocking the next frame.
export async function visibleNeedles(gl, query) {
  if (!query) return
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, 16))
    if (gl.isContextLost()) return
    if (gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
      // Some implementations return the sample flag as numeric 0 or 1.
      const result = gl.getQueryParameter(query, gl.QUERY_RESULT)
      return result == null ? undefined : Boolean(result)
    }
  }
}

// Sample a sparse grid on the needle-only image. Even the smallest
// sapling covers much more than 3% of the picking camera.
export function usableSurface({ pixels, width, height }) {
  const stride = 8
  const target = (0.03 * width * height) / (stride * stride)
  let filled = 0
  for (let row = 0; row < pixels.length; row += 4 * width * stride) {
    for (let x = 0; x < width; x += stride) {
      if (pixels[row + 4 * x + 3] && ++filled >= target) return true
    }
  }
  return false
}
