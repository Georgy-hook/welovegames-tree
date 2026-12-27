import { useEffect, useId, useRef, useState } from 'react'
import { art } from '../session'
import './tallies.css'

export default function ProfileTallies({ me, t }) {
  const [mode, show] = useState('')
  const toggle = useRef(null)
  const id = useId()
  const open = !!mode
  const numbers = new Intl.NumberFormat(t('ru-RU', 'en-US'))

  useEffect(() => {
    if (!open) return
    const tip = document.getElementById(id)
    const panel = tip.closest('.dialog')
    if (panel && tip.getBoundingClientRect().bottom > panel.getBoundingClientRect().bottom) {
      tip.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    }
    const outside = (e) => {
      if (!toggle.current?.contains(e.target) && !tip.contains(e.target)) show('')
    }
    const dismiss = (e) => {
      if (e.type === 'keydown' && (e.key !== 'Escape' || e.isComposing)) return
      e.preventDefault()
      e.stopPropagation()
      show('')
    }
    document.addEventListener('keydown', dismiss, true)
    document.addEventListener('wlg:back', dismiss, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    return () => {
      document.removeEventListener('keydown', dismiss, true)
      document.removeEventListener('wlg:back', dismiss, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
    }
  }, [open, id])

  return (
    <div
      className="profile-tallies"
      onPointerLeave={() => {
        if (mode === 'hover') show('')
      }}
    >
      <img className="profile-plate" alt="" draggable="false" src={art('profile/score')} />
      <dl>
        <div>
          <dt>{t('Голоса за ёлку', 'Tree votes')}</dt>
          <dd>{numbers.format(me.votes)}</dd>
        </div>
        <div>
          <dt>{t('Помощь общей ёлке', 'Shared tree help')}</dt>
          <dd>{numbers.format(me.contribution)}</dd>
        </div>
      </dl>
      <button
        type="button"
        ref={toggle}
        className="profile-help-toggle"
        aria-label={t('Как считаются голоса и помощь общей ёлке?', 'How are votes and help counted?')}
        aria-expanded={open}
        aria-controls={id}
        aria-describedby={open ? id : undefined}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse' && !mode) show('hover')
        }}
        onClick={() => show(mode === 'pinned' ? '' : 'pinned')}
      >
        <span aria-hidden="true">?</span>
      </button>
      <div id={id} role="tooltip" className="profile-help" hidden={!open}>
        <p>
          <strong>{t('Голоса за ёлку', 'Tree votes')}</strong>
          <br />
          {t(
            'Каждый игрок может проголосовать за твою ёлку один раз.',
            'Each player can vote for your tree once.',
          )}
        </p>
        <p>
          <strong>{t('Помощь общей ёлке', 'Shared tree help')}</strong>
          <br />
          {t(
            'По 1 очку за каждую подкормку своей ёлки и за каждую игрушку для общей ёлки.',
            'Earn one point each time you feed your tree or share an ornament with the community tree.',
          )}
        </p>
      </div>
    </div>
  )
}
