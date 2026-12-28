import { wingPhase } from './wingPhase.js'
import { mix } from './math.js'
import tips from './flamingoTips.json' with { type: 'json' }

export const cruiseSheet = { width: 210, height: 184, cells: 16, pages: 2 }
export const escortSheet = { ...cruiseSheet, cells: 32, pages: 1 }

function diveFrame(src, wing, seconds, roll, down, lift) {
  // Switching gaze columns pulls the eyelet several pixels between poses.
  // Keep the forward silhouette and ease the nod into the existing bank.
  const bank = roll - 0.11 * Math.tanh(2 * down)
  const tick = seconds * 9.5
  const i = Math.floor(tick)
  const a = tips[wingPhase(i / 9.5)][1]
  const b = tips[wingPhase((i + 1) / 9.5)][1]
  const u = mix(a[0], b[0], tick - i)
  const v = mix(a[1], b[1], tick - i)
  const x = u * Math.cos(bank) + v * Math.sin(bank)
  const y = v * Math.cos(bank) - u * Math.sin(bank)

  // Fit the unmodified cell to the continuous bill path. A small roll sets
  // the measured tip height, then a horizontal offset closes the gap.
  const [bx, by] = tips[wing][1]
  const angle = Math.atan2(by, bx) - Math.asin(y / Math.hypot(bx, by))
  // The sheet has no separate leg joints. When tapped after the catch,
  // lift the tail around the bill without moving the attached ornament.
  if (lift) {
    const turn = angle - lift
    const dx = x - (bx * Math.cos(turn) + by * Math.sin(turn))
    const dy = y - (by * Math.cos(turn) - bx * Math.sin(turn))
    return { src, cell: (wing % 4) * 4 + 1, dx, dy, roll: turn, x, y }
  }
  const dx = x - (bx * Math.cos(angle) + by * Math.sin(angle))
  return { src, cell: (wing % 4) * 4 + 1, dx, roll: angle, x, y }
}

// Each wing phase has a row of four cells per sheet. They follow the
// WebGL head target and store the measured tip of the curved bill.
// This module and its images only load if WebGL isn't available.
export async function flamingoFrames(loadFrames, signal, escort = false) {
  // Only Santa's scout looks back over its shoulder. Load its extra poses
  // separately so an unavailable sheet never cancels the normal wing cycle.
  const [sheets, turns] = await Promise.all([
    loadFrames(
      Array.from(
        { length: cruiseSheet.pages },
        (_, i) => '/parade/fallback/Cruise-v3/' + i + '.webp?v=2',
      ),
      signal,
    ),
    escort
      ? loadFrames(['/parade/fallback/Escort-v1.webp?v=2'], signal).catch(() => {
          signal?.throwIfAborted()
          return null
        })
      : null,
  ])
  return {
    sheet: cruiseSheet,
    frame(seconds, roll = 0, focus) {
      const wing = wingPhase(seconds)
      const cos = Math.cos(roll)
      const sin = Math.sin(roll)
      const step =
        turns && focus?.lookBack ? Math.min(4, Math.round(4 * focus.lookBack * focus.weight)) : 0
      let cell = 1
      if (!step && focus?.weight) {
        // Account for the bank applied by the CSS transform. Measure at
        // the eye rather than the centre of the outstretched wings.
        const dx = Math.hypot(0.52, Math.max(0, focus.x - 0.34 * cos))
        const dy = focus.y + 0.34 * sin
        const down = (Math.atan2(dy, dx) + roll) * focus.weight
        if (focus.dive)
          return diveFrame(sheets[Math.floor(wing / 4)].src, wing, seconds, roll, down, focus.lift)
        cell = down < -0.29 ? 0 : down < 0.14 ? 1 : down < 0.44 ? 2 : 3
      }
      const [x, y] = tips[wing][step > 0 ? 3 + step : cell]
      return {
        src: step > 0 ? turns[0].src : sheets[Math.floor(wing / 4)].src,
        cell: step > 0 ? wing * 4 + step - 1 : (wing % 4) * 4 + cell,
        dx: 0,
        x: x * cos + y * sin,
        y: y * cos - x * sin,
      }
    },
  }
}
