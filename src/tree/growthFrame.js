import { useLayoutEffect, useRef } from 'react'
import { motionAllowed } from '../motion.js'

// The camera leaves 4% of each increment under the trunk. Scaling about
// the 96% line keeps that snow contact in the same place throughout the zoom.
// Use the same compositor animation for private and public feedings. Reflow
// once at the destination so even a fast double tap grows from the visible
// crest, without rebuilding the glass, gifts and light positions each frame.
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
      (key === 'world' || (key === 'my' && !old.detail)) &&
      key === old.key &&
      !detail &&
      // A room can outgrow a close-up. Unfold the larger overview from
      // the last visible size when the player releases that zoom.
      (old.detail || old.height < height) &&
      old.size < size &&
      motionAllowed() &&
      node.animate
    let from = old.size
    const shade = node.closest('.game')?.querySelector('.fir-shadow')
    if (old.zoom) {
      const t = old.zoom.effect?.getComputedTiming().progress ?? 1
      from += (1 - t) * (old.from - old.size)
      old.zoom.cancel()
      old.cast?.cancel()
      old.pool?.cancel()
      if (shade) delete shade.growth
      delete node.dataset.growing
    }
    if (!grow) return
    node.dataset.growing = ''
    next.from = from
    const base = node.hasAttribute('data-field-scale') ? size : 1
    const timing = {
      duration: 480,
      easing: 'ease',
    }
    const zoom = node.animate([{ scale: (base * from) / size }, { scale: base }], timing)
    const pulse = [{ scale: from / size }, { scale: 1 }]
    next.cast = shade?.animate(pulse, timing)
    next.pool = shade?.parentElement?.querySelector('.fir-pool')?.animate(pulse, timing)
    if (shade) shade.growth = { motion: next.cast, from: from / size }
    next.zoom = zoom
    zoom.oncancel = zoom.onfinish = () => {
      if (prior.current !== next) return
      next.zoom = null
      next.cast = next.pool = null
      if (shade) delete shade.growth
      delete node.dataset.growing
    }
  }, [ref, key, height, size, detail])
}
