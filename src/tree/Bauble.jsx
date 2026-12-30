import { memo, useCallback, useEffect, useState } from 'react'
import { printConnection, remoteArt } from './remoteArt'
import { shapes } from '../../shared/baubles.mjs'
import { isPaint, isPaintUrl, isSurface, isSurfaceUrl } from '../../shared/paint.mjs'
import { art, hud } from '../session'
import { backupImage, retryMaster } from './ornamentPictures'
import './bauble.css'

export const glass = (key) => art('baubles/' + key)
export const shapeNames = {
  classic: ['Оригинал', 'Original'],
  round: ['Рубин', 'Ruby'],
  drop: ['Капля', 'Teardrop'],
  facet: ['Изумруд', 'Emerald'],
  star: ['Звезда', 'Star'],
  heart: ['Сердце', 'Heart'],
  violet: ['Аметист', 'Amethyst'],
}

function fallback(event) {
  if (retryMaster(event)) return
  const image = event.currentTarget
  image.removeAttribute('srcset')
  const toy = art('toy1')
  if (image.getAttribute('src') !== toy) image.src = toy
}

// Don't create a filter surface over every empty glass while the
// native backup is decoding. Keep lazy images in layout so they can load.
function waitForBackup(image) {
  if (!image || image.complete) return
  const button = image.closest('.hanging')
  if (!button) return
  button.setAttribute('data-waiting-backup', '')
  function clear() {
    button.removeAttribute('data-waiting-backup')
    image.removeEventListener('load', clear)
    image.removeEventListener('error', clear)
  }
  image.addEventListener('load', clear)
  image.addEventListener('error', clear)
  return clear
}

function PaintedFace({ entry, dense }) {
  const src = entry?.image || art('toy1')
  return (
    <img
      className="bauble-face"
      draggable={false}
      alt=""
      {...(dense && backupImage(src))}
      ref={dense ? waitForBackup : undefined}
      src={src}
      onError={fallback}
    />
  )
}

// A whole shelf can mount in the same commit. Join one chunk request and
// permit another attempt if that request failed while offline.
let thumbnails
function loadThumbnails() {
  thumbnails ??= import('./surfaceThumbnail.js').catch((error) => {
    thumbnails = null
    throw error
  })
  return thumbnails
}

// User artwork must never silently turn into the catalogue's red fallback.
// Retry once the connection returns and let gift/sale controls know whether
// the actual drawing is visible. An empty editor starts with plain glass.
function DrawingFace({ entry, dense, lazy, surface, shape, onPaintError, onPaintLoad }) {
  const src = entry.image
  const [attempt, setAttempt] = useState(printConnection.attempt)
  const { revision, retry } = attempt
  // The face is keyed by its URL. Keep that request on the same path
  // when neighbouring toys cross the dense-tree threshold mid-download.
  const [queued] = useState(() => dense && isPaintUrl(src))
  useEffect(() => {
    if (!retry) return
    return printConnection.recover(revision, () => setAttempt(printConnection.attempt()))
  }, [revision, retry])
  const fail = useCallback(
    (e) => {
      setAttempt({ retry: 1, revision })
      onPaintError?.(e)
    },
    [revision, onPaintError],
  )
  const assign = useCallback(
    (node) => {
      if (!node) return
      if (node.complete && node.naturalWidth && node.getAttribute('src') === src) return
      const release = remoteArt.load(node, src, () => node.dispatchEvent(new Event('error')))
      return () => release()
    },
    [src],
  )
  const project = useCallback(
    (node) => {
      if (!node) return
      let active = true
      let stop
      function connect() {
        const { revision } = printConnection.attempt()
        loadThumbnails().then(
          ({ watchThumbnail }) => {
            if (active) stop = watchThumbnail(node, shape)
          },
          () => {
            if (active) stop = printConnection.recover(revision, connect)
          },
        )
      }
      connect()
      return () => {
        active = false
        stop?.()
      }
    },
    [shape],
  )
  if (!src) return null
  return (
    <>
      <img
        key={revision}
        className="bauble-face"
        draggable={false}
        alt=""
        decoding="async"
        loading={lazy ? 'lazy' : undefined}
        fetchPriority={queued ? 'low' : undefined}
        ref={queued ? assign : undefined}
        src={queued ? undefined : src}
        data-print-error={retry ? '' : undefined}
        onError={fail}
        onLoad={onPaintLoad}
      />
      {surface && !retry && <span className="surface-host" key={'surface-' + revision} ref={project} />}
    </>
  )
}

function TwitchFace({ entry, dense, readable }) {
  const [{ retry, revision }, setAttempt] = useState(printConnection.attempt)
  const source = entry.image
  const still = entry.staticImage || source.replace('/animated/', '/static/')
  // The GL decal will need this exact CORS response. Two simultaneous
  // image requests in different modes bypass the browser's in-flight cache.
  // Animated faces stay native. A CDN without CORS gets a plain image retry.
  const projected = !source.includes('/animated/')
  const nativeRetry = !projected && readable && retry === 2
  const cors = projected ? !retry : readable && !nativeRetry
  const url = retry && !projected && !nativeRetry ? still : source
  useEffect(() => {
    if (!retry) return
    return printConnection.recover(revision, () => setAttempt(printConnection.attempt()))
  }, [retry, revision])
  const fail = useCallback(() => {
    if (!printConnection.current(revision)) {
      setAttempt(printConnection.attempt())
      return
    }
    const next = !retry && (projected || still !== source) ? 1 : nativeRetry ? 3 : 2
    setAttempt({ retry: next, revision })
  }, [retry, revision, projected, still, source, nativeRetry])
  const assign = useCallback(
    (node) => {
      if (!node) return
      const button = node.closest('.hanging')
      // Even an empty perspective/filter layer participates in compositing.
      // Wait until pixels exist. Never hide the glass or the real hit target.
      const reveal = () => button?.removeAttribute('data-waiting-print')
      button?.setAttribute('data-waiting-print', '')
      node.addEventListener('load', reveal, { once: true })
      node.addEventListener('error', reveal, { once: true })
      const leave = remoteArt.load(node, url, fail)
      return () => {
        node.removeEventListener('load', reveal)
        node.removeEventListener('error', reveal)
        reveal()
        leave()
      }
    },
    [url, fail],
  )
  if (retry >= 2 && !nativeRetry)
    return (
      <img
        alt=""
        className="bauble-face"
        draggable={false}
        data-emote-unavailable=""
        src={art(readable ? 'snow' : 'toy1')}
      />
    )
  return (
    <img
      className="bauble-face"
      draggable={false}
      alt=""
      key={revision + '/' + retry}
      data-animated={!projected && (!retry || nativeRetry) ? '' : undefined}
      crossOrigin={cors ? 'anonymous' : undefined}
      fetchPriority={dense ? 'low' : undefined}
      ref={dense ? assign : undefined}
      src={dense ? undefined : url}
      onError={fail}
    />
  )
}

// Position and suspension live on the button. Changes to a neighbouring
// branch shouldn't reconcile the same print and glass images again.
export const Bauble = memo(function Bauble({
  entry,
  shape = 'classic',
  size,
  dense,
  lazy,
  onPaintError,
  onPaintLoad,
  readable,
}) {
  const style = shapes.includes(shape) ? shape : 'classic'
  const framed = style !== 'classic'
  const twitch = entry?.key?.startsWith('twitch_')
  const surface = entry?.surface || isSurface(entry?.key) || isSurfaceUrl(entry?.image)
  const painted = surface || entry?.painted || isPaint(entry?.key)
  const Face = painted ? DrawingFace : twitch && /^https?:/.test(entry.image) ? TwitchFace : PaintedFace
  const ring = !framed && (painted || (twitch && entry.image !== art('toy1')))
  // Gingerbread, candy cane and penguin have no eyelet in their artwork.
  const bare = !framed && ['toy4', 'toy6', 'toy7'].includes(entry?.key)
  return (
    <span
      aria-hidden="true"
      data-painted={painted || undefined}
      data-emote={readable && twitch ? '' : undefined}
      data-surface={surface || undefined}
      className={'bauble bauble-' + style + (bare ? ' bauble-bare' : ring ? ' bauble-emote' : '')}
      style={size ? { width: size, height: size } : undefined}
    >
      {framed && (
        <img
          className="bauble-glass"
          draggable={false}
          alt=""
          loading={lazy ? 'lazy' : undefined}
          {...(dense && backupImage(glass(style)))}
          src={glass(style)}
        />
      )}
      <Face
        key={entry?.image}
        entry={entry}
        dense={dense}
        shape={style}
        readable={readable}
        surface={surface}
        lazy={lazy}
        onPaintError={onPaintError}
        onPaintLoad={onPaintLoad}
      />
      {ring && <img className="bauble-ring" alt="" draggable={false} src={hud('hanger')} />}
    </span>
  )
})
