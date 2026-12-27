import { figureIds } from '../../shared/figurines.mjs'
import { fullFit } from './cameraMath.js'
import { growthScale } from './stages.js'

const names = ['Juice', 'Tabula', 'WELOVEGAMES', 'BIGRUSSIANMUM', 'DMITRY_BALE', 'Барашек']
export const figures = figureIds.map((id, i) => ({ id, name: names[i] }))
export const communityFigures = figureIds.slice(0, 5)
export const figureName = (figure, t) =>
  figure.id === 'lamb' ? t('Барашек', 'Little lamb') : figure.name

// Measured on the snow, before camera projection. Close empty slots
// towards the trunk and leave room for all gifts at the current fit.
export function figureSeats(view, map, rail, ids = figureIds, scale = 1) {
  if (!view?.width || !view.height || !map?.height || !rail) return []
  const centre = view.left - map.left + view.width / 2
  const bottom = view.top - map.top + view.height
  const fir = fullFit(view.width / view.height) * view.height
  const gap = Math.min(7, Math.max(2, view.width * 0.006))
  const half = Math.min(centre, map.width - centre)
  const reserve = fir * 0.227
  const inner = reserve * scale + gap
  const size = Math.min(104, view.height * 0.158, map.height * 0.098, (half - reserve - gap - 4) / 2.35)
  if (size <= 0) return []
  const step = size * 0.765
  const arc = [0.02, 0.115, 0.23]
  const places = [
    ['tabula', -1, 0.99],
    ['welovegames', 1, 1],
    ['juice', -1, 0.94],
    ['bigrussianmum', 1, 0.97],
    ['lamb', -1, 0.91],
    ['dmitry_bale', 1, 0.93],
  ]
  const seats = []
  let left = 0,
    right = 0
  for (const [id, side, factor] of places) {
    if (!ids.includes(id)) continue
    const row = side < 0 ? left++ : right++
    seats.push({
      id,
      x: centre + side * (inner + step * (row + 0.5)),
      y: bottom - size * arc[row],
      width: size * 0.73,
      height: size * factor,
    })
  }
  return seats
}

// A guest can change the personal collection mid-act. Protect the entire
// range from a single piece at sapling height to the full row.
export function reserveFigures(view, map, rail, world) {
  const ids = world ? communityFigures : figureIds
  const seats = figureSeats(view, map, rail, ids)
  const close = figureSeats(view, map, rail, ids, growthScale(110))
  for (const [i, seat] of seats.entries()) {
    seat.width += Math.abs(seat.x - close[i].x)
    seat.x = (seat.x + close[i].x) / 2
  }
  return seats
}
