// Slots in scripts/ticket_audio.py. Length is in output seconds, including
// the fade. Keep the tail inside the slot even when transposing upwards.
function note(offset, rate, length, volume) {
  return { offset, rate, length, volume }
}

const steps = [note(1.25, 0.84, 0.14, 0.28), note(1.75, 0.84, 0.16, 0.27), note(2.25, 0.84, 0.18, 0.25)]
const bonus = note(2.75, 0.94, 0.33, 0.31)
const hint = note(4.5, 0.89, 0.21, 0.23)
const soft = note(8, 0.84, 0.13, 0.22)
const clear = note(2.75, 1, 0.49, 0.33)
const win = note(4.5, 1, 1.45, 0.38)
const draw = note(2.75, 0.84, 0.81, 0.29)
const loss = note(8, 0.94, 0.85, 0.31)

function step(n) {
  return steps[(n - 1) % steps.length]
}

// Compare authoritative snapshots. Input acknowledgements, countdowns and
// re-sent boards need no feedback, even if they still carry the last event.
export function arcadeCue(prev, g) {
  if (g.result) {
    if (g.result === 'win') return win
    if (g.result === 'draw') return draw
    if (['timeout', 'loss', 'crash'].includes(g.result)) return loss
    return
  }
  if (!prev || prev.id !== g.id || prev.kind !== g.kind || prev.result) return
  switch (g.kind) {
    case 'memory':
      if (g.pairs > prev.pairs) return g.hintReady && !prev.hintReady ? bonus : step(g.streak || g.pairs)
      if (g.hint != null && prev.hint == null) return hint
      break
    case 'snow':
      if (g.mine > prev.mine) return g.hintRow != null ? bonus : step(g.streak || g.mine)
      if (g.missed && !prev.missed) return soft
      break
    case 'snake':
      if (g.tick <= prev.tick) return
      if (g.saved) return hint
      if (g.picked || (g.grew && prev.value === 5)) return bonus
      if (g.count > prev.count) return step(g.count)
      break
    case 'match':
      if (g.turn > prev.turn) return g.allBonus || g.multiplier === 2 ? bonus : step(g.turn)
      break
    case 'catch':
      if (g.wave <= prev.wave) return
      if (g.event === 'gift') return step(g.streak || g.wave)
      if (g.event === 'bonus' || g.event === 'shield') return bonus
      if (g.event === 'snow') return soft
      break
    case 'lights':
      if (g.turn <= prev.turn) return
      if (g.action === 'clear') return clear
      if (g.action === 'hint' || g.action === 'restore') return hint
      if (g.action === 'tap' && g.closer) return g.charged ? bonus : step(g.streak || g.level)
  }
}
