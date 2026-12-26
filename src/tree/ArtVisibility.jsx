export function ArtVisibility({ ctx: { t, showArt, toggleArt } }) {
  return (
    <button
      type="button"
      className="motion-switch art-visibility"
      data-tree-art=""
      aria-pressed={showArt}
      onClick={toggleArt}
    >
      <img alt="" src="/paint/brush.webp" width="32" height="32" />
      <span>
        {t('Рисунки на ёлках', 'Art on trees')}
        <small>
          {showArt ? t('Видны у тебя', 'Visible to you') : t('Скрыты у тебя', 'Hidden from your view')}
        </small>
      </span>
      <i aria-hidden="true" />
    </button>
  )
}
