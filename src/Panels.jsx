import React, { useEffect, useRef } from 'react'
import { ArrowLeft, ChevronRight, ExternalLink, Code2 } from 'lucide-react'
import { art } from './session'
import { PadSwitch } from './games/PadSwitch'

export function Modal({ title, close, kind, t, children }) {
  const box = useRef(null)
  useEffect(() => {
    const before = document.activeElement,
      el = box.current
    const background = [...el.parentElement.parentElement.children].filter(
      (n) => n !== el.parentElement && !n.inert && !n.classList.contains('toast'),
    )
    el.focus({ preventScroll: true })
    if (kind === 'games' && el.matches(':focus-visible'))
      el.querySelector('.wg-choice:not(:disabled)')?.focus({ preventScroll: true })
    for (const node of background) node.inert = true
    function key(e) {
      if (e.isComposing || e.defaultPrevented) return
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
      if (e.key !== 'Tab') return
      const all = [
        ...el.querySelectorAll(
          'button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),summary,iframe',
        ),
      ].filter(
        (n) =>
          n.tabIndex >= 0 && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden',
      )
      if (!all.length) return
      if (!el.contains(document.activeElement)) {
        e.preventDefault()
        all[e.shiftKey ? all.length - 1 : 0].focus()
      } else if (e.shiftKey && (document.activeElement === all[0] || document.activeElement === el)) {
        e.preventDefault()
        all.at(-1).focus()
      } else if (!e.shiftKey && document.activeElement === all.at(-1)) {
        e.preventDefault()
        all[0].focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      for (const node of background) node.inert = false
      before?.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <div
      className={'shade modal-' + kind}
      onClick={(e) => {
        if (e.target === e.currentTarget && !box.current?.querySelector('.wg-round')) close()
      }}
    >
      <section
        className="dialog"
        ref={box}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="modalHeading"
      >
        <header className="spread">
          <h2 id="modalHeading">{title}</h2>
          <button className="close" onClick={close} aria-label={t('Закрыть', 'Close')}>
            <img alt="" src={art('close')} />
          </button>
        </header>
        {children}
      </section>
    </div>
  )
}
export function Menu({ ctx }) {
  const { t, open, day, theme, lang, language, world } = ctx
  const github = import.meta.env.VITE_GITHUB_URL
  return (
    <div className="stack">
      <div className="switch">
        <button aria-pressed={!day} onClick={() => theme(false)}>
          <img src={art('moon')} alt="" />
          {t('Ночь', 'Night')}
        </button>
        <button aria-pressed={day} onClick={() => theme(true)}>
          <img src={art('sun')} alt="" />
          {t('День', 'Day')}
        </button>
      </div>
      <div className="switch">
        <button aria-pressed={lang === 'ru'} onClick={() => language('ru')}>
          Русский
        </button>
        <button aria-pressed={lang === 'en'} onClick={() => language('en')}>
          English
        </button>
      </div>
      <PadSwitch pad={ctx.pad} togglePad={ctx.togglePad} t={t} />
      <nav className="menulist">
        <button onClick={ctx.shareLink}>
          <img src={art('link')} alt="" />
          {ctx.shared ? t('Ссылка для эфира', 'Stream link') : t('Ссылка на ёлку', 'Tree link')}
          <ChevronRight />
        </button>
        {[
          ['profile', t('Профиль', 'Profile'), 'profile'],
          ['cup', t('Лидеры', 'Rankings'), 'social'],
          ['lab', t('Обмен генами', 'Gene offers'), 'social', 'offers'],
          ['book', t('Как играть', 'How to play'), 'guide'],
          ['shield', t('Правила и приватность', 'Rules and privacy'), 'about'],
        ].map(([Icon, label, k, tab]) => (
          <button key={label} onClick={() => open(k, tab)}>
            <img src={art(Icon)} alt="" />
            {label}
            <ChevronRight />
          </button>
        ))}
        {github ? (
          <a href={github} target="_blank" rel="noreferrer">
            <Code2 />
            GitHub
            <ExternalLink />
          </a>
        ) : (
          <span>
            <Code2 />
            {t('GitHub · код пока не опубликован', 'GitHub · source not published yet')}
          </span>
        )}
      </nav>
      <small>
        {t('Онлайн', 'Online')} · {world.online} ·{' '}
        {new Date().toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}
      </small>
      <small>{t('Игра для конкурса ИИ-работ WELOVEGAMES', 'Made for the WELOVEGAMES AI contest')}</small>
    </div>
  )
}
export function About({ ctx: { t, open } }) {
  return (
    <div className="stack reading">
      <button className="textbtn" onClick={() => open('menu')}>
        <ArrowLeft size={17} />
        {t('Меню', 'Menu')}
      </button>
      <h3 className="row">
        <img alt="" src="/welovegames.png" width="36" height="36" />
        {t('Ёлки чата', 'Chat Trees')} · WELOVEGAMES
      </h3>
      <p>
        {t(
          'Игра для конкурса ИИ-работ WELOVEGAMES. Мы использовали ИИ для кода, иллюстраций и текстов. Все монеты и предметы игровые. Их нельзя обменять на деньги.',
          'Built for the WELOVEGAMES contest with AI-assisted code, illustrations and writing. Coins and items have no cash value.',
        )}
      </p>
      <h3>{t('Правила', 'Rules')}</h3>
      <p>
        {t(
          'Не спамьте, не оскорбляйте игроков и не выдавайте себя за других. Не публикуйте личные данные. За три часа можно подарить три игрушки и украсть одну. Украсть могут даже игрушку с ветки. Обмен генами проходит только с согласия получателя.',
          'No spam, harassment, impersonation or sharing personal information. Every three hours you can give away three ornaments and steal one. Even ornaments on branches can be stolen. The recipient must approve a gene trade.',
        )}
      </p>
      <h3>{t('Что видно другим', 'What others see')}</h3>
      <p>
        {t(
          'Ваш ник, аватар, ёлку, место в рейтинге и сообщения видят другие игроки. В игровом чате храним последние 50 сообщений. Ник и аватар могут попасть в эфир. Чат Twitch открывается отдельно и работает по правилам Twitch.',
          'Your name, avatar, tree, rank and messages are visible to other players and may appear on stream. We keep the last 50 game chat messages. The embedded Twitch chat follows Twitch’s rules.',
        )}
      </p>
      <h3>{t('Вход и сохранение', 'Signing in and saving')}</h3>
      <p>
        {t(
          'Сервер хранит профиль, прогресс и обмены. В браузере сохраняются настройки и cookie сеанса на 30 дней. Если очистить cookie, доступ к гостевой ёлке пропадёт. Twitch передаёт игре ID, публичный ник и аватар. Игра не отправляет сообщения в Twitch от вашего имени.',
          'The server stores profiles, progress and trades. Your browser saves settings and a 30-day session cookie. Clearing cookies removes guest access. Twitch sign-in shares your ID, public name and avatar. The game never posts to Twitch on your behalf.',
        )}
      </p>
      <p>
        {t(
          'Смайлики загружаются с серверов Twitch. При этом Twitch получает ваш IP-адрес.',
          'Emotes load from Twitch servers, which receive your IP address.',
        )}
      </p>
      <a
        className="textbtn"
        href="https://www.twitch.tv/p/en/legal/privacy-notice/"
        target="_blank"
        rel="noreferrer"
      >
        {t('Приватность на Twitch', 'Twitch privacy notice')} <ExternalLink size={16} />
      </a>
    </div>
  )
}
