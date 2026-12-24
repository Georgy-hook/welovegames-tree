export async function fetchTree(id, signal) {
  const response = await fetch('/api/tree/' + encodeURIComponent(id), { signal })
  if (!response.ok) throw Error('TREE')
  const json = await response.json()
  if (json.id !== id || !Array.isArray(json.items) || !Number.isSafeInteger(json.treeRevision))
    throw Error('TREE')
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
  let request, timer, deadline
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
    fetchTree(id, active.signal).then(finish, () => finish())
  }
  function visibility() {
    unschedule()
    schedule(0)
  }
  document.addEventListener('visibilitychange', visibility)
  return {
    update(current, revision) {
      const wasListed = listed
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
      unschedule()
      clearTimeout(deadline)
      request?.abort()
      document.removeEventListener('visibilitychange', visibility)
    },
  }
}
