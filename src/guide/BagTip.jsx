import React, { useLayoutEffect, useRef } from 'react'
import './bag-tip.css'

function message({ t, item, suggestion, full, empty, otherTab, loading }) {
  if (loading) return t('Достаю игрушки…', 'Getting your ornaments…')
  if (otherTab) return t('Вернёмся в «Игрушки»?', 'Back to Ornaments?')
  if (item) {
    if (item.x !== null) return t('Нажми «Перевесить» и выбери ветку.', 'Tap Move and pick a branch.')
    if (full)
      return t('Вернись к списку и выбери игрушку с ёлки.', 'Go back and pick one already on the tree.')
    return t('Нажми «Повесить на ёлку».', 'Tap Hang on tree.')
  }
  if (empty) return t('Пусто! Загляни за подарком на поляне.', 'Try the hourly gift in the clearing!')
  if (!suggestion) return t('Ничего нет. Сбрось фильтры.', 'No matches. Clear the filters.')
  if (full && suggestion.x === null)
    return t(
      'Сбрось фильтры, чтобы увидеть игрушки с ёлки.',
      'Clear filters to see ornaments on the tree.',
    )
  if (suggestion.x !== null) return t('Выбери игрушку, которую перевесим.', 'Pick an ornament to move.')
  return t('Выбери игрушку для ёлки!', 'Pick an ornament for your tree!')
}

export default function BagTip(props) {
  const { t, item, guide } = props
  const tip = useRef(null)
  useLayoutEffect(() => {
    // On a very short screen (or with extra rows for a full tree) open
    // the list just far enough to reveal the tip and first playable card.
    // Do not chase search results, changes of focus or manual scrolling.
    if (props.otherTab || props.loading) return
    const node = tip.current
    const dialog = node.closest('.dialog')
    const reveal = () => {
      if (dialog.scrollTop || dialog.querySelector('input:focus,select:focus')) return
      const first = dialog.querySelector(
        item
          ? '.tree-action > [data-duck-suggest]'
          : '.products [data-item], .textbtn[data-duck-suggest]',
      )
      const top =
        node.getBoundingClientRect().top - dialog.querySelector('header').getBoundingClientRect().bottom
      const overflow =
        (first || node).getBoundingClientRect().bottom - dialog.getBoundingClientRect().bottom
      if (overflow > 0) dialog.scrollTop = Math.max(0, Math.min(overflow + 6, top - 4))
    }
    const resize = new ResizeObserver(reveal)
    resize.observe(dialog)
    reveal()
    return () => resize.disconnect()
  }, [item, props.otherTab, props.loading])
  function skip(event) {
    // Keep focus inside the same dialog when this button disappears.
    const dialog = event.currentTarget.closest('.dialog')
    const target = dialog?.querySelector('[data-duck-suggest]:enabled') || dialog
    target?.focus({ preventScroll: true })
    guide.skip()
  }
  return (
    <aside
      ref={tip}
      data-duck-bag={props.loading ? 'loading' : item ? 'hang' : 'pick'}
      data-still={guide.reduced || undefined}
      aria-label={t('Подсказка от Ути', 'Ducky’s tip')}
    >
      <img width="409" height="424" alt="" draggable={false} src="/guide/duck.webp" />
      <p role="status" aria-atomic="true">
        {message(props)}
      </p>
      <button type="button" data-duck-skip onClick={skip}>
        {t('Пропустить', 'Skip')}
      </button>
    </aside>
  )
}
