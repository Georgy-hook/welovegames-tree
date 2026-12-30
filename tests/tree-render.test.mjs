import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { branchSnow, powderDepth, snowExposure, snowAmount } from '../src/tree/needles.js'

test('A tap clears one band of the fallback, blending smoothly into the snow above and below', () => {
  const tiers = [1, 1, 0, 1, 1, 1]
  for (const y of [-0.1, 0, 0.25, 0.7, 1, 1.1]) assert.equal(branchSnow(tiers, y), 1)
  assert.equal(branchSnow(tiers, 2.5 / 6), 0)
  assert.equal(branchSnow(tiers, 2 / 6), 0.5)
  assert.equal(branchSnow(tiers, 3 / 6), 0.5)
})

test('the fallback blends each side of the tree with the middle independently', () => {
  const levels = new Array(18).fill(1)
  levels[6 + 2] = 0
  assert.equal(branchSnow(levels, 2.5 / 6, -23), 0)
  assert.equal(branchSnow(levels, 2.5 / 6, 23), 1)
  assert.equal(branchSnow(levels, 2.5 / 6, 0), 1)
  assert.ok(Math.abs(branchSnow(levels, 2.5 / 6, -12) - 0.5) < 1e-6)
})

test('Fresh snow remains removable even at both ends of the permanent snow slider', () => {
  for (const base of [0, 0.62, 1]) {
    assert.equal(powderDepth(base, 0), 0)
    assert.ok(powderDepth(base, 0.25) > 0)
    assert.ok(powderDepth(base, 0.5) < powderDepth(base, 1))
    assert.ok(base + powderDepth(base, 1) > 1)
  }
})

test('Instanced shoots and wood after same-tier growth match a fresh EZ Tree build', async (t) => {
  const vite = await createServer({
    cacheDir: 'node_modules/.vite-tree-tests',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    ssr: { noExternal: ['@dgreenheck/ez-tree'] },
  })
  t.after(() => vite.close())
  await t.test(
    'Vite serves only the game pine module in workers and versioned dev imports',
    async () => {
      const resolver = vite.environments.client.pluginContainer
      const ez = await resolver.resolveId('@dgreenheck/ez-tree')
      const module = ez.id.replace(/index\.js$/, 'tree.js')
      for (const suffix of ['', '?v=013abc45', '?v=013abc45&t=12']) {
        const resolved = await resolver.resolveId('./textures', module + suffix)
        assert.match(resolved.id.replaceAll('\\', '/'), /\/src\/tree\/textures\.js$/)
      }
    },
  )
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
  await t.test(
    'Reserved shoots match immediate growth through partial waves and a change of owner',
    () => {
      const live = new WinterFir()
      const direct = new WinterFir()
      const seed = 30814134
      function compare(height, treeKey = 'world') {
        const model = { ...growth({ seed, height, species: 'fir', color: 'green' }), treeKey }
        for (const fir of [live, direct]) fir.build(seed, model, false)
        const equal = (a, b) => {
          assert.equal(a.length, b.length)
          let difference = 0
          for (let i = 0; i < a.length; i++) difference = Math.max(difference, Math.abs(a[i] - b[i]))
          assert.ok(difference < 0.00002, 'Geometry drift ' + difference + ' at ' + height)
        }
        for (const name of ['position', 'normal', 'uv'])
          equal(
            live.branchesMesh.geometry.attributes[name].array,
            direct.branchesMesh.geometry.attributes[name].array,
          )
        const rows = model.branches.length
        assert.equal(live.leavesMesh.geometry.instanceCount, rows * 16)
        for (const name of ['shoot', 'bough', 'tint']) {
          const length = rows * (name === 'shoot' ? 16 * 16 : 4)
          const values = (tree) => tree.leavesMesh.geometry.attributes[name].array.subarray(0, length)
          equal(values(live), values(direct))
        }
      }
      compare(110)
      assert.equal(live.prepareBranches(43), true)
      compare(130)
      compare(320)
      assert.equal(live.prepareBranches(1000), false)
      compare(830)
      compare(1770)
      assert.equal(live.future, null)
      compare(9110)
      compare(110)
      live.prepareBranches(8)
      compare(650, 'visitor')
      assert.equal(live.future, null)
      assert.equal(live.prepareBranches(100), false)
      compare(110)
      for (let i = 0; i < 36; i++) live.prepareBranches(10)
      compare(3100)
    },
  )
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
