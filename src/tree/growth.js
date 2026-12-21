const maxTiers = 28
export function tiers(height) {
  return Math.min(maxTiers, 8 + Math.floor(5 * Math.log2(Math.max(110, height || 110) / 110)))
}

const speciesProfiles = {
  fir: { count: 15, slope: 0.31, spread: 1, needles: 1, fan: 37 },
  spruce: { count: 16, slope: 0.44, spread: 0.92, needles: 0.85, fan: 26 },
  pine: { count: 12, slope: 0.18, spread: 1.01, needles: 1.14, fan: 46 },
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

// Normalized projection, 80 units wide and 100 high. Angles measured from +Z.
export function growth({ seed = 1, species, height, color, secondary }) {
  const profile = speciesProfiles[species] || speciesProfiles.fir
  const n = tiers(height)
  const branches = [],
    bulbs = []
  const progress = 1 - 110 / Math.max(110, height || 110)
  for (let i = 0; i < n; ++i) {
    const rand = stream(seed ^ Math.imul(i + 1, 0x9e3779b9))
    const spin = rand() * Math.PI * 2
    const age = 1 - i / (n - 1)
    const spread = profile.spread * (0.94 + 0.055 * progress)
    const extent = (7 + 29 * age) * spread
    const needles = (6.6 + 5.2 * age) * profile.needles
    const slope = profile.slope * (0.45 + 0.55 * age)
    const y = 82 - 66 * age + extent * slope * 0.58
    const graft = i % 3 === 1 || (i % 3 === 2 && rand() < 0.5)
    const tint = secondary && graft ? secondary : color
    for (let j = 0; j < profile.count; j++) {
      const yaw = spin + ((j + rand() * 0.55) * 2 * Math.PI) / profile.count
      const pitch = Math.PI / 2 + slope + (rand() - 0.5) * 0.17
      const length = ((extent - needles * 0.55) * (0.93 + 0.14 * rand())) / Math.sin(pitch)
      branches.push({ i, yaw, pitch, length, needles, tint, origin: y + (rand() - 0.5) * 2.8 })
    }

    branches.push({ i, yaw: spin, pitch: 0.025, origin: y - 5, length: 6, needles: 7, tint })
    const count = Math.max(2, Math.round((3 + 7 * age) * Math.sqrt(8 / n)))
    for (let b = 0; b < count; ++b) {
      const x = (2 * (b + rand() * 0.56 + 0.22)) / count - 1
      bulbs.push({
        x: 50 + x * extent * 1.04,
        y: 17 + 67 * age + (1 - 2 * x * x) * 2.7 + 2 * rand(),
        size: 0.62 + 0.5 * rand(),
      })
    }
  }
  branches.push({ i: n, yaw: 0, pitch: 0, origin: 81, length: 7, needles: 6.5, tint: color })
  return { branches, bulbs, profile, height }
}
