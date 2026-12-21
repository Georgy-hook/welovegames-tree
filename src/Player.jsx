import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, Upload, Send, LogOut } from 'lucide-react'
import { art, fallback } from './session'

import { IdentityCard, StyledName } from './profile/Identity'
import PhotoCrop from './profile/PhotoCrop'

export function Profile({ ctx, draft }) {
  const { me, t, open, notify, act, twitchEnabled } = ctx
  const [name, edit] = useState(draft?.name ?? (me.registered ? me.name : ''))
  const [avatar, pick] = useState(draft?.avatar)
  const [file, crop] = useState(null)
  const [busy, wait] = useState(false)
  const input = useRef()
  const changed = avatar !== undefined && avatar !== me.avatar
  const photoOnly = changed && !me.registered && !name.trim()
  const preview = {
    ...me,
    name: name.trim() || me.name,
    avatar: avatar ?? me.avatar,
    style: changed ? { ...me.style, portrait: '' } : me.style,
  }
  async function save(e) {
    e.preventDefault()
    if (busy || (!photoOnly && name.trim().length < 2)) return
    wait(true)
    try {
      await act({
        type: 'profile',
        ...(photoOnly ? {} : { name }),
        ...(changed ? { avatar, style: { portrait: '' } } : {}),
      })
      if (!me.registered && !photoOnly) open('guide')
      else {
        open(null)
        notify(t('Профиль сохранён', 'Profile saved'))
      }
    } catch {
    } finally {
      wait(false)
    }
  }
  if (file)
    return (
      <PhotoCrop
        {...{ t, file, notify }}
        onCancel={() => crop(null)}
        onApply={(data) => {
          pick(data)
          crop(null)
        }}
      />
    )
  return (
    <form className="stack account-form" onSubmit={save}>
      <IdentityCard player={preview} t={t} />
      <div className="account-tools">
        <button
          type="button"
          className="btn soft open-studio"
          disabled={busy}
          onClick={() => open('studio', { account: { name, avatar } })}
        >
          <img alt="" src={art('profile/f4')} className="ui-icon" />
          {t('Примерочная', 'Dressing room')}
        </button>
        <button type="button" className="textbtn" disabled={busy} onClick={() => input.current.click()}>
          <Upload size={17} />
          {t('Загрузить фото', 'Upload photo')}
        </button>
        <input
          hidden
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            crop(e.target.files[0] || null)
            e.target.value = ''
          }}
        />
      </div>
      {(changed || preview.avatar) && (
        <button
          className="textbtn clear-photo"
          type="button"
          onClick={() => pick(changed ? undefined : '')}
          disabled={busy}
        >
          {changed ? t('Отменить смену фото', 'Undo photo change') : t('Убрать фото', 'Remove photo')}
        </button>
      )}
      {me.twitch && <small>Twitch · {me.twitchName}</small>}
      <label>
        {t('Ник в игре', 'Display name')}
        <input
          className="field"
          placeholder={me.name}
          autoComplete="nickname"
          enterKeyHint="done"
          required={!photoOnly}
          minLength={2}
          maxLength={24}
          value={name}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <button className="btn" disabled={busy || (!photoOnly && name.trim().length < 2)}>
        {photoOnly
          ? t('Сохранить фото', 'Save photo')
          : me.registered
            ? t('Сохранить', 'Save')
            : t('Войти по нику', 'Play with this name')}
      </button>
      {!me.twitch ? (
        <>
          <small>
            {t(
              'Без Twitch прогресс доступен только в этом браузере.',
              'Without Twitch your progress stays in this browser.',
            )}
          </small>
          {twitchEnabled ? (
            <a className="btn twitch" href="/auth/twitch">
              {t('Войти через Twitch', 'Sign in with Twitch')}
            </a>
          ) : (
            <small>
              {t('Вход через Twitch пока не настроен.', 'Twitch sign-in hasn’t been set up yet.')}
            </small>
          )}
        </>
      ) : (
        <button
          className="textbtn"
          type="button"
          onClick={async () => {
            if ((await fetch('/api/logout', { method: 'POST' })).ok) location.reload()
          }}
        >
          <LogOut size={18} />
          {t('Выйти', 'Sign out')}
        </button>
      )}
      <div className="spread stats">
        <span>
          {t('Голоса', 'Votes')} · {me.votes}
        </span>
        <span>
          {t('Вклад', 'Points')} · {me.contribution}
        </span>
      </div>
    </form>
  )
}

export function Guide({ ctx: { t, open, me } }) {
  const [page, go] = useState(0)
  const tips = [
    [
      t('Подкормите ёлку', 'Feed your tree'),
      t(
        'На старте у вас три подкормки и три игрушки. Каждая подкормка добавит 10 см вашей ёлке и общей. Иногда меняется цвет хвои!',
        'You start with three bags of plant food and three ornaments. Each bag adds 10 cm to both trees. The needles might even change color!',
      ),
    ],
    [
      t('Выберите ветку', 'Pick a branch'),
      t(
        'Нажмите «Нарядить», выберите игрушку и укажите место на ёлке. Раз в час забирайте подарок. Нажмите на звезду, чтобы сменить верхушку.',
        'Tap Decorate, pick an ornament and tap a branch. Claim an hourly gift. Tap the star to change your topper.',
      ),
    ],
    [
      t('Заработайте монеты', 'Earn coins'),
      t(
        'Сыграйте в любую мини-игру. Нажмите на джойстик, чтобы показать или скрыть кнопки. На выигрыш купите подкормку или смайлик.',
        'Pick any mini-game. Tap the joystick to show or hide the controls. Spend your winnings on plant food or an emote.',
      ),
    ],
    [
      t('Загляните к соседям', 'Meet the neighbors'),
      t(
        'Найдите друга в рейтинге, подарите игрушку или предложите обмен генами. На общую ёлку можно повесить копию любой своей игрушки.',
        'Find friends in Rankings to send a gift or offer a gene trade. You can also add a copy of each ornament to the shared tree.',
      ),
    ],
  ]
  useEffect(() => {
    localStorage.setItem('guide-' + me.id, '1')
  }, [])
  return (
    <div className="stack guide-pages">
      <img className="guide" src={'/guide/' + t('', 'en-') + (page + 1) + '.gif'} alt={tips[page][0]} />
      <div className="guide-copy" aria-live="polite" aria-atomic="true">
        <h3>{tips[page][0]}</h3>
        <p>{tips[page][1]}</p>
      </div>
      <div className="spread guide-actions">
        <button className="textbtn" onClick={() => (page ? go(page - 1) : open(null))}>
          {page ? t('Назад', 'Back') : t('Пропустить', 'Skip')}
        </button>
        <small>{page + 1} / 4</small>
        <button className="btn" onClick={() => (page === 3 ? open(null) : go(page + 1))}>
          {page === 3 ? t('К ёлке', 'Play') : t('Дальше', 'Next')}
        </button>
      </div>
    </div>
  )
}

export function Chat({ ctx: { t, chat, me, act, open, day, world, catalog, chatState, players } }) {
  const authors = useMemo(() => new Map((players || []).map((p) => [p.id, p])), [players])
  const [picking, setPicker] = useState(false)
  const field = useRef(null)
  const picker = useRef(null)
  const emotes = useMemo(() => {
    const map = new Map()
    for (const entry of catalog) {
      if (entry.hidden || !entry.key.startsWith('twitch_')) continue
      const code = entry.name.replace(/ ✦$/, '')
      if (entry.animated || !map.has(code)) map.set(code, entry)
    }
    return map
  }, [catalog])
  function append(code) {
    const value = (draft.trimEnd() + ' ' + code + ' ').trimStart()
    if (value.length > 200) return
    input(value)
    setPicker(false)
    field.current?.focus()
  }
  function richText(text) {
    return text.split(/(\s+)/).map((token, i) => {
      const emote = emotes.get(token)
      return emote ? (
        <img key={i} src={emote.image} alt={token} title={token} onError={fallback} />
      ) : (
        token
      )
    })
  }
  const { twitch, tab, draft, input, pending, wait } = chatState
  const log = useRef()
  const follow = useRef(true)
  useEffect(() => {
    if (picking && !twitch) picker.current?.querySelector('button:not(:disabled)')?.focus()
  }, [picking, twitch])
  useEffect(() => {
    const el = log.current
    if (el && follow.current && !picking) el.scrollTop = el.scrollHeight
  }, [chat, twitch, picking])
  useEffect(() => {
    const el = log.current
    if (!el || !window.ResizeObserver) return
    const resize = new ResizeObserver(() => {
      if (el.clientHeight && follow.current) el.scrollTop = el.scrollHeight
    })
    resize.observe(el)
    return () => resize.disconnect()
  }, [twitch])
  async function send(e) {
    e.preventDefault()
    if (!draft.trim() || pending) return
    wait(true)
    try {
      follow.current = true
      await act({ type: 'chat', text: draft })
      // Keep any text entered while waiting for the server.
      input((current) => (current === draft ? '' : current))
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <div
      className="stack chat-body"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && picking && !twitch && !event.nativeEvent.isComposing) {
          event.preventDefault()
          setPicker(false)
          field.current?.focus()
        }
      }}
    >
      <div className="switch">
        <button
          aria-pressed={!twitch}
          onClick={() => {
            follow.current = true
            tab(false)
          }}
        >
          {t('Игра', 'Game')} · {world.online}
        </button>
        <button aria-pressed={twitch} onClick={() => tab(true)}>
          Twitch
        </button>
      </div>
      {twitch ? (
        <>
          <iframe
            title="Twitch WELOVEGAMES"
            className="twitch-chat"
            src={
              'https://www.twitch.tv/embed/welovegames/chat?parent=' +
              encodeURIComponent(location.hostname) +
              (day ? '' : '&darkpopout')
            }
          />
          <a
            className="textbtn"
            href="https://www.twitch.tv/popout/welovegames/chat"
            target="_blank"
            rel="noreferrer"
          >
            {t('Открыть на Twitch', 'Open on Twitch')}
            <ExternalLink size={16} />
          </a>
        </>
      ) : (
        <>
          <button type="button" className="chat-skip textbtn" onClick={() => field.current?.focus()}>
            {t('К полю сообщения', 'Jump to message field')}
          </button>
          <section
            ref={log}
            className="chat-log"
            role="log"
            aria-label={t('Сообщения игроков', 'Player messages')}
            tabIndex={0}
            onScroll={(e) => {
              const el = e.currentTarget
              if (el.clientHeight) follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
            }}
          >
            {!chat.length && (
              <div className="blank">
                <img src={art('snowman')} alt="" width="90" />
                <h3>{t('Кто тут?', 'Anyone here?')}</h3>
                <small>{t('Поздоровайтесь с соседями!', 'Say hi to the neighbors!')}</small>
              </div>
            )}
            {chat.map((m) => (
              <div key={m.id} className={'chat-msg' + (m.playerId === me.id ? ' mine' : '')}>
                <button
                  onClick={() => (m.playerId === me.id ? open('profile') : open('social', m.playerId))}
                >
                  <StyledName
                    player={{
                      name: m.name,
                      style: (m.playerId === me.id ? me : authors.get(m.playerId))?.style,
                    }}
                    t={t}
                  />
                </button>{' '}
                {richText(m.text)}
              </div>
            ))}
          </section>
          {picking && (
            <div
              ref={picker}
              className="emote-grid"
              role="group"
              aria-label={t('Выберите смайлик', 'Choose an emote')}
            >
              {[...emotes].map(([code, entry]) => (
                <button
                  type="button"
                  key={code}
                  title={code}
                  aria-label={code}
                  disabled={draft.trimEnd().length + code.length + (draft.trimEnd() ? 2 : 1) > 200}
                  onClick={() => append(code)}
                >
                  <img alt="" src={entry.image} onError={fallback} />
                </button>
              ))}
            </div>
          )}
          <form className="row chat-form" onSubmit={send}>
            {emotes.size > 0 && (
              <button
                className="chat-emotes"
                type="button"
                aria-expanded={picking}
                aria-label={t('Смайлики', 'Emotes')}
                onClick={() => {
                  setPicker(!picking)
                  if (picking) field.current?.focus()
                }}
              >
                <img alt="" src={art('face')} />
              </button>
            )}
            <input
              ref={field}
              enterKeyHint="send"
              autoComplete="off"
              className="field"
              aria-label={t('Сообщение', 'Message')}
              placeholder={t('Сообщение…', 'Message…')}
              value={draft}
              maxLength={200}
              onChange={(e) => input(e.target.value)}
            />
            <button
              className="btn"
              disabled={pending || !draft.trim()}
              onPointerDown={(e) => {
                if (document.activeElement === field.current) e.preventDefault()
              }}
              aria-label={t('Отправить', 'Send')}
            >
              <Send size={20} />
            </button>
          </form>
        </>
      )}
    </div>
  )
}
