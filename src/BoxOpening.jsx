import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ChevronsRight } from 'lucide-react'
import { rarityName } from './collection'
import { motionAllowed } from './motion'
import './box-opening.css'

const light = { common: '#a5faff', rare: '#58adff', epic: '#df8bff', legendary: '#ffc34c' }

// Each prize already belongs to the player. The animation never sends an action.
// Use the actual size of the dialog, including long names and landscape layouts.
function aim(root) {
  const toy = root.querySelector('.reward > :is(img, .bauble)')
  if (!toy) return
  const dx = (root.clientWidth - toy.offsetWidth) / 2 - toy.offsetLeft
  const dy = (root.clientHeight - toy.offsetHeight) / 2 - toy.offsetTop
  root.style.setProperty('--from-x', dx + 'px')
  root.style.setProperty('--from-y', dy + 'px')
}

function OpeningStage({ cover, glow, finish, t }) {
  const canvas = useRef(null)
  useLayoutEffect(() => {
    const surface = canvas.current
    const host = surface.closest('.prize-body')
    const controller = new AbortController()
    const { signal } = controller
    let frame, model, started
    function release() {
      model?.dispose()
      model = null
    }
    function play(rig) {
      if (signal.aborted || started) {
        rig?.dispose()
        return
      }
      clearTimeout(deadline)
      if (!motionAllowed()) {
        rig?.dispose()
        finish()
        return
      }
      model = rig
      aim(host)
      host.dataset.playing = rig ? 'model' : 'sprite'
      started = performance.now()
      frame = requestAnimationFrame(tick)
    }
    function tick(now) {
      const ms = Math.max(0, now - started)
      if (ms >= 1760 || !motionAllowed()) return finish()
      if (ms >= 1520) release()
      if (model) {
        try {
          model.render(ms)
        } catch {
          // A lost context must not reset the clock or restart the launch.
          release()
          host.dataset.playing = 'sprite'
        }
      }
      frame = requestAnimationFrame(tick)
    }

    // The box and the tree share the downloaded Blender model. A slow load
    // must not hold up the reveal, even on a phone without WebGL.
    const deadline = setTimeout(() => {
      play(null)
      controller.abort()
    }, 255)
    if (!window.WebGL2RenderingContext || navigator.connection?.saveData) play(null)
    else
      import('./tree/prizeBox')
        .then(({ preparePrizeBox }) => {
          if (!signal.aborted && !started) return preparePrizeBox(surface, cover, glow, signal)
        })
        .then(play, () => play(null))

    const observer = new ResizeObserver(() => aim(host))
    observer.observe(host)
    observer.observe(host.querySelector('.reward'))
    const hide = () => {
      if (document.hidden) finish()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      controller.abort()
      document.removeEventListener('visibilitychange', hide)
      observer.disconnect()
      clearTimeout(deadline)
      cancelAnimationFrame(frame)
      release()
      delete host.dataset.playing
    }
  }, [cover, glow, finish])
  return (
    <>
      <div className="unwrap" aria-hidden="true">
        <div className="prize-stage">
          <div className="prize-rig">
            <span className="parcel-shadow" />
            <span className="parcel-light" />
            <canvas ref={canvas} />
            <span className="parcel-still">
              <i />
              <i />
            </span>
            <span className="parcel-beam" />
            <span className="parcel-flash" />
          </div>
        </div>
        <span className="prize-burst">
          {Array.from({ length: 14 }, (_, i) => (
            <i
              key={i}
              style={{
                '--angle': (360 * i) / 14 - 9 + 'deg',
                '--delay': (i % 3) * 28 + 'ms',
                backgroundImage:
                  i % 2 ? 'url(/hud/flakes/' + (i % 6) + '.webp)' : 'url(/tree/star.webp)',
              }}
            />
          ))}
        </span>
      </div>
      <button type="button" className="prize-skip" onClick={finish}>
        <span>
          {t('Пропустить', 'Skip')}
          <ChevronsRight size={17} aria-hidden="true" />
        </span>
      </button>
    </>
  )
}

export function BoxOpening({ cover, entry, t, reduced, reward, children }) {
  const root = useRef(null)
  const [opening, setOpening] = useState(() => !reduced && motionAllowed())
  const glow = light[entry.rarity] || light.common
  const finish = useCallback(() => {
    const host = root.current
    if (host?.querySelector('.prize-skip') === document.activeElement) {
      host.closest('.dialog')?.focus({ preventScroll: true })
    }
    setOpening(false)
  }, [])
  useLayoutEffect(() => {
    if (!opening) return
    if (reduced) return finish()
    const dialog = root.current.closest('.dialog')
    function skip(event) {
      if (event.target !== dialog || event.repeat || !['Enter', ' '].includes(event.key)) return
      event.preventDefault()
      finish()
    }
    dialog.addEventListener('keydown', skip)
    return () => dialog.removeEventListener('keydown', skip)
  }, [opening, reduced, finish])

  return (
    <div
      ref={root}
      className="stack prize-body"
      data-surprise={cover}
      data-opening={opening || undefined}
      style={{ '--glow': glow }}
    >
      {reward}
      <div className="prize-actions" inert={opening}>
        {children}
      </div>
      {opening && <OpeningStage {...{ cover, glow, finish, t }} />}
      <span className="sr-only" role="status">
        {!opening && entry.name + ' · ' + rarityName(entry, t)}
      </span>
    </div>
  )
}
