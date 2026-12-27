// Append only. The compact roster uses one bit per position.
export const figureIds = Object.freeze([
  'juice',
  'tabula',
  'welovegames',
  'bigrussianmum',
  'dmitry_bale',
  'lamb',
])

export function figureMask(ids) {
  let mask = 0
  for (let i = 0; i < figureIds.length; i++) {
    if (ids.includes(figureIds[i])) mask |= 1 << i
  }
  return mask
}
