// Previous panels change on the server after 520 ms. The finish is held
// on the client after settlement, so the ruby board can ring for longer.
const sweep = { start: 32, travel: 288, tail: 156 }
const finale = { start: 64, travel: 870, tail: 312 }
export const lightsFinishTime = finale.start + finale.travel + finale.tail + 54
export const lightSamples = ['lights-on', 'lights-off', 'lights-wave', 'lights-finale']

// Each end of a row is joined to the same column below. route[i] is the
// arrival order at lamp i, not a row-by-row list of button indices.
export function lightWave(size, final) {
  const { start, travel, tail } = final ? finale : sweep
  const route = Array.from({ length: size * size }, (_, i) =>
    Math.floor(i / size) % 2 ? i + size - 1 - 2 * (i % size) : i,
  )
  return { final, start, step: travel / (route.length - 1), tail, route }
}

export function lampChanges(before, after) {
  return after.map((lit, i) => (lit === before[i] ? undefined : lit ? 'on' : 'off'))
}

// Taps are projected by createLightInput. Restore and completion can
// only be known from an authoritative change on the same board.
export function lightFeedback(prev, g) {
  if (
    !prev ||
    prev.id !== g.id ||
    prev.level !== g.level ||
    g.silent ||
    prev.blocked ||
    prev.result ||
    prev.turn + 1 !== g.turn
  )
    return
  if (g.action === 'restore') return { changes: lampChanges(prev.lamps, g.lamps) }
  if (g.action === 'clear' && g.lamps.every(Boolean))
    return { wave: lightWave(g.size, g.result === 'win') }
}

// A mixed cross is a muted release and a higher glass tick, not five
// competing chimes. Place each near the centre of its changed bulbs.
export function playLampChanges(play, changes, g, at = performance.now()) {
  if (!play) return
  const mixed = changes.includes('off') && changes.includes('on')
  for (const bulb of ['off', 'on']) {
    let columns = 0,
      count = 0
    changes.forEach((value, i) => {
      if (value !== bulb) return
      columns += i % g.size
      count++
    })
    if (!count) continue
    const on = bulb === 'on'
    play(on ? 'light' : 'switch', {
      bulb,
      pressedAt: at,
      pan: (columns / count / (g.size - 1) - 0.5) * 0.76,
      rate: 0.94 + (g.level - 1) * 0.06 + Math.min(3, count - 1) * 0.02,
      volume: mixed ? (on ? 0.82 : 0.69) : 1,
      cue: mixed && on ? { at: at + 44, relative: true } : { at },
    })
  }
}
