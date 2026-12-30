import { webglOptions } from '../webglOptions.js'
import * as THREE from 'three'
import { keeperDrawing, mergeKeeperGeometry } from './keeperBatch.js'
import { createKeeperContacts } from './keeperContacts.js'
import { createKeeperGaze, createKeeperPose, keeperMixerClip } from './keeperPose.js'
import { createGeorgyPose } from './georgyPose.js'
import { dressGeorgy } from './georgyLighting.js'
import { georgyHeight, georgySoleY, prepareGeorgyBounds } from './georgyBounds.js'
import { createFlamingoGaze } from './gaze.js'
import { aviatorReflections } from './aviators.js'
import { actorLight } from './actorLight.js'
import { loadModel } from '../packedModel.js'
import { actorPixels, compileActor, graphicsStages, prepareRider, yieldToGame } from './graphics.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { clone } from 'three/addons/utils/SkeletonUtils.js'

// Orthographic diameters include the wing and propeller tips at full bank.
// Each flyer already carries its own turn, wing stroke and neck motion.
const cast = {
  flamingo: { side: 3.69, y: 0, yaw: -0.045, pitch: 0 },
  airmail: { side: 3.15, y: 0.1, yaw: -0.02, pitch: 0 },
  keeper: { side: 2.07, y: 0.875, yaw: 0.68, pitch: 0.061 },
  georgy: { yaw: -0.13, pitch: 0.08 },
}
const models = new Map()
const stages = graphicsStages(createRenderer)
const requests = new WeakMap()

// The square is backlit from the right. Keep the original material and
// vertex colours, including the denim and the light inside the cabin.
function costume(material, mail) {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    uniforms: {
      pigment: { value: material.color },
      gloss: { value: 1 - material.roughness },
      metal: { value: material.metalness },
      cabin: { value: mail },
    },
    vertexShader: `
      varying vec3 direction;
      varying vec3 paint;
      varying float shade;
      uniform float shelter;

      #ifdef KEEPER_PARTS
      uniform mat4 poses[KEEPER_PARTS];
      uniform mat3 normals[KEEPER_PARTS];
      uniform vec3 pigments[KEEPER_PARTS];
      uniform vec2 finishes[KEEPER_PARTS];
      attribute float piece;
      flat out vec2 sheen;
      #else
      uniform vec3 pigment;
      #endif
      void main() {
        #ifdef KEEPER_PARTS
        int i = int(piece);
        direction = normals[i] * normal;
        paint = pigments[i] * color.rgb;
        sheen = finishes[i];
        gl_Position = projectionMatrix * poses[i] * vec4(position, 1.);
        #else
        direction = normalMatrix * normal;
        paint = pigment * color.rgb;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        #endif
        // Orthographic scene, feet near -0.85 and hat near +0.85. The
        // canopy shelters the boots much sooner than the lifted hand.
        shade = shelter * (1. - .86 * smoothstep(-.86, .72, gl_Position.y));
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      varying vec3 paint;
      varying float shade;
      #ifdef KEEPER_PARTS
      flat in vec2 sheen;
      #define gloss sheen.x
      #define metal sheen.y
      #else
      uniform float gloss;
      uniform float metal;
      #endif
      uniform bool cabin;
      uniform vec3 keyDir, lampDir, gleamDir;
      uniform vec3 keyTint, lampTint, skyTint, snowTint;
      uniform vec3 spillTint, spillDir, spillHalf;
      uniform vec3 snowAir;
      uniform float mist;
      void main() {
        vec3 n = normalize(direction);
        float skyward = dot(n, keyDir);
        float key = max(0., skyward);
        float wrap = clamp((dot(n, lampDir) + .18) / 1.18, 0., 1.);
        vec3 bounce = mix(snowTint, skyTint, n.y * .5 + .5);
        // Wool takes a broad, faint highlight. Keep sharp reflections
        // for varnish and glass, tinting the fittings with their metal.
        float shine = pow(max(0., dot(n, gleamDir)), mix(12., 78., gloss * gloss));
        vec3 flash = mix(vec3(1.), paint, metal) * shine * gloss * (.28 + .66 * gloss);
        float edge = pow(1. - clamp(n.z, 0., 1.), 2.4) * smoothstep(.02, .75, skyward);
        vec3 direct = keyTint * (1. - .88 * shade);
        vec3 rgb = paint * (bounce * (1. - .31 * shade) + lampTint * wrap + direct * key)
                   + lampTint * flash + direct * (.33 + .23 * gloss) * edge;
        // One independent local contribution. Wool takes a soft wash and
        // enamel catches a narrow specular reflection on the lit side.
        float local = max(0., dot(n, spillDir) * .85 + .15);
        float glint = max(0., dot(n, spillHalf));
        glint *= glint;
        glint *= glint;
        glint *= glint;
        rgb += spillTint * (paint * local + (.058 + .5 * gloss * glint * glint) * local);
        if (cabin) {
          float lit = 1. - smoothstep(.025, .095, distance(paint, vec3(1., .672, .181)));
          rgb += lit * vec3(.98, .52, .09) * .75;
        }
        // Ease the brightest paint into display white, keeping the
        // warm cabin lights and feather ridges visible in full sun.
        vec3 bright = max(rgb - .74, 0.);
        rgb = min(rgb, .74) + bright / (1. + bright / .26);
        gl_FragColor = vec4(mix(rgb, snowAir, mist), 1.);
        #include <colorspace_fragment>
      }
    `,
  })
}

// Batch rigid siblings only, once per downloaded model. A feather never
// crosses a wing joint, and the lids, pupils and contact meshes stay
// individually addressable. The rider's skinned meshes bypass this pass.
async function batchCostume(scene, animations, merge, signal) {
  const animated = new Set(animations.flatMap((clip) => clip.tracks.map((t) => t.name.split('.')[0])))
  const anchors = new Set(['Curved_bill_2', 'Non_slip_foot', 'Spout'])
  const batches = []
  scene.traverse((parent) => {
    if (parent.name === 'Eyes' || parent.children.length < 2) return
    const groups = new Map()
    for (const mesh of parent.children) {
      if (!mesh.isMesh || mesh.children.length || mesh.isSkinnedMesh || mesh.morphTargetInfluences)
        continue
      if (animated.has(mesh.name) || anchors.has(mesh.name) || mesh.name.startsWith('Lug_sole')) continue
      mesh.updateMatrix()
      if (mesh.matrix.determinant() <= 0) continue
      if (!groups.has(mesh.material)) groups.set(mesh.material, [])
      groups.get(mesh.material).push(mesh)
    }
    for (const group of groups.values()) if (group.length > 1) batches.push(group)
  })
  const identity = new THREE.Matrix4()
  let slice = performance.now()
  for (const group of batches) {
    // Merging rigid props can take several frames on a phone. Keep every
    // vertex and the original draw order. Only yield between whole groups.
    if (performance.now() - slice > 8) {
      await yieldToGame()
      signal?.throwIfAborted()
      slice = performance.now()
    }
    const geometry = merge(
      group.map((mesh) =>
        mesh.matrix.equals(identity) ? mesh.geometry : mesh.geometry.clone().applyMatrix4(mesh.matrix),
      ),
    )
    if (!geometry) continue
    const { parent, material } = group[0]
    parent.remove(...group)
    parent.add(new THREE.Mesh(geometry, material))
  }
  return animated
}

export async function dressCostume(scene, animations, actor, signal) {
  signal?.throwIfAborted()
  const animated = await batchCostume(
    scene,
    animations,
    actor === 'keeper' ? mergeKeeperGeometry : mergeGeometries,
    signal,
  )
  signal?.throwIfAborted()
  const wardrobe = new Map()
  scene.traverse((node) => {
    if (!node.isMesh) return
    const m = node.material
    if (!wardrobe.has(m)) wardrobe.set(m, costume(m, actor === 'airmail'))
    node.material = wardrobe.get(m)
    // Rigid decorations inherit the moving joint's world matrix. Keep the
    // eyes live: keeperGaze reparents the irises when mounting each clone.
    if (
      (actor === 'keeper' || actor === 'flamingo') &&
      !node.children.length &&
      !node.isSkinnedMesh &&
      !node.morphTargetInfluences &&
      node.parent.name !== 'Eyes' &&
      !animated.has(node.name)
    ) {
      node.updateMatrix()
      node.matrixAutoUpdate = false
    }
  })
}

async function modelFor(actor, signal, progress, interval) {
  if (actor !== 'cloud' && !Object.hasOwn(cast, actor)) throw new Error('Unknown parade actor')
  if (models.has(actor)) return models.get(actor)
  const { scene, animations } = await loadModel('/parade/' + actor, signal, undefined, {
    // Keep an auxiliary download from moving the rider's indicator to 100%.
    progress: actor === 'cloud' && progress ? () => progress() : progress,
    revision: actor === 'keeper' ? 3 : actor === 'flamingo' ? 2 : undefined,
    interval,
  })
  // GLTFLoader resolves the final meshes, materials and animation tracks
  // in one microtask chain. Let that frame paint before dressing a new rig.
  await yieldToGame()
  signal?.throwIfAborted()
  if (models.has(actor)) return models.get(actor)
  if (actor === 'georgy') {
    dressGeorgy(scene)
    prepareGeorgyBounds(scene)
  } else if (actor !== 'cloud') {
    await dressCostume(scene, animations, actor, signal)
    if (models.has(actor)) return models.get(actor)
  }
  // Only keep the bundled GLBs. Never retain the parser or request.
  const clips = actor === 'keeper' ? animations.map((clip) => keeperMixerClip(scene, clip)) : animations
  models.set(actor, { scene, animations, clips })
  return models.get(actor)
}

function createRenderer(canvas) {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    ...webglOptions,
  })
  renderer.setClearColor(0, 0)
  return renderer
}

export function releaseStage(canvas) {
  stages.release(canvas, () => requests.delete(canvas))
}

export async function createActor(canvas, actor, signal, progress, interval) {
  signal?.throwIfAborted()
  const ticket = {}
  requests.set(canvas, ticket)
  const [resource, mount] = await Promise.all([
    modelFor(actor, signal, progress, interval),
    actor === 'georgy' ? modelFor('cloud', signal, progress, interval) : null,
  ])
  // A cached template can be ready before the previous act has ended.
  if (interval) await interval
  function checkRequest() {
    signal?.throwIfAborted()
    if (requests.get(canvas) !== ticket) throw new DOMException('Actor superseded', 'AbortError')
  }
  await yieldToGame()
  checkRequest()
  // Clone transforms only. Geometry, shaders and animation data stay shared.
  const body = clone(resource.scene)
  // Bind the ornament to the lowest point on the curved bill in its
  // rest pose. Keep that vertex through every bank and neck movement.
  const bill = body.getObjectByName('Curved_bill_2')
  const tip = new THREE.Vector3()
  const point = new THREE.Vector3()
  if (bill) {
    bill.updateWorldMatrix(true, false)
    const vertices = bill.geometry.attributes.position
    let low = Infinity
    for (let i = 0; i < vertices.count; i++) {
      point.fromBufferAttribute(vertices, i).applyMatrix4(bill.matrixWorld)
      if (point.y < low) {
        low = point.y
        tip.fromBufferAttribute(vertices, i)
      }
    }
  }
  const keeperPose = actor === 'keeper' ? createKeeperPose(body, resource.animations) : null
  const mixer = new THREE.AnimationMixer(body)
  const actions = new Map(resource.clips.map((clip) => [clip.name, mixer.clipAction(clip)]))
  const scene = new THREE.Scene()
  const pivot = new THREE.Group()
  scene.add(pivot)
  pivot.add(body)
  const framing = cast[actor]
  let { side, y } = framing
  const keeperContacts = keeperPose && createKeeperContacts(body, side)
  const keeperGaze = keeperPose && createKeeperGaze(body, side)
  const birdGaze = bill && createFlamingoGaze(body, side)
  const glasses = bill && aviatorReflections(body)
  let waist, riderPose
  if (actor === 'georgy') {
    // Both feet stay in the recesses of the same mesh as it banks. The
    // Blender origin is the sole plane, with one unit across the cloud.
    side = georgyHeight * 1.36
    y = georgySoleY + georgyHeight * 0.38
    const cloud = clone(mount.scene)
    cloud.scale.setScalar(georgyHeight * 0.97)
    cloud.position.y = georgySoleY - y
    pivot.add(cloud)
    // Head, skinned jacket and glass are separate animated roots. Give
    // them a common pivot at the hip without changing any local keyframes.
    waist = new THREE.Group()
    waist.position.y = body.getObjectByName('Hip').position.y
    const upper = new THREE.Group()
    upper.position.y = -waist.position.y
    for (const part of [...body.children]) {
      if (part.name !== 'Legs') upper.add(part)
    }
    waist.add(upper)
    body.add(waist)
    riderPose = createGeorgyPose(body, side)
  }
  const camera = new THREE.OrthographicCamera(-side / 2, side / 2, side / 2, -side / 2, 0.01, side * 10)
  camera.position.z = side * 4
  await yieldToGame()
  checkRequest()
  const stage = stages.get(canvas)
  const cold = keeperPose && !resource.batches
  const drawing = keeperPose ? keeperDrawing(resource, scene) : scene
  if (cold) {
    await yieldToGame()
    checkRequest()
  }
  stage.dispose?.()
  stage.bind(drawing)
  const light = actorLight(drawing, !!waist)
  light(true, 1)
  const { renderer } = stage
  const compilation = new AbortController()
  let active,
    disposed = false
  // Start at the normal viewing resolution. Only a visible close-up
  // can promote the buffer, never shrink it again in the same act.
  let pixels = Math.max(
    128,
    Math.min(768, Math.ceil((canvas.clientWidth || 256) * Math.max(1.5, devicePixelRatio))),
  )
  if (canvas.width !== pixels || canvas.height !== pixels) renderer.setSize(pixels, pixels, false)

  function pose(
    clip,
    timeSeconds = 0,
    facing = 1,
    angle = 0,
    pitch = 0,
    roll = 0,
    seconds = timeSeconds,
    bank = 0,
    focus,
    projected = 0,
    day = true,
    lightAt,
  ) {
    if (disposed) return
    if (projected && pixels < 768) {
      const next = actorPixels(pixels, projected, devicePixelRatio)
      if (next > pixels) {
        renderer.setSize(next, next, false)
        pixels = next
      }
    }
    const action = actions.get(clip) || actions.values().next().value
    if (action) {
      if (active !== action) {
        active?.stop()
        active = action
        active.play()
      }
      // Absolute time allows pauses and backwards scrubbing. Hold the final
      // gesture instead of jumping to the first step of a different walk.
      const duration = active.getClip().duration
      const time = Math.max(0, timeSeconds)
      active.time = actor === 'flamingo' ? time % duration : Math.min(time, duration)
      mixer.update(0)
      keeperPose?.(active.getClip().name, active.time, focus?.porch)
    }
    const windowWalk = actor === 'keeper' && clip === 'Window'
    let dx = 0
    const yaw = (windowWalk ? -0.09 : framing.yaw) + (waist ? 0 : angle)
    if (actor === 'keeper') {
      // Split out the exact ground-plane translation keyed in the GLB.
      // Keep side-to-side weight shifts and the heel pivot in the canvas.
      const miro = body.children[0]
      body.position.x = windowWalk ? -miro.position.x : 0
      body.position.z = -miro.position.z
      dx = ((windowWalk ? miro.position.x * Math.cos(yaw) : 0) + miro.position.z * Math.sin(yaw)) / side
    }
    body.position.y = -y
    // Measure targets after posing the camera but before reflecting the
    // stage. In particular, do not inherit a previous frame's negative X.
    scene.scale.x = 1
    const sample = lightAt?.(dx)
    const gleam = light(day, facing < 0 ? -1 : 1, sample?.shelter, sample?.incident, sample?.distance)
    if (waist) {
      pivot.rotation.set(framing.pitch, yaw, bank, 'ZXY')
      riderPose(clip, active?.time ?? timeSeconds, seconds, pitch, angle, roll, focus)
    } else {
      pivot.rotation.set(framing.pitch + pitch, yaw, roll + bank, 'ZXY')
      keeperGaze?.(clip, active?.time ?? timeSeconds, dx, focus)
      birdGaze?.(focus)
      glasses?.(facing, gleam)
    }
    scene.scale.x = facing < 0 ? -1 : 1
    renderer.render(drawing, camera)
    if (bill) {
      point.copy(tip).applyMatrix4(bill.matrixWorld)
      return { x: (point.x * scene.scale.x) / side, y: -point.y / side }
    }
    if (keeperContacts)
      return { dx: focus?.porch ? 0 : dx, contacts: keeperContacts(clip, scene.scale.x, focus?.porch) }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    compilation.abort()
    signal?.removeEventListener('abort', dispose)
    mixer.stopAllAction()
    mixer.uncacheRoot(body)
    body.traverse((node) => node.skeleton?.dispose())
    stage.dispose = null
    renderer.renderLists.dispose()
    renderer.clear()
  }
  stage.dispose = dispose
  signal?.addEventListener('abort', dispose, { once: true })
  // Let the browser compile PBR and morph-target programs before the
  // director starts its clock, without starting an independent frame loop.
  try {
    if (actor === 'georgy' && !stage.warm) {
      await prepareRider(renderer, scene, camera, compilation.signal)
      stage.warm = true
    } else {
      await yieldToGame()
      checkRequest()
      await compileActor(renderer, drawing, camera, compilation.signal)
    }
    signal?.throwIfAborted()
    if (disposed || requests.get(canvas) !== ticket)
      throw new DOMException('Actor superseded', 'AbortError')
  } catch (error) {
    dispose()
    throw error
  }
  return {
    pose,
    dispose,
    clips: [...actions.keys()],
    durations: Object.fromEntries(resource.animations.map((c) => [c.name, c.duration])),
  }
}
