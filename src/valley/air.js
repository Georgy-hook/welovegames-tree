// The terrain and the props share one pinhole projection. Distances are
// measured on the map, before the CSS camera pans or zooms the image.
export const tilt = (6.5 * Math.PI) / 180
export const eye = 3.8
export const fov = 43
const slope = Math.tan((fov * Math.PI) / 360)
const pitch = Math.tan(tilt)

export function airPath(sole, height) {
  if (!(height > 0) || !Number.isFinite(sole)) return 1
  const down = ((2 * sole) / height - 1) * slope
  const distance = (eye * (1 - down * pitch)) / Math.max(0.01, pitch + down)
  // The weather layer already covers the first few metres. The rest
  // is a short, denser bank between the foreground and the houses.
  return Math.min(1.34, Math.max(0, (distance - 5) / 11))
}

export function stormDensity(haze = 0) {
  return Math.min(0.555, Math.max(0, (haze - 0.14) * 0.75))
}
