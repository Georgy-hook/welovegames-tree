import { Color, DirectionalLight, HemisphereLight, Vector3 } from 'three'
import { fieldLight } from '../fieldLight.js'

// Keep the same two sources for the rigid costumes and for the rider's
// physical materials. All shader values are linear, including snow bounce.
function rig(day) {
  const light = fieldLight(day)
  const key = new Vector3(...light.key).normalize()
  const fill = new Vector3(...light.fill).normalize()
  const half = fill
    .clone()
    .add(new Vector3(0, 0, 1))
    .normalize()
  const uniforms = {
    keyDir: { value: key },
    lampDir: { value: fill },
    gleamDir: { value: half },
    keyTint: { value: new Color(light.keyColor).multiplyScalar(day ? 1.06 : 1.36) },
    lampTint: { value: new Color(light.fillColor).multiplyScalar(day ? 0.85 : 0.89) },
    skyTint: { value: new Color(light.sky).multiplyScalar(day ? 0.62 : 0.78) },
    snowTint: { value: new Color(light.bounce).multiplyScalar(day ? 0.57 : 0.71) },
  }
  return { light, uniforms }
}

const sun = rig(true)
const moon = rig(false)

// Bind only after graphicsStage has cloned each material. The next actor may
// already be preparing on another canvas. Never relight a shared template.
export function actorLight(scene, rider) {
  let sky, key, fill
  if (rider) {
    sky = new HemisphereLight()
    key = new DirectionalLight()
    fill = new DirectionalLight()
    scene.add(sky, key, fill)
  }
  const shade = { value: 0 }
  let previous, sign
  return (day, facing, shelter = 0) => {
    const current = day ? sun : moon
    const { uniforms, light } = current
    if (previous !== current) {
      if (rider) {
        sky.color.set(light.sky)
        sky.groundColor.set(light.bounce)
        sky.intensity = day ? 1.74 : 2.12
        key.color.set(light.keyColor)
        key.intensity = day ? 3.9 : 4.5
        fill.color.set(light.fillColor)
        fill.intensity = day ? 3.2 : 3.05
      } else {
        scene.traverse((part) => {
          if (part.isMesh) Object.assign(part.material.uniforms, uniforms, { shelter: shade })
        })
      }
    }
    // The clips mirror the whole scene. Cancel that mirror for the physical
    // lights. The costume normals are already in camera space.
    if (rider && (previous !== current || sign !== facing)) {
      key.position.copy(uniforms.keyDir.value)
      fill.position.copy(uniforms.lampDir.value)
      key.position.x *= facing
      fill.position.x *= facing
      sign = facing
    }
    previous = current
    shade.value = shelter
    return uniforms.gleamDir.value
  }
}
