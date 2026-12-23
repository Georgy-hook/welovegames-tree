import { predict, unpack } from '../src/actorVectors.js'

export function packVectors(raw, normal, unsigned) {
  const count = raw.length / 12
  const data = new Uint32Array(raw.buffer, raw.byteOffset, 3 * count)
  const tags = Buffer.alloc(count)
  const refs = []
  const dictionary = new Map()
  const words = []
  let x = 0,
    y = 0,
    z = 0
  for (let i = 0; i < count; i++) {
    let a = data[i * 3],
      b = data[i * 3 + 1],
      c = data[i * 3 + 2]
    if (unsigned) {
      tags[i] = (a >>> 31) | ((b >>> 31) << 1) | ((c >>> 31) << 2)
      a &= 0x7fffffff
      b &= 0x7fffffff
      c &= 0x7fffffff
      if (b > a && b >= c) {
        ;[a, b] = [b, a]
        tags[i] |= 8
      } else if (c > a) {
        ;[a, c] = [c, a]
        tags[i] |= 16
      }
    }
    const key = a + ',' + b + ',' + c
    const prev = dictionary.get(key)
    dictionary.set(key, i)
    if (prev != null) {
      tags[i] |= 128
      const distance = i - prev
      refs.push(distance & 255, distance >>> 8)
      continue
    }
    words.push(a - (normal ? predict(b, c) : x), b - y, c - z)
    x = a
    y = b
    z = c
  }
  const unique = words.length / 3
  const lanes = Buffer.alloc(words.length * 4)
  for (let i = 0; i < words.length; i++) {
    const code = (words[i] << 1) ^ (words[i] >> 31)
    for (let j = 0; j < 4; j++) lanes[(4 * (i % 3) + j) * unique + Math.floor(i / 3)] = code >>> (8 * j)
  }
  const bytes = Buffer.concat([tags, Buffer.from(refs), lanes])
  const meta = { count, unique, normal, unsigned }
  if (!raw.equals(Buffer.from(unpack(bytes, meta)))) throw new Error('Vector round trip failed')
  return { bytes, meta }
}
