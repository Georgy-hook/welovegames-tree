// In mobile browsers the keyboard can shrink the visible viewport without
// resizing the layout viewport. Keep a focused field above the keyboard.
export function watchViewport() {
  const root = document.documentElement
  const viewport = window.visualViewport
  if (!viewport) return
  let frame
  function measure() {
    frame = 0
    const focused = document.activeElement
    const editing = focused?.matches('input:not([type=hidden]),textarea,[contenteditable=true]')
    // Don't chase pinch zoom or interfere with a user's choice of magnification.
    if (!editing || Math.abs(viewport.scale - 1) > 0.01) {
      root.style.removeProperty('--available-height')
      root.style.removeProperty('--visible-top')
      return
    }
    root.style.setProperty('--available-height', viewport.height + 'px')
    root.style.setProperty('--visible-top', viewport.offsetTop + 'px')
    const bounds = focused.getBoundingClientRect()
    if (bounds.bottom > viewport.offsetTop + viewport.height - 6 || bounds.top < viewport.offsetTop + 6)
      focused.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(measure)
  }
  const events = [
    [viewport, 'resize'],
    [viewport, 'scroll'],
    [document, 'focusin'],
    [document, 'focusout'],
  ]
  events.forEach(([target, key]) => target.addEventListener(key, schedule))
  return () => {
    events.forEach(([target, key]) => target.removeEventListener(key, schedule))
    cancelAnimationFrame(frame)
  }
}
