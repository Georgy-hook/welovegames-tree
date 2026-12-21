import { createServer } from 'vite'
import { resolve } from 'node:path'

const root = resolve(process.argv[2] || '.')
const vite = await createServer({
  cacheDir: resolve('work/speedgpu/vite'),
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  ssr: { noExternal: ['@dgreenheck/ez-tree'] },
})
try {
  const { WinterFir } = await vite.ssrLoadModule(root.replaceAll('\\', '/') + '/src/tree/view.js')
  const { growth } = await vite.ssrLoadModule(root.replaceAll('\\', '/') + '/src/tree/growth.js')
  const { snowExposure } = await vite.ssrLoadModule(root.replaceAll('\\', '/') + '/src/tree/needles.js')
  function measure(label, repeats, run, prepare) {
    const times = []
    for (let trial = -3; trial < 9; trial++) {
      const input = prepare?.()
      const start = performance.now()
      for (let i = 0; i < repeats; i++) run(i, input)
      if (trial >= 0) times.push((performance.now() - start) / repeats)
    }
    console.log(label, times.sort((a, b) => a - b)[4].toFixed(3), 'ms')
  }
  const make = (height) =>
    growth({ seed: 34431, height, color: 'green', secondary: 'blue', species: 'spruce' })
  measure(
    'append tier 1750 -> 1760',
    4,
    (i, firs) => firs[i].build(34431, make(1760), true, 0.62),
    () =>
      Array.from({ length: 4 }, () => {
        const fir = new WinterFir()
        fir.build(34431, make(1750), true, 0.62)
        return fir
      }),
  )
  for (const height of [110, 2000]) {
    const model = (i) =>
      growth({ seed: 34431, height: height + i, color: 'green', secondary: 'blue', species: 'spruce' })
    const poses = Array.from({ length: 10 }, (_, i) => model(i))
    const fir = new WinterFir()
    console.log(root, height, poses[0].branches.length, 'branches')
    measure('new tree incl. model', 5, (i) => new WinterFir().build(34431, model(i), true, 0.62))
    measure('growth incl. model', 30, (i) => fir.build(34431, model(i % 10), true, 0.62))
    measure('snow exposure', 40, (i) => snowExposure(poses[i % 10].branches))
    measure('animation geometry', 80, (i) => fir.extend(poses[i % 10]))
  }
} finally {
  await vite.close()
}
