import React, { useLayoutEffect, useRef, useState } from 'react'
import { SkipForward, X } from 'lucide-react'
import { motionAllowed } from '../motion.js'
import { scenes } from './catalog.js'
import { program, screening } from './program.js'
import './parade.css'

export default function Parade({ mode, blocked, request, t }) {
  const host = useRef(null)
  const commands = useRef(null)
  const consumed = useRef(null)
  const deck = useRef(null)
  const stage = useRef(null)
  const [index, setIndex] = useState(-1)

  useLayoutEffect(() => {
    const canvas = host.current.firstElementChild
    // The canvas survives 2D acts and playlist gaps. Even if the very
    // first model was skipped before the renderer installed its listeners,
    // the browser must still be allowed to restore this context.
    const recover = (event) => event.preventDefault()
    canvas.addEventListener('webglcontextlost', recover)
    return () => {
      canvas.removeEventListener('webglcontextlost', recover)
      stage.current?.releaseCanvas(canvas)
    }
  }, [])

  useLayoutEffect(() => {
    const manual = request && request !== consumed.current ? request.id : null
    consumed.current = request
    setIndex(-1)
    if (blocked || (!manual && mode === 'off')) return
    const layer = host.current
    const view = layer.parentElement.querySelector(':scope > .view')
    const player = screening({
      picker: (deck.current ??= program()),
      mode,
      ready: () => !view.matches('[data-detail],[data-placing],[inert]') && motionAllowed(),
      showIndex: setIndex,
      prepare: (scene, signal) => stage.current?.prepareScene(scene, signal, layer, view),
      async render(scene, side, signal, prepared) {
        const requestedAt = performance.now()
        stage.current ??= await import('./stage.js')
        if (!signal.aborted)
          await stage.current.runScene(layer, view, scene, side, signal, prepared, requestedAt)
      },
    })
    function key(e) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target.closest?.('input,textarea,select,[contenteditable],[role="slider"]')
      )
        return
      if (e.key === 'Escape' && player.active) player.stop()
      if (e.key === 'ArrowRight') player.next()
    }
    function restore(event) {
      if (event.persisted) player.stop()
    }
    commands.current = player
    const camera = new MutationObserver(player.stop)
    camera.observe(view, {
      attributes: true,
      attributeFilter: ['data-detail', 'data-view', 'data-placing', 'inert'],
    })
    camera.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] })
    document.addEventListener('visibilitychange', player.stop)
    window.addEventListener('pagehide', player.cancel)
    window.addEventListener('pageshow', restore)
    window.addEventListener('keydown', key)
    player.start(manual)
    return () => {
      player.cancel()
      commands.current = null
      camera.disconnect()
      document.removeEventListener('visibilitychange', player.stop)
      window.removeEventListener('pagehide', player.cancel)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('keydown', key)
    }
  }, [blocked, mode, request])

  return (
    <>
      <div className="parade" ref={host} aria-hidden="true">
        <canvas />
        <div className="parade-cast" />
      </div>
      {index >= 0 && !blocked && (
        <div
          className="parade-remote glass"
          role="group"
          aria-label={t('Зимние сценки', 'Winter scenes')}
        >
          <span aria-live="polite">
            <b>
              {index + 1}/{scenes.length}
            </b>
            <span>{t(scenes[index].ru, scenes[index].en)}</span>
          </span>
          <button
            data-next-scene=""
            onClick={() => commands.current?.next()}
            title={t('Следующая сценка', 'Next scene')}
            aria-label={t('Следующая сценка', 'Next scene')}
          >
            <SkipForward size={17} />
          </button>
          <button
            data-stop-scenes=""
            onClick={() => commands.current?.stop()}
            title={t('Закончить просмотр', 'Stop watching')}
            aria-label={t('Закончить просмотр', 'Stop watching')}
          >
            <X size={18} />
          </button>
        </div>
      )}
    </>
  )
}
