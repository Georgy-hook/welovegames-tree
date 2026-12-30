import { webglOptions } from '../webglOptions.js'
import { fieldLight } from '../fieldLight.js'
import { firLights, lightNeedles } from './firLights.js'
import { shadePass } from './shadePass.js'
import { publishShade } from './shadeField.js'
import { runFirWorker, connectFirWorker, watchValleyLight, sameValleyLight } from './offscreen.js'
import { motionAllowed } from '../motion.js'
import { stages } from './stages.js'
import { branchCapacity as capacity, growth, growthFrame, sameTree, wavePeriod } from './growth'
import * as THREE from 'three'
import { loadPine, getLeafTexture } from './textures'
import { cachePineChannels, isSwiftShader } from './pineChannels.js'
import { needlePass, usableSurface, visibleNeedles } from './needlePass'
import { createFittings } from './fittings.js'
import { createPresentStage, seatTrunk } from './presentStage.js'
import {
  vertexShader,
  fragmentShader,
  snowAmount,
  snowExposure,
  lampSpill,
  powderDepth,
} from './needles'
import { snowCells } from '../valley/snowPack.js'
import { createTinsel } from './tinselStage.js'
import { Tree, LeafType, TreeType, Billboard } from '@dgreenheck/ez-tree'

// A module worker can reuse this exact, already cached engine graph.
export function createWorkerView(...args) {
  return connectFirWorker(import.meta.url, ...args)
}
if (typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope) {
  runFirWorker(createView)
}

const tints = {
  green: '#11955a',
  blue: '#499ae6',
  violet: '#ae64ec',
  orange: '#f2792d',
}

const count = 16
const sizeVariance = 0.23
const sections = 6,
  segments = 4

const right = new THREE.Vector3(1, 0, 0)
const up = new THREE.Vector3(0, 1, 0)
const identity = new THREE.Quaternion()
const fullHeight = stages.at(-1).from
const ringValues = (sections + 1) * (segments + 1) * 3

function scaffold(b) {
  return {
    ...b,
    level: 1,
    radius: b.needles * 0.034,
    sectionCount: sections,
    segmentCount: segments,
    origin: new THREE.Vector3(0, b.origin, 0),
    orientation: new THREE.Euler(b.pitch, b.yaw, 0, 'YXZ'),
  }
}

function cloneStream(rng) {
  return Object.assign(new rng.constructor(0), rng)
}
const axes = Array.from({ length: segments }, (_, j) => {
  const angle = (2 * Math.PI * j) / segments
  return new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle))
})
axes.push(axes[0])

export class WinterFir extends Tree {
  shootMatrix = new THREE.Matrix4()
  shootRotation = new THREE.Quaternion()
  scaleVector = new THREE.Vector3()
  shoots = new THREE.InstancedBufferAttribute(new Float32Array(capacity * count * 16), 16)
  baseOrigins = new Float64Array(capacity * count * 3)
  boughs = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4, false, count)
  colors = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4, false, count)

  lamps = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4, false, count)

  generateChildBranches() {
    // EZ Tree has finished the trunk. Reserve the exact final buffers once
    // instead of growing JS arrays and copying thousands of temporary vectors.
    const tree = this.branches
    this.vertex = tree.verts.length / 3
    const vertices = this.vertex + this.whorls.length * (sections + 1) * (segments + 1)
    for (const key of ['verts', 'normals', 'uvs']) {
      // Young boughs can grow tenfold. Keep their rest positions in double
      // precision until EZ Tree creates the final Float32 GPU buffers.
      const Storage = key === 'verts' ? Float64Array : Float32Array
      const data = new Storage(vertices * (key === 'uvs' ? 2 : 3))
      data.set(tree[key])
      tree[key] = data
    }
    const indices = new Uint16Array(tree.indices.length + this.whorls.length * sections * segments * 6)
    indices.set(tree.indices)
    let index = tree.indices.length
    tree.indices = indices
    for (let b = 0; b < this.whorls.length; b++) {
      for (let i = 0; i <= sections; i++) {
        const first = this.vertex + (b * (sections + 1) + i) * (segments + 1)
        for (let j = 0; j <= segments; j++) {
          const v = first + j
          tree.uvs[v * 2] = j / segments
          tree.uvs[v * 2 + 1] = i % 2
          if (j === segments || i === sections) continue
          const next = v + segments + 1
          indices[index++] = v
          indices[index++] = next
          indices[index++] = v + 1
          indices[index++] = v + 1
          indices[index++] = next
          indices[index++] = next + 1
        }
      }
    }
    this.fan.setFromAxisAngle(right, this.options.leaves.angle / (180 / Math.PI))
    if (this.prefix) {
      // Resume at the old leader. Reuse the original pose, never an animated
      // frame, so appending many whorls cannot compound rounding errors.
      const offset = (this.vertex + this.prefix * (sections + 1) * (segments + 1)) * 3
      tree.verts.set(this.baseWood.subarray(0, offset))
      tree.normals.set(this.branchesMesh.geometry.attributes.normal.array.subarray(0, offset))
      this.vertex = offset / 3
      this.cursor = this.prefix * count
      this.rng = this.nextWhorlRng
      if (this.future) this.takeBranches()
    }
    this.branchQueue.push(...this.whorls.slice(this.prefix))
  }

  // A rush can skip twenty tiers between two frames. Generate the next
  // shoots in small, independent idle slices. Each prefix stores the exact
  // random stream position, so a feed can interrupt this work at any point.
  prepareBranches(limit) {
    const tree = this.prior
    if (tree?.treeKey !== 'world' || tree.height >= fullHeight) return false
    if (!this.future) {
      const branches = growth({ ...tree, height: fullHeight }, { lights: false }).branches
      const start = this.base.length - 1
      const values = (branches.length - 1 - start) * ringValues
      const next = new WinterFir()
      next.options = { ...this.options, leaves: { ...this.options.leaves, sizeVariance } }
      next.fan.copy(this.fan)
      next.branches = { verts: new Float64Array(values), normals: new Float32Array(values) }
      next.rng = cloneStream(this.nextWhorlRng)
      next.width = next.vertex = next.cursor = 0
      next.floor = Infinity
      this.future = { start, ready: start, next, branches, after: [] }
    }
    const f = this.future
    const end = Math.min(f.branches.length - 1, f.ready + limit)
    while (f.ready < end) {
      f.next.generateBranch(scaffold(f.branches[f.ready]))
      f.after[++f.ready] = cloneStream(f.next.rng)
    }
    return f.ready < f.branches.length - 1
  }

  takeBranches() {
    const { start, ready, branches, next, after } = this.future
    const end = Math.min(this.whorls.length - 1, ready)
    const begin = this.prefix
    if (end > begin) {
      const range = (array, stride) => array.subarray((begin - start) * stride, (end - start) * stride)
      for (const key of ['verts', 'normals'])
        this.branches[key].set(range(next.branches[key], ringValues), this.vertex * 3)
      this.shoots.array.set(range(next.shoots.array, count * 16), begin * count * 16)
      this.baseOrigins.set(range(next.baseOrigins, count * 3), begin * count * 3)
      this.boughs.array.set(range(next.boughs.array, 4), begin * 4)
      this.base = this.base.slice(0, begin).concat(branches.slice(begin, end))
      this.prefix = end
      this.cursor = end * count
      this.vertex += ((end - begin) * ringValues) / 3
      this.rng = after[end]
    }
    if (end < this.whorls.length - 1 || end === branches.length - 1) this.future = null
  }

  // Specialization of EZ Tree 1.1's evergreen branch and leaf loops (MIT,
  // Daniel Greenheck). Cache section transforms and reuse scratch space.
  rings = Array.from({ length: sections + 1 }, () => ({
    origin: new THREE.Vector3(),
    rotation: new THREE.Quaternion(),
  }))
  fan = new THREE.Quaternion()
  turn = new THREE.Quaternion()
  scratchRotation = new THREE.Quaternion()
  vector = new THREE.Vector3()
  angles = new THREE.Euler()

  fillBranch(branch) {
    const { verts, normals } = this.branches
    const { origin, orientation } = branch
    const { gnarliness, force } = this.options.branch
    const { scratchRotation: rotation, turn, vector, angles, rings, rng } = this
    for (let i = 0; i <= sections; i++) {
      const radius = i === sections ? 0.001 : branch.radius * (1 - i / sections)
      const ring = rings[i]
      ring.origin.copy(origin)
      ring.rotation.setFromEuler(orientation)
      for (const axis of axes) {
        const offset = this.vertex++ * 3
        vector
          .copy(axis)
          .multiplyScalar(radius)
          .applyQuaternion(ring.rotation)
          .add(origin)
          .toArray(verts, offset)
        vector.copy(axis).applyQuaternion(ring.rotation).normalize().toArray(normals, offset)
      }
      origin.add(vector.set(0, branch.length / sections, 0).applyQuaternion(ring.rotation))
      const bend = Math.max(1, 1 / Math.sqrt(radius)) * gnarliness[1]
      orientation.x += rng.random(bend, -bend)
      orientation.z += rng.random(bend, -bend)
      // No twist and vertical force, so the target rotation is identity.
      rotation.setFromEuler(orientation).rotateTowards(identity, force.strength / radius)
      orientation.setFromQuaternion(rotation)
    }
    const radial = rng.random()
    for (let i = 0; i < count; i++) {
      const start = rng.random()
      const j = Math.floor(start * sections)
      const a = rings[j],
        b = rings[j + 1]
      const alpha = (start - j / sections) / (1 / sections)
      vector.lerpVectors(a.origin, b.origin, alpha)
      // Preserve the library's Euler conversion at gimbal lock.
      angles.setFromQuaternion(rotation.copy(b.rotation).slerp(a.rotation, alpha))
      turn.setFromAxisAngle(up, 2 * Math.PI * (radial + i / count)).multiply(this.fan)
      angles.setFromQuaternion(rotation.setFromEuler(angles).multiply(turn))
      this.generateLeaf(vector, angles)
    }
  }

  generateBranch(branch) {
    if (!branch.level) return super.generateBranch(branch)
    // The terminal shoot is generated last. Appending a whorl must not
    // change the crown tip by consuming its random stream.
    if (branch.pitch === 0) {
      this.nextWhorlRng = this.rng
      this.rng = new this.rng.constructor(this.options.seed)
    }
    this.options.leaves.size = branch.needles
    this.boughs.setXYZW(
      this.cursor / count,
      branch.pitch > 1
        ? branch.origin.y
        : branch.origin.y + branch.length * (branch.pitch === 0 ? 0.63 : 1),
      branch.pitch > 1 ? 1 / Math.tan(branch.pitch) : 0,
      1 / branch.needles,
      1 / (branch.length + 0.65 * branch.needles),
    )
    this.fillBranch(branch)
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
    origin.toArray(this.baseOrigins, this.cursor * 3)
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
      mesh.geometry.setAttribute('bulbLight', this.lamps)
      mesh.frustumCulled = false
      mesh.material = new THREE.ShaderMaterial({
        uniforms: {
          // Each canvas owns a GPU texture but shares the decoded image.
          pineMap: { value: getLeafTexture()?.clone() },
          wave: { value: new THREE.Vector4(0, 0, 0, 0) },
          socket: { value: new THREE.Vector4(0, 0, 0, 0) },
          parcels: { value: Array.from({ length: 5 }, () => new THREE.Vector4(0, 0, 0, 0)) },
          parcelRoll: { value: new THREE.Vector3() },
          parcelSides: { value: new THREE.Vector2() },
          tipColor: { value: new THREE.Vector4() },
          glint: { value: new THREE.Color() },
          touchPoint: { value: new THREE.Vector2() },
          depthSample: { value: false },
          accumulation: { value: 0 },
          powder: { value: new Float32Array(snowCells) },
          daylight: { value: 0 },
          backLight: { value: new THREE.Color() },
          skyLight: { value: new THREE.Color() },
          keyDirection: { value: new THREE.Vector3() },
          fillDirection: { value: new THREE.Vector3() },
          crownLight: { value: new THREE.Color(0) },
          snow: { value: new THREE.Color() },
          shade: { value: new THREE.Color() },
        },
        vertexShader,
        fragmentShader,
        side: THREE.DoubleSide,
      })
    }
    mesh.geometry.instanceCount = this.cursor
    if (!this.prefix) this.fitCanopy()
  }

  fitCanopy() {
    this.upload(this.shoots, this.cursor)
    this.upload(this.boughs, this.cursor / count)
    const horizontal = Math.min(1, 39.9 / this.width)
    const lift = Math.max(0, 0.4 - this.floor)
    const vertical = 88 / (88 + lift)
    this.leavesMesh.scale.set(horizontal, vertical, horizontal)
    this.leavesMesh.position.y = lift * vertical
  }

  upload(attribute, length) {
    attribute.clearUpdateRanges()
    attribute.addUpdateRange(0, length * attribute.itemSize)
    attribute.needsUpdate = true
  }

  build(seed, model, day, amount, palette) {
    const prior = this.prior
    const differentTree = this.priorSeed !== seed || !sameTree(prior, model)
    // Keep the canvas and the CPU arrays, but release the old tree's bindings
    // and instance buffers. Only a growing tree should use incremental uploads.
    if (prior && differentTree) this.leavesMesh.geometry.dispose()
    if (!prior || differentTree || prior.branches.length !== model.branches.length) {
      this.rebuild(seed, model)
      this.priorSeed = seed
    } else if (prior.height !== model.height) {
      this.extend(model)
    }
    if (prior !== model || palette !== this.palette) {
      lampSpill(this.lamps.array, model, palette)
      this.upload(this.lamps, model.branches.length)
      this.palette = palette
    }
    if (prior !== model) {
      const tint = new THREE.Color()
      const exposure = snowExposure(model.branches)
      model.branches.forEach((b, i) => {
        tint.set(tints[b.tint] || tints.green).toArray(this.colors.array, i * 4)
        this.colors.setW(i, exposure[i])
      })
      this.upload(this.colors, model.branches.length)
      this.prior = model
    }
    const uniforms = this.leavesMesh.material.uniforms
    const tips = {
      frost: [0.41, 0.88, 1, 0.87],
      amber: [1, 0.54, 0.035, 0.88],
      ruby: [1, 0.042, 0.19, 0.81],
    }
    uniforms.tipColor.value.set(...(tips[model.tips] ?? [0, 0, 0, 0]))
    uniforms.accumulation.value = snowAmount(amount)
    lightNeedles(uniforms, day)
  }

  rebuild(seed, model) {
    this.cursor = this.width = 0
    this.floor = Infinity
    this.prefix =
      this.priorSeed === seed && sameTree(this.prior, model) && this.base.length < model.branches.length
        ? this.base.length - 1
        : 0
    if (!this.prefix) this.future = null
    this.whorls = model.branches.map((b, i) => (i < this.prefix ? null : scaffold(b)))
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
        sizeVariance,
        start: 0,
      },
    })
    seatTrunk(this)
    this.baseWood = this.branches.verts
    this.leaves = this.branches = this.whorls = null
    // Keep an immutable reference pose. Repeated feeds must never accumulate rounding errors.
    this.base = this.prefix
      ? this.base.slice(0, this.prefix).concat(model.branches.slice(this.prefix))
      : model.branches

    if (this.prefix) this.extend(model)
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
      this.boughs.setX(
        i,
        current.pitch > 1
          ? current.origin
          : current.origin + current.length * (current.pitch === 0 ? 0.63 : 1),
      )
      this.boughs.setW(i, 1 / (current.length + 0.65 * current.needles))
      for (let j = 0; j < count; j++) {
        const offset = (i * count + j) * 16
        const xyz = (i * count + j) * 3
        shoots[offset + 12] = this.baseOrigins[xyz] * ratio
        shoots[offset + 13] = this.baseOrigins[xyz + 1] * ratio + shift
        shoots[offset + 14] = this.baseOrigins[xyz + 2] * ratio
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

export function createView(
  canvas,
  context,
  onError,
  onReady,
  onSurface,
  onPresents,
  onBare = onError,
  host,
) {
  const hidden = () => (host ? host.hidden : document.hidden)
  const animateHere = host?.animate ?? motionAllowed
  const height = () => host?.height ?? canvas.clientHeight
  const renderer = new THREE.WebGLRenderer({ canvas, context, ...webglOptions })
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-40, 40, 100, 0, 0.1, 220)
  camera.position.z = 120
  const fir = new WinterFir()
  const checkFrame = needlePass(context, fir.leavesMesh, camera)
  const lights = firLights(scene)
  const sunlight = lights.key
  // A single stable light-space view includes the treetop, the lowest
  // branches and the bows. Its depth also lights the snow outside the canvas.
  sunlight.castShadow = true
  Object.assign(sunlight.shadow.camera, {
    left: -57,
    right: 57,
    top: 54,
    bottom: -63,
    near: 2,
    far: 300,
  })
  sunlight.shadow.camera.updateProjectionMatrix()
  sunlight.shadow.mapSize.setScalar(768)
  sunlight.shadow.normalBias = 0.055
  sunlight.shadow.bias = -0.00026
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  scene.add(fir)
  let frame,
    lastHeight,
    disposed = false
  let pending, pineCache
  let needsSurface = false,
    surfaceTarget,
    retried,
    sampleNumber = 0
  // A small, non-multisampled picking pass. Use the same positions, snow
  // shader and alpha cutoff as the visible tree, independent of CSS zoom.
  const pickingCamera = new THREE.OrthographicCamera(-40, 40, 0, 100, 0.1, 220)
  pickingCamera.position.z = 120
  // A graft or an instant growth step changes the entire visible envelope.
  // Read the new geometry offscreen, retaining the previous complete frame
  // until the new braid can be drawn. Never wait synchronously for the GPU.
  let fitting
  function measureSurface() {
    const model = fir.prior
    const width = 400,
      height = 500
    surfaceTarget ??= new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.SRGBColorSpace })
    const pixels = new Uint8Array(width * height * 4)
    const uniforms = fir.leavesMesh.material.uniforms
    const wave = uniforms.wave.value.clone()
    const socket = uniforms.socket.value
    try {
      renderer.setRenderTarget(surfaceTarget)
      uniforms.depthSample.value = true
      uniforms.wave.value.setScalar(0)
      uniforms.socket.value = fittings.restingSocket
      fir.branchesMesh.visible = false
      fittings.group.visible = false
      presents.group.visible = false
      trim?.hide(true)
      renderer.render(scene, pickingCamera)
      return renderer.readRenderTargetPixelsAsync(surfaceTarget, 0, 0, width, height, pixels).then(
        () => ({ width, height, pixels, model, hasGlass: fittings.hasGlass }),
        () => null,
      )
    } finally {
      fir.branchesMesh.visible = true
      fittings.group.visible = true
      presents.group.visible = true
      trim?.hide(false)
      uniforms.depthSample.value = false
      uniforms.wave.value.copy(wave)
      uniforms.socket.value = socket
      renderer.setRenderTarget(null)
    }
  }
  function readSurface(query, sample = measureSurface()) {
    needsSurface = false
    const request = ++sampleNumber
    const model = fir.prior
    const current = () =>
      !disposed && request === sampleNumber && model === fir.prior && (!pending || pending[1] === model)
    sample
      .then(async (surface) => {
        if (!current()) return
        const visible = await visibleNeedles(context, query)
        if (!current()) return
        // A working picking pass doesn't guarantee a visible tree, nor
        // should a failed readback alone disable a healthy screen draw.
        const usable = surface && usableSurface(surface)
        const bare = visible === false || (visible == null && usable === false)
        if (!bare) {
          retried = null
          if (usable) {
            trim?.measure(surface)
            presents.surface?.(surface)
          }
          onSurface(usable ? surface : null)
          return
        }
        // A lost upload need not raise a WebGL error. Give this model one
        // clean draw with a fresh texture upload before using its 2D canopy.
        if (retried === model) return onBare(model)
        retried = model
        fir.leavesMesh.geometry.dispose()
        pineCache?.restore()
        pineCache = undefined
        fir.leavesMesh.material.uniforms.pineMap.value.needsUpdate = true
        shadowModel = null
        needsSurface = true
        schedule()
      })
      .catch(() => {
        if (current()) onSurface(null)
      })
      .finally(() => {
        if (query) context.deleteQuery(query)
      })
  }
  function prepareFit(model) {
    const ticket = (fitting = { model, sample: measureSurface(), waiting: true })
    const proceed = (surface) => {
      if (ticket !== fitting || disposed || !ticket.waiting) return
      clearTimeout(timer)
      ticket.waiting = false
      if (surface && usableSurface(surface)) ticket.surface = surface
      schedule()
    }
    // A suspended driver must not stall a scene. A late readback can still
    // refine the live strand via readSurface, if this is still the same tree.
    const timer = setTimeout(proceed, 180)
    ticket.sample.then(proceed)
  }
  let loaded = false
  loadPine()
    .then(() => {
      loaded = true
      if (!disposed && pending) schedule()
    })
    .catch(() => {
      if (!disposed) onError('network')
    })

  // Only one transient runs per canvas. Inputs coalesce before a frame,
  // and a newer model always starts from the last committed geometry.
  const plant = host ? null : canvas.closest('.plant')
  const portrait = !host && !!canvas.closest('.fir-portrait')
  const clearing = host?.shade || (plant?.closest('.view') && ((data) => publishShade(canvas, data)))
  const ground = clearing && shadePass(renderer, sunlight, clearing)
  // Software sampling costs more than the draw calls saved by batching.
  const software = !portrait && isSwiftShader(renderer)
  const fittings = createFittings(
    renderer,
    scene,
    fir,
    host ? null : canvas.parentElement.parentElement,
    schedule,
    camera,
    !software,
    host,
  )
  const presents = createPresentStage(scene, plant, schedule, onPresents, host, renderer)
  const trim = host ? null : createTinsel(scene, canvas, schedule, fittings.pendants)
  const looseSnow = new Array(snowCells).fill(0)
  let dayMode,
    transition,
    lastSharedWave = -Infinity
  function settle() {
    if (!transition) return
    if (transition.grow) fir.extend(fir.prior)
    fir.leavesMesh.material.uniforms.wave.value.setScalar(0)
    transition = null
  }

  let busyRoom = false,
    warm
  function prepare() {
    if (
      !busyRoom ||
      disposed ||
      hidden() ||
      warm ||
      fir.prior?.treeKey !== 'world' ||
      fir.prior.height >= fullHeight
    )
      return
    const run = (idle) => {
      warm = null
      if (!busyRoom || disposed || hidden()) return
      if (idle && idle.timeRemaining() < 2 && !idle.didTimeout) return prepare()
      if (fir.prepareBranches(10)) prepare()
    }
    warm = globalThis.requestIdleCallback
      ? requestIdleCallback(run, { timeout: 500 })
      : setTimeout(run, 45)
  }
  function schedule() {
    if (loaded && !disposed && !hidden() && !frame) frame = requestAnimationFrame(step)
  }

  let shadowModel,
    shadowLight,
    currentLight,
    shadowTop,
    shadowPresents,
    wasRocking = false
  let lastPose = -Infinity,
    animating = false,
    turnPending = false
  function step(now) {
    frame = null
    if (disposed || hidden() || !loaded || (!pending && !fir.prior)) return
    try {
      if (pending) {
        const ongoing = transition
        settle()
        const previous = fir.prior
        const [seed, model, day] = pending
        fir.build(...pending)
        host?.glass.lights(model.bulbs)
        prepare()
        if (!portrait && !previous)
          pineCache = cachePineChannels(renderer, fir.leavesMesh.material, software)
        needsSurface ||= !!onSurface && model !== previous
        pending = null
        const changed = !sameTree(previous, model)
        const heightChange = changed ? 0 : model.height - previous.height
        const grow = !portrait && heightChange > 0 && heightChange <= 50 && model.height <= fullHeight
        if (fitting?.model !== model) {
          fitting = null
          if (
            trim &&
            needsSurface &&
            canvas.dataset.tinsel &&
            model.tinsel?.turns &&
            previous?.treeKey === model.treeKey &&
            previous.seed === model.seed &&
            (changed || heightChange)
          )
            prepareFit(model)
        }
        const lightingChange = !changed && dayMode !== day && !globalThis.valleyLight
        dayMode = day
        if (animateHere() && (changed || previous !== model || lightingChange)) {
          const collective = !changed && !lightingChange && heightChange > 0 && model.treeKey === 'world'
          // A busy room can send another growth snapshot before the light
          // reaches the star. Update geometry immediately, finish that sweep.
          if (collective && now - lastSharedWave < wavePeriod) {
            if (ongoing) transition = { ...ongoing, grow: null }
          } else {
            if (collective) lastSharedWave = now
            transition = {
              duration: portrait ? (changed ? 770 : 515) : changed ? 1100 : grow ? 860 : 680,
              grow: grow ? previous : null,
              reverse: lightingChange ? !day : heightChange < 0,
              power: grow ? 0.93 : lightingChange ? 0.51 : 0.71,
              flex: grow ? 0.125 : lightingChange ? 0 : 0.055,
              color: grow ? 0xffc965 : day ? 0xffe6a3 : 0x78edff,
            }
          }
        }
      }
      if (fitting?.waiting) return
      const effect = transition
      // Do not wait for the next 30 Hz growth or swing pose to show a
      // turn. Merge the samples into a single draw at most once per 60 Hz
      // frame. The camera, particles and easing stay on the same clock.
      const interval = 1000 / (turnPending ? 60 : 30) - 1
      let growthFraction = 1
      if (effect) {
        effect.start ??= now
        const elapsed = now - effect.start
        if (elapsed >= effect.duration || !animateHere() || effect.signal?.aborted) {
          settle()
        } else {
          // Limit the full-resolution pass, particularly on high-DPI phones.
          if (now - effect.last < interval) {
            frame = requestAnimationFrame(step)
            return
          }
          effect.last = now
          const t = elapsed / effect.duration
          if (effect.grow) {
            const progress = Math.min(1, elapsed / 480)
            growthFraction = 1 - (1 - progress) ** 2
            fir.extend(growthFrame(effect.grow, fir.prior, growthFraction))
            if (progress === 1) effect.grow = null
          }
          const { wave, glint } = fir.leavesMesh.material.uniforms
          glint.value.setHex(effect.color)
          const strength = Math.min(1, (1 - t) * (effect.tap ? 1.5 : 6))
          const front = effect.tap ? t * (effect.cue ? 51 : 38) : (effect.reverse ? 1 - t : t) * 124 - 10
          wave.value.set(
            front,
            strength * effect.power,
            strength * effect.flex,
            effect.cue ?? (effect.tap ? 1 : 0),
          )
          frame = requestAnimationFrame(step)
        }
      } else if (animating && now - lastPose < interval) {
        schedule()
        return
      }
      turnPending = false
      lastPose = now
      const uniforms = fir.leavesMesh.material.uniforms
      for (let i = 0; i < snowCells; i++)
        uniforms.powder.value[i] = powderDepth(uniforms.accumulation.value, looseSnow[i])
      // The live clock only changes uniforms. Keep branch and ornament
      // buffers, ongoing growth and the depth sample for the hooks intact.
      const source = fieldLight(dayMode)
      if (!sameValleyLight(currentLight, source)) {
        currentLight = source
        lights.set(dayMode, source)
        lightNeedles(uniforms, dayMode, source)
      }
      const rocking = presents.update(now, fir.prior, dayMode, uniforms, fir.palette, fittings.topper)
      // Resolve contact against the same swinging glass the player sees this frame.
      animating =
        fittings.update(
          now,
          uniforms,
          dayMode,
          trim &&
            (() =>
              trim.update(fir.prior, dayMode, now, animateHere(), growthFraction, fitting?.surface)),
        ) || rocking
      const parcels = presents.group.children.length
      const refresh =
        (parcels || ground) &&
        (shadowLight !== currentLight ||
          shadowTop !== fittings.seated ||
          shadowPresents !== parcels ||
          rocking ||
          wasRocking ||
          (shadowModel !== fir.prior && !effect?.grow))
      const resolveGround =
        refresh && ground && (!rocking || shadowLight !== currentLight || shadowPresents !== parcels)
      if (refresh) {
        fir.leavesMesh.customDepthMaterial = fir.leavesMesh.material
        fir.leavesMesh.castShadow = true
        renderer.shadowMap.needsUpdate = true
        // A new parcel may arrive before the last whorl has fully opened.
        // Refresh once more when the branches reach their final positions.
        shadowModel = effect?.grow ? null : fir.prior
        shadowPresents = parcels
        shadowLight = currentLight
        shadowTop = fittings.seated
      }
      wasRocking = rocking
      if (animating) schedule()
      const first = !lastHeight
      if (needsSurface && (!effect?.grow || fitting)) {
        readSurface(
          checkFrame(() => redraw(true)),
          fitting?.sample,
        )
        fitting = null
      } else redraw(true)
      if (resolveGround) ground.update(fir.prior.treeKey, dayMode)
      if (first) {
        observer?.observe(canvas)
        onReady()
        // Don't spend the reveal compiling shaders on a cold context.
        if (transition) transition.start = performance.now()
      }
    } catch (error) {
      console.error(error)
      onError()
    }
  }

  function reactToScene(event) {
    const cue = event.detail
    if (!cue || cue.signal?.aborted || !animateHere() || !fir.prior || pending || transition?.grow)
      return
    const { x, y, power, kind, color, signal } = cue
    if (![x, y, power].every(Number.isFinite)) return
    trim?.impulse(cue)
    fir.leavesMesh.material.uniforms.touchPoint.value.set((x - 0.5) * 80, (1 - y) * 100)
    if (kind === 'rustle') {
      transition = { tap: true, duration: 580, power, flex: -0.16, color }
      schedule()
      return
    }
    const impulse = { paw: 0.28, snow: 0.23, gust: 0.32, breeze: 0.21, shine: 0.055 }
    transition = {
      tap: true,
      // Mode 3 bends the outer sprays. A bounded set of windward
      // pendants receives its own physical impulses through fir-swing.
      cue: kind === 'breeze' ? 3 : 2,
      signal,
      duration: kind === 'paw' ? 630 : 840,
      power: power * (kind === 'shine' ? 1.15 : 0.74),
      flex: (impulse[kind] ?? 0.15) * power,
      color,
    }
    schedule()
  }

  function visibility() {
    cancelAnimationFrame(frame)
    frame = null
    if (hidden()) {
      // No offscreen draws. Settle on the first visible frame.
      if (transition) transition.duration = 0
      presents.reset()
      clearTimeout(resizeTimer)
    } else if (loaded && (transition || pending || fir.prior)) {
      fittings.detail(height())
      prepare()
      resizeTimer = setTimeout(() => {
        if (!disposed && !hidden() && fir.prior) redraw(false)
      }, 100)
      schedule()
    }
  }
  if (!host) document.addEventListener('visibilitychange', visibility)
  const stopLighting = !host && ground ? watchValleyLight(schedule) : null
  plant?.addEventListener('fir-cue', reactToScene)
  // CSS animates the camera over multiple frames. Let the existing texture
  // scale during the transition and reallocate the GL buffer once it settles.
  let resizeTimer
  const observer = host ? null : new ResizeObserver(resize)
  function resize() {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (!disposed && !hidden() && fir.prior) {
        fittings.detail(height())
        redraw(false)
      }
    }, 100)
  }
  function redraw(force) {
    if (fitting?.waiting) return
    // While the camera is zooming, leave resizing to the debounced observer.
    // Reading layout and reallocating a multisampled buffer per frame is costly.
    if (force && lastHeight) return draw()
    const h = Math.min(2048, Math.max(512, Math.round(height() * (host?.dpr ?? devicePixelRatio) * 1.2)))
    if (!force && h === lastHeight) return
    if (h !== lastHeight) renderer.setSize(Math.round(0.8 * h), h, false)
    lastHeight = h
    draw()
  }
  function draw() {
    renderer.render(scene, camera)
    host?.glass.present()
  }

  return {
    visibility,
    resize,
    schedule,
    cue: (detail) => reactToScene({ detail }),
    swing: fittings.swing,
    turn(rows) {
      if (fittings.turn(rows)) turnPending = true
    },
    gift: presents.tap,
    cover(tiers, gifts) {
      if (disposed) return
      // The first weather sample can arrive while the pine map or parcel
      // library is still loading. Both stages retain it for the first draw.
      let changed = presents.cover(gifts)
      for (let i = 0; i < snowCells; i++) {
        if (looseSnow[i] === tiers[i]) continue
        looseSnow[i] = tiers[i]
        changed = true
      }
      if (changed) schedule()
    },
    decorate(next) {
      fittings.decorate(next)
      const crowded = !!next?.crowded
      if (crowded && !busyRoom) {
        busyRoom = true
        prepare()
      } else busyRoom = crowded
    },
    render(seed, model, day, amount, palette) {
      if (disposed) return
      // Crossing sunrise/sunset also flips the HUD theme. Do not let that
      // second signal cancel a gust, growth or a topper settling into place.
      if (
        globalThis.valleyLight &&
        !pending &&
        model === fir.prior &&
        seed === fir.priorSeed &&
        palette === fir.palette &&
        snowAmount(amount) === fir.leavesMesh.material.uniforms.accumulation.value
      ) {
        dayMode = day
        schedule()
        return
      }
      presents.prepare(model)
      pending = [seed, model, day, amount, palette]
      // Input can arrive inside a frame. Waiting for the next RAF would
      // composite the previous player's glass over the new tree's buttons.
      // Keep ordinary growth, camera motion and item changes coalesced.
      if (loaded && !hidden() && fir.prior && fir.prior.treeKey !== model.treeKey) {
        if (!host && ground) publishShade(canvas, null)
        if (fir.prior.seed === model.seed) presents.reset()
        cancelAnimationFrame(frame)
        animating = false
        step(performance.now())
      } else schedule()
    },
    dispose() {
      cancelAnimationFrame(frame)
      ground?.dispose()
      if (!host && ground) publishShade(canvas, null)
      if (warm) {
        if (globalThis.requestIdleCallback) cancelIdleCallback(warm)
        else clearTimeout(warm)
      }
      if (!host) document.removeEventListener('visibilitychange', visibility)
      stopLighting?.()
      plant?.removeEventListener('fir-cue', reactToScene)
      presents.dispose()
      trim?.dispose()
      fittings.dispose()
      observer?.disconnect()
      clearTimeout(resizeTimer)
      disposed = true
      for (const mesh of [fir.leavesMesh, fir.branchesMesh]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      if (pineCache) pineCache.dispose()
      else fir.leavesMesh.material.uniforms?.pineMap?.value?.dispose()
      surfaceTarget?.dispose()
      sunlight.shadow.dispose()
      renderer.dispose()
      if (!context.isContextLost()) renderer.forceContextLoss()
    },
  }
}
