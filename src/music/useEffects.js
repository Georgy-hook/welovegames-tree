import { useSyncExternalStore } from 'react'
import { getMix, setMix, subscribeMix } from './mix.js'
const setEnabled = (on) => setMix('enabled', on)
export function useEffects() {
  return { ...useSyncExternalStore(subscribeMix, getMix, getMix), setEnabled }
}
