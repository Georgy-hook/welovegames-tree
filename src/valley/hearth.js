import { motionAllowed } from '../motion.js'
import { ease } from '../parade/math.js'

// Each address belongs to the first instance of its house on the street.
// Zero is the fixed circuit for porch lamps, shop signs and holiday lights.
export const room = {
  chalet: 1,
  chaletLoft: 2,
  bakery: 3,
  bakeryLoft: 4,
  innLeft: 5,
  innRight: 6,
  workshop: 7,
  door: 8,
}

// Keep the threshold among the character lights on narrow phones, where
// the bakery moves just behind the normal 30-metre culling plane.
export const nearSquare = (lamp) => lamp[2] > -30 || lamp[4] === room.door
export const openDoorPower = 3.8

// Optical power, not gamma-encoded colour. Keep some occupied windows
// on either side of the tree and the bakery's entrance always welcoming.
export function hearthLevels() {
  const levels = new Float32Array(room.door + 1).fill(1)
  levels[room.bakeryLoft] = levels[room.innRight] = levels[room.door] = 0
  return levels
}

export function power(levels, id = 0) {
  return id === room.door ? 1 + (openDoorPower - 1) * levels[id] : levels[id]
}

// Keep a lit room in each nearby house. Vary the interval and choice of
// room independently so visitors don't see a row of synchronised blinkers.
export function nextRoom(levels, last, random = Math.random) {
  const candidates = [
    room.chalet,
    room.chaletLoft,
    room.bakery,
    room.bakeryLoft,
    room.innLeft,
    room.innRight,
    room.workshop,
  ]
  const choices = candidates.filter(
    (id) => id !== last && (id === room.workshop || levels[id % 2 === 1 ? id + 1 : id - 1]),
  )
  return choices[Math.floor(random() * choices.length)]
}

// Only a short transition asks for frames. In between, the whole valley
// (including its shadow map and reflection texture) can stay asleep.
export function hearth(game, levels, redraw) {
  let task,
    doorTask,
    last,
    open = false
  const enabled = () => motionAllowed() && !game.hasAttribute('data-arcade')
  function plan(delay) {
    if (!enabled()) return
    task = setTimeout(() => {
      if (!enabled()) return
      last = last ? nextRoom(levels, last) : room.bakeryLoft
      const from = levels[last]
      const start = performance.now()
      function turn() {
        const t = Math.min(1, (performance.now() - start) / 420)
        const fade = ease(t)
        levels[last] = from ? (1 - fade) ** 2 : fade ** 2
        redraw(t === 1)
        if (t < 1) task = setTimeout(turn, 65)
        else plan(8000 + Math.random() * 8500)
      }
      task = setTimeout(turn, 65)
    }, delay)
  }
  function doorway({ detail }) {
    if (detail?.name !== 'Bakery') return
    if (doorTask) cancelAnimationFrame(doorTask)
    doorTask = 0
    const from = levels[room.door]
    open = detail.open
    const target = open && enabled() ? 1 : 0
    if (from === target) return
    const start = performance.now()
    let frame = 0
    function swing(now) {
      const elapsed = Math.max(0, now - start)
      const step = Math.floor(elapsed * 0.03)
      const end = elapsed >= 480 || detail.immediate || !enabled()
      if (end || step > frame) {
        frame = step
        levels[room.door] = end ? target : from + (target - from) * ease(elapsed / 480)
        redraw(end)
      }
      doorTask = end ? 0 : requestAnimationFrame(swing)
    }
    if (detail.immediate || !enabled()) swing(start)
    else doorTask = requestAnimationFrame(swing)
  }
  function restart() {
    clearTimeout(task)
    if (doorTask) cancelAnimationFrame(doorTask)
    doorTask = 0
    if (last) levels[last] = Math.round(levels[last])
    levels[room.door] = open && enabled() ? 1 : 0
    if (!document.hidden) redraw(true)
    plan(4500)
  }
  const observer = new MutationObserver(restart)
  observer.observe(document.documentElement, { attributeFilter: ['data-motion'] })
  observer.observe(game, { attributeFilter: ['data-arcade'] })
  document.addEventListener('visibilitychange', restart)
  game.addEventListener('door-light', doorway)
  plan(4500)
  return () => {
    observer.disconnect()
    clearTimeout(task)
    if (doorTask) cancelAnimationFrame(doorTask)
    document.removeEventListener('visibilitychange', restart)
    game.removeEventListener('door-light', doorway)
  }
}
