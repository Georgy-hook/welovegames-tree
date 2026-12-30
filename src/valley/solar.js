// A stylised short winter day. Local civil time is display-only, never a game clock.
import { baseLight } from '../fieldLight.js'

export const weathers = ['snow', 'clear', 'blizzard', 'fog']
export function localMinute(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes()
}
export function readMinute(value) {
  return /^(0|[1-9]\d{0,3})$/.test(value) && Number(value) < 1440 ? Number(value) : null
}
// Previous builds also wrote plain minutes when importing the old theme.
// Only the explicit manual setting opts a player out of local time.
export function manualMinute(saved) {
  return saved?.startsWith('manual:') ? readMinute(saved.slice(7)) : null
}
const blend = (a, b, t) => a + (b - a) * t
const clamp = (x) => Math.min(1, Math.max(0, x))
function smooth(x) {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const rgb = (hex) => [16, 8, 0].map((shift) => (hex >> shift) & 255)
function mix(a, b, t) {
  const goal = rgb(b)
  return rgb(a).reduce((out, v, i) => out * 256 + Math.round(blend(v, goal[i], t)), 0)
}
export function linear(hex) {
  return rgb(hex).map((v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
}
export function skyState(minute, weather = 'snow') {
  const hours = minute / 60
  const day = hours >= 7 && hours < 17
  const daylight = smooth((hours - 6) / 2) * smooth((18 - hours) / 2)
  const warm = smooth(1 - Math.min(Math.abs(7 - hours), Math.abs(17 - hours)) / 2.25)
  const haze = { clear: 0, snow: 0.14, blizzard: 0.74, fog: 1 }[weather] ?? 0.14
  const dusk = warm * (1 - 0.67 * haze)
  const fade = smooth((haze - 0.12) / 0.88)
  const night = baseLight(false),
    sun = baseLight(true)
  const tint = (a, b, c) => mix(mix(a, b, daylight), c, dusk)
  const season = Math.sin((minute * Math.PI) / 720)
  const castX = -(blend(0.46, 0.62, daylight) + warm * 0.035 - 0.048 * season)
  const castY = blend(0.145, 0.19, daylight) + warm * 0.012 - 0.008 * season * season
  const keyScale = (1 - 0.52 * fade) * (1 - 0.18 * warm)
  const air = mix(tint(0x7197e2, 0xd4f2ff, 0xffb378), tint(0x6a83b1, 0xc0d3e2, 0xc7bace), fade)
  const light = {
    air,
    day,
    daylight,
    dusk,
    haze,
    castX,
    castY,
    keyScale,
    key: [-castX, 1, -castY / Math.tan(0.235)],
    fill: night.fill.map((v, i) => blend(v, sun.fill[i], daylight)),
    keyColor: tint(night.keyColor, sun.keyColor, 0xffbb77),
    fillColor: tint(night.fillColor, sun.fillColor, 0xffccaf),
    sky: tint(night.sky, sun.sky, 0xffc7ba),
    bounce: tint(night.bounce, sun.bounce, 0xb5a6de),
    snowSeat: '#' + tint(0x87a5e5, 0xf2f6ff, 0xf5c9bf).toString(16).padStart(6, '0'),
    shade: '#' + tint(0x171f57, 0x273870, 0x42295d).toString(16).padStart(6, '0'),
    opacity: blend(night.opacity, sun.opacity, daylight) * keyScale,
  }
  const horizon = linear(air)
  return { minute, weather, day, daylight, dusk, haze, horizon, light }
}
