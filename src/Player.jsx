import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ExternalLink, Play, RefreshCw, Send, Square } from 'lucide-react'
import { art } from './session'
import { HOURLY_COINS } from '../shared/draw.mjs'
import { motionAllowed } from './motion'
import { StyledName } from './profile/Identity'
import './chat-guide.css'
import './player-motion.css'
export { Profile } from './profile/Account'

export function Guide({ ctx: { t, open, replayGuide, reduced } }) {
  const [{ page, direction }, go] = useState({ page: 0, direction: 1 })
  const [playing, play] = useState(!reduced)
  const [failed, fail] = useState(false)
  const tips = [
    [
      t('Подкормите ёлку', 'Feed your tree'),
      t(
        'Одна подкормка даёт 10 см вашей ёлке и ёлке чата WELOVEGAMES. Каждый час можно забрать игрушку в подарок.',
        'Feeding your tree adds 10 cm to both your tree and the WELOVEGAMES chat tree. Claim a free ornament every hour.',
      ),
      'food',
    ],
    [
      t('Выберите ветку', 'Pick a branch'),
      t(
        'Нажмите «Нарядить» и выберите игрушку. Тесно? Нажмите «Сюда». Приближайте ёлку колёсиком или двумя пальцами.',
        'Tap Decorate, pick a toy, then tap a branch or Here. Zoom with the wheel or two fingers. Tap the star to change it.',
      ),
      'bag',
    ],
    [
      t('Где взять монеты', 'Earn coins'),
      t(
        `В мини-играх нажмите на книгу за правилами. Джойстик включает кнопки. В магазине каждый час дают ${HOURLY_COINS} монет и билет.`,
        `Tap the book for rules or the joystick for controls. The shop gives ${HOURLY_COINS} coins and a ticket every hour.`,
      ),
      'games',
    ],
    [
      t('Ёлки друзей', 'Meet the neighbors'),
      t(
        'На общей ёлке нажмите на игрушку, чтобы узнать автора. Копии отправляйте из рюкзака. Дарите игрушки в «Лидерах».',
        'Tap a shared ornament to see who hung it. Send a copy from your bag. Give gifts in Rankings.',
      ),
      'friend',
    ],
  ]
  const last = tips.length - 1
  const step = React.useCallback(
    (direction) => {
      go((current) => {
        const page = current.page + direction
        return page < 0 || page > last ? current : { page, direction }
      })
    },
    [last],
  )
  useEffect(() => {
    if (reduced) play(false)
  }, [reduced])
  useEffect(() => {
    function turn(e) {
      if (e.isComposing || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
      e.preventDefault()
      step(e.key === 'ArrowRight' ? 1 : -1)
    }
    document.addEventListener('keydown', turn)
    return () => document.removeEventListener('keydown', turn)
  }, [step])
  const [title, body, icon] = tips[page]
  const gif = '/guide/' + t('', 'en-') + (page + 1) + '.gif'
  const broken = failed === gif
  const label = broken
    ? t('Загрузить ещё раз', 'Try again')
    : playing
      ? t('Скрыть анимацию', 'Hide animation')
      : t('Показать анимацию', 'Show animation')
  return (
    <div className="stack guide-pages" style={{ '--turn': direction }}>
      <div className="guide-media">
        {playing && !broken ? (
          <img key={gif} className="guide" src={gif} alt="" onError={() => fail(gif)} />
        ) : (
          <img key={icon} className="guide still" src={art(icon)} alt="" />
        )}
        <button
          type="button"
          className="guide-motion"
          title={label}
          aria-label={label}
          onClick={() => {
            fail(false)
            play(!playing || broken)
          }}
        >
          {broken ? (
            <RefreshCw size={17} />
          ) : playing ? (
            <Square size={14} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" />
          )}
        </button>
      </div>
      <div className="guide-copy" aria-live="polite" aria-atomic="true">
        <div className="duck-replay-row">
          <h3 key={icon}>{title}</h3>
          <button
            type="button"
            className="duck-replay"
            data-duck-replay=""
            onClick={replayGuide}
            aria-label={t('Подсказки Ути на ёлке', 'Ducky’s guide on the tree')}
          >
            <img src="/guide/duck.webp" alt="" />
            {t('Подсказки Ути', 'Ask Ducky')}
          </button>
        </div>
        <p key={page}>{body}</p>
      </div>
      <div className="spread guide-actions">
        <button className="textbtn" onClick={() => (page ? step(-1) : open(null))}>
          {page ? t('Назад', 'Back') : t('Пропустить', 'Skip')}
        </button>
        <small key={page}>
          {page + 1} / {tips.length}
        </small>
        <button className="btn" onClick={() => (page === last ? open(null) : step(1))}>
          {page === last ? t('К ёлке', 'Play') : t('Дальше', 'Next')}
        </button>
      </div>
    </div>
  )
}

// Use the server's normalized Unicode length, including for pasted text.
function lengthOf(value) {
  return [...value.normalize('NFKC').trim().replace(/\s+/gu, ' ')].length
}

function insertEmote(draft, start, end, code) {
  const left = draft.slice(0, start)
  const right = draft.slice(end)
  const prefix = left && !/\s$/.test(left) ? left + ' ' : left
  const result = prefix + code + (/^\s/.test(right) ? '' : ' ')
  return { text: result + right, cursor: result.length }
}

function Emote({ entry, code, inPicker }) {
  const [failed, fail] = useState(null)
  const src = failed === entry.image ? entry.staticImage : entry.image
  if (!src || failed === src || (failed && failed === entry.staticImage))
    return <span className="emote-code">{code}</span>
  return <img alt={inPicker ? '' : code} title={code} src={src} onError={() => fail(src)} />
}

function TwitchChat({ t, day }) {
  const [attempt, retry] = useState(0)
  const [online, connect] = useState(navigator.onLine)
  const refresh = useRef(null)
  useEffect(() => {
    const update = () => {
      const button = refresh.current
      if (!navigator.onLine && button === document.activeElement)
        button.closest('.chat-body').querySelector('.switch [aria-pressed=true]')?.focus()
      connect(navigator.onLine)
    }
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  const src =
    'https://www.twitch.tv/embed/welovegames/chat?parent=' +
    encodeURIComponent(location.hostname) +
    (day ? '' : '&darkpopout')
  return (
    <>
      {online ? (
        <iframe key={attempt} title="Twitch WELOVEGAMES" className="twitch-chat" src={src} />
      ) : (
        <div className="twitch-chat twitch-offline" role="status">
          {t(
            'Нет сети. Чат Twitch откроется после подключения.',
            'Offline. Twitch chat will reopen when you reconnect.',
          )}
        </div>
      )}
      <div className="spread twitch-tools">
        <a
          className="textbtn"
          href={'https://www.twitch.tv/popout/welovegames/chat' + (day ? '' : '?darkpopout')}
          target="_blank"
          rel="noreferrer"
        >
          <span>
            {t('Открыть чат WELOVEGAMES', 'Open WELOVEGAMES chat')} <ExternalLink size={15} />
          </span>
          <small>
            {t(
              'Чтобы писать, войдите на Twitch отдельно.',
              'Sign in separately on Twitch to send messages.',
            )}
          </small>
        </a>
        <button
          className="textbtn"
          ref={refresh}
          disabled={!online}
          aria-label={t('Перезагрузить чат Twitch', 'Reload Twitch chat')}
          title={t('Перезагрузить чат Twitch', 'Reload Twitch chat')}
          onClick={() => retry((n) => n + 1)}
        >
          <RefreshCw size={18} />
        </button>
      </div>
    </>
  )
}

// The draft outlives the dock, without rerendering the entire game for each keystroke.
export function createDraft() {
  let value = ''
  const listeners = new Set()
  return {
    subscribe(callback) {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
    read: () => value,
    write(next) {
      value = typeof next === 'function' ? next(value) : next
      for (const refresh of listeners) refresh()
    },
  }
}

const Message = React.memo(function Message({ m, mine, style, t, open, emotes }) {
  return (
    <div className={'chat-msg' + (mine ? ' mine' : '') + (m.text.length > 100 ? ' long' : '')}>
      <button onClick={() => (mine ? open.current('profile') : open.current('social', m.playerId))}>
        <StyledName player={{ name: m.name, style }} t={t} />
      </button>{' '}
      <bdi>
        {m.text.split(/(\s+)/).map((token, i) => {
          const entry = emotes.get(token)
          return entry ? <Emote key={i} entry={entry} code={token} /> : token
        })}
      </bdi>
    </div>
  )
})

export function Chat({
  ctx: { t, chat, me, act, open, day, world, catalog, chatState, players, status, reduced },
}) {
  const { twitch, tab, draft: editor, pending, wait, seen, unread, occluded } = chatState
  const draft = React.useSyncExternalStore(editor.subscribe, editor.read)
  const input = editor.write
  const panel = useRef(open)
  useLayoutEffect(() => {
    panel.current = open
  }, [open])
  const authors = useMemo(() => new Map((players || []).map((p) => [p.id, p])), [players])
  const [picking, setPicker] = useState(false)
  const [following, follow] = useState(true)
  const field = useRef(null)
  const picker = useRef(null)
  const log = useRef(null)
  const cursor = useRef(null)
  const [visible, show] = useState(!document.hidden)
  const emotes = useMemo(() => {
    const map = new Map()
    for (const entry of catalog) {
      if (entry.hidden || !entry.key.startsWith('twitch_')) continue
      const code = entry.name.replace(/ ✦$/, '')
      // The newest ID wins for a reused name. In chat, keep its animated variant.
      if (entry.animated || !map.get(code)?.animated) map.set(code, entry)
    }
    return map
  }, [catalog])
  const messages = useMemo(
    () =>
      chat.map((m) => (
        <Message
          key={m.id}
          m={m}
          mine={m.playerId === me.id}
          style={(m.playerId === me.id ? me : authors.get(m.playerId))?.style}
          t={t}
          open={panel}
          emotes={emotes}
        />
      )),
    [chat, me.id, me.style, authors, t, emotes],
  )
  const count = lengthOf(draft)
  const offline = status && status !== 'online'
  const active = !twitch && !picking && visible && !occluded
  const last = chat.at(-1)?.id
  const previousLast = useRef(last)
  useLayoutEffect(() => {
    // Animate only a live arrival at the bottom, never the history or a remounted dock.
    const changed = previousLast.current !== last
    previousLast.current = last
    if (!changed || !last || reduced || !active || !following || !motionAllowed()) return
    const bubble = log.current?.querySelector('.chat-msg:last-child')
    if (!bubble) return
    bubble.dataset.arriving = ''
    const clear = () => delete bubble.dataset.arriving
    bubble.addEventListener('animationend', clear)
    return () => {
      bubble.removeEventListener('animationend', clear)
      clear()
    }
  }, [last, reduced, active, following])

  useEffect(() => {
    const update = () => show(!document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])
  useLayoutEffect(() => {
    if (!active || !following || !log.current) return
    const el = log.current
    const jump = () => {
      if (!el.clientHeight) return
      el.scrollTop = el.scrollHeight
      if (last) seen?.(last)
    }
    jump()
    let initialHeight = el.clientHeight
    let initialContent = el.scrollHeight
    const resize = new ResizeObserver(() => {
      if (initialHeight === el.clientHeight && initialContent === el.scrollHeight) return
      initialHeight = el.clientHeight
      initialContent = el.scrollHeight
      jump()
    })
    resize.observe(el)
    resize.observe(el.firstElementChild)
    return () => resize.disconnect()
  }, [active, following, last, seen])
  useLayoutEffect(() => {
    if (picking) {
      const grid = picker.current
      const button = grid.querySelector('button:not(:disabled)')
      if (!button) {
        grid.focus()
        return
      }
      button.focus()
      const resize = new ResizeObserver(() => {
        const current = document.activeElement
        if (grid.contains(current)) current.scrollIntoView({ block: 'nearest' })
      })
      resize.observe(grid)
      resize.observe(button)
      return () => resize.disconnect()
    } else if (cursor.current !== null && field.current) {
      field.current.focus()
      field.current.setSelectionRange(cursor.current, cursor.current)
      cursor.current = null
    }
  }, [picking])
  const choices = picking
    ? [...emotes].map(([code, entry]) => {
        const el = field.current
        const result = insertEmote(
          draft,
          el?.selectionStart ?? draft.length,
          el?.selectionEnd ?? draft.length,
          code,
        )
        return { code, entry, result, disabled: lengthOf(result.text) > 200 }
      })
    : []
  async function send(e) {
    e.preventDefault()
    if (!count || count > 200 || pending || offline) return
    wait(true)
    setPicker(false)
    follow(true)
    try {
      await act({ type: 'chat', text: draft })
      // Preserve newer edits if an acknowledgement is late.
      input((current) => (current === draft ? '' : current))
    } catch {
      // The session reports the error. Leave the draft available for retry.
    } finally {
      wait(false)
    }
  }
  return (
    <div
      className="stack chat-body"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && picking && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          setPicker(false)
          field.current?.focus()
        }
      }}
    >
      <div className="chat-tabs">
        <div className="switch">
          <button
            aria-pressed={!twitch}
            onClick={() => {
              tab(false)
              follow(true)
              setPicker(false)
            }}
          >
            {t('Игра', 'Game')} · {world.online}
            {unread && !active && (
              <span className="chat-dot" role="img" aria-label={t('Новые сообщения', 'New messages')} />
            )}
          </button>
          <button
            aria-pressed={twitch}
            onClick={() => {
              setPicker(false)
              tab(true)
            }}
          >
            Twitch
          </button>
        </div>
        {!twitch && !picking && !following && (
          <button
            className="chat-latest"
            onClick={() => {
              follow(true)
              log.current?.focus({ preventScroll: true })
            }}
          >
            <ArrowDown size={16} /> {unread ? t('Новые сообщения', 'New messages') : t('Вниз', 'Latest')}
          </button>
        )}
      </div>
      {twitch ? (
        <TwitchChat t={t} day={day} />
      ) : (
        <>
          <button
            type="button"
            className="chat-skip textbtn"
            onClick={() => {
              setPicker(false)
              field.current?.focus()
            }}
          >
            {t('К полю сообщения', 'Jump to message field')}
          </button>
          <div className="chat-history">
            <section
              ref={log}
              className="chat-log"
              role="log"
              aria-label={t('Сообщения игроков', 'Player messages')}
              tabIndex={0}
              inert={picking}
              onScroll={(e) => {
                const el = e.currentTarget
                if (el.clientHeight && active)
                  follow(el.scrollHeight - el.scrollTop - el.clientHeight < 16)
              }}
            >
              <div className="messages">
                {!chat.length && (
                  <div className="blank">
                    <img src={art('snowman')} alt="" width="90" />
                    <h3>{t('Кто тут?', 'Anyone here?')}</h3>
                    <small>{t('Поздоровайтесь с соседями!', 'Say hi to the neighbors!')}</small>
                  </div>
                )}
                {messages}
              </div>
            </section>
            {picking && (
              <div
                ref={picker}
                className="emote-grid"
                role="group"
                tabIndex={-1}
                aria-label={t('Выберите смайлик', 'Choose an emote')}
                onKeyDown={(e) => {
                  if (
                    !['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)
                  )
                    return
                  const buttons = Array.from(e.currentTarget.querySelectorAll('button'))
                  const at = buttons.indexOf(e.target)
                  if (at < 0) return
                  const columns = getComputedStyle(e.currentTarget).gridTemplateColumns.split(' ').length
                  const shift = {
                    ArrowLeft: -1,
                    ArrowRight: 1,
                    ArrowUp: -columns,
                    ArrowDown: columns,
                    Home: 1,
                    End: -1,
                  }[e.key]
                  let index = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : at + shift
                  while (buttons[index]?.disabled) index += shift
                  e.preventDefault()
                  buttons[index]?.focus()
                }}
              >
                {choices.every((c) => c.disabled) && (
                  <small role="status">
                    {t(
                      'Сократите сообщение, чтобы добавить смайлик.',
                      'Shorten your message to add an emote.',
                    )}
                  </small>
                )}
                {choices.map(({ code, entry, result, disabled }) => (
                  <button
                    type="button"
                    key={code}
                    title={code}
                    aria-label={code}
                    disabled={disabled}
                    onClick={() => {
                      cursor.current = result.cursor
                      input(result.text)
                      setPicker(false)
                    }}
                  >
                    <Emote entry={entry} code={code} inPicker />
                  </button>
                ))}
              </div>
            )}
          </div>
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
              aria-invalid={count > 200}
              placeholder={offline ? t('Нет связи', 'Offline') : t('Сообщение…', 'Message…')}
              value={draft}
              maxLength={1024}
              onChange={(e) => {
                input(e.target.value)
                setPicker(false)
              }}
              onFocus={() => setPicker(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault()
              }}
            />
            <button
              className="btn"
              disabled={pending || !count || count > 200 || offline}
              onPointerDown={(e) => {
                if (document.activeElement === field.current) e.preventDefault()
              }}
              aria-label={t('Отправить', 'Send')}
            >
              <Send size={20} />
            </button>
          </form>
          {(offline || count >= 180) && (
            <small className="chat-limit" role="status">
              {offline ? t('Нет связи с игрой', 'Game disconnected') : null}
              {count >= 180 && <span>{count} / 200</span>}
            </small>
          )}
        </>
      )}
    </div>
  )
}
