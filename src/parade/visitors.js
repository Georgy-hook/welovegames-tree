import { ease, mix, arc } from './math.js'

export const visitors = {
  'keeper-hello': [],
  'keeper-tea': [],
  'keeper-window': [],
  'georgy-toast': ['cloud'],
  'georgy-look': ['cloud', 'top-gold'],
  'georgy-nod': ['cloud', 'heart-toy'],
}

function keeper(s) {
  const { id, time, w, h, floor, stop, model } = s
  const size = Math.min(236, h * 0.45, w * 0.39)
  if (id === 'keeper-window') {
    // The Window animation crosses in profile and turns to face the viewer.
    const x = mix(mix(-size * 0.32, stop, ease(time / 3.6)), w + size * 0.33, ease((time - 7.5) / 3.65))
    model(x, floor - size * 0.43, size, time)
    s.cue('wave', 0.36)
    return
  }
  const tea = id === 'keeper-tea'
  const enter = ease((time - 0.5) / 3)
  const leave = ease((time - (tea ? 11.8 : 8.8)) / 3.75)
  const near = enter - leave
  const tall = size * (0.55 + 0.45 * near)
  const x = mix(-size * 0.26, stop, near)
  const y = mix(h * 0.665, floor, near) - tall * 0.43
  const toward = 0.8 * (1 - ease((time - 2.25) / 1.2)) + 0.89 * ease((time - (tea ? 11 : 8)) / 1.3)
  model(x, y, tall, time, toward)
  s.cue(tea ? 'warm' : 'bells', tea ? 0.43 : 0.345)
}

function georgy(s) {
  const { id, p, time, w, h, stop, prop, model } = s
  const tall = Math.min(256, w * 0.405, h * 0.49)
  const arrive = ease(p / 0.25)
  const leave = ease((p - 0.74) / 0.26)
  const x = mix(mix(-tall * 0.55, stop, arrive), w + tall * 0.62, leave)
  const distance = arrive - leave
  const size = tall * (0.77 + 0.23 * distance)
  const y = mix(h * 0.3, h * 0.606, distance) + size * 0.028 * Math.sin(time * 2.35)
  prop('ride', 'cloud', x, y + size * 0.535, size * 0.78, -3 * Math.cos(time * 2.35))
  const turn = 0.24 * Math.sin(time * 1.03)
  if (id === 'georgy-toast') {
    model(x, y, size, time - 1.96, turn)
    s.cue('warm', 0.424)
  } else if (id === 'georgy-look') {
    const fly = (p - 0.218) / 0.52
    for (let i = 0; i < 5; i++) {
      const q = fly - 0.029 * i
      const shine = ease(q / 0.13) * ease((1 - q) / 0.16)
      prop(
        'comet' + i,
        'top-gold',
        mix(-size * 0.2, w + size * 0.2, q),
        h * (0.27 - 0.18 * arc(q)),
        size * (0.32 - i * 0.052),
        285 * q,
        shine * (1 - i * 0.17),
      )
    }
    model(x, y, size, (time - 2.14) * 0.76, turn - 0.16, -0.1 * arc((p - 0.24) / 0.42))
    s.cue('star', 0.46)
  } else {
    model(x, y, size, time - 1.95, turn)
    for (let i = 0; i < 3; i++) {
      const q = (p - 0.274 - 0.09 * i) / 0.34
      const dx = size * (0.29 + 0.17 * Math.sin(q * 4 + i))
      prop(
        'thanks' + i,
        'heart-toy',
        x + dx,
        y + size * (0.02 - 0.62 * q),
        size * (0.21 + 0.014 * i),
        20 * Math.sin(q * 5),
        arc(q),
      )
    }
    s.cue('wave', 0.38)
  }
}

export function playVisitors(s) {
  if (s.actor === 'keeper') keeper(s)
  else georgy(s)
}
