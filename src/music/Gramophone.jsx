import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { pulseMs } from './tracks'
import './gramophone.css'

// The panorama scales with background-size: cover. Use the same lamppost
// and snowline as the visiting actors, independently of the chat width.
function onSnow(game, rail, tree) {
  const { width, height } = game.getBoundingClientRect()
  const portrait = width * 3 <= height * 2
  const scale = Math.max(width / (portrait ? 628 : 1672), height / 941)
  const lamp = width / 2 - 397 * scale
  const controls = rail.getBoundingClientRect()
  const horizontal = controls.width > width * 0.45
  const bank = horizontal ? 0 : controls.right
  const branches = (width - tree.getBoundingClientRect().width * 0.71) / 2
  let size = Math.min(163, height * 0.155, width * 0.17)
  let x, depth
  if (horizontal) {
    // Tall phones have a narrow, fence-free path on either side.
    x = Math.max(size * 0.68, Math.min(width * 0.141, branches - size * 0.39))
    depth = portrait ? 70 : 85
  } else if (lamp - bank >= size + 42 * scale) {
    x = bank + 0.58 * (lamp - bank)
    depth = 151
  } else {
    const start = Math.max(bank + 5, lamp + 26 * scale)
    size = Math.min(size, Math.max(46, branches - start))
    x = Math.max(start + size * 0.46, (start + branches) / 2)
    depth = 83
  }
  const y = Math.min(height - 64, height / 2 + depth * scale)
  return { x, y, size: Math.max(45, size) }
}

function useGround(ref) {
  useLayoutEffect(() => {
    const spot = ref.current
    const game = spot.closest('.game')
    const rail = game.querySelector('.rail')
    const tree = game.querySelector('.plant')
    if (!rail || !tree) return
    const place = () => {
      const { x, y, size } = onSnow(game, rail, tree)
      spot.style.width = size + 'px'
      spot.style.left = x - size / 2 + 'px'
      spot.style.top = y - size * 0.931 + 'px'
    }
    const observer = new ResizeObserver(place)
    for (const el of [game, rail, tree]) observer.observe(el)
    place()
    return () => observer.disconnect()
  }, [ref])
}

// First paint uses the illustrated instrument. Keep it as a working control on
// devices without WebGL, during model loading and after a lost graphics context.
function Instrument({ playing, day, reduced }) {
  const canvas = useRef(null)
  const display = useRef(null)
  const renderer = useRef(null)
  const [ready, setReady] = useState(false)
  const [visible, setVisible] = useState(true)
  const settings = useRef(null)
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(display.current)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    settings.current = { playing: playing && visible, day, reduced: reduced || !visible }
    renderer.current?.update(settings.current)
  }, [playing, day, reduced, visible])
  useEffect(() => {
    let live = true
    const load = async () => {
      try {
        const { mountPlayer } = await import('./recordPlayer')
        if (!live) return
        renderer.current = mountPlayer(canvas.current, {
          onHorn({ x, y }) {
            display.current.style.setProperty('--mouth-x', x + '%')
            display.current.style.setProperty('--mouth-y', y + '%')
          },
          onReady: () => setReady(true),
          onFail: () => setReady(false),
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
      renderer.current?.dispose()
      renderer.current = null
    }
  }, [])

  return (
    <div className="gramophone-body" ref={display} data-render={ready ? '3d' : 'art'} aria-hidden="true">
      <img className="gramophone-art" alt="" src="/music/art/gramophone.webp" />
      <canvas ref={canvas} />
      {!reduced && (
        <div className="gramophone-sounds" key={playing ? 'notes' : 'sleep'}>
          {(playing ? ['note', 'pair', 'note'] : ['sleep', 'sleep', 'sleep']).map((id, i) => (
            <img key={i} alt="" src={'/music/art/' + id + '.webp'} />
          ))}
        </div>
      )}
    </div>
  )
}

export default function Gramophone({ player, t, day, reduced }) {
  const spot = useRef(null)
  useGround(spot)
  const { on, loading, toggle, track } = player
  const playing = on && !loading
  const label = on
    ? t('Граммофон · Пауза', 'Gramophone · Pause')
    : t('Граммофон · Слушать джаз', 'Gramophone · Play jazz')
  return (
    <div
      className="gramophone-place"
      ref={spot}
      data-mode={playing ? 'playing' : loading ? 'loading' : 'sleeping'}
      style={track ? { '--jazz-pulse': pulseMs(track) + 'ms' } : undefined}
    >
      <Instrument playing={playing} day={day} reduced={reduced} />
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
