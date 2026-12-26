// Associate the validator only with the list it described. A visit never
// keeps a separate cache of past players or puts transport fields in React.
const tags = new WeakMap()

export async function fetchTree(id, signal, items) {
  const known = tags.get(items)
  const sent = known && known.id === id ? known.tag : undefined
  const response = await fetch('/api/tree/' + encodeURIComponent(id), {
    signal,
    headers: sent ? { 'If-Tree-Items': sent } : undefined,
  })
  if (!response.ok) throw Error('TREE')
  const json = await response.json()
  if (signal?.aborted || json.id !== id || !Number.isSafeInteger(json.treeRevision)) throw Error('TREE')
  const tag = response.headers?.get('X-Tree-Items')
  if (sent && !Object.hasOwn(json, 'items')) {
    // A proxy can strip a header. Retry once without a condition rather
    // than combining an unverified list with the new tree.
    if (tag !== sent) return fetchTree(id, signal)
    json.items = items
    return json
  }
  if (!Array.isArray(json.items)) throw Error('TREE')
  if (json.items.length && tag && /^[A-Za-z0-9_-]{43}$/.test(tag)) tags.set(json.items, { id, tag })
  return json
}

// Recheck identity at commit time too. React can apply a queued update after
// a more recent visit, a return home, or a switch to another tree.
export function nextGuest(current, tree) {
  return current?.id === tree.id && current.treeRevision < tree.treeRevision ? tree : current
}

// One subscription per visible owner and connection. A stream of revisions
// raises the target without aborting the current download or resetting the
// coalescing timer. Publish useful intermediate snapshots on slow networks.
export function watchGuestTree(id, publish) {
  let applied = 0
  let wanted = 0
  let listed = true
  let closed = false
  let request, timer, deadline, items
  const needed = () => !listed || wanted > applied

  function unschedule() {
    clearTimeout(timer)
    timer = null
  }
  function schedule(delay) {
    if (!closed && !request && timer == null && !document.hidden && needed())
      timer = setTimeout(refresh, delay)
  }
  function refresh() {
    timer = null
    if (closed || document.hidden || request || !needed()) return
    const active = new AbortController()
    request = active
    const finish = (tree) => {
      if (closed || request !== active) return
      clearTimeout(deadline)
      request = null
      const newer = tree && tree.treeRevision > applied
      if (newer) {
        applied = tree.treeRevision
        items = tree.items
        publish(tree)
      }
      // Catch up promptly while making progress. Back off on errors, old
      // snapshots and visits via a link before the player joins the roster.
      schedule(newer && wanted > applied ? 120 : 4000)
    }
    deadline = setTimeout(() => {
      active.abort()
      finish()
    }, 8000)
    fetchTree(id, active.signal, items).then(finish, () => finish())
  }
  function visibility() {
    unschedule()
    schedule(0)
  }
  document.addEventListener('visibilitychange', visibility)
  return {
    update(current, revision, visibleItems) {
      const wasListed = listed
      if (current >= applied && visibleItems) items = visibleItems
      applied = Math.max(applied, current)
      listed = revision != null
      if (listed) wanted = Math.max(wanted, revision)
      if (!needed() || (!wasListed && listed)) unschedule()
      // The first HTTP visit is already fresh. If the owner isn't in the
      // roster yet, don't immediately repeat that identical request.
      schedule(wanted > applied ? 120 : 4000)
    },
    close() {
      closed = true
      items = undefined
      unschedule()
      clearTimeout(deadline)
      request?.abort()
      document.removeEventListener('visibilitychange', visibility)
    },
  }
}
