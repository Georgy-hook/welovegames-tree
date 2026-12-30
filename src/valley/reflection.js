// Sample the rendered valley before the browser discards its back buffer.
// One downscaled GPU copy serves every ornament, the brass horn and studio.
// The worker borrows its own small bitmap, never the main full-size canvas.
export function captureValley(canvas) {
  let next
  if (canvas?.width && canvas.height) {
    try {
      const width = canvas.width * 3 <= canvas.height * 2 ? 128 : 256
      const prev = window.valleyPreview?.image
      const image = prev?.width === width ? prev : document.createElement('canvas')
      if (image !== prev) {
        image.width = width
        image.height = 160
      }
      const copy = image.getContext('2d', { alpha: false })
      if (!copy) return
      // Draw upside down once so textures from either thread agree on +Y.
      copy.setTransform(1, 0, 0, -1, 0, image.height)
      copy.drawImage(canvas, 0, 0, width, image.height)
      next = { image }
    } catch {
      // A context loss or a blocked cross-context copy cannot block play.
      return
    }
  }
  if (!next && !window.valleyPreview) return
  window.valleyPreview = next
  window.dispatchEvent(new Event('valley-panorama'))
}
