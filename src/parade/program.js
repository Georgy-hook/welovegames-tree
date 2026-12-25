import { scenes } from './catalog.js'
import { castSize, supportsCast } from './pairing.js'

// Explicit previews pin one flight, one path, and optionally the same
// gust used by autoplay. Ducking behind the tree never requires a second
// WebGL renderer. Georgy already brings a cloud and needs both lanes.
const previewGroups = {
  cat: ['cat-chase', 'airmail-loop'],
  elf: ['elf-juggle', 'flamingo-glide'],
  fox: ['fox-hide', 'santa-star'],
  keeper: ['keeper-hello', 'santa-bells'],
  penguin: ['penguin-bells', 'airmail-loop'],
  rabbit: ['rabbit-hurdles', 'santa-star'],
  santa: ['santa-bells', 'rabbit-hurdles'],
  airmail: ['airmail-loop', 'cat-chase'],
  flamingo: ['flamingo-glide', 'elf-juggle'],
  georgy: ['georgy-look', 'wind-gust'],
}

export function previewCast(mode, actor) {
  if (mode !== 'duet' && mode !== 'trio') return
  const windy = mode === 'trio'
  if (actor === 'wind')
    return windy ? [...previewGroups.santa, 'wind-gust'] : ['santa-bells', 'wind-gust']
  const choice = Object.hasOwn(previewGroups, actor)
    ? previewGroups[actor]
    : windy
      ? previewGroups.santa
      : previewGroups.airmail
  if (windy && choice.includes('wind-gust')) return
  return windy ? [...choice, 'wind-gust'] : choice
}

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
    next(id, count = 1) {
      if (!deck.length) deck = [...scenes]
      const fresh = deck.filter((s) => s.actor !== last?.actor)
      const available = fresh.length ? fresh : deck
      const group = count > 1 ? available.filter(supportsCast) : []
      const choices = group.length ? group : available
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

// The on-stage guest and the one pending playlist entry have separate
// lifetimes. No speculation for ambient play or a single manual request.
export function screening({ picker, mode, ready, render, prepare, showIndex, onTimeout }) {
  let timer,
    ahead,
    controller,
    upcoming,
    cursor = -1
  function leave() {
    clearTimeout(timer)
    clearTimeout(ahead)
    controller?.abort()
    controller = null
  }
  function cancel() {
    leave()
    upcoming?.controller.abort()
    upcoming?.activate?.()
    upcoming = null
  }
  function warm(defer = false) {
    const index = cursor + 1
    if (!prepare || upcoming || cursor < 0 || !scenes[index] || !ready()) return
    const next = new AbortController()
    // The network can run under the current act, but leave decoding the
    // rig, allocating buffers and drawing until the interval. A manual skip
    // must also wait for the double-tap window before taking the stage.
    let activate
    const interval = defer
      ? new Promise((resolve) => {
          activate = resolve
        })
      : undefined
    upcoming = {
      index,
      activate,
      controller: next,
      resources: Promise.resolve()
        .then(() =>
          !next.signal.aborted && ready() ? prepare(scenes[index], next.signal, interval) : undefined,
        )
        .catch(() => undefined),
    }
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
    if (upcoming?.index === index) leave()
    else cancel()
    cursor = index
    showIndex(cursor)
    if (wait) timer = setTimeout(() => play(scenes[index].id), wait)
    else play(scenes[index].id)
  }
  function finish() {
    if (cursor < 0 || cursor + 1 >= scenes.length || !ready()) return stop()
    leave()
    upcoming?.activate?.()
    warm()
    // Keep the previous title during the gap. Next still means the upcoming scene.
    timer = setTimeout(() => select(cursor + 1, 0), 900)
  }
  async function play(id, actor) {
    if (!ready()) return stop()
    controller = upcoming?.controller ?? new AbortController()
    const { signal } = controller
    const group = previewCast(id, actor)
    // An explicit single act and the sequential playlist still play solo.
    const count = group?.length ?? (!id || id === 'random' ? castSize(Math.random()) : 1)
    const { scene, side } = picker.next(group?.[0] ?? id, count)
    const partner = !actor && id === 'duet' && side === 'right' ? 'elf-juggle' : group?.[1]
    const duo = partner && scenes.find((s) => s.id === partner)
    let staged = false
    const following = cursor >= 0 ? scenes[cursor + 1] : undefined
    // Keep an outer guard for the module import or a stalled animation.
    // Only the current request can extend it while a transfer is active.
    let duration = scene.duration
    function keepAlive(actual = 0) {
      if (signal.aborted) return
      duration = Math.max(duration, actual)
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (signal.aborted) return
        if (id && !staged) onTimeout?.(scene)
        finish()
      }, duration + 20000)
    }
    function onStage() {
      staged = true
      if (!following || signal.aborted || !prepare) return
      // Give the entrance and rapid skips priority. Never warm a second
      // live renderer on top of a 3D guest sharing this canvas.
      if (scene.kind === '3d' && following.kind === '3d') return
      clearTimeout(ahead)
      ahead = setTimeout(() => {
        if (!signal.aborted) warm(true)
      }, 1000)
    }
    keepAlive()
    try {
      upcoming?.activate?.()
      const resources = upcoming?.resources
      upcoming = null
      await render(scene, side, signal, resources, {
        keepAlive,
        requested: !!id,
        onStage,
        following,
        count,
        duo,
      })
    } catch (error) {
      if (!signal.aborted) console.warn('Winter scene skipped', scene.id, error)
    }
    if (!signal.aborted) finish()
  }
  return {
    start(id, actor) {
      if ((id === 'trio' || id === 'duet') && !previewCast(id, actor)) return
      if (!id) return stop()
      if (id === 'playlist') return select(0, 0)
      cancel()
      cursor = -1
      showIndex(cursor)
      play(id, actor)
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
