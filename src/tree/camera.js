import { useLayoutEffect, useRef, useState } from 'react'
import { limit, viewingFrame, visibleBand } from './cameraMath.js'
import { measureField, projectField } from './fieldCamera.js'
import { cameraInput } from './cameraInput.js'

export { limit }

// A pinned chat or keyboard can change the playing area without a window resize.
export function useCamera(view, height, key, screening, { selected, disabled } = {}) {
  const [ratio, update] = useState(1)
  const [position, set] = useState(null)
  const editing = screening === 'tinsel'
  const [editor, setEditor] = useState(null)
  const current =
    position?.key === key && (editing || position.screening === screening) ? position : null
  // The editor can start on the branch already in view. Resetting it to
  // overview must not resurrect the user's previous field zoom.
  const active = editing && editor?.key === key ? editor : current
  const camera = viewingFrame(ratio, height, active, editing)
  const { size, detail, page, side, travel, raised } = camera
  const [top, bottom] = visibleBand(size, page, detail)
  const input = useRef(null)
  const latest = useRef(camera)
  useLayoutEffect(() => {
    latest.current = camera
  })
  const space = useRef(null)
  useLayoutEffect(() => {
    projectField(view.current, latest.current, space.current)
  }, [view, key, size, side, page, raised, editing, camera.fit, selected])
  useLayoutEffect(() => {
    const el = view.current
    const sync = () => {
      const frame = measureField(el)
      space.current = frame
      if (!frame) return
      update(frame.viewport.width / frame.viewport.height)
      projectField(el, latest.current, frame)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    observer.observe(el.parentElement)
    const rail = el.parentElement.querySelector(':scope > .rail')
    if (rail) observer.observe(rail)
    // Insets can change without changing any box's width or height.
    window.addEventListener('resize', sync)
    return () => {
      space.current = null
      window.removeEventListener('resize', sync)
      observer.disconnect()
      if (el.parentElement) delete el.parentElement.fieldCamera
    }
  }, [view])
  useLayoutEffect(() => {
    if (!editing) {
      setEditor(null)
      set((old) => (old && old.key === key && old.screening === screening ? old : null))
    }
  }, [key, screening])
  useLayoutEffect(() => {
    if (disabled) return
    const controls = cameraInput(
      view.current,
      selected,
      () => latest.current,
      (next) => {
        latest.current = next
        if (editing) setEditor({ ...next, size: next.detail ? next.size : undefined, key })
        else set(next.detail ? { ...next, key, screening } : null)
      },
    )
    input.current = controls
    return () => {
      controls.dispose()
      input.current = null
    }
  }, [view, key, screening, selected, disabled])
  function adjust(changes) {
    if (!detail) return
    const write = editing ? setEditor : set
    write((old) => ({ ...(old ?? latest.current), key, screening, ...changes }))
  }
  const move = (page) => adjust({ page })
  const panTo = (x) => adjust({ side: limit(x - 0.5, -travel, travel) })
  function reveal(y, x = 0.5) {
    if (!detail) return
    if (y < top) move(1)
    else if (y > bottom) move(0)
    if (Math.abs(x - 0.5 - side) > 0.43 - travel) panTo(x)
  }
  const style = {
    '--size': size,
    '--page': page,
    '--pan': -side * 100 + '%',
    '--raised': raised * 100 + '%',
  }
  return {
    detail,
    size,
    page,
    move,
    side,
    travel,
    panTo,
    reveal,
    style,
    clipTop: detail && camera.top < 0,
    edge: 0.965 / size - 0.06,
    onPage: (p) => p.y >= top && p.y <= bottom,
    autoPan: (event, dt, elapsed) => input.current?.autoPan(event, dt, elapsed),
    claim: (e) => input.current?.claim(e),
    zoomKeys: (e) => input.current?.keys(e),
    overview: () => input.current?.overview(),
  }
}
