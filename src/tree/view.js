import * as THREE from 'three'
import { Tree, LeafType, TreeType, Billboard } from '@dgreenheck/ez-tree'

const tints = {
  green: '#11955a',
  blue: '#499ae6',
  violet: '#ae64ec',
  orange: '#f2792d',
}

// Keep EZ Tree's trunk, branch sections, spurs, leaf fans and paired billboards.
// Replace just its random child distribution with our persistent annual whorls.
class WinterFir extends Tree {
  generateChildBranches() {
    this.branchQueue.push(...this.whorls)
  }

  generateBranch(branch) {
    if (!branch.level) return super.generateBranch(branch)
    this.options.leaves.size = branch.needles
    const start = this.leaves.verts.length
    super.generateBranch(branch)
    const tint = new THREE.Color(tints[branch.tint] || tints.green)
    const snow = new THREE.Color(this.day ? '#ffffff' : '#cbe6ff')
    const shade = new THREE.Color(this.day ? '#073837' : '#041d34')
    const v = this.leaves.verts
    const c = new THREE.Color()
    for (let k = start; k < v.length; k += 3) {
      const r = Math.hypot(v[k], v[k + 2])
      const reach = r / (branch.length + branch.needles * 0.65)
      // Offset from this bough's central axis controls snow coverage.
      const exposure = (v[k + 1] - branch.origin.y - Math.cos(branch.pitch) * r) / branch.needles
      const sun = 0.88 - (0.23 * v[k]) / (r + 1) + (this.day ? 0.29 : 0)
      c.copy(tint).multiplyScalar(Math.max(0.05, reach * 0.93 + exposure * 0.95) * sun)
      c.lerp(snow, THREE.MathUtils.smoothstep(exposure + reach * 0.22, 0.63, 1.02))
      c.add(shade)
      this.palette.push(c.r, c.g, c.b)
    }
  }

  build(seed, model, day) {
    this.day = day
    this.palette = []
    this.whorls = model.branches.map((b) => ({
      ...b,
      level: 1,
      radius: b.needles * 0.034,
      sectionCount: 6,
      segmentCount: 4,
      origin: new THREE.Vector3(0, b.origin, 0),
      orientation: new THREE.Euler(b.pitch, b.yaw, 0, 'YXZ'),
    }))
    this.loadFromJson({
      seed,
      type: TreeType.Evergreen,
      bark: { textured: false, tint: 0x80462b },
      branch: {
        levels: 1,
        force: { strength: 0.0012 },
        gnarliness: { 0: 0, 1: 0.019 },
        length: { 0: 86 },
        radius: { 0: 2.6 },
      },
      leaves: {
        type: LeafType.Pine,
        billboard: Billboard.Double,
        angle: model.profile.fan,
        count: 16,
        sizeVariance: 0.23,
        start: 0,
      },
    })
    const mesh = this.leavesMesh
    // Keep tips clear of the viewport, including exceptionally droopy seeded branches.
    mesh.geometry.computeBoundingBox()
    const { min, max } = mesh.geometry.boundingBox
    const horizontal = Math.min(1, 39.9 / Math.max(-min.x, max.x))
    const lift = Math.max(0, 0.4 - min.y)
    const vertical = 88 / (88 + lift)
    mesh.scale.set(horizontal, vertical, horizontal)
    mesh.position.y = lift * vertical
    mesh.geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.palette, 3))
    const { map } = mesh.material
    mesh.material.dispose()
    mesh.material = new THREE.MeshBasicMaterial({
      map,
      vertexColors: true,
      alphaTest: 0.26,
      side: THREE.DoubleSide,
    })
    // Re-light the original pine texture by luminance so hybrids can show blue and violet.
    mesh.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <map_fragment>',
        `
        vec4 needle = texture2D(map, vMapUv);
        diffuseColor *= vec4(vec3(clamp(.47 + 2.45 * needle.g, .47, 1.65)), needle.a);
      `,
      )
    }
    // The merged buffers own these data now.
    this.leaves = this.branches = this.palette = null
    return map
  }
}

export function createView(canvas, context, onError, onReady) {
  const renderer = new THREE.WebGLRenderer({ canvas, context, alpha: true, antialias: true })
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-40, 40, 100, 0, 0.1, 220)
  camera.position.z = 120
  const fir = new WinterFir()
  const sunlight = new THREE.DirectionalLight(0xffdec3, 2.4)
  sunlight.position.set(-5, 6, 4)
  scene.add(fir, sunlight, new THREE.AmbientLight(0xffeeff, 1))
  let timer, frame, lastHeight
  const observer = new ResizeObserver(() => redraw(false))
  function redraw(force) {
    const h = Math.min(2048, Math.max(720, Math.round(canvas.clientHeight * devicePixelRatio * 1.3)))
    if (!force && h === lastHeight) return
    if (h !== lastHeight) renderer.setSize(Math.round(0.8 * h), h, false)
    lastHeight = h
    renderer.render(scene, camera)
  }

  return {
    render(seed, model, day) {
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const map = fir.build(seed, model, day)
        // The library owns the shared TextureLoader and exposes no load event.
        const ready = (delay = 16) => {
          if (map.image) {
            redraw(true)
            observer.observe(canvas)
            onReady()
          } else if (delay < 8192) {
            timer = setTimeout(() => ready(delay * 2), delay)
          } else onError()
        }
        ready()
      })
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      clearTimeout(timer)
      for (const mesh of [fir.leavesMesh, fir.branchesMesh]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      fir.leavesMesh.material.map?.dispose()
      renderer.dispose()
      if (!context.isContextLost()) renderer.forceContextLoss()
    },
  }
}
