const codes = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'KeyW', 'KeyD', 'KeyS', 'KeyA']
const letters = ['w', 'd', 's', 'a', 'ц', 'в', 'ы', 'ф']

export function ignoreGameKey(e, allowJump = false) {
  return !!(
    e.defaultPrevented ||
    e.altKey ||
    (!allowJump && (e.ctrlKey || e.metaKey)) ||
    e.isComposing ||
    e.nativeEvent?.isComposing ||
    (e.target?.ownerDocument ?? globalThis.document)?.hidden ||
    e.target?.isContentEditable ||
    e.target?.closest?.(
      'input, textarea, select, [role="textbox"], [role="slider"], [inert], [role="dialog"]:not(.dialog)',
    )
  )
}

export function boardEdge(position, columns, length, end, whole) {
  const first = position - (position % columns)
  if (whole) return end ? length - 1 : 0
  return end ? Math.min(first + columns - 1, length - 1) : first
}

export function directionOf(e) {
  if (ignoreGameKey(e)) return -1
  let index = codes.indexOf(e.code)
  if (index < 0) index = codes.indexOf(e.key)
  if (index < 0) index = letters.indexOf(e.key?.toLowerCase())
  return index % 4
}

// Down and up can arrive in the same frame on a busy phone. Give the
// keycap one brief impression without extending the actual button hold.
export function createPadFlash(mark, schedule = setTimeout, clear = clearTimeout) {
  let slot = null
  let timer
  function reset() {
    if (slot === null) return
    clear(timer)
    mark(slot, false)
    slot = null
  }
  return {
    show(next) {
      reset()
      slot = next
      mark(next, true)
      timer = schedule(reset, 68)
    },
    reset,
  }
}

// The most recent finger owns the pad. An older finger lifting must never
// release its replacement, or resume a hold after the player has stopped.
export function createPadInput({ press, mark, repeat, schedule = setTimeout, clear = clearTimeout }) {
  let owner = null
  let slot = null
  let last = null
  let timer

  function stop() {
    if (timer != null) clear(timer)
    timer = undefined
    if (slot !== null) mark(slot, false)
    slot = null
  }

  function reset() {
    stop()
    owner = last = null
  }

  function advance() {
    timer = undefined
    if (press(slot, undefined, true) !== false && slot !== null) timer = schedule(advance, 115)
  }

  function enter(next, stamp) {
    slot = next
    mark(slot, true)
    // Crossing a rounded corner or a gap and returning to the same arrow
    // is not a second move. Lifting and tapping it again always is.
    const blocked = last !== slot && press(slot, stamp, false) === false
    last = slot
    if (repeat && !blocked && slot !== null && slot !== 'action') timer = schedule(advance, 315)
  }

  return {
    tap(next, stamp) {
      // Capture may have expired while the pointerdown was still queued.
      // Honor that tap once and cancel any previous finger's auto-repeat.
      reset()
      return press(next, stamp, false)
    },
    down(id, next, stamp) {
      reset()
      owner = id
      enter(next, stamp)
    },
    slide(id, next, stamp) {
      if (id !== owner) return
      if (last === 'action') {
        if (next !== 'action') reset()
        return
      }
      // The centre is a safe passage between opposite arrows, never a tap.
      if (next === 'action') next = null
      if (next === slot) return
      stop()
      if (next !== null) enter(next, stamp)
    },
    up(id) {
      if (id === owner) reset()
    },
    reset,
  }
}
