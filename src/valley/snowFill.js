import { ease } from '../parade/math.js'

// One unit buries a fresh print. Integrate changes in the weather at the
// instant they happen, even between frames, or while the tab is hidden.
// Moving the lighting dial or hiding snow particles never rewinds the ground.
export const fillSeconds = { clear: 12, fog: 9, snow: 5, blizzard: 1.8 }
export const snowPressure = (cover) => 1 - ease((cover - 0.035) / 0.965)
const seconds = () => performance.now() / 1000
const fields = new WeakMap()

export function createSnowFill(weather, since = 0) {
  let duration = fillSeconds[weather] ?? fillSeconds.snow
  let base = 0
  const animations = new Set()
  function total(now = seconds()) {
    return base + Math.max(0, now - since) / duration
  }
  return {
    total,
    seed: 0,
    revision: 0,
    residual: [],
    get duration() {
      return duration
    },
    change(next, now = seconds()) {
      const life = fillSeconds[next] ?? fillSeconds.snow
      if (life === duration) return
      base = total(now)
      since = now
      duration = life
      for (const fade of animations) fade.updatePlaybackRate(1 / duration)
    },
    // The recovery panorama uses the same clock, including for prints made
    // before a WebGL context loss. Only the transient dust uses real seconds.
    fade(node, mark, opacity) {
      const elapsed = total() - mark.cover
      if (elapsed >= 1) return
      const animation = node.animate(
        [{ opacity }, { opacity, offset: 0.035, easing: 'cubic-bezier(.333,0,.667,1)' }, { opacity: 0 }],
        { duration: 1000, fill: 'both' },
      )
      animation.playbackRate = 1 / duration
      animation.currentTime = Math.max(0, elapsed) * 1000
      animations.add(animation)
      function remove() {
        animations.delete(animation)
        animation.onfinish = null
        animation.cancel()
        node.remove()
        mark.remove = null
      }
      mark.remove = animation.onfinish = remove
      return node
    },
  }
}

export function snowFill(game) {
  let field = fields.get(game)
  if (!field) {
    field = createSnowFill(game.dataset?.weather, seconds())
    fields.set(game, field)
  }
  return field
}
