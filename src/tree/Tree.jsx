import React, { useEffect, useMemo, useRef, useState } from 'react'
import { preload } from 'react-dom'
import pine from '../../node_modules/@dgreenheck/ez-tree/src/lib/assets/leaves/pine_color.png'
import { growth } from './growth'
import './tree.css'

const filters = { green: 86, blue: 142, violet: 212, orange: 322 }

export const Silhouette = React.memo(function Silhouette({ model, day }) {
  const boughs = [...model.branches].sort((a, b) => Math.cos(a.yaw) - Math.cos(b.yaw))
  return (
    <>
      <i className="winter-trunk" />
      {boughs.map(({ yaw, pitch, length, needles, origin, tint }, i) => {
        const x = Math.sin(yaw) * Math.sin(pitch),
          up = Math.cos(pitch)
        const width = (length + needles) * (pitch < 1 ? 1.1 : 0.72 + 0.19 * Math.abs(x))
        const h = (length + needles * 0.78) * Math.max(0.39, Math.hypot(x, up))
        return (
          <img
            key={i}
            alt=""
            src={pine}
            style={{
              position: 'absolute',
              bottom: origin + (pitch > 1 ? 1.6 : 0) + '%',
              left: 50 - width * 0.625 + '%',
              width: width * 1.25 + '%',
              height: h + '%',
              transformOrigin: 'bottom center',
              transform: 'rotate(' + Math.atan2(x, up) + 'rad)',
              filter:
                'hue-rotate(' +
                filters[tint] +
                'deg) brightness(' +
                (0.78 + 0.17 * Math.cos(yaw) + (day ? 0.19 : 0)) +
                ')',
            }}
          />
        )
      })}
    </>
  )
})

function Tree({ tree: { seed, height, color, secondary, species }, day }) {
  preload(pine, { as: 'image', fetchPriority: 'high' })
  const canvas = useRef(null)
  const [delayed, setDelayed] = useState(false)
  const [view, setView] = useState()
  const [ready, setReady] = useState(false)
  const model = useMemo(
    () => growth({ seed, height, color, secondary, species }),
    [seed, height, color, secondary, species],
  )
  useEffect(() => {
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
        setView(null)
        node.removeEventListener('webglcontextlost', lost)
        active?.dispose()
        active = undefined
        disposed = true
      }
    }
    import('./view')
      .then(({ createView }) => {
        if (!disposed) {
          active = createView(node, context, lost, () => {
            clearTimeout(fallbackTimer)
            setReady(true)
          })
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
      if (!active && !node.isConnected) context.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }, [])
  useEffect(() => {
    view?.render(seed, model, day)
  }, [seed, model, day, view])
  return (
    <div className="winter-fir" aria-hidden="true">
      <canvas ref={canvas} hidden={view === null} />
      {(view === null || (!ready && delayed)) && <Silhouette model={model} day={day} />}
      {model.bulbs.map(({ x, y, size }, i) => (
        <i className="winter-bulb" key={i} style={{ left: x + '%', top: y + '%', width: size + '%' }} />
      ))}
    </div>
  )
}

const appearance = ['seed', 'height', 'color', 'secondary', 'species']
export default React.memo(
  Tree,
  (previous, next) =>
    previous.day === next.day && appearance.every((key) => previous.tree[key] === next.tree[key]),
)
