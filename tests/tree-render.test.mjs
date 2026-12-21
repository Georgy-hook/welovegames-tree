import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

test('Instanced shoots and wood after same-tier growth match a fresh EZ Tree build', async (t) => {
  const vite = await createServer({
    cacheDir: 'node_modules/.vite-tree-tests',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ['@dgreenheck/ez-tree'] },
  })
  t.after(() => vite.close())
  const { WinterFir } = await vite.ssrLoadModule('/src/tree/view.js')
  const { growth } = await vite.ssrLoadModule('/src/tree/growth.js')
  for (const species of ['pine', 'fir', 'spruce']) {
    const live = new WinterFir()
    const fresh = new WinterFir()
    const model = (height) => growth({ seed: 34431, height, color: 'green', secondary: 'blue', species })
    live.build(34431, model(110), false)
    const wood = live.branchesMesh.geometry
    const leaves = live.leavesMesh.geometry
    live.build(34431, model(120), true)
    assert.equal(wood, live.branchesMesh.geometry)
    assert.equal(leaves, live.leavesMesh.geometry)
    live.build(34431, model(2000), true)
    assert.notEqual(wood, live.branchesMesh.geometry)
    const mature = live.branchesMesh.geometry
    for (let h = 2010; h <= 2200; h += 10) live.build(34431, model(h), true)
    fresh.build(34431, model(2200), true)
    assert.equal(mature, live.branchesMesh.geometry)
    assert.equal(leaves.attributes.position.count, 8)
    assert.equal(leaves.instanceCount, model(2200).branches.length * 16)
    const near = (a, b) => {
      assert.equal(a.length, b.length)
      let max = 0
      for (let i = 0; i < a.length; i++) max = Math.max(max, Math.abs(a[i] - b[i]))
      assert.ok(max < 0.00002, 'Maximum error ' + max)
    }
    near(mature.attributes.position.array, fresh.branchesMesh.geometry.attributes.position.array)
    near(leaves.attributes.shoot.array, fresh.leavesMesh.geometry.attributes.shoot.array)
  }
})
