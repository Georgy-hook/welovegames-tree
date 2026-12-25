import { useLayoutEffect, useRef, useState } from 'react'
import { limit, projection, visibleBand } from './cameraMath.js'
import { cameraInput } from './cameraInput.js'

export { limit }

// A pinned chat or keyboard can change the playing area without a window resize.
export function useCamera(view, height, key, screening, { selected, disabled } = {}) {
  const [ratio, update] = useState(1)
  const [position, set] = useState(null)
  const editing = screening === 'tinsel'
  const current = position && position.key === key && position.screening === screening ? position : null
  const camera = projection(ratio, height, current)
  const { size, detail, page, side, travel, raised } = camera
  const [top, bottom] = visibleBand(size, page, detail)
  const input = useRef(null)
  const latest = useRef(camera)
  useLayoutEffect(() => {
    latest.current = camera
  })
  useLayoutEffect(() => {
    const el = view.current
    const sync = () => {
      if (el.clientHeight && el.clientWidth) update(el.clientWidth / el.clientHeight)
    }
    sync()
    const observer = new ResizeObserver(sync)
    observer.observe(el)
    return () => observer.disconnect()
  }, [view])
  // The editor temporarily frames the entire tree. A new tree or requested
  // winter scene, on the other hand, starts with its own clean projection.
  useLayoutEffect(() => {
    if (!editing) set((old) => (old && old.key === key && old.screening === screening ? old : null))
  }, [key, screening])
  useLayoutEffect(() => {
    if (editing || disabled) return
    const controls = cameraInput(
      view.current,
      selected,
      () => latest.current,
      (next) => {
        latest.current = next
        set(next.detail ? { ...next, key, screening } : null)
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
    set((old) => old && { ...old, ...changes })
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
    claim: (e) => input.current?.claim(e),
    zoomKeys: (e) => input.current?.keys(e),
  }
}
