import SettingToggle from '../SettingToggle'

export function ArtVisibility({ ctx: { t, showArt, toggleArt } }) {
  return (
    <SettingToggle
      className="art-visibility"
      icon={<img alt="" src="/paint/brush.webp" width="32" height="32" />}
      data-tree-art=""
      aria-pressed={showArt}
      onClick={toggleArt}
    >
      {t('Рисунки на ёлках', 'Art on trees')}
      <small>
        {showArt ? t('Видны у тебя', 'Visible to you') : t('Скрыты у тебя', 'Hidden from your view')}
      </small>
    </SettingToggle>
  )
}
