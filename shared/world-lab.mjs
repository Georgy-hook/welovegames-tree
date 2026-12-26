import { WORLD_TREE } from './ornaments.mjs'
import { crownFor } from '../src/tree/stages.js'

// The free injector comes from a feeding. Trading syringes are unrelated.
export const MUTAGEN_CHANCE = 6
export const COLLECT_MS = 10 * 60000
export const POLL_MS = 2 * 60000
export const REST_MS = 5 * 60000
// One absolute deadline for the whole room. The winner and the existing
// ornaments reach each browser before the animation and sound start.
export const REVEAL_LEAD_MS = 1100
export const MUTATION_IMPACT_MS = 900
export const MUTATION_DURATION_MS = 2700
export const labGoal = (online) => Math.min(10, Math.max(3, Math.ceil(online / 20)))

function form(key, ru, en, species, crown, color, secondary, tips) {
  return Object.freeze({
    key,
    ru,
    en,
    genome: Object.freeze({ species, crown, color, secondary, tips }),
  })
}

// Each choice is a complete, repeatable phenotype. Neither the seed nor
// ornaments belong to the preset. The original fir can come back too.
export const mutations = [
  form('aurora', 'Северное сияние', 'Aurora', 'spruce', 'cascade', 'blue', 'violet', 'frost'),
  form('citrus', 'Мандарин', 'Tangerine', 'pine', 'lantern', 'orange', 'green', 'amber'),
  form('berry', 'Рябина', 'Rowan', 'fir', 'bell', 'violet', 'orange', 'ruby'),
  form('frost', 'Иней', 'Hoarfrost', 'spruce', 'spire', 'blue', null, 'frost'),
  form('mint', 'Мятная сосна', 'Mint pine', 'pine', 'cushion', 'green', 'blue', 'frost'),
  form('dawn', 'Рассвет', 'Daybreak', 'fir', 'pagoda', 'orange', 'violet', 'amber'),
  form('plum', 'Слива', 'Sugar plum', 'pine', 'oval', 'violet', null, 'ruby'),
  form(
    'forest',
    'Лесная пихта',
    'Forest fir',
    WORLD_TREE.species,
    crownFor(WORLD_TREE).id,
    WORLD_TREE.color,
    null,
    null,
  ),
]
export const mutationFor = (key) => mutations.find((entry) => entry.key === key)

function currentForm(genome) {
  if (!genome) return mutationFor('forest')
  return mutations.find(({ genome: candidate }) =>
    Object.keys(candidate).every((k) => (genome[k] ?? null) === candidate[k]),
  )
}

function choices(round, genome) {
  const keys = []
  const current = currentForm(genome)
  const start = ((round - 1) * 3) % mutations.length
  for (let i = 0; keys.length < 3; i++) {
    const candidate = mutations[(start + i) % mutations.length]
    if (candidate !== current) keys.push(candidate.key)
  }
  return keys
}

// A quiet square has no ticking collection deadline. The first donor
// freezes the required number of distinct players and starts the clock.
export function labView(world, now = Date.now()) {
  const { lab, online = 0, genome } = world
  if (lab && (lab.phase !== 'done' || lab.nextAt > now)) return lab
  const round = (lab?.round ?? 0) + 1
  const options = choices(round, genome)
  return {
    round,
    revision: lab?.revision ?? 0,
    phase: 'collect',
    goal: labGoal(online),
    donated: 0,
    options,
    votes: Object.fromEntries([...options, 'keep'].map((key) => [key, 0])),
    endsAt: 0,
    nextAt: 0,
  }
}

export function settleLab(lab, settledAt = lab.endsAt, genome) {
  const ranking = Object.entries(lab.votes).sort((a, b) => b[1] - a[1])
  const total = ranking.reduce((sum, [, n]) => sum + n, 0)
  const [first, second] = ranking
  const outcome =
    lab.phase === 'collect'
      ? 'expired'
      : total < lab.goal
        ? 'short'
        : first[1] === second[1]
          ? 'tie'
          : first[0] === 'keep'
            ? 'kept'
            : 'won'
  return {
    ...lab,
    revision: lab.revision + 1,
    phase: 'done',
    outcome,
    winner: outcome === 'won' || outcome === 'kept' ? first[0] : null,
    // A viewer opening the stream between the verdict and the impact
    // needs just the prior preset, never a second copy of the tree.
    ...(outcome === 'won' && {
      previous: currentForm(genome)?.key,
      revealAt: Math.trunc(settledAt) + REVEAL_LEAD_MS,
    }),
    nextAt: lab.endsAt + REST_MS,
  }
}
