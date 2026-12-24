import { crownFor, stages } from './stages.js'

// Keep geometry, lights and attachment movements on the same growth cycle.
export const wavePeriod = 1500
const maxTiers = 28
const initial = stages[0].from
const clampedHeight = (height) => Math.max(initial, height || initial)

export function continuousTiers(height) {
  const level = Math.min(maxTiers, 8 + 5 * Math.log2(clampedHeight(height) / initial))
  // Round off log2 error at exact powers, without quantizing the motion in between.
  return Math.abs(level - Math.round(level)) < 1e-12 ? Math.round(level) : level
}

export const tiers = (height) => Math.floor(continuousTiers(height))

const speciesProfiles = {
  fir: { count: 15, slope: 0.31, spread: 1, needles: 1, fan: 41 },
  spruce: { count: 16, slope: 0.44, spread: 0.92, needles: 0.85, fan: 34 },
  pine: { count: 12, slope: 0.18, spread: 1.01, needles: 1.14, fan: 46 },
}

const forms = {
  spire: { radius: 19, taper: 1.12, droop: 0.08 },
  classic: { radius: 26, taper: 1, droop: 0 },
  bell: { radius: 28, taper: 1.72, droop: 0.05 },
  oval: { radius: 25, taper: 0.68, droop: -0.07 },
  cascade: { radius: 21, taper: 0.83, droop: 0.19 },
  lantern: { radius: 26, taper: 0.91, droop: 0.025 },
  cushion: { radius: 29, taper: 0.54, droop: -0.12 },
  pagoda: { radius: 29, taper: 1.06, droop: -0.14 },
}

export const branchCapacity =
  maxTiers * (Math.max(...Object.values(speciesProfiles).map((p) => p.count)) + 1) + 1

// Independent stream per whorl. Adding new whorls never consumes older buds' entropy.
function stream(seed) {
  let s = seed | 0
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) | 0
    return (s >>> 0) / 4294967296
  }
}

// Orthographic projection into the 80 × 100 camera, in fractions from top left.
export function projectBranch({ yaw, pitch, origin, length }, fraction = 1) {
  const d = length * fraction
  return {
    x: 0.5 + (Math.sin(yaw) * Math.sin(pitch) * d) / 80,
    y: 1 - (origin + Math.cos(pitch) * d) / 100,
  }
}

function lightWhorl(branches, start, bulbs, rand, i) {
  const face = []
  for (let j = start; j < branches.length; j++) {
    if (Math.cos(branches[j].yaw) > 0) face.push(j)
  }
  face.sort((a, b) => Math.sin(branches[a].yaw) - Math.sin(branches[b].yaw))
  // Address the same boughs throughout growth. Leave more space around the leader.
  const count = Math.min(face.length, i < 5 ? 6 : i < 12 ? 4 : i < 20 ? 3 : 2)
  for (let k = 0; k < count; k++) {
    const branch = face[Math.round((k * (face.length - 1)) / (count - 1))]
    const fraction = 0.53 + rand() * 0.47
    const { x, y } = projectBranch(branches[branch], fraction)
    const size = 0.6 + rand() * 0.5
    // Keep older lights when two boughs overlap in the camera projection.
    if (bulbs.some((b) => ((b.x - x * 100) * 0.8) ** 2 + (b.y - y * 100) ** 2 < 4.2 ** 2)) continue
    bulbs.push({ branch, fraction, x: x * 100, y: y * 100, size })
  }
}

// A depth map and a growing set of shoots belong to one tree. Two players
// can have the same seed, especially in saves from before seeds were stored.
export function sameTree(previous, model) {
  return (
    !!previous &&
    previous.treeKey === model.treeKey &&
    previous.seed === model.seed &&
    previous.crown === model.crown &&
    previous.profile === model.profile
  )
}

function fullnessAt(age, form) {
  const base = age ** form.taper
  if (form === forms.lantern) return base * (1.07 - 0.5 * age) + 0.42 * Math.sin(Math.PI * age) ** 2
  if (form === forms.pagoda) return base * (0.78 + 0.22 * Math.cos(6 * Math.PI * age))
  if (form === forms.cushion) return base * (1.28 - 0.36 * age)
  if (form === forms.cascade) return base * (1 - 0.18 * Math.sin(4 * Math.PI * age) ** 2)
  return base + (form === forms.oval ? 0.21 * Math.sin(Math.PI * age) : 0)
}

function extentAt(form, fullness, vigor, profile, maturity) {
  return (2.6 + form.radius * fullness * vigor) * profile.spread * (0.62 + 0.4 * maturity)
}

export function growth(tree, { lights = true } = {}) {
  return build(tree, lights)
}

// Seed and species fix the direction of each shoot. Capture it from the
// original random stream for historical lookups, including future whorls.
function build(
  { seed = 1, species, height, color, secondary, crown, tips, tinsel, tinselHidden, tinselKey },
  lights,
  rays,
) {
  const profile = speciesProfiles[species] || speciesProfiles.fir
  const form = forms[crownFor({ seed, crown }).id]
  const levels = rays ? maxTiers : continuousTiers(height)
  const n = Math.floor(levels)
  const branches = [],
    bulbs = []
  const maturity = 1 - initial / clampedHeight(height)
  // Young whorls are nine units apart. Interleave their shoots vertically
  // until the lower branches have enough neighbours to close those gaps.
  const gap = 65 / (levels - 1)
  const stagger = Math.max(0, gap - 3.5)
  for (let i = 0; i < n; ++i) {
    const rand = stream(seed ^ Math.imul(i + 1, 0x9e3779b9))
    const spin = rand() * Math.PI * 2
    // A whorl starts as a bud under the leader. Fractional spacing keeps existing
    // boughs moving smoothly even on the frame when the next bud appears.
    const age = 1 - i / (levels - 1)
    const fullness = fullnessAt(age, form)
    const vigor = 0.91 + 0.15 * rand()
    const extent = extentAt(form, fullness, vigor, profile, maturity)
    // Keep pitch and needle size intrinsic to each whorl for the renderer's incremental updates.
    const weight = 1 / (1 + 0.14 * i)
    const needles = (5.1 + 5 * weight) * profile.needles
    const slope = profile.slope * (0.35 + 0.65 * weight) + form.droop + (rand() - 0.5) * 0.13
    const tangent = Math.tan(slope)
    const y = 81 - 65 * age + extent * tangent * 0.74
    const graft = i % 3 === 1 || (i % 3 === 2 && rand() < 0.5)
    const tint = secondary && graft ? secondary : color
    const start = branches.length
    if (rays) rays.push({ vigor, tangent, shoots: [] })
    for (let j = 0; j < profile.count; j++) {
      const yaw = spin + ((j + rand() * 0.55) * 2 * Math.PI) / profile.count
      const pitch = Math.PI / 2 + slope + (rand() - 0.5) * 0.17
      // Longer rear fans fill the gaps at the silhouette. Front-facing
      // limbs keep their exact length and needle rows for saved ornaments.
      const back = Math.cos(yaw) < 0
      const spread = back ? 1 + 0.22 * fullness * (1 - 0.4 * maturity) : 1
      const stretch = 0.9 + 0.18 * rand()
      // Seven is coprime with all three branch counts. Adjacent shoots
      // alternate high/low without changing the saved azimuth or hook x.
      const level = ((j * 7 + i) % profile.count) / (profile.count - 1) - 0.5
      const jitter = (rand() - 0.5) * 2.8
      if (rays) {
        if (!back && pitch >= 1) {
          const sin = Math.sin(pitch)
          rays[i].shoots.push({
            branchIndex: i * (profile.count + 1) + j,
            front: Math.cos(yaw),
            x: Math.sin(yaw) * sin,
            y: Math.cos(pitch),
            sin,
            stretch,
            jitter,
            level,
            needles,
          })
        }
        continue
      }
      const length = (extent * stretch * spread) / Math.sin(pitch)
      const origin = y + jitter + stagger * level
      branches.push({ i, yaw, pitch, length, needles: back ? needles * 1.12 : needles, tint, origin })
    }

    if (rays) continue
    // Each whorl has its own stream, and these are its final random draws.
    // Hook-only models can skip the bulb sort and spacing checks entirely.
    if (lights) lightWhorl(branches, start, bulbs, rand, i)
    // A compact upright tuft hides bare wood between the lateral fans.
    // Its upper end stays inside the crown, clear of the terminal shoot.
    const tuft = 6 + stagger * 0.6
    branches.push({
      i,
      yaw: spin,
      pitch: 0.14,
      origin: y + 1 - tuft,
      length: tuft,
      needles: 8.3 + 2.6 * weight,
      tint,
    })
  }
  if (rays) return { profile, form }
  branches.push({ i: n, yaw: 0, pitch: 0, origin: 81, length: 7, needles: 6.5, tint: color })
  return {
    branches,
    bulbs,
    profile,
    height,
    seed,
    species,
    crown,
    tips,
    tinsel: tinselHidden ? undefined : tinsel,
    tinselKey,
  }
}

// Bound the template to one tree. Switching owners cannot retain geometry
// for every seed, and the saved-height cache holds only matching candidates.
let template
export function visitPastBranches({ seed = 1, species, height, crown }, visit) {
  if (!template || template.seed !== seed || template.species !== species || template.crown !== crown) {
    const rays = []
    const { profile, form } = build({ seed, species, crown }, false, rays)
    template = { seed, species, crown, rays, profile, form }
  }
  const { rays, profile, form } = template
  const levels = continuousTiers(height)
  const maturity = 1 - initial / clampedHeight(height)
  const stagger = Math.max(0, 65 / (levels - 1) - 3.5)
  for (let i = 0; i < Math.floor(levels); i++) {
    const { vigor, tangent, shoots } = rays[i]
    const age = 1 - i / (levels - 1)
    const extent = extentAt(form, fullnessAt(age, form), vigor, profile, maturity)
    const y = 81 - 65 * age + extent * tangent * 0.74
    for (const ray of shoots) {
      const length = (extent * ray.stretch) / ray.sin
      const origin = y + ray.jitter + stagger * ray.level
      // Preserve the projection's order of operations, including the
      // needle extension. Reassociating these terms changes rounding.
      const d = length * (1 + (0.5 * ray.needles) / length)
      const base = 1 - origin / 100
      visit(ray, base, 0.5 + (ray.x * d) / 80 - 0.5, 1 - (origin + ray.y * d) / 100 - base)
    }
  }
}

// Interpolate lengths and attachment heights only. Immutable yaw, pitch and
// shoot rotations preserve the identity of every existing bough. A newly
// emerged whorl unfolds from the leader, never from last frame's terminal tip.
export function growthFrame(previous, next, fraction) {
  if (fraction >= 1) return next
  const branches = next.branches.map((b, i) => {
    if (!b.pitch) return b
    const old = i < previous.branches.length - 1 ? previous.branches[i] : null
    const length = old?.length ?? 0.1
    const origin = old?.origin ?? 81
    return {
      ...b,
      length: length + (b.length - length) * fraction,
      origin: origin + (b.origin - origin) * fraction,
    }
  })
  return { ...next, branches }
}
