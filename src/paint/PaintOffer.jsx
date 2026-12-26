import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { Coins } from '../Wardrobe'
import { prefs } from '../prefs.js'
import './offer.css'

export function PaintOffer({ owner, t, price, compact, disabled, enter }) {
  const supportsGlass = !!globalThis.WebGL2RenderingContext && globalThis.wlgSurface !== null
  const [draft] = useState(
    () =>
      !!(
        (supportsGlass && prefs.getItem('paint-surface-' + owner)) ||
        prefs.getItem('paint-draft-' + owner)
      ),
  )
  return (
    <button
      className="paint-offer"
      data-paint-open=""
      data-small={compact || undefined}
      disabled={disabled}
      onClick={enter}
    >
      <img alt="" src="/paint/brush.webp" width="82" height="82" />
      <span>
        <b>{t('Свой шарик', 'Paint an ornament')}</b>
        <small>
          {draft
            ? t('Продолжить рисунок', 'Continue drawing')
            : supportsGlass
              ? t('Рисуй прямо на стекле', 'Paint right on the glass')
              : t('Рисовать бесплатно', 'Try the brush for free')}
        </small>
      </span>
      <Coins value={price} />
      <ChevronRight size={20} aria-hidden />
    </button>
  )
}
