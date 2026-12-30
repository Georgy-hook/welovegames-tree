import { arc, clamp, ease } from './math.js'

// This is part of the current performance, with the same clock and projection.
// Only an actual landing, step or skate stroke can displace powder. The marks
// stay on the ground as the actor moves away, including after a change of gait.
export function snowTracks(onImpact, onPress) {
  const feet = new Map()
  const marks = []
  const lifetime = 0.89

  function touch(key, time, x, y, width, lift, opacity) {
    // Thin cane tips and tiny distant props press the surface but do not
    // kick up a separate plume. A footprint belongs to one foot, not both.
    if (opacity < 0.3 || width < 5 || key === 'model-cane' || key.endsWith('-other')) return 0
    const foot = feet.get(key)
    if (!foot || time < foot.time || time - foot.time > 0.25) {
      feet.set(key, { time, x, high: lift, last: time, start: x, strength: 0 })
      return 0
    }
    const distance = x - foot.start
    // Heel approach is still a swing, even a fraction of a pixel above
    // the ground. Both the rig and its fallback provide an exact zero.
    const loaded = key === 'model-left' || key === 'model-right' ? lift <= 0 : lift < width * 0.035
    const landed = foot.high > width * 0.08 && loaded
    const stepped =
      lift < 0.5 &&
      Math.abs(distance) > width * 0.95 &&
      ['skater', 'hero', 'model', 'kitten', 'drift', 'snow'].includes(key)
    if ((landed || stepped) && time - foot.last > 0.21) {
      const strength = landed ? 0.45 + 0.55 * clamp(foot.high / width) : key === 'skater' ? 0.49 : 0.36
      // A runner, a rolling snowball and the second paw can fill four
      // slots before the first track fades. Reuse an expired footprint
      // first, never slide a visible one to the next landing.
      let next = marks.findIndex((mark) => time - mark.time >= lifetime)
      if (next < 0) next = marks.length
      marks[next] = {
        x,
        y,
        width,
        strength: strength * opacity,
        direction: Math.sign(x - foot.x || distance) || 1,
        time,
      }
      onPress?.(key, marks[next], foot.high)
      foot.last = time
      foot.strength = strength
      foot.start = x
      onImpact?.(key, x, foot.high, opacity, y)
    }
    foot.x = x
    foot.time = time
    foot.high = loaded ? 0 : Math.max(foot.high, lift)
    return foot.strength * (1 - ease((time - foot.last) / 0.24))
  }

  function paint(time, draw) {
    marks.forEach(({ x, y, width, strength, direction, time: born }, i) => {
      const age = time - born
      if (age < 0 || age > lifetime) return
      const t = age / 0.38
      if (t < 1) {
        const d = width * (0.44 + 0.62 * ease(t * 1.6)) * (0.7 + 0.44 * strength)
        draw(
          'puff' + i,
          'powder',
          x - direction * d * (0.32 + t * 0.23),
          y - d * (0.19 + 0.16 * arc(t)),
          d,
          strength * 0.84 * (1 - ease(t)),
          direction,
        )
      }
      draw('mark' + i, 'hollow', x, y, width * 1.07, strength * (1 - ease(age / lifetime)), direction)
    })
  }
  function clear() {
    feet.clear()
    marks.length = 0
  }
  return { touch, paint, clear }
}
