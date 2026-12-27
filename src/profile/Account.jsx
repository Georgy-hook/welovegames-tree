import React, { useRef, useState, useEffect } from 'react'
import { Upload, LogOut } from 'lucide-react'
import { art } from '../session'
import { NICK_MIN, NICK_MAX, nicknameInfo, limitNickname } from '../../shared/nickname.mjs'
import TwitchMark from './TwitchMark'
import ProfileTallies from './ProfileTallies'
import { IdentityCard } from './Identity'
import PhotoCrop from './PhotoCrop'

export function Profile({ ctx, draft }) {
  const { me, t, open, notify, act, twitchEnabled, shared, guest } = ctx
  const view = guest ? '?tree=' + encodeURIComponent(guest.id) : shared ? '?stream=1' : ''
  // Only keep locally edited fields. Otherwise another tab may have supplied a newer name.
  const [nameDraft, edit] = useState(draft?.name)
  const savedName = me.registered ? me.name : ''
  const name = nameDraft ?? savedName
  const { normalized, length, valid, unchanged } = nicknameInfo(name, savedName)
  function changeName(value) {
    const next = limitNickname(value, savedName, name)
    edit(next === savedName ? undefined : next)
  }
  const [avatar, pick] = useState(draft?.avatar)
  const [file, crop] = useState(null)
  const [busy, wait] = useState(false)
  const input = useRef()
  const upload = useRef()
  const form = useRef()
  const wasCropping = useRef(false)
  useEffect(() => {
    if (!file && wasCropping.current) upload.current?.focus()
    wasCropping.current = !!file
  }, [file])
  const changed = avatar !== undefined && avatar !== me.avatar
  const photoOnly = changed && !me.registered && !name.trim()
  const invalid = !photoOnly && !valid
  const preview = {
    ...me,
    name: normalized || me.name,
    avatar: avatar ?? me.avatar,
    style: changed && avatar ? { ...me.style, portrait: '' } : me.style,
  }
  async function save(e) {
    e.preventDefault()
    if (busy || invalid) return
    wait(true)
    try {
      await act({
        type: 'profile',
        ...(photoOnly || (changed && unchanged) ? {} : { name: normalized }),
        ...(changed ? { avatar } : {}),
        ...(changed && avatar ? { style: { portrait: '' } } : {}),
      })
      if (!form.current) return
      open(null)
      notify(t('Профиль сохранён', 'Profile saved'))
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
    <form ref={form} aria-busy={busy} className="stack account-form" onSubmit={save}>
      <IdentityCard player={preview} t={t} profile />
      <ProfileTallies me={me} t={t} />
      <div className="account-tools">
        <button
          type="button"
          className="btn soft open-studio"
          disabled={busy}
          onClick={() => open('studio', { account: { name: nameDraft, avatar } })}
        >
          <img alt="" src={art('profile/f4')} className="ui-icon" />
          {t('Примерочная', 'Dressing room')}
        </button>
        <button
          ref={upload}
          type="button"
          className="textbtn"
          disabled={busy}
          onClick={() => input.current.click()}
        >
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
          {!changed && me.style.portrait && <img className="saved-photo" src={me.avatar} alt="" />}
          {changed ? t('Отменить смену фото', 'Undo photo change') : t('Убрать фото', 'Remove photo')}
        </button>
      )}
      {me.twitchName && me.twitchName !== savedName && (
        <small>
          Twitch · <bdi>{me.twitchName}</bdi>
        </small>
      )}
      <label className="account-nickname">
        <span>
          {t('Ник в игре', 'Display name')}
          {!(unchanged && length > NICK_MAX) && (
            <small aria-hidden="true" data-full={length >= NICK_MAX}>
              {length} / {NICK_MAX}
            </small>
          )}
        </span>
        <input
          className="field"
          placeholder={me.name}
          autoComplete="nickname"
          enterKeyHint="done"
          required={!photoOnly}
          disabled={busy}
          aria-invalid={invalid && !!name.length}
          aria-describedby={invalid && name.length ? 'nickname-error' : undefined}
          maxLength={Math.max(NICK_MAX * 3, savedName.length)}
          value={name}
          onChange={(e) => {
            if (e.nativeEvent.isComposing) edit(e.target.value)
            else changeName(e.target.value)
          }}
          onCompositionEnd={(e) => changeName(e.currentTarget.value)}
        />
      </label>
      {invalid && name.length > 0 && (
        <small id="nickname-error" role="status">
          {length < NICK_MIN || length > NICK_MAX
            ? t(
                `В нике должно быть от ${NICK_MIN} до ${NICK_MAX} символов.`,
                `Use ${NICK_MIN} to ${NICK_MAX} characters.`,
              )
            : t('Убери невидимые символы из ника.', 'Remove invisible characters from your name.')}
        </small>
      )}
      <button className="btn" disabled={busy || invalid}>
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
            <>
              <a className="btn twitch" href={'/auth/twitch' + view}>
                <TwitchMark />
                {t('Войти через Twitch', 'Sign in with Twitch')}
              </a>
              <small>
                {t(
                  'Игра получит ваш ID, ник и аватар Twitch. Вход в чат отдельный.',
                  'The game uses your Twitch ID, display name and avatar. Chat has its own sign-in.',
                )}
              </small>
            </>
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
          disabled={busy}
          onClick={async () => {
            wait(true)
            try {
              if (
                !(await fetch('/api/logout', { method: 'POST', signal: AbortSignal.timeout(9000) })).ok
              )
                throw Error()
              location.reload()
            } catch {
              wait(false)
              notify(t('Не удалось выйти. Попробуйте ещё раз.', 'Could not sign out. Try again.'))
            }
          }}
        >
          <LogOut size={18} />
          {t('Выйти', 'Sign out')}
        </button>
      )}
    </form>
  )
}
