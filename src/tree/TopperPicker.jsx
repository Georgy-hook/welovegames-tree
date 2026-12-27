import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, X, Check } from 'lucide-react'
import { toppers } from '../toppers'
import { hud } from '../session'
import { playFx } from '../music/effects.js'
import './topper-picker.css'

// The tree can pan independently of the HUD, and a docked chat changes the play area.
function usePlacement(anchor, panel) {
  useLayoutEffect(() => {
    const star = anchor.current
    const box = panel.current
    if (!star || !box) return
    const plant = star.closest('.plant')
    const view = star.closest('.view') || box.parentElement
    function position() {
      const area = view.getBoundingClientRect()
      const dock = box.parentElement.querySelector(':scope > .chat-dock')
      const right = dock ? Math.min(area.right, dock.offsetLeft - 12) : area.right
      const rect = star.getBoundingClientRect()
      const center = rect.left + rect.width / 2
      const half = Math.max(22, rect.width / 2)
      const mid = Math.max(area.top + 22, rect.top + rect.height / 2)
      box.toggleAttribute('data-compact', area.height < 270 && area.width < 640)
      const width = box.offsetWidth
      const height = box.offsetHeight
      const centered =
        area.width < width
          ? (area.left + area.right - width) / 2
          : Math.min(right - width, Math.max(area.left, center - width / 2))
      const gap = half + 9
      let prev = center - gap - 44
      let next = center + gap
      // At the end of a horizontal pan, keep both arrows on the free side.
      if (prev < area.left) {
        prev = next
        next += 51
      } else if (next + 44 > right) {
        next = prev
        prev -= 51
      }
      // Leave the canopy visible wherever a side rail is available.
      const fitsRight = next > center && next + 56 + width <= right
      const fitsLeft = prev < center && prev - 12 - width >= area.left
      const left = fitsRight ? next + 56 : fitsLeft ? prev - 12 - width : centered
      const below = Math.max(rect.bottom, mid + 22) + 7
      const above = Math.min(rect.top, mid - 22) - 7 - height
      const belowFits = below + height <= area.bottom
      const beside = fitsRight || fitsLeft
      const docked = !beside && (width > area.width || (!belowFits && above < area.top))
      box.toggleAttribute('data-docked', docked)
      let top = belowFits ? below : above
      if (beside) top = Math.min(mid - 22, area.bottom - height)
      if (docked) {
        const actions = box.parentElement.querySelector('.actions').getBoundingClientRect()
        top = actions.top + (actions.height - height) / 2
      }
      box.style.left = left + 'px'
      box.style.top = top + 'px'
      box.style.setProperty('--step-top', mid - 22 - top + 'px')
      box.style.setProperty('--step-left', prev - left + 'px')
      box.style.setProperty('--step-right', next - left + 'px')
    }
    const observer = new ResizeObserver(position)
    for (const el of [star, view, box]) observer.observe(el)
    position()
    window.addEventListener('resize', position)
    plant?.addEventListener('transitionend', position)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', position)
      plant?.removeEventListener('transitionend', position)
    }
  }, [anchor, panel])
}

export default function TopperPicker({ ctx, value, preview, close, anchor }) {
  const { me, t, lang, open, act, notify } = ctx
  const panel = useRef(null)
  const action = useRef(null)
  const pending = useRef(false)
  const [busy, wait] = useState(false)
  const index = Math.max(
    0,
    toppers.findIndex((item) => item.key === value),
  )
  const item = toppers[index]
  const current = item.key === (me.topper || 'gold')
  const owned = current || (me.toppers || ['gold']).includes(item.key)
  const shortfall = item.price - me.coins
  const mode = current ? 'current' : owned ? 'equip' : 'shop'
  const own = !ctx.shared && !ctx.guest && !ctx.selected
  usePlacement(anchor, panel)
  function dismiss() {
    anchor.current?.focus({ preventScroll: true })
    close()
  }
  useLayoutEffect(() => {
    action.current?.focus({ preventScroll: true })
  }, [])
  useEffect(() => {
    function outside(e) {
      if (!panel.current?.contains(e.target) && !anchor.current?.contains(e.target)) close()
    }
    function escape(e) {
      if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing) return
      e.preventDefault()
      dismiss()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    document.addEventListener('wlg:back', dismiss)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('wlg:back', dismiss)
    }
  }, [anchor, close])
  if (!own) return null

  function step(delta, repeat = false) {
    if (pending.current) return
    if (!repeat) playFx('tap', { scope: 'tree', volume: 0.6, rate: delta > 0 ? 1.08 : 0.95 })
    preview(toppers[(index + delta + toppers.length) % toppers.length].key)
  }
  function keydown(e) {
    if (e.isComposing || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    if (e.repeat && (e.key === ' ' || e.key === 'Enter')) e.preventDefault()
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      step(e.key === 'ArrowLeft' ? -1 : 1, e.repeat)
    }
  }
  async function apply() {
    if (pending.current) return
    if (current) return dismiss()
    if (!owned) {
      dismiss()
      open('shop', { tab: 'tops', topper: item.key })
      return
    }
    pending.current = true
    wait(true)
    try {
      await act({ type: 'equipTopper', key: item.key })
      if (!panel.current) return
      playFx('sparkle', { scope: 'tree', volume: 0.85 })
      dismiss()
      notify(t('Новая верхушка на вашей ёлке!', 'Your tree has a new topper!'))
    } catch {
      // The session reports the error. Leave this preview available for a retry.
    } finally {
      pending.current = false
      wait(false)
    }
  }
  return (
    <div
      id="topper-picker"
      className="topper-picker"
      ref={panel}
      role="dialog"
      aria-label={t('Выбор верхушки', 'Choose a topper')}
      onKeyDown={keydown}
    >
      <button
        type="button"
        data-topper-step="prev"
        aria-label={t('Предыдущая верхушка', 'Previous topper')}
        disabled={busy}
        onClick={() => step(-1)}
      >
        <ChevronLeft size={25} aria-hidden />
      </button>
      <button
        type="button"
        data-topper-step="next"
        aria-label={t('Следующая верхушка', 'Next topper')}
        disabled={busy}
        onClick={() => step(1)}
      >
        <ChevronRight size={25} aria-hidden />
      </button>
      <div className="topper-info" id="topper-info" role="status" aria-atomic="true">
        <strong>{item[lang]}</strong>
        <span>
          {index + 1}/{toppers.length}
        </span>
        {!owned && (
          <small>
            {shortfall > 0 ? t('Не хватает', 'Short by') : t('Остаток', 'Left after')}
            <img src={hud('coin')} width="15" height="15" alt={t('Монеты', 'Coins')} />
            {Math.abs(shortfall)}
          </small>
        )}
      </div>
      <button
        type="button"
        className="btn"
        ref={action}
        data-topper-action={mode}
        aria-describedby="topper-info"
        aria-disabled={busy}
        onClick={apply}
      >
        {busy ? (
          '…'
        ) : current ? (
          <>
            <Check size={18} aria-hidden />
            {t('На ёлке', 'Equipped')}
          </>
        ) : owned ? (
          t('Выбрать', 'Equip')
        ) : (
          <>
            {t('В магазин', 'Open shop')}
            <span>
              <img src={hud('coin')} width="20" height="20" alt={t('Монеты', 'Coins')} />
              {item.price}
            </span>
          </>
        )}
      </button>
      <button type="button" data-topper-close="" aria-label={t('Закрыть', 'Close')} onClick={dismiss}>
        <X size={20} aria-hidden />
      </button>
    </div>
  )
}
