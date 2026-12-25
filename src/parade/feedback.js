import { treeCue } from './treeEffects.js'

// One performance owns both its cue history and its abort signal. Keep
// sounds on the painted scene clock even when a model switches to frames.
export function sceneFeedback(stage, playFx) {
  const heard = new Set()
  let fired = false
  let latest = -Infinity
  let last = -Infinity
  let pending
  let steps = 0

  // Actors work in entrance-relative coordinates. The footprint callback
  // below already receives the mirrored position on the snow.
  function once(name, x, volume = 0.8, rate = 1, key = name) {
    if (heard.has(key)) return
    heard.add(key)
    if (x >= 0 && x <= stage.w)
      pending = { name, x: stage.side === 'right' ? stage.w - x : x, volume, rate }
  }

  function cue(type, at, sound, x = stage.stop) {
    if (fired || stage.p < at) return
    fired = true
    if (sound) once(sound, x)
    treeCue(stage.game, type, stage.side, stage.signal, stage.id)
  }

  function screenX(x) {
    const field = stage.game?.fieldCamera
    return field ? field.x + x * field.scale : x
  }

  function impact(key, x, height, opacity) {
    // Only the loaded foot. Suppress the cane, trailing paws, sliding
    // blades, rolling props and steps behind the middle of the canopy.
    const boot = key === 'model-left' || key === 'model-right'
    const jump = height > stage.size * 0.45
    const tree = stage.game?.fieldCamera?.plant
    const centre = tree ? tree.left + tree.width / 2 : stage.w / 2
    if (
      pending ||
      (!boot && key !== 'hero' && key !== 'kitten' && key !== 'bunny' && !(key === 'skater' && jump)) ||
      opacity < 0.42 ||
      x < 0 ||
      x > stage.w ||
      Math.abs(screenX(x) - centre) < (tree?.width ?? stage.treeWidth) * 0.26 ||
      stage.time - last < (jump ? 0.25 : boot ? 0.35 : 0.55)
    )
      return
    const volume = boot ? 0.72 : jump ? 0.6 : key === 'kitten' ? 0.28 : 0.38
    const rate = (boot ? 0.91 : jump ? 1 : 1.12) + (steps++ % 2) * 0.055
    pending = { name: jump ? 'land' : 'step', x, volume: volume * opacity, rate }
  }

  // An action can replace a footstep on the same frame. Consume even
  // silent cues on seeks, initial poses and resize repaints, never queue
  // them for a later frame.
  function commit(visible) {
    const sound = pending
    pending = undefined
    const delta = stage.time - latest
    latest = Math.max(latest, stage.time)
    if (!sound || !visible || !(delta > 0 && delta <= 0.15) || stage.signal.aborted) return
    const { name, x, volume, rate } = sound
    const position = screenX(x)
    if (position < 0 || position > stage.w) return
    last = stage.time
    playFx(name, {
      scope: 'scene',
      signal: stage.signal,
      volume,
      rate,
      pan: (position / stage.w - 0.5) * 0.88,
    })
  }
  return { once, cue, impact, commit }
}
