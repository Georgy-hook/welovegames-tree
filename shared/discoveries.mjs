// The order is the save format. Append new entries without reusing bits.
export const discoveryKeys = Object.freeze([
  'feed',
  'place',
  'shape',
  'tinsel',
  'gift',
  'arcade',
  'together',
])

export function discoveryBit(key) {
  const index = discoveryKeys.indexOf(key)
  return index < 0 ? 0 : 1 << index
}

function mask(me) {
  const value = me?.discoveries
  return Number.isSafeInteger(value) && value >= 0 ? value & ((1 << discoveryKeys.length) - 1) : 0
}

export function hasDiscovery(me, key) {
  return (mask(me) & discoveryBit(key)) !== 0
}

export function discoveryCount(me) {
  let bits = mask(me)
  let count = 0
  while (bits) {
    bits &= bits - 1
    count++
  }
  return count
}
