import { useLayoutEffect, useRef, useState } from 'react'
import { treeLimit } from '../../shared/ornaments.mjs'
import { stages } from './stages.js'
import { wavePeriod } from './growth.js'

// The final stage has all 28 tiers. Feeding still extends its branches, but
// several live updates can land while a single growth wave is in flight.
// Counters and new toys are always live. Hold only overlapping extensions
// until a pause or the next light sweep. A new tier of hooks wins immediately.
const mature = stages.at(-1).from
export const growthDelay = (elapsed) => Math.max(0, Math.min(280, wavePeriod - elapsed))
export const canHoldGrowth = (pose, height, count) =>
  pose != null && pose < height && count <= treeLimit(pose)

// At the start of a rush the first few feeds often arrive without
// ornaments. Always show the first one, then let its zoom breathe. A
// shipment needing new hooks interrupts the wait, as does a reset.
export function useSharedGrowth(key, height, items, crowded) {
  const follow = key === 'world' && (crowded || (height >= mature && items.length >= 60))
  const last = useRef(null)
  const [wake, show] = useState(null)
  const pose = last.current
  const hold =
    follow &&
    wake !== height &&
    canHoldGrowth(pose?.height, height, items.length) &&
    growthDelay(performance.now() - pose.at) > 0
  useLayoutEffect(() => {
    if (!follow) {
      last.current = null
      return
    }
    const previous = last.current
    if (previous?.height === height) return
    if (!hold) {
      last.current = { height, at: previous ? performance.now() : -Infinity }
      return
    }
    const timer = setTimeout(() => show(height), growthDelay(performance.now() - previous.at))
    return () => clearTimeout(timer)
  }, [follow, hold, height])
  return hold ? pose.height : height
}
