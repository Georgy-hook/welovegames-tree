import tips from './flamingoTips.json' with { type: 'json' }

export const cruiseSheet = { width: 210, height: 184, cells: 16, pages: 2 }

// Cruise is a 16-second loop with four glides. The eight rows were
// captured at 2/19-second intervals during its first full stroke. Match
// both the shoulder and the fan to the nearest phase in scene time.
// Row 4 has the wing level, rows 3 and 5 soften entry or recovery.
function wingPhase(seconds) {
  const sample = (Math.max(0, seconds) % 16) * 9.5
  const phase = Math.round(sample)
  // The first pair levels out after the upstroke. The later pair
  // enters from a downstroke. Each pair repeats 40 samples apart.
  const beat = sample % 40
  const row = Math.round(beat)
  if (sample < 80 && row >= 12 && row < 28) return beat < 25.2 ? 4 : 3
  if (sample >= 80 && row >= 5 && row < 21) return row < 8 ? 5 : 4
  return phase % 8
}

// The four cells follow the same head target as the WebGL actor. Each
// wing phase has its own row and the measured tip of the curved bill.
// This module and its images only load if WebGL isn't available.
export async function flamingoFrames(loadFrames, signal) {
  const sheets = await loadFrames(
    Array.from({ length: cruiseSheet.pages }, (_, i) => '/parade/fallback/Cruise-v3/' + i + '.webp'),
    signal,
  )
  return {
    sheet: cruiseSheet,
    frame(seconds, roll = 0, focus) {
      const wing = wingPhase(seconds)
      const cos = Math.cos(roll)
      const sin = Math.sin(roll)
      let cell = 1
      if (focus?.weight) {
        // Account for the bank applied by the CSS transform. Measure at
        // the eye rather than the centre of the outstretched wings.
        const dx = Math.hypot(0.52, Math.max(0, focus.x - 0.34 * cos))
        const dy = focus.y + 0.34 * sin
        const down = (Math.atan2(dy, dx) + roll) * focus.weight
        cell = down < -0.29 ? 0 : down < 0.14 ? 1 : down < 0.44 ? 2 : 3
      }
      const [x, y] = tips[wing][cell]
      return {
        src: sheets[Math.floor(wing / 4)].src,
        cell: (wing % 4) * 4 + cell,
        dx: 0,
        x: x * cos + y * sin,
        y: y * cos - x * sin,
      }
    },
  }
}
