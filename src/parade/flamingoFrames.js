import tips from './flamingoTips.json' with { type: 'json' }

// The four cells follow the same head target as the WebGL actor. Each
// wing phase has its own row and the measured tip of the curved bill.
// This module and its images only load if WebGL isn't available.
export async function flamingoFrames(loadFrames, signal) {
  const sheets = await loadFrames(
    tips.map((_, i) => '/parade/fallback/Cruise-v2/' + i + '.webp'),
    signal,
  )
  return {
    frame(seconds, roll = 0, focus) {
      const wing = Math.floor((Math.max(0, seconds) * 19) / 2) % sheets.length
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
        src: sheets[wing].src,
        cell,
        dx: 0,
        x: x * cos + y * sin,
        y: y * cos - x * sin,
      }
    },
  }
}
