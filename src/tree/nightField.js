import { useLayoutEffect } from 'react'
import { motionAllowed } from '../motion.js'
import {
  clearingSources,
  incidentLight,
  lightHex,
  porchSources,
  pulseLight,
  treeSources,
} from '../nightLight.js'

// Keep the bulbs attached to their own branches. When a new whorl opens,
// even newly mounted bulbs join the current phase of their side.
export function bindBulbs(fir) {
  const game = fir.closest('.game')
  if (!game) return
  const bulbs = fir.querySelectorAll('.winter-bulb[data-glow]')
  const animations = []
  function stop() {
    for (const animation of animations) animation.cancel()
    animations.length = 0
    for (const bulb of bulbs) bulb.style.removeProperty('opacity')
  }
  function run() {
    stop()
    for (const bulb of bulbs) {
      const strength = Number(bulb.style.getPropertyValue('--exposure')) || 1
      const animation = pulseLight(bulb, Number(bulb.dataset.glow), strength * 0.45, strength)
      if (animation) animations.push(animation)
    }
  }
  run()
  game.addEventListener('light-motion', run)
  return () => {
    game.removeEventListener('light-motion', run)
    stop()
  }
}

function spill(parent, className) {
  const element = document.createElement('span')
  element.className = className
  parent.append(element)
  return element
}

function mount(plant) {
  const game = plant.closest('.game')
  const village = game.querySelector(':scope > .village')
  const shadow = village.querySelector('.fir-shadow')
  const pool = spill(village, 'fir-pool')
  const patches = [0, 1, 2].map((channel) => {
    const spot = spill(pool, 'snow-spill')
    spot.dataset.glow = channel
    return spot
  })
  // The brass lantern is painted into the wide panorama, even where the
  // frame clips its top. Keep its extra warmth at the painted glass/feet.
  const post = spill(village, 'porch-light')
  const ground = spill(post, 'snow-spill')
  ground.style.setProperty('--light-color', '#ffab53')
  const star = plant.querySelector('.star-spill')
  let ceiling,
    strands,
    map,
    fixed,
    lamps = clearingSources(game.clearingLights)
  let moving
  function notify() {
    game.dispatchEvent(new Event('night-lights'))
  }
  function project() {
    const camera = game.fieldCamera
    if (!camera) return
    const { mapWidth: w, mapHeight: h, treeLeft, treeWidth, treeTop } = camera
    const resized = map?.mapWidth !== w || map.mapHeight !== h
    if (resized) {
      fixed = porchSources(camera)
      post.hidden = w * 3 <= h * 2
      if (!post.hidden) {
        const { x, y, height } = fixed[0]
        Object.assign(post.style, {
          left: x + 'px',
          top: y + 'px',
          width: height + 'px',
          height: height + 'px',
        })
      }
    }
    // Camera translation and zoom are inherited from the village. Never
    // relayout the pools on pinch, mousewheel, dragging or toy rotation.
    if (!resized && map.treeWidth === treeWidth && map.treeLeft === treeLeft && map.treeTop === treeTop)
      return
    map = camera
    Object.assign(pool.style, {
      left: treeLeft + treeWidth / 2 + 'px',
      top: treeTop + treeWidth * 1.2 + 'px',
      width: treeWidth + 'px',
      height: treeWidth * 0.45 + 'px',
    })
    if (strands) notify()
  }
  function sample(x, y, height, now) {
    if (!map || !strands) return
    const growth = shadow?.growth
    let scale = 1
    if (growth?.motion) {
      const progress = growth.motion.effect?.getComputedTiming().progress ?? 1
      scale += (growth.from - 1) * (1 - progress)
    }
    return incidentLight(
      map,
      strands,
      game.valleySources ?? fixed,
      lamps,
      x,
      y,
      height,
      moving ? now : undefined,
      scale,
    )
  }
  function motion() {
    moving = motionAllowed()
    for (const pulse of ceiling ?? []) pulse?.cancel()
    ceiling = [
      pulseLight(patches[0], 0, 0.31, 0.72),
      pulseLight(patches[1], 1, 0.31, 0.72),
      pulseLight(patches[2], 2, 0.13, 0.29),
      pulseLight(star, 2, 0.42, 0.83),
    ]
    game.dispatchEvent(new Event('light-motion'))
    notify()
  }
  function arcade() {
    const paused = game.hasAttribute('data-arcade')
    for (const effect of game.getAnimations({ subtree: true })) {
      if (!effect.id.startsWith('night-light-')) continue
      if (paused) effect.pause()
      else {
        effect.play()
        effect.startTime = 0
      }
    }
  }
  function lanterns() {
    lamps = clearingSources(game.clearingLights)
    notify()
  }
  function update(model, palette, top) {
    strands = treeSources(model, palette, top)
    pool.dataset.palette = palette
    pool.dataset.top = top
    for (const [i, source] of strands.entries()) {
      const spot = patches[i]
      spot.style.setProperty('--light-color', lightHex(source.color))
      spot.style.left = 50 + source.x * 1.25 + '%'
      spot.style.top = 50 + (source.y - 96) / 0.36 + '%'
      spot.style.width = source.radius * 2.5 + '%'
    }
    if (star) star.style.setProperty('--light-color', lightHex(strands[2].color))
    if (!ceiling) motion()
    else notify()
  }
  const observer = new MutationObserver((records) => {
    if (records.some((entry) => entry.attributeName === 'data-motion')) motion()
    if (records.some((entry) => entry.attributeName === 'data-arcade')) arcade()
  })
  observer.observe(document.documentElement, { attributeFilter: ['data-motion'] })
  observer.observe(game, { attributeFilter: ['data-arcade'] })
  game.nightLight = sample
  game.addEventListener('field-camera', project)
  game.addEventListener('clearing-lights', lanterns)
  game.addEventListener('valley-sources', notify)
  document.addEventListener('visibilitychange', motion)
  project()
  return {
    update,
    dispose() {
      observer.disconnect()
      game.removeEventListener('field-camera', project)
      game.removeEventListener('clearing-lights', lanterns)
      game.removeEventListener('valley-sources', notify)
      document.removeEventListener('visibilitychange', motion)
      if (game.nightLight === sample) delete game.nightLight
      for (const pulse of ceiling ?? []) pulse?.cancel()
      if (star) star.style.removeProperty('opacity')
      pool.remove()
      post.remove()
      notify()
    },
  }
}

export function useNightField(ref, model, day, palette = 'honey', top) {
  useLayoutEffect(() => {
    if (day) return
    const plant = ref.current
    const field = mount(plant)
    plant.lighting = field
    return () => {
      delete plant.lighting
      field.dispose()
    }
  }, [ref, day, model.treeKey])
  useLayoutEffect(() => {
    ref.current.lighting?.update(model, palette, top)
  }, [ref, day, model, palette, top])
}
