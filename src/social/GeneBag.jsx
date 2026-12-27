import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, Trash2 } from 'lucide-react'
import {
  GRAFT_LIMIT,
  GENE_VIAL_LIMIT,
  graftCount,
  graftPreview,
  graftStatus,
} from '../../shared/genes.mjs'
import { art } from '../session'
import { Portrait } from '../profile/Identity'
import GeneHelp from './GeneHelp'
import GenePreview, { TraitPicker } from './GenePreview'
import './gene-bag.css'

function Actions({ ctx, vial, trait, blocked }) {
  const { me, t, act, open, notify } = ctx
  const [confirm, ask] = useState('')
  const [busy, setBusy] = useState(false)
  const root = useRef(null)
  const pending = useRef(false)
  useEffect(() => {
    if (!confirm) return
    const box = root.current
    const panel = box.closest('.dialog')
    function cancel(event) {
      if (event.detail === 'click' || event.defaultPrevented) return
      event.preventDefault()
      if (!pending.current) ask('')
    }
    panel?.addEventListener('cancel', cancel)
    box.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    return () => panel?.removeEventListener('cancel', cancel)
  }, [confirm])
  async function apply() {
    if (pending.current || !confirm) return
    pending.current = true
    setBusy(true)
    try {
      if (confirm === 'graft') {
        await act({ type: 'graft', id: vial.id, trait, preview: graftPreview(me, vial, trait) })
        open('genetics', vial.id)
      } else {
        await act({ type: 'discardGene', id: vial.id })
        notify(t('Шприц удалён', 'Syringe discarded'))
      }
    } catch {
      // The session reports rejected or stale previews.
      ask('')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const remove = t('Удалить шприц', 'Discard syringe')
  const graft = t('Привить', 'Graft')
  return (
    <div ref={root} className="vial-actions">
      {confirm ? (
        <>
          <small role="status">
            {confirm === 'graft'
              ? t(
                  `Привить гены от ${vial.name}? Отменить нельзя. Прививка ${graftCount(me) + 1} из ${GRAFT_LIMIT}.`,
                  `Graft genes from ${vial.name}? This is permanent. Grafts left afterwards — ${GRAFT_LIMIT - graftCount(me) - 1}.`,
                )
              : t(
                  `Удалить шприц от ${vial.name} насовсем?`,
                  `Permanently discard the syringe from ${vial.name}?`,
                )}
          </small>
          <button autoFocus type="button" className="btn soft" disabled={busy} onClick={() => ask('')}>
            {t('Отмена', 'Cancel')}
          </button>
          <button
            type="button"
            className="btn"
            disabled={busy}
            data-vial-confirm={confirm}
            onClick={(event) => {
              if (event.detail <= 1) apply()
            }}
          >
            {confirm === 'graft' ? graft : t('Удалить', 'Discard')}
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="vial-trash"
            data-vial-discard
            aria-label={remove}
            title={remove}
            onClick={() => ask('discardGene')}
          >
            <Trash2 size={18} />
          </button>
          {blocked ? (
            <small>
              {blocked === 'GRAFT_FULL'
                ? t('У ёлки уже три прививки', 'Your tree already has three grafts')
                : t('Эти признаки уже есть', 'Your tree already has these traits')}
            </small>
          ) : (
            <button type="button" className="btn" data-vial-graft onClick={() => ask('graft')}>
              <img alt="" src={art('syringe')} width="28" height="28" />
              {graft}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function Vial({ ctx, vial }) {
  const { t, me } = ctx
  const [trait, pick] = useState('all')
  const blocked = graftStatus(me, vial, trait)
  return (
    <div className="vial-trial">
      <GenePreview ctx={ctx} vial={vial} trait={trait} />
      <div className="vial-options">
        <TraitPicker {...{ ctx, vial, trait, pick }} />
        <Actions key={trait + graftPreview(me, vial, trait)} {...{ ctx, vial, trait, blocked }} />
      </div>
    </div>
  )
}

export default function GeneBag({ ctx, initialId, onPick, chooseFirst = true }) {
  const { t, me, players } = ctx
  const vials = me.geneVials || []
  const [id, pick] = useState(null)
  // A stale notification must never offer to graft a different syringe.
  const target = id == null && initialId
  const selected = id ?? initialId
  const vial = selected ? vials.find((v) => v.id === selected) : chooseFirst ? vials[0] : null
  const missing = target && !vial
  const applied = missing && me.geneHistory?.some((entry) => entry.id === target)
  const destination = useRef(null)
  useLayoutEffect(() => {
    const node = destination.current
    if (!node) return
    // Let the modal take its initial focus before revealing the nested list row.
    queueMicrotask(() => {
      if (!node.isConnected || destination.current !== node) return
      node.focus({ preventScroll: true })
      node.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    })
  }, [target, missing])
  return (
    <section className="vial-bag">
      <div className="vial-title">
        <strong>
          {t('Шприцы с генами', 'Gene syringes')} · {vials.length}/{GENE_VIAL_LIMIT}
        </strong>
        <GeneHelp label={t('Как привить гены?', 'How do I graft genes?')}>
          {t(
            'Выберите шприц и примерьте один признак или все сразу. Примерка бесплатна. Шприц хранится в рюкзаке, пока вы его не используете или не удалите.',
            'Choose a syringe and try one trait or all of them for free. It stays in your bag until you use or discard it.',
          )}
          <br />
          {t(
            'Каждая прививка занимает одно из трёх мест. Отменить её нельзя.',
            'Each graft uses one of three slots and is permanent.',
          )}
        </GeneHelp>
      </div>
      {missing && (
        <div className="vial-empty" ref={destination} tabIndex={-1} data-vial-missing={target}>
          <span role="status">
            {applied
              ? t('Гены из этого шприца уже привиты.', 'These genes have already been grafted.')
              : t('Этого шприца больше нет в рюкзаке.', 'This syringe is no longer in your bag.')}
          </span>
          {applied && (
            <button
              type="button"
              className="btn soft"
              data-vial-history={target}
              onClick={() => ctx.open('genetics', target)}
            >
              {t('Показать прививку', 'View graft')}
            </button>
          )}
        </div>
      )}
      {vials.length > 0 && (
        <div className="vial-list" role="group" aria-label={t('От кого', 'From')}>
          {vials.map((v) => {
            const player = players?.find((p) => p.id === v.from)
            return (
              <button
                type="button"
                title={v.name}
                data-vial={v.id}
                ref={target === v.id ? destination : undefined}
                data-vial-target={target === v.id || undefined}
                aria-pressed={vial?.id === v.id}
                onClick={() => {
                  pick(v.id)
                  onPick?.(v.id)
                }}
                key={v.id}
              >
                {player ? (
                  <Portrait player={player} lazy />
                ) : (
                  <img alt="" width="34" height="34" src={art('syringe')} />
                )}
                <bdi>{v.name}</bdi>
                {vial?.id === v.id && <Check size={16} aria-hidden="true" />}
              </button>
            )
          })}
        </div>
      )}
      {vial && <Vial ctx={ctx} key={vial.id} vial={vial} />}
      {!vials.length && !missing && (
        <div className="vial-empty">
          <img alt="" src={art('syringe')} width="60" height="60" />
          <span>
            {me.geneAuction
              ? t(
                  'Здесь появятся подарки друзей и покупки с аукциона.',
                  'Gifts from friends and auction purchases will appear here.',
                )
              : t('Здесь появятся шприцы от друзей.', 'Syringes from friends will appear here.')}
          </span>
        </div>
      )}
    </section>
  )
}
