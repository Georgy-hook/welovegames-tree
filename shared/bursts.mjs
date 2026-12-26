import { inflateSync } from 'fflate'

export const burstVersion = 1
export const burstLimit = 48 * 1024

// Counter-only broadcasts are sent more frequently than new decorations.
// The item count and tail ID still go through applyWorldDelta's gap check.
export function expandWorld(packet) {
  if (!Array.isArray(packet)) return expandBurst(packet)
  const [from, after, height, contribution, online] = packet
  if (
    packet.length !== 5 ||
    !Number.isSafeInteger(height) ||
    !Number.isSafeInteger(contribution) ||
    !Number.isSafeInteger(online)
  )
    return null
  return { from, after, height, contribution, online, items: [] }
}

// Decoding is synchronous to preserve ordering with edits, votes and
// acknowledgements. A bad batch follows the normal snapshot repair path.
export function expandBurst(packet) {
  if (typeof packet !== 'string') return packet
  const colon = packet.indexOf(':')
  if (colon < 1 || colon > 5 || packet.length > 30006) return null
  const length = Number(packet.slice(0, colon))
  if (!Number.isInteger(length) || length < 1 || length > burstLimit) return null
  try {
    const encoded = packet.slice(colon + 1)
    let compressed
    if (Uint8Array.fromBase64) compressed = Uint8Array.fromBase64(encoded)
    else {
      const raw = atob(encoded)
      compressed = new Uint8Array(raw.length)
      for (let i = 0; i < raw.length; i++) compressed[i] = raw.charCodeAt(i)
    }
    const result = inflateSync(compressed, { out: new Uint8Array(length + 1) })
    if (result.length !== length) return null
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(result))
  } catch {
    return null
  }
}
