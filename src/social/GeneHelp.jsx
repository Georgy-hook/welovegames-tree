import { useId, useLayoutEffect, useRef, useState } from 'react'
import './gene-help.css'

export default function GeneHelp({ label, children }) {
  const [open, show] = useState(false)
  const id = useId()
  const ref = useRef(null)
  useLayoutEffect(() => {
    if (!open) return
    const box = ref.current
    const tip = document.getElementById(id)
    const panel = box.closest('.dialog')
    // The trade panel can be shorter than its help bubble. Use the browser's
    // top layer so opening the tip never moves the question mark or the form.
    const floating = typeof tip.showPopover === 'function'
    if (floating) tip.showPopover()
    function position() {
      const area = (panel || document.documentElement).getBoundingClientRect()
      const origin = box.getBoundingClientRect()
      const margin = 10
      const x = Math.min(
        area.right - margin - tip.offsetWidth,
        Math.max(area.left + margin, origin.right - tip.offsetWidth),
      )
      const top = floating ? margin : area.top + margin
      const bottom = floating ? window.innerHeight - margin : area.bottom - margin
      const above = origin.top - top
      const below = bottom - origin.bottom
      const higher = below < tip.scrollHeight + 8 && above > below
      tip.style.maxHeight = Math.max(54, (higher ? above : below) - 4) + 'px'
      const y = higher ? origin.top - tip.offsetHeight - 4 : origin.bottom + 4
      tip.style.left = (floating ? x : x - origin.left) + 'px'
      tip.style.top = (floating ? y : y - origin.top) + 'px'
    }
    const observer = new ResizeObserver(position)
    observer.observe(tip)
    if (panel) observer.observe(panel)
    position()
    function moved() {
      show(false)
    }
    panel?.addEventListener('scroll', moved)
    window.addEventListener('resize', position)
    function outside(event) {
      if (!box.contains(event.target)) show(false)
    }
    function dismiss(event) {
      if (event.defaultPrevented || event.detail === 'click') return
      event.preventDefault()
      show(false)
    }
    panel?.addEventListener('cancel', dismiss, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      observer.disconnect()
      if (floating && tip.matches(':popover-open')) tip.hidePopover()
      window.removeEventListener('resize', position)
      panel?.removeEventListener('scroll', moved)
      panel?.removeEventListener('cancel', dismiss, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [open, id])
  return (
    <div ref={ref} className="gene-help">
      <button
        type="button"
        aria-label={label}
        aria-controls={id}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => show(!open)}
      >
        <span aria-hidden="true">?</span>
      </button>
      <div className="gene-help-tip" popover="manual" id={id} role="tooltip" hidden={!open}>
        {children}
      </div>
    </div>
  )
}
