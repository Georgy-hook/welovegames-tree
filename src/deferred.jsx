import { useEffect, useState } from 'react'

function LoadFailure({ russian, retry }) {
  const [outdated, setOutdated] = useState(false)
  useEffect(() => {
    // A module import in an old tab keeps pointing at the old hashed URL.
    // Check only on an actual failure, never force a reload over unsent drafts.
    const entry = document.querySelector('script[type="module"][src^="/assets/"]')
    if (!entry) return
    const controller = new AbortController()
    fetch('/', { cache: 'no-store', signal: controller.signal })
      .then((response) => response.ok && response.text())
      .then((html) => {
        const src = html && html.match(/<script[^>]+src="(\/assets\/index-[\w-]+\.js)"/)?.[1]
        if (src && !controller.signal.aborted) setOutdated(src !== entry.getAttribute('src'))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])
  return (
    <div className="stack">
      <p role="alert">
        {outdated
          ? russian
            ? 'Игра обновилась. Сохраните черновики перед обновлением страницы.'
            : 'The game has been updated. Save your drafts before reloading.'
          : russian
            ? 'Не удалось загрузить раздел. Проверьте подключение и повторите попытку.'
            : 'This section couldn’t load. Check your connection and try again.'}
      </p>
      <button type="button" className="btn" onClick={retry}>
        {russian ? 'Повторить' : 'Retry'}
      </button>
      {outdated && (
        <button type="button" className="btn soft" onClick={() => location.reload()}>
          {russian ? 'Обновить страницу' : 'Reload page'}
        </button>
      )}
    </div>
  )
}

// Start fetching on intent, without delaying the first frame of the tree.
// Load failures stay inside the dialog. A late import never reopens a closed panel.
export function deferred(importer, name = 'default') {
  let Component, pending
  function load() {
    return (pending ??= importer().then(
      (module) => (Component = module[name]),
      () => {
        pending = null
        return null
      },
    ))
  }
  function Panel(props) {
    const [ready, setReady] = useState(() => (Component ? 'ready' : 'loading'))
    useEffect(() => {
      if (ready !== 'loading') return
      let live = true
      load().then((component) => {
        if (live) setReady(component ? 'ready' : 'failed')
      })
      return () => {
        live = false
      }
    }, [ready])
    if (ready === 'ready') return <Component {...props} />
    const russian = (props.ctx?.lang ?? props.lang) === 'ru'
    if (ready === 'failed') {
      return <LoadFailure russian={russian} retry={() => setReady('loading')} />
    }
    if (props.loadingView) return props.loadingView
    return (
      <p role="status" className="deferred-wait">
        {russian ? 'Загрузка…' : 'Loading…'}
      </p>
    )
  }
  Panel.preload = load
  return Panel
}
