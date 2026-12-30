import { memo, useEffect, useLayoutEffect, useState } from 'react'
import { Bauble } from '../tree/Bauble'
import { printConnection } from '../tree/remoteArt'

// Keep a failed print distinct from a stock ornament. Opening an unavailable
// thumbnail retries at full size, before selling, sharing or giving it away.
export const PaintPreview = memo(function PaintPreview({
  entry,
  shape,
  finish,
  t,
  size,
  lazy,
  onPreview,
}) {
  const [failed, fail] = useState(null)
  useLayoutEffect(() => {
    if (onPreview) return () => onPreview(null)
  }, [entry.key, onPreview])

  // The error message replaces Bauble, so keep its reconnect behaviour.
  useEffect(() => {
    if (failed) return printConnection.recover(failed.revision, () => fail(null))
  }, [failed])

  if (failed?.key === entry.key) {
    if (lazy) return <small className="paint-unavailable">{t('Нет превью', 'No preview')}</small>
    return (
      <button type="button" className="textbtn" onClick={() => fail(null)}>
        {t('Загрузить рисунок ещё раз', 'Retry loading artwork')}
      </button>
    )
  }
  return (
    <Bauble
      entry={entry}
      shape={shape}
      finish={finish}
      size={size}
      lazy={lazy}
      onPaintLoad={() => onPreview?.(entry.key)}
      onPaintError={() => {
        fail({ key: entry.key, revision: printConnection.attempt().revision })
        onPreview?.(null)
      }}
    />
  )
})
