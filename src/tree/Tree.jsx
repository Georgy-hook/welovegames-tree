import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { preload } from 'react-dom'
import pine from './pine.webp'
import { growth, sameTree } from './growth'
import { Wrapped } from './Presents'
import { snowAmount, snowExposure } from './needles'
import './tree.css'

// Queue the renderer ahead of the many icon requests in the first React commit.
// The actual context and the fallback are still owned by the mounted tree.
const loadRenderer = () => import('./view')
if (
  globalThis.WebGL2RenderingContext &&
  globalThis.wlgSurface !== null &&
  !globalThis.navigator?.connection?.saveData &&
  !globalThis.document?.prerendering
) {
  loadRenderer().catch(() => {})
}

const filters = { green: 86, blue: 142, violet: 212, orange: 322 }

export const Silhouette = React.memo(function Silhouette({ model, day, snow = 0, onPaint, gifts }) {
  // Shared previews need only the pine asset. Reserve shadow filtering for
  // the full-size fallback when WebGL is unavailable.
  const amount = snowAmount(snow)
  const snowy = amount > 0
  const boughs = useMemo(() => {
    const exposure = snowy ? snowExposure(model.branches) : null
    return model.branches
      .map((b, id) => ({ ...b, id, exposure: exposure?.[id] ?? 0 }))
      .sort((a, b) => Math.cos(a.yaw) - Math.cos(b.yaw))
  }, [model, snowy])
  return (
    <>
      <i className="winter-trunk" />
      {gifts && <Wrapped key={model.treeKey} seed={model.seed} />}
      {boughs.map(({ yaw, pitch, length, needles, origin, tint, id, exposure }) => {
        const x = Math.sin(yaw) * Math.sin(pitch),
          up = Math.cos(pitch)
        const width = (length + needles) * (pitch < 1 ? 1.1 : 0.72 + 0.19 * Math.abs(x))
        const h = (length + needles * 0.78) * Math.max(0.39, Math.hypot(x, up))
        const angle = Math.atan2(x, up)
        const depth = amount * exposure * 2
        const frost =
          depth > 0.3
            ? ` drop-shadow(${-Math.sin(angle) * depth}cqw ${-Math.cos(angle) * depth}cqw 0 ${day ? '#e1f4ff' : '#b5d5ff'})`
            : ''
        const style = {
          position: 'absolute',
          bottom: origin + (pitch > 1 ? 1.6 : 0) + '%',
          left: 50 - width * 0.625 + '%',
          width: width * 1.25 + '%',
          height: h + '%',
          transformOrigin: 'bottom center',
          transform: 'rotate(' + angle + 'rad)',
          filter:
            'hue-rotate(' +
            (filters[tint] ?? filters.green) +
            'deg) brightness(' +
            (0.64 + 0.27 * Math.cos(yaw) + (day ? 0.22 : 0)) +
            ')' +
            frost,
        }
        // Keep one real branch as a load signal. All other boughs share
        // one CSS image, even when a taller tree adds hundreds of nodes
        // while the network is stalled or the HTTP cache is disabled.
        return id === 0 && onPaint ? (
          <img key={id} onLoad={onPaint} onError={onPaint} alt="" src={pine} style={style} />
        ) : (
          <i className="winter-shoot" key={id} style={style} />
        )
      })}
    </>
  )
})

function Tree({
  tree: { seed, height, color, secondary, species },
  day,
  model: supplied,
  snow = 0.62,
  onSurface,
  decorations,
}) {
  preload(pine, { as: 'image', fetchPriority: 'high' })
  const canvas = useRef(null)
  const [delayed, setDelayed] = useState(false)
  const [fallbackReady, setFallbackReady] = useState(false)
  const [view, setView] = useState()
  const [presents, setPresents] = useState()
  const [ready, setReady] = useState(false)
  const [failedModel, setFailedModel] = useState(null)
  const model = useMemo(
    () => supplied ?? growth({ seed, height, color, secondary, species }),
    [supplied, seed, height, color, secondary, species],
  )
  // A persistent upload failure only affects this visit. A new model can
  // try 3D again, even if the previous canvas had to release its context.
  const currentModel = useRef(model)
  useLayoutEffect(() => {
    currentModel.current = model
  }, [model])
  const fallbackOnly = sameTree(failedModel, model)
  useEffect(() => {
    if (fallbackOnly) return
    let disposed = false,
      active
    const node = canvas.current
    let context
    try {
      context = node.getContext('webgl2', { alpha: true, antialias: true })
    } catch {
      // A restricted browser may throw instead of returning null.
      setView(null)
      return
    }
    if (!context) {
      setView(null)
      return
    }
    const fallbackTimer = setTimeout(() => setDelayed(true), 180)
    const lost = () => {
      if (!disposed) {
        clearTimeout(fallbackTimer)
        setFailedModel(currentModel.current)
        setPresents(undefined)
        setDelayed(true)
        setReady(false)
        setView(null)
        onSurface?.(null)
        node.removeEventListener('webglcontextlost', lost)
        active?.dispose()
        active = undefined
        disposed = true
      }
    }
    loadRenderer()
      .then(({ createView }) => {
        if (!disposed) {
          active = createView(
            node,
            context,
            lost,
            () => {
              clearTimeout(fallbackTimer)
              setFailedModel(null)
              setReady(true)
            },
            onSurface,
            setPresents,
            (failed) => {
              if (failed === currentModel.current) lost()
            },
          )
          setView(active)
        }
      })
      .catch(lost)
    node.addEventListener('webglcontextlost', lost)
    return () => {
      clearTimeout(fallbackTimer)
      disposed = true
      node.removeEventListener('webglcontextlost', lost)
      active?.dispose()
      if (!active && !node.isConnected && !context.isContextLost())
        context.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [fallbackOnly])
  // Submit the new ornaments before the owner switch draws its first frame.
  // Both layers must match the committed buttons before the browser paints.
  useLayoutEffect(() => {
    view?.decorate(decorations)
  }, [decorations, view])
  useLayoutEffect(() => {
    view?.render(model.seed ?? seed, model, day, snow)
  }, [seed, model, day, view, snow])
  const revealed = ready || (view === null && fallbackReady)
  useEffect(() => {
    // Let the garland follow the same wave, after React has mounted its bulbs.
    if (revealed) canvas.current.dispatchEvent(new CustomEvent('fir-ready', { bubbles: true }))
  }, [revealed])
  return (
    <div
      className="winter-fir"
      data-waiting={(!ready && !fallbackReady) || undefined}
      data-presents={view === null || presents === false ? 'still' : presents ? 'solid' : undefined}
      aria-hidden="true"
    >
      {view && presents === false && (
        <Wrapped key={'back:' + model.treeKey} layer="back" seed={model.seed} />
      )}
      <canvas key={fallbackOnly ? 'still' : 'gpu'} ref={canvas} hidden={view === null} />
      {view && presents === false && (
        <Wrapped key={'front:' + model.treeKey} layer="front" seed={model.seed} />
      )}
      {(view === null || (!ready && delayed)) && (
        <Silhouette
          model={model}
          day={day}
          snow={snow}
          gifts={view === null}
          onPaint={() => setFallbackReady(true)}
        />
      )}
      {(ready || delayed || view === null) &&
        model.bulbs.map(({ x, y, size, branch }, i) => (
          <i
            className="winter-bulb"
            key={branch ?? i}
            style={{ left: x + '%', top: y + '%', width: size + '%' }}
          />
        ))}
    </div>
  )
}

const appearance = ['seed', 'height', 'color', 'secondary', 'species']
export default React.memo(
  Tree,
  (previous, next) =>
    previous.model === next.model &&
    previous.decorations === next.decorations &&
    previous.snow === next.snow &&
    previous.day === next.day &&
    appearance.every((key) => previous.tree[key] === next.tree[key]),
)
