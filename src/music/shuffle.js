// Fisher-Yates on a copy. Repair a repeated boundary with a uniformly
// chosen swap so even a constant RNG needs no retries.
export function shuffleQueue(tracks, random = Math.random) {
  let deck = []
  let previous
  function refill() {
    deck = [...tracks]
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[deck[i], deck[j]] = [deck[j], deck[i]]
    }
    const last = deck.length - 1
    if (last > 0 && deck[last] === previous) {
      const j = Math.floor(random() * last)
      ;[deck[last], deck[j]] = [deck[j], deck[last]]
    }
  }
  function take(excluded) {
    // At most the tail of this round and one full new round. A network
    // outage can start mid-round, so counting failures alone isn't enough.
    const limit = deck.length + tracks.length
    for (let i = 0; i < limit; i++) {
      if (!deck.length) refill()
      const track = deck.pop()
      if (!excluded?.has(track)) {
        previous = track
        return track
      }
    }
    return null
  }
  // Manual playback consumes only this song. Replaying a past selection
  // never reshuffles or shortens the remaining sequence.
  take.select = (track) => {
    if (!tracks.includes(track)) return null
    if (!deck.length) refill()
    const index = deck.indexOf(track)
    if (index >= 0) deck.splice(index, 1)
    previous = track
    return track
  }
  return take
}
