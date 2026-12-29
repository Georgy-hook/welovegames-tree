import { targetTheme } from '../../shared/duel.mjs'
import { rulesFor } from '../../shared/arcade.mjs'
import { col, size } from '../../shared/snake.mjs'
import { motionAllowed } from '../motion.js'

// Reserve the target's voice first. Keep the snow impact underneath it,
// or at full level if that particular sample isn't ready at confirmation.
export function playDuelHit(
  play,
  topic,
  cell,
  {
    rival = false,
    volume = rival ? 0.58 : 1,
    signal,
    received = performance.now(),
    end = Infinity,
  } = {},
) {
  if (!play || signal?.aborted) return
  const at = received + (motionAllowed() ? 90 : 0)
  if (at > end) return
  const pan = Number.isInteger(cell) ? ((cell % 3) - 1) * 0.25 : 0
  const options = { signal, pan, cue: { at, deadline: end } }
  const layered = topic && play('duel-' + topic, { ...options, volume })
  play('hit', {
    ...options,
    rate: rival ? 0.85 : 1,
    volume: volume * (layered ? 0.36 : 1),
    incidental: !!layered,
  })
}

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
    case 'snow': {
      const mine = g.mine === prev.mine + 1
      const theirs = g.theirs === prev.theirs + 1
      if (mine !== theirs) {
        // A resync may skip a target. Never announce a different tile's
        // theme for an old point or for a replacement opponent's snapshot.
        if (
          g.hitCell != null &&
          (g.turn !== prev.turn ||
            g.target >= 0 ||
            g.hitCell < 0 ||
            g.hitCell !== prev.target ||
            g.hit !== mine)
        )
          return
        playDuelHit(play, g.hitCell != null && targetTheme(g.turn), g.hitCell, {
          rival: theirs,
          received: g.received,
          end: g.finishing ? Infinity : g.end,
        })
        if (mine && g.hintRow != null) play('bonus', { volume: 0.65 }, 350)
      } else if ((g.missed && !prev.missed) || (g.missedCell >= 0 && prev.missedCell < 0)) play('miss')
      break
    }
    case 'snake': {
      if (g.silent || g.tick <= prev.tick) return
      const bonus = g.saved ? 'save' : g.picked
      const bite = g.grew && g.count > prev.count
      // A steering request may be queued or rejected. A turn and a pickup
      // can share a step, but only the pickup waits for the cell centre.
      if (g.tick === prev.tick + 1 && Math.abs(g.dir - prev.dir) % 2 === 1)
        play('turn', { volume: bonus || bite ? 0.34 : 0.8 })
      if (!bonus && !bite) return
      const flavor = bonus || (g.count % 3 === 0 ? 'gold' : 'eat')
      const pan = g.body ? (col(g.body[0]) / (size - 1) - 0.5) * 0.48 : 0
      const cue = { at: g.received + contactDelay, deadline: g.finishing ? Infinity : g.end }
      play(bonus ? 'bonus' : 'eat', { flavor, pan, cue }, contactDelay)
      break
    }
    case 'match':
      if (g.turn > prev.turn) play(g.allBonus || g.multiplier === 2 ? 'combo' : 'pop')
      break
    case 'catch': {
      if (g.wave <= prev.wave) return
      // When the socket drains a backlog, a newer wave may already have
      // closed. Its packet carries the total, so don't replay old pickups.
      const next = g.rows?.[0]
      if (next && g.received >= g.end - rulesFor('catch', g.medal).seconds * 1000 + next.at) return
      const pan = ((g.landed ?? 2) - 2) * 0.18
      const cue = { at: g.received, deadline: g.end }
      if (g.event === 'gift' || g.event === 'bonus') {
        // The fourth catch is an accent on the same voice, even when the
        // wallet is full or the shield picked up a neighbouring gift.
        const bonus = g.event === 'bonus'
        const rate = bonus ? (g.flavor ? 1.1 : 1) : 1 + (((g.streak || 1) - 1) % 4) * 0.024
        play(bonus ? 'bonus' : 'catch', { pan, cue, rate, flavor: g.flavor })
      } else if (g.event === 'shield') play('bonus', { pan, cue })
      else if (g.event === 'snow') play('hit', { pan, cue, rate: 0.85 })
      else if (g.event === 'miss') play('miss', { pan, cue, volume: 0.55 })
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
