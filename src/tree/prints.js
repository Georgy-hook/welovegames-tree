import { DynamicDrawUsage, InstancedMesh, InstancedBufferAttribute, MathUtils } from 'three'

const slots = 8
// Small sets already share one material between shapes. Keep that fast path.
const minimum = 7
const branches = Array.from({ length: slots }, (_, i) => {
  const condition = i === slots - 1 ? '' : 'if(slot==' + i + ') '
  return condition + 'return textureGrad(art[' + i + '],uv,dx,dy);'
}).join('\n')

// Retain the exact source samplers (including mipmaps and anisotropy). WebGL2
// requires constant sampler indices, and derivatives before divergent flow.
export function printBatch(base) {
  const material = base.clone()
  const maps = Array(slots).fill(null)
  const compile = base.onBeforeCompile
  material.onBeforeCompile = (shader) => {
    compile(shader)
    shader.uniforms.art = { value: maps }
    shader.vertexShader =
      'flat out int slot;\n' +
      shader.vertexShader.replace('#include <color_vertex>', 'slot = int(instanceColor.x);')
    shader.fragmentShader =
      `uniform sampler2D art[${slots}];
      flat in int slot;
      vec4 inkAt(vec2 uv) {
        vec2 dx = dFdx(uv), dy = dFdy(uv);
        ${branches}
      }
      ` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          'vec4 sampledDiffuseColor = inkAt(vMapUv); diffuseColor *= sampledDiffuseColor;',
        )
        .replace('#include <color_fragment>', '')
  }
  return { material, maps }
}

// Upload one contiguous span per draw, from the first moving instance
// through the last. A still shape keeps its previous GPU buffer untouched.
export function uploadMatrices(mesh, first, end) {
  if (end <= first) return
  const attr = mesh.instanceMatrix
  attr.clearUpdateRanges()
  attr.addUpdateRange(first * 16, (end - first) * 16)
  attr.needsUpdate = true
}

// Only pool decals clipped from exactly the same geometry. Most small
// collections get the ordinary single-map shader and share materials.
export function createPrints(group, multiMap = true) {
  const pools = new Map()
  let deferred = false

  function remove(pool) {
    pool.mesh?.removeFromParent()
    pool.mesh?.dispose()
  }
  function release(pool) {
    remove(pool)
    if (pool.maps) pool.material.dispose()
  }
  function bind(toys) {
    // Keep material order across shapes during a refit, when two decals
    // may pass through each other. Check for stacked legacy points too.
    const mounts = []
    let eligible = false
    let crossing = false
    const patches = new Map()
    for (const pool of pools.values()) pool.count = 0
    for (const toy of toys) {
      const pose = toy.decal.object
      toy.node.toggleAttribute('data-projected', pose.visible)
      if (!pose.visible) continue
      if (toy.from) crossing = true
      if (multiMap && toy.mount) mounts.push(toy.mount)
      for (const { geometry, material } of pose.children) {
        let prints = patches.get(geometry)
        if (!prints) patches.set(geometry, (prints = new Map()))
        let copies = prints.get(material)
        if (!copies) prints.set(material, (copies = []))
        copies.push(pose)
        if (multiMap && prints.size >= minimum) eligible = true
      }
    }
    deferred = eligible && crossing
    if (eligible && !crossing && mounts.length) {
      mounts.sort((a, b) => a.x - b.x)
      const range = mounts.reduce((max, m) => Math.max(max, m.size), 0) * 0.8
      for (let i = 1; i < mounts.length && !crossing; i++) {
        const a = mounts[i]
        for (let j = i - 1; j >= 0 && a.x - mounts[j].x < range; j--) {
          const b = mounts[j]
          const gap = Math.max(a.size, b.size) * 0.8
          if ((a.x - b.x) ** 2 + (a.y - b.y) ** 2 < gap * gap) crossing = true
        }
      }
    }
    // Sort only when binding, preserving the original drawing order within
    // each patch. Opaque glass provides depth across the different shapes.
    for (const [geometry, prints] of patches) {
      const batch = eligible && !crossing && prints.size >= minimum
      let i = 0,
        pool
      const ordered = batch ? [...prints].sort(([a], [b]) => a.id - b.id) : prints
      for (const [material, copies] of ordered) {
        const slot = batch ? i % slots : 0
        if (!slot) {
          const key = geometry.id + '/' + (batch ? -1 - i : material.id)
          pool = pools.get(key)
          if (!pool) {
            pool = {
              geometry,
              toys: [],
              indices: [],
              count: 0,
              rebindFrom: Infinity,
              ...(batch ? printBatch(material) : { material }),
            }
            pools.set(key, pool)
          }
          pool.order = material.id + 2
          if (batch) {
            pool.material.map = material.map
            pool.maps.fill(null)
          }
        }
        if (batch) pool.maps[slot] = material.map
        for (const pose of copies) {
          const index = pool.count++
          if (pool.toys[index] !== pose || pool.indices[index] !== slot)
            pool.rebindFrom = Math.min(pool.rebindFrom, index)
          pool.toys[index] = pose
          pool.indices[index] = slot
        }
        i++
      }
    }
    for (const [key, pool] of pools) {
      const { count } = pool
      pool.toys.length = count
      if (!count) {
        release(pool)
        pools.delete(key)
        continue
      }
      if (!pool.mesh || count > pool.mesh.instanceMatrix.count) {
        remove(pool)
        const capacity = MathUtils.ceilPowerOfTwo(count)
        const mesh = new InstancedMesh(pool.geometry, pool.material, capacity)
        // The print is never tinted per instance. Use Three's managed instance
        // colour buffer for one slot byte, leaving shared geometry unchanged.
        if (pool.maps) mesh.instanceColor = new InstancedBufferAttribute(new Uint8Array(capacity), 1)
        mesh.frustumCulled = false
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        group.add(mesh)
        pool.mesh = mesh
        pool.rebindFrom = 0
      }
      pool.mesh.renderOrder = pool.order
      pool.mesh.count = count
      if (pool.maps && pool.rebindFrom < count) {
        const attr = pool.mesh.instanceColor
        pool.indices.length = count
        attr.array.set(pool.indices)
        attr.needsUpdate = true
      }
    }
  }

  return {
    bind,
    get deferred() {
      return deferred
    },
    commit(moved) {
      for (const pool of pools.values()) {
        const { mesh, toys, rebindFrom } = pool
        let first = toys.length,
          end = 0
        for (let i = 0; i < toys.length; i++) {
          const pose = toys[i]
          if (i < rebindFrom && moved && !moved.has(pose)) continue
          mesh.setMatrixAt(i, pose.matrix)
          first = Math.min(first, i)
          end = i + 1
        }
        uploadMatrices(mesh, first, end)
        pool.rebindFrom = Infinity
      }
    },
    dispose() {
      for (const pool of pools.values()) release(pool)
      pools.clear()
    },
  }
}
