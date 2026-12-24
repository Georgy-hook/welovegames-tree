// Long side of each small export. The originals remain available for HiDPI,
// large windows and any screen where a small icon could be stretched.
export const exportsByName = {
  'snake-head': 224,
  'snake-segment': 144,
  'snake-tail': 176,
  snow: 144,
  leaf: 144,
  shield: 160,
  gift: 176,
  snowball: 268,
  target: 260,
  card: 288,
  ice: 864,
  ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => ['toy' + (i + 1), 160])),
}

// Upper bounds expressed as a fraction of the display's shorter side.
// Include the maximum growth of the icon during its pickup animation.
const samples = {
  snake: {
    ice: 1,
    'snake-head': 0.12,
    'snake-segment': 0.075,
    'snake-tail': 0.09,
    snow: 0.11,
    leaf: 0.11,
    shield: 0.11,
    toy: 0.108,
  },
  // The card back fills a square (254:356). Cover its short axis, too.
  // The front has 8% padding on both sides, a 3px border, 6px gutters
  // and a 1.05x reveal. Matched faces shrink to 85% before the bounce.
  memory: { card: 0.35, toy: 0.205 },
  match: { toy: 0.16 },
  snow: { ice: 1, target: 0.33, snowball: 0.34 },
  catch: { gift: 0.19, snowball: 0.17, shield: 0.19 },
}

export function displaySource(src, kind, pixels) {
  const name = /^\/art\/([a-z0-9-]+)\.webp$/.exec(src)?.[1]
  if (!name || !Object.hasOwn(exportsByName, name) || !(pixels > 0)) return src
  const ratio = samples[kind]?.[name.startsWith('toy') ? 'toy' : name]
  if (!ratio || pixels * ratio > exportsByName[name]) return src
  return '/arcade/' + name + '.webp'
}
