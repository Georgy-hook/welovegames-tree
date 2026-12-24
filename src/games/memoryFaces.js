// Both cards (including a hint) read the same slot. A second error from the
// discarded image must not knock out the replacement while it is loading.
export function replaceMemoryFace(faces, value, failed, t) {
  const index = value - 1
  if (faces[index] !== failed || !failed?.image) return faces
  const next = faces.slice()
  if (failed.fallback && failed.fallback !== failed.image) {
    next[index] = {
      image: failed.fallback,
      name: failed.fallbackName || t('Игрушка ', 'Ornament ') + value,
    }
  } else {
    // The local ornament can also be unavailable offline. Keep the pair
    // playable without a network request or a dependency on an emoji font.
    const letter = 'ABCDEFGH'[index]
    next[index] = { letter, name: t('Буква ', 'Letter ') + letter }
  }
  return next
}
