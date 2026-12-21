import React, { useEffect, useRef, useState } from 'react'
import { ExternalLink, Upload, Send, LogOut } from 'lucide-react'
import { art } from './session'

async function photoURL(file) {
  if (!file || file.size > 10 * 1024 * 1024 || !/^image\/(webp|jpeg|png)$/.test(file.type)) throw Error()
  const bmp = await createImageBitmap(file, { resizeWidth: 256, resizeQuality: 'high' })
  if (bmp.height > 4096) {
    bmp.close()
    throw Error()
  }
  const canvas = document.createElement('canvas'),
    s = Math.min(bmp.width, bmp.height)
  canvas.width = canvas.height = 192
  canvas.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, 192, 192)
  bmp.close()
  return canvas.toDataURL('image/webp', 0.88)
}
export function Profile({ ctx }) {
  const { me, t, open, notify, act, twitchEnabled } = ctx
  const [name, edit] = useState(me.registered ? me.name : ''),
    [avatar, pick] = useState(),
    [busy, wait] = useState(false)
  const input = useRef()
  async function save(e) {
    e.preventDefault()
    wait(true)
    try {
      await act({ type: 'profile', name, avatar })
      if (!me.registered) open('guide')
      else {
        notify(t('Профиль сохранён', 'Profile saved'))
        open(null)
      }
    } catch {
    } finally {
      wait(false)
    }
  }
  async function upload(e) {
    if (!e.target.files[0]) return
    wait(true)
    try {
      pick(await photoURL(e.target.files[0]))
    } catch {
      notify(t('Нужен PNG, JPG или WebP до 10 МБ', 'Choose a PNG, JPG or WebP under 10 MB'))
    } finally {
      wait(false)
      e.target.value = ''
    }
  }
  return (
    <form className="stack" onSubmit={save}>
      <div className="row user-photo">
        <img alt="" src={(avatar ?? me.avatar) || art('avatar')} />
        <div className="stack">
          <button type="button" className="textbtn" onClick={() => input.current.click()}>
            <Upload size={19} />
            {t('Загрузить фото', 'Upload photo')}
          </button>
          {(avatar ?? me.avatar) && (
            <button type="button" className="textbtn" onClick={() => pick('')}>
              {t('Убрать фото', 'Remove photo')}
            </button>
          )}
        </div>
        <input
          hidden
          ref={input}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={upload}
        />
      </div>
      {me.twitch && <small>Twitch · {me.twitchName}</small>}
      <label>
        {t('Ник в игре', 'Display name')}
        <input
          className="field"
          placeholder={me.name}
          required
          minLength={2}
          maxLength={24}
          value={name}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <button className="btn" disabled={busy || name.trim().length < 2}>
        {me.registered ? t('Сохранить', 'Save') : t('Войти по нику', 'Play with this name')}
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
        'Нажмите «Нарядить», выберите игрушку и укажите место на ёлке. Раз в час у вас появляется бесплатная игрушка.',
        'Tap Decorate, pick an ornament and tap a branch. Get a free ornament every hour.',
      ),
    ],
    [
      t('Заработайте монеты', 'Earn coins'),
      t(
        'За пары, снежки и змейку дают монеты. Купите подкормку в магазине или откройте коробку с сюрпризом.',
        'Play a round of pairs, snowballs or snake. Spend your coins on plant food or a mystery box.',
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
    <div className="stack">
      <img className="guide" src={'/guide/' + t('', 'en-') + (page + 1) + '.gif'} alt={tips[page][0]} />
      <h3>{tips[page][0]}</h3>
      <p>{tips[page][1]}</p>
      <div className="spread">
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

export function Chat({ ctx: { t, chat, me, act, open, day, world } }) {
  const [twitch, tab] = useState(location.search.includes('stream=1')),
    [draft, input] = useState(''),
    [pending, wait] = useState(false)
  const log = useRef()
  useEffect(() => {
    const el = log.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat, twitch])
  async function send(e) {
    e.preventDefault()
    if (!draft.trim() || pending) return
    wait(true)
    try {
      await act({ type: 'chat', text: draft })
      input('')
    } catch {
    } finally {
      wait(false)
    }
  }
  return (
    <div className="stack">
      <div className="switch">
        <button aria-pressed={!twitch} onClick={() => tab(false)}>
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
          <section ref={log} className="chat-log" role="log">
            {!chat.length && (
              <div className="blank">
                <img src={art('snowman')} alt="" width="90" />
                <h3>{t('Кто тут?', 'Anyone here?')}</h3>
                <small>{t('Поздоровайтесь с соседями!', 'Say hi to the neighbors!')}</small>
              </div>
            )}
            {chat.map((m) => (
              <div key={m.id} className="chat-msg">
                <button
                  onClick={() => (m.playerId === me.id ? open('profile') : open('social', m.playerId))}
                >
                  {m.name}
                </button>{' '}
                {m.text}
              </div>
            ))}
          </section>
          <form className="row chat-form" onSubmit={send}>
            <input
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
