// Cruise is a 16-second loop with four glides. The eight rows were
// captured at 2/19-second intervals during its first full stroke. Match
// both the shoulder and the fan to the nearest phase in scene time.
// Row 4 has the wing level, rows 3 and 5 soften entry or recovery.
export function wingPhase(seconds) {
  const sample = (Math.max(0, seconds) % 16) * 9.5
  const phase = Math.round(sample)
  // The first pair levels out after the upstroke. The later pair
  // enters from a downstroke. Each pair repeats 40 samples apart.
  const beat = sample % 40
  const row = Math.round(beat)
  if (sample < 80 && row >= 12 && row < 28) return beat < 25.2 ? 4 : 3
  if (sample >= 80 && row >= 5 && row < 21) return row < 8 ? 5 : 4
  return phase % 8
}
