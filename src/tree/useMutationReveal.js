import { useLayoutEffect, useRef, useState } from 'react'
import {
  mutationFor,
  MUTATION_DURATION_MS,
  MUTATION_IMPACT_MS,
  REVEAL_LEAD_MS,
} from '../../shared/world-lab.mjs'
import { playMutationFx } from '../music/mutationFx.js'

// Use the server clock once. After the verdict, a monotonic timeline keeps
// audio, Web Animations and the actual change of crown on the same beat.
export function planMutation(ballot, lab, serverNow, tick) {
  if (
    lab?.phase !== 'done' ||
    (ballot && lab.round !== ballot.round) ||
    lab.outcome !== 'won' ||
    !mutationFor(lab.winner) ||
    !Number.isSafeInteger(lab.revealAt)
  )
    return null
  const elapsed = serverNow - lab.revealAt
  // A freshly opened stream can still join the countdown. Once the tree
  // has changed, show the winner immediately without replaying the cue.
  if (!ballot && (!mutationFor(lab.previous) || elapsed >= MUTATION_IMPACT_MS)) return null
  if (elapsed < -REVEAL_LEAD_MS - 400 || elapsed >= MUTATION_DURATION_MS) return null
  return { key: lab.winner, round: lab.round, startedAt: tick - elapsed }
}

export function mutationBeat(elapsed) {
  if (elapsed < 0) return { phase: 'waiting', next: 0 }
  if (elapsed < MUTATION_IMPACT_MS) return { phase: 'rising', next: MUTATION_IMPACT_MS }
  if (elapsed < MUTATION_DURATION_MS) return { phase: 'changed', next: MUTATION_DURATION_MS }
  return null
}

export function useMutationReveal({ lab, genome, offset = 0, status, watching, reduced }) {
  const [state, setState] = useState(null)
  const { event, phase } = state ?? {}
  const online = status === 'online'
  const vote = online && lab?.phase === 'vote'
  // Adjust before the scene is committed. A layout effect here would let a
  // worker see one frame of the winner before the room has started the show.
  if (vote && state?.round !== lab.round) {
    setState({ round: lab.round, genome })
  } else if (lab?.phase === 'done' && state?.settled !== lab.round) {
    const ballot = state?.round === lab.round ? state : null
    const now = performance.now()
    const next = !document.hidden && planMutation(ballot, lab, Date.now() + offset, now)
    setState(
      next
        ? {
            settled: lab.round,
            genome: ballot ? ballot.genome : mutationFor(lab.previous).genome,
            event: next,
            phase: mutationBeat(now - next.startedAt).phase,
          }
        : { settled: lab.round },
    )
  } else if (state && (!lab || lab.phase === 'collect')) {
    setState(null)
  }

  useLayoutEffect(() => {
    if (!event) return
    let timer
    function drive() {
      clearTimeout(timer)
      const now = performance.now()
      const beat = mutationBeat(now - event.startedAt)
      if (!beat || document.hidden) {
        setState((s) => (s?.event === event ? { settled: event.round } : s))
        return
      }
      setState((s) => (s?.event === event && s.phase !== beat.phase ? { ...s, phase: beat.phase } : s))
      timer = setTimeout(drive, Math.max(1, Math.ceil(event.startedAt + beat.next - now)))
    }
    drive()
    document.addEventListener('visibilitychange', drive)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', drive)
    }
  }, [event])

  const seen = watching ? event : null
  const quiet = useRef(reduced)
  useLayoutEffect(() => {
    quiet.current = reduced
  }, [reduced])
  useLayoutEffect(() => {
    if (!seen) return
    let stop
    const cue = () => {
      if (!document.hidden)
        stop = playMutationFx({
          ...seen,
          elapsedMs: performance.now() - seen.startedAt,
          reduced: quiet.current,
        })
    }
    const timer = setTimeout(cue, Math.max(0, seen.startedAt - performance.now() - 160))
    return () => {
      clearTimeout(timer)
      stop?.()
    }
  }, [seen])

  return {
    active: !!seen,
    reveal: seen && phase !== 'waiting' ? seen : null,
    // Preserve only the old look. Feeds, ornaments and authors continue to
    // arrive during the countdown, including on an already very tall tree.
    genome: event && phase !== 'changed' ? state.genome : genome,
    winner: phase === 'changed' ? event.key : null,
  }
}
