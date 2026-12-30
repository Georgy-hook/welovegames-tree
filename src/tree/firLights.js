import { Color, DirectionalLight, HemisphereLight } from 'three'
import { fieldLight } from '../fieldLight.js'
import { pitch } from './presentLayout.js'

// Model-space Y is vertical on the screen. Snow falls away by tan(pitch)
// for each unit towards the viewer. Compensate for it so the same post
// produces the same shadow here, on the cabinets and on the visitor path.
export function sunVector({ castX, castY }) {
  return [-castX, 1 + castY, -castY / Math.tan(pitch)]
}

// Keep the pine's art-directed radiance at noon and midnight. Compute the
// spectrum once per light change, not for each vertex of each needle card.
const moon = new Color(0.24, 0.57, 1.23),
  sun = new Color(1, 0.76, 0.39),
  amber = new Color(1.38, 0.54, 0.2)
const nightSky = new Color(0.088, 0.17, 0.42),
  daySky = new Color(0.315, 0.439, 0.735),
  afterglow = new Color(0.45, 0.24, 0.46)
const nightSnow = new Color(0xaecfff),
  daySnow = new Color(0xe8f7ff),
  rose = new Color(0xffcfca)
const nightShade = new Color(0x03162b),
  dayShade = new Color(0x03292c)

export function lightNeedles(uniforms, day, source = fieldLight(day)) {
  const { daylight = day ? 1 : 0, dusk = 0, keyScale = 1 } = source
  uniforms.keyDirection.value.fromArray(source.key).normalize()
  uniforms.fillDirection.value.fromArray(source.fill).normalize()
  uniforms.daylight.value = daylight
  uniforms.backLight.value.lerpColors(moon, sun, daylight).lerp(amber, dusk).multiplyScalar(keyScale)
  // Scattered light softens branch shadows without washing out the bulbs.
  uniforms.skyLight.value
    .lerpColors(nightSky, daySky, daylight)
    .lerp(afterglow, dusk)
    .multiplyScalar(1 + 0.44 * (1 - keyScale))
  uniforms.snow.value.lerpColors(nightSnow, daySnow, daylight).lerp(rose, 0.7 * dusk)
  uniforms.shade.value.lerpColors(nightShade, dayShade, daylight)
}

// Use the very same lights for the glass studio and the real hooks.
export function firLights(scene) {
  const key = new DirectionalLight()
  const fill = new DirectionalLight()
  const sky = new HemisphereLight()
  key.target.position.y = 40
  scene.add(key, key.target, fill, sky)
  let current
  function set(day, source = fieldLight(day)) {
    if (source === current) return
    current = source
    const { daylight = day ? 1 : 0, keyScale = 1 } = source
    key.position.fromArray(sunVector(source)).normalize().multiplyScalar(118).add(key.target.position)
    key.color.setHex(source.keyColor)
    key.intensity = (3.65 + 0.6 * daylight) * keyScale
    fill.position.fromArray(source.fill)
    fill.color.setHex(source.fillColor)
    fill.intensity = 2.05 + 0.4 * daylight
    sky.color.setHex(source.sky)
    sky.groundColor.setHex(source.bounce)
    sky.intensity = 1.62 - 0.09 * daylight + 0.65 * (1 - keyScale)
    key.shadow.intensity = (0.67 + 0.12 * daylight) * keyScale
    key.shadow.radius = 3.1 - daylight + 2.4 * (1 - keyScale)
  }
  return { key, set }
}
