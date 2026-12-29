import { arcade } from '../../shared/arcade.mjs'
import { catchWindow, createSledHold } from '../../shared/catch.mjs'
import { wrappedGift } from './giftParade.js'
import { createPadFlash, createPadInput } from './padInput.js'

// Count gifts, not waves or successful catches. The first five belong to
// the normal roster. "GG" closes the run even after misses and shields.
const guests = new Map([
  [6, 'pizza'],
  [9, 'gg'],
  [15, 'dodo'],
  [21, 'pizza'],
  [27, 'gg'],
  [33, 'dodo'],
  [39, 'pizza'],
  [arcade.catch.gifts, 'gg'],
])

export function catchPresent(number, guestsReady, parade, standard) {
  const guest = guests.get(number + 1)
  return (guest && guestsReady[guest]) || wrappedGift(parade, number, standard)
}

// A Twitch code can be identical to a local gift name. Only a decoded
// emote in a box gets the pop, including after a guest fails to load.
export function catchFlavor(present) {
  return present?.cameo ?? (present?.box ? 'twitch' : undefined)
}

// Optional local art starts after Twitch. Decode each type once. A missing
// guest leaves its normal gift in place, without shifting the other slots.
export async function catchCameos(images, signal, budget) {
  const ready = {}
  if (budget <= 0 || signal.aborted) return ready
  const controller = new AbortController()
  const cancel = () => controller.abort()
  signal.addEventListener('abort', cancel, { once: true })
  const timeout = setTimeout(cancel, budget)
  try {
    await Promise.allSettled(
      [...new Set(guests.values())].map(async (name) => {
        const path = '/arcade/party/' + name + '.webp'
        await images.ready([path], controller.signal)
        if (!controller.signal.aborted) ready[name] = { name, cameo: name, src: images.url(path) }
      }),
    )
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', cancel)
  }
  return signal.aborted ? {} : ready
}

// Use the shared touch ownership and gap rules but keep the quicker repeat
// cadence of the sled. Crossing the gap stops the previous direction.
export function createCatchArrows(advance, highlight, strike) {
  const hold = createSledHold()
  const flash = createPadFlash((step, on) => strike(on ? step : null))
  const pad = createPadInput({
    repeat: false,
    press(step) {
      flash.show(step)
      hold.hold(step, () => advance(step))
    },
    mark(step, on) {
      if (!on) hold.stop()
      highlight(on ? step : null)
    },
  })
  return {
    ...pad,
    tap(step) {
      pad.reset()
      flash.show(step)
      advance(step)
    },
    reset() {
      pad.reset()
      flash.reset()
    },
  }
}

// A physical number row also works on layouts where unshifted key labels
// are punctuation. With Num Lock off, preserve the normal navigation keys.
export function catchShortcut({ key, code, shiftKey }) {
  if (shiftKey) return -1
  if (/^[1-5]$/.test(key)) return Number(key) - 1
  return /^Digit[1-5]$/.test(code) ? Number(code.at(-1)) - 1 : -1
}

// The preview may already be on the next wave before the server replies.
// Never promise a bonus, a penalty or a newly picked-up shield prematurely.
export function catchGuide(g, { cue, shield, index }, lane, limit) {
  const offset = cue ? cue.lane - lane : 0
  const guarded = shield > 0 && cue?.kind === 'gift'
  const inReach = !!cue && (offset === 0 || (guarded && Math.abs(offset) === 1))
  const danger = !shield && !!cue?.snow.includes(lane)
  const risk = index === 0 && !shield && g.risk && g.earned <= limit
  const bonus =
    index === 0 &&
    cue?.kind === 'gift' &&
    g.streak % 4 === 3 &&
    g.earned + (1 - (g.caught % 2)) < Math.min(arcade.catch.max, limit)
  return { inReach, danger, risk, bonus }
}

// Staying between drops is often faster than chasing each one. Count
// only consecutive gifts covered by protection the server already gave.
export function catchRunway(rows, { index, shield }, lane) {
  let count = 0
  while (count < shield) {
    const row = rows[index + count]
    if (row?.kind !== 'gift' || Math.abs(row.lane - lane) > 1) break
    count++
  }
  return count
}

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
export function catchPopupDuration(untilContact, untilEnd = Infinity) {
  const duration = Math.min(470, untilContact - 120, untilEnd)
  return duration >= 150 ? duration : 0
}
