import { plantedBounds } from '../tree/bounds.js'
import { webglOptions } from '../webglOptions.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createSnowSeat, revealSnowArt } from '../snowSeat'
import { pulseMs } from './tracks'
import './gramophone.css'

// The panorama scales with background-size: cover. Use the same lamppost
// and snowline as the visiting actors, independently of the chat width.
function onSnow(game, rail, tree) {
  const { width, height } = game.getBoundingClientRect()
  const portrait = width * 3 <= height * 2
  const scale = Math.max(width / (portrait ? 628 : 1672), height / 941)
  const lamp = width / 2 - 397 * scale
  const lampEdge = lamp + 33 * scale
  const controls = rail.getBoundingClientRect()
  const horizontal = controls.width > width * 0.45
  const bank = horizontal ? 0 : controls.right
  const branches = (width - plantedBounds(tree).width * 0.71) / 2
  let size = Math.min(163, height * 0.155, width * 0.17)
  let x, depth
  if (horizontal) {
    // Short, nearly square windows still use the phone toolbar but
    // expose the lamppost on the wide panorama. Clear its whole base.
    x = Math.max(size * 0.68, Math.min(width * 0.141, branches - size * 0.39))
    if (!portrait) x = Math.max(x, lampEdge + size * 0.46)
    depth = portrait ? 70 : 85
  } else if (lamp - bank >= size + 42 * scale) {
    x = bank + 0.58 * (lamp - bank)
    depth = 151
    // On ultrawide displays the bottom controls bring the snow line
    // back to the steps. Slide into the gap between the steps and lamp.
    const shortfall = Math.max(0, depth * scale - (height / 2 - 64))
    const gap = lamp - 78 * scale
    x += Math.min(1, shortfall / (30 * scale)) * Math.max(0, gap - x)
  } else {
    const start = Math.max(bank + 5, lampEdge)
    size = Math.min(size, Math.max(46, branches - start))
    x = Math.max(start + size * 0.46, (start + branches) / 2)
    depth = 83
  }
  const y = Math.min(height - 64, height / 2 + depth * scale)
  return { x, y, size: Math.max(45, size), mapWidth: width, mapHeight: height }
}

// Projected foot centres and soles as fractions of the square. The
// orthographic GLB view exposes the left side of the cabinet, while the
// front-facing illustration has wider feet and 3% padding on all sides.
const supports = {
  model: [
    ['phonograph', 0.508, 0.901, 0.717],
    ['foot', 0.24, 0.822, 0.078, 0],
    ['foot', 0.708, 0.786, 0.078, 0],
    ['foot', 0.303, 0.954, 0.13, 2],
    ['foot', 0.771, 0.918, 0.13, 2],
  ],
  art: [
    ['phonograph', 0.51, 0.957, 0.752],
    ['foot', 0.228, 0.967, 0.113, 2],
    ['foot', 0.792, 0.966, 0.113, 2],
  ],
}

function useGround(ref, ready) {
  useLayoutEffect(() => {
    const ground = ref.current
    const spot = ground.closest('.gramophone-place')
    const game = spot.closest('.game')
    const rail = game.querySelector('.rail')
    const tree = game.querySelector('.plant')
    if (!rail || !tree) return
    const seats = (ready ? supports.model : supports.art).map(([key, x, y, width, order]) => ({
      seat: createSnowSeat(ground, key),
      x,
      y,
      width,
      order,
    }))
    const place = () => {
      const { x, y, size, mapWidth, mapHeight } = onSnow(game, rail, tree)
      const left = x - size / 2
      const top = y - size * 0.931
      spot.style.width = size + 'px'
      spot.style.left = left + 'px'
      spot.style.top = top + 'px'
      for (const support of seats) {
        const px = size * support.x
        const py = size * support.y
        support.seat.update({
          x: px,
          y: py,
          width: size * support.width,
          order: support.order,
          // The hollow mask has transparent margins. Keep a visible crest
          // in front of the brass even at the 45px minimum instrument size.
          depth: support.order === 2 ? Math.max(2, size * (ready ? 0.03 : 0.04)) : undefined,
          mapX: left + px,
          mapY: top + py,
          mapWidth,
          mapHeight,
        })
      }
    }
    const observer = new ResizeObserver(place)
    for (const el of [game, rail, tree]) observer.observe(el)
    place()
    return () => {
      observer.disconnect()
      for (const { seat } of seats) seat.remove()
    }
  }, [ref, ready])
}

// First paint uses the illustrated instrument. Keep it as a working control on
// devices without WebGL, during model loading and after a lost graphics context.
function Instrument({ playing, day, reduced, audioRef, song }) {
  const surface = useRef(null)
  const display = useRef(null)
  const renderer = useRef(null)
  // Keep the colour sequence through pauses, retries and track changes.
  // Change only the note that has just launched, while it is transparent.
  const hue = useRef(0)
  function tint(event) {
    if (event.animationName !== 'horn-phrase') return
    const note = event.target
    note.style.setProperty('--note-hue', hue.current + 'deg')
    hue.current = (hue.current + 137) % 360
  }
  const [ready, setReady] = useState(false)
  const ground = useRef(null)
  useGround(ground, ready)
  const [visible, setVisible] = useState(true)
  const settings = useRef(null)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(display.current)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    settings.current = { playing: playing && visible, day, reduced: reduced || !visible, audioRef, song }
    renderer.current?.update(settings.current)
  }, [playing, day, reduced, visible, audioRef, song])
  useEffect(() => {
    let live = true
    // Reuse the tiny context opened by the bootstrap. On a constrained
    // connection this is the first time we need to create the surface.
    const warm = window.wlgSurface
    delete window.wlgSurface
    if (warm) clearTimeout(warm.timeout)
    const canvas = warm?.canvas || document.createElement('canvas')
    surface.current.append(canvas)
    let gl = warm?.context
    const recover = warm?.recover || ((event) => event.preventDefault())
    if (!warm) canvas.addEventListener('webglcontextlost', recover)
    const load = async () => {
      try {
        if (!window.WebGL2RenderingContext) return
        gl ??= canvas.getContext('webgl2', webglOptions)
        if (!gl) return
        if (gl.isContextLost()) {
          canvas.addEventListener('webglcontextrestored', load, { once: true })
          return
        }
        const { mountPlayer } = await import('./recordPlayer')
        if (!live) return
        if (gl.isContextLost()) {
          canvas.addEventListener('webglcontextrestored', load, { once: true })
          return
        }
        renderer.current = mountPlayer(canvas, {
          onHorn({ x, y }) {
            display.current.style.setProperty('--mouth-x', x + '%')
            display.current.style.setProperty('--mouth-y', y + '%')
          },
          onReady: () => setReady(true),
          onFail() {
            // A lost context switches both the feet and the horn back to
            // the front-facing illustration until WebGL recovers.
            display.current.style.removeProperty('--mouth-x')
            display.current.style.removeProperty('--mouth-y')
            setReady(false)
          },
        })
        renderer.current.update(settings.current)
      } catch {
        if (live) setReady(false)
      }
    }
    const timer =
      'requestIdleCallback' in window
        ? window.requestIdleCallback(load, { timeout: 1500 })
        : setTimeout(load, 160)
    return () => {
      live = false
      if ('requestIdleCallback' in window) window.cancelIdleCallback(timer)
      else clearTimeout(timer)
      canvas.removeEventListener('webglcontextlost', recover)
      canvas.removeEventListener('webglcontextrestored', load)
      canvas.remove()
      renderer.current?.dispose()
      if (!renderer.current && gl && !gl.isContextLost())
        gl.getExtension('WEBGL_lose_context')?.loseContext()
      renderer.current = null
    }
  }, [])

  return (
    <div className="gramophone-body" ref={display} data-render={ready ? '3d' : 'art'} aria-hidden="true">
      <div className="gramophone-snow" ref={ground} />
      <img className="gramophone-art" alt="" src="/music/art/gramophone.webp" onLoad={revealSnowArt} />
      <div ref={surface} style={{ display: 'contents' }} />
      {!reduced && (
        <div
          className="gramophone-sounds"
          key={playing ? 'notes' : 'sleep'}
          onAnimationStart={tint}
          onAnimationIteration={tint}
        >
          {(playing ? ['note', 'pair', 'note'] : ['sleep', 'sleep', 'sleep']).map((id, i) => (
            <img key={i} alt="" src={'/music/art/' + id + '.webp'} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function Gramophone({ player, t, day, reduced }) {
  const { on, loading, toggle, track } = player
  const playing = on && !loading
  const label = on
    ? t('Граммофон · Пауза', 'Gramophone · Pause')
    : t('Граммофон · Слушать джаз', 'Gramophone · Play jazz')
  return (
    <div
      className="gramophone-place"
      data-mode={playing ? 'playing' : loading ? 'loading' : 'sleeping'}
      style={track ? { '--jazz-pulse': pulseMs(track) + 'ms' } : undefined}
    >
      <Instrument
        playing={playing}
        day={day}
        reduced={reduced}
        audioRef={player.audioRef}
        song={track?.id}
      />
      <button
        type="button"
        className="gramophone"
        title={label}
        aria-label={label}
        aria-pressed={on}
        aria-busy={loading}
        aria-description={track && !player.error ? t(track.ru, track.en) : undefined}
        onClick={toggle}
      />
    </div>
  )
}
