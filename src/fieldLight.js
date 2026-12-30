import { stormDensity } from './valley/air.js'

// The alpine village and the tree share a snow plane. +X points right, +Y up, +Z
// towards the player. The distant source is behind the right shoulder
// of the fir. Window light comes in low across the left bank.
const sunlight = {
  key: [0.62, 1, -0.6],
  keyColor: 0xffe6bd,
  fill: [-0.8, 0.64, 1],
  fillColor: 0xffead5,
  sky: 0xe6f5ff,
  bounce: 0xb8c9fa,
  castX: -0.62,
  castY: 0.19,
  shade: '#273870',
  opacity: 0.24,
}

const moonlight = {
  key: [0.46, 1, -0.46],
  keyColor: 0xb5dcff,
  fill: [-0.9, 0.38, 1],
  fillColor: 0xffbf80,
  sky: 0xa5c7ff,
  bounce: 0x918dd6,
  castX: -0.46,
  castY: 0.145,
  shade: '#171f57',
  opacity: 0.3,
}

export function fieldLight(day) {
  const live = globalThis.valleyLight
  return live?.day === day ? live : baseLight(day)
}

export function baseLight(day) {
  return day ? sunlight : moonlight
}

// Average across both feet. A single twig should not flash across a
// visitor or a piece of porcelain as it crosses the edge of the shadow.
export function canopyShade(game, x, y, width) {
  const sample = game.firShade
  if (!sample) return 0
  const spread = width * 0.081
  return (sample(x - spread, y) + 2 * sample(x, y) + sample(x + spread, y)) * 0.25
}

export function fieldLightStyle(day, light = fieldLight(day)) {
  const { castX, castY, shade, opacity } = light
  return {
    '--snow-seat': light.snowSeat,
    '--storm-density': stormDensity(light.haze),
    '--winter-air': light.air == null ? undefined : '#' + light.air.toString(16).padStart(6, '0'),
    '--cast-x': castX,
    '--cast-y': castY,
    '--cast-ink': shade,
    '--cast-opacity': opacity,
  }
}
