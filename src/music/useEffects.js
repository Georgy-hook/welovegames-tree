import { useSyncExternalStore } from 'react'
import { getMix, setMix, subscribeMix } from './mix.js'

const setEnabled = (on) => setMix('enabled', on)
const readEnabled = () => getMix().enabled

// The game and shop only need to re-render when a switch actually changes.
export function useEffects(channel) {
  const enabled = useSyncExternalStore(subscribeMix, readEnabled, readEnabled)
  const readChannel = () => getMix()[channel] > 0
  const audible = useSyncExternalStore(subscribeMix, readChannel, readChannel)
  return { enabled, setEnabled, sound: enabled && audible }
}

export function useMix() {
  return useSyncExternalStore(subscribeMix, getMix, getMix)
}
