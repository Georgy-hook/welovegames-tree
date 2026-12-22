export { default as tracks } from './tracks.json' with { type: 'json' }

// The note icon rocks twice per cycle, following the two dotted beats of
// the 6/8 piece and the slower half-time pulse of the quickest swing.
export function pulseMs({ id, bpm }) {
  if (id === 'polar-lights') return 180000 / bpm
  return (bpm > 145 ? 240000 : 120000) / bpm
}
