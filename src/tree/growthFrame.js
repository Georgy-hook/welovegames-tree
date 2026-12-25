import { useLayoutEffect, useRef } from 'react'
import { motionAllowed } from '../motion.js'

// The camera leaves 4% of each increment under the trunk. Scaling about
// the 96% line keeps that snow contact in the same place throughout the zoom.
// Lay out the new projection once so a growing crowd doesn't trigger hundreds
// of dependent layouts on every animation frame.
export function useGrowthFrame(ref, key, height, size, detail) {
  const prior = useRef({})
  useLayoutEffect(() => {
    const node = ref.current
    const old = prior.current
    if (old.zoom && key === old.key && size === old.size && detail === old.detail) {
      old.height = height
      return
    }
    const next = { key, height, size, detail }
    prior.current = next
    const grow =
      key === 'world' &&
      key === old.key &&
      !detail &&
      // A room can outgrow a close-up. Unfold the larger overview from
      // the last visible size when the player releases that zoom.
      (old.detail || old.height < height) &&
      old.size < size &&
      motionAllowed() &&
      node.animate
    let from = old.size
    if (old.zoom) {
      const t = old.zoom.effect?.getComputedTiming().progress ?? 1
      from += (1 - t) * (old.from - old.size)
      old.zoom.cancel()
      delete node.dataset.growing
    }
    if (!grow) return
    node.dataset.growing = ''
    next.from = from
    const zoom = node.animate([{ scale: from / size }, { scale: 1 }], {
      duration: 480,
      easing: 'ease',
    })
    next.zoom = zoom
    zoom.oncancel = zoom.onfinish = () => {
      if (prior.current !== next) return
      next.zoom = null
      delete node.dataset.growing
    }
  }, [ref, key, height, size, detail])
}
