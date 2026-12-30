// Three uses an <img>'s layout width for mip levels but its natural width
// for immutable storage. A 112 px emote in a 210 px card then becomes a
// black texture. Copy the decoded pixels once, never the CSS dimensions.
export function previewPrint(image, context) {
  if (!context) {
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    context = canvas.getContext('2d')
    context.globalCompositeOperation = 'copy'
  }
  context.drawImage(image, 0, 0)
  return context
}

// HTMLImageElement uploads always return the first GIF frame in Chromium.
// Decode only the inspected ornament, leaving the shelf and tree native.
// Each decoded frame is released immediately after its full-size copy.
export function animatePrint(url, context, changed) {
  if (!globalThis.ImageDecoder) return () => {}
  const controller = new AbortController()
  const { signal } = controller
  let decoder, timer
  function stop() {
    controller.abort()
    clearTimeout(timer)
    decoder?.close()
  }
  async function play() {
    const response = await fetch(url, { signal, cache: 'force-cache' })
    if (!response.ok) return
    const data = await response.arrayBuffer()
    if (signal.aborted) return
    decoder = new ImageDecoder({ data, type: response.headers.get('Content-Type') })
    await decoder.tracks.ready
    const count = decoder.tracks.selectedTrack?.frameCount
    if (!(count > 1)) return stop()
    let index = 0
    let due = performance.now()
    async function next() {
      const { image } = await decoder.decode({ frameIndex: index })
      try {
        if (signal.aborted) return
        context.drawImage(image, 0, 0)
        changed()
        index = (index + 1) % count
        const now = performance.now()
        due = Math.max(now, due + Math.max(20, (image.duration || 100000) / 1000))
        timer = setTimeout(() => next().catch(stop), due - now)
      } finally {
        image.close()
      }
    }
    await next()
  }
  // Keep the already uploaded native frame if decoding is unavailable.
  play().catch(stop)
  return stop
}
