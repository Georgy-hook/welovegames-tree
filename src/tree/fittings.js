import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { toppers } from '../toppers.js'
import { motionAllowed } from '../motion.js'
import { createDecals, decalFrame, printMaterial } from './decal.js'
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
import { createReflections } from './reflections.js'
import { createPrints } from './prints.js'

// Share immutable Blender assets and their pending requests across the main view and
// stage preview. Each WebGL context has its own poses, prints and shadow pass.
const libraries = new Map()
const topNames = new Set([...toppers.map(({ key }) => key), 'community'])
let legacyTops
function validTop(scene, name) {
  const root = scene?.getObjectByName('Top_' + name)
  return root?.getObjectByProperty('isMesh', true) ? root : undefined
}
function load(kind) {
  if (!libraries.has(kind)) {
    const file = new GLTFLoader()
      .loadAsync('/tree/' + kind + '.glb')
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

// A disposable copy keeps a closed stage preview out of the cached GLB's
// WebGL event listeners, without re-parsing or decoding the library.
function localCopy(template) {
  const copy = template.clone()
  copy.traverse((mesh) => {
    if (!mesh.isMesh) return
    mesh.geometry = mesh.geometry.clone()
    mesh.material = mesh.material.clone()
    if (mesh.material.map) mesh.material.map = mesh.material.map.clone()
  })
  return copy
}

function release(copy) {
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

// One draw per material and shape, even on a full shared tree. The GLB is
// exported in hook-local space with the origin at the top of the eyelet.
function batchFor(parent, template, capacity, reflections) {
  const parts = []
  template.traverse((part) => {
    if (!part.isMesh) return
    const wire = part.material.name.startsWith('Gold')
    const geometry = part.geometry.clone()
    const material = wire ? flexWire(part.material) : reflections.coat(part.material.clone())
    const mesh = new THREE.InstancedMesh(geometry, material, capacity)
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    mesh.frustumCulled = false
    if (wire)
      geometry.setAttribute(
        'wireDepth',
        new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1),
      )
    mesh.count = 0
    parent.add(mesh)
    parts.push(mesh)
  })
  return {
    capacity,
    template,
    reset() {
      for (const mesh of parts) mesh.count = 0
    },
    push(matrix, depth, tint) {
      for (const mesh of parts) {
        const i = mesh.count++
        mesh.setMatrixAt(i, matrix)
        const wire = mesh.geometry.attributes.wireDepth
        if (!wire && tint) {
          mesh.setColorAt(i, tint)
          mesh.instanceColor.needsUpdate = true
        }
        if (wire && wire.array[i] !== depth) {
          wire.setX(i, depth)
          wire.needsUpdate = true
        }
      }
    },
    commit() {
      for (const mesh of parts) {
        mesh.visible = mesh.count > 0
        if (mesh.visible) {
          mesh.instanceMatrix.clearUpdateRanges()
          mesh.instanceMatrix.addUpdateRange(0, mesh.count * 16)
          mesh.instanceMatrix.needsUpdate = true
        }
      }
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

function clearMark(node) {
  if (!node) return
  node.removeAttribute('data-solid')
  node.removeAttribute('data-projected')
  node.style.removeProperty('--print-size')
  node.style.removeProperty('--print-y')
}

function swingAt({ motion, angles }) {
  if (motion.playState === 'finished' || motion.playState === 'idle') return null
  const i = (motion.currentTime ?? 0) * 0.03
  if (i < 0 || i >= angles.length - 1) return null
  const lower = Math.floor(i)
  return THREE.MathUtils.lerp(angles[lower], angles[lower + 1], i - lower)
}

const red = new THREE.Color(0xff2354)
const blue = new THREE.Color(0x349dff)
const neutral = new THREE.Color(0xffffff)

// Three links at compile(), but the first uniform lookup still has to query
// the driver synchronously. Finish one ready program per idle slot. Some
// browsers and renderers expose no idle callback or program diagnostics.
function warmUniforms(renderer, first) {
  if (first == null || !globalThis.requestIdleCallback) return
  const pending = renderer.info.programs.slice(first)
  const deadline = performance.now() + 1000
  let idle = requestIdleCallback(prepare)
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
      if (pending.length && performance.now() < deadline) idle = requestIdleCallback(prepare)
    } catch (error) {
      console.warn('Ornament shader warmup unavailable', error)
    }
  }
  return () => cancelIdleCallback(idle)
}

// Both detail levels use the same three shader variants: tinted glass,
// ordinary glass and gold wire. Link them and the curved print together,
// before the first main-pass draw can block on synchronous shader queries.
function prepareGlass(renderer, scene, camera, contact, reflections) {
  // Compilation only needs the attribute layout. Do not fetch a GLB before
  // we know the required detail level or upload any geometry to the GPU.
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([], 3))
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute([], 3))
  const samples = new THREE.Group()
  const glass = new THREE.MeshStandardMaterial({ vertexColors: true })
  const tinted = new THREE.InstancedMesh(geometry, reflections.coat(glass.clone()), 1)
  tinted.setColorAt(0, neutral)
  samples.add(
    tinted,
    new THREE.InstancedMesh(geometry, reflections.coat(glass), 1),
    new THREE.InstancedMesh(geometry, flexWire(glass), 1),
    new THREE.InstancedMesh(geometry, printMaterial(null), 1),
  )
  const casters = new THREE.Group()
  casters.add(tinted.clone(), samples.children[1].clone())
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

export function createFittings(renderer, scene, fir, root, schedule, camera) {
  const group = new THREE.Group()
  const solids = new THREE.Group()
  const contact = createContact(renderer, scene, fir)
  const reflections = createReflections(schedule)
  // The attachment map must use the final fit, even while the selected
  // ornament is arriving over the network or sliding down the leader.
  const restingSocket = new THREE.Vector4(0, 0, 0, 0)
  const glimmer = new THREE.PointLight(0xffdf8a, 0, 20, 1.65)
  group.add(solids, glimmer)
  scene.add(group)
  const assets = {}
  const failed = {}
  let visit = 0
  const swings = new Map()
  const batches = new Map()
  const tops = new Map()
  const pendulum = createPendantMotion()
  let pendant
  let newPrints = false
  const prints = createPrints(group)
  const decals = createDecals(() => {
    newPrints = true
    schedule()
  })
  let toys = new Map()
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
  function request(kind) {
    if (kind in assets || failed[kind] === visit) return
    const started = visit
    assets[kind] = null
    load(kind).then((library) => {
      if (disposed) return
      if (!library) {
        delete assets[kind]
        failed[kind] = started
        // A pending download can span visits. Retry only if still needed.
        if (started !== visit) {
          const wanted =
            selectedLOD === 'baubles-small' && failed[selectedLOD] === visit ? 'baubles' : selectedLOD
          if (kind === wanted || kind === selectedTop) request(kind)
          if (kind === 'toppers' && failed[selectedTop] === visit) request(kind)
          return
        }
        if (kind === 'baubles-small' && selectedLOD === kind) request('baubles')
        // Old servers only have the combined file. An abandoned preview
        // must never trigger that larger download for a different selection.
        if (kind === selectedTop) request('toppers')
        return
      }
      assets[kind] = library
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
    request(selectedTop)
  }
  globalThis.addEventListener?.('online', retryTop)
  function swing(event) {
    const { id } = event.detail
    if (id == null) return
    swings.set(String(id), event.detail)
    schedule()
  }
  root.addEventListener('fir-swing', swing)
  function notice(event) {
    if (event.target !== button || !button.matches('button') || !motionAllowed()) return
    if (event.type === 'focusin' ? !button.matches(':focus-visible') : event.pointerType !== 'mouse')
      return
    highlight = performance.now()
    schedule()
  }
  root.addEventListener('pointerover', notice)
  root.addEventListener('focusin', notice)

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
    const next = root.querySelector('.winter-star')
    if (button !== next) clearMark(button)
    button = next
    const template = selectedTop && validTop(assets[selectedTop] ?? legacyTops, config.topper)
    if (template?.name !== top?.name) {
      top?.removeFromParent()
      top = template && (tops.get(template.name) ?? localCopy(template))
      pendant = top?.getObjectByName('MoonPendant')
      if (pendant) pendulum.start()
      if (top) tops.set(top.name, top)
      if (top) group.add(top)
      seated = now
    }
    if (button && top) button.dataset.solid = config.topper
    else clearMark(button)
  }

  function sync(now) {
    dirty = false
    if (config?.treeKey === 'world' && config.surface && !releasePrograms)
      releasePrograms = prepareGlass(renderer, scene, camera, contact, reflections)
    setTop(now)
    const nodes = new Map(
      Array.from(root.querySelectorAll('[data-ornament]'), (node) => [node.dataset.ornament, node]),
    )
    const next = new Map()
    const counts = new Map()
    const surface = config?.surface
    const ease = motionAllowed()
    const library = assets[selectedLOD] ?? assets.baubles ?? assets['baubles-small']
    if (surface && library) {
      for (const { id, shape, point, entry } of config.items) {
        const key = String(id)
        const node = nodes.get(key)
        const template = library.getObjectByName('Orb_' + shape)
        if (!template || !node) continue
        let toy = toys.get(key)
        const url = motif(entry)
        const still = entry?.staticImage
        if (toy && toy.template === template && toy.url === url && toy.still === still) {
          toys.delete(key)
          if (toy.node !== node) clearMark(toy.node)
        } else {
          // Native animated Twitch images keep their animation clock in the
          // browser. Static emotes are printed onto the curved geometry.
          const animated = url?.includes('/animated/')
          const decal = decals.create(template, shape, animated ? null : url, animated ? null : still)
          toy = { shape, template, decal, url, still }
        }
        toy.node = node
        toy.tint =
          shape !== 'classic'
            ? null
            : entry?.key === 'toy1'
              ? red
              : entry?.key === 'toy2'
                ? blue
                : neutral
        if (
          !toy.mount ||
          toy.point !== point ||
          toy.surface !== surface ||
          toy.diameter !== config.diameter
        ) {
          const nextMount = mounting(surface, point, config.diameter)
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
        counts.set(shape, (counts.get(shape) ?? 0) + 1)
        next.set(key, toy)
      }
    }
    for (const toy of toys.values()) {
      clearMark(toy.node)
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
          THREE.MathUtils.ceilPowerOfTwo(Math.max(4, count)),
          reflections,
        )
        batches.set(shape, batch)
      }
      const print = decalFrame(shape)
      if (node.dataset.solid === shape) continue
      node.dataset.solid = shape
      node.style.setProperty('--print-size', print.size * 100 + '%')
      node.style.setProperty('--print-y', -print.y * 100 + '%')
    }
    for (const key of swings.keys()) if (!nodes.has(key)) swings.delete(key)
    // The garland is a CSS light layer. Never shine it through solid glass.
    const active = [...toys.values()]
    for (const bulb of root.querySelectorAll('.winter-bulb')) {
      const x = parseFloat(bulb.style.left) * 0.8 - 40
      const y = 100 - parseFloat(bulb.style.top)
      bulb.toggleAttribute(
        'data-covered',
        active.some(
          ({ mount: m }) => (m.x - x) ** 2 + (m.y - 0.58 * m.size - y) ** 2 < (0.47 * m.size) ** 2,
        ) ||
          (!!top && y > seatY - 1 && Math.abs(x) < 2),
      )
    }
  }

  function update(now, uniforms, day) {
    const changed = dirty
    if (changed) sync(now)
    if (toys.size) reflections.select(day)
    const motion = motionAllowed()
    const wave = uniforms.wave.value
    const origin = uniforms.touchPoint.value
    let moving = false
    if (top) {
      const pose = insertion(motion ? now - seated : Infinity, config.topper)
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
      glimmer.color.setHex(config.topper === 'ice' ? 0xb5eaff : 0xffe6a8)
      glimmer.intensity = (day ? 24 : 32) + 45 * crest + Math.abs(pose.twist) * 30 + glint * 46
      moving = pose.moving || progress < 1
      if (pendant) {
        if (!motion) pendulum.reset()
        pendant.rotation.z = motion ? pendulum.step(now, -pose.lean - 0.21 * glint + 0.17 * crest) : 0
        moving ||= pendulum.moving
      }
    } else {
      uniforms.socket.value.setScalar(0)
      glimmer.intensity = 0
    }
    for (const batch of batches.values()) batch.reset()
    let refit = false
    for (const [id, toy] of toys) {
      const { decal, shape } = toy
      if (!motion) toy.from = null
      const m = followMount(toy, now)
      if (toy.from) moving = refit = true
      const swing = swings.get(id)
      const angle = swing && motion ? swingAt(swing) : null
      if (angle == null) swings.delete(id)
      else if (swing.motion.playState !== 'paused') moving = true
      const distance = Math.hypot(m.x - origin.x, m.y - origin.y)
      const pulse =
        wave.w && wave.z && distance < 33
          ? wave.z * (1 - distance / 33) * Math.max(0, 1 - Math.abs(distance - wave.x) / 11)
          : 0
      const tilt = (angle ?? 0) + pulse * Math.sign(m.x - origin.x) * 0.58
      const pose = decal.object
      pose.position.set(m.x, m.y + m.size * 0.012, m.z)
      pose.rotation.set(-0.115 - 0.4 * tilt, m.x / 110 + 1.55 * tilt, -tilt, 'ZXY')
      pose.scale.setScalar(m.size)
      pose.updateMatrix()
      batches.get(shape).push(pose.matrix, m.pin - m.z - 0.05 * m.size, toy.tint)
    }
    if (changed || newPrints) {
      prints.bind(toys.values())
      newPrints = false
    }
    prints.commit()
    for (const batch of batches.values()) batch.commit()
    if (changed || (settling && !refit)) contact.update(toys.size ? solids : null)
    settling = refit
    return moving
  }
  let settling = false
  return {
    group,
    restingSocket,
    update,
    detail,
    decorate(next) {
      if (disposed || next === config) return
      if (config && config.treeKey !== next?.treeKey) {
        visit++
        selectedLOD = undefined
        highlight = seated = -Infinity
        pendulum.reset()
        for (const { motion } of swings.values()) motion.cancel()
        swings.clear()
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
      detail(cssHeight ?? root.clientHeight)
      dirty = true
      schedule()
    },
    dispose() {
      disposed = true
      globalThis.removeEventListener?.('online', retryTop)
      root.removeEventListener('fir-swing', swing)
      root.removeEventListener('pointerover', notice)
      root.removeEventListener('focusin', notice)
      group.removeFromParent()
      clearMark(button)
      for (const toy of toys.values()) clearMark(toy.node)
      for (const bulb of root.querySelectorAll('.winter-bulb[data-covered]'))
        bulb.removeAttribute('data-covered')
      for (const batch of batches.values()) batch.dispose()
      for (const top of tops.values()) release(top)
      releasePrograms?.()
      prints.dispose()
      decals.dispose()
      contact.dispose()
      reflections.dispose()
      swings.clear()
    },
  }
}
