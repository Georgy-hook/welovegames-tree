import { arcade } from '../../shared/arcade.mjs'
import { catchWindow } from '../../shared/catch.mjs'

// The gift touches the rim one catch window before the flight ends. A
// restored tab can mount rows that have already crossed it. Skip those.
export function scheduleLanding(contact, land, now = () => performance.now()) {
  const wait = contact - now()
  if (wait <= 0) return
  const timer = setTimeout(() => {
    if (!globalThis.document?.hidden && now() < contact + catchWindow) land()
  }, Math.ceil(wait))
  return () => clearTimeout(timer)
}

// A miss consumes a gift. A shield consumes a wave but never a gift.
// Count only earlier gifts in the moving three-row preview.
export function fallingGift(g, rowIndex) {
  if (!Number.isInteger(rowIndex) || g.rows[rowIndex]?.kind !== 'gift') return -1
  let number = arcade.catch.gifts - g.giftsLeft
  for (let i = 0; i < rowIndex; i++) {
    if (g.rows[i].kind === 'gift') number++
  }
  return number
}

export function landedGift(g) {
  if (g.event !== 'gift' && g.event !== 'bonus') return -1
  return arcade.catch.gifts - g.giftsLeft - 1
}

// Leave the final approach clear. Skip stale acknowledgements that would
// only flash for a few frames. The score and guard still update normally.
export function catchPopupDuration(untilContact) {
  const duration = Math.min(470, untilContact - 120)
  return duration >= 150 ? duration : 0
}
