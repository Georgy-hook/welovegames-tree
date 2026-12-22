import { DynamicDrawUsage, InstancedMesh, MathUtils } from 'three'

// A popular emote on the shared tree can appear hundreds of times. Collect
// identical glass patches into one draw, including duplicates arriving after
// the image has already decoded. The decal cache owns geometry and materials.
export function createPrints(group) {
  const pools = new Map()

  function remove(pool) {
    pool.mesh?.removeFromParent()
    pool.mesh?.dispose()
  }
  function bind(toys) {
    for (const pool of pools.values()) pool.toys.length = 0
    for (const toy of toys) {
      const pose = toy.decal.object
      toy.node.toggleAttribute('data-projected', pose.visible)
      if (!pose.visible) continue
      for (const { geometry, material } of pose.children) {
        const key = geometry.id + '/' + material.id
        const pool = pools.get(key) ?? { geometry, material, toys: [] }
        pool.toys.push(pose)
        pools.set(key, pool)
      }
    }
    for (const [key, pool] of pools) {
      const count = pool.toys.length
      if (!count) {
        remove(pool)
        pools.delete(key)
        continue
      }
      if (!pool.mesh || count > pool.mesh.instanceMatrix.count) {
        remove(pool)
        const mesh = new InstancedMesh(pool.geometry, pool.material, MathUtils.ceilPowerOfTwo(count))
        mesh.frustumCulled = false
        mesh.renderOrder = 2
        mesh.instanceMatrix.setUsage(DynamicDrawUsage)
        group.add(mesh)
        pool.mesh = mesh
      }
      pool.mesh.count = count
    }
  }

  return {
    bind,
    commit() {
      for (const { mesh, toys } of pools.values()) {
        for (let i = 0; i < toys.length; i++) mesh.setMatrixAt(i, toys[i].matrix)
        mesh.instanceMatrix.clearUpdateRanges()
        mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16)
        mesh.instanceMatrix.needsUpdate = true
      }
    },
    dispose() {
      for (const pool of pools.values()) remove(pool)
      pools.clear()
    },
  }
}
