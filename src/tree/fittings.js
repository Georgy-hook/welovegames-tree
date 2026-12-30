import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { toppers } from '../toppers.js'
import { motionAllowed } from '../motion.js'
import { starColor } from '../nightLight.js'
import { createDecals, printMaterial } from './decal.js'
import {
  createPendantMotion,
  insertion,
  mounting,
  seatY,
  topperHeight,
  motif,
  detailLibrary,
  followMount,
} from './mounts.js'
import { createContact } from './contact.js'
import { glassTint, prepareGlassFinish } from './glassFinish.js'
import { assignGlassSources, glassLighting, glassSources } from './glassLights.js'
import { createReflections } from './reflections.js'
import { createPrints, printBatch, uploadMatrices } from './prints.js'
import { coverLights, glassLayer } from './glassLayer.js'
import { treeModel } from './treeImages.js'
import { glassBody } from './tinselShapes.js'
import { carriedDepth } from './glassImpact.js'
import { pendulumAngle } from './sway.js'

// Share immutable Blender assets and their pending requests across the main view and
// stage preview. Each WebGL context has its own poses, prints and shadow pass.
const libraries = new Map()
const ornaments = new WeakMap()
function orb(library, shape) {
  if (!library) return
  let shapes = ornaments.get(library)
  if (!shapes) ornaments.set(library, (shapes = new Map()))
  let template = shapes.get(shape)
  if (!template) {
    template = library.getObjectByName('Orb_' + shape)
    if (template) shapes.set(shape, template)
  }
  return template
}
const topNames = new Set([...toppers.map(({ key }) => key), 'community'])
let legacyTops
function validTop(scene, name) {
  const root = scene?.getObjectByName('Top_' + name)
  return root?.getObjectByProperty('isMesh', true) ? root : undefined
}
function load(kind) {
  if (!libraries.has(kind)) {
    const file = treeModel(new GLTFLoader(), '/tree/' + kind + '.glb')
      .then(({ scene }) => {
        if (kind.startsWith('top-') && !validTop(scene, kind.slice(4)))
          throw new Error('Empty tree topper')
        if (kind === 'toppers') legacyTops = scene
        return scene
      })
      .catch(() => {
        libraries.delete(kind)
        return null
      })
    libraries.set(kind, file)
  }
  return libraries.get(kind)
}

// The editor reuses the loaded Blender library, never the main scene's
// live meshes, angle, texture, shader state or renderer.
export const loadBaubles = () => load('baubles')
export async function loadDetail() {
  // The workshop can afford the fine bevels. Never download this set
  // when rendering the clearing or loading ordinary inventory thumbnails.
  return (await load('baubles-detail')) ?? loadBaubles()
}

// A disposable copy keeps a closed stage preview out of the cached GLB's
// WebGL event listeners, without re-parsing or decoding the library.
export function localCopy(template) {
  const copy = template.clone()
  copy.traverse((mesh) => {
    if (!mesh.isMesh) return
    mesh.geometry = mesh.geometry.clone()
    mesh.material = mesh.material.clone()
    if (mesh.material.map) mesh.material.map = mesh.material.map.clone()
  })
  return copy
}

export function release(copy) {
  copy?.removeFromParent()
  copy?.traverse((mesh) => {
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    mesh.material.map?.dispose()
    mesh.material.dispose()
  })
}

// Keep the crown, filigree and glass rigid. Only the very top of the wire
// bends back into the measured twig. The inverse of a uniformly scaled
// rotation maps world Z back to the ornament frame, even while swinging.
function flexWire(material) {
  const copy = material.clone()
  copy.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'attribute float wireDepth;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      if (position.y > -.113) {
        vec3 axis = vec3(instanceMatrix[0].z, instanceMatrix[1].z, instanceMatrix[2].z);
        transformed += axis / dot(axis, axis) * wireDepth * smoothstep(-.113, -.018, position.y);
      }`,
      )
  }
  return copy
}

function uploadSpan(attribute, first, last) {
  const stride = attribute.itemSize
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(first * stride, (last - first) * stride)
  attribute.needsUpdate = true
}

// One draw per material and shape, even on a full shared tree. The GLB is
// exported in hook-local space with the origin at the top of the eyelet.
function batchFor(parent, template, capacity, reflections, lighting) {
  const sources = glassSources(capacity)
  const parts = []
  const finishes = []
  const gains = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1)
  gains.setUsage(THREE.DynamicDrawUsage)
  template.traverse((part) => {
    if (!part.isMesh) return
    const wire = part.material.name.startsWith('Gold')
    const geometry = part.geometry.clone()
    const material = wire
      ? flexWire(part.material)
      : lighting.coat(reflections.coat(part.material.clone()))
    if (!wire) sources.attach(geometry)
    // Glass and wire have identical slots and are always disposed together.
    // Share their matrix buffer across both the depth and colour passes.
    const mesh = new THREE.InstancedMesh(geometry, material, parts.length ? 0 : capacity)
    mesh.receiveShadow = !wire
    if (parts.length) mesh.instanceMatrix = parts[0].instanceMatrix
    else mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    if (wire)
      geometry.setAttribute(
        'wireDepth',
        new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1),
      )
    const apply = prepareGlassFinish(mesh, template.name === 'Orb_classic', gains)
    if (apply) finishes.push(apply)
    mesh.count = 0
    parent.add(mesh)
    parts.push(mesh)
  })
  const poses = []
  const tints = []
  let first = capacity,
    last = 0,
    firstTint = capacity,
    lastTint = 0,
    gainChanged = false,
    firstWire = capacity,
    lastWire = 0
  return {
    capacity,
    template,
    sources,
    count: 0,
    // Reconcile slots on a snapshot, independently of motion and prints.
    tint(i, tint) {
      if (tints[i] === tint) return
      // Selecting another palette colour keeps the same bevel shading.
      gainChanged ||= !tints[i] || tints[i].custom !== tint.custom
      tints[i] = tint
      for (const apply of finishes) apply(tint, i)
      firstTint = Math.min(firstTint, i)
      lastTint = Math.max(lastTint, i + 1)
    },
    write(i, pose, depth, changed) {
      // Server snapshots may append, remove or reorder slots even when
      // the toys themselves haven't moved.
      if (!changed && poses[i] === pose) return
      poses[i] = pose
      first = Math.min(first, i)
      last = Math.max(last, i + 1)
      parts[0].setMatrixAt(i, pose.matrix)
      for (const mesh of parts) {
        const wire = mesh.geometry.attributes.wireDepth
        // The flex amount is stored as Float32. Comparing an unrounded
        // double here would reupload an unchanged wire on every swing.
        if (wire && wire.array[i] !== Math.fround(depth)) {
          wire.setX(i, depth)
          firstWire = Math.min(firstWire, i)
          lastWire = Math.max(lastWire, i + 1)
        }
      }
    },
    commit() {
      const { count } = this
      const changed = first < last || poses.length !== count
      if (!changed && !lastTint && !lastWire) return false
      poses.length = tints.length = count
      for (const mesh of parts) {
        mesh.count = count
        mesh.visible = count > 0
        if (lastTint && mesh.instanceColor) uploadSpan(mesh.instanceColor, firstTint, lastTint)
        if (lastWire && mesh.geometry.attributes.wireDepth)
          uploadSpan(mesh.geometry.attributes.wireDepth, firstWire, lastWire)
      }
      if (gainChanged) uploadSpan(gains, firstTint, lastTint)
      uploadMatrices(parts[0], first, last)
      first = firstTint = firstWire = capacity
      last = lastTint = lastWire = 0
      gainChanged = false
      // Tint alone does not change the contact shadow.
      return changed
    },
    dispose() {
      for (const mesh of parts) {
        mesh.removeFromParent()
        mesh.dispose()
        mesh.material.dispose()
        mesh.geometry.dispose()
      }
    },
  }
}

const neutral = new THREE.Color(0xffffff)

// Three links at compile(), but the first uniform lookup still has to query
// the driver synchronously. Finish one ready program per idle slot. Some
// browsers and renderers expose no idle callback or program diagnostics.
function warmUniforms(renderer, first) {
  if (first == null) return
  const pending = renderer.info.programs.slice(first)
  if (!pending.length) return
  // Dedicated workers have no requestIdleCallback. Spread program setup
  // across worker tasks so the first gesture doesn't pay for every query.
  const worker =
    typeof DedicatedWorkerGlobalScope !== 'undefined' && self instanceof DedicatedWorkerGlobalScope
  if (!worker && !globalThis.requestIdleCallback) return
  const queue = worker ? (task) => setTimeout(task, 24) : requestIdleCallback
  const deadline = performance.now() + 1000
  let idle = queue(prepare)
  let checkTexture = true
  function prepare() {
    try {
      if (checkTexture) {
        checkTexture = false
        renderer.capabilities.getMaxAnisotropy()
      } else {
        const program = pending.shift()
        if (renderer.info.programs?.includes(program) && program.isReady) {
          if (program.isReady()) program.getUniforms?.()
          else pending.push(program)
        }
      }
      if (pending.length && performance.now() < deadline) idle = queue(prepare)
    } catch (error) {
      console.warn('Ornament shader warmup unavailable', error)
    }
  }
  return () => (worker ? clearTimeout(idle) : cancelIdleCallback(idle))
}

// Both detail levels share the glass and gold wire programs. Link them
// with the curved print before the first draw can block on shader queries.
function prepareGlass(renderer, scene, camera, contact, reflections, multiMap, lighting) {
  // Compilation only needs the attribute layout. Do not fetch a GLB before
  // we know the required detail level or upload any geometry to the GPU.
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([], 3))
  const samples = new THREE.Group()
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true })
  glassSources(1).attach(geometry)
  const gains = new THREE.InstancedBufferAttribute(new Float32Array(1), 1)
  const wire = new THREE.InstancedMesh(geometry, flexWire(glass), 1)
  wire.material.name = 'Gold_Filigree'
  prepareGlassFinish(wire, false, gains)
  const tinted = new THREE.InstancedMesh(geometry, lighting.coat(reflections.coat(glass)), 1)
  prepareGlassFinish(tinted, false, gains)
  samples.add(tinted, wire, new THREE.InstancedMesh(geometry, printMaterial(null), 1))
  if (multiMap) {
    const batch = new THREE.InstancedMesh(geometry, printBatch(printMaterial(null)).material, 1)
    batch.setColorAt(0, neutral)
    samples.add(batch)
    if (renderer.extensions?.has('WEBGL_multi_draw'))
      samples.add(new THREE.BatchedMesh(1, 1, 0, printMaterial(null)))
  }
  const casters = new THREE.Group()
  casters.add(tinted.clone(), wire.clone())
  const first = renderer.info?.programs?.length
  let cancel
  try {
    renderer.compile(samples, camera, scene)
    contact.prepare(casters)
    cancel = warmUniforms(renderer, first)
  } catch (error) {
    // Precompilation is optional. Leave the regular first draw intact.
    console.warn('Ornament shader warmup unavailable', error)
  } finally {
    for (const mesh of casters.children) mesh.dispose()
  }
  return () => {
    cancel?.()
    for (const mesh of samples.children) {
      mesh.dispose()
      mesh.material.map?.dispose()
      mesh.material.dispose()
    }
    geometry.dispose()
  }
}

export function createFittings(renderer, scene, fir, root, schedule, camera, multiMap = true, host) {
  const layer = host?.glass ?? glassLayer(root)
  const animateHere = host?.animate ?? motionAllowed
  const group = new THREE.Group()
  const solids = new THREE.Group()
  const contact = createContact(renderer, scene, fir)
  let contactDay
  const network = host?.connection ?? globalThis
  const reflections = createReflections(schedule, host?.portrait, network)
  const lighting = glassLighting()
  let lightModel
  // The attachment map must use the final fit, even while the selected
  // ornament is arriving over the network or sliding down the leader.
  const restingSocket = new THREE.Vector4(0, 0, 0, 0)
  const glimmer = new THREE.PointLight(0xffdf8a, 0, 20, 1.65)
  group.add(solids, glimmer)
  scene.add(group)
  const assets = {}
  const failed = {}
  let visit = 0
  // Several online events may refer to a single restored connection. A
  // retry already issued on that link must be allowed to finish normally.
  let connection = 0
  function offline() {
    connection++
  }
  const swings = new Map()
  const yaw = new Map()
  const turned = new Set()
  let settleTurn,
    shadowDue = false
  function turn(rows) {
    if (disposed) return
    let active = false
    for (const [id, degrees] of rows) {
      const key = String(id)
      if ((yaw.get(key) ?? 0) === degrees) continue
      if (degrees) yaw.set(key, degrees)
      else yaw.delete(key)
      // Angles can arrive before the first GLB. The initial fit will
      // already include them and render its own contact map.
      if (toys.has(key)) {
        turned.add(key)
        active = true
      }
    }
    if (!active) return
    schedule()
    // Refit the contact map once at rest rather than re-rendering every
    // shadow while a finger moves. Yaw does not move the suspension point.
    clearTimeout(settleTurn)
    settleTurn = setTimeout(() => {
      if (disposed) return
      shadowDue = true
      schedule()
    }, 110)
    return true
  }
  const batches = new Map()
  const tops = new Map()
  const pendulum = createPendantMotion()
  let pendant
  let newPrints = false,
    artTimer
  const prints = createPrints(group, multiMap, renderer, layer.project)
  const decals = createDecals((remote) => {
    // One decoded image can wake every ornament in a tree. A local
    // image can still advance a pending, delayed remote redraw.
    if (newPrints && artTimer == null) return
    newPrints = true
    // The aligned native face is already visible. Group new GPU transfers
    // during a performance instead of redrawing the entire fir per download.
    // Any other redraw (an interaction, a cue or a new toy) flushes them.
    if (
      remote &&
      toys.size >= 60 &&
      (host?.parade ?? root?.ownerDocument?.querySelector('.parade[data-scene]'))
    ) {
      artTimer ??= setTimeout(schedule, 480)
    } else {
      if (artTimer != null) {
        clearTimeout(artTimer)
        artTimer = undefined
      }
      schedule()
    }
  })
  let toys = new Map()
  // Only personal trees with tinsel ask for these. Cache the measured pose
  // until a mount, a pendulum or the roster of ornaments actually changes.
  let bodies
  function pendants() {
    if (!toys.size) return
    if (!bodies) {
      bodies = []
      for (const [id, toy] of toys) {
        const m = toy.lastMount ?? toy.mount
        const body = glassBody(m, toy.shape, toy.tilt)
        bodies.push({ ...body, id, node: toy.node, mount: m, source: toy.source })
      }
    }
    return bodies
  }
  let selectedTop,
    selectedLOD,
    cssHeight,
    highlight = -Infinity
  let disposed = false,
    dirty = true,
    config,
    top,
    button,
    seated
  let releasePrograms
  function request(kind, retryFor) {
    if (kind in assets || failed[kind] === visit) return
    const started = visit
    assets[kind] = null
    load(kind).then((library) => {
      if (disposed) return
      if (!library) {
        delete assets[kind]
        const stale = started !== visit && retryFor !== connection
        failed[kind] = stale ? started : visit
        // A pending download can span visits. Retry only if still needed.
        if (stale) {
          const wanted =
            selectedLOD === 'baubles-small' && failed[selectedLOD] === visit ? 'baubles' : selectedLOD
          if (kind === wanted || kind === selectedTop) request(kind, connection)
          if (kind === 'toppers' && selectedTop && failed[selectedTop] != null) {
            if (failed[selectedTop] === visit) request(kind, connection)
            else retryTop()
          }
          return
        }
        if (kind === 'baubles-small' && selectedLOD === kind) request('baubles', retryFor)
        // Old servers only have the combined file. An abandoned preview
        // must never trigger that larger download for a different selection.
        if (kind === selectedTop) request('toppers', retryFor)
        return
      }
      assets[kind] = library
      if (host && kind.startsWith('baubles')) host.loaded(library)
      if (kind.startsWith('top-') && kind !== selectedTop) return
      dirty = true
      schedule()
    })
  }
  function retryTop() {
    if (!selectedTop || top?.name === 'Top_' + config.topper || selectedTop in assets) return
    // Another view may have loaded the shared library after this one failed.
    if (validTop(legacyTops, config.topper)) {
      if (!dirty) {
        dirty = true
        schedule()
      }
      return
    }
    if (assets.toppers === null) return
    delete failed[selectedTop]
    delete failed.toppers
    request(selectedTop, connection)
  }
  function reconnect() {
    if (disposed || !config) return
    // Let late failures from the previous connection retry only if this
    // camera still needs them. In-flight and decoded GLBs stay shared.
    visit++
    if (selectedLOD) request(selectedLOD, connection)
    retryTop()
    decals.reconnect()
  }
  network.addEventListener?.('online', reconnect)
  network.addEventListener?.('offline', offline)
  function swing(event) {
    const { id } = event.detail
    if (id == null) return
    swings.set(String(id), event.detail)
    schedule()
  }
  root?.addEventListener('fir-swing', swing)
  function notice(event) {
    if (event.target !== button || !button.matches('button') || !animateHere()) return
    if (event.type === 'focusin' ? !button.matches(':focus-visible') : event.pointerType !== 'mouse')
      return
    highlight = performance.now()
    schedule()
  }
  root?.addEventListener('pointerover', notice)
  root?.addEventListener('focusin', notice)

  function detail(height) {
    cssHeight = height
    const choice = detailLibrary(config, height, selectedLOD)
    if (choice === selectedLOD) return
    selectedLOD = choice
    if (choice) request(choice)
    dirty = true
    schedule()
  }

  function setTop(now) {
    const next = layer.star()
    if (button !== next) layer.clear(button)
    button = next
    const template = selectedTop && validTop(assets[selectedTop] ?? legacyTops, config.topper)
    if (template?.name !== top?.name) {
      top?.removeFromParent()
      top = template && (tops.get(template.name) ?? localCopy(template))
      pendant = top?.getObjectByName('MoonPendant')
      if (pendant) pendulum.start()
      if (top && !tops.has(top.name)) {
        top.traverse((part) => {
          if (part.isMesh) part.castShadow = true
        })
        tops.set(top.name, top)
      }
      if (top) group.add(top)
      seated = now
    }
    layer.top(button, top ? config.topper : null)
  }

  function sync(now) {
    dirty = false
    let changed = false
    if (config?.treeKey === 'world' && config.surface && !releasePrograms)
      releasePrograms = prepareGlass(renderer, scene, camera, contact, reflections, multiMap, lighting)
    // An empty shared tree can receive hundreds of simultaneous gifts. In
    // a large live room warm the 10 KB compact library on small screens
    // once the tree is ready. The camera still chooses the actual detail.
    if (
      config?.crowded &&
      config.surface &&
      !config.items.length &&
      cssHeight > 0 &&
      cssHeight < 620 &&
      !globalThis.navigator?.connection?.saveData
    )
      request('baubles-small')
    setTop(now)
    const nodes = layer.nodes(config)
    const next = new Map()
    const counts = new Map()
    const surface = config?.surface
    const ease = animateHere()
    const library = assets[selectedLOD] ?? assets.baubles ?? assets['baubles-small']
    if (surface && library) {
      for (const { id, shape, finish, point, entry, carried, source } of config.items) {
        const key = String(id)
        const node = nodes.get(key)
        const template = orb(library, shape)
        if (!template || !node) continue
        let toy = toys.get(key)
        const url = motif(entry)
        const still = entry?.staticImage
        if (toy && toy.template === template && toy.url === url && toy.still === still) {
          toys.delete(key)
          if (toy.node !== node) layer.clear(toy.node)
        } else {
          // Native animated Twitch images keep their animation clock in the
          // browser. Static emotes are printed onto the curved geometry.
          const animated = url?.includes('/animated/')
          const decal = decals.create(template, shape, animated ? null : url, animated ? null : still)
          toy = {
            shape,
            template,
            decal,
            url,
            still,
          }
        }
        // A fresh server snapshot may only change labels, scores or yaw.
        // Order still matters across shapes for transparent print batches.
        toy.reseat = toy.node !== node
        if (toy.reseat || toy.order !== next.size || toy.source !== source) changed = newPrints = true
        toy.order = next.size
        toy.node = node
        toy.source = source
        toy.tint = glassTint(shape, entry?.key, finish)
        if (
          !toy.mount ||
          toy.point.x !== point.x ||
          toy.point.y !== point.y ||
          toy.point.scale !== point.scale ||
          toy.surface !== surface ||
          toy.diameter !== config.diameter ||
          toy.carried !== carried
        ) {
          changed = toy.reseat = true
          const nextMount = mounting(surface, point, config.diameter)
          toy.carried = carried
          // The loose ornament lifts clear of its hook. Keep its loop with
          // the body until the actual branch takes its weight again.
          if (carried) {
            nextMount.z += 0.22 * nextMount.size
            nextMount.pin = nextMount.z
          }
          if (
            toy.mount &&
            key !== 'preview' &&
            ease &&
            Math.abs(toy.mount.x - nextMount.x) + Math.abs(toy.mount.y - nextMount.y) > 0.01
          ) {
            toy.from = followMount(toy, now)
            toy.start = now
          }
          toy.point = point
          toy.surface = surface
          toy.diameter = config.diameter
          toy.mount = nextMount
        }
        toy.slot = counts.get(shape) ?? 0
        counts.set(shape, toy.slot + 1)
        next.set(key, toy)
      }
    }
    if (toys.size) changed = newPrints = true
    for (const toy of toys.values()) {
      layer.clear(toy.node)
      toy.decal.dispose()
    }
    toys = next
    for (const toy of toys.values()) {
      const { shape, node, template } = toy
      const count = counts.get(shape)
      let batch = batches.get(shape)
      if (!batch || batch.template !== template || batch.capacity < count) {
        batch?.dispose()
        batch = batchFor(
          solids,
          template,
          // A typical full world tree spreads 150 toys over seven shapes.
          // Reserve 32 slots per shape to avoid reuploading the GLB
          // whenever a growing batch passes 4, 8 or 16 ornaments.
          THREE.MathUtils.ceilPowerOfTwo(Math.max(config.treeKey === 'world' ? 32 : 4, count)),
          reflections,
          lighting,
        )
        batches.set(shape, batch)
      }
      batch.tint(toy.slot, toy.tint)
      layer.show(node, shape)
    }
    for (const key of swings.keys()) if (!nodes.has(key)) swings.delete(key)
    for (const key of yaw.keys()) if (!nodes.has(key)) yaw.delete(key)
    for (const [shape, batch] of batches) batch.count = counts.get(shape) ?? 0
    // The garland is a CSS light layer. Never shine it through solid glass.
    coverLights(layer, toys, top)
    return changed
  }

  const moved = new Set()
  let settledTop = null
  const sliding = new Set()
  let wasPulsing = false,
    wasCrossing = false,
    transientShadow = false
  function update(now, uniforms, day, drape) {
    const snapshot = dirty
    const changed = snapshot && sync(now)
    const motion = animateHere()
    const rebuild = lightModel !== fir.prior
    if (changed || rebuild) {
      lightModel = fir.prior
      assignGlassSources(batches, toys, lightModel, rebuild)
    }
    if (toys.size) {
      reflections.select(day)
      lighting.frame(fir.palette, day, motion ? now + (host?.timeOffset ?? 0) : null)
    }
    const wave = uniforms.wave.value
    const origin = uniforms.touchPoint.value
    let moving = false
    if (!top) settledTop = null
    if (top) {
      const pose = insertion(motion ? now - seated : Infinity, config.topper)
      if (!pose.moving) settledTop = top
      const progress = motion ? Math.min(1, Math.max(0, (now - highlight) / 680)) : 1
      const glint = Math.sin(progress * Math.PI) ** 2
      const reach = wave.w ? Math.hypot(origin.x, seatY - origin.y) : seatY

      const crest = Math.max(0, 1 - Math.abs(wave.x - reach) / 18) * wave.y
      top.position.set(0, pose.y, 0)
      top.scale.setScalar(pose.height)
      top.rotation.set(
        -0.035,
        0.13 + pose.twist + crest * 0.18 - 0.37 * glint,
        pose.lean + 0.065 * crest,
        'ZXY',
      )
      uniforms.socket.value.set(0, pose.y, 0, pose.height * 0.2)
      glimmer.position.set(3.2, pose.y + topperHeight(config.topper) * 0.72, 7.6)
      glimmer.color.setHex(starColor(config.topper))
      uniforms.crownLight?.value.copy(glimmer.color)
      glimmer.intensity = (day ? 24 : 32) + 45 * crest + Math.abs(pose.twist) * 30 + glint * 46
      moving = pose.moving || progress < 1
      if (pendant) {
        if (!motion) pendulum.reset()
        pendant.rotation.z = motion ? pendulum.step(now, -pose.lean - 0.21 * glint + 0.17 * crest) : 0
        moving ||= pendulum.moving
      }
    } else {
      uniforms.socket.value.setScalar(0)
      uniforms.crownLight?.value.setScalar(0)
      glimmer.intensity = 0
    }
    moved.clear()
    let refit = false,
      movingPrint = false,
      adjusted = false,
      castersChanged = false
    const pulsing = !!(wave?.w && wave.w !== 3 && wave.z)
    // Keep the exact same slots while only the star, gifts or a tier of
    // needles is moving. Include the settling frame after a local pulse.
    const all = changed || pulsing || wasPulsing
    const rotating = turned.size > 0
    const settling = sliding.size > 0
    if (changed) sliding.clear()
    if (all || swings.size || rotating || sliding.size) {
      // Between snapshots a hook can slide, swing and spin at once.
      // Update it once, including its final frame back at rest.
      if (!all) {
        for (const id of swings.keys()) turned.add(id)
        for (const id of sliding) turned.add(id)
      }
      for (const id of all ? toys.keys() : turned) {
        const toy = toys.get(id)
        if (!toy) continue
        const { decal, shape } = toy
        if (!motion) toy.from = null
        const m = followMount(toy, now)
        if (toy.from) {
          sliding.add(id)
          moving = refit = true
          movingPrint ||= decal.object.visible
        } else if (sliding.size) sliding.delete(id)
        const swing = swings.get(id)
        const angle = swing && motion ? pendulumAngle(swing, now) : null
        if (angle == null) swings.delete(id)
        else if (swing.motion?.playState !== 'paused') moving = true
        const distance = pulsing ? Math.hypot(m.x - origin.x, m.y - origin.y) : Infinity
        const pulse =
          distance < 33
            ? wave.z * (1 - distance / 33) * Math.max(0, 1 - Math.abs(distance - wave.x) / 11)
            : 0
        const tilt = (angle ?? 0) + (pulse ? pulse * Math.sign(m.x - origin.x) * 0.58 : 0)
        const pose = decal.object
        const degrees = yaw.get(id) ?? 0
        const refitting =
          toy.lastMount !== m || toy.tilt !== tilt || (changed && pose.position.z !== m.z)
        const rotate = toy.tilt !== tilt || toy.yaw !== degrees
        const reposition = refitting || rotate
        if (refitting) adjusted = true
        if (refitting || toy.reseat) {
          layer.position(toy, m)
          toy.reseat = false
        }
        if (reposition) {
          toy.lastMount = m
          toy.tilt = tilt
          toy.yaw = degrees
          if (refitting) pose.position.set(m.x, m.y + m.size * 0.012, m.z)
          // A growth refit moves and resizes every glass for 480 ms.
          // Keep the pivot's quaternion unless the tilt or yaw also moved.
          if (rotate)
            pose.rotation.set(-0.115 - 0.4 * tilt, degrees * (Math.PI / 180) + 1.55 * tilt, -tilt, 'ZXY')
          if (refitting) pose.scale.setScalar(m.size)
          pose.updateMatrix()
          moved.add(pose)
        }
        if (changed || reposition)
          batches.get(shape).write(toy.slot, pose, m.pin - m.z - 0.05 * m.size, reposition)
      }
    }
    turned.clear()
    if (changed || adjusted) bodies = undefined
    // Solve the cord after evaluating the pendulums, before committing
    // the same matrices to the shell, wire and print in this frame.
    const threading = drape?.()
    const carrying = config?.items.at(-1)?.carried
    if (carrying) pendants()
    if (bodies) {
      // The preview is always the last item in the personal layout.
      const hand = bodies.at(-1)
      if (carrying && hand?.id === 'preview') hand.lift = carriedDepth(hand, bodies)
      for (const { id, lift = 0, mount } of bodies) {
        const toy = toys.get(id)
        const pose = toy.decal.object
        if (pose.position.z === mount.z + lift) continue
        pose.position.z = mount.z + lift
        layer.depth?.(toy.node, mount, pose.position.z)
        pose.updateMatrix()
        moved.add(pose)
        batches
          .get(toy.shape)
          .write(
            toy.slot,
            pose,
            (toy.carried ? 0 : mount.pin - pose.position.z) - 0.05 * mount.size,
            true,
          )
      }
    }
    if (snapshot || all || moved.size) {
      for (const batch of batches.values()) if (batch.commit()) castersChanged = true
    }
    wasPulsing = pulsing
    // Consecutive growth updates can redirect the same moving copies.
    // Their transparent order stays fixed throughout the crossing. Repack
    // on entry, a change to the roster or artwork, and the final frame.
    if (settling && !refit && prints.deferred) newPrints = true
    const bind = newPrints || (changed && multiMap && !(wasCrossing && movingPrint))
    if (bind) prints.bind(toys.values())
    if (bind || moved.size) prints.commit(moved)
    wasCrossing = movingPrint
    if (artTimer != null) {
      clearTimeout(artTimer)
      artTimer = undefined
    }
    newPrints = false
    // A snapshot can arrive mid-swing. If the new casters were sampled
    // in that pose, refresh their shadows once the last toy comes to rest.
    // The preview moves every pointer event. Sample the contact shadow
    // once the ornament is on its new branch (or back on cancellation).
    const transient = pulsing || swings.size > 0 || !!threading || carrying
    if (
      (snapshot && !carrying && ((changed && castersChanged) || !uniforms.contactDepth)) ||
      (bodies && castersChanged && !rotating && !transient && !refit) ||
      ((shadowDue || contactDay !== day) && toys.size) ||
      (settling && !refit) ||
      (transientShadow && !transient)
    ) {
      contact.update(toys.size ? solids : null, day)
      contactDay = day
      transientShadow = transient && toys.size > 0
    }
    if (transient && (bodies || carrying) && castersChanged) transientShadow = true
    shadowDue = false
    return moving || !!threading
  }
  return {
    group,
    get topper() {
      return config?.topper ?? 'gold'
    },
    get seated() {
      return settledTop
    },
    restingSocket,
    pendants,
    hasGlass(shape) {
      const library = assets[selectedLOD] ?? assets.baubles ?? assets['baubles-small']
      return !disposed && !!orb(library, shape)
    },
    update,
    detail,
    turn,
    swing(input) {
      const id = String(input.id)
      if (input.angles) swings.set(id, input)
      else if (swings.get(id)?.token === input.token) {
        // Keep the entry for one update, so the last tilt is cleared too.
        swings.get(id).angles = []
      }
      schedule()
    },
    decorate(next) {
      if (disposed || next === config) return
      if (config && config.treeKey !== next?.treeKey) {
        visit++
        connection++
        selectedLOD = undefined
        highlight = seated = -Infinity
        pendulum.reset()
        for (const { motion } of swings.values()) motion?.cancel()
        swings.clear()
        sliding.clear()
        yaw.clear()
        turned.clear()
        clearTimeout(settleTurn)
        shadowDue = false
        // Retain decoded artwork, but never fly a reused id across trees.
        for (const toy of toys.values()) toy.from = toy.mount = null
      }
      // Only catalogued keys can form a URL. A pending legacy download must
      // not stall a new selection, but an already loaded library covers it.
      const name = next?.topper
      selectedTop = topNames.has(name) ? 'top-' + name : null
      restingSocket.set(0, seatY, 0, selectedTop ? topperHeight(name) * 0.2 : 0)
      if (selectedTop && name !== config?.topper) {
        delete failed[selectedTop]
        delete failed.toppers
      }
      config = next
      if (selectedTop && !validTop(legacyTops, name)) request(selectedTop)
      detail(cssHeight ?? host?.height ?? root.clientHeight)
      dirty = true
      schedule()
    },
    dispose() {
      disposed = true
      clearTimeout(artTimer)
      clearTimeout(settleTurn)
      network.removeEventListener?.('online', reconnect)
      network.removeEventListener?.('offline', offline)
      root?.removeEventListener('fir-swing', swing)
      root?.removeEventListener('pointerover', notice)
      root?.removeEventListener('focusin', notice)
      group.removeFromParent()
      layer.clear(button)
      for (const toy of toys.values()) layer.clear(toy.node)
      layer.reset()
      for (const batch of batches.values()) batch.dispose()
      for (const top of tops.values()) release(top)
      releasePrograms?.()
      prints.dispose()
      decals.dispose()
      contact.dispose()
      reflections.dispose()
      swings.clear()
      sliding.clear()
      yaw.clear()
      turned.clear()
    },
  }
}
