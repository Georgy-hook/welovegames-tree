import { scenes } from './catalog.js'

const gaps = { normal: [24, 46], often: [8, 17], rare: [60, 110] }
export function delay(mode, first, random = Math.random) {
  if (!Object.hasOwn(gaps, mode)) return null
  const [min, max] = first ? [4, 8] : gaps[mode]
  return Math.round(1000 * (min + random() * (max - min)))
}

// Draw without replacement. A streak of three arrivals on one side
// guarantees the next visitor comes from the opposite direction.
export function program(random = Math.random) {
  let deck = [],
    last,
    direction = 0,
    streak = 0
  return {
    get first() {
      return !last
    },
    next(id) {
      if (!deck.length) deck = [...scenes]
      const fresh = deck.filter((s) => s.actor !== last?.actor)
      const choices = fresh.length ? fresh : deck
      const scene = scenes.find((s) => s.id === id) || choices[Math.floor(random() * choices.length)]
      deck = deck.filter((s) => s !== scene)
      last = scene
      let sign = random() < 0.5 ? 1 : -1
      if (streak >= 3) sign = -direction
      streak = sign === direction ? streak + 1 : 1
      direction = sign
      return { scene, side: sign > 0 ? 'left' : 'right' }
    },
  }
}

// One alarm per screening: either a pause, a pending skip or a watchdog.
// Abort releases the stage immediately, even while a dynamic import is pending.
export function screening({ picker, mode, ready, render, prepare, showIndex }) {
  let timer,
    controller,
    upcoming,
    cursor = -1
  function cancel() {
    clearTimeout(timer)
    controller?.abort()
    controller = null
    upcoming = null
  }
  function stop() {
    cancel()
    cursor = -1
    showIndex(cursor)
    if (!ready()) return
    const wait = delay(mode, picker.first)
    if (wait !== null) timer = setTimeout(() => play(), wait)
  }
  function select(index, wait) {
    if (index >= scenes.length || !ready()) return stop()
    if (upcoming?.index === index) clearTimeout(timer)
    else cancel()
    cursor = index
    showIndex(cursor)
    if (wait) timer = setTimeout(() => play(scenes[index].id), wait)
    else play(scenes[index].id)
  }
  function finish() {
    if (cursor < 0 || cursor + 1 >= scenes.length || !ready()) return stop()
    cancel()
    const index = cursor + 1
    if (prepare) {
      controller = new AbortController()
      const { signal } = controller
      // A failed warm-up must not skip the act. Retry on demand.
      upcoming = {
        index,
        resources: Promise.resolve()
          .then(() => (!signal.aborted && ready() ? prepare(scenes[index], signal) : undefined))
          .catch(() => undefined),
      }
    }
    // Keep the previous title during the gap. Next still means the upcoming scene.
    timer = setTimeout(() => select(cursor + 1, 0), 900)
  }
  async function play(id) {
    if (!ready()) return stop()
    controller ??= new AbortController()
    const { signal } = controller
    const { scene, side } = picker.next(id)
    // Allow the stage its own 15 s loading budget plus time to fetch the module.
    timer = setTimeout(finish, scene.duration + 20000)
    try {
      const resources = upcoming?.resources
      upcoming = null
      await render(scene, side, signal, resources)
    } catch (error) {
      if (!signal.aborted) console.warn('Winter scene skipped', scene.id, error)
    }
    if (!signal.aborted) finish()
  }
  return {
    start(id) {
      if (!id) return stop()
      if (id === 'playlist') return select(0, 0)
      cancel()
      cursor = -1
      showIndex(cursor)
      play(id)
    },
    next() {
      // Update the remote immediately, coalesce rapid taps before loading models.
      if (cursor >= 0) select(cursor + 1, 80)
    },
    get active() {
      return cursor >= 0 || !!controller
    },
    stop,
    cancel,
  }
}
