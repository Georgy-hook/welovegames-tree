import { deflateRawSync } from 'node:zlib'
import { burstLimit } from '../shared/bursts.mjs'

// A bounded, public batch is compressed ONCE before the socket adapter
// fans it out. Acknowledgements, personal data and snapshots never use
// this path. Keep small/exceptionally large batches on their usual route.
export function compressBurst(packet) {
  // Most feeding bursts only advance these counters. Preserve the final
  // ID to catch a mismatched prefix. A lab or any new field uses the full
  // envelope, so the client never has to guess which metadata to retain.
  if (
    !Array.isArray(packet) &&
    !packet.items.length &&
    packet.height != null &&
    packet.contribution != null &&
    packet.online != null &&
    Object.keys(packet).length === 6
  )
    return [packet.from, packet.after, packet.height, packet.contribution, packet.online]
  const size = Array.isArray(packet) ? packet.length : packet.items.length
  if (size < 8 || size > 600) return packet
  const json = JSON.stringify(packet)
  if (json.length < 640 || json.length > burstLimit) return packet
  const bytes = Buffer.byteLength(json)
  if (bytes > burstLimit) return packet
  const payload = deflateRawSync(json, { level: 1 }).toString('base64')
  if (payload.length + 96 >= bytes || payload.length > 30000) return packet
  return bytes + ':' + payload
}
