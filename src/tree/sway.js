import { motionAllowed } from '../motion.js'

// Small-angle pendulum in real time. Time, damping and effective string length
// determine the motion. There is no render loop or React update while at rest.
export function deflection(seconds, length, speed, drag = 2.65, initial = 0) {
  const frequency = Math.sqrt(9.81 / length - drag * drag)
  const phase = frequency * seconds
  return (
    Math.exp(-drag * seconds) *
    (initial * Math.cos(phase) + ((speed + drag * initial) / frequency) * Math.sin(phase))
  )
}

const active = new WeakMap()
export function pendulumAngle({ motion, angles, start }, now) {
  if (motion?.playState === 'finished' || motion?.playState === 'idle') return null
  const i = (motion ? (motion.currentTime ?? 0) : Math.max(0, now - start)) * 0.03
  if (i < 0 || i >= angles.length - 1) return null
  const lower = Math.floor(i)
  return angles[lower] + (angles[lower + 1] - angles[lower]) * (i - lower)
}

export function currentAngle(element) {
  const prior = active.get(element.querySelector('.bauble'))
  return prior ? (pendulumAngle(prior) ?? 0) : 0
}

export function nudge(element, velocity = 1.35, cause) {
  if (!element || !motionAllowed() || cause?.signal?.aborted) return
  const target = element.querySelector('.bauble')
  if (!target || !target.animate) return
  const shape = element.dataset.shape
  const length = shape === 'drop' ? 0.147 : shape === 'heart' ? 0.112 : shape === 'star' ? 0.087 : 0.102
  // A second touch changes velocity at the current angle. Read the
  // animation's clock, never layout, to interpolate the displayed pose.
  const throwImpulse = cause?.kind === 'turn' && !cause.chain
  const prior = active.get(target)
  let initial = 0
  if (prior) {
    const index = (prior.motion.currentTime ?? 0) * 0.03
    if (prior.motion.playState !== 'idle' && index >= 0 && index < prior.angles.length - 1) {
      const i = Math.floor(index)
      const delta = prior.angles[i + 1] - prior.angles[i]
      initial = prior.angles[i] + delta * (index - i)
      // A wrist flick sets the release velocity. Don't add a second
      // impulse from hovering over the same ornament just before grabbing.
      if (!throwImpulse) velocity += delta * 30
    }
    prior.motion.cancel()
  }
  const limit = cause?.kind === 'wind' ? 1.78 : 1.35
  const speed = Math.max(-limit, Math.min(limit, velocity))
  const angles = []
  // A projected print moves with the GLB. A plain timeline keeps the
  // same cancellable clock without parsing 55 invisible CSS transforms.
  const projected = element.hasAttribute?.('data-projected') || target.classList?.contains('bauble-live')
  const frames = []
  const samples = throwImpulse ? 36 : 54
  const damping = throwImpulse ? 3.9 : 2.65
  for (let i = 0; i <= samples; i++) {
    const theta =
      i === samples
        ? 0
        : Math.max(-0.14, Math.min(0.14, deflection(i / 30, length, speed, damping, initial)))
    angles.push(theta)
    if (!projected)
      frames.push({
        filter: 'brightness(' + (1 + theta * 1.15) + ')',
        transform:
          'rotateZ(' + theta + 'rad) rotateY(' + theta * 1.6 + 'rad) rotateX(' + theta * 0.48 + 'rad)',
      })
  }
  const motion = target.animate(frames, { duration: (samples * 1000) / 30, easing: 'linear' })
  active.set(target, { motion, angles })
  // Both renderers use one pendulum clock, including reversals and cancellations.
  element.dispatchEvent?.(
    new CustomEvent('fir-swing', {
      bubbles: true,
      detail: { id: element.dataset.ornament, motion, angles, cause },
    }),
  )
  const cancel = () => motion.cancel()
  const signal = cause?.signal
  signal?.addEventListener('abort', cancel, { once: true })
  motion.onfinish = motion.oncancel = () => {
    signal?.removeEventListener('abort', cancel)
    if (active.get(target)?.motion === motion) active.delete(target)
  }
  return motion
}
