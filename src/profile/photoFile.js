import { AVATAR_SOURCE_BYTES, AVATAR_SOURCE_PIXELS } from '../../shared/avatar.mjs'

function dimensions(width, height) {
  if (!width || !height) return 'format'
  return width * height > AVATAR_SOURCE_PIXELS ? 'pixels' : null
}

function png(data) {
  if (
    data.byteLength < 33 ||
    data.getUint32(8) !== 13 ||
    data.getUint32(12) !== 0x49484452 || // IHDR
    data.getUint16(26) !== 0 ||
    data.getUint8(28) > 1
  )
    return 'format'
  const depth = data.getUint8(24)
  const color = data.getUint8(25)
  const valid = color === 0 ? [1, 2, 4, 8, 16] : color === 3 ? [1, 2, 4, 8] : [8, 16]
  if (![0, 2, 3, 4, 6].includes(color) || !valid.includes(depth)) return 'format'
  return dimensions(data.getUint32(16), data.getUint32(20))
}

function jpeg(data) {
  // Skip whole segments: EXIF can contain a separate thumbnail with its own SOF.
  let pos = 2
  while (pos + 4 <= data.byteLength) {
    if (data.getUint8(pos++) !== 0xff) break
    while (pos < data.byteLength && data.getUint8(pos) === 0xff) pos++
    if (pos + 3 > data.byteLength) break
    const marker = data.getUint8(pos++)
    if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xda)) break
    const size = data.getUint16(pos)
    if (size < 2 || pos + size > data.byteLength) break
    if (marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (size < 11 || size !== 8 + 3 * data.getUint8(pos + 7)) break
      const precision = data.getUint8(pos + 2)
      if (precision < 2 || precision > 16 || (marker === 0xc0 && precision !== 8)) break
      return dimensions(data.getUint16(pos + 5), data.getUint16(pos + 3))
    }
    pos += size
  }
  return 'format'
}

function webp(data) {
  if (data.getUint32(4, true) !== data.byteLength - 8) return 'format'
  const uint24 = (p) => data.getUint16(p, true) + (data.getUint8(p + 2) << 16)
  let canvasWidth, canvasHeight, animated
  for (let pos = 12; pos + 8 <= data.byteLength;) {
    const tag = data.getUint32(pos)
    const size = data.getUint32(pos + 4, true)
    const p = pos + 8
    pos = p + size + (size & 1)
    if (pos > data.byteLength) break
    if (tag === 0x56503858) {
      // VP8X
      if (p !== 20 || size !== 10) break
      canvasWidth = uint24(p + 4) + 1
      canvasHeight = uint24(p + 7) + 1
      const issue = dimensions(canvasWidth, canvasHeight)
      if (issue) return issue
      animated = data.getUint8(p) & 2
      continue
    }
    // An animated WebP is sized by its canvas, not the first subframe.
    if (tag === 0x414e4d46) return animated && size >= 16 ? null : 'format' // ANMF
    let width, height
    if (tag === 0x56503820) {
      // VP8 key frame
      if (size < 10 || data.getUint8(p) & 1 || uint24(p + 3) !== 0x2a019d) break
      width = data.getUint16(p + 6, true) & 0x3fff
      height = data.getUint16(p + 8, true) & 0x3fff
    } else if (tag === 0x5650384c) {
      // VP8L
      if (size < 5 || data.getUint8(p) !== 0x2f) break
      const bits = data.getUint32(p + 1, true)
      if (bits >>> 29) break
      width = (bits & 0x3fff) + 1
      height = ((bits >>> 14) & 0x3fff) + 1
    } else {
      if (!canvasWidth) break
      continue // ICC, alpha or other metadata
    }
    if (animated) break
    if (canvasWidth && (canvasWidth !== width || canvasHeight !== height)) break
    return dimensions(width, height)
  }
  return 'format'
}

// Only screen the declared raster before the browser allocates a decoded
// image. The decoder still validates the payload and reports its actual size.
export async function photoIssue(file) {
  if (file?.size > AVATAR_SOURCE_BYTES) return 'size'
  if (!Number.isSafeInteger(file?.size) || file.size < 12) return 'format'
  const mime = file.type?.toLowerCase()
  const generic = !mime || mime === 'application/octet-stream'
  if (!generic && !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) return 'format'
  try {
    const length = mime === 'image/png' ? Math.min(file.size, 33) : file.size
    const data = new DataView(await file.slice(0, length).arrayBuffer())
    if (data.byteLength !== length) return 'format'
    if (data.getUint32(0) === 0x89504e47 && data.getUint32(4) === 0x0d0a1a0a)
      return generic || mime === 'image/png' ? png(data) : 'format'
    if (data.getUint16(0) === 0xffd8) return generic || mime === 'image/jpeg' ? jpeg(data) : 'format'
    if (data.getUint32(0) === 0x52494646 && data.getUint32(8) === 0x57454250)
      return generic || mime === 'image/webp' ? webp(data) : 'format'
  } catch {
    // A mobile file picker can lose access to a temporary file.
  }
  return 'format'
}
