import { matchConnection } from '../../shared/match-input.mjs'

const sounds = ['pop', 'burst', 'shower']
const durations = [370, 485, 595]
export const matchSamples = [...sounds, 'fall', 'miss'].map((name) => 'match-' + name)

// The old board owns the airborne pieces. The new one already contains
// their replacements and the bonus to apply to the *next* move.
export function matchFeedback(prev, g, fallbackCell) {
  if (!prev || prev.id !== g.id || prev.result || g.silent || g.turn !== prev.turn + 1) return
  const win = g.result === 'win'
  if (g.result && !win && g.result !== 'loss') return
  const cell = g.picked ?? fallbackCell
  const group = prev.choices.find((cells) => cells.includes(cell))
  if (!group || g.gain !== group.length * g.multiplier || g.score !== prev.score + g.gain) return
  const size = group.length
  const tier = size >= 10 ? 3 : size >= prev.bonusSize ? 2 : 1
  return {
    group,
    cell,
    size,
    tier,
    face: prev.board[cell],
    linked: !g.result && !g.reset ? matchConnection(prev, group)?.landing : null,
    duration: durations[tier - 1],
    double: g.multiplier === 2,
    final: !!g.result,
    win,
    reset: !g.result && g.reset,
  }
}

// One attack for the whole group and one soft landing on the audio
// clock. Even a full-board clear does not need 36 separate voices.
export function playMatch(play, fx, g) {
  const { group, face, tier, size, double, final } = fx
  const at = g.received ?? performance.now()
  const column = group.reduce((sum, i) => sum + (i % 6), 0) / size
  const pan = (column - 2.5) * 0.18
  const rate = 0.96 + 0.022 * face + 0.008 * Math.min(size - 3, 10) + (double ? 0.055 : 0)
  play(double || tier > 1 ? 'combo' : 'pop', {
    scatter: sounds[tier - 1],
    pan,
    rate,
    volume: 0.86 + (tier - 1) * 0.08,
    cue: { at, deadline: final ? Infinity : g.end },
  })
  if (!final && at + 192 < g.end) {
    play('knock', {
      scatter: 'fall',
      pan: fx.reset ? 0 : pan * 0.6,
      rate: 1.1 - tier * 0.05,
      volume: 0.6,
      incidental: true,
      cue: { at: at + 192, deadline: g.end },
    })
  }
}
