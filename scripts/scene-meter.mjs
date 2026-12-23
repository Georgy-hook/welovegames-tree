// Install in the measured tab. A Three.js pass may only clear the buffer
// or may submit dozens of meshes. Count one nonempty draw per animation
// frame, never the clear, shader warm-up or final transparent canvas.
export function installSceneMeter() {
  // Clip each task's blocking portion to the time window being reported.
  window.blockedTime = (tasks, from, until) =>
    Math.round(
      tasks.reduce(
        (sum, [start, duration]) =>
          sum + Math.max(0, Math.min(start + duration, until) - Math.max(start + 50, from)),
        0,
      ),
    )
  window.observePoses = (canvas, poses) => {
    // Never call getContext before the real renderer selects its attributes.
    const gl = WebGL2RenderingContext.prototype
    let sampled
    for (const key of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const draw = gl[key]
      const count = key.includes('Arrays') ? 2 : 1
      gl[key] = function (...args) {
        if (
          this.canvas === canvas &&
          args[count] &&
          sampled !== document.timeline.currentTime &&
          canvas.dataset.model
        ) {
          sampled = document.timeline.currentTime
          poses.push(performance.now())
        }
        draw.apply(this, args)
      }
    }
  }
  window.watchFlakes = () => {
    let last = new Map()
    const result = { samples: 0, moving: 0, stopped: 0, minimum: Infinity }
    function sample() {
      const current = new Map()
      const targets = new Set()
      let common = 0,
        advancing = 0
      const snow = document.querySelector('.falling-snow')
      for (const animation of snow?.getAnimations({ subtree: true }) ?? []) {
        const node = animation.effect?.target
        if (!node?.naturalWidth || animation.playState !== 'running' || animation.currentTime == null)
          continue
        targets.add(node)
        current.set(animation, animation.currentTime)
        if (!last.has(animation)) continue
        common++
        if (animation.currentTime > last.get(animation)) advancing++
      }
      result.minimum = Math.min(result.minimum, targets.size)
      result.samples++
      // A new flight replaces a finished animation. Compare the clocks
      // only for animations which survived the sampling interval.
      if (common && advancing) result.moving++
      if (common && !advancing) result.stopped++
      last = current
    }
    sample()
    const timer = setInterval(sample, 1600)
    return () => {
      clearInterval(timer)
      return result
    }
  }
  window.snowInMotion = () => {
    const snow = document.querySelector('.falling-snow')
    if (!snow) return 0
    // A flake may have a second animation during a gust. Count individual
    // targets, not animations. A pattern must actually have arrived.
    const active = new Set()
    for (const animation of snow.getAnimations({ subtree: true })) {
      const node = animation.effect?.target
      if (animation.playState === 'running' && node?.naturalWidth) active.add(node)
    }
    return active.size
  }
}

// First and last are insufficient if a model vanishes between snapshots.
// Integrate complete intervals, bounded by the actual guest's lifetime.
export function fullTreeInterval(guest, size) {
  let complete = 0,
    poses = 0
  const samples = guest.coverage
  for (const [i, [at, solid, printed]] of samples.entries()) {
    if (solid !== size || printed !== size) continue
    const a = Math.max(guest.started, at)
    const b = Math.min(guest.ended, samples[i + 1]?.[0] ?? guest.ended)
    if (b <= a) continue
    complete += b - a
    poses += guest.poses.filter((t) => t >= a && t < b).length
  }
  const elapsed = (t) => (t == null ? null : Math.round(t - guest.started))
  return {
    firstSolidMs: elapsed(samples.find(([, count]) => count === size)?.[0]),
    firstPrintedMs: elapsed(
      samples.find(([, count, printed]) => count === size && printed === size)?.[0],
    ),
    completeMs: Math.round(complete),
    fullTreeHz: complete ? +((1000 * poses) / complete).toFixed(2) : null,
    solidAtEnd: samples.findLast(([at]) => at <= guest.ended)?.[1] ?? 0,
    printedAtEnd: samples.findLast(([at]) => at <= guest.ended)?.[2] ?? 0,
  }
}
