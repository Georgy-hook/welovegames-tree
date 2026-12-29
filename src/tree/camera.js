import { useLayoutEffect, useRef, useState } from 'react'
import { limit, projection, viewingFrame, visibleBand } from './cameraMath.js'
import { projectField, watchField } from './fieldCamera.js'
import { cameraInput } from './cameraInput.js'

export { limit }

function cameraStyle({ size, top, side }) {
  return {
    '--size': size,
    top: top * 100 + '%',
    left: 'calc(50% - ' + side * size * 80 + 'cqh)',
  }
}

// Restore any properties written between React commits, even if React
// would otherwise skip an unchanged value on a tree switch.
function writeCamera(view, plant, camera) {
  for (const [name, value] of Object.entries(cameraStyle(camera))) {
    plant.style.setProperty(name, value)
  }
  if (!camera.detail) delete view.dataset.page
  else if (view.dataset.page !== String(camera.page)) view.dataset.page = camera.page
  if (camera.detail && camera.top < 0) {
    if (!view.dataset.clipTop) view.dataset.clipTop = 'true'
  } else if (view.dataset.clipTop) delete view.dataset.clipTop
}

// A pinned chat or keyboard can change the playing area without a window resize.
export function useCamera(view, height, key, screening, { selected, disabled } = {}) {
  const [{ ratio, landscape }, update] = useState({ ratio: 1, landscape: false })
  const [position, set] = useState(null)
  const editing = screening === 'tinsel' || (landscape && !!selected)
  const [editor, setEditor] = useState(null)
  const current =
    position?.key === key && (editing || position.screening === screening) ? position : null
  // The editor can start on the branch already in view. Resetting it to
  // overview must not resurrect the user's previous field zoom.
  // During a continuous pinch, commit the visible field directly once per
  // animation frame. A live growth render must reuse that lens too. The
  // session is committed to React at rest, before a focus/keyboard jump
  // or when a gesture reaches the overview.
  const moving = useRef(null)
  const projected = useRef(false)
  const lens = moving.current
  const active =
    editing && editor?.key === key
      ? editor
      : lens?.key === key && lens.screening === screening
        ? lens
        : current
  const camera = viewingFrame(ratio, height, active, editing, landscape)
  const { size, detail, page, side, travel, half } = camera
  const [top, bottom] = visibleBand(size, page, detail)
  const input = useRef(null)
  const latest = useRef(camera)
  const space = useRef(null)
  useLayoutEffect(() => {
    // A concurrent roster update may have begun before the last move.
    // Reconcile it against the current lens before painting that commit.
    const live = moving.current
    if (live && live.key === key && live.screening === screening && live.ratio === ratio && !editing) {
      latest.current = live
      if (live !== lens) input.current?.project()
    } else {
      latest.current = camera
      if (live && live.key === key && live.screening === screening && !editing) {
        moving.current = { ...camera, key, screening }
      }
      if (projected.current) {
        const el = view.current
        writeCamera(el, el.querySelector('.plant'), camera)
        projected.current = false
      }
    }
  })
  useLayoutEffect(() => {
    if (latest.current === camera) projectField(view.current, camera, space.current)
  }, [view, key, size, side, page, camera.top, editing, camera.fit, selected])
  useLayoutEffect(() => {
    const el = view.current
    const stop = watchField(el, (frame) => {
      space.current = frame
      if (!frame) return
      const ratio = frame.viewport.width / frame.viewport.height
      const { width, height } = frame.area
      const landscape = width > height && height <= 500 && width <= 1040
      const camera = latest.current
      if (ratio !== camera.ratio || landscape !== camera.landscape) {
        const next = projection(ratio, camera.height, camera, camera.editing, landscape)
        latest.current = next
        if (moving.current) moving.current = { ...moving.current, ...next }
        writeCamera(el, el.querySelector('.plant'), next)
        update({ ratio, landscape })
      }
      projectField(el, latest.current, frame)
    })
    return () => {
      space.current = null
      stop()
      if (el.parentElement) delete el.parentElement.fieldCamera
    }
  }, [view, editing])
  useLayoutEffect(() => {
    if (!editing) {
      setEditor(null)
      set((old) => (old && old.key === key && old.screening === screening ? old : null))
    }
  }, [key, screening, editing])
  useLayoutEffect(() => {
    if (disabled) return
    const el = view.current
    const plant = el.querySelector('.plant')
    let frame
    function project() {
      if (frame != null) cancelAnimationFrame(frame)
      frame = undefined
      const next = moving.current
      if (!next) return
      writeCamera(el, plant, next)
      projected.current = true
      projectField(el, next, space.current)
    }
    function finish() {
      if (frame != null) project()
      if (moving.current) {
        set(moving.current)
        moving.current = null
      }
    }
    const controls = cameraInput(
      view.current,
      selected,
      () => latest.current,
      (next) => {
        const live =
          key === 'world' &&
          !editing &&
          !selected &&
          next.detail &&
          latest.current.detail &&
          el.hasAttribute('data-detail')
        latest.current = next
        if (live) {
          moving.current = { ...next, key, screening }
          frame ??= requestAnimationFrame(project)
          return
        }
        moving.current = null
        if (editing) setEditor({ ...next, size: next.detail ? next.size : undefined, key })
        else set(next.detail ? { ...next, key, screening } : null)
      },
      () => space.current?.viewport,
      finish,
    )
    input.current = { ...controls, finish, project }
    return () => {
      if (frame != null) cancelAnimationFrame(frame)
      frame = undefined
      finish()
      controls.dispose()
      input.current = null
    }
  }, [view, key, screening, selected, disabled, editing])
  function adjust(changes) {
    if (!detail) return
    input.current?.finish()
    const write = editing ? setEditor : set
    write((old) => ({ ...(old ?? latest.current), key, screening, ...changes }))
  }
  const move = (page) => adjust({ page })
  const panTo = (x) => adjust({ side: limit(x - 0.5, -travel, travel) })
  function reveal(y, x = 0.5) {
    if (!detail) return
    if (y < top) move(1)
    else if (y > bottom) move(0)
    if (Math.abs(x - 0.5 - side) > half - 0.07) panTo(x)
  }
  const style = cameraStyle(camera)
  return {
    detail,
    frameHeight: camera.height,
    frameScale: camera.scale,
    size,
    page,
    move,
    side,
    half,
    panTo,
    reveal,
    style,
    clipTop: detail && camera.top < 0,
    edge: 0.965 / size - 0.06,
    onPage: (p) => p.y >= top && p.y <= bottom,
    autoPan: (event, dt, elapsed) => input.current?.autoPan(event, dt, elapsed),
    claim: (e, allowPan) => input.current?.claim(e, allowPan),
    zoomKeys: (e) => input.current?.keys(e),
    overview: () => input.current?.overview(),
  }
}
