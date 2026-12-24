// Only confirmed changes earn feedback. Input acknowledgements and recovery
// packets often carry the previous score, pickup or target a second time.
export function arcadeCues(prev, g, play, contactDelay = 0) {
  if (prev && (prev.id !== g.id || prev.kind !== g.kind || prev.result)) return
  if (g.result) {
    if (g.result === 'win') play('win')
    else if (g.result === 'draw') play('bonus', { rate: 0.9 })
    else if (['timeout', 'loss', 'crash'].includes(g.result)) play('lose')
    return
  }
  if (!prev || g.turn < prev.turn) return

  switch (g.kind) {
    case 'memory': {
      if (g.hint != null && prev.hint == null) return play('bonus', { volume: 0.75 })
      if (g.first != null && prev.first == null) return play('card')
      if (g.turn <= prev.turn || (!g.blocked && g.pairs <= prev.pairs)) return
      // The hint has already turned its card face up. On a regular reveal
      // let the paper flip lead into the bounce of the pair or the miss.
      const flip = prev.hint == null
      if (flip) play('card', { rate: 1.08, volume: 0.8 })
      if (g.blocked) play('miss', { volume: 0.65 }, 150)
      else play('pair', { rate: g.hintReady && !prev.hintReady ? 1.12 : 1 }, flip ? 90 : 0)
      break
    }
    case 'snow':
      if (g.mine > prev.mine) {
        play('hit')
        if (g.hintRow != null) play('bonus', { volume: 0.8 }, 140)
      } else if ((g.missed && !prev.missed) || (g.missedCell >= 0 && prev.missedCell < 0)) play('miss')
      else if (g.theirs > prev.theirs) play('hit', { rate: 0.85, volume: 0.58 })
      break
    case 'snake':
      if (g.tick <= prev.tick) return
      // A steering request may be queued or rejected. A turn and a pickup
      // can share a step, but only the pickup waits for the cell centre.
      if (g.tick === prev.tick + 1 && Math.abs(g.dir - prev.dir) % 2 === 1) play('turn', { volume: 0.8 })
      if (g.saved || g.picked) play('bonus', {}, contactDelay)
      else if (g.count > prev.count) play('eat', { rate: prev.value === 5 ? 1.12 : 1 }, contactDelay)
      break
    case 'match':
      if (g.turn > prev.turn) play(g.allBonus || g.multiplier === 2 ? 'combo' : 'pop')
      break
    case 'catch': {
      if (g.wave <= prev.wave) return
      const pan = ((g.landed ?? 2) - 2) * 0.18
      if (g.event === 'gift') play('catch', { pan, rate: 1 + ((g.streak || 1) % 4) * 0.035 })
      else if (g.event === 'bonus' || g.event === 'shield') play('bonus', { pan })
      else if (g.event === 'snow') play('hit', { pan, rate: 0.85 })
      else if (g.event === 'miss') play('miss', { pan, volume: 0.55 })
      break
    }
    case 'lights':
      if (g.turn <= prev.turn) return
      if (g.action === 'clear') play('combo')
      else if (g.action === 'hint') play('bonus', { volume: 0.7 })
      else if (g.action === 'restore') play('switch', { rate: 0.86 })
      else if (g.action === 'tap') {
        play(g.closer ? 'light' : 'switch')
        if (g.charged) play('bonus', { volume: 0.75 }, 90)
      }
  }
}
