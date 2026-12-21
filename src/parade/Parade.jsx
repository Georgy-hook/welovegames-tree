import React, { useEffect, useRef, useState } from 'react'
import { SkipForward, X } from 'lucide-react'
import { motionAllowed } from '../motion.js'
import { scenes } from './catalog.js'
import { delay, program } from './program.js'
import './parade.css'

export default function Parade({ mode, blocked, request, t }) {
  const host = useRef(null)
  const commands = useRef(null)
  const consumed = useRef(null)
  const deck = useRef(null)
  const first = useRef(true)
  const [index, setIndex] = useState(-1)

  useEffect(() => {
    const manual = request && request !== consumed.current ? request.id : null
    consumed.current = request
    setIndex(-1)
    if (blocked || (!manual && mode === 'off')) return
    const layer = host.current
    const view = layer.parentElement.querySelector(':scope > .view')
    const picker = (deck.current ??= program())
    let timer,
      controller,
      cursor = -1
    const ready = () => !view.hasAttribute('data-detail') && motionAllowed()

    function cancel() {
      clearTimeout(timer)
      controller?.abort()
      controller = null
    }
    function auto() {
      cancel()
      cursor = -1
      setIndex(-1)
      const wait = delay(mode, first.current)
      if (wait !== null && ready()) timer = setTimeout(() => play(), wait)
    }
    function next(now = true) {
      cancel()
      if (++cursor >= scenes.length || !ready()) return auto()
      setIndex(cursor)
      timer = setTimeout(() => play(scenes[cursor].id), now ? 0 : 550)
    }
    async function play(id) {
      if (!ready()) return auto()
      first.current = false
      controller = new AbortController()
      const { signal } = controller
      const { scene, side } = picker.next(id)
      try {
        const { runScene } = await import('./stage.js')
        if (!signal.aborted) await runScene(layer, view, scene, side, signal)
      } catch (error) {
        if (!signal.aborted) console.warn('Winter scene skipped', scene.id, error)
      }
      if (!signal.aborted) {
        if (cursor >= 0) next(false)
        else auto()
      }
    }
    function key(e) {
      if (e.defaultPrevented || e.target.closest?.('input,textarea,[contenteditable]')) return
      if (e.key === 'Escape' && (cursor >= 0 || controller)) auto()
      if (cursor >= 0 && e.key === 'ArrowRight' && !e.repeat) next()
    }
    commands.current = { next, stop: auto }
    if (manual === 'playlist') next()
    else if (manual) play(manual)
    else auto()

    const camera = new MutationObserver(auto)
    camera.observe(view, { attributes: true, attributeFilter: ['data-detail', 'data-view'] })
    document.addEventListener('visibilitychange', auto)
    window.addEventListener('keydown', key)
    return () => {
      cancel()
      commands.current = null
      camera.disconnect()
      document.removeEventListener('visibilitychange', auto)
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
