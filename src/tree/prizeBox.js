import { webglOptions } from '../webglOptions.js'
import {
  Color,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  NoBlending,
  OrthographicCamera,
  PointLight,
  Scene,
  WebGLRenderer,
} from 'three'
import { loadPresents, wrapPresent } from './presentModels.js'
import { packages } from './presentLayout.js'

// The two satin bands are continuous over the lip. Separate their existing
// faces at the fold, keeping the Blender normals and the knot intact.
function separateLid(gift) {
  const lid = new Group()
  const pivot = (packages.Cube.lid + 0.727) / 2
  lid.position.y = pivot
  for (const mesh of [...gift.children]) {
    const kind = mesh.material.name
    if (kind === 'Paper') continue
    let part = mesh
    if (kind === 'Ribbon') {
      const {
        index,
        attributes: { position },
      } = mesh.geometry
      const top = [],
        bottom = []
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i),
          b = index.getX(i + 1),
          c = index.getX(i + 2)
        const y = (position.getY(a) + position.getY(b) + position.getY(c)) / 3
        const band = y > 0.727 ? top : bottom
        band.push(a, b, c)
      }
      part = mesh.clone()
      part.material = mesh.material.clone()
      part.geometry = mesh.geometry.clone().setIndex(top)
      mesh.geometry.setIndex(bottom)
    }
    // The cap clears the base before fading. Write the nearest surface
    // directly so the overlapping satin folds fade at the same rate.
    part.material.transparent = true
    part.material.premultipliedAlpha = true
    part.material.blending = NoBlending
    part.position.y -= pivot
    lid.add(part)
  }

  return lid
}

// Open only the two horizontal faces of the Blender carton. Keep the
// rolled bevel and expose the inner sides of its existing walls.
function openCarton(mesh) {
  const {
    index,
    attributes: { position },
  } = mesh.geometry
  const walls = []
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2)
    if (Math.min(position.getY(a), position.getY(b), position.getY(c)) < 0.7269) walls.push(a, b, c)
  }
  mesh.geometry.setIndex(walls)
  mesh.material.side = DoubleSide
}

function lightEdge(material, glow, charge) {
  const print = material.onBeforeCompile
  material.onBeforeCompile = (shader) => {
    print(shader)
    shader.uniforms.charge = charge
    shader.uniforms.hue = { value: new Color(glow).lerp(new Color(0xffefb4), 0.44) }
    shader.vertexShader =
      'varying float heightOnBox; varying float facing; varying float wall;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nheightOnBox = position.y; facing = dot(position.xz, normal.xz); wall = abs(normal.x);',
      )
    shader.fragmentShader =
      'varying float heightOnBox; varying float facing; varying float wall; uniform float charge; uniform vec3 hue;\n' +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        float edge = exp(38.0 * (heightOnBox - 0.727));
        diffuseColor.rgb *= 1.0 - smoothstep(0.65, 1.0, edge);
        totalEmissiveRadiance += charge * edge * (hue + edge * 0.38);
        if (!gl_FrontFacing || facing < 0.0) {
          float depth = smoothstep(0.0, 0.32, 0.727 - heightOnBox);
          diffuseColor.rgb = vec3(0.0);
          vec3 ambient = vec3(0.026, 0.004, 0.058) * (1.0 - depth);
          vec3 source = hue * (0.025 + depth * 0.81 + edge * 0.55) + 0.05 * depth;
          totalEmissiveRadiance = ambient + charge * source * (1.0 - 0.58 * wall);
        }
      `,
      )
  }
}

function smooth(ms, from, to) {
  const t = Math.max(0, Math.min(1, (ms - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

export async function preparePrizeBox(canvas, cover, glow, signal) {
  if (signal?.aborted) return null
  const models = await loadPresents()
  if (signal?.aborted) return null
  const context = canvas.getContext('webgl2', webglOptions)
  if (!context) return null
  const renderer = new WebGLRenderer({ canvas, context, ...webglOptions })
  const scene = new Scene()
  let disposed = false
  function dispose() {
    if (disposed) return
    disposed = true
    scene.traverse((mesh) => {
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      mesh.material.map?.dispose()
      mesh.material.dispose()
    })
    renderer.dispose()
    renderer.forceContextLoss()
  }

  try {
    const size = Math.min(
      768,
      Math.round((canvas.clientWidth || 450) * Math.max(1.5, window.devicePixelRatio)),
    )
    renderer.setSize(size, size, false)
    const camera = new OrthographicCamera(-2.01, 2.01, 2.66, -1.36, 0.1, 16)
    camera.position.z = 6
    const stage = new Group()
    const style = cover === 'box' ? { palette: 4, pattern: 2 } : { palette: 0, pattern: 0 }
    const gift = wrapPresent(models, { shape: 'Cube', ...style }, true)
    scene.add(stage)
    stage.add(gift)
    const lid = separateLid(gift)
    const upper = new Group()
    upper.add(lid)
    stage.add(upper)
    stage.rotation.x = 0.235
    const bow = lid.getObjectByName('Cube_Bow')
    openCarton(gift.getObjectByName('Cube_Paper'))
    const charge = { value: 0 }
    for (const mesh of gift.children) lightEdge(mesh.material, glow, charge)
    const key = new DirectionalLight(0xfff0df, 2.45)
    key.position.set(-5, 6, 4)
    const rim = new DirectionalLight(0xffdfb1, 3.65)
    rim.position.set(2, 3, -4)
    // Low bounce from the snow sweeps across the vertical ribbon as the box turns.
    const fill = new PointLight(0xfff3e5, 1.8, 2.6)
    fill.position.set(0.94, -0.21, 1.37)
    const spark = new PointLight(glow, 0, 2.2)
    scene.add(key, rim, fill, spark, new HemisphereLight(0xe4f8ff, 0xd3c0ff, 1.34))

    function render(ms) {
      if (disposed) return
      if (renderer.getContext().isContextLost()) throw Error('Prize renderer unavailable')
      const enter = 1 - smooth(ms, 0, 350)
      const fall = Math.min(1, ms / 200)
      const land = Math.max(0, ms - 200)
      const bounce = Math.exp(-land / 75) * Math.sin(land / 32)
      const build = smooth(ms, 320, 920)
      const shake = build * (1 - smooth(ms, 850, 1000))
      const phase = (ms - 350) / 61 + ((ms - 350) / 166) ** 2
      const squeeze = smooth(ms, 870, 1000) * (1 - smooth(ms, 1000, 1060))
      const flight = Math.max(0, (ms - 1000) / 300)
      const kick = Math.max(0, ms - 1060)
      const rebound = Math.sin(kick / 38) * Math.exp(-kick / 110)
      const sink = smooth(ms, 1270, 1540)
      const roll = 0.13 * enter - 0.09 * bounce + 0.063 * shake * Math.sin(phase) - 0.07 * rebound
      const height = 1 - 0.17 * bounce - 0.13 * squeeze - 0.17 * rebound
      gift.rotation.set(
        0,
        0.36 - 0.95 * enter + 0.07 * shake * Math.cos(phase) + 0.1 * rebound,
        roll,
        'ZXY',
      )
      gift.position.y = 0.46 * (1 - fall * fall) + 0.57 * Math.abs(roll) - 1.08 * sink
      gift.scale.set(1 / Math.sqrt(height), height, 1 / Math.sqrt(height))

      // Once airborne, the cap follows its own ballistic arc, independent
      // of the recoil below it. Sampling by time also handles dropped frames.
      if (flight === 0) {
        upper.position.copy(gift.position)
        upper.quaternion.copy(gift.quaternion)
        upper.scale.copy(gift.scale)
      } else {
        upper.position.set(
          -1.53 * flight,
          -0.13 * lid.position.y + flight * (2.62 - 1.39 * flight),
          -0.3 * flight,
        )
        upper.rotation.set(0, 0.36, 0, 'ZXY')
        const stretch = 1 - 0.13 * (1 - smooth(ms, 1000, 1060))
        upper.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch))
        upper.position.y += (1 - stretch) * lid.position.y
      }
      upper.visible = ms < 1300
      const opacity = 1 - smooth(ms, 1160, 1300)
      for (const mesh of lid.children) mesh.material.opacity = opacity
      lid.rotation.set(-1.4 * flight, 1.9 * flight, 2.65 * flight)
      const lag =
        -0.18 * enter + 0.28 * bounce - 0.12 * shake * Math.sin(phase - 1) - 0.19 * Math.sin(5 * flight)
      const knot = packages.Cube.lid + 0.118
      bow.rotation.z = lag
      bow.position.set(knot * Math.sin(lag), knot * (1 - Math.cos(lag)) - lid.position.y, 0)

      const flash = smooth(ms, 975, 1020) * (1 - smooth(ms, 1040, 1220))
      charge.value =
        build * (1.1 - 0.72 * smooth(ms, 1090, 1270) + 0.3 * shake * Math.cos(phase)) + 4 * flash
      spark.position.set(0.48 - 0.74 * build, 0.7, 0.85)
      spark.intensity = build * 0.23 + 2 * flash
      rim.intensity = 3.65 + 8 * flash
      renderer.render(scene, camera)
    }
    render(0)
    return { render, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
