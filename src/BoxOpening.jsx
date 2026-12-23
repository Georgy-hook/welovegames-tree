import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { ChevronsRight } from 'lucide-react'
import { rarityName } from './collection'
import { motionAllowed } from './motion'
import { PrizeBurst } from './PrizeBurst'
import { readyDisplayedImage, readyImage } from './readyImages'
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

function OpeningStage({ cover, glow, tier, sounds, finish, t }) {
  const canvas = useRef(null)
  useLayoutEffect(() => {
    const surface = canvas.current
    const host = surface.closest('.prize-body')
    const loading = new AbortController()
    const rigLoader = new AbortController()
    const { signal } = loading
    const sprite = cover === 'gift' ? 'Cube-0' : 'Cube-4'
    let spriteReady = false
    const still = readyImage('/tree/presents/' + sprite + '.webp', signal).then(
      () => {
        spriteReady = true
        return true
      },
      () => false,
    )
    const prize = Promise.all(
      Array.from(host.querySelectorAll('.reward img'), (image) => readyDisplayedImage(image, signal)),
    ).then(Boolean, () => false)
    let frame, model, started, chosen
    function release() {
      model?.dispose()
      model = null
    }
    function showResult() {
      if (signal.aborted) return
      loading.abort()
      rigLoader.abort()
      sounds.play(tier, performance.now(), true)
      finish(true)
    }
    async function play(rig) {
      if (signal.aborted || chosen) {
        rig?.dispose()
        return
      }
      chosen = true
      model = rig
      clearTimeout(deadline)
      if (!rig) rigLoader.abort()
      // Start the soundtrack and both animation clocks together. The server
      // has paid out already, so an unavailable image can never trap the prize.
      if (!(await prize) || (!rig && !(await still))) return showResult()
      if (signal.aborted) return
      clearTimeout(limit)
      if (!motionAllowed()) {
        finish()
        return
      }
      aim(host)
      host.dataset.playing = rig ? 'model' : 'sprite'
      started = performance.now()
      sounds.play(tier, started)
      frame = requestAnimationFrame(tick)
    }
    function tick(now) {
      const ms = Math.max(0, now - started)
      if (!motionAllowed()) return finish()
      if (ms >= 1760) return finish(true)
      if (ms >= 1520) release()
      if (model) {
        try {
          model.render(ms)
        } catch {
          // A lost context must not reset the clock or restart the launch.
          release()
          if (!spriteReady) return finish()
          host.dataset.playing = 'sprite'
        }
      }
      frame = requestAnimationFrame(tick)
    }

    const limit = setTimeout(showResult, 10000)
    const deadline = setTimeout(() => play(null), 255)
    if (!window.WebGL2RenderingContext || navigator.connection?.saveData) play(null)
    else
      import('./tree/prizeBox')
        .then(({ preparePrizeBox }) => {
          if (!rigLoader.signal.aborted) return preparePrizeBox(surface, cover, glow, rigLoader.signal)
        })
        .then(play, () => play(null))

    const observer = new ResizeObserver(() => aim(host))
    observer.observe(host)
    observer.observe(host.querySelector('.reward'))
    return () => {
      loading.abort()
      rigLoader.abort()
      observer.disconnect()
      clearTimeout(limit)
      clearTimeout(deadline)
      cancelAnimationFrame(frame)
      release()
      delete host.dataset.playing
    }
  }, [cover, glow, tier, sounds, finish])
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
        <PrizeBurst tier={tier} />
      </div>
      <span className="prize-loading" role="status">
        {t('Готовим подарок…', 'Getting your gift ready…')}
      </span>
      <button type="button" className="prize-skip" onClick={() => finish()}>
        <span>
          {t('Пропустить', 'Skip')}
          <ChevronsRight size={17} aria-hidden="true" />
        </span>
      </button>
    </>
  )
}

export function BoxOpening({ cover, entry, sounds, t, reduced, reward, children }) {
  const root = useRef(null)
  const [instant] = useState(() => reduced || !motionAllowed())
  const [opening, setOpening] = useState(!instant)
  const glow = light[entry.rarity] || light.common
  const finish = useCallback(
    (natural = false) => {
      if (!natural) sounds.stop()
      const host = root.current
      if (host?.querySelector('.prize-skip') === document.activeElement) {
        host.closest('.dialog')?.focus({ preventScroll: true })
      }
      setOpening(false)
    },
    [sounds],
  )
  // The last notes ring out past the end of the animation. Their lifetime
  // belongs to the prize dialog, including its 120 ms closing transition.
  useLayoutEffect(() => {
    const dialog = root.current.closest('.dialog')
    if (instant) sounds.play(entry.rarity, performance.now(), true)
    const hide = () => {
      if (document.hidden) finish()
    }
    const close = () => finish()
    dialog.addEventListener('cancel', close)
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', close)
    return () => {
      dialog.removeEventListener('cancel', close)
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', close)
      sounds.stop()
    }
  }, [sounds, instant, entry.rarity, finish])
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
      data-rarity={entry.rarity}
      data-opening={opening || undefined}
      style={{ '--glow': glow }}
    >
      {reward}
      <div className="prize-actions" inert={opening}>
        {children}
      </div>
      {opening && <OpeningStage tier={entry.rarity} {...{ cover, glow, sounds, finish, t }} />}
      <span className="sr-only" role="status">
        {!opening && entry.name + ' · ' + rarityName(entry, t)}
      </span>
    </div>
  )
}
