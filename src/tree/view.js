import { branchCapacity as capacity } from './growth'
import * as THREE from 'three'
import { loadPine, getLeafTexture } from './textures'
import { vertexShader, fragmentShader } from './needles'
import { Tree, LeafType, TreeType, Billboard } from '@dgreenheck/ez-tree'

const tints = {
  green: '#11955a',
  blue: '#499ae6',
  violet: '#ae64ec',
  orange: '#f2792d',
}

const count = 16
const sections = 6,
  segments = 4

export class WinterFir extends Tree {
  shootMatrix = new THREE.Matrix4()
  shootRotation = new THREE.Quaternion()
  scaleVector = new THREE.Vector3()
  shoots = new THREE.InstancedBufferAttribute(new Float32Array(capacity * count * 16), 16)
  boughs = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4, false, count)
  colors = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3, false, count)

  generateChildBranches() {
    this.branchQueue.push(...this.whorls)
  }

  generateBranch(branch) {
    if (!branch.level) return super.generateBranch(branch)
    this.options.leaves.size = branch.needles
    this.boughs.setXYZW(
      this.cursor / count,
      branch.origin.y,
      Math.cos(branch.pitch),
      1 / branch.needles,
      1 / (branch.length + 0.65 * branch.needles),
    )
    super.generateBranch(branch)
  }

  generateLeaf(origin, orientation) {
    // Match EZ Tree 1.1's one size draw per pair, so the subsequent RNG stream is unchanged.
    const { size, sizeVariance } = this.options.leaves
    const width = size * (1 + this.rng.random(sizeVariance, -sizeVariance))
    this.shootMatrix.compose(
      origin,
      this.shootRotation.setFromEuler(orientation),
      this.scaleVector.setScalar(width),
    )
    this.shootMatrix.toArray(this.shoots.array, this.cursor++ * 16)
    this.includeBounds(this.shootMatrix.elements, 0)
  }

  includeBounds(m, offset) {
    // Bounds of perpendicular billboards rooted at the midpoint of the lower edge.
    this.width = Math.max(
      this.width,
      Math.max(Math.abs(m[offset + 12]), Math.abs(m[offset + 12] + m[offset + 4])) +
        0.5 * Math.max(Math.abs(m[offset + 0]), Math.abs(m[offset + 8])),
    )
    this.floor = Math.min(
      this.floor,
      m[offset + 13] +
        Math.min(m[offset + 5], 0) -
        0.5 * Math.max(Math.abs(m[offset + 1]), Math.abs(m[offset + 9])),
    )
  }

  createLeavesGeometry() {
    const mesh = this.leavesMesh
    if (!mesh.geometry.isInstancedBufferGeometry) {
      // Obtain a single unit-sized template from EZ Tree after all seeded shoots were sampled.
      this.options.leaves.size = 1
      this.options.leaves.sizeVariance = 0
      super.generateLeaf(new THREE.Vector3(), new THREE.Euler())
      mesh.geometry.dispose()
      mesh.material.dispose()
      mesh.geometry = new THREE.InstancedBufferGeometry()
      mesh.geometry.setIndex(this.leaves.indices)
      mesh.geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.leaves.verts, 3))
      mesh.geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.leaves.uvs, 2))
      mesh.geometry.setAttribute('shoot', this.shoots)
      mesh.geometry.setAttribute('bough', this.boughs)
      mesh.geometry.setAttribute('tint', this.colors)
      mesh.frustumCulled = false
      mesh.material = new THREE.ShaderMaterial({
        uniforms: {
          pineMap: { value: getLeafTexture() },
          daylight: { value: 0 },
          snow: { value: new THREE.Color() },
          shade: { value: new THREE.Color() },
        },
        vertexShader,
        fragmentShader,
        side: THREE.DoubleSide,
      })
    }
    mesh.geometry.instanceCount = this.cursor
    this.fitCanopy()
  }

  fitCanopy() {
    const mesh = this.leavesMesh
    this.upload(this.shoots, this.cursor)
    this.upload(this.boughs, this.cursor / count)
    const horizontal = Math.min(1, 39.9 / this.width)
    const lift = Math.max(0, 0.4 - this.floor)
    const vertical = 88 / (88 + lift)
    mesh.scale.set(horizontal, vertical, horizontal)
    mesh.position.y = lift * vertical
  }

  upload(attribute, length) {
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0, length * attribute.itemSize)
    attribute.needsUpdate = true
  }

  build(seed, model, day) {
    const prior = this.prior
    if (
      !prior ||
      this.priorSeed !== seed ||
      prior.profile !== model.profile ||
      prior.branches.length !== model.branches.length
    ) {
      this.rebuild(seed, model)
      this.priorSeed = seed
    } else if (prior.height !== model.height) {
      this.extend(model)
    }
    if (prior !== model) {
      const tint = new THREE.Color()
      model.branches.forEach((b, i) =>
        tint.set(tints[b.tint] || tints.green).toArray(this.colors.array, i * 3),
      )
      this.upload(this.colors, model.branches.length)
      this.prior = model
    }
    const { daylight, snow, shade } = this.leavesMesh.material.uniforms
    daylight.value = day ? 0.29 : 0
    snow.value.set(day ? '#ffffff' : '#cbe6ff')
    shade.value.set(day ? '#073837' : '#041d34')
  }

  rebuild(seed, model) {
    this.cursor = this.width = 0
    this.floor = Infinity
    this.whorls = model.branches.map((b) => ({
      ...b,
      level: 1,
      radius: b.needles * 0.034,
      sectionCount: sections,
      segmentCount: segments,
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
        count,
        sizeVariance: 0.23,
        start: 0,
      },
    })
    this.leaves = this.branches = this.whorls = null
    // Keep an immutable reference pose. Repeated feeds must never accumulate rounding errors.
    this.base = model.branches
    this.baseWood = this.branchesMesh.geometry.attributes.position.array.slice()
    this.baseShoots = this.shoots.array.slice(0, this.cursor * 16)
  }

  extend(model) {
    this.width = 0
    this.floor = Infinity
    const wood = this.branchesMesh.geometry.attributes.position
    const shoots = this.shoots.array
    // EZ Tree stores the trunk first, followed by rings of branch vertices.
    const options = this.options.branch
    let ring = (options.sections[0] + 1) * (options.segments[0] + 1)
    for (let i = 0; i < model.branches.length; i++) {
      const current = model.branches[i],
        base = this.base[i]
      // Between whorls, pitch, radius, bend and shoot orientations stay fixed.
      // Only section centres and shoot origins move along each bough.
      const ratio = current.length / base.length
      const shift = current.origin - base.origin * ratio
      this.boughs.setX(i, current.origin)
      this.boughs.setW(i, 1 / (current.length + 0.65 * current.needles))
      for (let j = 0; j < count; j++) {
        const offset = (i * count + j) * 16
        shoots[offset + 12] = this.baseShoots[offset + 12] * ratio
        shoots[offset + 13] = this.baseShoots[offset + 13] * ratio + shift
        shoots[offset + 14] = this.baseShoots[offset + 14] * ratio
        this.includeBounds(shoots, offset)
      }
      for (let j = 0; j <= sections; j++, ring += segments + 1) {
        // Opposite points in this EZ Tree ring give its centre. Translate the
        // whole ring by the same amount, preserving its radius and normals.
        for (let axis = 0; axis < 3; axis++) {
          const index = ring * 3 + axis
          const centre = (this.baseWood[index] + this.baseWood[index + (3 * segments) / 2]) * 0.5
          const delta = (ratio - 1) * centre + (axis === 1 ? shift : 0)
          for (let k = index; k <= index + 3 * segments; k += 3) wood.array[k] = this.baseWood[k] + delta
        }
      }
    }
    wood.needsUpdate = true
    this.fitCanopy()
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
  let frame,
    lastHeight,
    disposed = false
  let pending
  let loaded = false
  loadPine()
    .then(() => {
      loaded = true
      if (!disposed && pending) schedule()
    })
    .catch(onError)

  function schedule() {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      try {
        fir.build(...pending)
        pending = null
        redraw(true)
        observer.observe(canvas)
        onReady()
      } catch (error) {
        console.error(error)
        onError()
      }
    })
  }
  // CSS animates the camera over multiple frames. Let the existing texture
  // scale during the transition and reallocate the GL buffer once it settles.
  let resizeTimer
  const observer = new ResizeObserver(() => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (!disposed) redraw(false)
    }, 100)
  })
  function redraw(force) {
    const h = Math.min(2048, Math.max(720, Math.round(canvas.clientHeight * devicePixelRatio * 1.3)))
    if (!force && h === lastHeight) return
    if (h !== lastHeight) renderer.setSize(Math.round(0.8 * h), h, false)
    lastHeight = h
    renderer.render(scene, camera)
  }

  return {
    render(seed, model, day) {
      pending = [seed, model, day]
      if (loaded) schedule()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      clearTimeout(resizeTimer)
      disposed = true
      for (const mesh of [fir.leavesMesh, fir.branchesMesh]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      getLeafTexture()?.dispose()
      renderer.dispose()
      if (!context.isContextLost()) renderer.forceContextLoss()
    },
  }
}
