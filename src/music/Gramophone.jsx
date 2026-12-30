import { reach } from '../tree/attachments.js'
import { webglOptions } from '../webglOptions.js'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createSnowSeat, revealSnowArt, snowPatch } from '../snowSeat'
import { airPath } from '../valley/air.js'
import { snowContact } from '../valley/snowContact.js'
import { shedSnow, watchSnowCover } from '../valley/snowCover.js'
import '../valley/brass-snow.css'
import { pulseMs } from './tracks'
import './gramophone.css'

// Keep the invisible button out of the enlarged tree's grab area. The
// instrument itself stays behind the boughs, even while placing a toy.
function behindTree(plant, x, y, side) {
  if (!plant?.height || y + side / 2 < plant.top || y - side / 2 > plant.top + plant.height) return false
  const row = Math.min(0.87, (y + side / 2 - plant.top) / plant.height)
  const radius = plant.width * (reach(row) + 0.06)
  return Math.abs(x - plant.left - plant.width / 2) < radius + 0.5 * side
}

// Projected foot centres and soles as fractions of the square. The
// orthographic GLB view exposes the left side of the cabinet, while the
// front-facing illustration has wider feet and 3% padding on all sides.
const supports = {
  model: [
    ['phonograph', 0.508, 0.901, 0.777],
    ['foot', 0.24, 0.822, 0.078, 0],
    ['foot', 0.708, 0.786, 0.078, 0],
    ['foot', 0.303, 0.965, 0.116, 2],
    ['foot', 0.771, 0.929, 0.116, 2],
  ],
  art: [
    ['phonograph', 0.51, 0.905, 0.821],
    ['foot', 0.228, 0.964, 0.17, 2],
    ['foot', 0.792, 0.964, 0.17, 2],
  ],
}

function useGround(ref, ready) {
  useLayoutEffect(() => {
    const ground = ref.current
    const spot = ground.closest('.gramophone-place')
    const game = spot.closest('.game')
    const view = game.querySelector(':scope > .view')
    const button = spot.querySelector('.gramophone')
    if (!view || !button) return
    const snow = snowContact(game, 'cabinet')
    const bank = snowPatch(ground, 'snow-print gramophone-bank', 'cabinet')
    const seats = (ready ? supports.model : supports.art).map(([key, x, y, width, order]) => ({
      seat: createSnowSeat(ground, key),
      x,
      y,
      width,
      order,
    }))
    let base, pendingArt
    // Keep the 3D snow clear until the fallback has actually decoded. A
    // context loss can expose the illustration again after the model loads.
    const art = spot.querySelector('.gramophone-art')
    if (!ready && !art.hasAttribute('data-snow-ready')) {
      pendingArt = new MutationObserver(() => {
        pendingArt.disconnect()
        pendingArt = null
        if (base) place(base)
      })
      pendingArt.observe(art, { attributeFilter: ['data-snow-ready'] })
    }
    const place = (horn) => {
      base = horn
      const { x, y, size, mapWidth, mapHeight } = base
      const left = x - size / 2
      const top = y - size / 2
      spot.style.width = size + 'px'
      spot.style.setProperty('--brass-side', size + 'px')
      spot.style.left = left + 'px'
      spot.style.top = top + 'px'
      spot.style.setProperty('--map-cx', x + 'px')
      spot.style.setProperty('--map-cy', y + 'px')
      // The bank is behind the plinth. Only the two front crests can
      // cover the soles, otherwise a straight seam cuts through the brass.
      const bankX = size * (ready ? 0.537 : 0.51)
      const bankY = size * (ready ? 0.923 : 0.911)
      spot.style.setProperty('--air-path', airPath(top + bankY, mapHeight))
      bank.place(
        bankX,
        bankY,
        size * (ready ? 0.738 : 0.838),
        size * 0.173,
        1,
        0,
        left + bankX,
        top + bankY,
        mapWidth,
        mapHeight,
      )
      const contacts = []
      for (const support of seats) {
        const px = size * support.x
        const front = support.order === 2
        const width = size * support.width
        // The front feet sink below the undisturbed surface. Move the
        // contact up the brass, preserving the horn pivot and hit area.
        const py = size * (support.y - (front || (ready && support.order === 0) ? 0.018 : 0))
        const depth = front ? Math.max(1.4, size * 0.03) : size * 0.014
        const mapX = left + px
        const mapY = top + py
        support.seat.update({
          x: px,
          y: py,
          width,
          order: support.order,
          depth,
          packed: front,
          profile: { edge: 0.05 },
          mapX,
          mapY,
          mapWidth,
          mapHeight,
        })
        // The broad contact shade reaches beyond the plinth. Compress
        // only the snow underneath it, leaving the feet distinct.
        const plinth = support.order == null
        contacts.push({
          x: mapX,
          y: mapY,
          width: plinth ? width * 0.56 : width,
          depth,
          across: plinth ? 0.28 : 0.5,
        })
      }
      if (!pendingArt) snow.update(contacts)
    }
    // Both layers pivot about the same centre. Keep the snow patches in
    // unzoomed panorama coordinates: they already inherit the body's scale.
    const project = (camera) => {
      if (!camera) return
      const { x, y, scale, plant, detail, horn } = camera
      if (
        !base ||
        base.x !== horn.x ||
        base.y !== horn.y ||
        base.size !== horn.size ||
        base.mapWidth !== horn.mapWidth ||
        base.mapHeight !== horn.mapHeight
      )
        place(horn)
      const cx = x + scale * base.x
      const cy = y + scale * base.y
      const disabled =
        view.hasAttribute('data-placing') ||
        game.hasAttribute('data-threading') ||
        cx < 0 ||
        cx > base.mapWidth ||
        cy < 0 ||
        cy > base.mapHeight ||
        (detail && behindTree(plant, cx, cy, base.size * scale))
      if (disabled && document.activeElement === button) view.focus({ preventScroll: true })
      if (button.disabled !== !!disabled) button.disabled = !!disabled
    }
    const move = (event) => project(event.detail)
    game.addEventListener('field-camera', move)
    project(game.fieldCamera)
    return () => {
      game.removeEventListener('field-camera', move)
      pendingArt?.disconnect()
      snow.dispose()
      bank.el.remove()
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
  const cover = useRef(0)
  useLayoutEffect(() => {
    const body = display.current
    return watchSnowCover(body, (level) => {
      const next = level('gramophone')
      if (next === cover.current) return
      cover.current = next
      body.style.setProperty('--fresh', next)
      if (settings.current?.visible) renderer.current?.cover(next)
    })
  }, [])
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(display.current)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    settings.current = {
      playing: playing && visible,
      day,
      reduced: reduced || !visible,
      audioRef,
      song,
      visible,
    }
    renderer.current?.update(settings.current)
    if (visible) renderer.current?.cover(cover.current)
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
        renderer.current.cover(cover.current)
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
      {!ready && <span className="gramophone-shadow" />}
      <div className="gramophone-snow" ref={ground} />
      <img className="gramophone-art" alt="" src="/music/art/gramophone.webp" onLoad={revealSnowArt} />
      {!ready && <span className="brass-frost" />}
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
        onClick={(event) => {
          const cabinet = event.currentTarget.parentElement.querySelector('.gramophone-body')
          shedSnow(cabinet, 'gramophone')
          toggle()
        }}
      />
    </div>
  )
}
