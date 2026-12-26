import {
  BatchedMesh,
  DynamicDrawUsage,
  InstancedMesh,
  InstancedBufferAttribute,
  MathUtils,
  Matrix4,
  Sphere,
} from 'three'

const slots = 8
// Small sets already share one material between shapes. Keep that fast path.
const minimum = 7
const branches = Array.from({ length: slots }, (_, i) => {
  const condition = i === slots - 1 ? '' : 'if(slot==' + i + ') '
  return condition + 'ink = textureGrad(art[' + i + '],uv,dx,dy);'
}).join('\nelse ')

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
        vec4 ink = vec4(0.0);
        ${branches}
        return ink;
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

// Small sets often reuse the same catalogue across many shapes. Keep
// samplers bound while changing geometry. Extra prints on an unrelated
// shape must not disband compatible patches on the rest of the tree.
function sharedPalette(patches) {
  const members = new Set()
  const sources = new Set()
  for (const prints of patches.values()) {
    if (prints.size < 4 || prints.size > slots) continue
    let size = sources.size
    for (const ink of prints.keys()) if (!sources.has(ink)) size++
    if (size > slots) continue
    members.add(prints)
    for (const ink of prints.keys()) sources.add(ink)
  }
  if (members.size < 2) return
  // Slot numbers survive toy reordering, including a different first shape.
  const ordered = [...sources].sort((a, b) => a.id - b.id)
  return { members, ordered }
}

// During a refit, separate transparent InstancedMeshes of the same ink
// would be drawn back to front, then in creation order. The tree camera
// looks down -Z. Match Three's cached bounding spheres, including the
// Float32 matrices and replacement of a mesh when its capacity is exceeded.
const matrix = new Matrix4()
const rounded = new Float32Array(16)
const bounds = new Sphere()
const instance = new Sphere()

function orderRefit(pool, pieces) {
  const ranks = (pool.ranks ??= new Map())
  for (const [geometry, copies] of pieces) {
    if (ranks.get(geometry)?.capacity >= copies.length) continue
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    bounds.makeEmpty()
    for (const pose of copies) {
      rounded.set(pose.matrix.elements)
      instance.copy(geometry.boundingSphere).applyMatrix4(matrix.fromArray(rounded))
      bounds.union(instance)
    }
    ranks.set(geometry, {
      z: bounds.center.z,
      capacity: MathUtils.ceilPowerOfTwo(copies.length),
      sequence: pool.sequence++,
    })
  }
  if (ranks.size !== pieces.length) {
    for (const key of ranks.keys()) if (!pieces.some(([geometry]) => geometry === key)) ranks.delete(key)
  }
  pieces.sort(([a], [b]) => {
    const first = ranks.get(a)
    const second = ranks.get(b)
    return first.z - second.z || first.sequence - second.sequence
  })
}

// Different aspect ratios clip the same shape to different triangles.
// Group those exact patches by ink when multiple draws can be submitted
// together. Keep the original material, order, UVs and per-toy matrices.
function packShapes(group, prior, material, pieces, refitting) {
  let pool = prior.get(material)
  const count = pieces.reduce((n, [, copies]) => n + copies.length, 0)
  if (!pool || count > pool.mesh.maxInstanceCount || pieces.some(([g]) => !pool.ids.has(g))) {
    pool?.mesh.removeFromParent()
    pool?.mesh.dispose()
    const vertices = pieces.reduce((n, [g]) => n + g.attributes.position.count, 0)
    const capacity = MathUtils.ceilPowerOfTwo(Math.max(32, count))
    const mesh = new BatchedMesh(capacity, vertices, 0, material)
    mesh.perObjectFrustumCulled = mesh.sortObjects = mesh.frustumCulled = false
    mesh.renderOrder = material.id + 2
    const ids = new Map()
    for (const [geometry] of pieces) ids.set(geometry, mesh.addGeometry(geometry))
    group.add(mesh)
    pool = { mesh, ids, toys: [], ranks: pool?.ranks, sequence: pool?.sequence ?? 0 }
    prior.set(material, pool)
  }
  if (refitting) orderRefit(pool, pieces)
  else pool.ranks = null
  const { mesh, ids, toys } = pool
  let i = 0
  for (const [geometry, copies] of pieces) {
    const id = ids.get(geometry)
    for (const pose of copies) {
      if (i >= toys.length) mesh.addInstance(id)
      else if (mesh.getGeometryIdAt(i) !== id) mesh.setGeometryIdAt(i, id)
      if (toys[i] !== pose) mesh.setMatrixAt(i, pose.matrix)
      toys[i++] = pose
    }
  }
  for (let j = toys.length - 1; j >= i; j--) mesh.deleteInstance(j)
  toys.length = i
}

export function createPrints(group, multiMap = true, renderer, project = showPrint) {
  const shapePools = new Map()
  const multiDraw = multiMap && renderer?.extensions?.has('WEBGL_multi_draw')
  const pools = new Map()
  const uploads = []
  let locations
  let rebind = false
  let sparseLimit = 0
  let deferred = false
  let common

  function remove(pool) {
    pool.mesh?.removeFromParent()
    pool.mesh?.dispose()
  }
  function release(pool) {
    remove(pool)
    if (pool.maps && !pool.shared) pool.material.dispose()
  }
  function bind(toys) {
    locations = null
    rebind = true
    let visible = 0
    // Keep material order across shapes during a refit, when two decals
    // may pass through each other. Check for stacked legacy points too.
    const mounts = []
    let eligible = false
    let crossing = false
    let spatial = true
    const patches = new Map()
    for (const pool of pools.values()) pool.count = 0
    for (const toy of toys) {
      const pose = toy.decal.object
      project(toy.node, pose.visible)
      if (!pose.visible) continue
      visible++
      if (toy.from) {
        crossing = true
        spatial &&= Number.isFinite(toy.from.z) && Number.isFinite(toy.mount?.z)
      }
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
    const palette = multiMap && mounts.length >= 24 && patches.size > 1 && sharedPalette(patches)
    const shapes = new Map()
    if (multiDraw && mounts.length >= 24 && patches.size >= 3) {
      for (const [geometry, prints] of patches) {
        if (prints.size >= minimum || palette?.members?.has(prints)) continue
        for (const [material, copies] of prints) {
          let pieces = shapes.get(material)
          if (!pieces) shapes.set(material, (pieces = []))
          pieces.push([geometry, copies])
        }
      }
      for (const [material, pieces] of shapes) if (pieces.length < 3) shapes.delete(material)
    }
    eligible ||= !!palette || shapes.size > 0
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
    if (palette && !crossing) {
      const first = palette.ordered[0]
      common ??= printBatch(first)
      common.material.map = first.map
      common.maps.fill(null)
      for (const [slot, material] of palette.ordered.entries()) common.maps[slot] = material.map
    } else if (common) {
      common.material.dispose()
      common = null
    }
    if (crossing) {
      // Only retain complete groups. Never mix a new group with
      // previously sorted individual meshes or legacy flat positions.
      for (const material of shapes.keys()) {
        const pool = shapePools.get(material)
        if (!spatial || !pool || (!deferred && !pool.ranks)) shapes.delete(material)
      }
      // A stamp that is also in a multi-map patch would be split into
      // two render items, defeating the original transparent sort.
      for (const prints of patches.values()) {
        if (prints.size >= minimum || palette?.members?.has(prints)) {
          for (const material of prints.keys()) shapes.delete(material)
        }
      }
    }
    for (const [material, pool] of shapePools) {
      if (shapes.has(material)) continue
      pool.mesh.removeFromParent()
      pool.mesh.dispose()
      shapePools.delete(material)
    }
    for (const [material, pieces] of shapes) packShapes(group, shapePools, material, pieces, crossing)
    // Sort only when binding, preserving the original drawing order within
    // each patch. Opaque glass provides depth across the different shapes.
    for (const [geometry, prints] of patches) {
      const useCommon = common && palette.members.has(prints)
      const batch = useCommon || (!crossing && prints.size >= minimum && multiMap)
      let i = 0,
        pool
      const ordered = batch ? [...prints].sort(([a], [b]) => a.id - b.id) : prints
      for (const [material, copies] of ordered) {
        if (!batch && shapes.has(material)) continue
        const slot = useCommon ? palette.ordered.indexOf(material) : batch ? i % slots : 0
        if (!batch || i % slots === 0) {
          const key = geometry.id + '/' + (useCommon ? 'common' : batch ? -1 - i : material.id)
          pool = pools.get(key)
          if (!pool) {
            pool = {
              geometry,
              toys: [],
              indices: [],
              first: 0,
              end: 0,
              count: 0,
              rebindFrom: Infinity,
              shared: useCommon,
              ...(useCommon ? common : batch ? printBatch(material) : { material }),
            }
            pools.set(key, pool)
          }
          pool.order = useCommon ? common.material.id + 2 : material.id + 2
          if (batch && !useCommon) {
            pool.material.map = material.map
            pool.maps.fill(null)
          }
        }
        if (batch && !useCommon) pool.maps[slot] = material.map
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
    // At most one in eight visible toys. With overlapping prints or no
    // batching, looking up each new pose can cost a walk over many meshes.
    const meshes = pools.size + shapePools.size
    sparseLimit = visible < 24 || !meshes ? 0 : Math.min(visible / 8, (2 * visible) / meshes)
  }

  // Only cache moving toys, and only until the next bind. A single pose
  // can leave several patches, even within the same multi-draw mesh.
  function locate(pose, groups, next) {
    for (const pool of groups.values()) {
      const { toys } = pool
      for (let i = toys.indexOf(pose); i >= 0; i = toys.indexOf(pose, i + 1)) next = { pool, i, next }
    }
    return next
  }

  function movePatches(moved) {
    locations ??= new WeakMap()
    for (const pose of moved) {
      let head = locations.get(pose)
      if (head === undefined) {
        head = locate(pose, pools, locate(pose, shapePools, null))
        locations.set(pose, head)
      }
      for (let link = head; link; link = link.next) {
        const { pool, i } = link
        pool.mesh.setMatrixAt(i, pose.matrix)
        if (pool.mesh.isBatchedMesh) continue
        if (!pool.end) {
          uploads.push(pool)
          pool.first = i
          pool.end = i + 1
        } else {
          pool.first = Math.min(pool.first, i)
          pool.end = Math.max(pool.end, i + 1)
        }
      }
    }
    for (const pool of uploads) {
      uploadMatrices(pool.mesh, pool.first, pool.end)
      pool.end = 0
    }
    uploads.length = 0
  }

  function commitPools(moved) {
    for (const { mesh, toys } of shapePools.values()) {
      for (let i = 0; i < toys.length; i++) {
        if (!moved || moved.has(toys[i])) mesh.setMatrixAt(i, toys[i].matrix)
      }
    }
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
  }

  return {
    bind,
    get deferred() {
      return deferred
    },
    commit(moved) {
      // Always finish a bind first, even if the late artwork didn't move.
      // Small trees and dense refits are faster in mesh order.
      if (!rebind && moved && moved.size <= sparseLimit) {
        if (moved.size) movePatches(moved)
        return
      }
      rebind = false
      commitPools(moved)
    },
    dispose() {
      locations = null
      sparseLimit = 0
      for (const pool of pools.values()) release(pool)
      pools.clear()
      for (const { mesh } of shapePools.values()) {
        mesh.removeFromParent()
        mesh.dispose()
      }
      shapePools.clear()
      common?.material.dispose()
      common = null
    },
  }
}

function showPrint(node, visible) {
  node.toggleAttribute('data-projected', visible)
}
