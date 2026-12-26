import { useEffect, useMemo, useState } from 'react'
import { labView, mutationFor } from '../../shared/world-lab.mjs'
import './lab-shortcut.css'

// Only the dialog needs a running clock. Wake the HUD once at the end of
// the break, even if nobody feeds the tree or changes tabs meanwhile.
export function useLab(world, offset = 0) {
  const [tick, wake] = useState(0)
  const { lab, online, genome } = world ?? {}
  const nextAt = lab?.nextAt
  useEffect(() => {
    const delay = nextAt - Date.now() - offset
    if (!nextAt || delay < 0) return
    const id = setTimeout(() => wake((n) => n + 1), delay + 20)
    return () => clearTimeout(id)
  }, [nextAt, offset])
  return useMemo(
    () => world && labView({ lab, online, genome }, Date.now() + offset),
    [!!world, lab, online, genome, offset, tick],
  )
}

export function labReady(lab, me) {
  if (me.labTwitchOnly && !me.twitch) return false
  return lab.phase === 'vote' ? me.ballot?.round !== lab.round : lab.phase === 'collect' && me.mutagen
}

export function LabShortcut({ ctx, full = false }) {
  const { lab, me, t, open } = ctx
  if (!full && ctx.mutationActive) {
    const winner = mutationFor(ctx.mutationWinner)
    return (
      <span
        className="lab-live"
        role="status"
        aria-atomic="true"
        data-lab-live={winner?.key || 'waiting'}
      >
        <img src="/art/syringe.webp" width={21} height={21} alt="" />
        {winner ? t(winner.ru, winner.en) : t('Ёлка меняется…', 'Transforming…')}
      </span>
    )
  }
  const tally = lab.donated + '/' + lab.goal
  const voted = me.ballot?.round === lab.round
  const label =
    lab.phase === 'vote'
      ? voted
        ? t('Мой голос', 'My vote')
        : t('Голосовать', 'Vote')
      : lab.phase === 'done'
        ? t('Итоги', 'Results')
        : t('Мутация', 'Mutate')
  const description =
    t('Мутация общей ёлки', 'Shared tree mutation') +
    ' · ' +
    (lab.phase === 'collect' ? t('Собрано доз ', 'Doses ') + tally : label)
  return (
    <button
      type="button"
      className={full ? 'lab-entry lab-full' : 'lab-entry'}
      data-lab-open
      data-lab-ready={labReady(lab, me) || undefined}
      aria-haspopup="dialog"
      title={description}
      aria-label={description}
      onClick={() => open('worldLab')}
    >
      <img alt="" src="/art/syringe.webp" width="23" height="23" />
      <b>{label}</b>
      {lab.phase === 'collect' && <strong>{tally}</strong>}
    </button>
  )
}
