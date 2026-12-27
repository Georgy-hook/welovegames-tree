import { UserPlus, UserCheck } from 'lucide-react'
import { FRIEND_LIMIT } from '../../shared/genes.mjs'

export default function FriendButton({ me, player, t, busy, run, compact }) {
  const added = me.friends?.includes(player.id) ?? false
  const full = !added && me.friends?.length >= FRIEND_LIMIT
  const label = added
    ? t('Убрать из друзей', 'Remove friend')
    : full
      ? t('Список друзей заполнен', 'Friends list full')
      : t('Добавить в друзья', 'Add friend')
  const Icon = added ? UserCheck : UserPlus
  return (
    <button
      type="button"
      data-friend={player.id}
      className="friend-toggle"
      aria-label={label + ' · ' + player.name}
      title={label}
      aria-pressed={added}
      aria-disabled={busy || full}
      onClick={(event) => {
        if (!busy && !full && event.detail <= 1) run({ type: 'friend', to: player.id, added: !added })
      }}
    >
      <Icon aria-hidden="true" size={21} />
      {!compact && (added ? t('В друзьях', 'Friends') : full ? label : t('В друзья', 'Add friend'))}
    </button>
  )
}
