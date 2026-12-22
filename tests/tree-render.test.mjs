import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { snowExposure, snowAmount } from '../src/tree/needles.js'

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
  await t.test('Only a different tree releases the previous needle buffers', () => {
    const fir = new WinterFir()
    const render = (treeKey, seed, height) => {
      const model = { ...growth({ seed, height, species: 'pine', color: 'green' }), treeKey }
      fir.build(seed, model, false)
      assert.equal(fir.leavesMesh.geometry.instanceCount, model.branches.length * 16)
    }
    render('home', 33, 110)
    let releases = 0
    fir.leavesMesh.geometry.addEventListener('dispose', () => releases++)
    render('home', 33, 120)
    render('home', 33, 440)
    assert.equal(releases, 0)
    render('friend', 33, 440)
    assert.equal(releases, 1)
    render('friend', 33, 450)
    assert.equal(releases, 1)
    render('other', 55, 110)
    assert.equal(releases, 2)
  })
  // Compare against the actual installed library, independently of our
  // specialized loop. The trunk and billboard template are shared.
  const ezTree = Object.getPrototypeOf(WinterFir.prototype)
  class Reference extends WinterFir {
    generateChildBranches() {
      this.branchQueue.push(...this.whorls)
    }
    fillBranch(branch) {
      ezTree.generateBranch.call(this, branch)
    }
  }
  for (const species of ['pine', 'fir', 'spruce']) {
    const live = new WinterFir()
    const fresh = new Reference()
    const model = (height) => growth({ seed: 34431, height, color: 'green', secondary: 'blue', species })
    live.build(34431, model(110), false)
    const wood = live.branchesMesh.geometry
    const leaves = live.leavesMesh.geometry
    live.build(34431, model(120), true)
    assert.equal(wood, live.branchesMesh.geometry)
    assert.equal(leaves, live.leavesMesh.geometry)
    const tip = () =>
      leaves.attributes.shoot.array.slice((leaves.instanceCount - 16) * 16, leaves.instanceCount * 16)
    const youngTip = tip()
    live.build(34431, model(2000), true)
    assert.deepEqual(tip(), youngTip)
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
    for (const name of ['shoot', 'tint', 'bough']) {
      near(leaves.attributes[name].array, fresh.leavesMesh.geometry.attributes[name].array)
    }
    assert.deepEqual(mature.index.array, fresh.branchesMesh.geometry.index.array)
    for (const key of ['normal', 'uv'])
      assert.deepEqual(mature.attributes[key].array, fresh.branchesMesh.geometry.attributes[key].array)
    const { accumulation } = live.leavesMesh.material.uniforms
    assert.equal(accumulation.value, 0.62)
    const versions = () => Object.values(leaves.attributes).map((a) => a.version)
    const initial = versions()
    for (const amount of [0, 1, 0.32]) {
      live.build(34431, live.prior, false, amount)
      assert.equal(accumulation.value, amount)
      assert.deepEqual(versions(), initial)
    }
    // Shrink, then append several tiers after interrupting a feed.
    for (const h of [110, 220, 440, 880, 1760]) {
      live.build(34431, model(h), true)
      live.extend(model(h + 1))
    }
    live.build(34431, model(2200), true)
    near(
      live.branchesMesh.geometry.attributes.position.array,
      fresh.branchesMesh.geometry.attributes.position.array,
    )
    near(leaves.attributes.shoot.array, fresh.leavesMesh.geometry.attributes.shoot.array)
  }
})

test('Upper boughs intercept snow above covered tips and leave exposed ones clear', () => {
  const lower = { yaw: 0, pitch: Math.PI / 2, length: 10, origin: 6, needles: 4 }
  const upper = { ...lower, origin: 12, length: 15 }
  const opposite = { ...lower, yaw: Math.PI }
  assert.deepEqual(snowExposure([lower, upper, opposite]), [0, 1, 1])
  assert.deepEqual(snowExposure([opposite, upper, lower]), [1, 1, 0])
  const partial = snowExposure([lower, { ...upper, yaw: 0.1 }])[0]
  assert.ok(partial > 0 && partial < 1)
  assert.deepEqual([undefined, NaN, -1, 0, 0.5, 1, 2].map(snowAmount), [0.62, 0.62, 0, 0, 0.5, 1, 1])
})
