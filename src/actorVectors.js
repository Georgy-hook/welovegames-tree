export const vectors = 'YOLKI_vectors_v1'

// Only a predictor. The stored integer residual restores the exact float bits.
// Fixed IEEE-754 operations keep the result identical across JS engines.
const bits = new Uint32Array(1)
const scalar = new Float32Array(bits.buffer)
export function predict(b, c) {
  bits[0] = b
  const y = scalar[0]
  bits[0] = c
  const z = scalar[0]
  const square = Math.max(0, 1 - y * y - z * z)
  let x = 1
  for (let k = 0; k < 5; k++) x = (x + square / x) * 0.5
  scalar[0] = x
  return bits[0]
}

export function unpack(bytes, { count, unique, normal, unsigned }) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > 65535 ||
    !Number.isInteger(unique) ||
    unique < 1 ||
    unique > count ||
    bytes.length !== count + 2 * (count - unique) + 12 * unique
  )
    throw new Error('Invalid vector stream')
  const out = new Uint32Array(3 * count)
  const base = count + 2 * (count - unique)
  let ref = count
  let next = 0
  function word(lane) {
    const i = base + lane * 4 * unique + next
    const code =
      bytes[i] | (bytes[i + unique] << 8) | (bytes[i + 2 * unique] << 16) | (bytes[i + 3 * unique] << 24)
    return (code >>> 1) ^ -(code & 1)
  }
  let a = 0,
    b = 0,
    c = 0
  for (let i = 0; i < count; i++) {
    const j = 3 * i
    if (bytes[i] & 128) {
      const distance = bytes[ref] | (bytes[ref + 1] << 8)
      ref += 2
      if (!distance || distance > i || ref > base) throw new Error('Invalid vector reference')
      const from = j - 3 * distance
      out[j] = out[from]
      out[j + 1] = out[from + 1]
      out[j + 2] = out[from + 2]
    } else {
      if (next >= unique) throw new Error('Invalid vector count')
      b = (b + word(1)) | 0
      c = (c + word(2)) | 0
      a = ((normal ? predict(b, c) : a) + word(0)) | 0
      next++
      out[j] = a
      out[j + 1] = b
      out[j + 2] = c
    }
  }
  if (next !== unique) throw new Error('Truncated vector stream')
  if (unsigned) {
    for (let i = 0; i < count; i++) {
      const j = i * 3,
        tag = bytes[i]
      const k = (tag >> 3) & 3
      if (k === 3) throw new Error('Invalid vector permutation')
      const first = out[j]
      out[j] = out[j + k]
      out[j + k] = first
      out[j] ^= tag << 31
      out[j + 1] ^= (tag >> 1) << 31
      out[j + 2] ^= (tag >> 2) << 31
    }
  }
  return out.buffer
}

export function vectorPlugin(parser) {
  return {
    name: vectors,
    loadBufferView(index) {
      const view = parser.json.bufferViews[index]
      const ext = view.extensions?.[vectors]
      if (!ext) return null
      return parser.getDependency('buffer', 0).then((buffer) => {
        if (view.byteLength !== ext.count * 12) throw new Error('Invalid vector size')
        return unpack(new Uint8Array(buffer, ext.byteOffset, ext.byteLength), ext)
      })
    },
  }
}
