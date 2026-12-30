import { bindTurnLayer } from './useTreeTurns.js'
import { webglOptions } from '../webglOptions.js'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { preload } from 'react-dom'
import { defaultLights } from '../../shared/clearing.mjs'
import { bulbChannel } from './reflectedBulbs.js'
import { bindBulbs } from './nightField.js'
import { watchSnowCover } from '../valley/snowCover.js'
import pine from './pine.webp'
import { growth, sameTree } from './growth'
import { detailLibrary, motif } from './mounts'
import { Wrapped } from './Presents'
import { maxPresents, presentCount } from './presentLayout.js'
import { branchSnow, powderDepth, snowAmount, snowExposure } from './needles'
import { snowCells } from '../valley/snowPack.js'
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
const parcels = Array.from({ length: maxPresents }, (_, i) => 'gift:' + i)
const layers = Array.from({ length: snowCells }, (_, i) => 'fir:' + i)
const dry = new Array(snowCells).fill(0)

function readLevels(level, keys, values) {
  let changed = false
  for (let i = 0; i < keys.length; i++) {
    const next = level(keys[i])
    if (values[i] === next) continue
    values[i] = next
    changed = true
  }
  return changed
}

export const Silhouette = React.memo(function Silhouette({ model, day, snow = 0, onPaint, gifts }) {
  // Shared previews need only the pine asset. Reserve shadow filtering for
  // the full-size fallback when WebGL is unavailable.
  const trunk = useRef(null)
  const [fresh, setFresh] = useState(dry)
  useLayoutEffect(() => {
    const node = trunk.current
    if (!node.closest('.view')) return
    const tiers = new Array(snowCells)
    return watchSnowCover(node, (level) => {
      if (readLevels(level, layers, tiers)) setFresh(tiers.slice())
    })
  }, [model.treeKey])
  const base = snowAmount(snow)
  const snowy = base > 0 || fresh.some(Boolean)
  const boughs = useMemo(() => {
    const exposure = snowy ? snowExposure(model.branches) : null
    return model.branches
      .map((b, id) => ({ ...b, id, exposure: exposure?.[id] ?? 0 }))
      .sort((a, b) => Math.cos(a.yaw) - Math.cos(b.yaw))
  }, [model, snowy])
  return (
    <>
      <i className="winter-trunk" ref={trunk} />
      {gifts && <Wrapped key={model.treeKey} model={model} />}
      {boughs.map(({ yaw, pitch, length, needles, origin, tint, id, exposure }) => {
        const x = Math.sin(yaw) * Math.sin(pitch),
          up = Math.cos(pitch)
        const width = (length + needles) * (pitch < 1 ? 1.1 : 0.72 + 0.19 * Math.abs(x))
        const h = (length + needles * 0.78) * Math.max(0.39, Math.hypot(x, up))
        const angle = Math.atan2(x, up)
        const amount =
          base + powderDepth(base, branchSnow(fresh, 1 - (origin + up * length) / 100, x * length))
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

const Garland = React.memo(function Garland({ bulbs, branches, threaded }) {
  // Light the same three low bulbs per side that project onto the ground.
  // Further up, stagger the pulse across all three tints.
  const sides = [0, 0]
  return bulbs.map(({ x, y, size, branch, fraction }, i) => {
    // At the outer contour we see the light through the ends of the boughs.
    // Use the same branch as the hook, including in the canvas fallback.
    const { yaw, pitch } = branches[branch]
    const facing = Math.cos(yaw) * fraction
    const tilt = Math.atan2(Math.sin(yaw) * Math.sin(pitch), Math.cos(pitch))
    return (
      <i
        className="winter-bulb"
        data-tint={i % 3}
        data-glow={bulbChannel(i, x, sides)}
        key={branch ?? i}
        data-x={x}
        data-y={y}
        style={{
          left: x + '%',
          top: y + '%',
          width: size * (0.82 + 0.18 * facing) + '%',
          '--exposure': 0.63 + 0.37 * facing,
          '--socket': -tilt + 'rad',
          '--lamp-x': threaded ? x + 'cqw' : undefined,
          '--lamp-y': threaded ? y * 1.25 + 'cqw' : undefined,
        }}
      />
    )
  })
})

function Tree(props) {
  const { decorations } = props
  const community = decorations?.treeKey === 'world'
  // Never transfer a live WebGL canvas while people join or leave. Doing so
  // would unmount the visible tree and throw away an in-flight hook refit.
  // Choose once per visit, including when a full room has just gone quiet.
  const [visit, setVisit] = useState(null)
  const mode = visit ?? (decorations?.crowded ? 'worker' : 'local')
  if (community && !visit) setVisit(mode)
  else if (!community && visit) setVisit(null)
  const offscreen =
    community &&
    mode === 'worker' &&
    !!globalThis.WebGL2RenderingContext &&
    globalThis.wlgSurface !== null &&
    !!globalThis.Worker &&
    !!globalThis.createImageBitmap &&
    !!globalThis.OffscreenCanvas &&
    !!globalThis.HTMLCanvasElement?.prototype.transferControlToOffscreen
  return (
    <TreeView
      key={offscreen ? 'worker' : 'local'}
      {...props}
      lights={props.lights ?? props.tree.lights ?? defaultLights}
      threaded={offscreen}
      retryLocal={() => setVisit('local')}
    />
  )
}

function TreeView({
  lights,
  threaded,
  retryLocal,
  upcoming,
  tree: { seed, height, color, secondary, species, crown, tips, tinsel, tinselKey, tinselHidden, items },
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
  const [failure, setFailure] = useState(null)
  const model = useMemo(
    () =>
      supplied ??
      growth({ seed, height, color, secondary, species, crown, tips, tinsel, tinselKey, tinselHidden }),
    [supplied, seed, height, color, secondary, species, crown, tips, tinsel, tinselKey, tinselHidden],
  )
  // A persistent upload failure only affects this visit. A new model can
  // try 3D again, even if the previous canvas had to release its context.
  const currentModel = useRef(model)
  useLayoutEffect(() => {
    currentModel.current = model
  }, [model])
  const fallbackOnly = sameTree(failure?.model, model)
  const connection = useRef(0)
  useLayoutEffect(() => {
    // A disconnected request can reject just after the browser is online
    // again. Consume each reconnect at most once, even in that order.
    if (failure && (!fallbackOnly || (failure.network && failure.started !== connection.current))) {
      setFailure(null)
      return
    }
    if (fallbackOnly && !failure.network) return
    function reconnect() {
      connection.current++
      if (fallbackOnly) setFailure((current) => (current === failure ? null : current))
    }
    window.addEventListener('online', reconnect)
    return () => window.removeEventListener('online', reconnect)
  }, [failure, fallbackOnly])
  useEffect(() => {
    if (fallbackOnly) return
    // Keep thumbnails and the tree on the same renderer when WebGL is
    // restricted. A shimmed getContext can still return a partial adapter.
    if (!globalThis.WebGL2RenderingContext) {
      setView(null)
      return
    }
    const started = connection.current
    let disposed = false,
      active
    const node = canvas.current
    let context
    try {
      if (!threaded) context = node.getContext('webgl2', webglOptions)
    } catch {
      // A restricted browser may throw instead of returning null.
      setView(null)
      return
    }
    if (!threaded && !context) {
      setView(null)
      return
    }
    // Queue the exact glass selected by the camera before a long row of
    // low-priority icons can delay the first shot of the common tree.
    if (decorations?.treeKey === 'world' && decorations.items.length) {
      // During a recovery the old canvas may still be hidden. Match the
      // fittings' .plant measurement instead of preloading the wrong file.
      const library = detailLibrary(decorations, node.parentElement.parentElement.clientHeight)
      const options = { as: 'fetch', crossOrigin: 'anonymous', fetchPriority: 'high' }
      preload('/tree/' + library + '.glb', options)
      preload('/tree/top-community.glb', options)
      if (!upcoming) {
        for (const url of new Set(decorations.items.map(({ entry }) => motif(entry)))) {
          if (/^\/(?:art|tree)\//.test(url)) preload(url, { as: 'image', fetchPriority: 'high' })
        }
      }
      if (presentCount(currentModel.current.height)) {
        preload('/tree/presents.glb', options)
        for (let i = 0; i < 4; i++)
          preload('/tree/wrap/' + i + '.webp', threaded ? options : { ...options, as: 'image' })
      }
    }
    const fallbackTimer = setTimeout(() => setDelayed(true), 180)
    const lost = (reason) => {
      if (!disposed) {
        clearTimeout(fallbackTimer)
        if (threaded) {
          onSurface?.(null)
          retryLocal()
          return
        }
        setFailure({
          model: currentModel.current,
          network: reason === 'network' && !context.isContextLost(),
          started,
        })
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
      .then(
        ({ createView, createWorkerView }) => {
          if (!disposed) {
            const ready = () => {
              clearTimeout(fallbackTimer)
              setFailure(null)
              setReady(true)
            }
            active = threaded
              ? createWorkerView(
                  node,
                  lost,
                  ready,
                  (sample) => {
                    if (sample) React.startTransition(() => onSurface?.(sample))
                    else onSurface?.(null)
                  },
                  setPresents,
                )
              : createView(node, context, lost, ready, onSurface, setPresents, (failed) => {
                  if (failed === currentModel.current) lost()
                })
            setView(active)
          }
        },
        () => lost('network'),
      )
      .catch(lost)
    node.addEventListener('webglcontextlost', lost)
    return () => {
      clearTimeout(fallbackTimer)
      disposed = true
      node.removeEventListener('webglcontextlost', lost)
      active?.dispose()
      if (context && !active && !node.isConnected && !context.isContextLost())
        context.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [fallbackOnly])
  useLayoutEffect(() => {
    view?.decorate(decorations)
  }, [decorations, view])
  const turnLayer = useRef(null)
  const turns = decorations?.turns
  useLayoutEffect(() => {
    if (!turns) return
    const root = canvas.current.parentElement.parentElement
    const layer = bindTurnLayer(root, view, turns)
    turnLayer.current = layer
    return () => {
      layer.dispose()
      turnLayer.current = null
    }
  }, [turns, view])
  useLayoutEffect(() => {
    const held = decorations?.items?.at(-1)
    turnLayer.current?.collect(held?.id === 'preview' ? held.source : undefined, held?.bagYaw)
  }, [decorations, view, turns])
  const copies = threaded ? items : null
  useLayoutEffect(() => {
    const node = canvas.current
    if (!view || !node.closest('.view')) return
    const tiers = new Array(snowCells)
    const gifts = new Array(maxPresents)
    return watchSnowCover(node, (level) => {
      const firChanged = readLevels(level, layers, tiers)
      const giftsChanged = readLevels(level, parcels, gifts)
      if (firChanged || giftsChanged) view.cover(tiers, gifts)
    })
  }, [view, model.treeKey])
  useLayoutEffect(() => {
    if (threaded) view?.render(model.seed ?? seed, model, day, snow, color, secondary, copies, lights)
    else view?.render(model.seed ?? seed, model, day, snow, lights)
  }, [seed, model, day, view, snow, color, secondary, copies, threaded, lights])
  const revealed = ready || (view === null && fallbackReady)
  const strung = ready || delayed || view === null
  useLayoutEffect(() => {
    if (!day && strung && model.treeKey) return bindBulbs(canvas.current.parentElement)
  }, [strung, day, model.bulbs, model.treeKey])
  useEffect(() => {
    // Let the garland follow the same wave, after React has mounted its bulbs.
    if (revealed) canvas.current.dispatchEvent(new CustomEvent('fir-ready', { bubbles: true }))
  }, [revealed])
  return (
    <div
      className="winter-fir"
      data-lights={lights}
      data-waiting={(!ready && !fallbackReady) || undefined}
      data-presents={view === null || presents === false ? 'still' : presents ? 'solid' : undefined}
      aria-hidden="true"
    >
      {view && presents === false && (
        <Wrapped key={'back:' + model.treeKey} layer="back" model={model} />
      )}
      <canvas key={fallbackOnly ? 'still' : 'gpu'} ref={canvas} hidden={view === null} />
      {view && presents === false && (
        <Wrapped key={'front:' + model.treeKey} layer="front" model={model} />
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
      {strung && (
        <Garland key={model.treeKey} bulbs={model.bulbs} branches={model.branches} threaded={threaded} />
      )}
    </div>
  )
}

const appearance = [
  'seed',
  'height',
  'color',
  'secondary',
  'species',
  'crown',
  'tips',
  'tinsel',
  'tinselKey',
  'tinselHidden',
]
export default React.memo(
  Tree,
  (previous, next) =>
    previous.model === next.model &&
    (previous.lights ?? previous.tree.lights) === (next.lights ?? next.tree.lights) &&
    previous.upcoming === next.upcoming &&
    (next.decorations?.treeKey !== 'world' || previous.tree.items === next.tree.items) &&
    previous.decorations === next.decorations &&
    previous.snow === next.snow &&
    previous.day === next.day &&
    (next.model != null || appearance.every((key) => previous.tree[key] === next.tree[key])),
)
