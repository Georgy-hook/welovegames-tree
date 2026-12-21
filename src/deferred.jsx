import { useEffect, useState } from 'react'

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
      return (
        <div className="stack">
          <p role="alert">{russian ? 'Не удалось загрузить раздел.' : 'This section couldn’t load.'}</p>
          <button className="btn" onClick={() => setReady('loading')}>
            {russian ? 'Повторить' : 'Retry'}
          </button>
        </div>
      )
    }
    return (
      <p role="status" className="deferred-wait">
        {russian ? 'Загрузка…' : 'Loading…'}
      </p>
    )
  }
  Panel.preload = load
  return Panel
}
