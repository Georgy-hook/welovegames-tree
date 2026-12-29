// Only compare the two public boards. A pending tap isn't a reveal, and the
// second card of a final miss is sent without the usual blocked state.
export function memoryFeedback(prev, g) {
  if (!prev || prev.id !== g.id || prev.result || prev.blocked || g.silent) return
  const streak = g.streak ?? 0
  if (g.turn === prev.turn) {
    const hint = g.hint != null && prev.hint == null && g.first === prev.first
    const card = hint ? g.hint : g.first
    if (card == null || (!hint && prev.first != null)) return
    return {
      first: null,
      card,
      hint,
      flip: true,
      outcome: 'open',
      tier: 0,
      streak,
      key: g.turn + (hint ? '-hint' : '-open'),
    }
  }
  if (g.turn !== prev.turn + 1 || prev.first == null || g.first != null || !g.cards || !prev.cards)
    return
  const card = g.cards.findIndex((value, i) => value && !prev.cards[i])
  if (card < 0) return
  const matched = g.pairs === prev.pairs + 1
  return {
    first: prev.first,
    card,
    flip: prev.hint !== card,
    outcome: matched ? 'pair' : 'miss',
    tier: matched ? Math.min(4, Math.max(1, streak)) : 0,
    streak,
    key: prev.turn + '-result',
  }
}

const voices = ['miss', 'pair', 'double', 'triple', 'frost']
export const memorySamples = ['flip', ...voices].map((name) => 'memory-' + name)

// Schedule the accent on the audio clock as the second face comes into view.
// A hint can already be face up. Choosing a different card still flips it.
export function playMemory(play, fx, g) {
  const { card, first, hint, flip, tier, streak } = fx
  const at = g.received ?? performance.now()
  const deadline = g.finishing ? Infinity : g.end
  const pan = (i) => ((i % 4) - 1.5) * 0.16
  if (flip)
    play('card', {
      memory: 'flip',
      cue: { at, deadline },
      pan: pan(card),
      rate: hint ? 1.24 : first == null ? 0.98 : 1.09,
      volume: hint ? 0.78 : first == null ? 1.14 : 0.92,
    })
  if (first == null) return
  play(tier ? 'pair' : 'miss', {
    memory: voices[tier],
    cue: { at: at + (flip ? 115 : 0), deadline },
    pan: (pan(first) + pan(card)) / 2,
    rate: 1 + Math.max(0, streak - 4) * 0.046,
    volume: tier ? 1 : 0.76,
  })
}
