// On a slow connection even "low" priority responses can already be in
// flight before a manual guest is requested. Limit only remote ornament art.
// Both the native image and its WebGL print can join the same request.
export function remoteQueue(slots, spacing = 0) {
  const jobs = new Map()
  const pending = new Set()
  let completed = 0,
    running = 0,
    priority = 0,
    scheduled = false,
    cooldown

  function drain() {
    scheduled = false
    for (const job of pending) {
      // A long download or repeated manual skips must not starve the tree.
      if (running >= (priority ? 1 : slots) || cooldown != null) return
      // A single stream of large animated images can still take half of
      // a narrow link. Space the starts only while a manual act is waiting.
      if (priority && spacing) {
        cooldown = setTimeout(() => {
          cooldown = undefined
          schedule()
        }, spacing)
      }
      pending.delete(job)
      running++
      job.live = true
      // A large animated WebP can share a narrow link with the initial
      // scenery for more than 12 s. Some decoders report dimensions only
      // at EOF, so also recognize progress in a crowded image queue.
      const initial = completed
      const crowded = pending.size >= slots
      job.timer = setTimeout(() => {
        if (jobs.get(job.url) !== job) return
        const progress = [...job.images].some((s) => s.started())
        if (progress || (crowded && completed > initial && job.url.includes('/animated/'))) {
          // One extension only. A stalled body must eventually free its slot.
          job.timer = setTimeout(() => finish(job, true), 12000)
        } else finish(job, true)
      }, 12000)
      for (const subscriber of job.images) subscriber.start()
    }
  }

  function schedule() {
    if (scheduled || !pending.size) return
    scheduled = true
    // Allow a complete React unmount to release its queue before starting
    // another tree or a frame belonging to an already skipped guest.
    queueMicrotask(drain)
  }

  function finish(job, expired = false) {
    // A timeout can synchronously start a replacement for the same URL.
    // Old cleanup callbacks must never free the replacement's slot.
    if (jobs.get(job.url) !== job) return
    jobs.delete(job.url)
    clearTimeout(job.timer)
    if (job.live) running--
    pending.delete(job)
    const remaining = [...job.images]
    job.images.clear()
    for (const s of remaining) s.detach()
    schedule()
    if (expired) for (const s of remaining) s.expire()
  }

  function load(image, url, onTimeout) {
    let job = jobs.get(url)
    if (!job) {
      job = { url, images: new Set() }
      jobs.set(url, job)
      pending.add(job)
    }
    function done(event) {
      if (!job.images.delete(subscription)) return
      if (event?.type === 'load' && !job.success) {
        job.success = true
        completed++
      }
      subscription.detach()
      if (!job.images.size) finish(job)
    }
    const subscription = {
      start() {
        image.addEventListener('load', done)
        image.addEventListener('error', done)
        image.src = url
      },
      started: () => !image.complete && image.naturalWidth > 0 && image.getAttribute?.('src') === url,
      expire() {
        if (image.complete || image.getAttribute?.('src') !== url) return
        image.removeAttribute('src')
        onTimeout?.()
      },
      detach() {
        image.removeEventListener('load', done)
        image.removeEventListener('error', done)
      },
    }
    job.images.add(subscription)
    if (job.live) subscription.start()
    else schedule()
    return () => {
      done()
      if (!image.complete && image.getAttribute?.('src') === url) image.removeAttribute('src')
    }
  }

  function reserve() {
    priority++
    let held = true
    return () => {
      if (!held) return
      held = false
      if (--priority === 0) {
        clearTimeout(cooldown)
        cooldown = undefined
        schedule()
      }
    }
  }
  return { load, reserve }
}

export const remoteArt = remoteQueue(6, 2400)

// Share one listener across the tree and register only faces that fell back.
// A delayed error can arrive after online. The old attempt then retries
// immediately, but another failure on this link must wait for a new event.
export function artConnection(target) {
  let revision = 0
  const waiting = new Set()
  target?.addEventListener?.('online', () => {
    revision++
    const pending = [...waiting]
    waiting.clear()
    for (const restore of pending) restore()
  })
  return {
    attempt: () => ({ retry: 0, revision }),
    current: (started) => started === revision,
    recover(started, restore) {
      if (started !== revision) {
        restore()
        return
      }
      waiting.add(restore)
      return () => {
        waiting.delete(restore)
      }
    },
  }
}

export const printConnection = artConnection(globalThis.window)
