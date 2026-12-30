import React, { useLayoutEffect, useRef, useState } from 'react'
import { LoaderCircle, SkipForward, X } from 'lucide-react'
import { motionAllowed } from '../motion.js'
import { remoteArt } from '../tree/remoteArt.js'
import { scenes } from './catalog.js'
import { program, screening } from './program.js'
import './parade.css'

// The growth button precedes the remote. Mirror only its mount lifetime,
// so loading progress and track changes never update the game container.
function markRemote(remote) {
  const game = remote.parentElement
  game.setAttribute('data-parade-remote', '')
  return () => game.removeAttribute('data-parade-remote')
}

export default function Parade({ mode, blocked, request, setScenePreview, notify, t }) {
  const host = useRef(null)
  const commands = useRef(null)
  const consumed = useRef(null)
  const deck = useRef(null)
  const stage = useRef(null)
  const [loading, setLoading] = useState(null)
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
    setLoading(null)
    if (blocked || (!manual && mode === 'off')) return
    const layer = host.current
    const view = layer.parentElement.querySelector(':scope > .view')
    const failed = () =>
      notify?.(
        t('Не удалось показать сценку. Попробуйте ещё раз.', 'Couldn’t play the scene. Try again.'),
      )
    let previewing = false
    const player = screening({
      onTimeout: failed,
      picker: (deck.current ??= program()),
      mode,
      ready: () => !document.hidden && !view.matches('[data-placing],[inert]') && motionAllowed(),
      showIndex(value) {
        setIndex(value)
        if (value < 0 && previewing) {
          previewing = false
          setScenePreview(false)
        }
      },
      prepare: (scene, signal, interval) =>
        stage.current?.prepareScene(scene, signal, layer, view, interval),
      async render(
        scene,
        side,
        signal,
        prepared,
        { requested, keepAlive, onStage, following, count, duo },
      ) {
        const requestedAt = performance.now()
        let percent = -1
        let last = requestedAt
        let visible = false
        let delay, release
        function begin() {
          if (!requested || signal.aborted) return
          clearTimeout(delay)
          release ??= remoteArt.reserve()
          percent = -1
          delay = setTimeout(() => {
            visible = true
            setLoading(percent)
          }, 500)
        }
        function onProgress(portion) {
          const value = Math.floor(portion * 100)
          if (percent === value) return
          percent = value
          const now = performance.now()
          if (visible && !signal.aborted && (now - last >= 240 || value === 100)) {
            last = now
            setLoading(value)
          }
        }
        function clear() {
          release?.()
          release = undefined
          visible = false
          clearTimeout(delay)
          if (requested) setLoading(null)
        }
        begin()
        signal.addEventListener('abort', clear, { once: true })
        try {
          const hint = requested && document.getElementById('show-stage')
          if (hint && hint.content.firstChild) document.head.append(hint.content)
          stage.current ??= await import('./stage.js')
          if (signal.aborted) return
          keepAlive()
          await stage.current.runScene(layer, view, scene, side, signal, prepared, requestedAt, {
            keepAlive,
            following,
            doorway:
              scene.id === 'keeper-hello' && (requested ? manual === scene.id : Math.random() < 0.55),
            duo,
            count,
            onReady() {
              clear()
              onStage()
            },
            onPause: begin,
            onResume: clear,
            onProgress: requested ? onProgress : undefined,
          })
        } catch (error) {
          if (requested && !signal.aborted) failed()
          throw error
        } finally {
          signal.removeEventListener('abort', clear)
          if (!signal.aborted) clear()
        }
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
      if (e.key === 'Escape' && player.active) {
        if (previewing) e.preventDefault()
        player.stop()
      }
      if (e.key === 'ArrowRight') player.next()
    }
    function restore(event) {
      if (event.persisted) player.stop()
    }
    commands.current = player
    const camera = new MutationObserver(player.stop)
    camera.observe(view, {
      attributes: true,
      attributeFilter: ['data-view', 'data-placing', 'inert'],
    })
    camera.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] })
    document.addEventListener('visibilitychange', player.stop)
    window.addEventListener('pagehide', player.cancel)
    window.addEventListener('pageshow', restore)
    window.addEventListener('keydown', key)
    player.start(manual, request?.actor)
    // Keep the guide off the clearing through playback and playlist gaps.
    // Ambient arrivals never interrupt a lesson.
    if (manual && player.active) {
      previewing = true
      setScenePreview(true)
    }
    return () => {
      player.cancel()
      if (previewing) setScenePreview(false)
      commands.current = null
      camera.disconnect()
      document.removeEventListener('visibilitychange', player.stop)
      window.removeEventListener('pagehide', player.cancel)
      window.removeEventListener('pageshow', restore)
      window.removeEventListener('keydown', key)
    }
  }, [blocked, mode, request, setScenePreview])

  const preparing = loading !== null
  const transfer = preparing && loading >= 0 && loading < 100
  return (
    <>
      <div className="parade" ref={host} aria-hidden="true">
        <canvas />
        <div className="parade-cast" />
      </div>
      {(index >= 0 || preparing) && !blocked && (
        <div
          className="parade-remote glass"
          ref={markRemote}
          data-loading={preparing || undefined}
          data-playlist={index >= 0 || undefined}
          role="group"
          aria-label={t('Зимние сценки', 'Winter scenes')}
        >
          <span aria-live="polite">
            {preparing ? (
              <>
                <LoaderCircle size={17} aria-hidden="true" />
                <span>
                  {transfer
                    ? t('Загрузка модели', 'Loading model')
                    : t('Готовим сценку…', 'Preparing scene…')}
                </span>
                {transfer && <b aria-hidden="true">{loading}%</b>}
              </>
            ) : (
              index >= 0 && (
                <>
                  <b>
                    {index + 1}/{scenes.length}
                  </b>
                  <span>{t(scenes[index].ru, scenes[index].en)}</span>
                </>
              )
            )}
          </span>
          {index >= 0 && (
            <button
              data-next-scene=""
              onClick={() => commands.current?.next()}
              title={t('Следующая сценка', 'Next scene')}
              aria-label={t('Следующая сценка', 'Next scene')}
            >
              <SkipForward size={17} />
            </button>
          )}
          <button
            data-stop-scenes=""
            onClick={() => commands.current?.stop()}
            title={
              preparing
                ? t('Отменить загрузку', 'Cancel loading')
                : t('Закончить просмотр', 'Stop watching')
            }
            aria-label={
              preparing
                ? t('Отменить загрузку', 'Cancel loading')
                : t('Закончить просмотр', 'Stop watching')
            }
          >
            <X size={18} />
          </button>
        </div>
      )}
    </>
  )
}
