export const stages = [
  { from: 110, ru: 'Саженец', en: 'Sapling' },
  { from: 150, ru: 'Молодая', en: 'Young' },
  { from: 220, ru: 'Подросшая', en: 'Growing' },
  { from: 440, ru: 'Взрослая', en: 'Mature' },
  { from: 880, ru: 'Великан', en: 'Giant' },
  { from: 1760, ru: 'До небес', en: 'Sky high' },
]

// Grow in log-height space. Scale the fitted viewport itself so a narrow
// phone and the preview panel show the same six sizes as the main camera.
export function growthScale(height) {
  const start = stages[0].from
  const stop = stages.at(-1).from
  const u = Math.log(Math.min(stop, Math.max(start, height || start)) / start) / Math.log(stop / start)
  return 0.68 + 0.32 * u * (1.42 - 0.42 * u)
}

export function stageFor(height) {
  const index = Math.max(
    0,
    stages.findLastIndex(({ from }) => height >= from),
  )
  return { index, from: stages[index].from, next: stages[index + 1]?.from ?? null }
}

export const crowns = [
  { id: 'spire', ru: 'Шпиль', en: 'Spire' },
  { id: 'classic', ru: 'Конус', en: 'Cone' },
  { id: 'bell', ru: 'Колокол', en: 'Bell' },
  { id: 'oval', ru: 'Овал', en: 'Oval' },
]

// The tree keeps its silhouette when dyed, grafted or given another species.
export function crownFor({ seed = 1 }) {
  const hash = Math.imul(seed, 0x9e3779b9) >>> 0
  return crowns[Math.floor((hash / 4294967296) * crowns.length)]
}
