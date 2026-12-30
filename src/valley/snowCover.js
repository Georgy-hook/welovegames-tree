import { createSnowPack } from './snowPack.js'
import { releasePowder } from './snowBurst.js'

const fields = new WeakMap()
const seconds = () => performance.now() / 1000

function snowField(game) {
  if (fields.has(game)) return fields.get(game)
  const pack = createSnowPack(game.dataset.weather, seconds())
  const listeners = new Set()
  const bursts = new Set()
  const view = game.querySelector(':scope > .view')
  let timer,
    bound = false
  const clearBursts = () => {
    for (const remove of bursts) remove()
  }
  function visit() {
    clearBursts()
    pack.visit(view?.dataset.view ?? '')
  }
  visit()

  // Update sleeping renderers only when their material actually changes.
  // Time is integrated across tab suspension and every weather transition.
  function publish() {
    clearTimeout(timer)
    if (document.hidden || game.hasAttribute('data-arcade')) {
      clearBursts()
      return
    }
    for (const render of listeners) render(pack.level)
    if (bound && !pack.settled) timer = setTimeout(tick, 640)
  }
  function tick() {
    pack.advance(seconds(), game.dataset.weather)
    publish()
  }
  function bind() {
    bound = true
    game.snowCover = { level: pack.level }
    const changes = new MutationObserver((events) => {
      if (events.some(({ target }) => target === view)) visit()
      tick()
    })
    changes.observe(game, { attributeFilter: ['data-weather', 'data-arcade'] })
    if (view) changes.observe(view, { attributeFilter: ['data-view'] })
    document.addEventListener('visibilitychange', tick)
    tick()
    return () => {
      bound = false
      changes.disconnect()
      document.removeEventListener('visibilitychange', tick)
      clearTimeout(timer)
      clearBursts()
      delete game.snowCover
    }
  }

  const field = {
    bind,
    watch(render) {
      listeners.add(render)
      render(pack.level)
      return () => listeners.delete(render)
    },
    shake(node, key, point) {
      const now = seconds()
      pack.advance(now, game.dataset.weather)
      const amount = pack.shake(key, point?.y, point?.x)
      if (!amount) return false
      publish()
      return amount > 0.045 && releasePowder(game, bursts, node, key, amount, point)
    },
  }
  fields.set(game, field)
  return field
}

export const bindSnowCover = (game) => snowField(game).bind()
export function watchSnowCover(node, render) {
  const game = node?.closest?.('.game')
  return game ? snowField(game).watch(render) : () => {}
}
export function shedSnow(node, key, point) {
  const game = node?.closest?.('.game')
  return game ? snowField(game).shake(node, key, point) : false
}
