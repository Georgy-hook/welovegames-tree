import React, { useEffect, useRef, useLayoutEffect } from 'react'
import { webglOptions } from './webglOptions.js'
import { motionAllowed } from './motion'
import { fallingSnow } from './snowfall.js'
import { bindShade, footprint } from './tree/shadeField.js'
import './tree/field-light.css'
import { hud } from './session'

import { snowFill } from './valley/snowFill.js'
import { bindSnow } from './valley/snowContact.js'
import { bindSnowCover } from './valley/snowCover.js'
import './valley/snowCover.css'
import './valley/valley.css'

export function Scenery({ scene }) {
  const sky = useRef(null)
  const shadow = useRef(null)
  const state = useRef(scene)
  const refresh = useRef(null)
  useLayoutEffect(() => bindShade(shadow.current), [])
  useLayoutEffect(() => bindSnow(sky.current.closest('.game')), [])
  useLayoutEffect(() => bindSnowCover(sky.current.closest('.game')), [])
  useLayoutEffect(() => {
    state.current = scene
    snowFill(sky.current.closest('.game')).change(scene.weather)
    refresh.current?.()
  }, [scene])
  useEffect(() => {
    // This small backup also supplies a texture to the account banners.
    window.wlgVillage?.(scene.day)
  }, [scene.day])
  useEffect(() => {
    let controller
    let retry
    let attempts = 0
    const node = sky.current
    async function boot() {
      clearTimeout(retry)
      controller?.abort()
      const current = (controller = new AbortController())
      const { signal } = current
      try {
        // A browser can expose the API but decline hardware contexts.
        // Leave the fallback in place without downloading the 3D engine.
        if (!node.getContext('webgl2', webglOptions)) return
        const { makeValley } = await import('./valley/world.js')
        if (signal.aborted) return
        const update = await makeValley(node, signal, () => state.current)
        if (signal.aborted) return
        refresh.current = update
        window.removeEventListener('online', boot)
      } catch (error) {
        if (signal.aborted) return
        current.abort()
        console.warn('Winter valley unavailable', error)
        if (++attempts < 2 && navigator.onLine) retry = setTimeout(boot, 4000)
        window.addEventListener('online', boot, { once: true })
      }
    }
    boot()
    return () => {
      clearTimeout(retry)
      controller?.abort()
      refresh.current = null
      window.removeEventListener('online', boot)
    }
  }, [])
  return (
    <div className="village" aria-hidden="true">
      <canvas ref={sky} className="valley" />
      <div className="field-rays" />
      <canvas className="fir-shadow" width={footprint.width} height={footprint.height} ref={shadow} />
    </div>
  )
}

export const Snowfall = React.memo(function Snowfall({ intensity, paused, blizzard, near = false }) {
  const layer = useRef(null)
  const weather = useRef(null)
  useEffect(() => {
    weather.current = fallingSnow(layer.current, { blizzard, near })
    return () => weather.current?.stop()
  }, [blizzard, near])
  useEffect(() => {
    weather.current?.update(intensity)
  }, [intensity, paused, blizzard, near])
  return (
    <div
      ref={layer}
      className={near ? 'near-snow' : 'falling-snow'}
      data-still={paused || undefined}
      aria-hidden="true"
    />
  )
})

function center(node, y = 0.5) {
  const r = node?.getBoundingClientRect()
  if (!r?.width || !r.height) return null
  return { x: r.x + r.width / 2, y: r.y + r.height * y }
}

// A single reward can replace the previous flight. The game never waits for it.
function transfer(host, name, from, to, count, lottery = false) {
  if (!host || !from || !to || !motionAllowed() || !host.animate) return
  host.replaceChildren()
  const leaf = name === 'leaf'
  const width = leaf ? 44 : 28
  const distance = Math.hypot(to.x - from.x, to.y - from.y)
  if (distance < 22) return
  const duration = leaf ? 385 : lottery ? 830 : Math.min(540, 320 + distance * 0.32)
  for (let i = 0; i < count; i++) {
    const token = new Image(width, width)
    token.src = hud(name)
    token.alt = ''
    token.draggable = false
    host.append(token)
    // Sample a ballistic path using the current source and destination on screen.
    const rise = leaf ? Math.min(64, distance * 0.34) : Math.min(50, distance * 0.16) + i * 4
    const frames = []
    for (let j = 0; j <= 24; j++) {
      const progress = j / 24
      const lift = 4 * progress * (1 - progress)
      const x = from.x + (to.x - from.x) * progress - width / 2 + (leaf ? -32 : (i - 1) * 21) * lift
      const y = from.y + (to.y - from.y) * progress - width / 2 - rise * lift
      const spin = leaf
        ? 'rotateZ(' + (-26 + progress * 60) + 'deg)'
        : 'rotateY(' + progress * 540 + 'deg)'
      const size = (leaf ? 0.58 : 0.62) + lift * 0.63
      frames.push({
        transform:
          'translate3d(' + x + 'px,' + y + 'px,0) perspective(220px) ' + spin + ' scale(' + size + ')',
        opacity: Math.min(1, progress * 8, (1 - progress) * 5),
      })
    }
    const anim = token.animate(frames, { duration, delay: i * (lottery ? 115 : 58), fill: 'both' })
    const release = () => token.remove()
    anim.finished.then(release, release)
  }
}

export function useFestivities(balance, reduced, holdCoinFlight) {
  const flights = useRef(null)
  const last = useRef(null)
  const previous = useRef(balance)
  function capture(event) {
    if (reduced) return
    const button = event.target.closest('button')
    if (button && button.closest('.shade') && !button.closest('.wg-games')) {
      last.current = {
        point: center(button.querySelector('.coins img') || button),
        at: performance.now(),
      }
    }
  }
  // Hand the actual ornament from the open reward to the preview at its
  // chosen branch. A gesture cancels the effect before the player moves it.
  function pickUp() {
    if (!motionAllowed()) return
    const game = flights.current?.parentElement
    const reward = game?.querySelector('.shade .reward > :is(img,.bauble)')
    const from = center(reward)
    if (!from || from.y < 0 || from.y > innerHeight) return
    requestAnimationFrame(() => {
      const preview = game.querySelector('.view .hanging.preview')
      if (!preview?.animate || !motionAllowed()) return
      const to = center(preview)
      if (!to) return
      const dx = from.x - to.x,
        dy = from.y - to.y
      const flight = preview.animate(
        [
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(2.2)' },
          {
            transform: 'translate(' + dx * 0.46 + 'px,' + (dy * 0.46 - 30) + 'px) scale(1.48)',
            offset: 0.42,
          },
          { transform: 'translate(0,3px) scale(.96)', offset: 0.83 },
          { transform: 'none' },
        ],
        { duration: 365, easing: 'ease-out' },
      )
      const stop = () => flight.cancel()
      const clear = () => {
        document.removeEventListener('keydown', stop, true)
        document.removeEventListener('pointerdown', stop, true)
      }
      document.addEventListener('keydown', stop, true)
      document.addEventListener('pointerdown', stop, true)
      flight.finished.then(clear, clear)
    })
  }
  function feed() {
    const parent = flights.current?.parentElement
    if (!parent || !motionAllowed()) return
    transfer(
      flights.current,
      'leaf',
      center(parent.querySelector('.actions .emerald img')),
      center(parent.querySelector('.view'), 0.8),
      1,
    )
  }
  useLayoutEffect(() => {
    const prior = previous.current
    const host = flights.current
    if (reduced) host?.replaceChildren()
    // The server can pay before the board finishes animating. Hold only the
    // animation, then measure its origin on the newly mounted result panel.
    if (holdCoinFlight && prior != null && balance > prior) return
    previous.current = balance
    if (!host || prior == null || balance == null || balance === prior || reduced || !motionAllowed())
      return
    const game = host.parentElement
    const purse = game.querySelector('.purse .coins img')
    const wallet = game.querySelector('.collection > .spread .coins img, .studio-balance .coins img')
    const shop = wallet?.closest('.dialog')
    const pos = center(wallet)
    const visible = pos && shop && shop.contains(document.elementFromPoint(pos.x, pos.y))
    const target = visible ? wallet : purse
    const action = last.current
    last.current = null
    const earn = balance > prior
    const gameResult = game.querySelector('.modal-games .wg-center')
    const prize = earn ? game.querySelector('.draw-scene[data-reveal] .draw-object') : null
    const press = action && performance.now() - action.at < 2200 ? action.point : null
    const other =
      center(
        gameResult?.querySelector(
          ':is([data-game="memory"], [data-game="lights"], [data-game="match"]) .wg-payout .wg-gold img',
        ),
      ) ||
      center(gameResult) ||
      center(prize) ||
      press ||
      center(game.querySelector('.shade .dialog') || game.querySelector('.view'), 0.56)
    const coin = center(target)
    transfer(
      host,
      'coin',
      earn ? other : coin,
      earn ? coin : other,
      Math.min(3, Math.abs(balance - prior)),
      !!prize,
    )
    target?.animate?.(
      [
        { transform: 'scale(1)' },
        { transform: 'scale(1.34) rotate(-17deg)' },
        { transform: 'scale(1)' },
      ],
      { duration: 300, delay: prize ? 740 : earn ? 360 : 0, easing: 'ease-out' },
    )
  }, [balance, reduced, holdCoinFlight])
  useEffect(() => {
    function clear() {
      flights.current?.replaceChildren()
    }
    window.addEventListener('resize', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      window.removeEventListener('resize', clear)
      document.removeEventListener('visibilitychange', clear)
    }
  }, [])
  return { flights, capture, feed, pickUp }
}
