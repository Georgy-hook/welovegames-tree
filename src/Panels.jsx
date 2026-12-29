import React, { useEffect, useRef, useLayoutEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, ExternalLink, Copy, Check } from 'lucide-react'
import { art, hud } from './session'
import { InboxButton } from './social/AuctionAlerts'
import { motionAllowed } from './motion'
import { PadSwitch } from './games/PadSwitch'
import SettingToggle from './SettingToggle'
import { CloseIcon, FlipIcon } from './FlipIcon'
import './github-banner.css'

export function Modal({ title, close, kind, t, tools, children }) {
  const box = useRef(null)
  const latest = useRef(close)
  latest.current = close
  const down = useRef(false)
  const leaving = useRef(false)
  useLayoutEffect(() => {
    if (!['parade', 'about', 'auctionAlerts', 'social'].includes(kind)) return
    const dialog = box.current
    const resize = new ResizeObserver(() => {
      const target = dialog.querySelector(
        kind === 'social' ? '.gene-auction :focus-visible' : ':focus-visible',
      )
      target?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    })
    resize.observe(dialog)
    return () => resize.disconnect()
  }, [kind])

  function dismiss(event) {
    const el = box.current
    if (!el || el.querySelector(':is(.studio,.account-form)[aria-busy=true]')) return
    const request = new CustomEvent('cancel', { cancelable: true, detail: event?.type || 'escape' })
    if (leaving.current || !el.dispatchEvent(request)) return
    // Navigation and keyboard dismissal are synchronous. A tap can finish the
    // return stroke, without keeping an extra copy of a live form or game.
    if (
      !motionAllowed() ||
      !el.animate ||
      !event?.detail ||
      event.type !== 'click' ||
      el.querySelector('.wg-round')
    ) {
      latest.current()
      return
    }
    const shade = el.parentElement
    const origin = getComputedStyle(el).transform
    const fade = shade.animate([{ opacity: getComputedStyle(shade).opacity }, { opacity: 0 }], {
      duration: 120,
      easing: 'ease-in',
      fill: 'forwards',
    })
    el.animate([{ transform: origin }, { transform: 'translateY(12px) scale(.93)' }], {
      duration: 120,
      easing: 'ease-in',
      fill: 'forwards',
    })
    leaving.current = true
    el.inert = true
    shade.dataset.leaving = ''
    const finish = () => {
      if (el.isConnected && leaving.current) latest.current()
    }
    fade.finished.then(finish, finish)
  }
  useLayoutEffect(() => {
    const el = box.current
    const shade = el.parentElement
    const host = shade.parentElement
    const before = document.activeElement
    const hidden = new Set()
    if (motionAllowed() && host.contains(before) && before.matches('button,a')) {
      const r = before.getBoundingClientRect()
      const x = (r.x + r.width / 2) / window.innerWidth - 0.5
      const y = (r.y + r.height / 2) / window.innerHeight - 0.5
      el.style.transformOrigin = 50 + x * 64 + '% ' + (50 + y * 64) + '%'
      el.style.setProperty('--launch-x', x * 52 + 'px')
      el.style.setProperty('--launch-y', y * 52 + 'px')
      el.style.setProperty('--launch-tilt', -x * 14 + 'deg')
    }
    function isolate() {
      for (const node of host.children) {
        if (node === shade || node.inert || node.matches('.toast,.offline')) continue
        node.inert = true
        hidden.add(node)
      }
    }
    if (!el.contains(before)) {
      el.focus({ preventScroll: true })
      if (kind === 'games' && el.matches(':focus-visible'))
        el.querySelector('.wg-choice:not(:disabled)')?.focus({ preventScroll: true })
    }
    isolate()
    const observer = new MutationObserver(isolate)
    observer.observe(host, { childList: true })
    function key(e) {
      if (leaving.current) {
        if (e.key === 'Tab' || e.key === 'Escape') e.preventDefault()
        return
      }
      if (e.defaultPrevented || e.isComposing) return
      if (e.key === 'Escape') {
        e.preventDefault()
        if (!e.repeat) dismiss()
        return
      }
      if (e.key !== 'Tab' || e.ctrlKey || e.altKey || e.metaKey) return
      const available = [
        ...el.querySelectorAll('button,a[href],input,select,textarea,summary,iframe,[tabindex]'),
        ...host.querySelectorAll(':scope > button.offline'),
      ].filter(
        (n) =>
          n.tabIndex >= 0 &&
          !n.matches(':disabled') &&
          !n.closest('[inert]') &&
          n.getClientRects().length &&
          getComputedStyle(n).visibility !== 'hidden',
      )
      e.preventDefault()
      if (!available.length) return el.focus()
      const i = available.indexOf(document.activeElement)
      const next =
        i < 0
          ? e.shiftKey
            ? available.length - 1
            : 0
          : (i + (e.shiftKey ? -1 : 1) + available.length) % available.length
      available[next].focus()
    }
    document.addEventListener('keydown', key)
    document.addEventListener('wlg:back', dismiss)
    return () => {
      leaving.current = false
      document.removeEventListener('keydown', key)
      document.removeEventListener('wlg:back', dismiss)
      observer.disconnect()
      // Drawer and character thumbnails stop competing with the selected
      // activity once the dialog is gone. Keep completed images in cache.
      if (kind === 'menu' || kind === 'parade')
        queueMicrotask(() => {
          if (el.isConnected) return
          for (const image of el.querySelectorAll('img')) {
            if (image.complete) continue
            image.removeAttribute('srcset')
            image.removeAttribute('src')
          }
        })
      for (const node of hidden) node.inert = false
      if (!el.contains(before) && before?.isConnected) before.focus?.({ preventScroll: true })
    }
  }, [])
  return (
    <div
      className={'shade modal-' + kind}
      onPointerDown={(e) => {
        down.current = e.currentTarget === e.target
      }}
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          down.current &&
          !box.current?.querySelector('.wg-round,.photo-crop')
        )
          dismiss(e)
        down.current = false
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
          <button type="button" className="close" onClick={dismiss} aria-label={t('Закрыть', 'Close')}>
            <CloseIcon />
          </button>
          {tools}
        </header>
        {children}
      </section>
    </div>
  )
}

function LocalStamp({ lang }) {
  const [stamp, set] = useState(Date.now)
  useEffect(() => {
    const refresh = () => set(Date.now())
    const handle = setTimeout(refresh, 60010 - (stamp % 60000))
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearTimeout(handle)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [stamp])
  return (
    <time dateTime={new Date(stamp).toISOString()}>
      {new Date(stamp).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  )
}
function Share({ ctx: { t, shared, guest, shareUrl } }) {
  const [state, change] = useState('')
  const field = useRef()
  const label = shared
    ? t('Ссылка для эфира', 'Stream link')
    : guest
      ? t('Ссылка на эту ёлку', 'Share this tree')
      : t('Ссылка на ёлку', 'Tree link')
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  useEffect(() => {
    if (state === 'manual') {
      field.current?.focus()
      field.current?.select()
    }
    if (state !== 'copied') return
    const id = setTimeout(() => change(''), 3600)
    return () => clearTimeout(id)
  }, [state])
  async function copy() {
    try {
      await navigator.clipboard.writeText(shareUrl)
      change('copied')
    } catch {
      change('manual')
    }
  }
  return (
    <>
      <button type="button" onClick={copy} className="share-tree">
        <FlipIcon name="link" src={art('link')} />
        {label}
        {state === 'copied' ? <Check size={18} /> : <Copy size={17} />}
      </button>
      {state && (
        <div className="share-feedback" role="status">
          {state === 'manual' ? (
            <>
              <label>
                {t('Скопируйте адрес', 'Copy this address')}
                <input
                  ref={field}
                  readOnly
                  type="text"
                  className="field"
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => e.target.select()}
                  value={shareUrl}
                />
              </label>
            </>
          ) : (
            <span>{t('Ссылка скопирована', 'Link copied')}</span>
          )}
          {loopback && (
            <small>
              {t(
                'Этот адрес открывается только на этом компьютере.',
                'This address works only on this computer.',
              )}
            </small>
          )}
        </div>
      )}
    </>
  )
}
export function Menu({ ctx }) {
  const { t, open, day, theme, lang, language, world } = ctx
  const github = import.meta.env.VITE_GITHUB_URL || 'https://github.com/Georgy-hook/welovegames-tree'
  const source = t('Исходный код игры', 'Game source code')
  const nightLabel = t('Ночь', 'Night')
  const dayLabel = t('День', 'Day')
  return (
    <div className="stack menu-layout">
      <div className="menu-preferences">
        <div className="switch" role="group" aria-label={t('Тема', 'Theme')}>
          <button aria-label={nightLabel} aria-pressed={!day} onClick={() => theme(false)}>
            <FlipIcon name="moon" src={hud('moon')} />
            <span>{nightLabel}</span>
          </button>
          <button aria-label={dayLabel} aria-pressed={day} onClick={() => theme(true)}>
            <FlipIcon name="sun" src={hud('sun')} />
            <span>{dayLabel}</span>
          </button>
        </div>
        <div className="switch" role="group" aria-label={t('Язык', 'Language')}>
          {[
            ['ru', 'Русский'],
            ['en', 'English'],
          ].map(([code, name]) => (
            <button
              key={code}
              lang={code}
              aria-label={name}
              aria-pressed={lang === code}
              onClick={() => language(code)}
            >
              <span aria-hidden="true" className="language-name">
                {Array.from(name, (letter, i) => (
                  <span key={i} style={{ '--letter': i }}>
                    {letter}
                  </span>
                ))}
              </span>
            </button>
          ))}
        </div>
        <PadSwitch pad={ctx.pad} togglePad={ctx.togglePad} t={t} />
        <SettingToggle
          className="motion-switch"
          icon={<FlipIcon name="snow" src={hud('snow')} />}
          data-motion-toggle
          aria-pressed={!ctx.reduced}
          disabled={ctx.systemReduced}
          onClick={ctx.toggleMotion}
        >
          {t('Анимации', 'Animations')}
          {ctx.systemReduced && <small>{t('Отключены в системе', 'Off in system settings')}</small>}
        </SettingToggle>
      </div>
      <nav className="menulist" aria-label={t('Разделы игры', 'Game menu')}>
        <Share ctx={ctx} />
        {[
          ['profile', t('Профиль', 'Profile'), 'profile'],
          ['cup', t('Лидеры', 'Rankings'), 'social'],
          ['lab', t('Обмен генами', 'Gene exchange'), 'social', 'offers'],
          ['snowman', t('Зимние сценки', 'Winter scenes'), 'parade'],
          ['book', t('Как играть', 'How to play'), 'guide'],
          ['shield', t('Правила и приватность', 'Rules and privacy'), 'about'],
        ].map(([Icon, label, k, tab]) => (
          <button
            key={k + (tab || '')}
            data-parade={k === 'parade' || undefined}
            onClick={() => open(k, tab)}
          >
            <FlipIcon name={Icon} src={art(Icon)} />
            {label}
            <ChevronRight />
          </button>
        ))}
        <InboxButton ctx={ctx} menu />
        <a
          className="github-banner"
          onTouchStart={(event) => event.currentTarget.setAttribute('data-pressed', '')}
          onTouchEnd={(event) => event.currentTarget.removeAttribute('data-pressed')}
          onTouchCancel={(event) => event.currentTarget.removeAttribute('data-pressed')}
          href={github}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={'GitHub · ' + source}
          aria-description={t('Откроется в новой вкладке', 'Opens in a new tab')}
        >
          <span className="github-scene" aria-hidden="true">
            <span className="github-village">
              <span className="github-house" />
              <span className="github-house" />
            </span>
            <span className="github-snow">
              {[0, 1, 2, 3, 4, 5, 0, 2].map((flake, index) => (
                <i
                  key={index}
                  className="github-flake"
                  style={{ backgroundImage: `url(/hud/flakes/${flake}.webp)` }}
                />
              ))}
            </span>
          </span>
          <span>
            <strong>GitHub</strong>
            <small>{source}</small>
          </span>
          <ExternalLink aria-hidden="true" />
        </a>
      </nav>
      <div className="menu-meta">
        <small>
          {t('Онлайн', 'Online')} · {world.online} · <LocalStamp lang={lang} />
        </small>
        <small>{t('Для конкурса ИИ-работ WELOVEGAMES', 'For the WELOVEGAMES AI contest')}</small>
      </div>
    </div>
  )
}
export function About({ ctx: { t, open, lang } }) {
  return (
    <div className="stack reading">
      <button className="textbtn" onClick={() => open('menu')}>
        <ArrowLeft size={17} />
        {t('Меню', 'Menu')}
      </button>
      <h3 className="row">
        <img alt="" src="/welovegames.png" width="36" height="36" />
        <span>WELOVEYOLKI</span>
      </h3>
      <p>
        {t(
          'Игра для конкурса ИИ-работ WELOVEGAMES. Мы использовали ИИ для кода, иллюстраций и текстов. Все монеты и предметы игровые. Их нельзя обменять на деньги.',
          'Built for the WELOVEGAMES contest with AI-assisted code, illustrations and writing. Coins and items have no cash value.',
        )}
      </p>
      <a
        className="broadcast-card"
        href={`/broadcast.html?lang=${lang}#layers`}
        target="_blank"
        rel="noopener noreferrer"
        aria-description={t('Откроется в новой вкладке', 'Opens in a new tab')}
      >
        <img
          src="/arcade/weloveyolki-small.webp"
          width="300"
          height="158"
          loading="lazy"
          decoding="async"
          alt=""
        />
        <span>
          <strong>{t('Заставка для эфира', 'Stream intro')}</strong>
          <small>{t('Настроить слои', 'Customize layers')}</small>
        </span>
        <ExternalLink size={16} aria-hidden="true" />
      </a>
      <h3>{t('Правила', 'Rules')}</h3>
      <p>
        {t(
          'Не спамьте, не оскорбляйте игроков и не выдавайте себя за других. Не публикуйте личные данные. За три часа можно подарить три игрушки и украсть одну. Украсть могут даже игрушку с ветки. Авторские шарики защищены от кражи. Шприцы с генами попадают в рюкзак. Только вы решаете, что прививать своей ёлке.',
          'No spam, harassment, impersonation or sharing personal information. Every three hours you can give away three ornaments and steal one. Even ornaments on branches can be stolen. Hand-painted ornaments are safe from theft. Gene syringes go in your bag. You decide what to graft onto your tree.',
        )}
      </p>
      <h3>{t('Что видно другим', 'What others see')}</h3>
      <p>
        {t(
          'Другие игроки видят ваш ник, аватар, ёлку, сообщения, место в рейтинге и лучшие результаты в мини-играх. На общей ёлке видно, кто повесил игрушку. При выборе мутации видны только общие итоги сбора и голосования. Всё это может попасть в эфир. В игровом чате храним последние 50 сообщений. Чат Twitch работает по правилам Twitch.',
          'Others can see your name, avatar, tree, rank, mini-game records, messages and the ornaments you hang on the shared tree. Mutation rounds show the total doses and vote counts only. These may appear on stream. We keep the last 50 game chat messages. Twitch chat follows Twitch’s rules.',
        )}
      </p>
      <p>
        {t(
          'Черновик рисунка остаётся в этом браузере. После покупки сервер хранит рисунок, а изображение доступно по прямой ссылке. Рисунок на ветке увидят гости, на общей ёлке его может увидеть весь чат.',
          'Drawing drafts stay in this browser. Once you buy the ornament, the server stores your art. Anyone with the image link can view it. Guests see it on your branches and the whole chat can see it on the community tree.',
        )}
      </p>
      <h3>{t('Вход и сохранение', 'Signing in and saving')}</h3>
      <p>
        {t(
          'Сервер хранит профиль, прогресс, список друзей, прививки и сделки. Браузер запоминает настройки и шесть последних ёлок, где вы побывали, включая высоту, оформление и номера игрушек. Cookie сеанса действует 30 дней. Если очистить cookie, доступ к гостевой ёлке пропадёт. Twitch передаёт игре ID, публичный ник и аватар. Игра не отправляет сообщения в Twitch от вашего имени.',
          'The server stores profiles, progress, friend lists, grafts and trades. Your browser saves your settings, a 30-day session cookie and the last six trees you visited, including their heights, appearance and ornament IDs. Clearing cookies removes guest access. Twitch sign-in shares your ID, public name and avatar. The game never posts to Twitch on your behalf.',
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
