import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { MeshoptEncoder } from 'meshoptimizer/encoder'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'

import { vectors } from '../src/actorVectors.js'
import { packVectors } from './pack-vectors.mjs'

const extension = 'KHR_meshopt_compression'
const align = (size) => Math.ceil(size / 4) * 4
const score = (data) =>
  brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 2 } }).length

function serialize(doc, binary) {
  // Preserve signed zero in Blender transforms.
  const json = Buffer.from(
    JSON.stringify(doc, (_, value) => (Object.is(value, -0) ? JSON.rawJSON('-0') : value)),
  )
  const end = 20 + align(json.length)
  const out = Buffer.alloc(end + 8 + binary.length)
  out.write('glTF')
  out.writeUInt32LE(2, 4)
  out.writeUInt32LE(out.length, 8)
  out.writeUInt32LE(end - 20, 12)
  out.write('JSON', 16)
  out.fill(32, 20, end)
  json.copy(out, 20)
  out.writeUInt32LE(binary.length, end)
  out.write('BIN\0', end + 4)
  binary.copy(out, end + 8)
  return out
}

function encode(raw, accessor, isIndex) {
  if (!accessor || accessor.sparse || accessor.byteOffset || raw.length < 1024) return
  const { count } = accessor
  if (!Number.isSafeInteger(count) || count <= 0) return
  const stride = raw.length / count
  if (isIndex ? ![2, 4].includes(stride) : stride % 4 || stride > 256) return
  // TRIANGLES can rotate the three indices. INDICES preserves the exact order.
  const mode = isIndex ? 'INDICES' : 'ATTRIBUTES'
  const bytes = MeshoptEncoder.encodeGltfBuffer(raw, count, stride, mode, 1)
  // Smooth data sometimes compresses better directly with HTTP Brotli.
  if (score(bytes) + 48 >= score(raw)) return
  const decoded = new Uint8Array(raw.length)
  MeshoptDecoder.decodeGltfBuffer(decoded, count, stride, bytes, mode)
  if (!raw.equals(decoded)) throw new Error('Meshopt round trip changed model bytes')
  return { bytes, mode, count, byteStride: stride }
}

// Only rewrite self-contained, two-chunk GLBs. An unfamiliar layout can be
// served unchanged at the variant URL and read by the same GLTFLoader.
export async function packModel(source, useVectors = false) {
  if (source.length < 28 || source.toString('ascii', 0, 4) !== 'glTF' || source.readUInt32LE(4) !== 2)
    return source
  const end = 20 + source.readUInt32LE(12)
  if (
    end + 8 > source.length ||
    source.toString('ascii', 16, 20) !== 'JSON' ||
    source.toString('ascii', end + 4, end + 8) !== 'BIN\0' ||
    end + 8 + source.readUInt32LE(end) !== source.length
  )
    return source
  const doc = JSON.parse(source.subarray(20, end))
  const bin = source.subarray(end + 8)
  if (
    doc.buffers?.length !== 1 ||
    doc.buffers[0].uri ||
    !doc.accessors ||
    !doc.bufferViews ||
    // The village stores some normals as normalized bytes. Compression
    // preserves their representation, padding and accessor metadata.
    doc.extensionsUsed?.some(
      (name) => name !== 'KHR_mesh_quantization' && !name.startsWith('KHR_materials_'),
    ) ||
    doc.bufferViews.some((view) => view.extensions || view.buffer !== 0)
  )
    return source

  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready])
  const indices = new Set(doc.meshes?.flatMap((mesh) => mesh.primitives.map((p) => p.indices)))
  const single = new Map()
  for (const [i, accessor] of doc.accessors.entries()) {
    const id = accessor.bufferView
    single.set(id, single.has(id) ? null : i)
  }

  const positions = new Set()
  const normals = new Set()
  if (useVectors) {
    for (const mesh of doc.meshes ?? []) {
      for (const p of mesh.primitives) {
        positions.add(p.attributes.POSITION)
        normals.add(p.attributes.NORMAL)
      }
    }
  }
  let hasVectors = false
  const parts = []
  const offsets = new Map()
  let size = 0
  let compressed = false
  for (const [i, view] of doc.bufferViews.entries()) {
    const offset = view.byteOffset ?? 0
    const raw = bin.subarray(offset, offset + view.byteLength)
    if (raw.length !== view.byteLength) return source
    const id = single.get(i)
    const attr = doc.accessors[id]
    // A single strided attribute (e.g. padded BYTE VEC3) is safe to
    // pack when the view comprises exactly count complete records.
    let packed =
      attr && (!view.byteStride || view.byteStride * attr.count === raw.length)
        ? encode(raw, attr, indices.has(id))
        : null
    if (
      id != null &&
      (positions.has(id) || normals.has(id)) &&
      !attr.sparse &&
      !attr.byteOffset &&
      !view.byteStride &&
      attr.type === 'VEC3' &&
      attr.componentType === 5126 &&
      attr.count <= 65535 &&
      raw.length === attr.count * 12 &&
      raw.length >= 2048 &&
      raw.byteOffset % 4 === 0
    ) {
      const normal = normals.has(id)
      for (const unsigned of normal ? [true] : [false, true]) {
        const candidate = packVectors(raw, normal, unsigned)
        if (score(candidate.bytes) + 32 < score(packed?.bytes ?? raw)) packed = candidate
      }
    }
    const bytes = packed?.bytes ?? raw
    // Several exported views can refer to the same physical range.
    const key = createHash('sha256').update(bytes).digest('hex')
    if (!offsets.has(key)) {
      offsets.set(key, size)
      parts.push(bytes, Buffer.alloc(align(bytes.length) - bytes.length))
      size += align(bytes.length)
    }
    const byteOffset = offsets.get(key)
    if (!packed) {
      view.byteOffset = byteOffset
      continue
    }
    compressed = true
    view.buffer = 1
    if (packed.meta) {
      hasVectors = true
      view.extensions = {
        [vectors]: { byteOffset, byteLength: bytes.length, ...packed.meta },
      }
      continue
    }
    const { byteStride, count, mode } = packed
    view.extensions = {
      [extension]: { buffer: 0, byteOffset, byteLength: bytes.length, byteStride, count, mode },
    }
  }
  if (!compressed) return source
  doc.extensionsRequired = [...(doc.extensionsRequired ?? []), extension]
  doc.extensionsUsed = [...(doc.extensionsUsed ?? []), extension]
  if (hasVectors) {
    doc.extensionsRequired.push(vectors)
    doc.extensionsUsed.push(vectors)
  }
  doc.buffers.push({ byteLength: bin.length, extensions: { [extension]: { fallback: true } } })
  doc.buffers[0].byteLength = size
  const result = serialize(doc, Buffer.concat(parts))
  return result.length < source.length ? result : source
}

export async function packFile(dir, name, { useVectors = false } = {}) {
  const source = await readFile(join(dir, name))
  // Preserve the standard URL for already-open tabs with an older loader.
  if (name === 'georgy.glb' || name === 'keeper.glb') {
    const variant = await packModel(source, true)
    await writeFile(join(dir, name.replace(/\.glb$/, '.v1.meshopt.glb')), variant)
  }
  const packed = await packModel(source, useVectors)
  await writeFile(join(dir, name.replace(/\.glb$/, '.meshopt.glb')), packed)
}

export async function packParade(dir, options) {
  for (const name of await readdir(dir)) {
    if (!/^[\w-]+\.glb$/.test(name)) continue
    await packFile(dir, name, options)
  }
}
