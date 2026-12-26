import sharp from 'sharp'
import { crc32 } from 'node:zlib'
import { PAINT_MAX, PAINT_SIZE, PAINT_WIDTH } from '../shared/paint.mjs'

// libvips can decode just the first frame of an APNG, with pages unset.
// Walk the container chunks instead of searching compressed pixels for tags.
function staticRaster(data, png) {
  if (png) {
    if (data.toString('hex', 0, 8) !== '89504e470d0a1a0a') return false
  } else if (
    data.toString('latin1', 0, 4) !== 'RIFF' ||
    data.toString('latin1', 8, 12) !== 'WEBP' ||
    data.readUInt32LE(4) !== data.length - 8
  )
    return false
  let pos = png ? 8 : 12
  while (pos + 8 <= data.length) {
    const start = pos + (png ? 4 : 0)
    const type = data.toString('latin1', start, start + 4)
    if (png) {
      if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return false
      const size = data.readUInt32BE(pos)
      const end = pos + size + 12
      if (end > data.length || crc32(data.subarray(start, end - 4)) !== data.readUInt32BE(end - 4))
        return false
      pos = end
      if (type === 'IEND') return !size && pos === data.length
    } else {
      if (type === 'ANIM' || type === 'ANMF' || (type === 'VP8X' && data[pos + 8] & 2)) return false
      const size = data.readUInt32LE(pos + 4)
      pos += size + 8 + (size & 1)
    }
  }
  return !png && pos === data.length
}

function visible(rgba) {
  for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) return true
  return false
}

// Never pass through uploaded bytes, profiles or metadata. Only the pixels of a
// static, nonempty canvas survive. A single dot is enough to count as a drawing.
async function convert(url, width) {
  if (typeof url !== 'string' || url.length > PAINT_MAX) return
  const match = /^data:image\/(png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(url)
  if (!match) return
  const [, format, encoded] = match
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.toString('base64') !== encoded || !staticRaster(bytes, format === 'png')) return
  try {
    const image = sharp(bytes, {
      limitInputPixels: width * PAINT_SIZE,
      failOn: 'warning',
      ignoreIcc: true,
    })
    const meta = await image.metadata()
    if (meta.format !== format || meta.pages > 1 || meta.width !== width || meta.height !== PAINT_SIZE)
      return
    const { data, info } = await image
      .toColourspace('srgb')
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    if (info.width !== width || info.height !== PAINT_SIZE || info.channels !== 4 || !visible(data))
      return
    const canvas = sharp(data, { raw: { width, height: PAINT_SIZE, channels: 4 } })
    const lossless = await canvas.clone().webp({ lossless: true, effort: 2 }).toBuffer()
    // Very dense lossy WebP uploads can grow severalfold if re-encoded
    // losslessly. Keep transparent edges exact even on these rare canvases.
    if (format === 'png' || lossless.length <= PAINT_MAX * 0.75) return lossless
    return await canvas
      .webp({ quality: 92, alphaQuality: 100, smartSubsample: true, effort: 3 })
      .toBuffer()
  } catch {
    return
  }
}

// A burst of drawings should not leave hundreds of RGBA canvases waiting
// for WebP encoding. Queue the small data URLs and decode a few at a time.
let active = 0
const waiting = []
export async function renderPaint(url, surface = false) {
  if (typeof surface !== 'boolean') return
  if (active < 4) active++
  else await new Promise((resolve) => waiting.push(resolve))
  try {
    return await convert(url, surface ? PAINT_WIDTH : PAINT_SIZE)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}
