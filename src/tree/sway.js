// Small-angle pendulum in real time. Time, damping and effective string length
// determine the motion. There is no render loop or React update while at rest.
export function deflection(seconds, length, speed, drag = 2.65) {
  const frequency = Math.sqrt(9.81 / length - drag * drag)
  return (speed / frequency) * Math.exp(-drag * seconds) * Math.sin(frequency * seconds)
}

const active = new WeakMap()
export function nudge(element, velocity = 1.35) {
  if (!element || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden) return
  const target = element.querySelector('.bauble')
  if (!target || !target.animate) return
  const shape = element.dataset.shape
  const length = shape === 'drop' ? 0.147 : shape === 'heart' ? 0.112 : shape === 'star' ? 0.087 : 0.102
  const speed = Math.max(-1.35, Math.min(1.35, velocity))
  const frames = []
  for (let i = 0; i <= 54; i++) {
    const theta = i === 54 ? 0 : deflection(i / 30, length, speed)
    frames.push({
      transform:
        'rotateZ(' + theta + 'rad) rotateY(' + theta * 1.6 + 'rad) rotateX(' + theta * 0.48 + 'rad)',
    })
  }
  active.get(target)?.cancel()
  const motion = target.animate(frames, { duration: 1800, easing: 'linear' })
  active.set(target, motion)
}
