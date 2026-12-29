import { motionAllowed } from './motion.js'
import { pitch, snowLine } from './tree/presentLayout.js'

// Averaged hues from the lower lights on either bank. Direct highlights
// retain the colours of individual bulbs (including the three-tone strands).
const garlands = {
  honey: [0xffaf49, 0xffc267],
  berry: [0xff4560, 0xff783b],
  ice: [0x58caff, 0x7eabff],
  aurora: [0x43fada, 0xfa72dc],
}
const crowns = {
  community: 0xffb84f,
  ice: 0x7adaff,
  ruby: 0xff495d,
  aurora: 0x68ffdc,
  moon: 0xffe6ae,
  crown: 0xffcc55,
  gold: 0xffce68,
}
export const lampColor = (palette, channel) =>
  garlands[palette]?.[channel] ?? garlands.honey[channel] ?? garlands.honey[0]
export const starColor = (topper) => (Object.hasOwn(crowns, topper) ? crowns[topper] : crowns.gold)

// A single clock for lamp, pool and reflection. A newly mounted ornament
// joins the current phase even after a theme switch or a trip to a neighbour.
export const periods = [4100, 5300, 6900]
export function pulseAt(channel, now) {
  const phase = now / periods[channel]
  const t = 1 - Math.abs(2 * (phase - Math.floor(phase)) - 1)
  return t * t * (3 - 2 * t)
}

export function pulseLight(element, channel, low, high) {
  if (!element) return
  element.style.opacity = (low + high) / 2
  if (!element.animate || !motionAllowed()) return
  // x(t) = t for this Bezier, y(t) = smoothstep(t), just like pulseAt.
  const ease = 'cubic-bezier(.33333, 0, .66667, 1)'
  const pulse = element.animate(
    [{ opacity: low, easing: ease }, { opacity: high, easing: ease }, { opacity: low }],
    { duration: periods[channel], iterations: Infinity, id: 'night-light-' + channel },
  )
  pulse.startTime = 0
  if (element.closest?.('.game[data-arcade]')) pulse.pause()
  return pulse
}

// In an 80 x 100 tree the closest bulbs dominate the snow. Three per side
// keep the pool stable as higher branches appear. The same two positions
// light the wrapping, the snow, the ceramics and visitors passing close by.
const cache = new WeakMap()
export function strandSources(model) {
  let sources = cache.get(model)
  if (sources) return sources
  sources = [-1, 1].map((sign) => {
    let x = 0,
      y = 0,
      z = 0,
      sum = 0,
      count = 0
    for (const bulb of model.bulbs ?? []) {
      const px = (bulb.x - 50) * 0.8
      if (px * sign <= 0) continue
      const branch = model.branches[bulb.branch]
      const weight = (bulb.size * (1 + Math.abs(px) * 0.067)) / Math.max(8, 100 - bulb.y)
      x += px * weight
      y += (100 - bulb.y) * weight
      z += Math.cos(branch.yaw) * Math.sin(branch.pitch) * branch.length * bulb.fraction * weight
      sum += weight
      if (++count === 3) break
    }
    return sum > 0 ? { x: x / sum, y: y / sum, z: z / sum } : { x: sign * 12, y: 17, z: 10 }
  })
  cache.set(model, sources)
  return sources
}

export const lightHex = (value) => '#' + value.toString(16).padStart(6, '0')

// A source on the map is energy, a radius on the snow and a height.
// Linear RGB is used for surface lighting. The DOM uses the original sRGB.
export function lightSource(x, y, radius, height, color, power, channel) {
  const component = (shift) => {
    const v = ((color >> shift) & 255) / 255
    return (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4) * power
  }
  return { x, y, radius, height, color, channel, r: component(16), g: component(8), b: component(0) }
}

export function treeSources(model, palette, top) {
  const sources = strandSources(model).map(({ x, y, z }, channel) =>
    lightSource(
      x,
      100 - snowLine + Math.tan(pitch) * z,
      36 + Math.abs(x) * 0.67,
      y,
      lampColor(palette, channel),
      0.78,
      channel,
    ),
  )
  sources.push({ ...lightSource(0, 100 - snowLine, 72, 86, starColor(top), 0.26, 2), star: true })
  return sources
}

// Distances in panorama pixels, never in the current screen crop.
// A phone sees the two far cabins, but no foreground post or porch.
export function porchSources({ mapWidth: w, mapHeight: h }) {
  const phone = w * 3 <= h * 2
  const width = phone ? 628 : 1672
  const unit = Math.max(w / width, h / 941)
  const lamp = (x, y, r, height, power) =>
    lightSource(
      w * 0.5 + (x - width * 0.5) * unit,
      h * 0.5 + (y - 470.5) * unit,
      r * unit,
      height * unit,
      0xffac55,
      power,
    )
  return phone
    ? [lamp(123, 489, 191, 55, 0.43), lamp(541, 514, 126, 56, 0.21)]
    : [lamp(439, 564, 315, 236, 0.79), lamp(235, 589, 260, 134, 0.46), lamp(1512, 572, 317, 150, 0.75)]
}
export function clearingSources(places) {
  return (places ?? []).map(({ x, y, key, size }) => {
    const channel = key === 'berry' ? 0 : key === 'ice' ? 1 : 2
    return lightSource(
      x,
      y,
      size * 1.77,
      size * 0.24,
      [0xff9842, 0x68d9ff, 0xe783ff][channel],
      0.74,
      channel,
    )
  })
}

function illuminate(result, sources, x, y, height, now) {
  for (const light of sources) {
    const star = light.star
    const dx = (light.x - x) / light.radius
    const dy = (y - light.y) / (light.radius * (star ? 0.44 : 0.57))
    const d = dx * dx + dy * dy
    if (d >= 1) continue
    // A soft edge and bounded near field keep faces legible, including
    // when the character is almost directly under the lamp.
    const delta = Math.max(0, height * 0.48 - light.height) / light.radius
    let weight = (1 - d) ** 2 / ((1 + 1.7 * d) * (1 + delta * delta * 3))
    if (light.channel != null && Number.isFinite(now)) {
      const pulse = pulseAt(light.channel, now) - 0.5
      weight *= 1 + pulse * (star ? 0.46 : 0.68)
    }
    const r = weight * light.r,
      g = weight * light.g,
      b = weight * light.b
    const strength = Math.max(r, g, b)
    result.r += r
    result.g += g
    result.b += b
    result.side += (strength * dx) / Math.sqrt(0.042 + dx * dx)
    result.total += strength
    if (strength > result.strongest) {
      result.strongest = strength
      result.channel = light.channel ?? null
    }
  }
}

export function incidentLight(camera, tree, village, lamps, x, y, height, now, scale = 1) {
  if (!camera?.treeWidth) return
  const result = { r: 0, g: 0, b: 0, side: 0, total: 0, strongest: 0, channel: 2 }
  const unit = camera.treeWidth / 80
  illuminate(
    result,
    tree,
    (x - camera.treeLeft - unit * 40) / (unit * scale),
    96 + (y - camera.treeTop - unit * 96) / (unit * scale),
    height / (unit * scale),
    now,
  )
  illuminate(result, village, x, y, height, now)
  illuminate(result, lamps, x, y, height, now)
  if (result.total < 0.002) return
  result.side /= result.total
  const peak = Math.max(result.r, result.g, result.b)
  // Soft shoulder, without clipping individual channels or tinting whites.
  const norm = 1 / Math.sqrt(1 + peak * peak)
  result.r *= norm
  result.g *= norm
  result.b *= norm
  return result
}
