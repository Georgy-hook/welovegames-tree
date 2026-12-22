import * as THREE from 'three'
import { createKeeperContacts } from './keeperContacts.js'
import { createKeeperGaze, createKeeperPose } from './keeperPose.js'
import { createGeorgyPose } from './georgyPose.js'
import { createFlamingoGaze } from './gaze.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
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
const stages = new WeakMap()
const requests = new WeakMap()

// The wallpaper's actors.hlsl lighting, in view space. Preserve the original
// linear material and vertex colours, including the denim and cabin lamps.
function costume(material, mail) {
  return new THREE.ShaderMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    uniforms: {
      pigment: { value: material.color },
      gloss: { value: 1 - material.roughness },
      cabin: { value: mail },
    },
    vertexShader: `
      varying vec3 direction;
      varying vec3 paint;
      uniform vec3 pigment;
      void main() {
        direction = normalMatrix * normal;
        paint = pigment * color.rgb;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 direction;
      varying vec3 paint;
      uniform float gloss;
      uniform bool cabin;
      void main() {
        vec3 n = normalize(direction);
        vec3 sun = normalize(vec3(-.42, .71, .64));
        vec3 halfVector = normalize(sun + vec3(0., 0., 1.));
        float wrap = clamp((dot(n, sun) + .18) / 1.18, 0., 1.);
        vec3 sky = mix(vec3(.26, .23, .28), vec3(.47, .54, .72), n.y * .5 + .5);
        float flash = pow(max(0., dot(n, halfVector)), 44.) * gloss * .68;
        float edge = pow(1. - clamp(n.z, 0., 1.), 3.) * clamp(n.x + .55 * n.y, 0., 1.);
        vec3 rgb = paint * (sky + vec3(1., .92, .83) * wrap * .88)
                   + flash + vec3(.42, .32, .21) * edge;
        if (cabin) {
          float lit = 1. - smoothstep(.025, .095, distance(paint, vec3(1., .672, .181)));
          rgb += lit * vec3(.98, .52, .09) * .75;
        }
        gl_FragColor = vec4(rgb, 1.);
        #include <colorspace_fragment>
      }
    `,
  })
}

async function modelFor(actor, signal) {
  if (actor !== 'cloud' && !Object.hasOwn(cast, actor)) throw new Error('Unknown parade actor')
  if (models.has(actor)) return models.get(actor)
  const response = await fetch('/parade/' + actor + '.glb', { signal })
  if (!response.ok) throw new Error('Cannot load ' + actor + ' (' + response.status + ')')
  const bytes = await response.arrayBuffer()
  signal?.throwIfAborted()
  const { scene, animations } = await new GLTFLoader().parseAsync(bytes, '')
  signal?.throwIfAborted()
  if (models.has(actor)) return models.get(actor)
  if (actor !== 'georgy' && actor !== 'cloud') {
    const wardrobe = new Map()
    scene.traverse((node) => {
      if (!node.isMesh) return
      const m = node.material
      if (!wardrobe.has(m)) wardrobe.set(m, costume(m, actor === 'airmail'))
      node.material = wardrobe.get(m)
    })
  }
  // Only keep the bundled GLBs. Never retain the parser or request.
  models.set(actor, { scene, animations })
  return models.get(actor)
}

function stageFor(canvas) {
  let stage = stages.get(canvas)
  if (!stage) {
    const renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
    })
    renderer.setClearColor(0, 0)
    stage = { renderer }
    stages.set(canvas, stage)
  }
  return stage
}

export async function createActor(canvas, actor, signal) {
  signal?.throwIfAborted()
  const ticket = {}
  requests.set(canvas, ticket)
  const [resource, mount] = await Promise.all([
    modelFor(actor, signal),
    actor === 'georgy' ? modelFor('cloud', signal) : null,
  ])
  if (requests.get(canvas) !== ticket) throw new DOMException('Actor superseded', 'AbortError')
  signal?.throwIfAborted()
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
  const actions = new Map(resource.animations.map((clip) => [clip.name, mixer.clipAction(clip)]))
  const scene = new THREE.Scene()
  const pivot = new THREE.Group()
  scene.add(pivot)
  pivot.add(body)
  const framing = cast[actor]
  let { side, y } = framing
  const keeperContacts = keeperPose && createKeeperContacts(body, side)
  const keeperGaze = keeperPose && createKeeperGaze(body, side)
  const birdGaze = bill && createFlamingoGaze(body, side)
  let waist, riderPose
  if (actor === 'georgy') {
    // Resolve the complete skeleton before measuring the sleeve and glass.
    body.updateMatrixWorld(true)
    const bounds = new THREE.Box3().setFromObject(body, true)
    const size = bounds.getSize(new THREE.Vector3())
    // Both feet stay in the recesses of the same mesh as it banks. The
    // Blender origin is the sole plane, with one unit across the cloud.
    side = size.y * 1.36
    y = bounds.min.y + size.y * 0.38
    const cloud = clone(mount.scene)
    cloud.scale.setScalar(size.y * 0.97)
    cloud.position.y = bounds.min.y - y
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
    const key = new THREE.DirectionalLight(0xffead0, 3.2)
    key.position.set(-4, 7, 5)
    const rim = new THREE.DirectionalLight(0x9bdcff, 3.75)
    rim.position.set(4, 4, -3)
    scene.add(key, rim, new THREE.HemisphereLight(0xeaf5ff, 0xffd0ae, 2.1))
  }
  const camera = new THREE.OrthographicCamera(-side / 2, side / 2, side / 2, -side / 2, 0.01, side * 10)
  camera.position.z = side * 4
  const stage = stageFor(canvas)
  stage.dispose?.()
  const { renderer } = stage
  let active,
    disposed = false
  // CSS moves the square. Keep its GPU backing store stable throughout
  // a flyby, including a change in apparent distance.
  const pixels = Math.max(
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
  ) {
    if (disposed) return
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
      keeperPose?.(active.getClip().name, active.time)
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
    if (waist) {
      pivot.rotation.set(framing.pitch, yaw, bank, 'ZXY')
      riderPose(clip, active?.time ?? timeSeconds, seconds, pitch, angle, roll, focus)
    } else {
      pivot.rotation.set(framing.pitch + pitch, yaw, roll + bank, 'ZXY')
      keeperGaze?.(clip, active?.time ?? timeSeconds, dx, focus)
      birdGaze?.(focus)
    }
    scene.scale.x = facing < 0 ? -1 : 1
    renderer.render(scene, camera)
    if (bill) {
      point.copy(tip).applyMatrix4(bill.matrixWorld)
      return { x: (point.x * scene.scale.x) / side, y: -point.y / side }
    }
    if (keeperContacts) return { dx, contacts: keeperContacts(clip, scene.scale.x) }
  }
  function dispose() {
    if (disposed) return
    disposed = true
    signal?.removeEventListener('abort', dispose)
    mixer.stopAllAction()
    mixer.uncacheRoot(body)
    body.traverse((node) => node.skeleton?.dispose())
    stage.dispose = null
    renderer.renderLists.dispose()
    renderer.clear()
    // React may detach the canvas immediately after an abort. Keep the
    // renderer between scenes, and release it when its owner unmounts.
    queueMicrotask(() => {
      if (!stage.dispose && !canvas.isConnected && stages.get(canvas) === stage) {
        renderer.dispose()
        stages.delete(canvas)
      }
    })
  }
  stage.dispose = dispose
  signal?.addEventListener('abort', dispose, { once: true })
  // Let the browser compile PBR and morph-target programs before the
  // director starts its clock, without starting an independent frame loop.
  try {
    if (renderer.extensions.has('KHR_parallel_shader_compile'))
      await renderer.compileAsync(scene, camera)
    else {
      renderer.compile(scene, camera)
      // Without parallel compilation, resolve the host's PBR variants
      // between input tasks, before any glass or morph draws can stall
      // reflection on the next program. Older renderers can do this lazily.
      if (actor === 'georgy' && !stage.warm) {
        for (const program of renderer.info.programs ?? []) {
          if (disposed) break
          await new Promise((resolve) => setTimeout(resolve, 0))
          if (!disposed) program.getUniforms?.()
        }
        stage.warm = !disposed
      }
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
