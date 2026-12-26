import { IdentityCard } from '../profile/Identity'
import { FlipIcon } from '../FlipIcon'
import { hud, meter } from '../session'
import { shapeNames } from './Bauble'
import { ArtVisibility } from './ArtVisibility'
import { Painting } from './PaintPreview'
import './ornament-author.css'

export default function OrnamentAuthor({ ctx, id, visit }) {
  const { world, players, me, t, treeLookup: lookup, visiting } = ctx
  const host = ctx.guest || world
  const item = host.items.find((i) => i.id === id)
  if (!item)
    return (
      <p role="status">
        {t('Этой игрушки уже нет на ёлке.', 'This ornament is no longer on the tree.')}
      </p>
    )

  // A nickname can change hands. Only the player's public id identifies their tree.
  const self = item.authorId === me.id
  const author = ctx.guest || (self ? me : players.find((p) => p.id === item.authorId))
  const entry = lookup(item)
  const grown = item.placedHeight > 0 ? host.height - item.placedHeight : 0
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
        <Painting ctx={ctx} entry={entry} item={item} shape={item.shape || 'classic'} />
        <div className="grow">
          <h3>
            {entry.name}
            {ctx.guest &&
              item.shape !== 'classic' &&
              shapeNames[item.shape] &&
              ' · ' + t(...shapeNames[item.shape])}
          </h3>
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
      {entry.painted && <ArtVisibility ctx={ctx} />}
      {author && !ctx.guest && (
        <button type="button" className="btn" disabled={!!visiting} onClick={() => visit(author.id)}>
          <FlipIcon className="ui-icon" name="my-tree" src={hud('my-tree')} />
          {self ? t('К своей ёлке', 'View my tree') : t('К ёлке игрока', 'Visit their tree')}
        </button>
      )}
    </div>
  )
}
