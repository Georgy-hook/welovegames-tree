import { useEffect, useState } from 'react'
import { Check, Clock3, Trophy, Eye } from 'lucide-react'
import { WORLD_TREE } from '../../shared/ornaments.mjs'
import { MUTAGEN_CHANCE, mutationFor } from '../../shared/world-lab.mjs'
import { Mini, Timer } from '../social/Common'
import './world-lab.css'

export default function WorldLab({ ctx, initial, preview }) {
  const offset = ctx.clockOffset ?? 0
  const { lab } = ctx
  const until = lab.phase === 'done' ? lab.nextAt : lab.endsAt
  // Re-evaluate the phase at the deadline even on a quiet server.
  const [, wake] = useState(0)
  useEffect(() => {
    const ms = until - Date.now() - offset
    if (!until || ms <= 0 || lab.phase === 'done') return
    const id = setTimeout(() => wake((n) => n + 1), ms + 20)
    return () => clearTimeout(id)
  }, [until, offset, lab.phase])
  return (
    <Round
      key={lab.round}
      ctx={ctx}
      lab={lab}
      until={until}
      offset={offset}
      preview={preview}
      initial={initial?.round === lab.round ? initial.key : null}
    />
  )
}

function Round({ ctx, lab, until, offset, initial, preview }) {
  const { t, me, status, open, act } = ctx
  const { round, phase, donated, goal, options, votes, outcome, winner } = lab
  const collect = phase === 'collect'
  const vote = phase === 'vote'
  const done = phase === 'done'
  const online = status === 'online'
  const waiting = !done && until > 0 && until <= Date.now() + offset
  const gave = me.donatedRound === round
  const ballot = me.ballot?.round === round && me.ballot.key
  const [picked, pick] = useState(vote ? initial : null)
  const [busy, setBusy] = useState(false)
  // Hold all three previews at the same growth stage throughout a busy round.
  const [height] = useState(ctx.world.height)
  const total = Object.values(votes).reduce((sum, n) => sum + n, 0)
  const collectingDoses = collect || outcome === 'expired'
  const amount = collectingDoses ? donated : total
  const chosen = ballot || (vote && picked)
  const tryOn = picked || ballot || options[0]
  const name = (key) => {
    if (key === 'keep') return t('Оставить как есть', 'Keep the current tree')
    const form = mutationFor(key)
    return t(form.ru, form.en)
  }
  const twitchRequired = me.labTwitchOnly && !me.twitch
  const eligible = !twitchRequired && me.registered && me.height >= 120
  const canAct = online && !busy && !waiting && eligible
  const canVote = canAct && vote && !ballot
  const canDonate = canAct && collect && !gave && me.mutagen === true

  async function submit() {
    if ((!canDonate && !(canVote && picked)) || (until && Date.now() + offset >= until)) return
    setBusy(true)
    try {
      await act(canDonate ? { type: 'labDonate', round } : { type: 'labVote', round, key: picked })
    } catch {
      // The session shows the localized error. Keep the choice available for retry.
    } finally {
      setBusy(false)
    }
  }

  function message() {
    if (done) {
      if (outcome === 'won')
        return t('Победила ёлка «', 'The winning tree is “') + name(winner) + t('»!', '”!')
      const reason = {
        expired: t('Не хватило доз.', 'Too few doses.'),
        short: t('Не хватило голосов.', 'Too few votes.'),
        tie: t('Ничья.', 'It’s a tie.'),
        kept: t('Решили оставить ёлку как есть.', 'The current tree won the vote.'),
      }
      return reason[outcome] + ' ' + t('Все дозы вернулись к игрокам.', 'Everyone got their doses back.')
    }
    if (!online) return t('Ждём подключения к игре…', 'Reconnecting to the game…')
    if (waiting) return t('Ждём итогов от сервера…', 'Waiting for the server…')
    if (collect && gave)
      return t(
        'Доза принята. Как только соберём остальные, можно будет голосовать.',
        'Your dose is in. Voting opens as soon as the others contribute.',
      )
    if (vote && ballot) return t('Ваш голос за «', 'You voted for “') + name(ballot) + t('».', '”.')
    if (twitchRequired)
      return ctx.twitchEnabled
        ? t(
            'Для участия в этом эфире войдите через Twitch в профиле.',
            'Sign in with Twitch from your profile to join this round.',
          )
        : t(
            'Участие доступно через Twitch. Вход временно недоступен.',
            'This round requires Twitch. Sign-in is temporarily unavailable.',
          )
    if (!me.registered)
      return t(
        'Чтобы участвовать, выберите ник или войдите через Twitch.',
        'Choose a nickname or sign in with Twitch to join.',
      )
    if (me.height < 120)
      return t('Сначала подкормите свою ёлку хотя бы раз.', 'Feed your own tree at least once to join.')
    if (collect)
      return me.mutagen
        ? t(
            'У вас есть доза мутагена. Шприц уже в комплекте.',
            'Your dose is ready. The injector is included.',
          )
        : t(
            `Шанс найти мутаген при подкормке своей ёлки — ${MUTAGEN_CHANCE}%.`,
            `Each feed gives you a ${MUTAGEN_CHANCE}% chance to find mutagen.`,
          )
    return picked
      ? t('Изменить голос после подтверждения нельзя.', 'Your vote is final once confirmed.')
      : t(
          'Примерку видите только вы. Подтвердите свой выбор, чтобы проголосовать.',
          'Only you see the preview. Confirm your choice to vote.',
        )
  }

  function option(key) {
    const selected = chosen === key
    const won = winner === key || (key === 'keep' && outcome === 'kept')
    const keep = key === 'keep'
    const count = votes[key] ?? 0
    const share = total ? (100 * count) / total : 0
    const percent = share > 0 && share < 1 ? '<1' : share > 99 && share < 100 ? '>99' : Math.round(share)
    const Tag = vote ? 'button' : 'div'
    return (
      <Tag
        key={key}
        className="wl-option"
        data-lab-option={key}
        data-selected={selected || undefined}
        data-winner={won || undefined}
        {...(vote && {
          type: 'button',
          disabled: busy || waiting,
          'aria-pressed': selected,
          'aria-label': canVote ? undefined : t('Примерить · ', 'Preview · ') + name(key),
          onClick: () => (canVote ? pick(key) : preview(key)),
        })}
      >
        {!keep && <Mini seed={WORLD_TREE.seed} height={height} {...mutationFor(key).genome} />}
        <b>{name(key)}</b>
        {won ? <Trophy aria-hidden="true" /> : selected && <Check aria-hidden="true" />}
        {!collectingDoses && (
          <span className="wl-share" style={{ '--share': share + '%' }}>
            {count} · {percent}%
          </span>
        )}
      </Tag>
    )
  }
  return (
    <section className="world-lab" data-phase={phase} aria-busy={busy}>
      <div className="wl-score">
        <img src="/art/syringe.webp" width="46" height="46" alt="" />
        <div>
          <div className="wl-row">
            <b>
              {collectingDoses ? t('Собрано доз', 'Doses') : t('Голоса', 'Votes')} {amount}
              {(collectingDoses || amount < goal) && ' / ' + goal}
            </b>
            {!!until && (
              <span role="timer">
                <Clock3 size={15} />
                <Timer until={until} offset={offset} />
              </span>
            )}
          </div>
          <div className="wl-bar">
            <i style={{ width: Math.min(100, (100 * amount) / goal) + '%' }} />
          </div>
          <small>
            {done
              ? t('До нового сбора', 'Next round in')
              : collect
                ? until
                  ? t('До конца сбора', 'Collection ends in')
                  : t(
                      'Первая доза запустит сбор на 10 минут.',
                      'The first dose starts a 10-minute countdown.',
                    )
                : t('До конца голосования', 'Voting ends in')}
          </small>
        </div>
      </div>
      <div
        className="wl-options"
        role="group"
        aria-label={t('Варианты общей ёлки', 'Shared tree options')}
      >
        {options.map(option)}
        {!collectingDoses && option('keep')}
      </div>
      {vote && (
        <button
          type="button"
          className="wl-try"
          data-lab-try={tryOn}
          disabled={busy || waiting}
          onClick={() => preview(tryOn)}
        >
          <Eye size={18} aria-hidden="true" />
          {t('Примерить на общей ёлке', 'Preview on the shared tree')}
        </button>
      )}
      <p role="status">{message()}</p>
      <div className="wl-actions">
        {!done && (twitchRequired ? ctx.twitchEnabled : !me.registered) ? (
          <button className="btn" onClick={() => open('profile')}>
            {t('В профиль', 'Open profile')}
          </button>
        ) : collect && !gave && eligible && me.mutagen ? (
          <button className="btn" data-lab-donate disabled={!canDonate} onClick={submit}>
            {busy ? t('Отправляем…', 'Sending…') : t('Внести дозу', 'Contribute a dose')}
          </button>
        ) : (
          vote &&
          !ballot &&
          eligible && (
            <button className="btn" data-lab-vote disabled={!canVote || !picked} onClick={submit}>
              {busy
                ? t('Отправляем…', 'Sending…')
                : picked
                  ? t('Голосую за «', 'Vote for “') + name(picked) + t('»', '”')
                  : t('Подтвердить голос', 'Confirm vote')}
            </button>
          )
        )}
        <button className="btn soft" data-to-tree onClick={() => open(null)}>
          {t('К ёлке', 'Back to tree')}
        </button>
      </div>
      {!done && (
        <small className="wl-rules">
          {collect &&
            t(
              'С каждого по одной дозе. Когда соберём все, откроем голосование на 2 минуты. ',
              'One dose per player. When all doses are in, voting opens for 2 minutes. ',
            )}
          {t('Нужно голосов — ', 'Minimum votes · ')}
          {goal}.{' '}
          {t(
            'Если ёлка не изменится, всем вернём мутаген.',
            'If the tree stays the same, everyone gets their dose back.',
          )}
        </small>
      )}
    </section>
  )
}
