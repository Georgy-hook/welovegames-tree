import { arc, clamp, ease } from './math.js'

// This is part of the current performance, with the same clock and projection.
// Only an actual landing, step or skate stroke can displace powder. The marks
// stay on the ground as the actor moves away, including after a change of gait.
export function snowTracks() {
  const feet = new Map()
  const marks = []
  let next = 0

  function touch(key, time, x, y, width, lift, opacity) {
    if (opacity < 0.3 || width < 7) return
    const foot = feet.get(key)
    if (!foot || time < foot.time || time - foot.time > 0.25) {
      feet.set(key, { time, x, high: lift, last: time, start: x })
      return
    }
    const distance = x - foot.start
    const landed = foot.high > width * 0.11 && lift < width * 0.035
    const stepped =
      lift < 0.5 &&
      Math.abs(distance) > width * 0.85 &&
      ['skater', 'hero', 'model', 'kitten', 'drift', 'snow'].includes(key)
    if ((landed || stepped) && time - foot.last > 0.21) {
      const strength = landed ? 0.63 + 0.37 * clamp(foot.high / width) : key === 'skater' ? 0.59 : 0.36
      marks[next] = {
        x,
        y,
        width,
        strength: strength * opacity,
        direction: Math.sign(x - foot.x || distance) || 1,
        time,
      }
      next = (next + 1) % 4
      foot.last = time
      foot.start = x
    }
    foot.x = x
    foot.time = time
    foot.high = lift <= 0.5 ? 0 : Math.max(foot.high, lift)
  }

  function paint(time, draw) {
    marks.forEach(({ x, y, width, strength, direction, time: born }, i) => {
      const age = time - born
      if (age < 0 || age > 0.89) return
      const t = age / 0.38
      if (t < 1) {
        const d = width * (0.44 + 0.62 * ease(t * 1.6)) * (0.7 + 0.44 * strength)
        draw(
          'puff' + i,
          'powder',
          x - direction * d * (0.32 + t * 0.23),
          y - d * (0.19 + 0.16 * arc(t)),
          d,
          strength * (1 - ease(t)),
          direction,
        )
      }
      draw('mark' + i, 'hollow', x, y, width * 0.91, strength * 0.6 * (1 - ease(age / 0.89)), direction)
    })
  }
  function clear() {
    feet.clear()
    marks.length = next = 0
  }
  return { touch, paint, clear }
}
