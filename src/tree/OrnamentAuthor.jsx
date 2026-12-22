import { IdentityCard } from '../profile/Identity'
import { FlipIcon } from '../FlipIcon'
import { hud, meter } from '../session'
import { Bauble } from './Bauble'
import './ornament-author.css'

export default function OrnamentAuthor({ ctx, id, visit }) {
  const { world, players, me, t, lookup, visiting } = ctx
  const item = world.items.find((i) => i.id === id)
  if (!item)
    return (
      <p role="status">
        {t('Этой игрушки уже нет на ёлке.', 'This ornament is no longer on the tree.')}
      </p>
    )

  // A nickname can change hands. Only the player's public id identifies their tree.
  const self = item.authorId === me.id
  const author = self ? me : players.find((p) => p.id === item.authorId)
  const entry = lookup(item)
  const grown = item.placedHeight > 0 ? world.height - item.placedHeight : 0
  const distance = grown > 0 && meter(grown, t)
  return (
    <div className="stack ornament-author">
      {author ? (
        <IdentityCard player={author} t={t} />
      ) : (
        <p>
          {item.authorName ? (
            <bdi>{item.authorName}</bdi>
          ) : (
            t('Имя игрока не сохранилось.', 'The player’s name wasn’t recorded.')
          )}
        </p>
      )}
      <div className="row ornament-story">
        <Bauble entry={entry} shape={item.shape} />
        <div className="grow">
          <h3>{entry.name}</h3>
          {distance && (
            <small>
              {t(
                `С тех пор ёлка выросла на ${distance}.`,
                `The tree has grown by ${distance} since then.`,
              )}
            </small>
          )}
        </div>
      </div>
      {author && (
        <button type="button" className="btn" disabled={!!visiting} onClick={() => visit(author.id)}>
          <FlipIcon className="ui-icon" name="my-tree" src={hud('my-tree')} />
          {self ? t('К своей ёлке', 'View my tree') : t('К ёлке игрока', 'Visit their tree')}
        </button>
      )}
    </div>
  )
}
