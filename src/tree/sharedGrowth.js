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

export function useSharedGrowth(key, height, items) {
  const dense = key === 'world' && height >= mature && items.length >= 60
  const [pose, setPose] = useState(null)
  const last = useRef(-Infinity)
  const hold = dense && canHoldGrowth(pose, height, items.length)
  useLayoutEffect(() => {
    if (!dense) {
      last.current = -Infinity
      if (pose != null) setPose(null)
      return
    }
    if (height === pose) return
    const commit = () => {
      if (pose != null) last.current = performance.now()
      setPose(height)
    }
    const wait = hold && growthDelay(performance.now() - last.current)
    if (!wait) return commit()
    const timer = setTimeout(commit, wait)
    return () => clearTimeout(timer)
  }, [dense, hold, height, pose])
  return hold ? pose : height
}
